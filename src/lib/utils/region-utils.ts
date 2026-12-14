import type { Crew } from "@/lib/types/crew";

/**
 * 지역 관련 상수 및 유틸리티 함수들
 */

// 광역 지역 카테고리 맵핑
export const REGION_MAP: Record<string, string> = {
  // 서울
  서울: "서울",
  서울특별시: "서울",
  서울시: "서울",

  // 경기
  경기: "경기",
  경기도: "경기",
  인천: "경기",
  인천광역시: "경기",
  인천시: "경기",
  "경기도 광주시": "경기",
  "경기 광주시": "경기",
  "경기 광주": "경기",

  // 강원
  강원: "강원",
  강원도: "강원",

  // 경상
  경상: "경상",
  경상남도: "경상",
  경상북도: "경상",
  경남: "경상",
  경북: "경상",
  부산: "경상",
  부산광역시: "경상",
  부산시: "경상",
  대구: "경상",
  대구광역시: "경상",
  대구시: "경상",
  울산: "경상",
  울산광역시: "경상",
  울산시: "경상",

  // 전라
  전라: "전라",
  전라남도: "전라",
  전라북도: "전라",
  전남: "전라",
  전북: "전라",
  광주광역시: "전라",
  광주시: "전라",
  광주: "전라",

  // 충청
  충청: "충청",
  충청남도: "충청",
  충청북도: "충청",
  충남: "충청",
  충북: "충청",
  대전: "충청",
  대전광역시: "충청",
  대전시: "충청",
  세종: "충청",
  세종특별자치시: "충청",
  세종시: "충청",

  // 제주
  제주: "제주",
  제주특별자치도: "제주",
  제주도: "제주",
  제주시: "제주",
};

// 표시 이름 맵핑
export const DISPLAY_NAMES: Record<string, string> = {
  서울: "서울",
  경기: "경기",
  강원: "강원",
  경상: "경상도",
  전라: "전라도",
  충청: "충청도",
  제주: "제주도",
  기타: "기타 지역",
};

// 지역 코드 → 묶음 이름(DISPLAY_NAMES 의 키)
const REGION_CODE_TO_NAME: Record<string, string> = {
  seoul: "서울",
  gyeonggi: "경기",
  gangwon: "강원",
  gyeongsang: "경상",
  jeolla: "전라",
  chungcheong: "충청",
  jeju: "제주",
};

// 지역별 키워드 매핑 (필터링용)
export const REGION_KEYWORDS: Record<string, string[]> = {
  seoul: ["서울특별시", "서울시", "서울"],
  gyeonggi: ["경기도", "경기", "인천광역시", "인천시", "인천"],
  gangwon: ["강원도", "강원"],
  gyeongsang: [
    "경상남도",
    "경상북도",
    "경남",
    "경북",
    "부산광역시",
    "부산",
    "부산시",
    "대구광역시",
    "대구",
    "대구시",
    "울산광역시",
    "울산",
    "울산시",
  ],
  jeolla: ["전라남도", "전라북도", "전남", "전북", "광주광역시", "광주"],
  chungcheong: [
    "충청남도",
    "충청북도",
    "충남",
    "충북",
    "대전광역시",
    "대전",
    "세종특별자치시",
    "세종",
  ],
  jeju: ["제주특별자치도", "제주도", "제주"],
};

/**
 * 주소를 기반으로 지역을 결정하는 함수
 * @param address 크루 주소
 * @returns 결정된 지역 코드 (서울, 경기, 강원 등)
 */
export function determineRegion(address: string): string {
  const addressParts = address.split(" ");
  const firstPart = addressParts[0] || "";

  // 광주시/광주광역시 특별 처리
  if (firstPart === "광주시" || firstPart === "광주") {
    // 경기도 광주시인 경우
    if (address.includes("경기도") || address.includes("경기")) {
      return "경기";
    }
    // 광주광역시인 경우
    return "전라";
  }

  // 지역 맵핑에서 찾기
  if (REGION_MAP[firstPart]) {
    return REGION_MAP[firstPart];
  }

  // 포함 여부로 더 넓게 검색
  for (const [key, value] of Object.entries(REGION_MAP)) {
    if (firstPart.includes(key)) {
      return value;
    }
  }

  return "기타";
}

/**
 * 크루를 지역별로 그룹화하는 함수
 * @param crews 크루 배열
 * @returns 지역별로 그룹화된 크루 배열
 */
export function groupCrewsByRegion(crews: Crew[]) {
  const grouped: Record<string, Crew[]> = {};

  crews.forEach((crew) => {
    // 칩 필터(filterCrewsByRegion)와 같은 분류기 — 칩과 목록 머리글이 다른 지역을 말하지 않게.
    const code = regionCodeForCrew(crew);
    const region = (code && REGION_CODE_TO_NAME[code]) || "기타";

    if (!grouped[region]) {
      grouped[region] = [];
    }
    grouped[region].push(crew);
  });

  // 지역명 기준으로 정렬하되, 보여지는 이름 사용
  return Object.entries(grouped)
    .sort(([a], [b]) => {
      // "기타"는 항상 마지막에
      if (a === "기타") return 1;
      if (b === "기타") return -1;
      return a.localeCompare(b);
    })
    .map(([location, crews]) => ({
      location: DISPLAY_NAMES[location] || location,
      crews,
    }));
}

