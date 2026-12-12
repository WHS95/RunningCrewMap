"use client";

// 매장 수정 화면 — 사장님(PIN 세션 · edit_token)과 관리자(/admin/store/edit)가 같이 쓴다. (2026-12-12 탭 구조)
//
// 등록 양식(StoreRegisterForm)에서 받는 항목을 모두 고칠 수 있다. 항목은 탭으로 나누고, 탭마다 저장한다.
// 탭 하나가 서버 액션 하나(또는 둘)에 맞물린다:
//   기본 정보 · 영업 · 연락   → updateStoreByToken (글 칸)
//   위치                       → updateStoreByToken (location + 네이버 지도 링크) — 주소·좌표가 바뀌면 서버가 is_visible=false
//   사진                       → storeService.updateStore → updateStoreImages (대표 · 로고 · 추가 사진과 순서)
//   혜택                       → updateStoreLeagueSettings (혜택) + 혜택이 없을 때 옛 두 칸
//   번호 · 앱                  → updateStoreLeagueSettings (확인 번호 · 리그 앱 소개) + setStorePin (수정용 PIN, 사장님만)
// 탭 패널은 처음 열 때 그리고 그 뒤로는 숨기기만 한다 — 저장하지 않은 값과 지도가 탭을 바꿔도 남는다.
// 저장에 성공한 탭만 「저장된 값」을 새로 잡는다. 다른 탭에서 고친 값은 그대로 남아 각자 저장한다.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Check, ImagePlus, Upload } from "lucide-react";
import {
  STORE_CATEGORIES,
  STORE_CATEGORY_LABELS,
  type StoreCategory,
} from "@/lib/types/store";
import { storeService } from "@/lib/services/store.service";
import { setStorePin, updateStoreByToken } from "@/app/actions/store";
import { updateStoreLeagueSettings } from "@/app/actions/storeLeague";
import {
  CONFIRM_CODE_PATTERN,
  RUNNER_WELCOME_REQUIRED,
  StoreOffersEditSchema,
  hasActiveOffer,
  WEAK_4DIGIT_CODES,
  type StoreOffer,
  type StoreOfferInput,
} from "@/lib/store/offers";
import {
  composeBusinessHours,
  parseBusinessHours,
  type BusinessHoursDraft,
} from "@/lib/store/businessHours";
import { cleanAmenities, type StoreAmenity } from "@/lib/store/amenities";
import { AmenityPicker, OfferModeChoice, type OfferMode } from "./StoreAmenities";
import {
  StoreOffersEditor,
  draftFromOffer,
  emptyOfferDraft,
  type OfferFieldErrors,
  type StoreOfferDraft,
} from "./StoreOffersEditor";
import { StorePhotosUpload, type StorePhotoSlot } from "./StorePhotosUpload";
import { StorePlaceLookup } from "./StorePlaceLookup";
import { BusinessHoursEditor } from "./BusinessHoursEditor";
import CrewLocationPickerMap from "@/components/map/CrewLocationPickerMap";
import { LogoCropDialog } from "@/components/dialog/LogoCropDialog";
import { KickerLabel } from "@/components/design/cartographic";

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
    /** 러너 편의 칩 (2026-12-12) */
    amenities?: string[];
  };
}

// ----- 탭 -----

type TabKey = "basic" | "location" | "hours" | "photos" | "offers" | "codes";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "basic", label: "기본 정보" },
  { key: "location", label: "위치" },
  { key: "hours", label: "영업 · 연락" },
  { key: "photos", label: "사진" },
  { key: "offers", label: "혜택" },
  { key: "codes", label: "번호 · 앱" },
];

// ----- 값 -----

type TextKey =
  | "name"
  | "category"
  | "description"
  | "owner_message"
  | "contact"
  | "instagram"
  | "naver_map_url"
  | "event_post_url"
  | "verification_method"
  | "reward_description";

/** 탭별로 updateStoreByToken 에 보내는 글 칸. */
const TAB_TEXT_KEYS: Partial<Record<TabKey, TextKey[]>> = {
  basic: ["name", "category", "description", "owner_message"],
  location: ["naver_map_url"],
  hours: ["contact", "instagram", "event_post_url"],
  offers: ["verification_method", "reward_description"],
};

interface FormValues extends Record<TextKey, string> {
  offers: StoreOfferDraft[];
  league_listing: boolean;
  confirm_code: string;
  /** 혜택 탭 — 확인 번호가 없는 매장이 할인 혜택을 켤 때 함께 정한다. */
  offers_confirm_code: string;
  new_pin: string;
  new_pin_confirm: string;
}

interface Loc {
  lat: number;
  lng: number;
  main_address: string;
  detail_address: string;
}

/** 마지막으로 저장된(서버에 있는) 값 — 탭마다 「저장 안 함」 표시와 보낼 칸을 정한다. */
interface Saved {
  text: Record<TextKey, string>;
  business_hours: string;
  location: Loc;
  offers: StoreOfferDraft[];
  league_listing: boolean;
  has_confirm_code: boolean;
  confirm_code_set_at: string | null;
  amenities: StoreAmenity[];
  main_image_url: string | null;
  logo_url: string | null;
  photos: string[];
}

const norm = (v: string | null | undefined) => (v ?? "").replace(/\r\n?/g, "\n").trim();

