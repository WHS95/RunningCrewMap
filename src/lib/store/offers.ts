// src/lib/store/offers.ts — 매장 혜택(store_offers) 규칙 (서버·클라이언트 공용, 순수 함수만)
//
// 「러너를 반기는 매장」 — 크루원이 런하우스 리그 앱에서 혜택을 열고, 매장 직원이 그 폰에
// 「매장 확인 번호」 4자리를 눌러 사용을 확인한다. 매장 등록·수정은 이 웹(runhouse.club)에서만 받고,
// 앱은 승인된 매장의 켜진 혜택을 읽기만 한다.
//
// 혜택은 사장님이 자유롭게 정한다(2026.12.09 사장님 결정). 매장당 1~3개, 혜택마다:
//   - title      혜택 문구(필수, 40자 이내)  예: 「아메리카노 10% 할인」
//   - conditions 조건(선택, 100자 이내)      예: 「러닝 끝나고 오면 · 1인 1회」
//   - label      표시(선택, 12자 이내)       프리셋 「크루원 누구나」「러닝 인증」「크루 단체」 또는 직접 적기
// 최소 km · 최소 인원 같은 구조화 칸과 앱의 러닝 기록 자동 확인은 없다 —
// 러닝 인증 여부는 사장님이 매장에서 알아서 본다.
//
// ⚠️ 글자 수는 migrations/2026-12-07-store-offers-for-league.sql 의 CHECK 제약과 같아야 한다
//    (DB 는 char_length = 코드 포인트 수, 여기서는 Array.from().length 로 같은 기준).
// ⚠️ 기존 웹 화면은 stores.verification_method · reward_description 을 그대로 보여 준다.
//    혜택이 있는 매장은 서버가 이 파일의 summarizeOffers() 로 두 칸을 다시 채운다(호환).
//
// 2026-12-12 사장님 결정 「할인 없이 러너 환영만」: 할인 혜택 0개로도 등록할 수 있다. 대신 러너 편의
// (src/lib/store/amenities.ts)를 1개 이상 고른다. 규칙: 할인 혜택 1~3개 또는 편의 1개 이상
// (hasRunnerWelcome). 할인이 없는 매장은 확인 번호 · 「혜택 사용」 흐름이 없다.

import { z } from "zod";
import { amenitiesText, cleanAmenities } from "./amenities";

export const STORE_OFFER_MAX = 3;
export const OFFER_TITLE_MAX = 40;
export const OFFER_CONDITIONS_MAX = 100;
export const OFFER_LABEL_MAX = 12;

/** 표시(라벨) 프리셋. 사장님이 고르거나 직접 적는다. */
export const OFFER_LABEL_PRESETS = ["크루원 누구나", "러닝 인증", "크루 단체"] as const;

/** 혜택 하나 — 화면·서버 액션이 주고받는 모양. id 가 있으면 기존 행 수정, 없으면 새 행. */
export interface StoreOfferInput {
  id?: string;
  label?: string | null;
  title: string;
  conditions?: string | null;
  is_active?: boolean;
}

/** DB 행 모양. */
export interface StoreOffer {
  id: string;
  label: string | null;
  title: string;
  conditions: string | null;
  is_active: boolean;
  sort: number;
}

/** 공개 화면(매장 상세 · 앱 미리보기)이 쓰는 최소 모양. */
export type StoreOfferView = Pick<StoreOffer, "label" | "title" | "conditions">;

/** 앞뒤 공백을 지우고, 빈 글이면 null. */
export function cleanOptional(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t.length > 0 ? t : null;
}

/** 글자 수 — 사람이 보는 글자(코드 포인트) 기준. DB char_length 와 같다. */
export function charCount(v: string | null | undefined): number {
  return Array.from(v ?? "").length;
}

const optionalText = (max: number, msg: string) =>
  z
    .string()
    .nullable()
    .optional()
    .transform((v) => cleanOptional(v))
    .refine((v) => v === null || charCount(v) <= max, msg);

/** 혜택 하나. */
export const StoreOfferSchema = z.object({
  id: z.string().uuid().optional(),
  label: optionalText(OFFER_LABEL_MAX, `표시는 ${OFFER_LABEL_MAX}자 이내로 적어 주세요`),
  title: z
    .string({ required_error: "혜택 문구를 적어 주세요" })
    .transform((v) => v.trim())
    .refine((v) => v.length > 0, "혜택 문구를 적어 주세요")
    .refine(
      (v) => charCount(v) <= OFFER_TITLE_MAX,
      `혜택 문구는 ${OFFER_TITLE_MAX}자 이내로 적어 주세요`
    ),
  conditions: optionalText(
    OFFER_CONDITIONS_MAX,
    `조건은 ${OFFER_CONDITIONS_MAX}자 이내로 적어 주세요`
  ),
  is_active: z.boolean().optional(),
});

/** 등록 양식: 1~3개. */
export const StoreOffersRegisterSchema = z
  .array(StoreOfferSchema)
  .min(1, "혜택을 하나 이상 넣어 주세요")
  .max(STORE_OFFER_MAX, `혜택은 ${STORE_OFFER_MAX}개까지 넣을 수 있어요`);

/** 수정 화면: 0~3개 (기존 매장은 혜택 없이 옛 글만 있을 수 있다). */
export const StoreOffersEditSchema = z
  .array(StoreOfferSchema)
  .max(STORE_OFFER_MAX, `혜택은 ${STORE_OFFER_MAX}개까지 넣을 수 있어요`);

