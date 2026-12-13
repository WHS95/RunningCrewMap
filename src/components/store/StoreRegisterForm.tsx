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
import { Check, X, ChevronLeft, Loader2, MapPin, Upload } from "lucide-react";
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
import {
  AppAmenityCard,
  AppOfferCard,
  AppStoreListItem,
  appPreviewStyles,
} from "./appPreview/AppPreview";
import { AmenityPicker, OfferModeChoice, type OfferMode } from "./StoreAmenities";
import { cleanAmenities } from "@/lib/store/amenities";
import { StorePhotosUpload, type StorePhotoSlot } from "./StorePhotosUpload";
import CrewLocationPickerMap from "@/components/map/CrewLocationPickerMap";
import { LogoCropDialog } from "@/components/dialog/LogoCropDialog";
import { StorePlaceLookup } from "./StorePlaceLookup";
import { BusinessHoursEditor } from "./BusinessHoursEditor";
import {
  composeBusinessHours,
  emptyHoursDraft,
  type BusinessHoursDraft,
} from "@/lib/store/businessHours";
import type { NaverPlaceResult } from "@/lib/server/naverPlace";
import { lookupNaverPlaceAction } from "@/app/actions/naverPlace";
import { KickerLabel } from "@/components/design/cartographic";

const Schema = z
  .object({
    name: z.string().min(1, "이름을 입력해 주세요").max(100, "100자 이내"),
    // 링크로 불러왔는데 업종을 모르면 빈 값으로 두고 사장님이 고르게 한다.
    category: z.enum(STORE_CATEGORIES, { errorMap: () => ({ message: "업종을 골라 주세요" }) }),
    main_address: z
      .string()
      .min(2, "주소를 정확히 입력해 주세요")
      .max(200, "200자 이내"),
    detail_address: z.string().max(200).optional(),
    description: z
      .string()
      .min(1, "매장 소개를 입력해 주세요")
      .max(500, "500자 이내"),
    // 「할인 혜택 넣기 / 할인 없이 러너 환영만」(2026-12-12). 할인이면 혜택 1~3개 + 매장 확인 번호,
    // 할인 없음이면 러너 편의 1개 이상 — 아래 superRefine 과 혜택 단계 검사(checkOffersStep)가 본다.
    // 기존 verification_method · reward_description 두 칸은 서버(registerStore)가 이 값에서 문장으로 만든다.
    offer_mode: z.enum(["discount", "welcome"]),
    offers: z.array(z.any()),
    amenities: z.array(z.string()),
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
    confirm_code: z.string().optional(),
    league_listing: z.boolean(),
  })
  .refine((v) => !!v.contact || !!v.instagram, {
    message: "연락처 또는 인스타그램 중 하나는 필수입니다.",
    path: ["contact"],
  })
  .superRefine((v, ctx) => {
    if (v.offer_mode === "welcome") {
      if (cleanAmenities(v.amenities).length === 0)
        ctx.addIssue({ code: "custom", message: "러너 편의를 하나 이상 골라 주세요", path: ["amenities"] });
      return;
    }
    const r = StoreOffersRegisterSchema.safeParse(v.offers);
    if (!r.success)
      for (const i of r.error.issues)
        ctx.addIssue({ code: "custom", message: i.message, path: ["offers", ...i.path] });
    const c = v.confirm_code ?? "";
    if (!CONFIRM_CODE_PATTERN.test(c))
      ctx.addIssue({ code: "custom", message: "숫자 4자리로 정해 주세요", path: ["confirm_code"] });
    else if (WEAK_4DIGIT_CODES.has(c))
      ctx.addIssue({ code: "custom", message: "너무 쉬운 번호예요. 다른 번호로 정해 주세요", path: ["confirm_code"] });
    else if (c === v.pin)
      ctx.addIssue({ code: "custom", message: "수정용 PIN과 다른 번호로 정해 주세요", path: ["confirm_code"] });
  });

type FormValues = z.infer<typeof Schema>;
type FormField = keyof FormValues;

interface StepDef {
  title: string;
  hint?: string;
  fields: FormField[];
  validateExtra?: (s: { mainImage: File | null }) => string | null;
}

