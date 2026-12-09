// src/lib/map/naverMapsSdk.ts
// Naver Maps JS SDK URL 과 "준비될 때까지 기다리기".
//
// SDK 는 `/`(MapPageClient)와 등록·수정 layout 에서 `next/script` 로 주입된다.
// 매장 상세는 `/store`(목록 시트)·`/store/[id]` 에서도 뜨므로, 미니 지도가
// 같은 URL 로 `<Script>` 를 렌더한다 — next/script 는 같은 src 를 한 번만 받으므로
// `/` 로 이동해도 SDK 가 두 번 로드되지 않는다. URL 은 MapPageClient 와 글자까지 같아야 한다.

export const NAVER_MAPS_SDK_URL = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${process.env.NEXT_PUBLIC_RUN_NAVER_CLIENT_ID}&submodules=geocoder`;

export const HAS_NAVER_MAPS_KEY = !!process.env.NEXT_PUBLIC_RUN_NAVER_CLIENT_ID;

/** `window.naver.maps.Map` 이 생기면 true, 시간 안에 안 생기면 false. */
export function waitForNaverMaps(timeoutMs = 10000): Promise<boolean> {
  if (typeof window === "undefined" || !HAS_NAVER_MAPS_KEY) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      if (window.naver?.maps?.Map) return resolve(true);
      if (Date.now() - start > timeoutMs) return resolve(false);
      setTimeout(check, 100);
    };
    check();
  });
}
