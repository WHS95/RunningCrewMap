// src/lib/server/pin-auth.ts
// 쿠키-프리 PIN 인증 코어 — bcrypt 검증 + 5회 실패 잠금.
// loginWithPin(쿠키 설정)과 백채널 verify-pin(쿠키 없음)이 SINGLE-SOURCE로 공유.
// 이 모듈은 next/headers 쿠키를 절대 건드리지 않는다.
import "server-only";
import { serverSupabase } from "@/lib/server/supabase";
import { isValidPinFormat, normalizeInstagramHandle, verifyPin } from "@/lib/server/pin";
import { Limits, hitThrottle } from "@/lib/server/throttle";

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000; // 15분

export type VerifyCrewPinResult =
  | { ok: true; crewId: string; pinSetAt: string }
  | { ok: false; reason: "invalid" | "locked" | "no-pin"; unlocksAt?: string };

/**
 * Escape SQL LIKE wildcards in the handle so ilike performs an exact
 * case-insensitive match (Instagram handles can contain '_').
 */
function escapeLikePattern(s: string): string {
  return s.replace(/[\\%_]/g, "\\$&");
}

/**
 * PIN 검증 + 잠금 처리의 단일 소스.
 * 쿠키를 설정하지 않으며, 성공 시 crewId와 pin_set_at(세션 발급 재료)을 반환한다.
 * loginWithPin은 이 결과로 쿠키를 굽고, 백채널은 토큰을 발급한다.
 */
export async function verifyCrewPin(
  instagramInput: string,
  pin: string
): Promise<VerifyCrewPinResult> {
  if (!isValidPinFormat(pin)) {
    return { ok: false, reason: "invalid" };
  }
  const handle = normalizeInstagramHandle(instagramInput);
  if (!handle) {
    return { ok: false, reason: "invalid" };
  }

  // ilike with escaped wildcards = case-insensitive exact match.
  // The crews_instagram_lower_unique_idx index guarantees ≤1 row.
  const { data, error } = await serverSupabase
    .from("crews")
    .select("id, pin_hash, pin_set_at, failed_pin_attempts, pin_locked_until")
    .ilike("instagram", escapeLikePattern(handle))
    .maybeSingle();

  if (error || !data) {
    return { ok: false, reason: "invalid" };
  }

  const row = data as {
    id: string;
    pin_hash: string | null;
    pin_set_at: string | null;
    failed_pin_attempts: number;
    pin_locked_until: string | null;
  };

  // 잠금 확인
  if (row.pin_locked_until) {
    const unlock = new Date(row.pin_locked_until).getTime();
    if (unlock > Date.now()) {
      return { ok: false, reason: "locked", unlocksAt: row.pin_locked_until };
    }
  }

  // PIN 미설정
  if (!row.pin_hash || !row.pin_set_at) {
    return { ok: false, reason: "no-pin" };
  }

  // 남용 제한(검토 4번): bcrypt 비교 전에 이 크루에 대한 시도를 예약한다.
  // 행 단위 5회 잠금은 병렬 요청 앞에서 +1 씩만 오르므로, 실제 상한은 이 시간창 카운터다.
  // SSO 백채널은 호출 IP 가 서버 하나라 IP 제한은 loginWithPin(브라우저 경로)에서만 건다.
  if (!(await hitThrottle(...Limits.pinByTarget("crew", row.id)))) {
    return {
      ok: false,
      reason: "locked",
      unlocksAt: new Date(Date.now() + LOCK_DURATION_MS).toISOString(),
    };
  }

  const ok = await verifyPin(pin, row.pin_hash);
  if (ok) {
    // 카운터 리셋
    await serverSupabase
      .from("crews")
      .update({ failed_pin_attempts: 0, pin_locked_until: null })
      .eq("id", row.id);
    return { ok: true, crewId: row.id, pinSetAt: row.pin_set_at };
  }

  const fail = await recordPinFailure("crews", row.id, row.failed_pin_attempts);
  if (fail.locked) return { ok: false, reason: "locked", unlocksAt: fail.unlocksAt };

  return { ok: false, reason: "invalid" };
}

/**
 * PIN 실패 1회 기록 — 크루 · 매장 공용(같은 열 이름: failed_pin_attempts · pin_locked_until).
 * 읽은 값 그대로일 때만 +1 하는 CAS. 경합으로 빗나가면 최신값을 다시 읽는다.
 * MAX_FAILED_ATTEMPTS 에 닿으면 LOCK_DURATION_MS 동안 잠근다.
 * (병렬 요청 앞에서는 +1 만 오를 수 있다 — 상한은 hitThrottle 시간창이 맡는다.)
 */
export async function recordPinFailure(
  table: "crews" | "stores",
  id: string,
  readAttempts: number
): Promise<{ locked: false } | { locked: true; unlocksAt: string }> {
  const current = Number.isFinite(readAttempts) ? readAttempts : 0;
  const { data: incData, error: incErr } = await serverSupabase
    .from(table)
    .update({ failed_pin_attempts: current + 1 })
    .eq("id", id)
    .eq("failed_pin_attempts", current)
    .select("failed_pin_attempts")
    .maybeSingle();

  let nextAttempts: number;
  if (incErr || !incData) {
    const { data: reread } = await serverSupabase
      .from(table)
      .select("failed_pin_attempts")
      .eq("id", id)
      .maybeSingle();
    nextAttempts = reread
      ? (reread as { failed_pin_attempts: number }).failed_pin_attempts
      : current + 1;
  } else {
    nextAttempts = (incData as { failed_pin_attempts: number }).failed_pin_attempts;
  }

  if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
    const unlocksAt = new Date(Date.now() + LOCK_DURATION_MS).toISOString();
    await serverSupabase
      .from(table)
      .update({ failed_pin_attempts: 0, pin_locked_until: unlocksAt })
      .eq("id", id);
    return { locked: true, unlocksAt };
  }
  return { locked: false };
}
