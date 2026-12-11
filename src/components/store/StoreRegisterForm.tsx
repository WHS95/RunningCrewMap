"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Controller,
  useForm,
  useWatch,
  type Control,
  type FieldErrors,
} from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, X, ChevronLeft, Search, Loader2, Upload, MapPin } from "lucide-react";
import {
  STORE_CATEGORIES,
  STORE_CATEGORY_LABELS,
  type StoreCategory,
} from "@/lib/types/store";
import { storeService } from "@/lib/services/store.service";
import {
  CONFIRM_CODE_PATTERN,
  StoreOffersRegisterSchema,
  WEAK_4DIGIT_CODES,
  type StoreOfferInput,
} from "@/lib/store/offers";
import { parseStoreRegion } from "@/lib/store/region";
import {
  StoreOffersEditor,
  emptyOfferDraft,
  offerErrorsFrom,
  type StoreOfferDraft,
} from "./StoreOffersEditor";
import { AppOfferCard, AppStoreListItem, appPreviewStyles } from "./appPreview/AppPreview";
import { StorePhotosUpload, type StorePhotoSlot } from "./StorePhotosUpload";
import CrewLocationPickerMap from "@/components/map/CrewLocationPickerMap";
import { LogoCropDialog } from "@/components/dialog/LogoCropDialog";
import { lookupNaverPlaceAction } from "@/app/actions/naverPlace";
import type { NaverPlaceResult } from "@/lib/server/naverPlace";
import { KickerLabel } from "@/components/design/cartographic";

const Schema = z
  .object({
    name: z.string().min(1, "이름을 입력해 주세요").max(100, "100자 이내"),
    category: z.enum(STORE_CATEGORIES),
    main_address: z
      .string()
      .min(2, "주소를 정확히 입력해 주세요")
      .max(200, "200자 이내"),
    detail_address: z.string().max(200).optional(),
    description: z
      .string()
      .min(1, "매장 소개를 입력해 주세요")
      .max(500, "500자 이내"),
    // 러너 혜택 1~3개 (혜택 문구 · 조건 · 표시). 기존 verification_method ·
    // reward_description 두 칸은 서버(registerStore)가 이 값에서 문장으로 만든다(기존 웹 화면 호환).
    offers: StoreOffersRegisterSchema,
    owner_message: z.string().optional(),
    business_hours: z.string().optional(),
    contact: z.string().optional(),
    instagram: z.string().optional(),
    naver_map_url: z.string().url("올바른 URL을 입력해 주세요").optional().or(z.literal("")),
    event_post_url: z.string().url("올바른 URL을 입력해 주세요").optional().or(z.literal("")),
    pin: z
      .string()
      .regex(/^\d{4}$/, "숫자 4자리로 정해 주세요")
      .refine((v) => !WEAK_4DIGIT_CODES.has(v), "너무 쉬운 번호예요. 다른 번호로 정해 주세요"),
    confirm_code: z
      .string()
      .regex(CONFIRM_CODE_PATTERN, "숫자 4자리로 정해 주세요")
      .refine((v) => !WEAK_4DIGIT_CODES.has(v), "너무 쉬운 번호예요. 다른 번호로 정해 주세요"),
    league_listing: z.boolean(),
  })
  .refine((v) => !!v.contact || !!v.instagram, {
    message: "연락처 또는 인스타그램 중 하나는 필수입니다.",
    path: ["contact"],
  })
  .refine((v) => v.confirm_code !== v.pin, {
    message: "수정용 PIN과 다른 번호로 정해 주세요",
    path: ["confirm_code"],
  });

type FormValues = z.infer<typeof Schema>;
type FormField = keyof FormValues;

interface StepDef {
  title: string;
  hint?: string;
  fields: FormField[];
  validateExtra?: (s: { mainImage: File | null }) => string | null;
}

