// src/lib/server/throttle.ts — 남용 제한 (2026-12-09 검토 4·8번)
//
// 서버리스라 메모리 카운터는 인스턴스마다 따로 돌아 의미가 없다. 그래서 DB 의
// public.request_throttle 표와 public.throttle_hit() 함수(마이그레이션 A, service_role 전용)로
// "키 + 고정 시간창" 카운터를 원자적으로 올린다(INSERT … ON CONFLICT DO UPDATE … RETURNING).
//
// - 시도를 "먼저 예약"한다: bcrypt 비교 · 해시 · DB 쓰기 전에 부른다. 병렬로 몰려와도 한도 넘는
//   요청은 비교 단계에 닿지 못한다(행 단위 실패 카운터의 CAS 는 병렬 요청 앞에서 +1 만 오른다).
// - IP 는 원문을 저장하지 않는다 — 서버 비밀에서 파생한 키로 HMAC 한 앞 32자만 키에 쓴다.
// - DB 오류(마이그레이션 미적용 등)면 막지 않고 에러 로그만 남긴다(가용성 우선). 공격자가
//   만들 수 있는 실패가 아니다 — 키는 서버가 만든다.
import "server-only";
import crypto from "crypto";
import { headers } from "next/headers";
import { serverSupabase } from "@/lib/server/supabase";

export const RATE_LIMIT_MESSAGE = "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";

function ipKey(): Buffer {
  const secret = (process.env.CREW_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET || "").trim();
  return crypto.createHash("sha256").update(`throttle-ip-v1:${secret}`).digest();
}

/** 요청 IP 의 HMAC(앞 32자). Vercel 은 x-forwarded-for 를 플랫폼이 다시 쓴다. */
export async function clientIpHash(): Promise<string> {
  let ip = "unknown";
  try {
    const h = await headers();
    ip =
      h.get("x-real-ip")?.trim() ||
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown";
  } catch {
    // 요청 맥락 밖 — 모든 호출이 같은 키를 쓰게 된다(보수적).
  }
  return crypto.createHmac("sha256", ipKey()).update(ip).digest("hex").slice(0, 32);
}

export interface ThrottleRule {
  /** 키 (행동:대상). 200자 이내. */
  key: string;
  /** 시간창 안 허용 횟수 */
  limit: number;
  /** 시간창(초) */
  windowSecs: number;
}

/** 한 번 시도를 기록하고 허용 여부를 돌려준다. 여러 규칙이면 모두 기록하고 하나라도 넘으면 false. */
export async function hitThrottle(...rules: ThrottleRule[]): Promise<boolean> {
  let allowed = true;
  for (const r of rules) {
    const { data, error } = await serverSupabase.rpc("throttle_hit", {
      p_key: r.key.slice(0, 200),
      p_limit: r.limit,
      p_window_secs: r.windowSecs,
    });
    if (error) {
      console.error("[throttle] throttle_hit 실패 — 제한 없이 진행:", error.message);
      continue;
    }
    if (data === false) {
      allowed = false;
      console.warn(`[throttle] 한도 초과: ${r.key.split(":")[0]}`);
    }
  }
  return allowed;
}

const MIN = 60;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** 자주 쓰는 규칙 묶음. */
export const Limits = {
  /** 크루·매장 등록 — IP 당 시간 5건 · 하루 20건, 종류별 전체 시간 60건 */
  register: (kind: "crew" | "store", ip: string): ThrottleRule[] => [
    { key: `register:${kind}:ip:${ip}`, limit: 5, windowSecs: HOUR },
    { key: `register:${kind}:ipday:${ip}`, limit: 20, windowSecs: DAY },
    { key: `register:${kind}:all`, limit: 60, windowSecs: HOUR },
  ],
  /** 네이버 지도 링크로 주소 불러오기 — IP 당 10분 20건 (네이버 장소 페이지를 우리 서버가 대신 연다) */
  naverPlace: (ip: string): ThrottleRule[] => [{ key: `naverplace:ip:${ip}`, limit: 20, windowSecs: 10 * MIN }],
  /** PIN · 확인 번호 입력(로그인 · 변경 · 대조) — IP 당 10분 30건 */
  pinByIp: (ip: string): ThrottleRule[] => [{ key: `pin:ip:${ip}`, limit: 30, windowSecs: 10 * MIN }],
  /** 한 크루·매장에 대한 PIN 시도 — 15분 10건 · 하루 30건 (행 단위 5회 잠금과 별도) */
  pinByTarget: (kind: "crew" | "store", id: string): ThrottleRule[] => [
    { key: `pin:${kind}:${id}`, limit: 10, windowSecs: 15 * MIN },
    { key: `pin:${kind}day:${id}`, limit: 30, windowSecs: DAY },
  ],
  /** PIN · 확인 번호 새로 정하기 — 대상당 시간 10건, IP 당 시간 20건 */
  pinSet: (kind: "crew" | "store" | "storecode", id: string, ip: string): ThrottleRule[] => [
    { key: `pinset:${kind}:${id}`, limit: 10, windowSecs: HOUR },
    { key: `pinset:ip:${ip}`, limit: 20, windowSecs: HOUR },
  ],
};
