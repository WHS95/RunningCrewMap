// src/lib/store/amenities.ts — 러너 편의(크루 편의 칩) 규칙 (서버·클라이언트 공용, 순수 함수만)
//
// 2026-12-12 사장님 결정: 「할인 없이 러너 환영만」으로도 매장을 등록할 수 있다. 그때는 할인 대신
// 크루가 쓸 수 있는 편의를 1개 이상 고른다. 할인 매장도 편의를 함께 고를 수 있다.
//
// 저장은 stores.amenities (text[]) 에 아래 key 만. 글자(label)는 여기서만 정한다 — 칩 목록을 바꿔도
// DB 는 그대로다(migrations/2026-12-12-store-amenities.sql 에 값 목록 CHECK 를 두지 않았다).
// 모르는 key 는 서버가 걸러 내고, 화면은 보여 주지 않는다.
//
// 칩 고른 근거(러닝 크루가 매장에 바라는 것):
//   water         물         — 러닝 전후 수분. 가장 흔한 부탁이고 사장님 부담이 작다.
//   restroom      화장실     — 출발 전 · 도착 뒤에 가장 급한 것. 크루 런 출발점을 고르는 기준.
//   bag_storage   짐 보관    — 퇴근 뒤 정기런은 가방을 맡길 곳이 있어야 모인다.
//   group_seating 단체 자리  — 정기런 끝나고 10명 안팎이 함께 앉을 자리.
//   meetup_spot   모임 장소  — 크루 런 출발 · 도착 장소로 써도 되는 매장.
//   changing      옷 갈아입을 곳 — 퇴근 뒤 러닝은 옷을 갈아입을 곳이 필요하다.
//   charging      휴대폰 충전 — 러닝 앱 · 시계로 배터리가 빨리 닳는다.

export const STORE_AMENITIES = [
  { key: "water", label: "물" },
  { key: "restroom", label: "화장실" },
  { key: "bag_storage", label: "짐 보관" },
  { key: "group_seating", label: "단체 자리" },
  { key: "meetup_spot", label: "모임 장소" },
  { key: "changing", label: "옷 갈아입을 곳" },
  { key: "charging", label: "휴대폰 충전" },
] as const;

export type StoreAmenity = (typeof STORE_AMENITIES)[number]["key"];

const KEYS = new Set<string>(STORE_AMENITIES.map((a) => a.key));
const LABELS = new Map<string, string>(STORE_AMENITIES.map((a) => [a.key, a.label]));

export function isStoreAmenity(v: unknown): v is StoreAmenity {
  return typeof v === "string" && KEYS.has(v);
}

/** 아는 key 만, 중복 없이, 목록 순서대로. 서버 입력 · DB 값 모두 이걸로 거른다. */
export function cleanAmenities(v: unknown): StoreAmenity[] {
  if (!Array.isArray(v)) return [];
  const picked = new Set(v.filter(isStoreAmenity));
  return STORE_AMENITIES.map((a) => a.key).filter((k) => picked.has(k));
}

export function amenityLabel(key: string): string | null {
  return LABELS.get(key) ?? null;
}

/** 「물 · 화장실 · 짐 보관」 */
export function amenitiesText(list: readonly string[]): string {
  return cleanAmenities(list)
    .map((k) => LABELS.get(k)!)
    .join(" · ");
}