const STEPS: StepDef[] = [
  {
    title: "매장 기본 정보",
    hint: "매장 이름과 업종부터 적어 주세요. 러너가 목록에서 가장 먼저 보는 정보예요.",
    fields: ["name", "category"],
  },
  {
    title: "매장 위치",
    hint: "네이버 지도 링크를 붙여 넣으면 주소와 핀이 바로 채워져요. 링크가 없으면 주소를 검색하거나 지도에서 핀을 옮겨 주세요.",
    fields: ["main_address", "detail_address"],
  },
  {
    title: "대표 사진",
    hint: "매장 목록과 지도에 보이는 사진 한 장이에요. 가게 외관이나 대표 메뉴가 잘 보이면 좋아요.",
    fields: [],
    validateExtra: (s) =>
      s.mainImage ? null : "대표 사진을 한 장 골라 주세요.",
  },
  {
    title: "매장 소개",
    hint: "러너에게 어떤 곳인지 알려 주세요. 러닝 끝나고 들르기 좋은 이유를 적으면 좋아요.",
    fields: ["description", "owner_message"],
  },
  {
    title: "러너 혜택",
    hint: "크루원이 앱에서 혜택을 열어 보여 주면 받는 혜택이에요. 1~3개까지 자유롭게 정하고, 등록 뒤에도 언제든 바꿀 수 있어요.",
    fields: ["offers"],
  },
  {
    title: "영업 시간 · 연락처",
    hint: "연락처와 인스타그램 중 하나는 꼭 적어 주세요. 승인 안내를 여기로 드려요.",
    fields: ["business_hours", "contact", "instagram"],
  },
  {
    title: "링크 · 로고 · 추가 사진",
    hint: "모두 선택이에요. 비워 두고 넘어가도 돼요.",
    fields: ["naver_map_url", "event_post_url"],
  },
  {
    title: "번호 정하기 · 앱 소개",
    hint: "번호 두 개를 정해요. 수정용 PIN은 사장님만, 매장 확인 번호는 직원도 알아야 해요. 두 번호는 서로 달라야 해요.",
    fields: ["pin", "confirm_code", "league_listing"],
  },
];

const TOTAL = STEPS.length;

