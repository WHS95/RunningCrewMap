// src/lib/server/storeLeague.ts — 매장 혜택 · 매장 확인 번호 · 리그 앱 소개 동의 (서버 전용)
//
// 쓰기는 모두 service role(serverSupabase). store_offers 는 anon 쓰기 권한이 없고,
// store_confirm_codes 는 anon/authenticated 권한을 전부 회수했다(migrations/2026-12-07-store-offers-for-league.sql).
// 확인 번호 해시는 절대 클라이언트로 보내지 않는다 — has_confirm_code · set_at 만 돌려준다.
import "server-only";
import { serverSupabase } from "./supabase";
import { parseStoreRegion } from "@/lib/store/region";
import {
  CONFIRM_CODE_PATTERN,
  cleanOptional,
  type StoreOffer,
  type StoreOfferInput,
  type StoreOfferView,
} from "@/lib/store/offers";
import { cleanAmenities, type StoreAmenity } from "@/lib/store/amenities";

export interface StoreLeagueSettings {
  offers: StoreOffer[];
  league_listing: boolean;
  has_confirm_code: boolean;
  confirm_code_set_at: string | null;
  region_sido: string | null;
  region_sigungu: string | null;
  /** 러너 편의 칩 (2026-12-12). 열이 없거나 읽기에 실패하면 빈 배열. */
  amenities: StoreAmenity[];
}

const OFFER_COLUMNS = "id, label, title, conditions, is_active, sort";

/** 수정 화면용. 호출하는 쪽(페이지)이 이미 권한을 확인했다는 전제. */
export async function loadStoreLeagueSettings(
  storeId: string
): Promise<StoreLeagueSettings> {
  const [storeRes, offersRes, codeRes] = await Promise.all([
    serverSupabase
      .from("stores")
      .select("league_listing, confirm_code_set_at, region_sido, region_sigungu")
      .eq("id", storeId)
      .maybeSingle(),
    serverSupabase
      .from("store_offers")
      .select(OFFER_COLUMNS)
      .eq("store_id", storeId)
      .order("sort"),
    serverSupabase
      .from("store_confirm_codes")
      .select("store_id")
      .eq("store_id", storeId)
      .maybeSingle(),
  ]);
  // 마이그레이션 전(열·표 없음)에도 수정 화면이 열리도록 오류는 빈 값으로 둔다.
  if (storeRes.error) console.warn("[storeLeague] stores read:", storeRes.error.message);
  if (offersRes.error) console.warn("[storeLeague] offers read:", offersRes.error.message);
  const s = (storeRes.data ?? {}) as {
    league_listing?: boolean;
    confirm_code_set_at?: string | null;
    region_sido?: string | null;
    region_sigungu?: string | null;
  };
  return {
    offers: (offersRes.data ?? []) as StoreOffer[],
    league_listing: !!s.league_listing,
    has_confirm_code: !!codeRes.data,
    confirm_code_set_at: s.confirm_code_set_at ?? null,
    region_sido: s.region_sido ?? null,
    region_sigungu: s.region_sigungu ?? null,
    amenities: (await loadAmenitiesByStore([storeId])).get(storeId) ?? [],
  };
}

/**
 * 러너 편의 칩을 매장별로 — 매장 목록 쿼리와 따로 읽는다. 열이 아직 없거나(마이그레이션 전) 실패하면
 * 빈 맵이라 매장 목록 · 상세 · 수정 화면은 그대로 열린다(migrations/2026-12-12-store-amenities.sql).
 */
export async function loadAmenitiesByStore(
  storeIds: string[]
): Promise<Map<string, StoreAmenity[]>> {
  const out = new Map<string, StoreAmenity[]>();
  if (storeIds.length === 0) return out;
  const { data, error } = await serverSupabase
    .from("stores")
    .select("id, amenities")
    .in("id", storeIds);
  if (error) {
    console.warn("[storeLeague] amenities read:", error.message);
    return out;
  }
  for (const r of (data ?? []) as Array<{ id: string; amenities?: unknown }>) {
    const list = cleanAmenities(r.amenities);
    if (list.length > 0) out.set(r.id, list);
  }
  return out;
}

