// src/lib/store/naverCategory.ts — 네이버 장소 업종(「카페,디저트」 같은 글)을 우리 업종으로 (2026-12-13)
//
// 네이버 장소 페이지의 PlaceDetailBase.category 는 쉼표로 나뉜 업종 이름이다(운영 매장에서 본 값:
// 「카페」 · 「카페,디저트」). 업종 코드(categoryCodeList)는 공개 문서가 없어 쓰지 않는다.
// 확실한 이름만 고른다 — 모르는 업종은 null 을 돌려주고, 등록 화면은 사장님이 직접 고르게 둔다
// (모르는 걸 카페로 넣어 두면 식당이 카페로 저장돼도 아무도 모른다).
import type { StoreCategory } from "@/lib/types/store";

// 주점이 먼저다 — 「요리주점」 · 「와인바」 처럼 음식 이름이 섞여도 술집이다.
const PUB = [
  "술집", "주점", "요리주점", "이자카야", "맥주", "호프", "맥주,호프", "포장마차", "와인", "와인바",
  "바(BAR)", "칵테일바", "위스키바", "펍", "전통,민속주점", "막걸리", "오뎅바", "하이볼바",
];
const CAFE = [
  "카페", "카페,디저트", "디저트", "커피", "커피전문점", "베이커리", "제과,베이커리", "케이크전문",
  "도넛", "아이스크림", "빙수", "전통찻집", "차", "테마카페", "브런치카페", "북카페", "베이글",
];
const RESTAURANT = [
  "음식점", "한식", "중식", "중식당", "일식", "일식당", "양식", "분식", "브런치", "육류,고기요리",
  "돼지고기구이", "소고기구이", "닭갈비", "국밥", "곰탕,설렁탕", "칼국수,만두", "국수", "냉면",
  "치킨,닭강정", "피자", "햄버거", "샐러드", "샌드위치", "초밥,롤", "돈가스", "라멘", "우동,소바",
  "이탈리아음식", "프랑스음식", "스페인음식", "멕시코,남미음식", "베트남음식", "태국음식", "인도음식",
  "아시아음식", "스테이크,립", "해물,생선요리", "생선회", "백반,가정식", "김밥", "떡볶이", "족발,보쌈",
  "곱창,막창,양", "찌개,전골", "감자탕", "뷔페", "도시락,컵밥", "죽", "비빔밥", "쌈밥", "기사식당",
  "패밀리레스토랑", "다이어트,샐러드", "포케",
];

const PUB_SET = new Set(PUB);
const CAFE_SET = new Set(CAFE);
const RESTAURANT_SET = new Set(RESTAURANT);

/** 네이버 업종 글 → 우리 업종. 모르면 null. 업종 글 전체가 목록에 있으면 그걸, 아니면 쉼표로 나눈 조각을 본다. */
export function storeCategoryFromNaver(category: string | null | undefined): StoreCategory | null {
  const text = category?.replace(/\s+/g, "").trim();
  if (!text) return null;
  const pick = (t: string): StoreCategory | null =>
    PUB_SET.has(t) ? "pub" : CAFE_SET.has(t) ? "cafe" : RESTAURANT_SET.has(t) ? "restaurant" : null;
  const whole = pick(text);
  if (whole) return whole;
  const parts = text.split(",").filter(Boolean).map(pick);
  for (const c of ["pub", "cafe", "restaurant"] as const) if (parts.includes(c)) return c;
  return null;
}
