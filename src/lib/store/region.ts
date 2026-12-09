// src/lib/store/region.ts — 매장 주소 → 시·도 / 시·군·구 (순수 함수, 서버·클라이언트 공용)
//
// 런하우스 리그 앱은 러너 위치를 서버로 보내지 않는다. 대신 「크루 활동 지역」
// (league.crew_places 의 sido · sigungu)으로 매장을 맞춘다. 그래서 매장에도
// 같은 표기의 시·도 · 시·군·구가 따로 저장돼야 한다(stores.region_sido · region_sigungu).
//
// 표기 규칙 — runhouse-league 저장소 src/domain/regions.ts(crew_places 가 쓰는 표)와 같다.
//   - 시·도는 짧은 이름 17개: 서울 경기 인천 부산 대구 대전 광주 울산 세종 강원 충북 충남 전북 전남 경북 경남 제주
//   - 시·군·구는 시·도 바로 아래 한 단계만: "마포구", "성남시"(분당구는 넣지 않는다), "김포시", "기장군"
//   - 세종은 시·군·구가 없어 "세종시"로 둔다(앱 표와 같다)
// ⚠️ 행정구역이 바뀌면(통합·분리) 앱 표와 함께 이 파일도 고친다.

/** 주소 첫 토큰(정식·옛·줄임 이름) → 앱 시·도 표기. */
const SIDO_ALIASES: Record<string, string> = {
  서울: "서울", 서울시: "서울", 서울특별시: "서울",
  부산: "부산", 부산시: "부산", 부산광역시: "부산",
  대구: "대구", 대구시: "대구", 대구광역시: "대구",
  인천: "인천", 인천시: "인천", 인천광역시: "인천",
  광주: "광주", 광주시: "광주", 광주광역시: "광주",
  대전: "대전", 대전시: "대전", 대전광역시: "대전",
  울산: "울산", 울산시: "울산", 울산광역시: "울산",
  세종: "세종", 세종시: "세종", 세종특별자치시: "세종",
  경기: "경기", 경기도: "경기",
  강원: "강원", 강원도: "강원", 강원특별자치도: "강원",
  충북: "충북", 충청북도: "충북",
  충남: "충남", 충청남도: "충남",
  전북: "전북", 전라북도: "전북", 전북특별자치도: "전북",
  전남: "전남", 전라남도: "전남",
  경북: "경북", 경상북도: "경북",
  경남: "경남", 경상남도: "경남",
  제주: "제주", 제주도: "제주", 제주특별자치도: "제주",
};

export const REGION_SIDO_LIST = [
  "서울", "경기", "인천", "부산", "대구", "대전", "광주", "울산", "세종",
  "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주",
] as const;

export interface StoreRegion {
  sido: string | null;
  sigungu: string | null;
}

/**
 * 주소 문자열에서 시·도 · 시·군·구를 뽑는다.
 *   "서울 마포구 망원동 123"            → { 서울, 마포구 }
 *   "서울특별시 마포구 월드컵로 1"      → { 서울, 마포구 }
 *   "경기도 성남시 분당구 정자동 1"     → { 경기, 성남시 }
 *   "세종특별자치시 한누리대로 2130"    → { 세종, 세종시 }
 *   "제주특별자치도 서귀포시 중정로 1"  → { 제주, 서귀포시 }
 * 시·도를 못 알아보면 둘 다 null. 시·군·구만 못 알아보면 sigungu 만 null.
 */
export function parseStoreRegion(address: string | null | undefined): StoreRegion {
  const tokens = (address ?? "")
    .replace(/[(),]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return { sido: null, sigungu: null };

  // 우편번호·"대한민국" 같은 머리말은 건너뛴다.
  let i = 0;
  while (i < tokens.length && (/^\d+$/.test(tokens[i]) || tokens[i] === "대한민국")) i++;
  const sido = SIDO_ALIASES[tokens[i] ?? ""] ?? null;
  if (!sido) return { sido: null, sigungu: null };

  if (sido === "세종") return { sido, sigungu: "세종시" };

  const next = tokens[i + 1] ?? "";
  // 시·군·구 한 단계만. "성남시분당구"처럼 붙여 쓴 경우는 앞의 시까지만 쓴다.
  const m = next.match(/^(.+?(?:시|군|구))(?:.+?구)?$/);
  // 도로명("○○로", "○○길")·동 이름이 바로 오는 주소는 시·군·구가 없는 것으로 본다.
  return { sido, sigungu: m ? m[1] : null };
}
