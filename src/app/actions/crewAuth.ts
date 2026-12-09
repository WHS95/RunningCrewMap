"use server";

import { serverSupabase } from "@/lib/server/supabase";
import {
  generateRandomPin,
  hashPin,
  isValidNewPinFormat,
  isWeakPin,
  verifyPin,
} from "@/lib/server/pin";
import { verifyCrewPin } from "@/lib/server/pin-auth";
import {
  clearCrewSessionCookie,
  getCrewSession,
  setCrewSessionCookie,
} from "@/lib/server/crewSession";
import { isSignedAdmin } from "@/lib/server/adminSession";
import { Limits, clientIpHash, hitThrottle } from "@/lib/server/throttle";
import crypto from "crypto";

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export async function logoutCrew(): Promise<void> {
  await clearCrewSessionCookie();
}

type LoginResult =
  | { ok: true; crewId: string }
  | {
      ok: false;
      reason: "invalid" | "locked" | "no-pin" | "rate-limited";
      unlocksAt?: string;
    };

/**
 * PIN 로그인 (redirect 경로용). 검증·잠금 코어는 verifyCrewPin으로 단일 소스화하고,
 * 여기서는 성공 시 세션 쿠키만 굽는다.
 */
export async function loginWithPin(
  instagramInput: string,
  pin: string
): Promise<LoginResult> {
  // 남용 제한(검토 4번) — 브라우저 경로만 IP 제한. 크루당 제한은 verifyCrewPin 안에서.
  if (!(await hitThrottle(...Limits.pinByIp(await clientIpHash()))))
    return { ok: false, reason: "rate-limited" };
  const result = await verifyCrewPin(instagramInput, pin);
  if (!result.ok) {
    return result;
  }
  // 검증 성공 — 세션 쿠키 발급 (백채널 경로에는 없는, 이 함수 고유의 동작)
  await setCrewSessionCookie(result.crewId, result.pinSetAt);
  return { ok: true, crewId: result.crewId };
}

type SetPinResult =
  | { ok: true }
  | { ok: false; reason: "invalid-token" | "weak-pin" | "bad-format" | "rate-limited" };

export async function setCrewPinWithToken(
  crewId: string,
  token: string,
  pin: string
): Promise<SetPinResult> {
  // 신규 PIN 설정은 정확히 8자리 강제
  if (!isValidNewPinFormat(pin)) return { ok: false, reason: "bad-format" };
  if (isWeakPin(pin)) return { ok: false, reason: "weak-pin" };
  if (!crewId || !token) return { ok: false, reason: "invalid-token" };

  const { data, error } = await serverSupabase
    .from("crews")
    .select("id, edit_token")
    .eq("id", crewId)
    .maybeSingle();
  if (error || !data) return { ok: false, reason: "invalid-token" };
  const row = data as { id: string; edit_token: string | null };
  if (!row.edit_token || !safeEqual(row.edit_token, token)) return { ok: false, reason: "invalid-token" };

  // 남용 제한(검토 4번) — 해시 전에, 크루당 · IP 당.
  if (!(await hitThrottle(...Limits.pinSet("crew", crewId, await clientIpHash()))))
    return { ok: false, reason: "rate-limited" };

  const hash = await hashPin(pin);
  const pinSetAt = new Date().toISOString();
  const { error: upErr } = await serverSupabase
    .from("crews")
    .update({
      pin_hash: hash,
      pin_set_at: pinSetAt,
      failed_pin_attempts: 0,
      pin_locked_until: null,
    })
    .eq("id", crewId);
  if (upErr) return { ok: false, reason: "invalid-token" };

  await setCrewSessionCookie(crewId, pinSetAt);
  return { ok: true };
}

// 서명 없는 auth=true 쿠키는 누구나 만들 수 있다 → 임시 PIN 평문을 돌려주는
// clearCrewPinAdmin 은 서명 쿠키(admin_sig)까지 확인한다 (2026-12-08).
async function requireAdmin(): Promise<boolean> {
  return isSignedAdmin();
}

/**
 * Admin-only: 크루 PIN을 임시 PIN으로 재발급.
 *
 * 예전에는 pin_hash를 null로 비우고 수정 링크만 새로 발급했지만,
 * 관리자가 크루장에게 바로 전달할 수 있도록 8자리 임시 PIN을 생성해
 * 설정하고 평문을 딱 한 번 반환한다 (DB에는 해시만 저장).
 * edit_token도 함께 회전시켜 유출된 예전 링크를 무효화한다.
 */
export async function clearCrewPinAdmin(
  crewId: string
): Promise<
  | { ok: true; newEditToken: string; tempPin: string }
  | { ok: false; reason: "unauthorized" | "not-found" }
> {
  if (!(await requireAdmin())) return { ok: false, reason: "unauthorized" };
  if (!crewId) return { ok: false, reason: "not-found" };

  const newToken = crypto.randomUUID();
  const newPinSetAt = new Date().toISOString();
  const tempPin = generateRandomPin();
  const tempPinHash = await hashPin(tempPin);

  const { data, error } = await serverSupabase
    .from("crews")
    .update({
      pin_hash: tempPinHash,
      pin_set_at: newPinSetAt, // 기존 세션 즉시 무효화
      failed_pin_attempts: 0,
      pin_locked_until: null,
      edit_token: newToken,
    })
    .eq("id", crewId)
    .select("id")
    .maybeSingle();

  if (error || !data) return { ok: false, reason: "not-found" };
  return { ok: true, newEditToken: newToken, tempPin };
}

export async function changeCrewPin(
  currentPin: string,
  newPin: string
): Promise<
  | { ok: true }
  | {
      ok: false;
      reason: "unauthenticated" | "wrong-pin" | "weak-pin" | "bad-format" | "rate-limited";
    }
> {
  const session = await getCrewSession();
  if (!session) return { ok: false, reason: "unauthenticated" };
  // PIN 변경도 새 PIN은 정확히 8자리 강제
  if (!isValidNewPinFormat(newPin)) return { ok: false, reason: "bad-format" };
  if (isWeakPin(newPin)) return { ok: false, reason: "weak-pin" };

  const { data, error } = await serverSupabase
    .from("crews")
    .select("pin_hash")
    .eq("id", session.crewId)
    .maybeSingle();
  if (error || !data) return { ok: false, reason: "unauthenticated" };
  const row = data as { pin_hash: string | null };
  if (!row.pin_hash) return { ok: false, reason: "unauthenticated" };

  // 남용 제한(검토 4·8번) — 세션 보유자가 현재 PIN 을 대입하지 못하게, bcrypt 전에 예약.
  if (
    !(await hitThrottle(
      ...Limits.pinByTarget("crew", session.crewId),
      ...Limits.pinByIp(await clientIpHash())
    ))
  )
    return { ok: false, reason: "rate-limited" };

  const ok = typeof currentPin === "string" && (await verifyPin(currentPin, row.pin_hash));
  if (!ok) return { ok: false, reason: "wrong-pin" };

  const hash = await hashPin(newPin);
  const newPinSetAt = new Date().toISOString();
  await serverSupabase
    .from("crews")
    .update({ pin_hash: hash, pin_set_at: newPinSetAt })
    .eq("id", session.crewId);

  // 새 세션 발급 — 사용자의 현재 세션이 끊기지 않게
  await setCrewSessionCookie(session.crewId, newPinSetAt);
  return { ok: true };
}