/** 매장 확인 번호 — 직원이 러너 폰에 눌러 혜택 사용을 확인하는 4자리. 수정용 PIN 과 달라야 한다. */
export const CONFIRM_CODE_PATTERN = /^\d{4}$/;

/** 클라이언트에서도 쓰는 단순 번호 목록 (서버 isWeakPin 의 4자리 부분과 같다). */
export const WEAK_4DIGIT_CODES = new Set([
  "0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
  "0123", "1234", "2345", "3456", "4567", "5678", "6789",
  "9876", "8765", "7654", "6543", "5432", "4321", "3210",
]);

/** 기존 웹 화면 「인증 방법」 칸에 들어갈 고정 문장 — 앱이 기록을 확인한다는 뜻을 담지 않는다. */
export const LEGACY_VERIFICATION_TEXT =
  "런하우스 리그 앱에서 혜택 화면을 열어 직원에게 보여 주면, 직원이 매장 확인 번호 4자리를 눌러 확인해요.";

/** 혜택 하나를 한 줄로: 「[표시] 문구 (조건)」. */
export function describeOffer(
  o: Pick<StoreOfferInput, "label" | "title" | "conditions">
): string {
  const label = cleanOptional(o.label);
  const title = o.title.trim();
  const cond = cleanOptional(o.conditions);
  return `${label ? `[${label}] ` : ""}${title}${cond ? ` (${cond})` : ""}`;
}

/** 켜진 할인 혜택이 있는지(문구가 빈 것은 빼고). */
export function hasActiveOffer(offers: Pick<StoreOfferInput, "title" | "is_active">[]): boolean {
  return offers.some((o) => o.is_active !== false && o.title.trim().length > 0);
}

/** 등록 · 수정 공통 규칙: 할인 혜택 1개 이상(켜짐 여부 무관) 또는 러너 편의 1개 이상. */
export function hasRunnerWelcome(offers: unknown[], amenities: readonly string[]): boolean {
  return offers.length > 0 || cleanAmenities(amenities).length > 0;
}

export const RUNNER_WELCOME_REQUIRED = "할인 혜택을 넣거나 러너 편의를 하나 이상 골라 주세요";

/** 할인 없는 매장의 옛 「인증 방법」 칸 — 확인 흐름이 없다는 뜻만. */
export const NO_DISCOUNT_VERIFICATION_TEXT = "따로 확인하지 않아요. 크루원이면 편하게 들러 주세요.";

/** 켜진 혜택도 편의도 없을 때 옛 두 칸에 쓰는 글. */
export const OFFERS_PAUSED_TEXT = "지금은 혜택을 잠시 쉬고 있어요.";

/**
 * 매장 목록 필터 「할인 있음 / 할인 없이 환영」(2026-12-13) — 리그 앱도 같은 기준으로 나눈다.
 *   - discount: 켜진 할인 혜택이 있다. 혜택 표가 생기기 전 옛 매장(직접 적은 혜택 글만 있고 편의 없음)도 여기.
 *   - welcome: 켜진 할인 혜택이 없고 러너 편의가 있다.
 *   - none: 혜택을 모두 꺼 두고 편의도 없다(「잠시 쉬고 있어요」) — 「전체」에서만 보인다.
 */
export type StoreBenefitKind = "discount" | "welcome" | "none";
export function storeBenefitKind(store: {
  offers?: readonly unknown[];
  amenities?: readonly string[];
  reward_description?: string | null;
}): StoreBenefitKind {
  if ((store.offers?.length ?? 0) > 0) return "discount";
  if (cleanAmenities(store.amenities ?? []).length > 0) return "welcome";
  const legacy = store.reward_description?.trim();
  if (legacy && legacy !== OFFERS_PAUSED_TEXT) return "discount";
  return "none";
}

/**
 * 혜택 → 기존 웹 화면용 두 칸(verification_method · reward_description).
 * 켜져 있는 혜택만 쓴다. 켜진 혜택이 없으면:
 *   - 러너 편의가 있으면 「할인 없이 러너를 반겨요 / 러너 편의: 물 · 화장실」(옛 할인 문장이 남지 않게)
 *   - 편의도 없으면 「잠시 쉬고 있어요」
 */
export function summarizeOffers(
  offers: StoreOfferInput[],
  amenities: readonly string[] = []
): {
  verification_method: string;
  reward_description: string;
} {
  const active = offers.filter(
    (o) => o.is_active !== false && o.title.trim().length > 0
  );
  if (active.length === 0) {
    const perks = amenitiesText(amenities);
    if (perks)
      return {
        verification_method: NO_DISCOUNT_VERIFICATION_TEXT,
        reward_description: `할인 없이 러너를 반겨요.\n러너 편의: ${perks}`,
      };
    return { verification_method: OFFERS_PAUSED_TEXT, reward_description: OFFERS_PAUSED_TEXT };
  }
  const reward =
    active.length === 1
      ? describeOffer(active[0])
      : active.map((o) => `· ${describeOffer(o)}`).join("\n");
  return { verification_method: LEGACY_VERIFICATION_TEXT, reward_description: reward };
}

/** Discord 알림용 짧은 요약 (여러 줄). */
export function offersDigest(offers: StoreOfferInput[], amenities: readonly string[] = []): string {
  const perks = amenitiesText(amenities);
  const tail = perks ? `\n러너 편의: ${perks}` : "";
  if (offers.length === 0) return `할인 없음${tail}`;
  return offers
    .map((o) => `${describeOffer(o)}${o.is_active === false ? " (멈춤)" : ""}`)
    .join("\n") + tail;
}