/** 비교용 — 화면 값과 저장된 값을 같은 모양으로 맞춘다. */
function normalizeOffers(list: StoreOfferDraft[]): string {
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

function offersToInput(list: StoreOfferDraft[]): StoreOfferInput[] {
  return list.map((o) => ({
    id: o.id,
    label: o.label?.trim() || null,
    title: o.title,
    conditions: o.conditions?.trim() || null,
    is_active: o.is_active !== false,
  }));
}

const isWeak = (v: string) => WEAK_4DIGIT_CODES.has(v);
/** 링크 칸 — 저장된 값과 같으면 검사하지 않는다(예전 http 링크가 있어도 다른 칸은 저장되게, 서버와 같은 규칙). */
const urlOrEmpty = (savedValue: string) =>
  z
    .string()
    .trim()
    .refine(
      (v) => v === "" || v === savedValue.trim() || /^https:\/\/[^\s]+\.[^\s]+/.test(v),
      "https:// 로 시작하는 주소를 넣어 주세요"
    );

/** 서버 액션 오류 문구 — updateStoreByToken · updateStoreImages 는 권한 오류를 "unauthorized" 로 준다. */
function errorText(e: string | undefined, fallback: string): string {
  if (e === "unauthorized") return "권한이 없어요. 수정 링크를 다시 열거나 매장 PIN으로 다시 로그인해 주세요.";
  return e || fallback;
}

/** zod 오류 → { "offers.0.title": "…" } */
function issuesToMap(e: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of e.issues) {
    const k = i.path.join(".");
    if (!(k in out)) out[k] = i.message;
  }
  return out;
}

