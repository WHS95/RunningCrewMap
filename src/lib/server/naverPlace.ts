// src/lib/server/naverPlace.ts — 네이버 지도 링크로 매장 주소 · 좌표 불러오기 (2026-12-12)
//
// 사장님 대부분이 네이버 지도 링크를 갖고 있어서, 붙여 넣으면 주소 · 핀을 채운다.
// 네이버는 장소 정보 공식 API 가 없어 공개 장소 페이지(m.place.naver.com)의
// __APOLLO_STATE__ 를 읽는다 — 비공식이라 네이버가 페이지를 바꾸면 깨질 수 있다.
// 그때는 붙여 넣은 공유 글의 주소 줄을 지오코딩하고, 그것도 안 되면 실패를 돌려준다
// (등록 화면의 주소 검색 · 핀 지정은 그대로 쓸 수 있다).
//
// 안전 규칙
// - 붙여 넣은 URL 을 그대로 열지 않는다. naver.me 짧은 링크만 리다이렉트를 손으로 따라가며
//   매 단계 네이버 호스트인지 확인하고, 장소 페이지 주소는 숫자 장소 ID 로 서버가 만든다.
// - 장소 페이지에는 다른 장소 이름도 들어 있어 `PlaceDetailBase:<ID>` 한 항목만 읽는다.
// - 한국 밖 좌표 · 너무 긴 문자열은 버린다.
import "server-only";
import { parseStoreRegion } from "@/lib/store/region";
import { storeCategoryFromNaver } from "@/lib/store/naverCategory";
import type { StoreCategory } from "@/lib/types/store";
import {
  hoursFromNaver,
  type BusinessHoursDraft,
  type NaverBusinessHour,
} from "@/lib/store/businessHours";

export interface NaverPlaceResult {
  /** 네이버 장소 ID (공유 글 주소 줄로만 찾았으면 null) */
  placeId: string | null;
  /** 네이버에 등록된 매장 이름 (못 찾으면 null) */
  name: string | null;
  /** 도로명 주소 (없으면 지번) */
  address: string;
  lat: number;
  lng: number;
  /** 추적 파라미터를 뺀 네이버 지도 링크 (장소 ID 가 있을 때) */
  url: string | null;
  /** 전화번호 — 가게 번호가 없으면 네이버 안심번호(0507) */
  phone: string | null;
  /** 인스타그램 아이디 (@ 없이) */
  instagram: string | null;
  /** 요일별 영업시간 */
  hours: BusinessHoursDraft | null;
  /** 네이버 업종 글 그대로(예: 「카페,디저트」) */
  categoryName: string | null;
  /** 우리 업종으로 옮긴 값 — 확실하지 않으면 null(사장님이 고른다) */
  category: StoreCategory | null;
}

export type NaverPlaceLookup =
  | { ok: true; place: NaverPlaceResult }
  /** reason "not_found": 네이버 링크는 맞는데 장소를 못 읽었다 — 부르는 쪽이 다음 할 일을 덧붙인다. */
  | { ok: false; error: string; reason?: "not_naver" | "not_found" };

const NAVER_HOSTS = new Set([
  "naver.me",
  "map.naver.com",
  "m.map.naver.com",
  "place.naver.com",
  "m.place.naver.com",
  "pcmap.place.naver.com",
]);
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const STEP_TIMEOUT_MS = 4500;
const MAX_HOPS = 5;
const MAX_INPUT = 2000;

const ERR_NOT_NAVER =
  "네이버 지도 링크가 아니에요. 네이버 지도에서 매장을 찾아 「공유」로 받은 링크를 붙여 넣어 주세요.";
const ERR_NOT_FOUND = "링크에서 매장 주소를 찾지 못했어요.";

function isNaverHost(u: URL) {
  return (u.protocol === "https:" || u.protocol === "http:") && NAVER_HOSTS.has(u.hostname);
}

/** 붙여 넣은 글(공유 글 전체여도 된다)에서 첫 http(s) 주소를 꺼낸다. */
export function extractUrl(text: string): URL | null {
  const m = text.match(/https?:\/\/[^\s<>"'`]+/i);
  if (!m) return null;
  try {
    return new URL(m[0].replace(/[),.\]]+$/, ""));
  } catch {
    return null;
  }
}

/** 네이버 지도 · 플레이스 주소에서 숫자 장소 ID 를 찾는다. */
export function placeIdFromUrl(u: URL): string | null {
  if (!isNaverHost(u) || u.hostname === "naver.me") return null;
  const path = decodeURIComponent(u.pathname);
  // map.naver.com/p/entry/place/123 · /p/search/…/place/123 · /v5/entry/place/123
  // m.place.naver.com/restaurant/123/home · /place/123 · /cafe/123 …
  const m =
    path.match(/\/place\/(\d{5,15})(?:\/|$)/) ??
    path.match(/^\/[a-z]+\/(\d{5,15})(?:\/|$)/);
  if (m) return m[1];
  for (const key of ["pinId", "id", "placeId"]) {
    const v = u.searchParams.get(key);
    if (v && /^\d{5,15}$/.test(v)) return v;
  }
  return null;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), STEP_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: ctrl.signal,
      headers: { "User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9", ...init.headers },
      cache: "no-store",
    });
  } finally {
    clearTimeout(t);
  }
}

