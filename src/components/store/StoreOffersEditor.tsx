"use client";

// 러너 혜택 1~3개 입력 — 등록 양식과 수정 화면(PIN · 관리자)이 함께 쓴다.
// 값 검증은 각 양식의 zod 스키마(StoreOfferSchema)가 한다. 이 컴포넌트는 그리기와 값 바꾸기만.
//
// 혜택마다: 혜택 문구(필수 40자) · 조건(선택 100자) · 표시(선택 — 프리셋 칩 또는 직접 적기 12자).

import { Plus, Trash2 } from "lucide-react";
import {
  OFFER_CONDITIONS_MAX,
  OFFER_LABEL_MAX,
  OFFER_LABEL_PRESETS,
  OFFER_TITLE_MAX,
  STORE_OFFER_MAX,
  charCount,
} from "@/lib/store/offers";

/** 화면에서 다루는 혜택 하나. customLabel: 「직접 적기」를 골랐는지(표시 칸이 비어 있어도 입력 칸을 연다). */
export interface StoreOfferDraft {
  id?: string;
  label: string;
  title: string;
  conditions: string;
  is_active?: boolean;
  customLabel?: boolean;
}

export type OfferFieldErrors = Partial<Record<"title" | "conditions" | "label", string>>;

export function emptyOfferDraft(): StoreOfferDraft {
  return { label: "", title: "", conditions: "", is_active: true };
}

/** DB/서버 모양 → 화면 모양. */
export function draftFromOffer(o: {
  id?: string;
  label?: string | null;
  title: string;
  conditions?: string | null;
  is_active?: boolean;
}): StoreOfferDraft {
  const label = o.label ?? "";
  return {
    id: o.id,
    label,
    title: o.title,
    conditions: o.conditions ?? "",
    is_active: o.is_active !== false,
    customLabel: label !== "" && !(OFFER_LABEL_PRESETS as readonly string[]).includes(label),
  };
}

/** react-hook-form 의 errors.offers(배열 · root 섞임)를 화면용 모양으로 바꾼다. */
export function offerErrorsFrom(raw: unknown): { list?: string; items: OfferFieldErrors[] } {
  const out: { list?: string; items: OfferFieldErrors[] } = { items: [] };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown> & { message?: string; root?: { message?: string } };
  out.list = r.message ?? r.root?.message;
  if (Array.isArray(raw)) {
    (raw as unknown[]).forEach((item, i) => {
      if (!item || typeof item !== "object") return;
      const it = item as Record<string, { message?: string } | undefined>;
      out.items[i] = {
        title: it.title?.message,
        conditions: it.conditions?.message,
        label: it.label?.message,
      };
    });
  }
  return out;
}

const inputCls =
  "w-full rounded-md border border-cart-rule bg-transparent px-3 py-2.5 text-[15px] text-cart-ink placeholder:text-cart-ink-40 focus:outline-none focus:border-cart-ink";
const labelCls = "text-[13px] font-semibold text-cart-ink";
const chipBase =
  "h-9 rounded-full border px-3 text-[13px] font-semibold transition-colors active:scale-95";
const chipOn = "border-cart-ink bg-cart-ink text-background";
const chipOff = "border-cart-rule text-cart-ink-60";

function Counter({ value, max }: { value: string; max: number }) {
  const n = charCount(value);
  return (
    <span
      className={`font-mono text-[11px] ${n > max ? "text-red-500" : "text-cart-ink-40"}`}
      aria-hidden="true"
    >
      {n}/{max}
    </span>
  );
}

