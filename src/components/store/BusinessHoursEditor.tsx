"use client";

// 요일별 영업시간 입력 (2026-12-12). 요일마다 오픈 · 마감 · 휴무를 고르고,
// 마감이 오픈보다 이르면 「다음 날」로 보여 준다. 저장 글은 composeBusinessHours 가 만든다.
import {
  WEEK_DAYS,
  composeBusinessHours,
  fromMinutes,
  isTime,
  toMinutes,
  type BusinessHoursDraft,
  type DayHours,
  type WeekDay,
} from "@/lib/store/businessHours";

const STEP = 30;
const selectCls =
  "h-9 min-w-0 flex-1 rounded-md border border-cart-rule bg-transparent px-2 text-[13px] text-cart-ink tabular-nums disabled:opacity-30";
const chipCls =
  "px-2.5 py-1 rounded-md border border-cart-rule text-[11px] tracking-[0.18em] text-cart-ink-60";

/** 오픈 칸: 00:00 ~ 23:30 (불러온 값이 30분 단위가 아니면 끼워 넣는다) */
function openOptions(current: string) {
  const list: string[] = [];
  for (let m = 0; m < 24 * 60; m += STEP) list.push(fromMinutes(m));
  if (isTime(current) && current !== "24:00" && !list.includes(current)) {
    list.push(current);
    list.sort();
  }
  return list;
}

/** 마감 칸: 오픈 다음부터 24시간 — 자정을 넘으면 「다음 날 HH:MM」 */
function closeOptions(open: string, current: string): Array<{ value: string; label: string }> {
  const start = isTime(open) ? toMinutes(open) : 0;
  const mins: number[] = [];
  for (let m = STEP; m <= 24 * 60; m += STEP) mins.push(start + m);
  if (isTime(current)) {
    let c = current === "24:00" ? 24 * 60 : toMinutes(current);
    if (c <= start) c += 24 * 60;
    if (!mins.includes(c)) {
      mins.push(c);
      mins.sort((a, b) => a - b);
    }
  }
  return mins.map((m) => {
    if (m === 24 * 60) return { value: "24:00", label: "24:00" };
    if (m > 24 * 60) {
      const v = fromMinutes(m - 24 * 60);
      return { value: v, label: `다음 날 ${v}` };
    }
    const v = fromMinutes(m);
    return { value: v, label: v };
  });
}

export function BusinessHoursEditor({
  value,
  onChange,
}: {
  value: BusinessHoursDraft;
  onChange: (next: BusinessHoursDraft) => void;
}) {
  const setDay = (d: WeekDay, patch: Partial<DayHours>) =>
    onChange({ ...value, week: { ...value.week, [d]: { ...value.week[d], ...patch } } });

  // 처음 시간을 적은 요일의 시간을 휴무가 아닌 모든 요일에 넣는다.
  const firstFilled = WEEK_DAYS.map((d) => value.week[d]).find(
    (h) => !h.closed && isTime(h.open) && isTime(h.close)
  );
  const copyToAll = () => {
    if (!firstFilled) return;
    const week = { ...value.week };
    for (const d of WEEK_DAYS)
      if (!week[d].closed) week[d] = { closed: false, open: firstFilled.open, close: firstFilled.close };
    onChange({ ...value, week });
  };
  const clearAll = () =>
    onChange({
      ...value,
      week: Object.fromEntries(
        WEEK_DAYS.map((d) => [d, { closed: false, open: "", close: "" }])
      ) as BusinessHoursDraft["week"],
    });

  const preview = composeBusinessHours(value);

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <label className="text-[13px] font-semibold text-cart-ink">영업시간 (선택)</label>
          <span className="text-[11px] text-cart-ink-40">자정을 넘기면 「다음 날」로 골라요</span>
        </div>
        <div className="space-y-1.5">
          {WEEK_DAYS.map((d) => {
            const h = value.week[d];
            const weekend = d === "토" || d === "일";
            return (
              <div key={d} className="flex items-center gap-1.5">
                <span
                  className={`w-5 shrink-0 text-center text-[13px] font-semibold ${
                    weekend ? "text-red-400" : "text-cart-ink"
                  }`}
                >
                  {d}
                </span>
                <select
                  aria-label={`${d}요일 오픈`}
                  value={h.open}
                  disabled={h.closed}
                  onChange={(e) => {
                    const open = e.target.value;
                    // 마감이 비었으면 오픈 8시간 뒤로 먼저 채워 둔다.
                    const close = h.close || (open ? fromMinutes((toMinutes(open) + 8 * 60) % (24 * 60)) : "");
                    setDay(d, { open, close: close === "00:00" ? "24:00" : close });
                  }}
                  className={selectCls}
                >
                  <option value="">오픈</option>
                  {openOptions(h.open).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <span className="text-cart-ink-40 text-[12px]">–</span>
                <select
                  aria-label={`${d}요일 마감`}
                  value={h.close}
                  disabled={h.closed || !h.open}
                  onChange={(e) => setDay(d, { close: e.target.value })}
                  className={selectCls}
                >
                  <option value="">마감</option>
                  {closeOptions(h.open, h.close).map((o) => (
                    <option key={o.label} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-pressed={h.closed}
                  onClick={() => setDay(d, { closed: !h.closed })}
                  className={`h-9 shrink-0 px-2.5 rounded-md border text-[12px] ${
                    h.closed
                      ? "border-[hsl(var(--lime))] bg-[hsl(var(--lime))] text-[hsl(var(--lime-foreground))]"
                      : "border-cart-rule text-cart-ink-60"
                  }`}
                >
                  휴무
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button type="button" onClick={copyToAll} disabled={!firstFilled} className={`${chipCls} disabled:opacity-40`}>
            첫 시간 모든 요일에 적용
          </button>
          <button type="button" onClick={clearAll} className={chipCls}>
            시간 모두 지우기
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-[13px] font-semibold text-cart-ink">비고 · 예외 (선택)</label>
        <textarea
          value={value.note}
          onChange={(e) => onChange({ ...value, note: e.target.value })}
          rows={2}
          maxLength={200}
          placeholder="예: 브레이크 타임 15:00–17:00, 공휴일 휴무, 격주 화요일 휴무"
          className="w-full rounded-md border border-cart-rule bg-transparent px-3 py-2 text-sm text-cart-ink placeholder:text-cart-ink-40"
        />
      </div>

      <div className="rounded-md border border-cart-rule/60 bg-cart-paper/40 px-3 py-2">
        <p className="text-[11px] tracking-[0.18em] text-cart-ink-40">미리보기</p>
        <p className="text-sm text-cart-ink mt-1 whitespace-pre-line break-keep">
          {preview || <span className="text-cart-ink-40">아직 입력된 영업시간이 없어요</span>}
        </p>
      </div>
    </div>
  );
}