export function StoreEditForm({
  storeId,
  token,
  initial,
  canChangePin = false,
  stickyTop = "0px",
}: {
  storeId: string;
  token?: string | null;
  initial: StoreEditInitial;
  /** 수정용 PIN 바꾸기 칸 — 사장님 화면만(관리자는 PIN 을 정하지 않는다). */
  canChangePin?: boolean;
  /** 탭 줄이 붙는 위치 — 사장님 화면은 고정 헤더 아래(3.5rem), 관리자 화면은 헤더가 없어 0. */
  stickyTop?: string;
}) {
  const router = useRouter();
  const isOwner = canChangePin;

  // ----- 처음 값 -----
  const league = initial.league ?? {
    offers: [],
    league_listing: false,
    has_confirm_code: false,
    confirm_code_set_at: null,
    amenities: [],
  };
  const initialAmenities = cleanAmenities(league.amenities);
  const initialText: Record<TextKey, string> = {
    name: initial.name ?? "",
    category: initial.category,
    description: initial.description ?? "",
    owner_message: initial.owner_message ?? "",
    contact: initial.contact ?? "",
    instagram: initial.instagram ?? "",
    naver_map_url: initial.naver_map_url ?? "",
    event_post_url: initial.event_post_url ?? "",
    verification_method: initial.verification_method ?? "",
    reward_description: initial.reward_description ?? "",
  };
  const initialLoc: Loc = {
    lat: initial.location.latitude,
    lng: initial.location.longitude,
    main_address: initial.location.main_address ?? "",
    detail_address: initial.location.detail_address ?? "",
  };
  const initialPhotos = initial.photos.map((p) => p.photo_url);

  const [saved, setSaved] = useState<Saved>(() => ({
    text: initialText,
    business_hours: norm(initial.business_hours),
    location: initialLoc,
    offers: league.offers.map(draftFromOffer),
    league_listing: league.league_listing,
    has_confirm_code: league.has_confirm_code,
    confirm_code_set_at: league.confirm_code_set_at,
    amenities: initialAmenities,
    main_image_url: initial.main_image_url ?? null,
    logo_url: initial.logo_url ?? null,
    photos: initialPhotos,
  }));

  const { register, control, getValues, setValue } = useForm<FormValues>({
    defaultValues: {
      ...initialText,
      offers: league.offers.map(draftFromOffer),
      league_listing: league.league_listing,
      confirm_code: "",
      offers_confirm_code: "",
      new_pin: "",
      new_pin_confirm: "",
    },
  });
  const values = useWatch({ control }) as FormValues;

  // 러너 편의 칩 · 할인 방식 (2026-12-12)
  const [amenities, setAmenities] = useState<StoreAmenity[]>(initialAmenities);
  const [offerMode, setOfferMode] = useState<OfferMode>(
    initialAmenities.length > 0 && !hasActiveOffer(league.offers) ? "welcome" : "discount"
  );

  // 위치
  const [loc, setLoc] = useState<Loc>(initialLoc);
  // 영업시간 — 저장된 글을 요일별로 읽을 수 있으면 요일별 입력, 아니면 옛 글을 지우지 않게 글 칸으로 둔다.
  const parsedHours = useMemo(() => parseBusinessHours(initial.business_hours), [initial.business_hours]);
  const [hoursMode, setHoursMode] = useState<"week" | "text">(parsedHours.exact ? "week" : "text");
  const [hoursDraft, setHoursDraft] = useState<BusinessHoursDraft>(parsedHours.draft);
  const [hoursText, setHoursText] = useState(initial.business_hours ?? "");
  const hoursValue = hoursMode === "week" ? composeBusinessHours(hoursDraft) : norm(hoursText);

  // 사진
  const [mainImage, setMainImage] = useState<File | null>(null);
  const [mainPreview, setMainPreview] = useState<string | null>(null);
  const mainInputRef = useRef<HTMLInputElement | null>(null);
  const [logo, setLogo] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoSlots, setPhotoSlots] = useState<StorePhotoSlot[]>(() =>
    initial.photos.map((p) => ({ url: p.photo_url, preview: p.photo_url, display_order: p.display_order }))
  );
  const [photosKey, setPhotosKey] = useState(0);

  useEffect(() => {
    if (!mainImage) return setMainPreview(null);
    const url = URL.createObjectURL(mainImage);
    setMainPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [mainImage]);
  useEffect(() => {
    if (!logo) return setLogoPreview(null);
    const url = URL.createObjectURL(logo);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logo]);

  // ----- 탭 상태 -----
  const [tab, setTab] = useState<TabKey>("basic");
  const [visited, setVisited] = useState<Set<TabKey>>(() => new Set<TabKey>(["basic"]));
  const [saving, setSaving] = useState<TabKey | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<{ tab: TabKey; ok: boolean; text: string } | null>(null);
  const formTopRef = useRef<HTMLDivElement | null>(null);

  const textDirty = (k: TextKey) => norm(values[k]) !== norm(saved.text[k]);
  // 할인 방식 — 켜진 할인 혜택 없이 편의만 있는 매장은 「할인 없이 러너 환영만」으로 연다.
  // 할인 없음으로 저장하면 혜택 행은 지우지 않고 모두 끈다(다시 할인을 고르면 켤 수 있다).
  const effOffers: StoreOfferDraft[] =
    offerMode === "welcome"
      ? (values.offers ?? []).filter((o) => o.id).map((o) => ({ ...o, is_active: false }))
      : values.offers ?? [];
  const offersDirty = normalizeOffers(effOffers) !== normalizeOffers(saved.offers);
  const amenitiesDirty = amenities.join(",") !== saved.amenities.join(",");
  // 리그 앱 소개 가능 — 저장된 값 기준: 켜 둔 할인 혜택이나 러너 편의가 하나 이상(2026-12-13).
  const canList = hasActiveOffer(saved.offers) || saved.amenities.length > 0;
  /** 할인 혜택도 편의도 없는 옛 매장 — 직접 적은 「인증 방법 · 혜택」 칸을 고친다. */
  const showLegacyFields = offerMode === "discount" && effOffers.length === 0 && amenities.length === 0;
  const needOfferCode = offerMode === "discount" && hasActiveOffer(effOffers) && !saved.has_confirm_code;
  const photosChanged =
    photoSlots.some((s) => s.file) ||
    photoSlots.map((s) => s.url ?? "").join("\n") !== saved.photos.join("\n");
  const locDirty =
    loc.lat !== saved.location.lat ||
    loc.lng !== saved.location.lng ||
    norm(loc.main_address) !== norm(saved.location.main_address) ||
    norm(loc.detail_address) !== norm(saved.location.detail_address);

  const dirty: Record<TabKey, boolean> = {
    basic: TAB_TEXT_KEYS.basic!.some(textDirty),
    location: locDirty || textDirty("naver_map_url"),
    hours: hoursValue !== saved.business_hours || TAB_TEXT_KEYS.hours!.some(textDirty),
    photos: !!mainImage || !!logo || removeLogo || photosChanged,
    offers:
      offersDirty ||
      amenitiesDirty ||
      !!values.offers_confirm_code ||
      (showLegacyFields && (textDirty("verification_method") || textDirty("reward_description"))),
    codes:
      !!values.confirm_code ||
      !!values.new_pin ||
      !!values.new_pin_confirm ||
      values.league_listing !== saved.league_listing,
  };
  const anyDirty = Object.values(dirty).some(Boolean);

  // 저장 안 한 변경이 있으면 페이지를 떠나기 전에 묻는다.
  useEffect(() => {
    if (!anyDirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [anyDirty]);

  function selectTab(next: TabKey, focus = false) {
    setTab(next);
    setVisited((v) => (v.has(next) ? v : new Set(v).add(next)));
    if (focus) document.getElementById(`store-edit-tab-${next}`)?.focus();
    document
      .getElementById(`store-edit-tab-${next}`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    // 긴 탭 아래에서 바꾸면 새 탭의 처음이 보이게.
    const top = formTopRef.current;
    const offset = parseFloat(getComputedStyle(top ?? document.body).scrollMarginTop) || 0;
    if (top && top.getBoundingClientRect().top < offset) top.scrollIntoView({ block: "start" });
  }

  function onTabKeyDown(e: React.KeyboardEvent) {
    const i = TABS.findIndex((t) => t.key === tab);
    let j = -1;
    if (e.key === "ArrowRight") j = (i + 1) % TABS.length;
    else if (e.key === "ArrowLeft") j = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = TABS.length - 1;
    if (j < 0) return;
    e.preventDefault();
    selectTab(TABS[j].key, true);
  }

  // ----- 검증 (탭마다) -----
  function validate(t: TabKey): Record<string, string> {
    const v = getValues();
    let r: z.SafeParseReturnType<unknown, unknown> | null = null;
    if (t === "basic") {
      r = z
        .object({
          name: z.string().trim().min(1, "매장 이름을 적어 주세요").max(100, "100자 이내로 적어 주세요"),
          category: z.enum(STORE_CATEGORIES),
          description: z.string().trim().min(1, "매장 소개를 적어 주세요").max(500, "500자 이내로 적어 주세요"),
          owner_message: z.string().max(1000, "1000자 이내로 적어 주세요"),
        })
        .safeParse(v);
    } else if (t === "location") {
      r = z
        .object({
          main_address: z.string().trim().min(2, "주소를 정확히 적어 주세요").max(200, "200자 이내로 적어 주세요"),
          detail_address: z.string().max(200, "200자 이내로 적어 주세요"),
          lat: z.number().refine((n) => n !== 0, "지도에서 매장 위치를 찍어 주세요"),
          naver_map_url: urlOrEmpty(saved.text.naver_map_url),
        })
        .safeParse({ ...loc, naver_map_url: v.naver_map_url });
    } else if (t === "hours") {
      r = z
        .object({
          contact: z.string().max(50, "50자 이내로 적어 주세요"),
          instagram: z.string().max(100, "100자 이내로 적어 주세요"),
          event_post_url: urlOrEmpty(saved.text.event_post_url),
          business_hours: z.string().max(500, "영업시간은 500자 이내로 적어 주세요"),
        })
        .refine((x) => !!x.contact.trim() || !!x.instagram.trim(), {
          message: "연락처나 인스타그램 중 하나는 적어 주세요",
          path: ["contact"],
        })
        .safeParse({ ...v, business_hours: hoursValue });
    } else if (t === "offers") {
      r = z
        .object({
          offers: StoreOffersEditSchema,
          verification_method: z.string(),
          reward_description: z.string(),
          offers_confirm_code: z
            .string()
            .refine((s) => s === "" || CONFIRM_CODE_PATTERN.test(s), "숫자 4자리로 정해 주세요")
            .refine((s) => !isWeak(s), "너무 쉬운 번호예요. 다른 번호로 정해 주세요"),
        })
        .superRefine((x, ctx) => {
          if (offerMode === "welcome" && amenities.length === 0)
            ctx.addIssue({ code: "custom", message: "러너 편의를 하나 이상 골라 주세요", path: ["amenities"] });
          if (x.offers.length === 0 && amenities.length === 0) {
            if (saved.offers.length > 0 || saved.amenities.length > 0) {
              if (offerMode === "discount")
                ctx.addIssue({ code: "custom", message: RUNNER_WELCOME_REQUIRED, path: ["offers"] });
            } else {
              if (!x.verification_method.trim())
                ctx.addIssue({ code: "custom", message: "인증 방법을 적어 주세요", path: ["verification_method"] });
              if (!x.reward_description.trim())
                ctx.addIssue({ code: "custom", message: "혜택을 적어 주세요", path: ["reward_description"] });
            }
          }
          // 할인을 고르고 혜택 없이 편의만 고르면, 옛 매장의 직접 적은 글이 편의 문장으로 바뀐다 — 고르게 한다.
          if (offerMode === "discount" && x.offers.length === 0 && amenities.length > 0)
            ctx.addIssue({
              code: "custom",
              message: "할인 혜택을 넣거나 「할인 없이 러너 환영만」을 골라 주세요",
              path: ["offers"],
            });
          // 리그 앱에 소개 중이면 켜 둔 할인 혜택이나 러너 편의가 하나는 남아야 한다(서버와 같은 규칙).
          if (saved.league_listing && !hasActiveOffer(x.offers) && amenities.length === 0)
            ctx.addIssue({
              code: "custom",
              message: "리그 앱에 소개 중이라 켜 둔 할인 혜택이나 러너 편의가 하나는 있어야 해요. 소개를 끄려면 「번호 · 앱」 탭에서 꺼 주세요",
              path: ["offers"],
            });
          if (needOfferCode && !x.offers_confirm_code)
            ctx.addIssue({
              code: "custom",
              message: "할인 혜택을 켜려면 매장 확인 번호를 정해 주세요",
              path: ["offers_confirm_code"],
            });
        })
        .safeParse({ ...v, offers: effOffers });
    } else if (t === "codes") {
      const fourDigits = z
        .string()
        .refine((s) => s === "" || CONFIRM_CODE_PATTERN.test(s), "숫자 4자리로 정해 주세요")
        .refine((s) => !isWeak(s), "너무 쉬운 번호예요. 다른 번호로 정해 주세요");
      r = z
        .object({
          confirm_code: fourDigits,
          new_pin: fourDigits,
          new_pin_confirm: z.string(),
          league_listing: z.boolean(),
        })
        .superRefine((x, ctx) => {
          if (x.new_pin && x.new_pin !== x.new_pin_confirm)
            ctx.addIssue({ code: "custom", message: "두 번 적은 PIN이 달라요", path: ["new_pin_confirm"] });
          if (x.new_pin && x.confirm_code && x.new_pin === x.confirm_code)
            ctx.addIssue({ code: "custom", message: "수정용 PIN과 다른 번호로 정해 주세요", path: ["confirm_code"] });
          if (x.league_listing && hasActiveOffer(saved.offers) && !saved.has_confirm_code && !x.confirm_code)
            ctx.addIssue({
              code: "custom",
              message: "할인 혜택이 켜져 있어 매장 확인 번호가 필요해요",
              path: ["confirm_code"],
            });
          if (x.league_listing && !canList)
            ctx.addIssue({
              code: "custom",
              message: "켜 둔 할인 혜택이나 러너 편의가 있어야 리그 앱에 소개할 수 있어요. 「혜택」 탭에서 먼저 저장해 주세요",
              path: ["league_listing"],
            });
        })
        .safeParse(v);
    }
    return r && !r.success ? issuesToMap(r.error) : {};
  }

  /** 이 탭의 글 칸 중 바뀐 것만. */
  function textPatch(t: TabKey): Partial<Record<TextKey, string>> {
    const v = getValues();
    const out: Partial<Record<TextKey, string>> = {};
    for (const k of TAB_TEXT_KEYS[t] ?? []) if (norm(v[k]) !== norm(saved.text[k])) out[k] = v[k].trim();
    return out;
  }

  // ----- 저장 -----
  async function save(t: TabKey) {
    setStatus(null);
    const found = validate(t);
    setErrs(found);
    if (Object.keys(found).length > 0) {
      setStatus({ tab: t, ok: false, text: "고칠 칸을 확인해 주세요." });
      return;
    }
    setSaving(t);
    try {
      let okText = "저장했어요.";
      if (t === "basic" || t === "hours" || t === "location" || t === "offers") {
        const patch: Parameters<typeof updateStoreByToken>[2] = { ...textPatch(t) };
        if (t === "offers" && !showLegacyFields) {
          // 혜택 · 편의가 있으면 옛 두 칸은 서버가 거기서 만든다 — 여기서 덮어쓰지 않는다.
          delete patch.verification_method;
          delete patch.reward_description;
        }
        if (t === "hours" && hoursValue !== saved.business_hours) patch.business_hours = hoursValue;
        if (t === "location" && locDirty)
          patch.location = {
            main_address: loc.main_address.trim(),
            detail_address: loc.detail_address.trim() || undefined,
            latitude: loc.lat,
            longitude: loc.lng,
          };

        // 혜택: 먼저 혜택(updateStoreLeagueSettings), 그다음 옛 두 칸.
        if (t === "offers" && (offersDirty || amenitiesDirty || getValues("offers_confirm_code"))) {
          const res = await updateStoreLeagueSettings(storeId, token ?? null, {
            offers: offersToInput(effOffers),
            // 리그 앱 소개는 할인 · 할인 없음 모두 그대로 둔다(앱이 필터로 나눈다, 2026-12-13).
            leagueListing: saved.league_listing,
            amenities,
            confirmCode: getValues("offers_confirm_code") || undefined,
          });
          if (!res.success) throw new Error(res.error ?? "혜택을 저장하지 못했어요.");
          applyLeagueSaved(res.saved);
          setValue("offers_confirm_code", "");
        }

        if (Object.keys(patch).length > 0) {
          const res = await updateStoreByToken(storeId, token ?? null, patch);
          if (!res.success) throw new Error(errorText(res.error, "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요."));
          const v = getValues();
          setSaved((s) => {
            const text = { ...s.text };
            for (const k of TAB_TEXT_KEYS[t] ?? []) if (k in patch) text[k] = v[k].trim();
            return {
              ...s,
              text,
              business_hours: patch.business_hours !== undefined ? hoursValue : s.business_hours,
              location: patch.location ? { ...loc } : s.location,
            };
          });
          if (res.resetVisibility)
            okText = "저장했어요. 주소가 바뀌어 다시 승인되면 매장 목록에 보여요.";
        }
      } else if (t === "photos") {
        const removed = saved.photos.filter((u) => !photoSlots.some((p) => p.url === u));
        const res = await storeService.updateStore(
          storeId,
          {
            main_image: mainImage ?? undefined,
            logo: logo ?? undefined,
            remove_logo: removeLogo && !logo,
            photos: photosChanged ? photoSlots.map((p) => ({ url: p.url, file: p.file })) : undefined,
            removed_photo_urls: removed.length > 0 ? removed : undefined,
          },
          token ?? null
        );
        const nextPhotos = res.photo_urls ?? saved.photos;
        setSaved((s) => ({
          ...s,
          main_image_url: res.main_image_url !== undefined ? res.main_image_url : s.main_image_url,
          logo_url: res.logo_url !== undefined ? res.logo_url : s.logo_url,
          photos: nextPhotos,
        }));
        setMainImage(null);
        setLogo(null);
        setRemoveLogo(false);
        setPhotoSlots(nextPhotos.map((u, i) => ({ url: u, preview: u, display_order: i })));
        setPhotosKey((k) => k + 1);
      } else if (t === "codes") {
        const v = getValues();
        if (v.confirm_code || v.league_listing !== saved.league_listing) {
          const res = await updateStoreLeagueSettings(storeId, token ?? null, {
            offers: offersToInput(saved.offers),
            leagueListing: v.league_listing,
            confirmCode: v.confirm_code || undefined,
          });
          if (!res.success) throw new Error(res.error ?? "번호를 저장하지 못했어요.");
          applyLeagueSaved(res.saved, { keepOffersField: true });
          setValue("confirm_code", "");
        }
        if (isOwner && v.new_pin) {
          const res = await setStorePin(storeId, token ?? null, v.new_pin);
          if (!res.success) throw new Error(errorText(res.error, "PIN을 바꾸지 못했어요."));
          setValue("new_pin", "");
          setValue("new_pin_confirm", "");
        }
      }
      setStatus({ tab: t, ok: true, text: okText });
      router.refresh();
    } catch (e) {
      setStatus({ tab: t, ok: false, text: errorText(e instanceof Error ? e.message : String(e), "저장하지 못했어요.") });
    } finally {
      setSaving(null);
    }
  }

  /** 혜택 저장 뒤 서버 값으로 저장된 상태를 맞춘다. 새 혜택은 이제 id 가 있다(다시 저장해도 중복으로 안 들어간다). */
  function applyLeagueSaved(
    s: Awaited<ReturnType<typeof updateStoreLeagueSettings>>["saved"],
    opts?: { keepOffersField?: boolean }
  ) {
    if (!s) return;
    const drafts = s.offers.map(draftFromOffer);
    setSaved((prev) => ({
      ...prev,
      offers: drafts,
      league_listing: s.league_listing,
      has_confirm_code: s.has_confirm_code,
      confirm_code_set_at: s.confirm_code_set_at,
      amenities: s.amenities,
    }));
    // 「번호 · 앱」 탭의 체크 칸도 서버 값으로 맞춘다(혜택 탭에서 소개가 꺼졌을 때 저장 안 함으로 보이지 않게).
    setValue("league_listing", s.league_listing);
    // 번호 · 앱 탭에서 저장했을 때는 혜택 탭에서 고치던 값을 지우지 않는다.
    if (!opts?.keepOffersField) setValue("offers", drafts);
  }

  // ----- 위치 탭: 네이버 링크로 불러온 값 채우기 -----
  function onPlaceImported(p: {
    lat: number;
    lng: number;
    address: string;
    url: string | null;
    phone: string | null;
    instagram: string | null;
    hours: BusinessHoursDraft | null;
  }): string | undefined {
    setLoc((l) => ({ ...l, lat: p.lat, lng: p.lng, main_address: p.address }));
    if (!getValues("naver_map_url").trim() && p.url) setValue("naver_map_url", p.url);
    const filled: string[] = [];
    if (!getValues("contact").trim() && p.phone) {
      setValue("contact", p.phone);
      filled.push("연락처");
    }
    if (!getValues("instagram").trim() && p.instagram) {
      setValue("instagram", `@${p.instagram}`);
      filled.push("인스타그램");
    }
    if (p.hours && !hoursValue) {
      setHoursMode("week");
      setHoursDraft(p.hours);
      filled.push("영업시간");
    }
    return filled.length ? `${filled.join(" · ")}도 「영업 · 연락」 탭에 채워 뒀어요.` : undefined;
  }

  const offerErrs = useMemo(() => {
    const items: OfferFieldErrors[] = [];
    for (const [k, m] of Object.entries(errs)) {
      const mm = /^offers\.(\d+)\.(title|conditions|label)$/.exec(k);
      if (mm) (items[Number(mm[1])] ??= {})[mm[2] as keyof OfferFieldErrors] = m;
    }
    return { list: errs["offers"], items };
  }, [errs]);

  const mapValue = useMemo(() => ({ lat: loc.lat, lng: loc.lng }), [loc.lat, loc.lng]);
  const pinPreview = logoPreview ?? (!removeLogo ? saved.logo_url : null) ?? mainPreview ?? saved.main_image_url;

  // ----- 그리기 -----
  const panel = (key: TabKey, children: React.ReactNode) =>
    visited.has(key) ? (
      <div
        key={key}
        role="tabpanel"
        id={`store-edit-panel-${key}`}
        aria-labelledby={`store-edit-tab-${key}`}
        hidden={tab !== key}
        className="space-y-5 pt-5"
      >
        {children}
        <SaveRow
          label={`${TABS.find((x) => x.key === key)!.label} 저장`}
          dirty={dirty[key]}
          saving={saving === key}
          busy={saving !== null}
          status={status?.tab === key ? status : null}
          onSave={() => save(key)}
        />
      </div>
    ) : null;

  return (
    <div>
      <div ref={formTopRef} style={{ scrollMarginTop: stickyTop }} />
      <div
        role="tablist"
        aria-label="고칠 항목"
        onKeyDown={onTabKeyDown}
        style={{ top: stickyTop }}
        className="sticky z-20 -mx-4 flex overflow-x-auto bg-background px-4 shadow-[inset_0_-1px_0_hsl(var(--border))] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {TABS.map((t) => {
          const selected = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`store-edit-tab-${t.key}`}
              aria-controls={`store-edit-panel-${t.key}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectTab(t.key)}
              className={`relative h-12 shrink-0 grow whitespace-nowrap px-2 text-[14px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[hsl(var(--lime))] ${
                selected
                  ? "text-cart-ink shadow-[inset_0_-2px_0_hsl(var(--foreground))]"
                  : "text-cart-ink-40"
              }`}
            >
              {t.label}
              {dirty[t.key] && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-3 h-1.5 w-1.5 rounded-full bg-[hsl(var(--lime))]"
                  />
                  <span className="sr-only"> (저장 안 함)</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* 기본 정보 */}
      {panel(
        "basic",
        <>
          <Field label="매장 이름" required error={errs.name}>
            <input type="text" {...register("name")} className={inputCls} />
          </Field>
          <Field label="분류" required error={errs.category}>
            <select {...register("category")} className={inputCls}>
              {STORE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {STORE_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="매장 소개 (≤500자)" required error={errs.description}>
            <textarea {...register("description")} rows={5} className={inputCls} />
          </Field>
          <Field label="사장님 한 말씀 (선택)" error={errs.owner_message}>
            <textarea {...register("owner_message")} rows={3} className={inputCls} />
          </Field>
        </>
      )}

      {/* 위치 */}
      {panel(
        "location",
        <>
          {isOwner && (
            <p className="text-[12px] leading-relaxed text-cart-ink-60">
              주소나 핀을 바꿔 저장하면 다시 승인받을 때까지 매장 목록에서 빠져요.
            </p>
          )}
          <StorePlaceLookup
            onPlace={onPlaceImported}
            onAddress={({ lat, lng, address }) =>
              setLoc((l) => ({ ...l, lat, lng, main_address: address }))
            }
          />
          <CrewLocationPickerMap
            value={mapValue}
            height={300}
            onChange={(next) =>
              setLoc((l) => ({ ...l, lat: next.lat, lng: next.lng, main_address: next.address ?? l.main_address }))
            }
          />
          <Field label="주소 (자동 입력 · 수정 가능)" required error={errs.main_address ?? errs.lat}>
            <input
              type="text"
              value={loc.main_address}
              onChange={(e) => setLoc((l) => ({ ...l, main_address: e.target.value }))}
              placeholder="지도에서 위치를 지정하면 자동으로 채워져요"
              className={inputCls}
            />
          </Field>
          <Field label="상세 주소 (선택)" error={errs.detail_address}>
            <input
              type="text"
              value={loc.detail_address}
              onChange={(e) => setLoc((l) => ({ ...l, detail_address: e.target.value }))}
              placeholder="예: 2층, 101호 등"
              className={inputCls}
            />
          </Field>
          <Field label="네이버 지도 URL (선택)" error={errs.naver_map_url}>
            <input
              type="url"
              {...register("naver_map_url")}
              placeholder="https://map.naver.com/..."
              className={inputCls}
            />
          </Field>
        </>
      )}

      {/* 영업 · 연락 */}
      {panel(
        "hours",
        <>
          {hoursMode === "week" ? (
            <BusinessHoursEditor value={hoursDraft} onChange={setHoursDraft} />
          ) : (
            <Field label="영업시간 (선택)" error={errs.business_hours}>
              <textarea
                value={hoursText}
                onChange={(e) => setHoursText(e.target.value)}
                rows={4}
                className={inputCls}
              />
              <button
                type="button"
                onClick={() => {
                  setHoursDraft(parseBusinessHours(hoursText).draft);
                  setHoursMode("week");
                }}
                className="mt-2 rounded-md border border-cart-rule px-2.5 py-1 text-[12px] text-cart-ink-60"
              >
                요일별로 다시 적기
              </button>
            </Field>
          )}
          <Field
            label="연락처"
            error={errs.contact}
            hint="연락처나 인스타그램 중 하나는 꼭 적어 주세요"
          >
            <input type="tel" {...register("contact")} placeholder="예: 02-1234-5678" className={inputCls} />
          </Field>
          <Field label="인스타그램" error={errs.instagram}>
            <input type="text" {...register("instagram")} placeholder="@username" className={inputCls} />
          </Field>
          <Field label="이벤트 글 URL (선택)" error={errs.event_post_url}>
            <input
              type="url"
              {...register("event_post_url")}
              placeholder="https://instagram.com/p/..."
              className={inputCls}
            />
          </Field>
        </>
      )}

      {/* 사진 */}
      {panel(
        "photos",
        <>
          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold text-cart-ink">
              대표 사진 <span className="text-[hsl(var(--lime))]">*</span>
            </span>
            <input
              ref={mainInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) setMainImage(f);
              }}
            />
            {(mainPreview ?? saved.main_image_url) && (
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-md border border-cart-rule">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={(mainPreview ?? saved.main_image_url)!}
                  alt="대표 사진"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => mainInputRef.current?.click()} className={smallBtnCls}>
                <ImagePlus className="h-3.5 w-3.5" />
                {saved.main_image_url || mainImage ? "사진 바꾸기" : "사진 고르기"}
              </button>
              {mainImage && (
                <button type="button" onClick={() => setMainImage(null)} className={smallBtnCls}>
                  바꾸기 취소
                </button>
              )}
            </div>
            <p className="text-[12px] text-cart-ink-40">매장 목록과 지도에 보이는 사진이에요.</p>
          </div>

          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold text-cart-ink">로고 (선택)</span>
            <KickerLabel tone="muted" className="tracking-[0.18em]">
              · 지도 핀의 원형 영역과 동일하게 잘립니다 · 1:1 SQUARE
            </KickerLabel>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) setPendingLogoFile(f);
              }}
              className="hidden"
            />
            <div className="flex items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-cart-rule bg-cart-paper active:scale-95 transition-transform"
                aria-label="로고 고르기"
              >
                {pinPreview ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={pinPreview} alt="지도 핀 미리보기" className="h-full w-full object-cover" />
                ) : (
                  <Upload className="h-5 w-5 text-[hsl(var(--lime))]" />
                )}
              </button>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => logoInputRef.current?.click()} className={smallBtnCls}>
                    {logo || (saved.logo_url && !removeLogo) ? "로고 바꾸기" : "로고 고르기"}
                  </button>
                  {logo && (
                    <button type="button" onClick={() => setLogo(null)} className={smallBtnCls}>
                      바꾸기 취소
                    </button>
                  )}
                  {!logo && saved.logo_url && (
                    <button
                      type="button"
                      aria-pressed={removeLogo}
                      onClick={() => setRemoveLogo((r) => !r)}
                      className={smallBtnCls}
                    >
                      {removeLogo ? "지우기 취소" : "로고 지우기"}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-cart-ink-60">
                  로고가 없으면 대표 사진이, 그것도 없으면 매장명 첫 글자가 지도 핀에 표시돼요.
                </p>
              </div>
            </div>
          </div>
          <LogoCropDialog
            file={pendingLogoFile}
            onCancel={() => setPendingLogoFile(null)}
            onConfirm={(cropped) => {
              setLogo(cropped);
              setRemoveLogo(false);
              setPendingLogoFile(null);
            }}
          />

          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold text-cart-ink">추가 사진 (선택, 최대 6장)</span>
            <StorePhotosUpload
              key={photosKey}
              initial={saved.photos.map((u, i) => ({ url: u, display_order: i }))}
              onChange={setPhotoSlots}
            />
          </div>
        </>
      )}

      {/* 혜택 */}
      {panel(
        "offers",
        <>
          <OfferModeChoice
            value={offerMode}
            name="edit-offer-mode"
            onChange={(next) => {
              setOfferMode(next);
              // 할인을 고르면 적을 칸을 하나 열어 둔다.
              if (next === "discount" && (getValues("offers")?.length ?? 0) === 0)
                setValue("offers", [emptyOfferDraft()]);
            }}
          />
          {offerMode === "discount" ? (
            <>
              <p className="text-[12px] leading-relaxed text-cart-ink-60">
                크루원이 앱에서 혜택을 열어 보여 주면 받는 혜택이에요. 1~3개까지 정할 수 있어요.
              </p>
              <Controller
                name="offers"
                control={control}
                render={({ field }) => (
                  <StoreOffersEditor
                    value={field.value}
                    onChange={(next) => field.onChange(next)}
                    listError={offerErrs.list}
                    itemErrors={offerErrs.items}
                    showActiveToggle
                    // 혜택이 있던 매장은 마지막 하나를 지울 수 없다(서버도 막는다) — 잠시 멈추려면 끈다.
                    minCount={saved.offers.length > 0 ? 1 : 0}
                  />
                )}
              />
              {needOfferCode && (
                <Field
                  label="매장 확인 번호 4자리"
                  required
                  error={errs.offers_confirm_code}
                  hint="직원이 크루원 폰에 눌러 혜택 사용을 확인하는 번호예요. 수정용 PIN과 달라야 해요."
                >
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="\d{4}"
                    maxLength={4}
                    autoComplete="off"
                    {...register("offers_confirm_code")}
                    placeholder="••••"
                    className={`${inputCls} text-center tracking-[0.4em]`}
                  />
                </Field>
              )}
            </>
          ) : (
            <p className="text-[12px] leading-relaxed text-cart-ink-60">
              {saved.offers.length > 0
                ? `할인 혜택 ${saved.offers.length}개는 꺼 둔 채로 남아요. 할인을 다시 고르면 켤 수 있어요.`
                : "할인은 언제든 더할 수 있어요."}
            </p>
          )}
          {offerErrs.list && offerMode === "welcome" && (
            <p className="text-[12px] text-red-500">{offerErrs.list}</p>
          )}
          <AmenityPicker
            value={amenities}
            onChange={setAmenities}
            required={offerMode === "welcome"}
            error={errs.amenities}
          />
          {showLegacyFields && (
            <>
              <p className="text-[12px] text-cart-ink-60">
                혜택을 넣으면 아래 두 칸은 혜택 내용으로 자동으로 채워져요.
              </p>
              <Field label="인증 방법" required error={errs.verification_method}>
                <textarea {...register("verification_method")} rows={3} className={inputCls} />
              </Field>
              <Field label="혜택" required error={errs.reward_description}>
                <textarea {...register("reward_description")} rows={3} className={inputCls} />
              </Field>
            </>
          )}
        </>
      )}

      {/* 번호 · 앱 */}
      {panel(
        "codes",
        <>
          <Field
            label={saved.has_confirm_code ? "매장 확인 번호" : "매장 확인 번호 4자리"}
            error={errs.confirm_code}
            hint={`직원이 크루원 폰에 눌러 혜택 사용을 확인하는 번호예요. 수정용 PIN과 달라야 해요.${
              saved.has_confirm_code && saved.confirm_code_set_at
                ? ` 마지막으로 정한 날 ${formatDate(saved.confirm_code_set_at)}`
                : ""
            }`}
          >
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              autoComplete="off"
              {...register("confirm_code")}
              placeholder={saved.has_confirm_code ? "바꿀 때만 적어 주세요" : "••••"}
              className={`${inputCls} text-center tracking-[0.4em] placeholder:tracking-normal`}
            />
          </Field>

          {isOwner && (
            <div className="space-y-3">
              <Field
                label="새 수정용 PIN"
                error={errs.new_pin}
                hint="바꿀 때만 적어 주세요. 바꾸면 다른 기기에서는 새 PIN으로 다시 로그인해야 해요."
              >
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  autoComplete="new-password"
                  {...register("new_pin")}
                  placeholder="••••"
                  className={`${inputCls} text-center tracking-[0.4em]`}
                />
              </Field>
              {!!values.new_pin && (
                <Field label="새 PIN 한 번 더" error={errs.new_pin_confirm}>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="\d{4}"
                    maxLength={4}
                    autoComplete="new-password"
                    {...register("new_pin_confirm")}
                    placeholder="••••"
                    className={`${inputCls} text-center tracking-[0.4em]`}
                  />
                </Field>
              )}
            </div>
          )}

          <div className="space-y-1.5 rounded-lg border border-cart-rule p-3">
            <label className="flex items-start gap-2.5 text-[14px] font-semibold text-cart-ink">
              <input
                type="checkbox"
                {...register("league_listing")}
                disabled={!saved.league_listing && !canList}
                className="mt-1 h-4 w-4 disabled:opacity-40"
              />
              <span>런하우스 리그 앱에도 소개</span>
            </label>
            <p className="pl-[26px] text-[12px] text-cart-ink-40">
              {!canList && !saved.league_listing
                ? "「혜택」 탭에서 할인 혜택이나 러너 편의를 먼저 저장하면 켤 수 있어요."
                : hasActiveOffer(saved.offers)
                  ? "승인된 매장이면 매장과 켜 둔 할인 혜택이 런하우스 리그 앱에도 보여요."
                  : "승인된 매장이면 매장과 러너 편의가 런하우스 리그 앱에도 보여요. 앱에서는 할인 매장과 나눠 볼 수 있어요."}
            </p>
            {errs.league_listing && <p className="pl-[26px] text-[12px] text-red-500">{errs.league_listing}</p>}
          </div>
        </>
      )}
    </div>
  );
}

function SaveRow({
  label,
  dirty,
  saving,
  busy,
  status,
  onSave,
}: {
  label: string;
  dirty: boolean;
  saving: boolean;
  busy: boolean;
  status: { ok: boolean; text: string } | null;
  onSave: () => void;
}) {
  return (
    <div className="space-y-2 pt-1">
      {status && (!status.ok || !dirty) && (
        <p
          role={status.ok ? "status" : "alert"}
          className={
            status.ok
              ? "flex items-start gap-1 text-[12px] text-[hsl(var(--lime))]"
              : "rounded-md border border-red-500/30 p-2 text-[12px] text-red-500"
          }
        >
          {status.ok && <Check className="mt-[1px] h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />}
          {status.text}
        </p>
      )}
      <button
        type="button"
        onClick={onSave}
        disabled={!dirty || busy}
        className="w-full rounded-md bg-[hsl(var(--lime))] py-2.5 text-[13px] font-semibold text-[hsl(var(--lime-foreground))] disabled:opacity-40"
      >
        {saving ? "저장하는 중…" : label}
      </button>
    </div>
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
const smallBtnCls =
  "inline-flex items-center gap-1 rounded-md border border-cart-rule px-2.5 py-1.5 text-[12px] text-cart-ink-60 active:scale-95 transition-transform";

function Field({
  label,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[13px] font-semibold text-cart-ink">
        {label} {required && <span className="text-[hsl(var(--lime))]">*</span>}
      </span>
      {children}
      {hint && !error && <span className="block text-[12px] leading-relaxed text-cart-ink-40">{hint}</span>}
      {error && <span className="block text-[12px] text-red-500">{error}</span>}
    </label>
  );
}