/** naver.me 짧은 링크를 손으로 따라가 장소 ID 를 찾는다. 매 단계 네이버 호스트만 허용. */
async function placeIdFromShortLink(start: URL): Promise<string | null> {
  let cur = start;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const id = placeIdFromUrl(cur);
    if (id) return id;
    if (!isNaverHost(cur)) return null;
    let res: Response;
    try {
      res = await fetchWithTimeout(cur.toString(), { redirect: "manual" });
    } catch {
      return null;
    }
    const loc = res.headers.get("location");
    if (!loc || res.status < 300 || res.status >= 400) return null;
    try {
      cur = new URL(loc, cur);
    } catch {
      return null;
    }
  }
  return placeIdFromUrl(cur);
}

function inKorea(lat: number, lng: number) {
  return lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132;
}

function clean(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

interface PlaceDetail {
  name?: unknown;
  category?: unknown;
  roadAddress?: unknown;
  address?: unknown;
  coordinate?: { x?: unknown; y?: unknown } | null;
  phone?: unknown;
  virtualPhone?: unknown;
  /** 아래는 ROOT_QUERY 의 placeDetail(…"id":"<id>"…) 에서 */
  homepages?: {
    repr?: { url?: unknown } | null;
    etc?: Array<{ url?: unknown }> | null;
  } | null;
  newBusinessHours?: NaverBusinessHour[] | null;
}

type ApolloState = Record<string, Record<string, unknown>>;

/** ROOT_QUERY 의 이 장소 placeDetail 에서 홈페이지 · 영업시간만 꺼낸다. */
function placeExtras(state: ApolloState, id: string): Pick<PlaceDetail, "homepages" | "newBusinessHours"> {
  const root = state.ROOT_QUERY ?? {};
  for (const [k, v] of Object.entries(root)) {
    if (!k.startsWith("placeDetail(") || !k.includes(`"id":"${id}"`)) continue;
    const pd = (v ?? {}) as Record<string, unknown>;
    return {
      homepages: (pd.homepages ?? null) as PlaceDetail["homepages"],
      newBusinessHours: Array.isArray(pd.newBusinessHours)
        ? (pd.newBusinessHours as NaverBusinessHour[])
        : null,
    };
  }
  return {};
}

const PHONE_RE = /^0\d{1,3}-?\d{3,4}-?\d{4}$/;

/** 인스타그램 주소에서 아이디만 (instagram.com/<id>/…) */
export function instagramHandle(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    if (!/(^|\.)instagram\.com$/.test(u.hostname)) return null;
    const handle = u.pathname.split("/").filter(Boolean)[0] ?? "";
    return /^[A-Za-z0-9._]{1,30}$/.test(handle) && !["p", "reel", "explore", "stories"].includes(handle)
      ? handle
      : null;
  } catch {
    return null;
  }
}

/** 장소 페이지 HTML 에서 `PlaceDetailBase:<id>` 항목만 꺼낸다. */
export function readPlaceDetail(html: string, id: string): PlaceDetail | null {
  const key = `PlaceDetailBase:${id}`;
  // 1) 상태 전체를 JSON 으로 읽는다.
  const start = html.indexOf("__APOLLO_STATE__");
  if (start >= 0) {
    const m = html.slice(start).match(/^__APOLLO_STATE__\s*=\s*(\{[\s\S]*?\});\s*(?:\n|<\/script>)/);
    if (m) {
      try {
        const state = JSON.parse(m[1]) as ApolloState;
        if (state[key]) return { ...(state[key] as PlaceDetail), ...placeExtras(state, id) };
      } catch {
        /* 아래 2) 로 */
      }
    }
  }
  // 2) 그 항목 근처만 잘라 칸별로 읽는다.
  const at = html.indexOf(`"${key}":{`);
  if (at < 0) return null;
  const chunk = html.slice(at, at + 6000);
  const str = (field: string) => {
    const mm = chunk.match(new RegExp(`"${field}":("(?:[^"\\\\]|\\\\.)*")`));
    if (!mm) return undefined;
    try {
      return JSON.parse(mm[1]) as string;
    } catch {
      return undefined;
    }
  };
  const coord = chunk.match(/"coordinate":\{[^}]*?"x":"([\d.]+)","y":"([\d.]+)"/);
  return {
    name: str("name"),
    category: str("category"),
    roadAddress: str("roadAddress"),
    address: str("address"),
    phone: str("phone"),
    virtualPhone: str("virtualPhone"),
    coordinate: coord ? { x: coord[1], y: coord[2] } : null,
  };
}