export function StoreRegisterForm() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [mainImage, setMainImage] = useState<File | null>(null);
  const [mainImagePreview, setMainImagePreview] = useState<string | null>(null);
  const [photos, setPhotos] = useState<StorePhotoSlot[]>([]);
  // 로고 (선택) — 크롭 후 1:1 정사각 JPEG File을 state에 보관 + object-URL 미리보기.
  const [logo, setLogo] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  // 사용자가 방금 고른 raw 파일. 크롭 다이얼로그가 열려 있는 동안 대기.
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [extraErr, setExtraErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [topErr, setTopErr] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    trigger,
    control,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(Schema),
    mode: "onChange",
    defaultValues: {
      category: "cafe",
      // 화면 입력값(표시 칸이 빈 문자열 등)이라 스키마 결과 타입과 다르다 — 검증은 zod 가 한다.
      offers: [emptyOfferDraft()] as unknown as FormValues["offers"],
      league_listing: true,
    },
  });

  // Coordinates locked in from the map picker. main_address is the source
  // of truth in form state; coords are committed when the user moves the pin
  // (drag/tap) or jumps via the search box.
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null
  );

  useEffect(() => {
    if (!mainImage) {
      setMainImagePreview(null);
      return;
    }
    const url = URL.createObjectURL(mainImage);
    setMainImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [mainImage]);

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
    // 같은 파일을 다시 골라도 onChange가 재발생하도록 input 값 초기화.
    if (e.target) e.target.value = "";
    if (file) setPendingLogoFile(file);
  }

  // 크롭 확정 — 잘린 1:1 정사각 JPEG File을 logo state로 교체.
  function handleLogoCropConfirm(cropped: File) {
    setLogo(cropped);
    setPendingLogoFile(null);
  }

  function handleClearLogo() {
    setLogo(null);
  }

  const current = STEPS[step];

  async function onNext() {
    setExtraErr(null);
    const extra = current.validateExtra?.({ mainImage });
    if (extra) {
      setExtraErr(extra);
      return;
    }
    if (current.fields.length > 0) {
      const ok = await trigger(current.fields);
      if (!ok) return;
    }
    setStep((s) => Math.min(TOTAL - 1, s + 1));
  }

  function onBack() {
    setExtraErr(null);
    setStep((s) => Math.max(0, s - 1));
  }

  async function geocode(address: string): Promise<{ lat: number; lng: number } | null> {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`/api/geocode?query=${encodeURIComponent(address)}`, {
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!res.ok) return null;
      const data = await res.json();
      const first = data?.addresses?.[0];
      if (!first) return null;
      const lat = parseFloat(first.y);
      const lng = parseFloat(first.x);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return { lat, lng };
    } catch {
      return null;
    }
  }

  async function onSubmit(values: FormValues) {
    setTopErr(null);
    if (!mainImage) {
      setTopErr("대표 사진은 필수입니다.");
      setStep(2);
      return;
    }
    setSubmitting(true);
    try {
      // Prefer coords committed by the map picker. If the user typed the
      // address without ever moving the pin, try the geocode API as a fallback.
      let lat = coords?.lat ?? 0;
      let lng = coords?.lng ?? 0;
      if (!coords) {
        const fallback = await geocode(values.main_address);
        if (fallback) {
          lat = fallback.lat;
          lng = fallback.lng;
        }
      }
      if (!lat || !lng) {
        setTopErr("매장 위치를 지도에서 지정해 주세요.");
        setStep(1);
        setSubmitting(false);
        return;
      }
      const offers = (values.offers as StoreOfferInput[]).map((o) => ({
        label: o.label ?? null,
        title: o.title,
        conditions: o.conditions ?? null,
      }));
      const { id } = await storeService.createStore({
        name: values.name,
        category: values.category as StoreCategory,
        description: values.description,
        owner_message: values.owner_message,
        business_hours: values.business_hours,
        contact: values.contact,
        instagram: values.instagram,
        naver_map_url: values.naver_map_url || undefined,
        event_post_url: values.event_post_url || undefined,
        location: {
          main_address: values.main_address,
          detail_address: values.detail_address,
          latitude: lat,
          longitude: lng,
        },
        main_image: mainImage,
        logo: logo ?? undefined, // 선택 — 없으면 마커는 대표 사진, 그것도 없으면 매장명 첫 글자로 fallback
        photos: photos.filter((p) => p.file).map((p) => p.file as File),
        pin: values.pin,
        offers,
        confirm_code: values.confirm_code,
        league_listing: values.league_listing,
      });
      // 표 쓰기 · 승인 대기 · PIN · 확인 번호 해싱 · 혜택 저장 · Discord 알림은
      // 서버 액션 registerStore 가 한 요청 안에서 처리한다.
      router.push(`/store/${id}?registered=1`);
    } catch (e) {
      setTopErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  const isLast = step === TOTAL - 1;
  const progressPct = useMemo(() => ((step + 1) / TOTAL) * 100, [step]);

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
      {/* progress */}
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[17px] font-semibold text-cart-ink">{current.title}</h2>
          <span className="shrink-0 font-mono text-[11px] tracking-[0.12em] text-cart-ink-60">
            {step + 1} / {TOTAL}
          </span>
        </div>
        <div className="h-[3px] w-full rounded-full bg-cart-rule/40 overflow-hidden">
          <div
            className="h-full bg-[hsl(var(--lime))] transition-[width] duration-300 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* step body */}
      <div className="space-y-4 min-h-[280px]">
        {current.hint && (
          <p className="text-[13px] leading-relaxed text-cart-ink-60">{current.hint}</p>
        )}

        {step === 0 && (
          <div className="space-y-4">
            <ValidatedField
              name="name"
              label="매장 이름"
              control={control}
              errors={errors}
              required
            >
              <input
                type="text"
                {...register("name")}
                placeholder="예: 바틀링커피"
                autoFocus
                className={inputCls}
              />
            </ValidatedField>
            <ValidatedField
              name="category"
              label="분류"
              control={control}
              errors={errors}
              required
            >
              <select {...register("category")} className={inputCls}>
                {STORE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {STORE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </ValidatedField>
          </div>
        )}

        {step === 1 && (
          <AddressStep
            control={control}
            register={register}
            errors={errors}
            initialCoords={coords}
            onImported={(place) => {
              // 이름은 사장님이 쓴 값을 지킨다(네이버 표기와 다를 수 있다). 링크 칸만 비었을 때 채운다.
              if (!getValues("name")?.trim() && place.name)
                setValue("name", place.name, { shouldValidate: true, shouldDirty: true });
              if (!getValues("naver_map_url") && place.url)
                setValue("naver_map_url", place.url, { shouldValidate: true, shouldDirty: true });
            }}
            onCommit={(loc) => {
              setCoords({ lat: loc.lat, lng: loc.lng });
              setValue("main_address", loc.main_address, {
                shouldValidate: true,
                shouldDirty: true,
              });
              if (loc.detail_address !== undefined) {
                setValue("detail_address", loc.detail_address, {
                  shouldDirty: true,
                });
              }
            }}
          />
        )}

        {step === 2 && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <label className="text-[13px] font-semibold text-cart-ink">
                  대표 사진 *
                </label>
                {mainImage && (
                  <Check
                    className="w-3.5 h-3.5 text-[hsl(var(--lime))]"
                    strokeWidth={2}
                  />
                )}
              </div>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  setExtraErr(null);
                  setMainImage(e.target.files?.[0] ?? null);
                }}
                className="text-sm"
              />
              {extraErr && (
                <p className="text-[11px] text-red-500">{extraErr}</p>
              )}
            </div>
            {mainImagePreview && (
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-md border border-cart-rule">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={mainImagePreview}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                />
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <ValidatedField
              name="description"
              label="매장 소개 (≤500자)"
              control={control}
              errors={errors}
              required
            >
              <textarea
                {...register("description")}
                rows={5}
                placeholder="러너들이 어떤 분위기를 만나게 될까요?"
                autoFocus
                className={inputCls}
              />
            </ValidatedField>
            <ValidatedField
              name="owner_message"
              label="사장님 한 말씀 (선택)"
              control={control}
              errors={errors}
            >
              <textarea
                {...register("owner_message")}
                rows={3}
                placeholder="러너에게 하고 싶은 인사말이 있다면…"
                className={inputCls}
              />
            </ValidatedField>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <OfferExamples />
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
                    minCount={1}
                  />
                );
              }}
            />
            <RegisterAppPreview control={control} photoUrl={mainImagePreview} />
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <BusinessHoursField
              onChange={(composed) =>
                setValue("business_hours", composed, { shouldDirty: true })
              }
            />
            <ValidatedField
              name="contact"
              label="연락처"
              control={control}
              errors={errors}
              hint="연락처 또는 인스타그램 중 하나는 필수"
            >
              <input
                type="tel"
                {...register("contact")}
                placeholder="예: 02-1234-5678"
                className={inputCls}
              />
            </ValidatedField>
            <ValidatedField
              name="instagram"
              label="인스타그램"
              control={control}
              errors={errors}
            >
              <input
                type="text"
                {...register("instagram")}
                placeholder="@username"
                className={inputCls}
              />
            </ValidatedField>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4">
            <ValidatedField
              name="naver_map_url"
              label="네이버 지도 URL (선택)"
              control={control}
              errors={errors}
            >
              <input
                type="url"
                {...register("naver_map_url")}
                placeholder="https://map.naver.com/..."
                className={inputCls}
              />
            </ValidatedField>
            <ValidatedField
              name="event_post_url"
              label="이벤트 글 URL (선택)"
              control={control}
              errors={errors}
            >
              <input
                type="url"
                {...register("event_post_url")}
                placeholder="https://instagram.com/p/..."
                className={inputCls}
              />
            </ValidatedField>
            {/* 로고 (선택) — 업로드 후 1:1 라운드 크롭 + 지도 핀 미리보기 */}
            <div className="space-y-1.5">
              <label className="text-[13px] font-semibold text-cart-ink">
                로고 (선택)
              </label>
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

              <div className="flex items-center gap-4 pt-1">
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
                  ) : mainImagePreview ? (
                    /* 로고가 없으면 대표 사진을 핀 미리보기로 (마커 fallback과 동일) */
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={mainImagePreview}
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
                      {logo ? "다시 선택" : "파일 선택"}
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
                  <p className="text-[11px] text-cart-ink-60 mt-1.5">
                    로고가 없으면 대표 사진이, 그것도 없으면 매장명 첫 글자가 지도 핀에 표시돼요.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[13px] font-semibold text-cart-ink">
                추가 사진 (선택, 최대 6장)
              </label>
              <StorePhotosUpload onChange={setPhotos} />
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="space-y-5">
            <ValidatedField
              name="pin"
              label="수정용 PIN 4자리"
              control={control}
              errors={errors}
              required
              hint="매장 정보를 고칠 때 쓰는 번호예요. 사장님만 알고 계셔야 해요."
            >
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                autoComplete="new-password"
                {...register("pin")}
                placeholder="••••"
                autoFocus
                className={`${inputCls} tracking-[0.4em] text-center text-lg`}
              />
            </ValidatedField>
            <ValidatedField
              name="confirm_code"
              label="매장 확인 번호 4자리"
              control={control}
              errors={errors}
              required
              hint="크루원이 앱에서 혜택을 열면, 직원이 그 폰에 이 번호를 눌러 사용을 확인해요. 직원과 함께 쓰는 번호라 수정용 PIN과 달라야 해요."
            >
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                autoComplete="off"
                {...register("confirm_code")}
                placeholder="••••"
                className={`${inputCls} tracking-[0.4em] text-center text-lg`}
              />
            </ValidatedField>
            <div className="space-y-1.5 rounded-lg border border-cart-rule p-3">
              <label className="flex items-start gap-2.5 text-[14px] font-semibold text-cart-ink">
                <input
                  type="checkbox"
                  {...register("league_listing")}
                  className="mt-1 h-4 w-4"
                />
                <span>런하우스 리그 앱에도 소개</span>
              </label>
              <p className="pl-[26px] text-[12px] text-cart-ink-40">
                승인되면 매장과 혜택이 런하우스 리그 앱 「러너 환영 매장」 지도에도 보여요(곧
                열려요). 매장 수정 화면에서 언제든 끌 수 있어요.
              </p>
            </div>
            <div className="rounded-lg bg-cart-paper px-3 py-3 text-[12px] leading-relaxed text-cart-ink-60">
              <p className="font-semibold text-cart-ink">신청한 뒤에는</p>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                <li>런하우스가 확인하고 승인해요. 연락처나 인스타그램으로 알려 드려요.</li>
                <li>승인되면 runhouse.club 매장 목록에 바로 보여요.</li>
                <li>혜택 · 번호 · 앱 소개는 매장 수정 화면에서 언제든 바꿀 수 있어요.</li>
              </ol>
            </div>
          </div>
        )}
      </div>

      {/* 로고 크롭 다이얼로그 — 파일 선택 시 열리고, 확정하면 logo state로 반영 */}
      <LogoCropDialog
        file={pendingLogoFile}
        onCancel={() => setPendingLogoFile(null)}
        onConfirm={handleLogoCropConfirm}
      />

      {topErr && (
        <p className="text-[12px] text-red-500 border border-red-500/30 rounded-md p-2">
          {topErr}
        </p>
      )}

      {/* nav */}
      <div className="flex items-center gap-2 pt-2">
        <button
          type="button"
          onClick={onBack}
          disabled={step === 0 || submitting}
          className="flex items-center gap-1 px-3 py-2 text-[12px] tracking-[0.18em] text-cart-ink-60 border border-cart-rule rounded-md disabled:opacity-30"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          이전
        </button>
        {isLast ? (
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 rounded-md bg-[hsl(var(--lime))] py-2.5 text-[13px] font-semibold text-[hsl(var(--lime-foreground))] disabled:opacity-50"
          >
            {submitting ? "등록하는 중…" : "매장 등록 신청"}
          </button>
        ) : (
          <button
            type="button"
            onClick={onNext}
            disabled={submitting}
            className="flex-1 rounded-md bg-[hsl(var(--lime))] py-2.5 text-[13px] font-semibold text-[hsl(var(--lime-foreground))] disabled:opacity-50"
          >
            다음
          </button>
        )}
      </div>
    </form>
  );
}

