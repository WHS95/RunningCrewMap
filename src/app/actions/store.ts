// src/app/actions/store.ts
"use server";

import crypto from "crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { serverSupabase } from "@/lib/server/supabase";
import { STORES_CACHE_TAG } from "@/lib/server/stores";
import {
  createStoreSessionToken,
  setStoreSessionCookie,
  clearStoreSessionCookie,
} from "@/lib/server/storeSession";
import { isSignedAdmin } from "@/lib/server/adminSession";
import { areFreshUploads, isOwnPublicUrl, removePublicFiles } from "@/lib/server/storageUrl";
import { authorizeStoreEdit, canEditStore } from "@/lib/server/storeAuth";
import { Limits, RATE_LIMIT_MESSAGE, clientIpHash, hitThrottle } from "@/lib/server/throttle";
import { MAX_FAILED_ATTEMPTS, LOCK_DURATION_MS, recordPinFailure } from "@/lib/server/pin-auth";
import { STORE_CATEGORIES, type StoreAdmin, type StoreCategory } from "@/lib/types/store";
import {
  checkConfirmCode,
  computeStoreRegion,
  insertStoreOffers,
  pinMatchesStoreConfirmCode,
  regionFromAddress,
  saveConfirmCode,
  hashConfirmCode,
} from "@/lib/server/storeLeague";
import {
  RUNNER_WELCOME_REQUIRED,
  StoreOffersEditSchema,
  hasRunnerWelcome,
  offersDigest,
  summarizeOffers,
  type StoreOfferInput,
} from "@/lib/store/offers";
import { cleanAmenities } from "@/lib/store/amenities";

// 서버 액션은 공개 POST 엔드포인트다. 미들웨어는 /admin 페이지 요청만 막고 `auth=true`
// 쿠키는 서명이 없어 누구나 만들 수 있으므로, 관리자 권한은 서명 쿠키(admin_sig)까지
// 확인하는 isSignedAdmin() 으로만 판단한다 (2026-12-08 RLS 잠금).
async function isAdminRequest(): Promise<boolean> {
  return isSignedAdmin();
}

const UNAUTHORIZED = "권한이 없습니다. 관리자 로그인을 다시 해 주세요.";

// 매장 수정 권한(canEditStore · authorizeStoreEdit)은 src/lib/server/storeAuth.ts — storeLeague.ts 와 같이 쓴다.
// 세션은 pin_set_at 대조, edit_token 은 상수 시간 비교(2026-12-09 검토 3번).

// ----- 캐시 무효화 -----
export async function revalidateStoresCache() {
  revalidateTag(STORES_CACHE_TAG);
  revalidatePath("/");
  revalidatePath("/map");
  revalidatePath("/store");
  revalidatePath("/sitemap.xml");
}

// ----- 매장 등록 (2026-12-08 RLS 잠금) -----
//
// 예전에는 브라우저(anon 키)가 stores·store_locations·store_photos 에 직접 insert 하고,
// 끝난 뒤 `notifyStoreRegistration(id, pin)` 서버 액션으로 is_visible=false·PIN 을 덮어썼다.
// 그 액션은 아무 매장 id 나 받아 PIN 을 덮어쓸 수 있는 공개 엔드포인트였다.
// 이제 브라우저는 이미지만 Storage(storePhotos)에 올리고, 표 쓰기는 이 액션 한 번에서
// service role 로 한다. PIN 해싱도 같은 요청에서 방금 만든 행에만 한다.

export interface RegisterStorePayload {
  name: string;
  category: StoreCategory;
  description?: string;
  owner_message?: string;
  business_hours?: string;
  contact?: string;
  instagram?: string;
  naver_map_url?: string;
  event_post_url?: string;
  location: {
    main_address: string;
    detail_address?: string;
    latitude: number;
    longitude: number;
  };
  /** storePhotos 버킷 공개 URL (필수) */
  main_image_url: string;
  logo_url?: string;
  logo_thumb_url?: string | null;
  /** storePhotos 버킷 공개 URL (최대 6장) */
  photo_urls?: string[];
  /** 할인 혜택 0~3개 (2026-12-09, 0개는 2026-12-12부터). verification_method · reward_description 은 서버가 여기서 만든다. */
  offers: StoreOfferInput[];
  /** 러너 편의 칩 key (src/lib/store/amenities.ts). 할인 혜택이 0개면 1개 이상. */
  amenities?: string[];
  /** 매장 확인 번호 4자리 — 할인 혜택이 있을 때만. 직원이 러너 폰에 눌러 혜택 사용을 확인한다. 수정용 PIN 과 달라야 한다. */
  confirm_code?: string;
  /** 런하우스 리그 앱 소개 동의 */
  league_listing: boolean;
}

const MAX_STORE_PHOTOS = 6;
const MAX_STORE_PHOTOS_TOTAL = 12;

function sText(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (t.length === 0) return null;
  return t.length > max ? undefined : t;
}

/** 외부 링크(네이버 지도 · 이벤트 게시물). https 만, 계정 정보(user:pass@) 없는 주소만 받는다(검토 7번). */
function sUrl(v: unknown): string | null | undefined {
  const t = sText(v, 500);
  if (t === undefined || t === null) return t;
  try {
    const u = new URL(t);
    if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes(".")) return undefined;
    return t;
  } catch {
    return undefined;
  }
}

