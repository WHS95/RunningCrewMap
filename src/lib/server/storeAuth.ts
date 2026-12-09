// src/lib/server/storeAuth.ts — 매장 수정 권한 (서버 전용)
//
// 서버 액션 파일("use server")의 export 는 모두 공개 POST 엔드포인트라, 권한 헬퍼는
// 여기("server-only")에 두고 store.ts 등이 함께 import 한다.
// 판정: 관리자(서명 쿠키) · 매장 PIN 세션(pin_set_at 대조) · edit_token(상수 시간 비교).
import "server-only";
import crypto from "crypto";
import { serverSupabase } from "./supabase";
import { getStoreSession } from "./storeSession";
import { isSignedAdmin } from "./adminSession";

/** 상수 시간 문자열 비교 (길이가 다르면 false). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/** 이 매장의 edit_token 과 같은지. */
export async function storeEditTokenMatches(
  storeId: string,
  token: string | null | undefined
): Promise<boolean> {
  if (!storeId || typeof token !== "string" || token.length === 0 || token.length > 200)
    return false;
  const { data } = await serverSupabase
    .from("stores")
    .select("edit_token")
    .eq("id", storeId)
    .maybeSingle();
  const cur = (data as { edit_token?: string | null } | null)?.edit_token;
  return typeof cur === "string" && cur.length > 0 && safeEqual(cur, token);
}

/** 관리자(서명) · 매장 PIN 세션 · edit_token 중 하나로 이 매장 수정 권한이 있는지. */
export async function authorizeStoreEdit(
  storeId: string,
  token: string | null | undefined,
  opts: { allowAdmin?: boolean } = {}
): Promise<{ ok: true; isAdmin: boolean } | { ok: false }> {
  if (!storeId) return { ok: false };
  if (opts.allowAdmin !== false && (await isSignedAdmin())) return { ok: true, isAdmin: true };
  const session = await getStoreSession();
  if (session && session.storeId === storeId) return { ok: true, isAdmin: false };
  if (await storeEditTokenMatches(storeId, token)) return { ok: true, isAdmin: false };
  return { ok: false };
}

export async function canEditStore(
  storeId: string,
  token: string | null | undefined
): Promise<boolean> {
  return (await authorizeStoreEdit(storeId, token)).ok;
}
