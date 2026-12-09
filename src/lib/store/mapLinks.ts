// src/lib/store/mapLinks.ts
// 매장 상세의 「네이버 지도」 「카카오맵」 버튼 링크.
//
// 매장 좌표·주소는 공개 정보다. 러너의 현재 위치는 읽지 않는다 — 길찾기는
// 링크를 받은 지도 앱/웹이 스스로 처리한다. API 키·비용 없음.
//
// 형식 출처(2026-12-09 확인):
// - 카카오: https://apis.map.kakao.com/web/guide/ 「URL 링크」
//   /link/map/이름,위도,경도 — 이름에 쉼표가 있으면 구분자가 깨진다.
// - 네이버: map.naver.com/p/search/<검색어> (웹 검색 화면, 모바일은 앱으로 이어짐)

import type { Store } from "@/lib/types/store";

/** 지도에 찍을 수 있는 좌표인지 (없거나 0,0 이면 false). 대략 한국 범위만 허용. */
export function hasStoreCoords(store: Pick<Store, "location">): boolean {
  const { lat, lng } = store.location ?? {};
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 32 &&
    lat <= 39.5 &&
    lng >= 124 &&
    lng <= 132
  );
}

function isHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const u = new URL(value.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * 네이버 지도 링크. 사장님이 넣은 `naver_map_url` 을 먼저 쓰고,
 * 없으면 「매장명 + 기본 주소」 검색 화면으로 보낸다.
 * (`location.address` 는 상세 주소만 담길 수 있어 `main_address` 를 쓴다.)
 */
export function naverMapHref(
  store: Pick<Store, "name" | "naver_map_url" | "location">
): string {
  if (isHttpUrl(store.naver_map_url)) return store.naver_map_url.trim();
  const query = [store.name, store.location?.main_address]
    .filter(Boolean)
    .join(" ")
    .replace(/\//g, " ") // 경로 구분자가 되지 않도록
    .replace(/\s+/g, " ")
    .trim();
  return `https://map.naver.com/p/search/${encodeURIComponent(query)}`;
}

/** 카카오맵 장소 링크. 좌표가 없으면 null(버튼을 숨긴다). */
export function kakaoMapHref(
  store: Pick<Store, "name" | "location">
): string | null {
  if (!hasStoreCoords(store)) return null;
  // 쉼표는 구분자, 슬래시는 경로를 깨므로 공백으로 바꾼다.
  const name = store.name.replace(/[,/]/g, " ").replace(/\s+/g, " ").trim() || "매장";
  const { lat, lng } = store.location;
  return `https://map.kakao.com/link/map/${encodeURIComponent(name)},${lat},${lng}`;
}
