// src/lib/server/regions.ts
import "server-only";
import { cache } from "react";
import { getCrews } from "./crews";
import { regionCodeForCrew as regionCodeForCrewUtil } from "@/lib/utils/region-utils";
import type { Crew } from "@/lib/types/crew";

export type RegionCode =
  | "seoul"
  | "gyeonggi"
  | "gangwon"
  | "gyeongsang"
  | "jeolla"
  | "chungcheong"
  | "jeju";

export interface RegionDef {
  code: RegionCode;
  /** 한국어 표시명 (예: "서울", "경상도") */
  name: string;
  /** 페이지 타이틀용 한 줄 설명 */
  blurb: string;
  /** 정적 미니맵용 중심 좌표 (Week 2부터 사용) */
  center: { lat: number; lng: number };
}

export const REGION_DEFS: ReadonlyArray<RegionDef> = [
  { code: "seoul",      name: "서울",   blurb: "한강과 도심 러닝 수요가 큰 지역",                       center: { lat: 37.5665, lng: 126.9780 } },
  { code: "gyeonggi",   name: "경기",   blurb: "분당·판교·수원·일산 등 생활권 단위로 분포",            center: { lat: 37.4138, lng: 127.5183 } },
  { code: "gangwon",    name: "강원",   blurb: "강릉·춘천·속초의 자연 러닝 코스",                       center: { lat: 37.8228, lng: 128.1555 } },
  { code: "gyeongsang", name: "경상도", blurb: "부산·대구·울산을 중심으로 한 광역 러닝 씬",              center: { lat: 35.8714, lng: 128.6014 } },
  { code: "jeolla",     name: "전라도", blurb: "광주·전주를 중심으로 한 지역 러닝 커뮤니티",             center: { lat: 35.1595, lng: 126.8526 } },
  { code: "chungcheong",name: "충청도", blurb: "대전·세종·청주 도심형 러닝 크루",                       center: { lat: 36.3504, lng: 127.3845 } },
  { code: "jeju",       name: "제주도", blurb: "여행형 러닝 수요가 큰 지역",                            center: { lat: 33.4996, lng: 126.5312 } },
];

export interface RegionSummary extends RegionDef {
  /** is_visible=true 크루 중 이 지역으로 분류된 개수 */
  count: number;
}

export function getAllRegionCodes(): RegionCode[] {
  return REGION_DEFS.map((d) => d.code);
}

/**
 * Look up a region definition by code.
 *
 * `code` is intentionally `string` (not `RegionCode`): this is the gateway
 * used by route handlers receiving raw URL params, which arrive as `string`.
 * Returns `undefined` for unknown codes — callers should branch on that
 * (e.g. call `notFound()` in a page) instead of pre-validating.
 */
export function getRegionDef(code: string): RegionDef | undefined {
  return REGION_DEFS.find((d) => d.code === code);
}

/**
 * 크루 1개의 지역 코드(매칭 실패 시 null). 분류 규칙은 src/lib/utils/region-utils.ts 한 곳에 있고,
 * 크루 목록의 지역 칩(filterCrewsByRegion)도 같은 함수를 써서 두 화면 숫자가 같다.
 */
export function regionCodeForCrew(crew: Crew): RegionCode | null {
  const code = regionCodeForCrewUtil(crew);
  return code && (getAllRegionCodes() as string[]).includes(code) ? (code as RegionCode) : null;
}

export const getRegionSummaries = cache(async (): Promise<RegionSummary[]> => {
  const crews = await getCrews();
  const counts = new Map<RegionCode, number>();
  for (const crew of crews) {
    const code = regionCodeForCrew(crew);
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return REGION_DEFS.map((def) => ({ ...def, count: counts.get(def.code) ?? 0 }));
});

export const getCrewsByRegion = cache(async (code: RegionCode): Promise<Crew[]> => {
  const crews = await getCrews();
  return crews.filter((c) => regionCodeForCrew(c) === code);
});
