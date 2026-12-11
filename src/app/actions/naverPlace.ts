"use server";

// 매장 등록 화면의 「네이버 지도 링크로 주소 불러오기」. 로그인 없이 누구나 부르므로 IP 당 횟수를 묶는다.
import { lookupNaverPlace, type NaverPlaceLookup } from "@/lib/server/naverPlace";
import { Limits, RATE_LIMIT_MESSAGE, clientIpHash, hitThrottle } from "@/lib/server/throttle";

export async function lookupNaverPlaceAction(input: string): Promise<NaverPlaceLookup> {
  if (typeof input !== "string" || !input.trim())
    return { ok: false, error: "네이버 지도 링크를 붙여 넣어 주세요." };
  if (!(await hitThrottle(...Limits.naverPlace(await clientIpHash()))))
    return { ok: false, error: RATE_LIMIT_MESSAGE };
  const started = Date.now();
  const res = await lookupNaverPlace(input);
  console.info("[naverPlace] lookup", { ok: res.ok, ms: Date.now() - started });
  return res;
}
