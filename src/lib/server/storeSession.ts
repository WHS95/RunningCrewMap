// src/lib/server/storeSession.ts
// 매장 사장님 PIN 세션 쿠키 — crewSession 과 같은 수준(2026-12-09 검토 3번).
//
// - exp(만료)를 서명 안에 넣고 검증한다.
// - DB 의 stores.pin_set_at 과 대조한다 → 관리자 PIN 초기화 · PIN 변경 시 기존 세션 즉시 무효.
// - 서명 비교는 timingSafeEqual.
// - HMAC 입력에 `store:` 도메인 접두사 → 크루·관리자 쿠키 서명과 섞이지 않는다.
// - 키: STORE_SESSION_SECRET(32자 이상). 없으면 CREW_SESSION_SECRET 에서 `store-session-v1` 로
//   HMAC 파생한 별도 키를 쓴다(크루 키를 그대로 공유하지 않는다). 둘 다 없으면 실패로 닫는다.
//
// 쿠키 형식이 바뀌어 예전 매장 세션은 한 번 끊긴다(다시 PIN 로그인).
import "server-only";
import { cookies } from "next/headers";
import crypto from "crypto";

const COOKIE_NAME = "store_session";
const MAX_AGE_SECS = 60 * 60 * 24 * 30; // 30일

interface StoreSessionPayload {
  storeId: string;
  pinSetAt: string; // ISO. DB의 pin_set_at과 일치해야 유효.
  exp: number; // epoch seconds
}

function getKey(): Buffer {
  const own = process.env.STORE_SESSION_SECRET?.trim();
  if (own && own.length >= 32) return Buffer.from(own, "utf8");
  const crew = process.env.CREW_SESSION_SECRET?.trim();
  if (crew && crew.length >= 32)
    return crypto.createHmac("sha256", crew).update("store-session-v1").digest();
  throw new Error(
    "STORE_SESSION_SECRET (32자 이상) 또는 CREW_SESSION_SECRET 이 없어 매장 세션을 만들 수 없습니다."
  );
}

function sign(payloadB64: string, key: Buffer): string {
  return crypto.createHmac("sha256", key).update(`store:${payloadB64}`).digest("base64url");
}

function timingSafeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function createStoreSessionToken(storeId: string, pinSetAt: string): string {
  if (!storeId || !pinSetAt) throw new Error("store session needs storeId and pinSetAt");
  const payload: StoreSessionPayload = {
    storeId,
    pinSetAt,
    exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECS,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sign(body, getKey())}`;
}

function decodeStoreSession(raw: string): StoreSessionPayload | null {
  const dot = raw.indexOf(".");
  if (dot < 0) return null;
  const body = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!timingSafeEqual(sig, sign(body, getKey()))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as StoreSessionPayload;
    if (
      typeof p.storeId !== "string" ||
      typeof p.pinSetAt !== "string" ||
      p.pinSetAt.length === 0 ||
      typeof p.exp !== "number"
    )
      return null;
    if (p.exp <= Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch {
    return null;
  }
}

export async function setStoreSessionCookie(token: string) {
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECS,
  });
}

export async function clearStoreSessionCookie() {
  const jar = await cookies();
  jar.set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/**
 * 현재 요청의 매장 세션. 서명 · 만료 · DB pin_set_at 일치(그리고 PIN 이 아직 설정돼 있음)까지
 * 통과해야 { storeId } 를 돌려준다. 하나라도 실패하면 null.
 */
export async function getStoreSession(): Promise<{ storeId: string } | null> {
  const jar = await cookies();
  const raw = jar.get(COOKIE_NAME)?.value;
  if (!raw) return null;
  let payload: StoreSessionPayload | null = null;
  try {
    payload = decodeStoreSession(raw);
  } catch (e) {
    // 키 미설정 등 — 페이지를 죽이지 않고 세션 없음으로 본다(토큰 경로는 그대로).
    console.error("[storeSession] 세션 검증 실패:", e);
    return null;
  }
  if (!payload) return null;

  const { serverSupabase } = await import("@/lib/server/supabase");
  const { data, error } = await serverSupabase
    .from("stores")
    .select("pin_hash, pin_set_at")
    .eq("id", payload.storeId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { pin_hash: string | null; pin_set_at: string | null };
  if (!row.pin_hash || !row.pin_set_at) return null;
  // timestamptz 는 PostgREST 가 "+00:00" 형식으로 돌려줄 수 있어 시각 값으로 비교한다.
  if (new Date(row.pin_set_at).getTime() !== new Date(payload.pinSetAt).getTime()) return null;
  return { storeId: payload.storeId };
}
