// src/components/map/markerHtml.ts
// 네이버 지도 마커 content(HTML 문자열) 빌더 — 컴포넌트 밖 순수 함수.
//
// 크루·매장 이름과 이미지 URL 은 사용자가 등록 양식으로 넣는 값이다. 지도 SDK 는 HTML 문자열을
// 그대로 DOM 에 넣으므로 모든 사용자 값은 escapeHtml/escapeUrlAttr 를 거친다(2026-12-09 검토 1번).
// 이미지 로드 실패 시 첫 글자를 보여 주는 대체 표시는 미리 렌더해 둔 span 을 토글만 한다 —
// onerror 속성 안에 이름을 넣으면 이스케이프해도 JS 로 다시 해석되기 때문이다.
import { escapeHtml, escapeUrlAttr, escapedInitial } from "@/lib/utils/escapeHtml";
import {
  CART_INK,
  MARKER_BG,
  MARKER_COUNTER_FILTER,
  MARKER_TEARDROP_PATH,
  MARKER_SIZE,
} from "./markerTokens";

/** 매장 핀 색(단색 빨강). 크루 마커와 같은 물방울 형태에 배경만 이 색. */
export const STORE_PIN_COLOR = "#FC6060";

const IMG_FALLBACK_ONERROR =
  "this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='inline';";

function logoOrInitial(opts: {
  src: string | null | undefined;
  name: string;
  size: number;
  initialColor: string;
}): string {
  const initial = escapedInitial(opts.name);
  const initialSpan = (visible: boolean) =>
    `<span style="font-family:Inter,sans-serif;font-weight:700;font-size:18px;color:${opts.initialColor};line-height:1;${visible ? "" : "display:none;"}">${initial}</span>`;
  const src = escapeUrlAttr(opts.src);
  if (!src) return initialSpan(true);
  return `<img
      src="${src}"
      width="${opts.size}"
      height="${opts.size}"
      alt="${escapeHtml(opts.name)}"
      style="object-fit: cover; width: ${opts.size}px; height: ${opts.size}px; border-radius: 50%; display:block;"
      loading="lazy"
      decoding="async"
      onerror="${IMG_FALLBACK_ONERROR}"
    />${initialSpan(false)}`;
}

function teardrop(opts: {
  width: number;
  height: number;
  well: number;
  fill: string;
  inner: string;
}): string {
  return `<div style="
      filter: ${MARKER_COUNTER_FILTER};
      width: ${opts.width}px;
      height: ${opts.height}px;
      position: relative;
      cursor: pointer;
    ">
      <svg width="${opts.width}" height="${opts.height}" viewBox="0 0 36 42" style="position:absolute;inset:0;display:block;">
        <path
          d="${MARKER_TEARDROP_PATH}"
          fill="${opts.fill}"
          stroke="${CART_INK}"
          stroke-width="1.4"
          stroke-linejoin="round"
        />
      </svg>
      <div style="
        position: absolute;
        top: 5px;
        left: 50%;
        transform: translateX(-50%);
        width: ${opts.well}px;
        height: ${opts.well}px;
        background: ${opts.fill};
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      ">${opts.inner}</div>
    </div>`;
}

/** 크루 마커 — 흰 물방울 + 로고(256px 썸네일 우선) 또는 이름 첫 글자. */
export function crewMarkerHtml(crew: {
  name: string;
  logo_thumb_url?: string | null;
  logo_image?: string | null;
}): string {
  const { width, height, logo, well } = MARKER_SIZE;
  return teardrop({
    width,
    height,
    well,
    fill: MARKER_BG,
    inner: logoOrInitial({
      src: crew.logo_thumb_url ?? crew.logo_image,
      name: crew.name,
      size: logo,
      initialColor: CART_INK,
    }),
  });
}

/** 매장 마커 — 빨간 물방울 + 로고(썸네일 → 원본 → 대표 사진) 또는 매장명 첫 글자(흰색). */
export function storeMarkerHtml(store: {
  name: string;
  logo_thumb_url?: string | null;
  logo_url?: string | null;
  main_image_url?: string | null;
}): string {
  return teardrop({
    width: 48,
    height: 58,
    well: 34,
    fill: STORE_PIN_COLOR,
    inner: logoOrInitial({
      src: store.logo_thumb_url || store.logo_url || store.main_image_url,
      name: store.name,
      size: 32,
      initialColor: "#FFFFFF",
    }),
  });
}