export function StoreOffersEditor({
  value,
  onChange,
  listError,
  itemErrors = [],
  showActiveToggle = false,
  minCount = 0,
}: {
  value: StoreOfferDraft[];
  onChange: (next: StoreOfferDraft[]) => void;
  listError?: string;
  itemErrors?: OfferFieldErrors[];
  /** 수정 화면에서만 — 혜택을 지우지 않고 잠시 끌 수 있다. */
  showActiveToggle?: boolean;
  /** 이 개수 이하로는 지울 수 없다(등록 양식 1). */
  minCount?: number;
}) {
  const offers = value ?? [];

  function patch(i: number, p: Partial<StoreOfferDraft>) {
    onChange(offers.map((o, idx) => (idx === i ? { ...o, ...p } : o)));
  }
  function remove(i: number) {
    if (offers.length <= minCount) return;
    onChange(offers.filter((_, idx) => idx !== i));
  }
  function add() {
    if (offers.length >= STORE_OFFER_MAX) return;
    onChange([...offers, emptyOfferDraft()]);
  }

  return (
    <div className="space-y-4">
      {offers.map((o, i) => {
        const err = itemErrors[i] ?? {};
        const isPreset = (OFFER_LABEL_PRESETS as readonly string[]).includes(o.label);
        const mode: "none" | "preset" | "custom" = o.customLabel
          ? "custom"
          : isPreset
            ? "preset"
            : o.label
              ? "custom"
              : "none";
        const titleId = `offer-${i}-title`;
        const condId = `offer-${i}-cond`;
        const labelId = `offer-${i}-label`;
        return (
          <fieldset
            key={o.id ?? `new-${i}`}
            aria-label={`혜택 ${i + 1}`}
            className={`space-y-4 rounded-lg border p-4 ${
              o.is_active === false ? "border-cart-rule/60 opacity-70" : "border-cart-rule"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[12px] tracking-[0.12em] text-cart-ink-60">
                혜택 {i + 1}
              </span>
              <button
                type="button"
                onClick={() => remove(i)}
                disabled={offers.length <= minCount}
                className="flex h-8 items-center gap-1 rounded-md border border-cart-rule px-2.5 text-[12px] text-cart-ink-60 disabled:opacity-30"
                aria-label={`혜택 ${i + 1} 삭제`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                삭제
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <label htmlFor={titleId} className={labelCls}>
                  혜택 문구 <span className="text-[hsl(var(--lime))]">*</span>
                </label>
                <Counter value={o.title} max={OFFER_TITLE_MAX} />
              </div>
              <input
                id={titleId}
                type="text"
                value={o.title}
                maxLength={OFFER_TITLE_MAX + 10}
                onChange={(e) => patch(i, { title: e.target.value })}
                placeholder="예: 아메리카노 10% 할인"
                className={inputCls}
                aria-invalid={!!err.title}
              />
              <p className="text-[12px] text-cart-ink-40">앱 매장 카드에 크게 보이는 한 줄이에요.</p>
              {err.title && <p className="text-[12px] text-red-500">{err.title}</p>}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <label htmlFor={condId} className={labelCls}>
                  조건 <span className="font-normal text-cart-ink-40">(선택)</span>
                </label>
                <Counter value={o.conditions} max={OFFER_CONDITIONS_MAX} />
              </div>
              <textarea
                id={condId}
                rows={2}
                value={o.conditions}
                maxLength={OFFER_CONDITIONS_MAX + 20}
                onChange={(e) => patch(i, { conditions: e.target.value })}
                placeholder="예: 러닝 끝나고 오면 · 1인 1회 · 평일만"
                className={`${inputCls} resize-none`}
                aria-invalid={!!err.conditions}
              />
              <p className="text-[12px] text-cart-ink-40">
                누가 · 언제 받을 수 있는지 자유롭게 적어 주세요. 확인은 매장에서 해요.
              </p>
              {err.conditions && <p className="text-[12px] text-red-500">{err.conditions}</p>}
            </div>

            <div className="space-y-2">
              <span className={labelCls}>
                표시 <span className="font-normal text-cart-ink-40">(선택)</span>
              </span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`혜택 ${i + 1} 표시`}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === "none"}
                  onClick={() => patch(i, { label: "", customLabel: false })}
                  className={`${chipBase} ${mode === "none" ? chipOn : chipOff}`}
                >
                  표시 없음
                </button>
                {OFFER_LABEL_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={mode === "preset" && o.label === p}
                    onClick={() => patch(i, { label: p, customLabel: false })}
                    className={`${chipBase} ${mode === "preset" && o.label === p ? chipOn : chipOff}`}
                  >
                    {p}
                  </button>
                ))}
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === "custom"}
                  onClick={() =>
                    patch(i, { label: mode === "custom" ? o.label : "", customLabel: true })
                  }
                  className={`${chipBase} ${mode === "custom" ? chipOn : chipOff}`}
                >
                  직접 적기
                </button>
              </div>
              {mode === "custom" && (
                <div className="flex items-center gap-2">
                  <input
                    id={labelId}
                    type="text"
                    value={o.label}
                    maxLength={OFFER_LABEL_MAX + 4}
                    onChange={(e) => patch(i, { label: e.target.value, customLabel: true })}
                    placeholder="예: 첫 방문, 주말 한정"
                    className={inputCls}
                    aria-label={`혜택 ${i + 1} 표시 직접 적기`}
                    aria-invalid={!!err.label}
                  />
                  <Counter value={o.label} max={OFFER_LABEL_MAX} />
                </div>
              )}
              <p className="text-[12px] text-cart-ink-40">
                {o.label === OFFER_LABEL_PRESETS[1]
                  ? "앱이 러닝 기록을 확인하지는 않아요. 크루원 폰의 기록을 매장에서 보고 판단해 주세요."
                  : "혜택 위에 작은 표로 보여요. 누구에게 맞는 혜택인지 한눈에 알 수 있어요."}
              </p>
              {err.label && <p className="text-[12px] text-red-500">{err.label}</p>}
            </div>

            {showActiveToggle && (
              <label className="flex items-center gap-2 text-[13px] text-cart-ink-60">
                <input
                  type="checkbox"
                  checked={o.is_active !== false}
                  onChange={(e) => patch(i, { is_active: e.target.checked })}
                  className="h-4 w-4"
                />
                이 혜택 켜 두기 — 끄면 앱과 웹에 보이지 않아요
              </label>
            )}
          </fieldset>
        );
      })}

      {offers.length < STORE_OFFER_MAX && (
        <button
          type="button"
          onClick={add}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-cart-rule text-[13px] font-semibold text-cart-ink-60"
        >
          <Plus className="h-4 w-4" />
          혜택 추가 ({offers.length}/{STORE_OFFER_MAX})
        </button>
      )}

      {listError && <p className="text-[12px] text-red-500">{listError}</p>}
    </div>
  );
}