/** 매장 텍스트 칸별 최대 길이 — 등록 · 수정 같은 규칙. */
const STORE_TEXT_LIMITS: Record<string, number> = {
  description: 2000,
  verification_method: 1000,
  reward_description: 1000,
  owner_message: 1000,
  business_hours: 500,
  contact: 50,
  instagram: 100,
};

function sCoord(v: unknown, limit: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > limit) return null;
  return Math.round(v * 1e8) / 1e8;
}

export async function registerStore(
  payload: RegisterStorePayload,
  options?: { pin?: string }
): Promise<{ success: true; id: string } | { success: false; error: string }> {
  const t0 = Date.now(); // 단계별 소요 시간 로그용
  // 1. 검증
  const name = sText(payload?.name, 100);
  if (!name) return { success: false, error: "가게 이름을 확인해 주세요." };
  if (!(STORE_CATEGORIES as readonly string[]).includes(payload.category))
    return { success: false, error: "카테고리를 확인해 주세요." };

  // 할인 혜택 0~3개 + 러너 편의 (2026-12-12 「할인 없이 러너 환영만」). 둘 중 하나는 꼭 있어야 한다.
  // 할인 혜택이 있으면 매장 확인 번호도 필수(직원이 혜택 사용을 확인하는 번호) — PIN 과 달리 건너뛰지 않고 거부한다.
  const offersParsed = StoreOffersEditSchema.safeParse(payload.offers ?? []);
  if (!offersParsed.success)
    return {
      success: false,
      error: offersParsed.error.issues[0]?.message ?? "러너 혜택을 확인해 주세요.",
    };
  const offers = offersParsed.data as StoreOfferInput[];
  const amenities = cleanAmenities(payload.amenities);
  if (!hasRunnerWelcome(offers, amenities))
    return { success: false, error: `${RUNNER_WELCOME_REQUIRED}.` };
  const confirmCode =
    offers.length > 0 && typeof payload.confirm_code === "string" ? payload.confirm_code.trim() : "";
  if (offers.length > 0) {
    const codeErr = await checkConfirmCode(confirmCode);
    if (codeErr) return { success: false, error: codeErr };
    if (options?.pin && options.pin === confirmCode)
      return { success: false, error: "매장 확인 번호는 수정용 PIN과 다른 번호로 정해 주세요." };
  }
  // 리그 앱 소개는 할인 매장 · 할인 없이 러너 환영만 하는 매장 모두 켤 수 있다(2026-12-13 — 앱이 필터로 나눈다).
  // 위의 hasRunnerWelcome 으로 혜택이나 편의 중 하나는 이미 있다.
  const leagueListing = payload.league_listing === true;
  // 기존 웹 화면(매장 상세 · 목록)이 읽는 두 칸 — 혜택(없으면 편의)에서 서버가 만든다.
  const legacy = summarizeOffers(offers, amenities);

  const texts: Record<string, string | null> = {};
  for (const [k, max] of Object.entries(STORE_TEXT_LIMITS)) {
    // 옛 두 칸(인증 방법 · 혜택 설명)은 혜택(offers)에서 서버가 만든다 — 클라이언트 값은 받지 않는다.
    if (k === "verification_method" || k === "reward_description") continue;
    const v = sText((payload as unknown as Record<string, unknown>)[k], max);
    if (v === undefined) return { success: false, error: "입력값이 너무 길거나 형식이 올바르지 않습니다." };
    texts[k] = v;
  }
  const naverMapUrl = sUrl(payload.naver_map_url);
  const eventPostUrl = sUrl(payload.event_post_url);
  if (naverMapUrl === undefined || eventPostUrl === undefined)
    return { success: false, error: "링크 주소는 https:// 로 시작하는 주소만 넣을 수 있어요." };

  const mainAddress = sText(payload.location?.main_address, 200);
  const detailAddress = sText(payload.location?.detail_address, 500);
  const latitude = sCoord(payload.location?.latitude, 90);
  const longitude = sCoord(payload.location?.longitude, 180);
  if (!mainAddress || detailAddress === undefined || !latitude || !longitude)
    return { success: false, error: "매장 위치를 확인해 주세요." };

  if (!isOwnPublicUrl(payload.main_image_url, "storePhotos"))
    return { success: false, error: "대표 사진은 필수입니다." };
  const logoUrl = payload.logo_url || null;
  const logoThumbUrl = payload.logo_thumb_url || null;
  if ((logoUrl && !isOwnPublicUrl(logoUrl, "storePhotos")) || (logoThumbUrl && !isOwnPublicUrl(logoThumbUrl, "storePhotos")))
    return { success: false, error: "로고 이미지 주소가 올바르지 않습니다." };
  const photoUrls = Array.isArray(payload.photo_urls) ? payload.photo_urls : [];
  if (photoUrls.length > MAX_STORE_PHOTOS || !photoUrls.every((u) => isOwnPublicUrl(u, "storePhotos")))
    return { success: false, error: "추가 사진 주소가 올바르지 않습니다." };
  // 다른 매장·크루가 이미 쓰는 파일이면 거부(검토 2번).
  if (!(await areFreshUploads("storePhotos", [payload.main_image_url, logoUrl, logoThumbUrl, ...photoUrls])))
    return { success: false, error: "사진을 다시 올려 주세요." };

  // 남용 제한(검토 4번) — 해시 · DB 쓰기 전에 IP 당 · 전체 등록 횟수를 예약한다.
  if (!(await hitThrottle(...Limits.register("store", await clientIpHash()))))
    return { success: false, error: RATE_LIMIT_MESSAGE };

  // 해시(bcrypt cost 12)는 느리다 — PIN · 확인 번호 둘 다 DB 쓰기 "전에" 끝낸다.
  // 그래야 함수가 시간 제한에 걸려도 반쯤 저장된 매장이 남지 않는다(2026-12-11 「와일드 윗」 사고).
  const tChecked = Date.now();
  let confirmHash: string | null = null;
  try {
    if (confirmCode) confirmHash = await hashConfirmCode(confirmCode);
  } catch (e) {
    console.error("[store] confirm code hash failed:", e);
    return { success: false, error: "매장 등록에 실패했습니다. 잠시 후 다시 시도해 주세요." };
  }

  // PIN(선택, 4자리). 약한 PIN 이면 저장하지 않는다(등록은 진행).
  let pinFields: Record<string, unknown> = {};
  if (options?.pin && /^\d{4}$/.test(options.pin)) {
    try {
      const { isWeakPin, hashPin } = await import("@/lib/server/pin");
      if (!isWeakPin(options.pin)) {
        pinFields = {
          pin_hash: await hashPin(options.pin),
          pin_set_at: new Date().toISOString(),
          failed_pin_attempts: 0,
          pin_locked_until: null,
        };
      } else {
        console.warn("[store] weak PIN; skip save");
      }
    } catch (e) {
      console.error("[store] PIN hash failed:", e);
    }
  }

  const tHashed = Date.now();

  // 2. stores insert — 승인 대기: is_visible=false 를 insert 값으로 넣는다.
  const { data: created, error } = await serverSupabase
    .from("stores")
    .insert({
      name,
      category: payload.category,
      ...texts,
      naver_map_url: naverMapUrl,
      event_post_url: eventPostUrl,
      main_image_url: payload.main_image_url,
      logo_url: logoUrl,
      logo_thumb_url: logoThumbUrl,
      is_visible: false,
      ...pinFields,
      verification_method: legacy.verification_method,
      reward_description: legacy.reward_description,
      league_listing: leagueListing,
      ...regionFromAddress(mainAddress),
      // 편의를 고른 매장만 열을 쓴다 — 할인 매장 등록은 마이그레이션 전에도 그대로 된다.
      ...(amenities.length > 0 ? { amenities } : {}),
    })
    .select("id, edit_token")
    .single();
  if (error || !created) {
    console.error("[store] insert failed:", error);
    return {
      success: false,
      error:
        error?.code === "23505"
          ? "이미 등록된 매장 이름 또는 인스타그램입니다."
          : "매장 등록에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
  const storeId = (created as { id: string }).id;
  const editToken = (created as { edit_token?: string }).edit_token ?? null;

  // 3. 위치(1:1) + 추가 사진. 실패하면 stores 행을 지워 되돌린다(자식은 CASCADE).
  const { error: locErr } = await serverSupabase.from("store_locations").insert({
    store_id: storeId,
    main_address: mainAddress,
    detail_address: detailAddress,
    latitude,
    longitude,
  });
  const { error: phErr } =
    !locErr && photoUrls.length > 0
      ? await serverSupabase.from("store_photos").insert(
          photoUrls.map((u, i) => ({ store_id: storeId, photo_url: u, display_order: i }))
        )
      : { error: null };
  if (locErr || phErr) {
    console.error("[store] child insert failed:", locErr ?? phErr);
    await serverSupabase.from("stores").delete().eq("id", storeId);
    return { success: false, error: "매장 등록에 실패했습니다. 잠시 후 다시 시도해 주세요." };
  }

  // 4. 혜택 + 매장 확인 번호. 실패하면 위와 같이 되돌린다(store_offers · store_confirm_codes 도 CASCADE).
  const leagueErr = await saveRegisterLeague(storeId, offers, confirmCode, confirmHash);
  if (leagueErr) {
    console.error("[store] offers/confirm code insert failed:", leagueErr);
    await serverSupabase.from("stores").delete().eq("id", storeId);
    return { success: false, error: "매장 등록에 실패했습니다. 잠시 후 다시 시도해 주세요." };
  }

  revalidateTag(STORES_CACHE_TAG);
  console.info("[store] register ms", {
    check: tChecked - t0, // 검증 · 사진 중복 확인 · 남용 제한
    hash: tHashed - tChecked, // 확인 번호 · PIN bcrypt
    write: Date.now() - tHashed, // 표 쓰기
  });

  // 5. Discord — 실패해도 등록은 성공(로그만).
  await sendStoreRegistrationNotice(
    {
      id: storeId,
      name,
      category: payload.category,
      mainAddress,
      lat: latitude,
      lng: longitude,
      description: texts.description,
      instagram: texts.instagram,
      offersSummary: offersDigest(offers, amenities),
      leagueListing,
    },
    editToken
  ).catch((e) => console.error("[store] discord notify failed:", e));

  return { success: true, id: storeId };
}

// 등록 직후 혜택 · 확인 번호 저장 (내부 전용). 실패하면 오류 문장, 성공하면 null.
async function saveRegisterLeague(
  storeId: string,
  offers: StoreOfferInput[],
  confirmCode: string,
  confirmHash: string | null
): Promise<string | null> {
  const offersRes = await insertStoreOffers(storeId, offers);
  if (offersRes.error) return offersRes.error;
  // 할인 없이 러너 환영만 — 확인 번호가 없다(혜택 사용 확인 흐름이 없다).
  if (!confirmCode || !confirmHash) return null;
  const codeRes = await saveConfirmCode(storeId, confirmCode, confirmHash);
  if (codeRes.error || !codeRes.setAt) return codeRes.error ?? "confirm code not saved";
  const { error } = await serverSupabase
    .from("stores")
    .update({ confirm_code_set_at: codeRes.setAt })
    .eq("id", storeId);
  return error ? error.message : null;
}

// ----- 등록 알림 (내부 전용 — export 하지 않는다) -----
async function sendStoreRegistrationNotice(
  store: {
    id: string;
    name: string;
    category: string;
    mainAddress?: string | null;
    lat?: number | null;
    lng?: number | null;
    description?: string | null;
    instagram?: string | null;
    offersSummary?: string;
    leagueListing?: boolean;
  },
  editToken: string | null
): Promise<void> {
  const webhookUrl =
    process.env.DISCORD_STORE_WEBHOOK_URL ||
    process.env.DISCORD_REGISTRATION_WEBHOOK_URL;
  if (!webhookUrl) {
    console.warn(
      "[store] DISCORD_STORE_WEBHOOK_URL/DISCORD_REGISTRATION_WEBHOOK_URL not set"
    );
    return;
  }

  const base =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://www.runhouse.club";
  const editUrl = editToken
    ? `${base}/store/edit/${store.id}?token=${editToken}`
    : null;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: "이름", value: store.name, inline: true },
    { name: "카테고리", value: store.category, inline: true },
  ];
  if (store.instagram)
    fields.push({ name: "Instagram", value: store.instagram, inline: true });
  if (store.mainAddress)
    fields.push({ name: "주소", value: store.mainAddress });
  if (store.lat != null && store.lng != null)
    fields.push({
      name: "좌표",
      value: `${store.lat}, ${store.lng}`,
      inline: true,
    });
  if (store.description)
    fields.push({
      name: "소개",
      value: store.description.slice(0, 800),
    });
  if (store.offersSummary)
    fields.push({ name: "러너 혜택", value: store.offersSummary.slice(0, 1000) });
  if (store.leagueListing !== undefined)
    fields.push({
      name: "리그 앱 소개",
      value: store.leagueListing ? "동의" : "안 함",
      inline: true,
    });
  if (editUrl) fields.push({ name: "자가 수정 URL", value: editUrl });

  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [
          {
            title: "🆕 새 매장 등록 — 승인 대기",
            color: 0xd4b896,
            fields,
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
  } catch (e) {
    console.error("[store] discord webhook failed:", e);
  }
}

// ----- 토큰/세션 기반 편집 데이터 조회 -----
export async function getStoreForEdit(
  storeId: string,
  token?: string
): Promise<
  | {
      success: true;
      store: {
        id: string;
        name: string;
        category: string;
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
        is_visible: boolean;
      };
    }
  | { success: false; error: string }
> {
  // 1. 세션 또는 토큰 검증 (관리자 쿠키는 이 경로에서 쓰지 않던 그대로)
  if (!(await authorizeStoreEdit(storeId, token, { allowAdmin: false })).ok)
    return { success: false, error: "unauthorized" };

  const { data, error } = await serverSupabase
    .from("stores")
    .select(
      `
      id, name, category, description, verification_method, reward_description,
      owner_message, business_hours, contact, instagram, naver_map_url,
      event_post_url, main_image_url, logo_url, is_visible,
      store_locations (*),
      store_photos ( photo_url, display_order )
    `
    )
    .eq("id", storeId)
    .maybeSingle();
  if (error || !data) return { success: false, error: "not found" };

  const row = data as {
    id: string;
    name: string;
    category: string;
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
    is_visible: boolean;
    store_locations: Array<{
      main_address: string;
      detail_address?: string;
      latitude: number;
      longitude: number;
    }>;
    store_photos?: Array<{ photo_url: string; display_order: number }>;
  };

  return {
    success: true,
    store: {
      id: row.id,
      name: row.name,
      category: row.category,
      description: row.description,
      verification_method: row.verification_method,
      reward_description: row.reward_description,
      owner_message: row.owner_message,
      business_hours: row.business_hours,
      contact: row.contact,
      instagram: row.instagram,
      naver_map_url: row.naver_map_url,
      event_post_url: row.event_post_url,
      main_image_url: row.main_image_url,
      logo_url: row.logo_url,
      location: row.store_locations[0],
      photos: (row.store_photos ?? []).sort(
        (a, b) => a.display_order - b.display_order
      ),
      is_visible: row.is_visible,
    },
  };
}

// ----- 자가 수정 -----
export async function updateStoreByToken(
  storeId: string,
  token: string | null,
  patch: {
    name?: string;
    category?: string;
    description?: string;
    verification_method?: string;
    reward_description?: string;
    owner_message?: string;
    business_hours?: string;
    contact?: string;
    instagram?: string;
    naver_map_url?: string;
    event_post_url?: string;
    location?: {
      main_address: string;
      detail_address?: string;
      latitude: number;
      longitude: number;
    };
  }
): Promise<{ success: boolean; resetVisibility?: boolean; error?: string }> {
  // 권한 — 어드민 쿠키 우선, 그다음 세션/토큰
  const auth = await authorizeStoreEdit(storeId, token);
  if (!auth.ok) return { success: false, error: "unauthorized" };
  const isAdmin = auth.isAdmin;

  // 입력 검증 — 등록(registerStore)과 같은 규칙(2026-12-09 검토 1·7번).
  // 기존 값과 같은 칸은 검사하지 않는다(예전 http 링크 등이 있어도 다른 칸 저장은 되게).
  const { data: curRow, error: curErr } = await serverSupabase
    .from("stores")
    .select(
      "name, category, description, verification_method, reward_description, owner_message, business_hours, contact, instagram, naver_map_url, event_post_url"
    )
    .eq("id", storeId)
    .maybeSingle();
  if (curErr || !curRow) return { success: false, error: "매장을 찾을 수 없습니다." };
  const cur = curRow as Record<string, string | null>;
  const p = (patch ?? {}) as Record<string, unknown>;

  const colPatch: Record<string, unknown> = {};
  if (p.name !== undefined && p.name !== cur.name) {
    const v = sText(p.name, 100);
    if (!v) return { success: false, error: "가게 이름을 확인해 주세요." };
    colPatch.name = v;
  }
  if (p.category !== undefined && p.category !== cur.category) {
    if (!(STORE_CATEGORIES as readonly string[]).includes(p.category as string))
      return { success: false, error: "카테고리를 확인해 주세요." };
    colPatch.category = p.category;
  }
  for (const [k, max] of Object.entries(STORE_TEXT_LIMITS)) {
    if (p[k] === undefined || p[k] === cur[k]) continue;
    const v = sText(p[k], max);
    if (v === undefined) return { success: false, error: "입력값이 너무 길거나 형식이 올바르지 않습니다." };
    colPatch[k] = v;
  }
  for (const k of ["naver_map_url", "event_post_url"] as const) {
    if (p[k] === undefined || p[k] === cur[k]) continue;
    const v = sUrl(p[k]);
    if (v === undefined)
      return { success: false, error: "링크 주소는 https:// 로 시작하는 주소만 넣을 수 있어요." };
    colPatch[k] = v;
  }

  let location: { main_address: string; detail_address: string | null; latitude: number; longitude: number } | null =
    null;
  if (patch?.location !== undefined) {
    const mainAddress = sText(patch.location?.main_address, 200);
    const detailAddress = sText(patch.location?.detail_address, 500);
    const latitude = sCoord(patch.location?.latitude, 90);
    const longitude = sCoord(patch.location?.longitude, 180);
    if (!mainAddress || detailAddress === undefined || !latitude || !longitude)
      return { success: false, error: "매장 위치를 확인해 주세요." };
    location = { main_address: mainAddress, detail_address: detailAddress, latitude, longitude };
  }

  // 좌표/주소 변경 감지 → is_visible=false 재트리거 (어드민은 권위자이므로 skip)
  let resetVisibility = false;
  if (!isAdmin && location) {
    const { data: curLoc } = await serverSupabase
      .from("store_locations")
      .select("main_address, latitude, longitude")
      .eq("store_id", storeId)
      .maybeSingle();
    if (curLoc) {
      const old = curLoc as {
        main_address: string;
        latitude: number;
        longitude: number;
      };
      if (
        old.main_address !== location.main_address ||
        Number(old.latitude) !== location.latitude ||
        Number(old.longitude) !== location.longitude
      ) {
        resetVisibility = true;
      }
    }
  }

  // stores 컬럼 패치 + (필요 시) is_visible=false
  if (resetVisibility) colPatch.is_visible = false;
  if (Object.keys(colPatch).length > 0) {
    const { error } = await serverSupabase
      .from("stores")
      .update(colPatch)
      .eq("id", storeId);
    if (error) {
      console.error("[store] update failed:", error);
      return {
        success: false,
        error:
          error.code === "23505"
            ? "이미 등록된 매장 이름 또는 인스타그램입니다."
            : "저장에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      };
    }
  }
  if (location) {
    const { error } = await serverSupabase
      .from("store_locations")
      .update(location)
      .eq("store_id", storeId);
    if (error) {
      console.error("[store] location update failed:", error);
      return { success: false, error: "위치 저장에 실패했습니다. 잠시 후 다시 시도해 주세요." };
    }
    // 주소가 바뀌면 리그 앱 지역 맞춤용 시·도 · 시·군·구도 다시 채운다 (실패해도 수정은 진행)
    try {
      const region = await computeStoreRegion(storeId);
      const { error: regionErr } = await serverSupabase
        .from("stores")
        .update(region)
        .eq("id", storeId);
      if (regionErr) console.warn("[store] region update failed:", regionErr.message);
    } catch (e) {
      console.warn("[store] region update failed:", e);
    }
  }

  await revalidateStoresCache();

  // Discord 수정 알림 (fire-and-forget; 좌표 변경 시 재승인 강조)
  void notifyStoreEdit(storeId, resetVisibility);

  return { success: true, resetVisibility };
}

async function notifyStoreEdit(storeId: string, resetVisibility: boolean) {
  const webhookUrl =
    process.env.DISCORD_STORE_WEBHOOK_URL ||
    process.env.DISCORD_REGISTRATION_WEBHOOK_URL;
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [
          {
            title: resetVisibility
              ? "⚠️ 매장 수정 — 재승인 필요"
              : "✏️ 매장 수정 알림",
            color: resetVisibility ? 0xd4b896 : 0x6b8e5a,
            description: `store id: ${storeId}`,
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
  } catch (e) {
    console.warn("[store] edit webhook failed:", e);
  }
}

// ----- 사진 수정 (사장님 세션 · edit_token · 관리자) -----
//
// 예전에는 브라우저 storeService.updateStore 가 anon 키로 stores·store_photos 를 직접 고쳤다.
// 이제 브라우저는 새 파일만 Storage 에 올리고, 표 수정과 옛 파일 삭제는 여기서 한다.
export interface StoreImagesPatch {
  /** 새 대표 사진 URL. null = 삭제, undefined = 그대로 */
  main_image_url?: string | null;
  /** 새 로고. null = 삭제, undefined = 그대로 */
  logo?: { url: string; thumb_url: string | null } | null;
  removed_photo_urls?: string[];
  new_photo_urls?: string[];
  /** 추가 사진 최종 순서(지운 뒤 · 새 사진 포함 URL 전부). 없으면 순서를 그대로 둔다. */
  photo_order?: string[];
}

export async function updateStoreImages(
  storeId: string,
  token: string | null,
  patch: StoreImagesPatch
): Promise<{ success: boolean; error?: string }> {
  if (!(await canEditStore(storeId, token))) return { success: false, error: "unauthorized" };

  const newPhotos = Array.isArray(patch?.new_photo_urls) ? patch.new_photo_urls : [];
  const removed = Array.isArray(patch?.removed_photo_urls) ? patch.removed_photo_urls : [];
  if (patch.main_image_url && !isOwnPublicUrl(patch.main_image_url, "storePhotos"))
    return { success: false, error: "대표 사진 주소가 올바르지 않습니다." };
  if (
    patch.logo &&
    (!isOwnPublicUrl(patch.logo.url, "storePhotos") ||
      (patch.logo.thumb_url && !isOwnPublicUrl(patch.logo.thumb_url, "storePhotos")))
  )
    return { success: false, error: "로고 이미지 주소가 올바르지 않습니다." };
  if (newPhotos.length > MAX_STORE_PHOTOS_TOTAL || !newPhotos.every((u) => isOwnPublicUrl(u, "storePhotos")))
    return { success: false, error: "추가 사진 주소가 올바르지 않습니다." };

  const { data: cur, error: curErr } = await serverSupabase
    .from("stores")
    .select("main_image_url, logo_url, logo_thumb_url, store_photos ( photo_url, display_order )")
    .eq("id", storeId)
    .maybeSingle();
  if (curErr || !cur) return { success: false, error: "매장을 찾을 수 없습니다." };
  const prev = cur as {
    main_image_url: string | null;
    logo_url: string | null;
    logo_thumb_url: string | null;
    store_photos: { photo_url: string; display_order: number }[] | null;
  };
  const prevPhotos = prev.store_photos ?? [];

  // 새로 받는 파일이 이미 다른 행이 쓰는 파일이면 거부(검토 2번).
  const incoming = [
    patch.main_image_url && patch.main_image_url !== prev.main_image_url ? patch.main_image_url : null,
    patch.logo && patch.logo.url !== prev.logo_url ? patch.logo.url : null,
    patch.logo && patch.logo.thumb_url && patch.logo.thumb_url !== prev.logo_thumb_url
      ? patch.logo.thumb_url
      : null,
    ...newPhotos,
  ];
  if (!(await areFreshUploads("storePhotos", incoming)))
    return { success: false, error: "사진을 다시 올려 주세요." };

  const colPatch: Record<string, unknown> = {};
  const filesToRemove: Array<string | null> = [];
  if (patch.main_image_url !== undefined) {
    colPatch.main_image_url = patch.main_image_url;
    if (prev.main_image_url && prev.main_image_url !== patch.main_image_url)
      filesToRemove.push(prev.main_image_url);
  }
  if (patch.logo !== undefined) {
    colPatch.logo_url = patch.logo?.url ?? null;
    colPatch.logo_thumb_url = patch.logo?.thumb_url ?? null;
    filesToRemove.push(prev.logo_url, prev.logo_thumb_url);
  }
  if (Object.keys(colPatch).length > 0) {
    const { error } = await serverSupabase.from("stores").update(colPatch).eq("id", storeId);
    if (error) return { success: false, error: error.message };
  }

  // 지울 사진은 이 매장에 실제로 있는 URL 만 대상으로 한다.
  const removable = removed.filter((u) => prevPhotos.some((p) => p.photo_url === u));
  if (removable.length > 0) {
    const { error } = await serverSupabase
      .from("store_photos")
      .delete()
      .in("photo_url", removable)
      .eq("store_id", storeId);
    if (error) return { success: false, error: error.message };
    filesToRemove.push(...removable);
  }

  if (newPhotos.length > 0) {
    const remaining = prevPhotos.length - removable.length;
    if (remaining + newPhotos.length > MAX_STORE_PHOTOS_TOTAL)
      return { success: false, error: `추가 사진은 최대 ${MAX_STORE_PHOTOS_TOTAL}장까지 올릴 수 있습니다.` };
    const base = prevPhotos.reduce((m, p) => Math.max(m, p.display_order), -1) + 1;
    const { error } = await serverSupabase.from("store_photos").insert(
      newPhotos.map((u, i) => ({ store_id: storeId, photo_url: u, display_order: base + i }))
    );
    if (error) return { success: false, error: error.message };
  }

  // 순서 — 이 매장 사진 URL 과 정확히 같은 묶음일 때만 display_order 를 다시 매긴다.
  if (Array.isArray(patch?.photo_order) && patch.photo_order.length > 0) {
    const { data: now, error: nowErr } = await serverSupabase
      .from("store_photos")
      .select("photo_url")
      .eq("store_id", storeId);
    if (nowErr) console.warn("[store] photo order read failed:", nowErr.message);
    const urls = ((now ?? []) as { photo_url: string }[]).map((r) => r.photo_url);
    const order = patch.photo_order;
    const sameSet =
      order.length === urls.length &&
      new Set(order).size === order.length &&
      order.every((u) => urls.includes(u));
    if (sameSet) {
      for (let i = 0; i < order.length; i++) {
        const { error } = await serverSupabase
          .from("store_photos")
          .update({ display_order: i })
          .eq("store_id", storeId)
          .eq("photo_url", order[i]);
        // 순서는 덜 중요하다 — 실패해도 파일 정리 · 캐시 무효화까지는 마친다.
        if (error) {
          console.warn("[store] photo order update failed:", error.message);
          break;
        }
      }
    } else {
      console.warn("[store] photo_order mismatch — 순서는 그대로 둔다", storeId);
    }
  }

  await removePublicFiles("storePhotos", filesToRemove);
  await revalidateStoresCache();
  return { success: true };
}

// ----- 어드민: 목록 (숨김 포함) -----
// RLS 잠금 뒤 anon 은 공개(is_visible) 매장만 읽을 수 있어 서버로 옮겼다.
export async function listStoresAdmin(): Promise<
  { ok: true; stores: StoreAdmin[] } | { ok: false; error: string }
> {
  if (!(await isAdminRequest())) return { ok: false, error: UNAUTHORIZED };
  const { data, error } = await serverSupabase
    .from("stores")
    .select(
      `
      id, name, category, description, verification_method,
      reward_description, owner_message, business_hours, contact,
      instagram, naver_map_url, event_post_url, main_image_url,
      logo_url, logo_thumb_url, is_visible, created_at,
      store_locations ( main_address, detail_address, latitude, longitude ),
      store_photos ( photo_url, display_order )
      `
    )
    .order("created_at", { ascending: false });
  if (error) return { ok: false, error: error.message };

  type Row = Omit<StoreAdmin, "location" | "photos"> & {
    store_locations: Array<{ main_address: string; detail_address?: string; latitude: number; longitude: number }>;
    store_photos?: Array<{ photo_url: string; display_order: number }>;
  };
  const stores = ((data ?? []) as unknown as Row[]).map((r) => {
    const loc = r.store_locations?.[0];
    const { store_locations: _l, store_photos: _p, ...rest } = r;
    void _l;
    void _p;
    return {
      ...rest,
      location: {
        lat: loc?.latitude ?? 0,
        lng: loc?.longitude ?? 0,
        address: loc?.detail_address || loc?.main_address || "",
        main_address: loc?.main_address ?? "",
      },
      photos: (r.store_photos ?? [])
        .slice()
        .sort((a, b) => a.display_order - b.display_order)
        .map((p) => p.photo_url),
    } as StoreAdmin;
  });
  return { ok: true, stores };
}

// ----- 어드민: 가시성 토글 -----
export async function updateStoreVisibility(
  storeId: string,
  isVisible: boolean
): Promise<{ success: boolean; error?: string }> {
  if (!(await isAdminRequest())) return { success: false, error: UNAUTHORIZED };
  const { error } = await serverSupabase
    .from("stores")
    .update({ is_visible: !!isVisible })
    .eq("id", storeId);
  if (error) return { success: false, error: error.message };
  await revalidateStoresCache();
  return { success: true };
}

// ----- 어드민: 토큰 재발급 -----
export async function rotateStoreEditToken(
  storeId: string
): Promise<{ success: boolean; token?: string; error?: string }> {
  if (!(await isAdminRequest())) return { success: false, error: UNAUTHORIZED };
  const newToken = crypto.randomUUID();
  const { error } = await serverSupabase
    .from("stores")
    .update({ edit_token: newToken })
    .eq("id", storeId);
  if (error) return { success: false, error: error.message };
  return { success: true, token: newToken };
}

// ----- 어드민: PIN 초기화 -----
export async function clearStorePinAdmin(
  storeId: string
): Promise<{ success: boolean; error?: string }> {
  if (!(await isAdminRequest())) return { success: false, error: UNAUTHORIZED };
  const { error } = await serverSupabase
    .from("stores")
    .update({
      pin_hash: null,
      pin_set_at: new Date().toISOString(), // 세션 무효화 트리거
      failed_pin_attempts: 0,
      pin_locked_until: null,
    })
    .eq("id", storeId);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

// ----- 어드민: 삭제 (사진 파일 정리 포함) -----
export async function deleteStoreAction(
  storeId: string
): Promise<{ success: boolean; error?: string }> {
  if (!(await isAdminRequest())) return { success: false, error: UNAUTHORIZED };
  const { data: cur } = await serverSupabase
    .from("stores")
    .select("main_image_url, logo_url, logo_thumb_url, store_photos ( photo_url )")
    .eq("id", storeId)
    .maybeSingle();
  const { error } = await serverSupabase
    .from("stores")
    .delete()
    .eq("id", storeId);
  if (error) return { success: false, error: error.message };
  if (cur) {
    const row = cur as {
      main_image_url: string | null;
      logo_url: string | null;
      logo_thumb_url: string | null;
      store_photos: { photo_url: string }[] | null;
    };
    await removePublicFiles("storePhotos", [
      row.main_image_url,
      row.logo_url,
      row.logo_thumb_url,
      ...(row.store_photos ?? []).map((p) => p.photo_url),
    ]);
  }
  await revalidateStoresCache();
  return { success: true };
}

// ----- PIN 로그인 -----
// 남용 제한(검토 4번): IP 당 · 매장당 시도를 bcrypt 전에 예약하고, 실패 카운터는 CAS 로 올린다.
export async function loginStoreWithPin(
  storeName: string,
  pin: string
): Promise<{ success: boolean; storeId?: string; error?: string }> {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin))
    return { success: false, error: "PIN은 4자리 숫자입니다." };
  const name = sText(storeName, 100);
  if (!name) return { success: false, error: "매장을 찾을 수 없습니다." };

  if (!(await hitThrottle(...Limits.pinByIp(await clientIpHash()))))
    return { success: false, error: RATE_LIMIT_MESSAGE };

  const { data, error } = await serverSupabase
    .from("stores")
    .select(
      "id, pin_hash, pin_set_at, failed_pin_attempts, pin_locked_until"
    )
    .eq("name", name)
    .maybeSingle();
  if (error || !data) return { success: false, error: "매장을 찾을 수 없습니다." };
  const row = data as {
    id: string;
    pin_hash: string | null;
    pin_set_at: string | null;
    failed_pin_attempts: number;
    pin_locked_until: string | null;
  };
  if (!row.pin_hash)
    return {
      success: false,
      error: "PIN이 아직 설정되지 않았습니다. 자가수정 링크로 먼저 설정하세요.",
    };
  if (
    row.pin_locked_until &&
    new Date(row.pin_locked_until).getTime() > Date.now()
  )
    return { success: false, error: `잠시 후 다시 시도해 주세요. (${MAX_FAILED_ATTEMPTS}회 실패 잠금)` };

  if (!(await hitThrottle(...Limits.pinByTarget("store", row.id))))
    return { success: false, error: RATE_LIMIT_MESSAGE };

  const { verifyPin } = await import("@/lib/server/pin");
  const ok = await verifyPin(pin, row.pin_hash);
  if (!ok) {
    const fail = await recordPinFailure("stores", row.id, row.failed_pin_attempts);
    if (fail.locked)
      return {
        success: false,
        error: `잠시 후 다시 시도해 주세요. (${MAX_FAILED_ATTEMPTS}회 실패 잠금, ${Math.round(
          LOCK_DURATION_MS / 60000
        )}분)`,
      };
    return { success: false, error: "PIN이 올바르지 않습니다." };
  }

  // 성공 — 카운터 리셋 + 세션 발급. 예전 행에 pin_set_at 이 비어 있으면 지금 시각으로 채운다
  // (세션은 DB 의 pin_set_at 과 대조하므로 비어 있으면 안 된다).
  const pinSetAt = row.pin_set_at ?? new Date().toISOString();
  const { error: resetErr } = await serverSupabase
    .from("stores")
    .update({
      failed_pin_attempts: 0,
      pin_locked_until: null,
      ...(row.pin_set_at ? {} : { pin_set_at: pinSetAt }),
    })
    .eq("id", row.id);
  if (resetErr) return { success: false, error: "로그인에 실패했습니다. 잠시 후 다시 시도해 주세요." };
  const tok = createStoreSessionToken(row.id, pinSetAt);
  await setStoreSessionCookie(tok);
  return { success: true, storeId: row.id };
}

export async function setStorePin(
  storeId: string,
  token: string | null,
  pin: string
): Promise<{ success: boolean; error?: string }> {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin))
    return { success: false, error: "PIN은 4자리 숫자입니다." };

  // 권한 (사장님 세션 · edit_token — 관리자 쿠키로는 PIN 을 정하지 않는 그대로)
  if (!(await authorizeStoreEdit(storeId, token, { allowAdmin: false })).ok)
    return { success: false, error: "unauthorized" };

  // 남용 제한(검토 4·8번) — 해시 전에, 매장당 · IP 당.
  if (!(await hitThrottle(...Limits.pinSet("store", storeId, await clientIpHash()))))
    return { success: false, error: RATE_LIMIT_MESSAGE };

  const { isWeakPin, hashPin } = await import("@/lib/server/pin");
  if (isWeakPin(pin))
    return { success: false, error: "단순한 PIN은 사용할 수 없습니다." };
  // 매장 확인 번호(직원이 러너 폰에 누르는 번호)와 같은 PIN 은 받지 않는다
  if (await pinMatchesStoreConfirmCode(storeId, pin))
    return {
      success: false,
      error: "수정용 PIN은 매장 확인 번호와 다른 번호로 정해 주세요.",
    };

  const hash = await hashPin(pin);
  const pinSetAt = new Date().toISOString();
  const { error } = await serverSupabase
    .from("stores")
    .update({
      pin_hash: hash,
      pin_set_at: pinSetAt,
      failed_pin_attempts: 0,
      pin_locked_until: null,
    })
    .eq("id", storeId);
  if (error) {
    console.error("[store] setStorePin failed:", error);
    return { success: false, error: "PIN 저장에 실패했습니다. 잠시 후 다시 시도해 주세요." };
  }

  const tok = createStoreSessionToken(storeId, pinSetAt);
  await setStoreSessionCookie(tok);
  return { success: true };
}

export async function logoutStore() {
  await clearStoreSessionCookie();
}