// 첫 화면은 네이버 지도 링크(2026-12-13). 링크로 들어오면 「불러온 정보 확인」 한 단계,
// 「링크 없이 직접 적기」로 들어오면 지금까지처럼 「기본 정보 → 위치」 두 단계를 거친다.
type StepKey =
  | "link"
  | "confirm"
  | "basic"
  | "location"
  | "photo"
  | "about"
  | "offers"
  | "hours"
  | "extras"
  | "pins";
type Entry = "link" | "manual";

const STEPS: Record<StepKey, StepDef> = {
  link: {
    title: "네이버 지도 링크",
    hint: "네이버 지도 링크를 붙여 넣으면 매장 이름 · 주소 · 연락처 · 영업시간을 채워 드려요.",
    fields: [],
  },
  confirm: {
    title: "불러온 정보 확인",
    hint: "네이버 지도에서 불러온 정보예요. 다른 곳이 있으면 고쳐 주세요.",
    fields: ["name", "category", "main_address", "detail_address"],
  },
  basic: {
    title: "매장 기본 정보",
    hint: "매장 이름과 업종부터 적어 주세요. 러너가 목록에서 가장 먼저 보는 정보예요.",
    fields: ["name", "category"],
  },
  location: {
    title: "매장 위치",
    hint: "주소를 검색하거나 지도에서 핀을 옮겨 주세요.",
    fields: ["main_address", "detail_address"],
  },
  photo: {
    title: "대표 사진",
    hint: "매장 목록과 지도에 보이는 사진 한 장이에요. 가게 외관이나 대표 메뉴가 잘 보이면 좋아요.",
    fields: [],
    validateExtra: (s) =>
      s.mainImage ? null : "대표 사진을 한 장 골라 주세요.",
  },
  about: {
    title: "매장 소개",
    hint: "러너에게 어떤 곳인지 알려 주세요. 러닝 끝나고 들르기 좋은 이유를 적으면 좋아요.",
    fields: ["description", "owner_message"],
  },
  offers: {
    title: "러너 혜택",
    hint: "할인을 넣을지 먼저 골라 주세요. 할인은 등록 뒤에도 언제든 더할 수 있어요.",
    // 할인 방식에 따라 검사가 달라서 checkOffersStep 이 따로 본다.
    fields: [],
  },
  hours: {
    title: "영업 시간 · 연락처",
    hint: "연락처와 인스타그램 중 하나는 꼭 적어 주세요. 승인 안내를 여기로 드려요.",
    fields: ["business_hours", "contact", "instagram"],
  },
  extras: {
    title: "링크 · 로고 · 추가 사진",
    hint: "모두 선택이에요. 비워 두고 넘어가도 돼요.",
    fields: ["naver_map_url", "event_post_url"],
  },
  pins: {
    title: "번호 정하기 · 앱 소개",
    hint: "번호 두 개를 정해요. 수정용 PIN은 사장님만, 매장 확인 번호는 직원도 알아야 해요. 두 번호는 서로 달라야 해요.",
    fields: ["pin", "confirm_code", "league_listing"],
  },
};

const PATHS: Record<Entry, StepKey[]> = {
  link: ["link", "confirm", "photo", "about", "offers", "hours", "extras", "pins"],
  manual: ["link", "basic", "location", "photo", "about", "offers", "hours", "extras", "pins"],
};

