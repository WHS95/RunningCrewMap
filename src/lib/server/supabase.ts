import "server-only";
import { createClient } from "@supabase/supabase-js";

// Trim env values defensively — at least one .env line had whitespace
// around the `=` (e.g. `SUPABASE_SERVICE_ROLE_KEY =foo`) which some
// loaders keep as a key with a trailing space, making the var look
// undefined here. Trimming both sides keeps us safe either way.
const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
const supabaseKey = serviceKey || anonKey;

// 운영 배포인지. NODE_ENV 는 Preview 와 로컬 `next build` 에서도 production 이라 쓰지 않는다.
const isProductionDeploy = process.env.VERCEL_ENV === "production";

// service role 키 없이 anon 으로 떨어지면 서버 쓰기가 RLS 에 막히거나(잠금 B 이후),
// 잠금 전에는 공개 키 권한으로 조용히 성공해 버린다 → 운영에서는 쓰기를 실패로 닫는다
// (2026-12-09 검토 9번). 공개 데이터 읽기(GET/HEAD)는 그대로 둔다 — 지도·목록은 살아 있게.
// import 시점에 throw 하지 않는다(빌드의 정적 생성이 이 모듈을 import 한다).
const blockWrites = isProductionDeploy && !serviceKey;

if (!supabaseUrl) {
  // Loud, single-line warning — surfaces in the dev overlay so a missing
  // env var doesn't masquerade as an empty `{}` PostgrestError.
  console.warn(
    "[serverSupabase] NEXT_PUBLIC_SUPABASE_URL is missing or empty. " +
      "Server-side Supabase calls will fail."
  );
}
if (!serviceKey) {
  if (blockWrites)
    console.error(
      "[serverSupabase] 운영 배포에 SUPABASE_SERVICE_ROLE_KEY 가 없습니다. 서버 쓰기(등록·수정·PIN·삭제)를 모두 실패로 닫습니다."
    );
  else
    console.warn(
      "[serverSupabase] SUPABASE_SERVICE_ROLE_KEY 가 없어 anon 키로 동작합니다(개발 환경 경고). 잠금(B) 이후에는 서버 쓰기가 RLS 에 막힙니다."
    );
}
if (!supabaseKey) {
  console.warn(
    "[serverSupabase] Neither SUPABASE_SERVICE_ROLE_KEY nor " +
      "NEXT_PUBLIC_SUPABASE_ANON_KEY is set. Server-side Supabase calls " +
      "will fail."
  );
}

/** 운영 + service role 키 없음일 때 쓰기 요청(GET/HEAD 외)을 보내지 않고 실패시키는 fetch. */
const guardedFetch: typeof fetch = async (input, init) => {
  const method = (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    console.error(
      `[serverSupabase] SUPABASE_SERVICE_ROLE_KEY 없음 — 쓰기 요청을 막았습니다: ${method} ${
        url.replace(supabaseUrl, "").split("?")[0]
      }`
    );
    return new Response(
      JSON.stringify({
        code: "SERVICE_ROLE_MISSING",
        message: "server write blocked: SUPABASE_SERVICE_ROLE_KEY is not set",
        details: null,
        hint: null,
      }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }
  return fetch(input, init);
};

export const serverSupabase = createClient(
  supabaseUrl,
  supabaseKey,
  blockWrites ? { global: { fetch: guardedFetch } } : undefined
);