/**
 * 공개 화면용 — 켜진 혜택을 매장별로 묶는다. 실패하면(마이그레이션 전 등) 빈 맵.
 * storeIds 를 주면 그 매장만, 안 주면 전부(호출하는 쪽이 공개 매장만 쓴다).
 */
export async function loadActiveOffersByStore(
  storeIds?: string[]
): Promise<Map<string, StoreOfferView[]>> {
  const out = new Map<string, StoreOfferView[]>();
  if (storeIds && storeIds.length === 0) return out;
  let q = serverSupabase
    .from("store_offers")
    .select("store_id, label, title, conditions, sort")
    .eq("is_active", true)
    .order("sort");
  if (storeIds) q = q.in("store_id", storeIds);
  const { data, error } = await q;
  if (error) {
    console.warn("[storeLeague] active offers read:", error.message);
    return out;
  }
  for (const r of (data ?? []) as Array<StoreOfferView & { store_id: string }>) {
    const list = out.get(r.store_id) ?? [];
    list.push({ label: r.label, title: r.title, conditions: r.conditions });
    out.set(r.store_id, list);
  }
  return out;
}

/** 주소 → 리그 앱 지역 맞춤용 시·도 · 시·군·구. */
export function regionFromAddress(address: string | null | undefined) {
  const r = parseStoreRegion(address ?? "");
  return { region_sido: r.sido, region_sigungu: r.sigungu };
}

/** 매장 주소(store_locations.main_address)에서 시·도 · 시·군·구를 다시 계산한다. */
export async function computeStoreRegion(storeId: string) {
  const { data } = await serverSupabase
    .from("store_locations")
    .select("main_address")
    .eq("store_id", storeId)
    .maybeSingle();
  return regionFromAddress((data as { main_address?: string } | null)?.main_address);
}

function offerRow(o: StoreOfferInput, sort: number) {
  return {
    label: cleanOptional(o.label),
    title: o.title.trim(),
    conditions: cleanOptional(o.conditions),
    is_active: o.is_active !== false,
    sort,
  };
}

/** 새 매장에 혜택을 처음 넣는다(등록 직후, 서버 액션 안에서만). */
export async function insertStoreOffers(
  storeId: string,
  offers: StoreOfferInput[]
): Promise<{ error?: string }> {
  if (offers.length === 0) return {};
  const { error } = await serverSupabase
    .from("store_offers")
    .insert(offers.map((o, i) => ({ store_id: storeId, ...offerRow(o, i) })));
  return error ? { error: error.message } : {};
}

/**
 * 혜택 목록을 입력대로 맞춘다: 빠진 행 삭제 → 기존 행 수정 → 새 행 추가 (매장당 3개 트리거를 넘지 않는 순서).
 * id 는 그 매장의 행일 때만 수정한다(다른 매장 혜택 id 를 넣어도 건드리지 않는다).
 */
export async function syncStoreOffers(
  storeId: string,
  offers: StoreOfferInput[]
): Promise<{ error?: string }> {
  const { data: cur, error: curErr } = await serverSupabase
    .from("store_offers")
    .select("id")
    .eq("store_id", storeId);
  if (curErr) return { error: curErr.message };
  const existing = new Set(((cur ?? []) as Array<{ id: string }>).map((r) => r.id));
  const keep = new Set(
    offers.filter((o) => o.id && existing.has(o.id)).map((o) => o.id as string)
  );
  const removed = Array.from(existing).filter((id) => !keep.has(id));

  if (removed.length > 0) {
    const { error } = await serverSupabase
      .from("store_offers")
      .delete()
      .eq("store_id", storeId)
      .in("id", removed);
    if (error) return { error: error.message };
  }

  const now = new Date().toISOString();
  for (let i = 0; i < offers.length; i++) {
    const o = offers[i];
    if (o.id && keep.has(o.id)) {
      const { error } = await serverSupabase
        .from("store_offers")
        .update({ ...offerRow(o, i), updated_at: now })
        .eq("store_id", storeId)
        .eq("id", o.id);
      if (error) return { error: error.message };
    }
  }
  const inserts = offers
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => !(o.id && keep.has(o.id)))
    .map(({ o, i }) => ({ store_id: storeId, ...offerRow(o, i) }));
  if (inserts.length > 0) {
    const { error } = await serverSupabase.from("store_offers").insert(inserts);
    if (error) return { error: error.message };
  }
  return {};
}