const inputCls =
  "w-full rounded-md border border-cart-rule bg-transparent px-3 py-2 text-sm text-cart-ink placeholder:text-cart-ink-40 focus:outline-none focus:border-cart-ink";

function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

interface AddressStepProps {
  control: Control<FormValues>;
  register: ReturnType<typeof useForm<FormValues>>["register"];
  errors: FieldErrors<FormValues>;
  initialCoords: { lat: number; lng: number } | null;
  onImported: (place: NaverPlaceResult) => void;
  onCommit: (loc: {
    lat: number;
    lng: number;
    main_address: string;
    detail_address?: string;
  }) => void;
}

function AddressStep({
  control,
  register,
  errors,
  initialCoords,
  onImported,
  onCommit,
}: AddressStepProps) {
  const [link, setLink] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [pin, setPin] = useState<{
    lat: number;
    lng: number;
    address?: string;
  } | null>(
    initialCoords
      ? { lat: initialCoords.lat, lng: initialCoords.lng }
      : null
  );

  async function onImport() {
    if (!link.trim() || importing) return;
    setImportMsg(null);
    setImporting(true);
    try {
      const res = await lookupNaverPlaceAction(link);
      if (!res.ok) {
        setImportMsg({ ok: false, text: res.error });
        return;
      }
      const p = res.place;
      setPin({ lat: p.lat, lng: p.lng, address: p.address });
      onCommit({ lat: p.lat, lng: p.lng, main_address: p.address });
      onImported(p);
      setImportMsg({
        ok: true,
        text: `${p.name ? `${p.name} · ` : ""}${p.address}`,
      });
    } catch {
      setImportMsg({ ok: false, text: "네트워크 오류로 불러오지 못했어요. 다시 시도해 주세요." });
    } finally {
      setImporting(false);
    }
  }

  async function onSearch() {
    if (!query.trim()) return;
    setSearchErr(null);
    setSearching(true);
    try {
      const res = await fetch(
        `/api/geocode?query=${encodeURIComponent(query)}`
      );
      if (!res.ok) {
        setSearchErr(
          "정확한 주소가 아니면 검색이 안 돼요. 지도를 이동해 핀을 직접 찍어주세요."
        );
        return;
      }
      const data = await res.json();
      const first = data?.addresses?.[0];
      if (!first) {
        setSearchErr(
          "검색 결과가 없어요. 지도에서 직접 핀을 찍어 위치를 지정해주세요."
        );
        return;
      }
      const lat = parseFloat(first.y);
      const lng = parseFloat(first.x);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        setSearchErr("좌표를 가져오지 못했어요. 지도에서 직접 지정해주세요.");
        return;
      }
      const addr = first.roadAddress || first.jibunAddress || query;
      setPin({ lat, lng, address: addr });
      onCommit({ lat, lng, main_address: addr });
    } catch {
      setSearchErr("네트워크 오류로 검색에 실패했어요.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5 rounded-md border border-cart-rule p-3">
        <label
          htmlFor="naver-place-link"
          className="text-[13px] font-semibold text-cart-ink flex items-center gap-1.5"
        >
          <MapPin className="w-3.5 h-3.5 text-[hsl(var(--lime))]" />
          네이버 지도 링크로 불러오기
        </label>
        <div className="flex gap-2">
          <input
            id="naver-place-link"
            type="text"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onImport();
              }
            }}
            placeholder="https://naver.me/… 링크나 공유 글 전체"
            className={inputCls}
            autoFocus
          />
          <button
            type="button"
            onClick={onImport}
            disabled={importing || !link.trim()}
            className="shrink-0 px-3 rounded-md bg-[hsl(var(--lime))] text-[12px] font-semibold text-black disabled:opacity-40 flex items-center gap-1.5"
          >
            {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            주소 불러오기
          </button>
        </div>
        <p className="text-[11px] text-cart-ink-40">
          네이버 지도에서 매장을 찾아 「공유」를 누르고 「링크 복사」한 걸 붙여 넣어 주세요.
        </p>
        {importMsg && (
          <p
            role={importMsg.ok ? "status" : "alert"}
            className={
              importMsg.ok
                ? "text-[11px] text-[hsl(var(--lime))] flex items-start gap-1"
                : "text-[11px] text-red-500"
            }
          >
            {importMsg.ok && <Check className="w-3 h-3 mt-[1px] shrink-0" strokeWidth={2.5} />}
            {importMsg.ok ? `불러왔어요: ${importMsg.text} · 아래 지도에서 핀을 확인해 주세요.` : importMsg.text}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label className="text-[13px] font-semibold text-cart-ink">
          링크가 없으면 주소로 검색
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onSearch();
              }
            }}
            placeholder="예: 강남구 테헤란로 123"
            className={inputCls}
          />
          <button
            type="button"
            onClick={onSearch}
            disabled={searching || !query.trim()}
            className="shrink-0 whitespace-nowrap px-3 rounded-md border border-cart-rule text-[12px] tracking-[0.18em] text-cart-ink-60 disabled:opacity-40 flex items-center gap-1.5"
          >
            {searching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            검색
          </button>
        </div>
        <p className="text-[11px] text-cart-ink-40">
          도로명/지번이 정확하면 자동으로 핀이 이동해요. 검색이 안되면 아래
          지도에서 직접 핀을 찍거나 드래그해 위치를 지정할 수 있어요.
        </p>
        {searchErr && <p className="text-[11px] text-red-500">{searchErr}</p>}
      </div>

      <CrewLocationPickerMap
        value={pin}
        height={300}
        onChange={(next) => {
          setPin({ lat: next.lat, lng: next.lng, address: next.address });
          if (next.address) {
            onCommit({
              lat: next.lat,
              lng: next.lng,
              main_address: next.address,
            });
          } else {
            // Address not resolved — still commit coords; user can type
            // the address manually in the field below.
            onCommit({
              lat: next.lat,
              lng: next.lng,
              main_address: "",
            });
          }
        }}
      />

      <ValidatedField
        name="main_address"
        label="주소 (자동 입력 · 수정 가능)"
        control={control}
        errors={errors}
        required
      >
        <input
          type="text"
          {...register("main_address")}
          placeholder="지도에서 위치를 지정하면 자동으로 채워져요"
          className={inputCls}
        />
      </ValidatedField>
      <ValidatedField
        name="detail_address"
        label="상세 주소 (선택)"
        control={control}
        errors={errors}
      >
        <input
          type="text"
          {...register("detail_address")}
          placeholder="예: 2층, 101호 등"
          className={inputCls}
        />
      </ValidatedField>
    </div>
  );
}

