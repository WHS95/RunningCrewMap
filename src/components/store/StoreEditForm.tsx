"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Upload } from "lucide-react";
import {
  STORE_CATEGORIES,
  STORE_CATEGORY_LABELS,
  type StoreCategory,
} from "@/lib/types/store";
import { storeService } from "@/lib/services/store.service";
import { updateStoreByToken } from "@/app/actions/store";
import { updateStoreLeagueSettings } from "@/app/actions/storeLeague";
import {
  CONFIRM_CODE_PATTERN,
  StoreOffersEditSchema,
  WEAK_4DIGIT_CODES,
  type StoreOffer,
  type StoreOfferInput,
} from "@/lib/store/offers";
import {
  StoreOffersEditor,
  draftFromOffer,
  offerErrorsFrom,
  type StoreOfferDraft,
} from "./StoreOffersEditor";
import { StoreLocationPickerMap } from "./StoreLocationPickerMap";
import { StorePhotosUpload, type StorePhotoSlot } from "./StorePhotosUpload";
import { LogoCropDialog } from "@/components/dialog/LogoCropDialog";
import { KickerLabel } from "@/components/design/cartographic";

// hasConfirmCode: 이미 확인 번호가 있는 매장인지 — 없으면 리그 앱 소개를 켤 때 번호가 필수다.
function buildSchema(hasConfirmCode: boolean) {
  return z
    .object({
      name: z.string().min(1, "필수"),
      category: z.enum(STORE_CATEGORIES),
      description: z.string().min(1, "필수").max(500),
      // 구조화된 혜택이 없을 때(기존 매장)만 직접 적는다. 혜택이 있으면 서버가 혜택에서 만든다.
      verification_method: z.string().optional(),
      reward_description: z.string().optional(),
      owner_message: z.string().optional(),
      business_hours: z.string().optional(),
      contact: z.string().optional(),
      instagram: z.string().optional(),
      naver_map_url: z.string().url().optional().or(z.literal("")),
      event_post_url: z.string().url().optional().or(z.literal("")),
      offers: StoreOffersEditSchema,
      league_listing: z.boolean(),
      // 바꿀 때만 적는다. 비워 두면 기존 번호를 그대로 둔다.
      confirm_code: z
        .string()
        .refine((v) => v === "" || CONFIRM_CODE_PATTERN.test(v), "숫자 4자리로 정해 주세요")
        .refine((v) => !WEAK_4DIGIT_CODES.has(v), "너무 쉬운 번호예요. 다른 번호로 정해 주세요"),
    })
    .refine((v) => !!v.contact || !!v.instagram, {
      message: "연락처 또는 인스타그램 중 하나는 필수입니다.",
      path: ["contact"],
    })
    .superRefine((v, ctx) => {
      if (v.offers.length === 0) {
        if (!v.verification_method?.trim())
          ctx.addIssue({ code: "custom", message: "필수", path: ["verification_method"] });
        if (!v.reward_description?.trim())
          ctx.addIssue({ code: "custom", message: "필수", path: ["reward_description"] });
      }
      if (v.league_listing && !v.offers.some((o) => o.is_active !== false))
        ctx.addIssue({
          code: "custom",
          message: "런하우스 리그 앱에 소개하려면 켜 둔 혜택이 하나 이상 있어야 해요",
          path: ["offers"],
        });
      if (v.league_listing && !hasConfirmCode && !v.confirm_code)
        ctx.addIssue({
          code: "custom",
          message: "런하우스 리그 앱에 소개하려면 매장 확인 번호를 정해 주세요",
          path: ["confirm_code"],
        });
    });
}

type FormValues = z.infer<ReturnType<typeof buildSchema>>;

/** 비교용 — 화면 값과 처음 값을 같은 모양으로 맞춘다. */
function normalizeOffers(list: StoreOfferDraft[] | StoreOfferInput[]): string {
  return JSON.stringify(
    (list ?? []).map((o) => ({
      id: o.id ?? null,
      l: (o.label ?? "").trim(),
      title: (o.title ?? "").trim(),
      c: (o.conditions ?? "").trim(),
      on: o.is_active !== false,
    }))
  );
}

export interface StoreEditInitial {
  id: string;
  name: string;
  category: StoreCategory;
  description?: string;
  verification_method?: string;
  reward_description?: string;
  owner_message?: string;
  business_hours?: string;
  contact?: string;
  instagram?: string;
  naver_map_url?: string;
  event_post_url?: string;
  main_image_url?: string;
  logo_url?: string;
  location: {
    main_address: string;
    detail_address?: string;
    latitude: number;
    longitude: number;
  };
  photos: Array<{ photo_url: string; display_order: number }>;
  /** 혜택 · 확인 번호 · 리그 앱 소개 동의. 해시는 오지 않는다(설정 여부만). */
  league?: {
    offers: StoreOffer[];
    league_listing: boolean;
    has_confirm_code: boolean;
    confirm_code_set_at: string | null;
  };
}

