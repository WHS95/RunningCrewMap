// src/lib/store/businessHours.ts — 매장 영업시간 (요일별 · 새벽 마감) 2026-12-12
//
// DB 의 stores.business_hours 는 글자(≤500자)다. 등록 화면은 요일마다 시간을 받아 아래처럼 만든다.
//   월–목·일 17:00–24:00
//   금–토 17:00–다음 날 01:00
//   화 휴무
// 마감이 오픈보다 이르면 「다음 날」이다. 24:00 은 자정 마감.
// 네이버 장소 페이지의 newBusinessHours 도 같은 모양으로 바꾼다(weekFromNaver).

export const WEEK_DAYS = ["월", "화", "수", "목", "금", "토", "일"] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];

export interface DayHours {
  closed: boolean;
  /** "HH:MM" — 비었으면 아직 안 적은 요일 */
  open: string;
  /** "HH:MM" 또는 "24:00" */
  close: string;
}

export type WeekHours = Record<WeekDay, DayHours>;

export interface BusinessHoursDraft {
  week: WeekHours;
  note: string;
}

export function emptyWeek(): WeekHours {
  return Object.fromEntries(
    WEEK_DAYS.map((d) => [d, { closed: false, open: "", close: "" }])
  ) as WeekHours;
}

export function emptyHoursDraft(): BusinessHoursDraft {
  return { week: emptyWeek(), note: "" };
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
export const isTime = (v: string) => TIME_RE.test(v);

export function toMinutes(v: string) {
  const [h, m] = v.split(":").map(Number);
  return h * 60 + m;
}

export function fromMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** 마감이 오픈과 같거나 이르면(24:00 제외) 다음 날 마감이다. */
export function closesNextDay(open: string, close: string) {
  if (!isTime(open) || !isTime(close) || close === "24:00") return false;
  return toMinutes(close) <= toMinutes(open);
}

/** 마감 표기: 00:00 → 24:00, 오픈보다 이르면 「다음 날 HH:MM」 */
export function formatClose(open: string, close: string) {
  if (close === "00:00") return "24:00";
  return closesNextDay(open, close) ? `다음 날 ${close}` : close;
}

/** 요일 묶음 표기: 연속 3일 이상은 「월–목」, 나머지는 「·」 */
export function summarizeWeekDays(days: readonly WeekDay[]): string {
  if (days.length === 7) return "매일";
  const ordered = WEEK_DAYS.filter((d) => days.includes(d));
  const runs: WeekDay[][] = [];
  let cur: WeekDay[] = [];
  for (const d of ordered) {
    const last = cur[cur.length - 1];
    if (last && WEEK_DAYS.indexOf(last) === WEEK_DAYS.indexOf(d) - 1) cur.push(d);
    else {
      if (cur.length) runs.push(cur);
      cur = [d];
    }
  }
  if (cur.length) runs.push(cur);
  return runs
    .map((r) => (r.length >= 3 ? `${r[0]}–${r[r.length - 1]}` : r.join("·")))
    .join("·");
}

function dayLabel(h: DayHours): string | null {
  if (h.closed) return "휴무";
  if (!isTime(h.open) || !isTime(h.close)) return null;
  if (h.open === "00:00" && (h.close === "24:00" || h.close === "00:00")) return "24시간";
  return `${h.open}–${formatClose(h.open, h.close)}`;
}

/** 요일별 시간 + 비고 → 저장할 글. 같은 시간인 요일끼리 묶는다. 아무것도 없으면 "". */
export function composeBusinessHours(draft: BusinessHoursDraft): string {
  const groups = new Map<string, WeekDay[]>();
  for (const d of WEEK_DAYS) {
    const label = dayLabel(draft.week[d]);
    if (!label) continue;
    groups.set(label, [...(groups.get(label) ?? []), d]);
  }
  // 영업하는 묶음 먼저(첫 요일 순), 휴무는 맨 끝.
  const lines = [...groups.entries()]
    .sort(([a, da], [b, db]) => {
      if ((a === "휴무") !== (b === "휴무")) return a === "휴무" ? 1 : -1;
      return WEEK_DAYS.indexOf(da[0]) - WEEK_DAYS.indexOf(db[0]);
    })
    .map(([label, days]) => `${summarizeWeekDays(days)} ${label}`);
  const note = draft.note.trim();
  if (note) lines.push(note);
  return lines.join("\n").slice(0, 500);
}

/** 네이버 장소 페이지 newBusinessHours[0] 모양(필요한 칸만). */
export interface NaverBusinessHour {
  businessHours?: Array<{
    day?: unknown;
    businessHours?: { start?: unknown; end?: unknown } | null;
    breakHours?: Array<{ start?: unknown; end?: unknown }> | null;
    description?: unknown;
  }> | null;
  freeText?: unknown;
}

/** 네이버 영업시간 → 등록 화면 초안. 요일 정보가 하나도 없으면 null. */
export function hoursFromNaver(src: NaverBusinessHour | null | undefined): BusinessHoursDraft | null {
  const list = Array.isArray(src?.businessHours) ? src!.businessHours! : [];
  const week = emptyWeek();
  const breaks = new Set<string>();
  let any = false;
  for (const item of list) {
    const day = item?.day;
    if (typeof day !== "string" || !(WEEK_DAYS as readonly string[]).includes(day)) continue;
    const d = day as WeekDay;
    const start = item.businessHours?.start;
    const end = item.businessHours?.end;
    if (typeof start === "string" && typeof end === "string" && isTime(start) && isTime(end)) {
      week[d] = { closed: false, open: start, close: end };
      any = true;
      for (const b of item.breakHours ?? []) {
        if (typeof b?.start === "string" && typeof b?.end === "string" && isTime(b.start) && isTime(b.end))
          breaks.add(`${b.start}–${b.end}`);
      }
    } else if (typeof item.description === "string" && /휴무/.test(item.description)) {
      week[d] = { closed: true, open: "", close: "" };
      any = true;
    }
  }
  if (!any) return null;
  const notes: string[] = [];
  if (breaks.size === 1) notes.push(`브레이크 타임 ${[...breaks][0]}`);
  if (typeof src?.freeText === "string" && src.freeText.trim())
    notes.push(src.freeText.replace(/\s+/g, " ").trim().slice(0, 200));
  return { week, note: notes.join("\n") };
}

// ----- 저장된 글 → 요일별 초안 (매장 수정 화면, 2026-12-12) -----
//
// composeBusinessHours 가 만든 글(「월–목·일 17:00–24:00」 「화 휴무」 「매일 24시간」 + 비고 줄)을 거꾸로 읽는다.
// 읽지 못한 줄은 비고로 보낸다. exact 가 true 면 다시 만든 글이 저장된 글과 똑같다 —
// 그때만 수정 화면이 요일별 입력을 바로 보여 준다(아니면 옛 글을 지우지 않게 글 칸으로 둔다).

const DASH = "[–\\-~]";
const TIME = "(\\d{1,2}:\\d{2})";
const RANGE_RE = new RegExp(`^${TIME}\\s*${DASH}\\s*(다음\\s*날\\s*)?${TIME}$`);

function padTime(v: string) {
  const [h, m] = v.split(":");
  return `${h.padStart(2, "0")}:${m}`;
}

function parseDays(src: string): WeekDay[] | null {
  if (src === "매일") return [...WEEK_DAYS];
  const out: WeekDay[] = [];
  for (const part of src.split("·")) {
    const range = part.split(/[–\-~]/);
    const idx = range.map((d) => (WEEK_DAYS as readonly string[]).indexOf(d.trim()));
    if (idx.some((i) => i < 0)) return null;
    if (idx.length === 1) out.push(WEEK_DAYS[idx[0]]);
    else if (idx.length === 2 && idx[0] < idx[1])
      for (let i = idx[0]; i <= idx[1]; i++) out.push(WEEK_DAYS[i]);
    else return null;
  }
  return out.length ? out : null;
}

function parseLabel(src: string): DayHours | null {
  if (src === "휴무") return { closed: true, open: "", close: "" };
  if (src === "24시간") return { closed: false, open: "00:00", close: "24:00" };
  const m = RANGE_RE.exec(src);
  if (!m) return null;
  const open = padTime(m[1]);
  const close = padTime(m[3]);
  if (!isTime(open) || !isTime(close)) return null;
  return { closed: false, open, close };
}

export function parseBusinessHours(text: string | null | undefined): {
  draft: BusinessHoursDraft;
  exact: boolean;
} {
  const src = (text ?? "").replace(/\r\n?/g, "\n").trim();
  const draft = emptyHoursDraft();
  if (!src) return { draft, exact: true };
  const seen = new Set<WeekDay>();
  const notes: string[] = [];
  for (const raw of src.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const sp = line.indexOf(" ");
    const days = sp > 0 ? parseDays(line.slice(0, sp)) : null;
    const hours = days ? parseLabel(line.slice(sp + 1).trim()) : null;
    if (!days || !hours || days.some((d) => seen.has(d))) {
      notes.push(line);
      continue;
    }
    for (const d of days) {
      seen.add(d);
      draft.week[d] = { ...hours };
    }
  }
  draft.note = notes.join("\n");
  return { draft, exact: composeBusinessHours(draft) === src };
}