/**
 * 선택된 지역 코드에 따라 크루를 필터링하는 함수
 * @param crews 크루 배열
 * @param selectedRegion 선택된 지역 코드
 * @returns 필터링된 크루 배열
 */
export function filterCrewsByRegion(
  crews: Crew[],
  selectedRegion: string
): Crew[] {
  if (selectedRegion === "all") {
    return crews;
  }

  // 지역 화면(/regions)·크루 단독 페이지와 같은 분류기를 쓴다 — 두 화면의 지역별 숫자가 달라지지 않게.
  return crews.filter((crew) => regionCodeForCrew(crew) === selectedRegion);
}

/**
 * 첫 어절이 이 키워드로 "시작"만 해서는 시·도로 보지 않는 짧은 키워드.
 * "제주종합경기장"·"경기전"(전주)·"창원보조경기장"처럼 장소 이름이 경기도로 잡히던 문제 때문에
 * "경기"는 첫 어절이 정확히 "경기"일 때만 인정한다("경기도"는 별도 키워드).
 */
const EXACT_ONLY_KEYWORDS = new Set(["경기"]);

/**
 * 주소 한 줄의 첫 어절(시·도)로 지역 코드를 찾는다. 매칭 실패 시 null.
 * 첫 어절이 키워드와 같거나 키워드로 시작하면(예: "부산진구" → 부산) 그 지역이다.
 */
export function regionCodeForAddress(address: string): string | null {
  const tokens = address.trim().split(/\s+/);
  const firstPart = tokens[0] || "";
  if (!firstPart) return null;

  // 광주 동음이의 — "경기 광주시"는 경기, "광주(광역시)"는 전라.
  // "월드컵경기장"처럼 낱말 안의 "경기"는 보지 않고, 어절 자체가 "경기"·"경기도"일 때만 경기로 본다.
  if (firstPart === "광주시" || firstPart === "광주") {
    return tokens.some((t) => t === "경기" || t === "경기도") ? "gyeonggi" : "jeolla";
  }

  for (const [code, keywords] of Object.entries(REGION_KEYWORDS)) {
    if (
      keywords.some(
        (kw) =>
          firstPart === kw ||
          (!EXACT_ONLY_KEYWORDS.has(kw) && firstPart.startsWith(kw))
      )
    ) {
      return code;
    }
  }
  return null;
}

/**
 * 크루 1개의 지역 코드. main_address 우선, 안 되면 상세주소로 한 번 더 찾는다. 매칭 실패 시 null.
 *
 * main_address 우선인 이유: 상세주소가 다른 시/도로 시작하는 데이터가 있어 상세주소 우선이면 잘못 분류된다.
 * 다만 main_address 가 "남산"·"산본역"처럼 장소 이름만 적힌 크루가 절반을 넘어서(2026-11-24 기준 318곳 중 181곳)
 * 이런 크루는 상세주소("경기 군포시 …")로 찾는다. 서버 지역 화면(src/lib/server/regions.ts)도 이 함수를 쓴다.
 */
export function regionCodeForCrew(crew: Crew): string | null {
  return (
    regionCodeForAddress(crew.location.main_address ?? "") ??
    regionCodeForAddress(crew.location.address ?? "")
  );
}

/**
 * 지역별 크루 수를 계산하는 함수
 * @param crews 크루 배열
 * @returns 지역별 크루 수 객체
 */
export function countCrewsByRegion(crews: Crew[]) {
  const regionCounts: Record<
    string,
    { id: string; name: string; count: number }
  > = {
    seoul: { id: "seoul", name: "서울", count: 0 },
    gyeonggi: { id: "gyeonggi", name: "경기", count: 0 },
    gangwon: { id: "gangwon", name: "강원", count: 0 },
    gyeongsang: { id: "gyeongsang", name: "경상", count: 0 },
    jeolla: { id: "jeolla", name: "전라", count: 0 },
    chungcheong: { id: "chungcheong", name: "충청", count: 0 },
    jeju: { id: "jeju", name: "제주", count: 0 },
  };

  // 각 크루 카운팅
  crews.forEach((crew) => {
    // 이 크루를 각 지역별 필터에 적용해보고 매칭되는 지역의 카운트 증가
    for (const regionId of Object.keys(regionCounts)) {
      if (filterCrewsByRegion([crew], regionId).length > 0) {
        regionCounts[regionId].count++;
        break; // 첫 번째 매칭되는 지역에만 카운트
      }
    }
  });

  return regionCounts;
}