const DAYS = ["월", "화", "수", "목", "금", "토", "일"] as const;
type DayKey = (typeof DAYS)[number];

function summarizeDays(selected: DayKey[]): string {
  if (selected.length === 0) return "";
  if (selected.length === 7) return "매일";
  // Preserve calendar order (월→일) regardless of click order.
  const ordered = DAYS.filter((d) => selected.includes(d));
  // Detect contiguous runs (e.g. 월·화·수 → 월–수)
  const runs: DayKey[][] = [];
  let cur: DayKey[] = [];
  ordered.forEach((d) => {
    const idx = DAYS.indexOf(d);
    const last = cur[cur.length - 1];
    if (!last || DAYS.indexOf(last) === idx - 1) {
      cur.push(d);
    } else {
      runs.push(cur);
      cur = [d];
    }
  });
  if (cur.length) runs.push(cur);
  return runs
    .map((run) =>
      run.length >= 3 ? `${run[0]}–${run[run.length - 1]}` : run.join("·")
    )
    .join("·");
}

function composeBusinessHours(
  days: DayKey[],
  open: string,
  close: string,
  note: string
): string {
  const parts: string[] = [];
  const daySummary = summarizeDays(days);
  if (daySummary && open && close) {
    parts.push(`${daySummary} ${open}–${close}`);
  } else if (daySummary) {
    parts.push(daySummary);
  } else if (open && close) {
    parts.push(`${open}–${close}`);
  }
  const trimmedNote = note.trim();
  if (trimmedNote) parts.push(trimmedNote);
  return parts.join(" · ");
}

