"use client";

// 러너 편의 칩 · 「할인 혜택 넣기 / 할인 없이 러너 환영만」 선택 (2026-12-12).
// 등록 양식(혜택 단계)과 수정 화면(혜택 탭)이 같이 쓰고, 칩 보기(AmenityChips)는 매장 상세도 쓴다.
// 규칙(어떤 칩이 있는지 · 할인 혜택 또는 편의 1개 이상)은 src/lib/store/amenities.ts · offers.ts.

import {
  Backpack,
  BatteryCharging,
  Check,
  Flag,
  GlassWater,
  Shirt,
  Toilet,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  STORE_AMENITIES,
  cleanAmenities,
  type StoreAmenity,
} from "@/lib/store/amenities";

const ICONS: Record<StoreAmenity, LucideIcon> = {
  water: GlassWater,
  restroom: Toilet,
  bag_storage: Backpack,
  group_seating: Users,
  meetup_spot: Flag,
  changing: Shirt,
  charging: BatteryCharging,
};

export type OfferMode = "discount" | "welcome";

/** 「할인 혜택 넣기 / 할인 없이 러너 환영만」 — 라디오 두 개. */
export function OfferModeChoice({
  value,
  onChange,
  name = "offer-mode",
}: {
  value: OfferMode;
  onChange: (next: OfferMode) => void;
  name?: string;
}) {
  const options: Array<{ v: OfferMode; title: string; sub: string }> = [
    { v: "discount", title: "할인 혜택 넣기", sub: "크루원에게 할인 · 서비스를 줘요" },
    { v: "welcome", title: "할인 없이 러너 환영만", sub: "할인 대신 크루가 쓸 수 있는 편의를 알려요" },
  ];
  return (
    <div role="radiogroup" aria-label="러너 혜택 방식" className="grid grid-cols-1 gap-2">
      {options.map((o) => {
        const on = value === o.v;
        return (
          <label
            key={o.v}
            className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
              on ? "border-cart-ink bg-cart-paper" : "border-cart-rule"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={o.v}
              checked={on}
              onChange={() => onChange(o.v)}
              className="mt-1 h-4 w-4 accent-[hsl(var(--lime))]"
            />
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-cart-ink">{o.title}</span>
              <span className="block text-[12px] text-cart-ink-60">{o.sub}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** 편의 칩 고르기 — 여러 개. required 면 제목 옆에 * 를 단다(검사는 양식이 한다). */
export function AmenityPicker({
  value,
  onChange,
  required,
  error,
}: {
  value: string[];
  onChange: (next: StoreAmenity[]) => void;
  required?: boolean;
  error?: string;
}) {
  const picked = new Set(cleanAmenities(value));
  const toggle = (k: StoreAmenity) => {
    const next = new Set(picked);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    onChange(cleanAmenities(Array.from(next)));
  };
  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] font-semibold text-cart-ink">
        러너 편의 {required ? <span className="text-[hsl(var(--lime))]">*</span> : <span className="font-normal text-cart-ink-40">(선택)</span>}
      </legend>
      <p className="text-[12px] leading-relaxed text-cart-ink-40">
        크루원이 들러서 쓸 수 있는 것을 골라 주세요. 여러 개 고를 수 있어요.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {STORE_AMENITIES.map((a) => {
          const on = picked.has(a.key);
          const Icon = ICONS[a.key];
          return (
            <button
              key={a.key}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(a.key)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors active:scale-95 ${
                on
                  ? "border-cart-ink bg-cart-ink text-background"
                  : "border-cart-rule text-cart-ink-60"
              }`}
            >
              {on ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : <Icon className="h-3.5 w-3.5" />}
              {a.label}
            </button>
          );
        })}
      </div>
      {error && <p className="text-[12px] text-red-500">{error}</p>}
    </fieldset>
  );
}

/** 편의 칩 보기 (매장 상세 · 등록 미리보기). 모르는 key 는 보여 주지 않는다. */
export function AmenityChips({ amenities, className }: { amenities: readonly string[]; className?: string }) {
  const list = cleanAmenities(amenities);
  if (list.length === 0) return null;
  return (
    <ul className={`flex flex-wrap gap-1.5 ${className ?? ""}`}>
      {list.map((k) => {
        const Icon = ICONS[k];
        const a = STORE_AMENITIES.find((x) => x.key === k)!;
        return (
          <li
            key={k}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-cart-rule bg-cart-paper px-3 text-[13px] font-semibold text-cart-ink"
          >
            <Icon className="h-3.5 w-3.5 text-[hsl(var(--lime))]" />
            {a.label}
          </li>
        );
      })}
    </ul>
  );
}