export function StoreRegisterForm() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  // 어느 길로 들어왔는지 — 단계 수와 순서가 다르다. 처음에는 링크 길로 센다.
  const [entry, setEntry] = useState<Entry>("link");
  // 마지막으로 링크에서 불러온 값. 다른 링크로 다시 불러오면 이 값으로 채웠던 칸을 바꾼다.
  const [imported, setImported] = useState<NaverPlaceResult | null>(null);
  // 「영업 시간 · 연락처」 단계 — 불러온 값이 있으면 확인만 하고, 누르면 고치는 칸을 연다.
  const [editHours, setEditHours] = useState(false);
  const path = PATHS[entry];
  const key = path[step] ?? "link";
  const TOTAL = path.length;
  const goTo = (k: StepKey) => setStep(Math.max(0, path.indexOf(k)));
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
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(Schema),
    mode: "onChange",
    defaultValues: {
      category: "cafe",
      // 화면 입력값(표시 칸이 빈 문자열 등)이라 스키마 결과 타입과 다르다 — 검증은 zod 가 한다.
      offers: [emptyOfferDraft()] as unknown as FormValues["offers"],
      offer_mode: "discount",
      amenities: [],
      league_listing: true,
    },
  });

  // 영업시간 초안 — 단계를 오가도 남도록 여기서 들고, 바뀔 때마다 business_hours 글로 만든다.
  const [hours, setHours] = useState<BusinessHoursDraft>(emptyHoursDraft);
  useEffect(() => {
    setValue("business_hours", composeBusinessHours(hours), { shouldDirty: true });
  }, [hours, setValue]);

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

  const offerMode = (useWatch({ control, name: "offer_mode" }) ?? "discount") as OfferMode;
  // 마지막 단계 — 할인 없이 등록하면 매장 확인 번호가 없다(혜택 사용 확인 흐름이 없다). 앱 소개는 고를 수 있다.
  const naverMapUrl = useWatch({ control, name: "naver_map_url" }) ?? "";
  const contactNow = useWatch({ control, name: "contact" }) ?? "";
  const instagramNow = useWatch({ control, name: "instagram" }) ?? "";
  // 링크로 불러온 영업시간 · 연락처가 있으면 그 단계에서 확인만 한다(연락처나 인스타그램이 있어야 넘어갈 수 있다).
  const hoursReview =
    key === "hours" &&
    entry === "link" &&
    !!imported &&
    !editHours &&
    !!(contactNow.trim() || instagramNow.trim());
  const current: StepDef =
    key === "pins" && offerMode === "welcome"
      ? { ...STEPS.pins, title: "수정용 PIN · 앱 소개", hint: "매장 정보를 고칠 때 쓰는 번호를 정하고, 리그 앱 소개를 골라 주세요." }
      : hoursReview
        ? { ...STEPS.hours, hint: "네이버 지도에서 불러온 영업시간 · 연락처예요. 맞는지 확인해 주세요. 승인 안내는 연락처나 인스타그램으로 드려요." }
        : STEPS[key];

  /**
   * 링크에서 불러온 값으로 칸을 채운다. 처음엔 빈 칸을 채우고, 다른 링크로 다시 불러오면
   * 앞 링크로 채웠던 칸(사장님이 고치지 않은 칸)과 이름 · 주소 · 핀 · 네이버 지도 링크를 바꾼다.
   */
  function applyImport(place: NaverPlaceResult) {
    const prev = imported;
    const opts = { shouldValidate: true, shouldDirty: true } as const;
    const replace = (field: "name" | "contact" | "instagram", next: string | null, before: string | null) => {
      const cur = getValues(field)?.trim() ?? "";
      if (next) {
        if (!cur || !prev || cur === (before ?? "")) setValue(field, next, opts);
      } else if (prev && cur && cur === (before ?? "")) {
        setValue(field, "", opts);
      }
    };
    // 이름은 네이버 표기로 바꾼다 — 확인 단계에서 고칠 수 있다.
    if (place.name) setValue("name", place.name, opts);
    else replace("name", null, prev?.name ?? null);
    replace("contact", place.phone, prev?.phone ?? null);
    replace("instagram", place.instagram ? `@${place.instagram}` : null, prev?.instagram ? `@${prev.instagram}` : null);
    // 업종은 확실할 때만 골라 두고, 모르면 비워서 사장님이 고르게 한다.
    setValue("category", (place.category ?? "") as FormValues["category"], { shouldDirty: true });
    if (place.hours) setHours(place.hours);
    else if (prev?.hours && composeBusinessHours(hours) === composeBusinessHours(prev.hours)) setHours(emptyHoursDraft());
    // 네이버 지도 링크는 언제나 이번 장소 것으로(장소 ID 를 못 찾았으면 비운다).
    setValue("naver_map_url", place.url ?? "", { shouldDirty: true });
    setCoords({ lat: place.lat, lng: place.lng });
    setValue("main_address", place.address, opts);
    if (prev) setValue("detail_address", "", { shouldDirty: true });
    clearErrors(["name", "category", "main_address"]);
    setImported(place);
    setEditHours(false);
    setEntry("link");
    setStep(PATHS.link.indexOf("confirm"));
  }

  function commitLocation(loc: { lat: number; lng: number; main_address: string; detail_address?: string }) {
    setCoords({ lat: loc.lat, lng: loc.lng });
    setValue("main_address", loc.main_address, { shouldValidate: true, shouldDirty: true });
    if (loc.detail_address !== undefined)
      setValue("detail_address", loc.detail_address, { shouldDirty: true });
  }

  function startManual() {
    setEntry("manual");
    setExtraErr(null);
    setStep(PATHS.manual.indexOf("basic"));
  }

  /** 혜택 단계 — 할인이면 혜택 1~3개(항목 검사), 할인 없음이면 편의 1개 이상. */
  function checkOffersStep(): boolean {
    clearErrors(["offers", "amenities"]);
    if (getValues("offer_mode") === "welcome") {
      if (cleanAmenities(getValues("amenities")).length > 0) return true;
      setError("amenities", { type: "custom", message: "러너 편의를 하나 이상 골라 주세요" });
      return false;
    }
    const r = StoreOffersRegisterSchema.safeParse(getValues("offers"));
    if (r.success) return true;
    for (const i of r.error.issues) {
      const path = ["offers", ...i.path].join(".") as "offers";
      setError(path, { type: "custom", message: i.message });
    }
    return false;
  }

  async function onNext() {
    setExtraErr(null);
    if (key === "offers" && !checkOffersStep()) return;
    // 연락처 · 인스타그램 둘 중 하나 — 객체 단위 refine 은 다른 단계 칸이 비어 있으면 돌지 않아서,
    // 여기서 직접 확인한다(안 하면 마지막 단계에서 신청 버튼이 아무 말 없이 멈춘다).
    if (key === "hours") {
      clearErrors("contact");
      if (!getValues("contact")?.trim() && !getValues("instagram")?.trim()) {
        setError("contact", { type: "custom", message: "연락처 또는 인스타그램 중 하나는 꼭 적어 주세요" });
        return;
      }
    }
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
      goTo("photo");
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
        goTo(entry === "link" ? "confirm" : "location");
        setSubmitting(false);
        return;
      }
      // 할인 없이 등록하면 혜택 · 확인 번호 · 앱 소개를 보내지 않는다(적어 둔 혜택 초안은 화면에만 남는다).
      const welcome = values.offer_mode === "welcome";
      const offers = welcome
        ? []
        : (values.offers as StoreOfferInput[]).map((o) => ({
            label: o.label ?? null,
            title: o.title,
            conditions: o.conditions ?? null,
          }));
      await storeService.createStore({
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
        amenities: cleanAmenities(values.amenities),
        confirm_code: welcome ? undefined : values.confirm_code,
        league_listing: values.league_listing,
      });
      // 표 쓰기 · 승인 대기 · PIN · 확인 번호 해싱 · 혜택 저장 · Discord 알림은
      // 서버 액션 registerStore 가 한 요청 안에서 처리한다.
      // 새 매장은 승인 전이라 상세(/store/[id])가 404 — 신청 완료 화면으로 보낸다.
      router.push("/store/register/done");
    } catch (e) {
      setTopErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  const isLast = step === TOTAL - 1;
  const progressPct = useMemo(() => ((step + 1) / TOTAL) * 100, [step, TOTAL]);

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

        {key === "link" && (
          <LinkEntryStep
            imported={entry === "link" ? imported : null}
            onImported={applyImport}
            onManual={startManual}
          />
        )}

        {key === "confirm" && (
          <div className="space-y-4">
            <ValidatedField
              name="name"
              label="매장 이름"
              control={control}
              errors={errors}
              required
              hint={imported?.name ? undefined : "네이버 지도에서 이름을 못 불러왔어요. 매장 이름을 적어 주세요."}
            >
              <input
                type="text"
                {...register("name")}
                placeholder="예: 바틀링커피"
                className={inputCls}
              />
            </ValidatedField>
            <ValidatedField
              name="category"
              label="업종"
              control={control}
              errors={errors}
              required
              hint={
                imported?.categoryName
                  ? imported.category
                    ? `네이버 업종: ${imported.categoryName} — ${CATEGORY_WITH_RO[imported.category]} 골라 뒀어요. 다르면 바꿔 주세요.`
                    : `네이버 업종: ${imported.categoryName} — 가장 가까운 업종을 골라 주세요.`
                  : "업종을 골라 주세요."
              }
            >
              <CategorySelect register={register} />
            </ValidatedField>
            <AddressStep
              control={control}
              register={register}
              errors={errors}
              initialCoords={coords}
              lookup="none"
              onCommit={commitLocation}
            />
            <ImportedExtras
              place={imported}
              hoursStep={path.indexOf("hours") + 1}
              onRelink={() => setStep(0)}
            />
          </div>
        )}

        {key === "basic" && (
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
              label="업종"
              control={control}
              errors={errors}
              required
            >
              <CategorySelect register={register} />
            </ValidatedField>
          </div>
        )}

        {key === "location" && (
          <AddressStep
            control={control}
            register={register}
            errors={errors}
            initialCoords={coords}
            lookup="search"
            onCommit={commitLocation}
          />
        )}

        {key === "photo" && (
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

        {key === "about" && (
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

        {key === "offers" && (
          <div className="space-y-5">
            <Controller
              name="offer_mode"
              control={control}
              render={({ field }) => (
                <OfferModeChoice
                  value={field.value as OfferMode}
                  onChange={(next) => {
                    field.onChange(next);
                    clearErrors(["offers", "amenities"]);
                  }}
                />
              )}
            />
            {offerMode === "discount" && (
              <>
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
              </>
            )}
            <Controller
              name="amenities"
              control={control}
              render={({ field }) => (
                <AmenityPicker
                  value={field.value ?? []}
                  onChange={(next) => {
                    field.onChange(next);
                    if (next.length > 0) clearErrors("amenities");
                  }}
                  required={offerMode === "welcome"}
                  error={errors.amenities?.message as string | undefined}
                />
              )}
            />
            <RegisterAppPreview control={control} photoUrl={mainImagePreview} />
          </div>
        )}

        {key === "hours" && hoursReview && (
          <HoursReview
            hoursText={composeBusinessHours(hours)}
            contact={contactNow}
            instagram={instagramNow}
            onEdit={() => setEditHours(true)}
          />
        )}

        {key === "hours" && !hoursReview && (
          <div className="space-y-4">
            <BusinessHoursEditor value={hours} onChange={setHours} />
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

        {key === "extras" && (
          <div className="space-y-4">
            {/* 링크로 들어와 네이버 지도 링크가 채워졌으면 다시 묻지 않고 보여만 준다. */}
            {entry === "link" && naverMapUrl ? (
              <div className="space-y-1">
                <p className="text-[13px] font-semibold text-cart-ink">네이버 지도 링크</p>
                <p className="break-all font-mono text-[12px] text-cart-ink-60">{naverMapUrl}</p>
                <p className="text-[12px] text-cart-ink-40">처음에 불러온 링크예요. 매장 상세에 「네이버 지도」 버튼으로 보여요.</p>
              </div>
            ) : (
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
            )}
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

        {key === "pins" && (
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
            {offerMode === "discount" && (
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
            )}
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
                {offerMode === "discount"
                  ? "승인되면 매장과 할인 혜택이 런하우스 리그 앱 「러너 환영 매장」 지도에도 보여요(곧 열려요)."
                  : "승인되면 매장과 러너 편의가 런하우스 리그 앱 「러너 환영 매장」 지도에도 보여요(곧 열려요). 앱에서는 할인 매장과 나눠 볼 수 있어요."}{" "}
                매장 수정 화면에서 언제든 끌 수 있어요.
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

      {/* nav — 첫 화면(링크)은 화면 안 버튼으로 넘어간다. 불러온 값이 있으면 「다음」으로 이어 갈 수 있다. */}
      {(key !== "link" || (entry === "link" && imported)) && (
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
        {/* key 를 따로 둔다 — 같은 DOM 버튼을 다시 쓰면 「다음」을 누르는 도중 type 이 submit 으로 바뀌어
            마지막 단계에 들어서자마자 양식이 제출되고(빈 PIN) 오류가 먼저 보였다. */}
        {isLast ? (
          <button
            key="submit"
            type="submit"
            disabled={submitting}
            className="flex-1 rounded-md bg-[hsl(var(--lime))] py-2.5 text-[13px] font-semibold text-[hsl(var(--lime-foreground))] disabled:opacity-50"
          >
            {submitting ? "등록하는 중…" : "매장 등록 신청"}
          </button>
        ) : (
          <button
            key="next"
            type="button"
            onClick={onNext}
            disabled={submitting}
            className="flex-1 rounded-md bg-[hsl(var(--lime))] py-2.5 text-[13px] font-semibold text-[hsl(var(--lime-foreground))] disabled:opacity-50"
          >
            다음
          </button>
        )}
      </div>
      )}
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
  /** "search": 주소 검색 칸을 위에 둔다(직접 적기). "none": 지도와 주소 칸만(링크로 불러온 뒤 확인). */
  lookup: "search" | "none";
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
  lookup,
  onCommit,
}: AddressStepProps) {
  const [pin, setPin] = useState<{
    lat: number;
    lng: number;
    address?: string;
  } | null>(
    initialCoords
      ? { lat: initialCoords.lat, lng: initialCoords.lng }
      : null
  );

  return (
    <div className="space-y-4">
      {lookup === "search" && (
        <StorePlaceLookup
          autoFocus
          showLink={false}
          onPlace={() => undefined}
          onAddress={({ lat, lng, address }) => {
            setPin({ lat, lng, address });
            onCommit({ lat, lng, main_address: address });
          }}
        />
      )}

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
        label={lookup === "none" ? "주소" : "주소 (자동 입력 · 수정 가능)"}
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

// ----- 첫 화면 · 불러온 정보 도우미 (2026-12-13) -----

// 「카페로 · 식당으로」 — 받침에 따라 조사가 달라 붙여 둔다.
const CATEGORY_WITH_RO: Record<StoreCategory, string> = {
  cafe: "카페로",
  restaurant: "식당으로",
  pub: "주점으로",
  other: "기타로",
};

const MANUAL_HINT = " 아래 「링크 없이 직접 적기」로 이어 갈 수 있어요.";

/** 첫 화면 — 네이버 지도 링크 하나. 불러오면 확인 단계로, 못 읽으면 직접 적기로 이어 간다. */
function LinkEntryStep({
  imported,
  onImported,
  onManual,
}: {
  /** 앞서 링크로 불러온 값(되돌아왔을 때 보여 준다) */
  imported: NaverPlaceResult | null;
  onImported: (place: NaverPlaceResult) => void;
  onManual: () => void;
}) {
  const [link, setLink] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function onImport() {
    if (!link.trim() || loading) return;
    setErr(null);
    setLoading(true);
    try {
      const res = await lookupNaverPlaceAction(link);
      if (!res.ok) {
        setErr(res.error + MANUAL_HINT);
        return;
      }
      onImported(res.place);
    } catch {
      setErr("네트워크 오류로 불러오지 못했어요. 다시 시도해 주세요." + MANUAL_HINT);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <label
          htmlFor="naver-place-link"
          className="flex items-center gap-1.5 text-[13px] font-semibold text-cart-ink"
        >
          <MapPin className="h-3.5 w-3.5 text-[hsl(var(--lime))]" />
          네이버 지도 링크
        </label>
        <input
          id="naver-place-link"
          type="text"
          inputMode="url"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            if (err) setErr(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onImport();
            }
          }}
          placeholder="https://naver.me/… 링크나 공유 글 전체"
          autoFocus
          className={inputCls}
        />
        <p className="text-[12px] leading-relaxed text-cart-ink-40">
          네이버 지도 앱에서 매장을 찾아 「공유」 → 「링크 복사」한 걸 붙여 넣어 주세요. naver.me 짧은 링크도,
          map.naver.com 주소도 돼요.
        </p>
        <button
          type="button"
          onClick={onImport}
          disabled={loading || !link.trim()}
          className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[hsl(var(--lime))] py-2.5 text-[13px] font-semibold text-[hsl(var(--lime-foreground))] disabled:opacity-40"
        >
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {loading ? "불러오는 중…" : "매장 정보 불러오기"}
        </button>
        {err && (
          <p role="alert" className="text-[12px] leading-relaxed text-red-500">
            {err}
          </p>
        )}
        {!err && imported && (
          <p role="status" className="flex items-start gap-1 text-[12px] text-[hsl(var(--lime))]">
            <Check className="mt-[2px] h-3 w-3 shrink-0" strokeWidth={2.5} />
            {`불러온 매장: ${imported.name ? `${imported.name} · ` : ""}${imported.address}. 「다음」으로 이어 가거나 다른 링크를 붙여 넣어 주세요.`}
          </p>
        )}
      </div>

      <div className="flex items-center gap-3 text-[11px] text-cart-ink-40" aria-hidden="true">
        <span className="h-px flex-1 bg-cart-rule" />
        또는
        <span className="h-px flex-1 bg-cart-rule" />
      </div>

      <div className="space-y-1.5">
        <button
          type="button"
          onClick={onManual}
          className="w-full rounded-md border border-cart-rule py-2.5 text-[13px] font-semibold text-cart-ink"
        >
          링크 없이 직접 적기
        </button>
        <p className="text-center text-[12px] text-cart-ink-40">
          매장 이름 · 업종을 적고, 주소를 검색하거나 지도에 핀을 찍어요.
        </p>
      </div>
    </div>
  );
}

function CategorySelect({ register }: { register: ReturnType<typeof useForm<FormValues>>["register"] }) {
  return (
    <select {...register("category")} className={inputCls}>
      <option value="" disabled>
        업종을 골라 주세요
      </option>
      {STORE_CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {STORE_CATEGORY_LABELS[c]}
        </option>
      ))}
    </select>
  );
}

/** 확인 단계 아래 — 함께 불러온 칸과 다시 불러오기. */
function ImportedExtras({
  place,
  hoursStep,
  onRelink,
}: {
  place: NaverPlaceResult | null;
  hoursStep: number;
  onRelink: () => void;
}) {
  if (!place) return null;
  const got = [place.phone && "연락처", place.instagram && "인스타그램", place.hours && "영업시간"].filter(
    (v): v is string => !!v
  );
  return (
    <div className="space-y-1.5 rounded-md border border-cart-rule p-3 text-[12px] leading-relaxed text-cart-ink-60">
      <p>
        {got.length > 0
          ? `${got.join(" · ")}도 불러왔어요. ${hoursStep}단계에서 확인해요.`
          : `네이버 지도에 연락처 · 영업시간이 없어서 ${hoursStep}단계에서 적어요.`}
      </p>
      <button type="button" onClick={onRelink} className="text-cart-ink underline underline-offset-2">
        다른 링크로 다시 불러오기
      </button>
    </div>
  );
}

/** 「영업 시간 · 연락처」 — 링크로 불러온 값이 있으면 확인만 한다. */
function HoursReview({
  hoursText,
  contact,
  instagram,
  onEdit,
}: {
  hoursText: string;
  contact: string;
  instagram: string;
  onEdit: () => void;
}) {
  const rows: Array<[string, string]> = [
    ["영업시간", hoursText],
    ["연락처", contact.trim()],
    ["인스타그램", instagram.trim()],
  ];
  return (
    <div className="space-y-3">
      <dl className="divide-y divide-cart-rule rounded-md border border-cart-rule">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-3 px-3 py-2.5">
            <dt className="w-[72px] shrink-0 text-[12px] text-cart-ink-40">{k}</dt>
            <dd className={v ? "min-w-0 whitespace-pre-wrap break-words text-[13px] text-cart-ink" : "text-[13px] text-cart-ink-40"}>
              {v || "비어 있어요"}
            </dd>
          </div>
        ))}
      </dl>
      <button
        type="button"
        onClick={onEdit}
        className="w-full rounded-md border border-cart-rule py-2 text-[13px] text-cart-ink"
      >
        영업시간 · 연락처 고치기
      </button>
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
  const [name, category, mainAddress, offersRaw, mode, amenities] = useWatch({
    control,
    name: ["name", "category", "main_address", "offers", "offer_mode", "amenities"],
  }) as [string, StoreCategory, string, StoreOfferDraft[] | undefined, OfferMode, string[] | undefined];
  const offers = mode === "welcome" ? [] : offersRaw;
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
        <AppStoreListItem
          name={name}
          meta={meta}
          offers={list}
          amenities={amenities ?? []}
          photoUrl={photoUrl}
        />
        <p className="px-1 pt-1 text-[12px] text-[#aeb0b6]">
          {list.length > 0 ? `매장 상세 · 혜택 ${list.length}개` : "매장 상세"}
        </p>
        {list.map((o, i) => (
          <AppOfferCard key={i} offer={o} />
        ))}
        <AppAmenityCard amenities={amenities ?? []} />
      </div>
      <p className="text-[11px] text-cart-ink-40">예시 화면이에요. 앱 「혜택」 메뉴는 곧 열려요.</p>
    </section>
  );
}