async function lookupPlace(id: string): Promise<NaverPlaceResult | null> {
  let html: string;
  try {
    // 주소는 서버가 만든다 — 붙여 넣은 URL 을 열지 않는다. place → 업종 경로로 한 번 넘어간다.
    const res = await fetchWithTimeout(`https://m.place.naver.com/place/${id}/home`);
    if (!res.ok || !isNaverHost(new URL(res.url))) {
      console.warn("[naverPlace] 장소 페이지 응답", res.status);
      return null;
    }
    html = await res.text();
  } catch (e) {
    console.warn("[naverPlace] 장소 페이지 실패", e instanceof Error ? e.message : e);
    return null;
  }
  const d = readPlaceDetail(html, id);
  if (!d) {
    console.warn("[naverPlace] 장소 정보 없음 — 페이지 구조가 바뀌었을 수 있다", id);
    return null;
  }
  const lng = Number(d.coordinate?.x);
  const lat = Number(d.coordinate?.y);
  const address = clean(d.roadAddress, 200) ?? clean(d.address, 200);
  if (!address || !Number.isFinite(lat) || !Number.isFinite(lng) || !inKorea(lat, lng)) return null;
  const phone = [d.phone, d.virtualPhone]
    .map((v) => clean(v, 20))
    .find((v): v is string => !!v && PHONE_RE.test(v)) ?? null;
  const instagram =
    [d.homepages?.repr?.url, ...(d.homepages?.etc ?? []).map((e) => e?.url)]
      .map(instagramHandle)
      .find((v): v is string => !!v) ?? null;
  return {
    placeId: id,
    name: clean(d.name, 100),
    address,
    lat,
    lng,
    url: `https://map.naver.com/p/entry/place/${id}`,
    phone,
    instagram,
    hours: hoursFromNaver(d.newBusinessHours?.[0]),
    categoryName: clean(d.category, 60),
    category: storeCategoryFromNaver(clean(d.category, 60)),
  };
}

/** 공유 글에서 주소처럼 보이는 줄(시·도로 시작)을 찾는다. */
function addressLineFromText(text: string): string | null {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /https?:\/\//i.test(line) || line.length > 200) continue;
    if (parseStoreRegion(line).sido) return line;
  }
  return null;
}

async function geocode(query: string): Promise<{ lat: number; lng: number; address: string } | null> {
  const id = process.env.NEXT_PUBLIC_RUN_NAVER_CLIENT_ID?.trim();
  const secret = process.env.NEXT_PUBLIC_RUN_NAVER_CLIENT_SECRET?.trim();
  if (!id || !secret) return null;
  try {
    const res = await fetchWithTimeout(
      `https://maps.apigw.ntruss.com/map-geocode/v2/geocode?query=${encodeURIComponent(query)}`,
      { headers: { "X-NCP-APIGW-API-KEY-ID": id, "X-NCP-APIGW-API-KEY": secret, Accept: "application/json" } }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      addresses?: Array<{ x?: string; y?: string; roadAddress?: string; jibunAddress?: string }>;
    };
    const first = data.addresses?.[0];
    const lat = Number(first?.y);
    const lng = Number(first?.x);
    if (!first || !Number.isFinite(lat) || !Number.isFinite(lng) || !inKorea(lat, lng)) return null;
    return { lat, lng, address: clean(first.roadAddress, 200) ?? clean(first.jibunAddress, 200) ?? query };
  } catch {
    return null;
  }
}

/** 붙여 넣은 네이버 지도 링크(또는 공유 글)로 매장 이름 · 주소 · 좌표를 찾는다. */
export async function lookupNaverPlace(input: string): Promise<NaverPlaceLookup> {
  const text = input.slice(0, MAX_INPUT);
  const url = extractUrl(text);
  if (url && !isNaverHost(url)) return { ok: false, error: ERR_NOT_NAVER, reason: "not_naver" };

  let placeId: string | null = null;
  if (url) {
    placeId = url.hostname === "naver.me" ? await placeIdFromShortLink(url) : placeIdFromUrl(url);
    if (placeId) {
      const place = await lookupPlace(placeId);
      if (place) return { ok: true, place };
    }
  }

  // 장소 페이지를 못 읽었으면 공유 글의 주소 줄로 찾는다.
  const line = addressLineFromText(text);
  if (line) {
    const g = await geocode(line);
    if (g) {
      return {
        ok: true,
        place: {
          placeId,
          name: null,
          address: g.address,
          lat: g.lat,
          lng: g.lng,
          url: placeId ? `https://map.naver.com/p/entry/place/${placeId}` : null,
          phone: null,
          instagram: null,
          hours: null,
          categoryName: null,
          category: null,
        },
      };
    }
  }

  if (!url) return { ok: false, error: ERR_NOT_NAVER, reason: "not_naver" };
  return { ok: false, error: ERR_NOT_FOUND, reason: "not_found" };
}