export function StoreEditForm({
  storeId,
  token,
  initial,
}: {
  storeId: string;
  token?: string | null;
  initial: StoreEditInitial;
}) {
  const router = useRouter();

  const [mainImage, setMainImage] = useState<File | null>(null);
  const [removeMainImage, setRemoveMainImage] = useState(false);
  // 로고 (선택) — 크롭 후 1:1 정사각 JPEG File 보관 + object-URL 미리보기.
  const [logo, setLogo] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [photos, setPhotos] = useState<StorePhotoSlot[]>(
    initial.photos.map((p) => ({
      url: p.photo_url,
      preview: p.photo_url,
      display_order: p.display_order,
    }))
  );
  const initialPhotoUrls = initial.photos.map((p) => p.photo_url);

  const [loc, setLoc] = useState<{
    lat: number;
    lng: number;
    main_address: string;
    detail_address?: string;
  }>({
    lat: initial.location.latitude,
    lng: initial.location.longitude,
    main_address: initial.location.main_address,
    detail_address: initial.location.detail_address,
  });

  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [resetVisibilityNotice, setResetVisibilityNotice] = useState(false);

  const league = initial.league ?? {
    offers: [],
    league_listing: false,
    has_confirm_code: false,
    confirm_code_set_at: null,
  };
  const initialOffers: StoreOfferDraft[] = league.offers.map(draftFromOffer);
  const schema = useMemo(
    () => buildSchema(league.has_confirm_code),
    [league.has_confirm_code]
  );

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: initial.name,
      category: initial.category,
      description: initial.description ?? "",
      verification_method: initial.verification_method ?? "",
      reward_description: initial.reward_description ?? "",
      owner_message: initial.owner_message ?? "",
      business_hours: initial.business_hours ?? "",
      contact: initial.contact ?? "",
      instagram: initial.instagram ?? "",
      naver_map_url: initial.naver_map_url ?? "",
      event_post_url: initial.event_post_url ?? "",
      // 화면 입력값(표시 칸이 빈 문자열 등)이라 스키마 결과 타입과 다르다 — 검증은 zod 가 한다.
      offers: initialOffers as unknown as FormValues["offers"],
      league_listing: league.league_listing,
      confirm_code: "",
    },
  });
  const watchedOffers = useWatch({ control, name: "offers" }) as unknown as
    | StoreOfferDraft[]
    | undefined;
  const hasStructuredOffers = (watchedOffers?.length ?? 0) > 0;

  // 로고 미리보기 object-URL — mainImage 패턴과 동일. logo가 바뀌면 재생성.
  useEffect(() => {
    if (!logo) {
      setLogoPreview(null);
      return;
    }
    const url = URL.createObjectURL(logo);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logo]);

  // 파일 변경 핸들러 — 선택 즉시 저장하지 않고 크롭 다이얼로그로 넘김.
  function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = "";
    if (file) setPendingLogoFile(file);
  }

  // 크롭 확정 — 잘린 1:1 정사각 JPEG File을 logo state로 교체.
  function handleLogoCropConfirm(cropped: File) {
    setLogo(cropped);
    setRemoveLogo(false);
    setPendingLogoFile(null);
  }

  function handleClearLogo() {
    setLogo(null);
  }

  function diffLocation() {
    const same =
      loc.lat === initial.location.latitude &&
      loc.lng === initial.location.longitude &&
      loc.main_address === initial.location.main_address &&
      (loc.detail_address ?? "") === (initial.location.detail_address ?? "");
    return same ? undefined : loc;
  }

  async function onSubmit(values: FormValues) {
    setErr(null);
    setResetVisibilityNotice(false);
    if (!loc.main_address) {
      setErr("주소가 비어있습니다.");
      return;
    }
    setSubmitting(true);
    try {
      // 0) 혜택 · 매장 확인 번호 · 리그 앱 소개 — 바뀐 게 있을 때만. 번호 충돌(PIN과 같음)
      //    같은 거절이 먼저 나오도록 다른 저장보다 앞에 둔다.
      const offers = (values.offers as StoreOfferInput[]).map((o) => ({
        id: o.id,
        label: o.label ?? null,
        title: o.title,
        conditions: o.conditions ?? null,
        is_active: o.is_active !== false,
      }));
      const leagueDirty =
        normalizeOffers(offers) !== normalizeOffers(initialOffers) ||
        values.league_listing !== league.league_listing ||
        !!values.confirm_code;
      if (leagueDirty) {
        const res = await updateStoreLeagueSettings(storeId, token ?? null, {
          offers,
          leagueListing: values.league_listing,
          confirmCode: values.confirm_code || undefined,
        });
        if (!res.success) {
          throw new Error(res.error ?? "혜택 저장에 실패했어요.");
        }
      }

      // 1) 텍스트/카테고리/위치 — 서버 액션 (좌표 변경 감지가 서버에서 일어남)
      const locDiff = diffLocation();
      const textPatch: Record<string, string | undefined> = {};
      const keys = [
        "name",
        "category",
        "description",
        // 구조화된 혜택이 있으면 두 칸은 서버가 혜택에서 만든다 — 여기서 덮어쓰지 않는다.
        ...(offers.length > 0
          ? []
          : (["verification_method", "reward_description"] as const)),
        "owner_message",
        "business_hours",
        "contact",
        "instagram",
        "naver_map_url",
        "event_post_url",
      ] as const;
      for (const k of keys) {
        const v = values[k as keyof FormValues];
        const initVal = (initial as unknown as Record<string, unknown>)[k];
        if ((v ?? "") !== ((initVal as string | undefined) ?? "")) {
          textPatch[k] = v as string;
        }
      }
      if (Object.keys(textPatch).length > 0 || locDiff) {
        const res = await updateStoreByToken(storeId, token ?? null, {
          ...textPatch,
          location: locDiff
            ? {
                main_address: locDiff.main_address,
                detail_address: locDiff.detail_address,
                latitude: locDiff.lat,
                longitude: locDiff.lng,
              }
            : undefined,
        });
        if (!res.success) {
          throw new Error(res.error ?? "업데이트에 실패했습니다.");
        }
        if (res.resetVisibility) setResetVisibilityNotice(true);
      }

      // 2) 메인 이미지 / 사진 — 브라우저는 압축 + Storage 업로드만, 표 수정은 서버 액션(updateStoreImages)
      const removedPhotoUrls = initialPhotoUrls.filter(
        (u) => !photos.some((p) => p.url === u)
      );
      const newPhotos = photos.filter((p) => p.file).map((p) => p.file as File);
      const hasImagePayload =
        mainImage !== null ||
        removeMainImage ||
        logo !== null ||
        removeLogo ||
        removedPhotoUrls.length > 0 ||
        newPhotos.length > 0;
      if (hasImagePayload) {
        await storeService.updateStore(
          storeId,
          {
            main_image: mainImage ?? undefined,
            remove_main_image: removeMainImage && !mainImage,
            logo: logo ?? undefined,
            remove_logo: removeLogo && !logo,
            new_photos: newPhotos.length > 0 ? newPhotos : undefined,
            removed_photo_urls:
              removedPhotoUrls.length > 0 ? removedPhotoUrls : undefined,
          },
          token ?? null
        );
      }

      router.refresh();
      router.push(`/store/${storeId}?edited=1`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="space-y-4 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px)+1.5rem)]"
    >
      {resetVisibilityNotice && (
        <div className="rounded-md border border-cart-rule bg-cart-paper p-3 text-xs text-cart-ink-60">
          좌표/주소가 변경되어 재승인 대기 상태로 전환되었습니다.
        </div>
      )}

      <Field label="가게 이름 *" error={errors.name?.message}>
        <input type="text" {...register("name")} className={inputCls} />
      </Field>
      <Field label="카테고리 *" error={errors.category?.message}>
        <select {...register("category")} className={inputCls}>
          {STORE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {STORE_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
      </Field>

      <Field label="대표 사진">
        {initial.main_image_url && !removeMainImage && !mainImage && (
          <div className="mb-2 text-xs text-cart-ink-60">현재 이미지가 설정되어 있습니다.</div>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            setMainImage(e.target.files?.[0] ?? null);
            if (e.target.files?.[0]) setRemoveMainImage(false);
          }}
          className="text-sm"
        />
        {initial.main_image_url && (
          <label className="mt-1 inline-flex items-center gap-1 text-xs text-cart-ink-60">
            <input
              type="checkbox"
              checked={removeMainImage}
              onChange={(e) => {
                setRemoveMainImage(e.target.checked);
                if (e.target.checked) setMainImage(null);
              }}
            />
            기존 대표 사진 삭제
          </label>
        )}
      </Field>

      <Field label="로고 (선택)">
        <KickerLabel tone="muted" className="tracking-[0.18em]">
          · 지도 핀의 원형 영역과 동일하게 잘립니다 · 1:1 SQUARE
        </KickerLabel>

        <input
          ref={logoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleLogoFileChange}
          className="hidden"
        />

        <div className="mt-2 flex items-center gap-4">
          {/* 원형 미리보기 — 지도 핀의 로고 영역과 동일하게 보여줌 */}
          <button
            type="button"
            onClick={() => logoInputRef.current?.click()}
            className="relative w-20 h-20 rounded-full border border-cart-rule bg-cart-paper flex items-center justify-center overflow-hidden active:scale-95 transition-transform"
            aria-label="로고 업로드"
          >
            {logoPreview ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={logoPreview}
                alt="지도 핀 미리보기"
                className="w-full h-full object-cover"
              />
            ) : initial.logo_url && !removeLogo ? (
              /* 기존 로고 썸네일 (원형) */
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={initial.logo_url}
                alt="현재 로고"
                className="w-full h-full object-cover"
              />
            ) : initial.main_image_url && !removeMainImage ? (
              /* 로고가 없으면 대표 사진을 핀 미리보기로 (마커 fallback과 동일) */
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={initial.main_image_url}
                alt="지도 핀 미리보기 (대표 사진)"
                className="w-full h-full object-cover"
              />
            ) : (
              <Upload className="w-5 h-5 text-[hsl(var(--lime))]" />
            )}
          </button>

          <div className="flex-1 min-w-0">
            <KickerLabel tone="muted" className="tracking-[0.18em]">
              지도 핀 미리보기
            </KickerLabel>
            <div className="flex flex-wrap gap-1.5 pt-1.5">
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="px-3 py-1.5 rounded-[4px] border border-cart-rule bg-cart-paper text-cart-ink font-mono text-[10px] tracking-[0.18em] uppercase font-semibold active:scale-95 transition-transform"
              >
                {logo ? "다시 선택" : initial.logo_url ? "로고 변경" : "파일 선택"}
              </button>
              {logo && (
                <button
                  type="button"
                  onClick={handleClearLogo}
                  className="px-3 py-1.5 rounded-[4px] border border-cart-rule text-cart-ink-60 font-mono text-[10px] tracking-[0.18em] uppercase font-semibold active:scale-95 transition-transform"
                >
                  제거
                </button>
              )}
            </div>
            {initial.logo_url && (
              <label className="mt-2 inline-flex items-center gap-1 text-xs text-cart-ink-60">
                <input
                  type="checkbox"
                  checked={removeLogo}
                  onChange={(e) => {
                    setRemoveLogo(e.target.checked);
                    if (e.target.checked) setLogo(null);
                  }}
                />
                기존 로고 삭제
              </label>
            )}
            <p className="text-[11px] text-cart-ink-60 mt-1.5">
              로고가 없으면 대표 사진이, 그것도 없으면 매장명 첫 글자가 지도 핀에 표시돼요.
            </p>
          </div>
        </div>
      </Field>

      {/* 로고 크롭 다이얼로그 — 파일 선택 시 열리고, 확정하면 logo state로 반영 */}
      <LogoCropDialog
        file={pendingLogoFile}
        onCancel={() => setPendingLogoFile(null)}
        onConfirm={handleLogoCropConfirm}
      />

      <Field label="위치 *">
        <StoreLocationPickerMap
          initial={{
            lat: initial.location.latitude,
            lng: initial.location.longitude,
            main_address: initial.location.main_address,
            detail_address: initial.location.detail_address,
          }}
          onChange={(l) => setLoc(l)}
        />
        <p className="mt-1 text-xs text-cart-ink-60">
          위치를 변경하면 재승인 대기 상태로 전환됩니다.
        </p>
      </Field>

      <Field label="가게 소개 * (≤500자)" error={errors.description?.message}>
        <textarea {...register("description")} rows={4} className={inputCls} />
      </Field>
      <section className="space-y-3 rounded-md border border-cart-rule p-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-cart-ink">러너 혜택</h2>
          <p className="text-xs text-cart-ink-60">
            크루원이 앱에서 혜택을 열어 보여 주면 받는 혜택이에요. 1~3개까지 자유롭게 정할 수 있어요.
            직원은 매장 확인 번호를 눌러 사용을 확인해요.
          </p>
        </div>
        <Controller
          name="offers"
          control={control}
          render={({ field }) => {
            const oe = offerErrorsFrom(errors.offers);
            return (
              <StoreOffersEditor
                value={field.value as unknown as StoreOfferDraft[]}
                onChange={(next) => field.onChange(next)}
                listError={oe.list}
                itemErrors={oe.items}
                showActiveToggle
                // 혜택이 있던 매장은 마지막 하나를 지울 수 없다(서버도 막는다) — 잠시 멈추려면 끈다.
                minCount={initialOffers.length > 0 ? 1 : 0}
              />
            );
          }}
        />
        {!hasStructuredOffers && (
          <>
            <p className="text-xs text-cart-ink-60">
              혜택을 넣으면 아래 두 칸은 혜택 내용으로 자동으로 채워져요.
            </p>
            <Field
              label="인증 방법 *"
              error={errors.verification_method?.message}
            >
              <textarea
                {...register("verification_method")}
                rows={3}
                className={inputCls}
              />
            </Field>
            <Field label="혜택 *" error={errors.reward_description?.message}>
              <textarea
                {...register("reward_description")}
                rows={3}
                className={inputCls}
              />
            </Field>
          </>
        )}

        <Field
          label={
            league.has_confirm_code
              ? "매장 확인 번호 바꾸기 (선택)"
              : "매장 확인 번호 4자리"
          }
          error={errors.confirm_code?.message}
        >
          <input
            type="password"
            inputMode="numeric"
            pattern="\d{4}"
            maxLength={4}
            autoComplete="off"
            {...register("confirm_code")}
            placeholder={league.has_confirm_code ? "바꿀 때만 입력" : "••••"}
            className={`${inputCls} tracking-[0.4em] text-center`}
          />
          <p className="mt-1 text-[11px] text-cart-ink-40">
            확인 번호는 직원이 러너 폰에 눌러 혜택 사용을 확인하는 번호예요. 수정용 PIN과 달라야 해요.
            {league.has_confirm_code && league.confirm_code_set_at
              ? ` 마지막으로 정한 날: ${formatDate(league.confirm_code_set_at)}`
              : ""}
          </p>
        </Field>

        <label className="flex items-start gap-2 text-sm text-cart-ink">
          <input type="checkbox" {...register("league_listing")} className="mt-1" />
          <span>
            런하우스 리그 앱에도 소개해 주세요
            <span className="block text-[11px] text-cart-ink-40">
              승인된 매장이면 매장과 켜 둔 혜택이 런하우스 리그 앱에도 보여요.
            </span>
          </span>
        </label>
      </section>
      <Field label="사장님 한말씀">
        <textarea {...register("owner_message")} rows={2} className={inputCls} />
      </Field>
      <Field label="영업시간">
        {/* 등록 화면은 요일별로 여러 줄을 만든다(월–목 17:00–24:00 / 금·토 17:00–다음 날 01:00). */}
        <textarea
          {...register("business_hours")}
          rows={3}
          placeholder={"예: 월–목 17:00–24:00\n금·토 17:00–다음 날 01:00"}
          className={inputCls}
        />
      </Field>
      <Field
        label="연락처 (또는 인스타그램 중 하나 필수)"
        error={errors.contact?.message}
      >
        <input type="text" {...register("contact")} className={inputCls} />
      </Field>
      <Field label="인스타그램">
        <input
          type="text"
          {...register("instagram")}
          placeholder="@username"
          className={inputCls}
        />
      </Field>
      <Field label="네이버지도 URL">
        <input type="url" {...register("naver_map_url")} className={inputCls} />
      </Field>
      <Field label="이벤트 글 URL">
        <input type="url" {...register("event_post_url")} className={inputCls} />
      </Field>
      <Field label="추가 사진 (최대 6장)">
        <StorePhotosUpload
          initial={initial.photos.map((p) => ({
            url: p.photo_url,
            display_order: p.display_order,
          }))}
          onChange={setPhotos}
        />
      </Field>

      {err && <p className="text-sm text-red-500">{err}</p>}
      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-md bg-[hsl(var(--lime))] py-2 font-semibold text-[hsl(var(--lime-foreground))] disabled:opacity-50"
      >
        {submitting ? "저장 중..." : "변경사항 저장"}
      </button>
    </form>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

const inputCls =
  "w-full rounded-md border border-cart-rule bg-transparent px-3 py-2 text-sm text-cart-ink placeholder:text-cart-ink-40 focus:outline-none focus:border-cart-ink";

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-sm text-cart-ink-60">{label}</span>
      <div>{children}</div>
      {error && <span className="text-xs text-red-500">{error}</span>}
    </label>
  );
}