function BusinessHoursField({
  onChange,
}: {
  onChange: (composed: string) => void;
}) {
  const [days, setDays] = useState<DayKey[]>([]);
  const [openTime, setOpenTime] = useState("09:00");
  const [closeTime, setCloseTime] = useState("18:00");
  const [note, setNote] = useState("");

  useEffect(() => {
    onChange(composeBusinessHours(days, openTime, closeTime, note));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, openTime, closeTime, note]);

  const toggleDay = (d: DayKey) =>
    setDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
    );

  const allSelected = days.length === 7;
  const weekdaysSelected =
    days.length === 5 &&
    (["월", "화", "수", "목", "금"] as DayKey[]).every((d) =>
      days.includes(d)
    );

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label className="text-[13px] font-semibold text-cart-ink">
          영업 요일 (선택)
        </label>
        <div className="flex flex-row flex-nowrap gap-1.5 w-full">
          {DAYS.map((d) => {
            const active = days.includes(d);
            const isWeekend = d === "토" || d === "일";
            return (
              <button
                key={d}
                type="button"
                onClick={() => toggleDay(d)}
                className={`h-9 flex-1 basis-0 min-w-0 rounded-md border text-sm transition-colors ${
                  active
                    ? "border-[hsl(var(--lime))] bg-[hsl(var(--lime))] text-[hsl(var(--lime-foreground))]"
                    : "border-cart-rule text-cart-ink-60"
                } ${isWeekend && !active ? "text-red-400" : ""}`}
              >
                {d}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => setDays(allSelected ? [] : [...DAYS])}
            className="px-2.5 py-1 rounded-md border border-cart-rule text-[11px] tracking-[0.18em] text-cart-ink-60"
          >
            {allSelected ? "전체 해제" : "매일"}
          </button>
          <button
            type="button"
            onClick={() =>
              setDays(
                weekdaysSelected
                  ? []
                  : (["월", "화", "수", "목", "금"] as DayKey[])
              )
            }
            className="px-2.5 py-1 rounded-md border border-cart-rule text-[11px] tracking-[0.18em] text-cart-ink-60"
          >
            평일
          </button>
          <button
            type="button"
            onClick={() => setDays(["토", "일"])}
            className="px-2.5 py-1 rounded-md border border-cart-rule text-[11px] tracking-[0.18em] text-cart-ink-60"
          >
            주말
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-[13px] font-semibold text-cart-ink">
            오픈
          </label>
          <input
            type="time"
            value={openTime}
            onChange={(e) => setOpenTime(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-[13px] font-semibold text-cart-ink">
            마감
          </label>
          <input
            type="time"
            value={closeTime}
            onChange={(e) => setCloseTime(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-[13px] font-semibold text-cart-ink">
          비고 · 예외 (선택)
        </label>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder="예: 격주 화요일 휴무, 공휴일 휴무, 매월 첫째 주 월요일 휴무"
          className={inputCls}
        />
        <p className="text-[11px] text-cart-ink-40">
          요일/시간으로 표현하기 어려운 휴무 패턴이나 변동 사항을 자유롭게 적어
          주세요.
        </p>
      </div>

      <div className="rounded-md border border-cart-rule/60 bg-cart-paper/40 px-3 py-2">
        <p className="text-[11px] tracking-[0.18em] text-cart-ink-40">
          미리보기
        </p>
        <p className="text-sm text-cart-ink mt-1 break-keep">
          {composeBusinessHours(days, openTime, closeTime, note) || (
            <span className="text-cart-ink-40">
              아직 입력된 영업시간이 없어요
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

interface ValidatedFieldProps {
  name: FormField;
  label: string;
  control: Control<FormValues>;
  errors: FieldErrors<FormValues>;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}

function ValidatedField({
  name,
  label,
  control,
  errors,
  required,
  hint,
  children,
}: ValidatedFieldProps) {
  const value = useWatch({ control, name }) as unknown;
  const debounced = useDebounced(value, 300);
  const error = errors[name]?.message as string | undefined;

  const hasValue =
    debounced !== undefined &&
    debounced !== null &&
    String(debounced).trim().length > 0;
  const showCheck = hasValue && !error;
  // 빈 필수 칸도 「다음」을 누르면(trigger) 오류가 생긴다 — 값이 없어도 오류는 보여 준다.
  const showError = !!error;

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <label className="text-[13px] font-semibold text-cart-ink">
          {label} {required && <span className="text-[hsl(var(--lime))]">*</span>}
        </label>
        {showCheck && (
          <Check
            className="w-3.5 h-3.5 text-[hsl(var(--lime))]"
            strokeWidth={2.2}
          />
        )}
        {showError && (
          <X className="w-3.5 h-3.5 text-red-500" strokeWidth={2.2} />
        )}
      </div>
      {children}
      {hint && !showError && (
        <p className="text-[12px] leading-relaxed text-cart-ink-40">{hint}</p>
      )}
      {showError && <p className="text-[12px] text-red-500">{error}</p>}
    </div>
  );
}

// ----- 러너 혜택 단계 도우미 -----

/** 사장님이 고르기 쉽게 보여 주는 예시. 누르면 아무것도 바뀌지 않는다(읽기 전용). */
function OfferExamples() {
  const examples = [
    { label: "크루원 누구나", title: "아메리카노 10% 할인", conditions: "1인 1회" },
    { label: "러닝 인증", title: "음료 사이즈업", conditions: "오늘 달린 기록을 보여 주면" },
    { label: "크루 단체", title: "감자튀김 하나 서비스", conditions: "정기런 끝나고 4명 이상 오면" },
  ];
  return (
    <details className="rounded-lg border border-cart-rule px-3 py-2 text-[13px] text-cart-ink-60">
      <summary className="cursor-pointer select-none font-semibold text-cart-ink">
        다른 매장은 이렇게 정해요
      </summary>
      <ul className="mt-2 space-y-1.5 pb-1">
        {examples.map((e) => (
          <li key={e.title}>
            <span className="mr-1.5 rounded-full border border-cart-rule px-2 py-0.5 text-[11px]">
              {e.label}
            </span>
            <span className="text-cart-ink">{e.title}</span>
            <span className="text-cart-ink-40"> · {e.conditions}</span>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-cart-ink-40">
        표시와 조건은 사장님이 자유롭게 적어요. 확인은 매장에서 직접 해요.
      </p>
    </details>
  );
}

/** 입력 중 미리보기 — 앱 매장 목록 카드 + 혜택 카드. /store/intro 와 같은 컴포넌트다. */
function RegisterAppPreview({
  control,
  photoUrl,
}: {
  control: Control<FormValues>;
  photoUrl: string | null;
}) {
  const [name, category, mainAddress, offers] = useWatch({
    control,
    name: ["name", "category", "main_address", "offers"],
  }) as [string, StoreCategory, string, StoreOfferDraft[] | undefined];
  const list = (offers ?? []).map((o) => ({
    label: o.label?.trim() || null,
    title: o.title ?? "",
    conditions: o.conditions?.trim() || null,
  }));
  const area = parseStoreRegion(mainAddress).sigungu;
  const meta = [STORE_CATEGORY_LABELS[category] ?? "", area].filter(Boolean).join(" · ");
  return (
    <section aria-label="앱에서 이렇게 보여요" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[13px] font-semibold text-cart-ink">앱에서 이렇게 보여요</h3>
        <a
          href="/store/intro"
          target="_blank"
          rel="noopener"
          className="text-[12px] text-cart-ink-60 underline underline-offset-2"
        >
          전체 화면 체험
        </a>
      </div>
      <div className={`${appPreviewStyles.app} space-y-3 rounded-[24px] p-3`}>
        <p className="px-1 text-[12px] text-[#aeb0b6]">매장 목록</p>
        <AppStoreListItem name={name} meta={meta} offers={list} photoUrl={photoUrl} />
        <p className="px-1 pt-1 text-[12px] text-[#aeb0b6]">매장 상세 · 혜택 {list.length}개</p>
        {list.map((o, i) => (
          <AppOfferCard key={i} offer={o} />
        ))}
      </div>
      <p className="text-[11px] text-cart-ink-40">예시 화면이에요. 앱 「혜택」 메뉴는 곧 열려요.</p>
    </section>
  );
}