/** 확인 번호 형식 · 약한 번호 검사. 문제가 있으면 사용자에게 보일 문장. */
export async function checkConfirmCode(code: string): Promise<string | null> {
  if (!CONFIRM_CODE_PATTERN.test(code)) return "매장 확인 번호는 숫자 4자리로 정해 주세요.";
  const { isWeakPin } = await import("./pin");
  if (isWeakPin(code)) return "너무 쉬운 번호예요. 매장 확인 번호를 다른 번호로 정해 주세요.";
  return null;
}

/**
 * 확인 번호 해시. bcryptjs 는 `$2b$` 로 내보내는데, 리그 앱이 DB 함수(pgcrypto crypt())로
 * 검증할 수 있게 같은 알고리즘의 `$2a$` 표기로 바꿔 저장한다(4자리 숫자라 두 표기의 결과가 같다).
 * bcryptjs 의 compare 는 두 표기를 모두 읽는다.
 */
export async function hashConfirmCode(code: string): Promise<string> {
  const { hashPin } = await import("./pin");
  const h = await hashPin(code);
  return h.startsWith("$2b$") ? `$2a$${h.slice(4)}` : h;
}

/** 확인 번호 저장(해시). 성공하면 정한 시각을 돌려준다 — stores.confirm_code_set_at 은 호출하는 쪽이 같이 쓴다. */
export async function saveConfirmCode(
  storeId: string,
  code: string,
  /** 미리 만든 해시(등록은 DB 쓰기 전에 해시를 끝낸다). 없으면 여기서 만든다. */
  precomputedHash?: string
): Promise<{ error?: string; setAt?: string }> {
  const hash = precomputedHash ?? (await hashConfirmCode(code));
  const setAt = new Date().toISOString();
  const { error } = await serverSupabase
    .from("store_confirm_codes")
    .upsert({ store_id: storeId, code_hash: hash, set_at: setAt }, { onConflict: "store_id" });
  if (error) return { error: error.message };
  return { setAt };
}

/** 이 매장에 확인 번호가 있는가. */
export async function hasConfirmCode(storeId: string): Promise<boolean> {
  const { data, error } = await serverSupabase
    .from("store_confirm_codes")
    .select("store_id")
    .eq("store_id", storeId)
    .maybeSingle();
  return !error && !!data;
}

/** 확인 번호가 이 매장의 수정용 PIN 과 같은가. PIN 이 없으면 false. */
export async function codeMatchesStorePin(storeId: string, code: string): Promise<boolean> {
  const { data } = await serverSupabase
    .from("stores")
    .select("pin_hash")
    .eq("id", storeId)
    .maybeSingle();
  const hash = (data as { pin_hash?: string | null } | null)?.pin_hash;
  if (!hash) return false;
  const { verifyPin } = await import("./pin");
  return verifyPin(code, hash);
}

/** 새 PIN 이 이 매장의 확인 번호와 같은가. 확인 번호가 없거나 표가 없으면 false. */
export async function pinMatchesStoreConfirmCode(storeId: string, pin: string): Promise<boolean> {
  const { data, error } = await serverSupabase
    .from("store_confirm_codes")
    .select("code_hash")
    .eq("store_id", storeId)
    .maybeSingle();
  if (error) return false;
  const hash = (data as { code_hash?: string } | null)?.code_hash;
  if (!hash) return false;
  const { verifyPin } = await import("./pin");
  return verifyPin(pin, hash);
}
