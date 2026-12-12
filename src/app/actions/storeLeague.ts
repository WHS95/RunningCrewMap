// src/app/actions/storeLeague.ts
// 매장 혜택(store_offers) · 매장 확인 번호 · 런하우스 리그 앱 소개 동의 — 수정 Server Action.
//
// 이 파일의 export 는 모두 공개 POST 엔드포인트다. 그래서 권한을 확인하는 액션만 export 한다.
//   - 등록 때 저장은 registerStore(src/app/actions/store.ts) 가 같은 요청 안에서 한다.
//   - 수정(updateStoreLeagueSettings): 매장 PIN 세션 · edit_token · 서명된 관리자(isSignedAdmin).
"use server";

import { z } from "zod";
import { serverSupabase } from "@/lib/server/supabase";
import { authorizeStoreEdit } from "@/lib/server/storeAuth";
import {
  checkConfirmCode,
  codeMatchesStorePin,
  computeStoreRegion,
  hasConfirmCode,
  loadStoreLeagueSettings,
  saveConfirmCode,
  syncStoreOffers,
} from "@/lib/server/storeLeague";
import {
  StoreOffersEditSchema,
  offersDigest,
  summarizeOffers,
  type StoreOffer,
  type StoreOfferInput,
} from "@/lib/store/offers";
import { revalidateStoresCache } from "./store";
import { Limits, RATE_LIMIT_MESSAGE, clientIpHash, hitThrottle } from "@/lib/server/throttle";

function firstIssue(e: z.ZodError): string {
  return e.issues[0]?.message ?? "입력값을 다시 확인해 주세요.";
}

export async function updateStoreLeagueSettings(
  storeId: string,
  token: string | null,
  input: {
    offers: StoreOfferInput[];
    leagueListing: boolean;
    /** 바꿀 때만. 빈 값이면 기존 번호를 그대로 둔다. */
    confirmCode?: string;
  }
): Promise<{
  success: boolean;
  error?: string;
  /** 저장 뒤 DB 상태 — 새 혜택의 id 를 화면이 받아야 다시 저장할 때 중복으로 들어가지 않는다. */
  saved?: {
    offers: StoreOffer[];
    league_listing: boolean;
    has_confirm_code: boolean;
    confirm_code_set_at: string | null;
  };
}> {
  const auth = await authorizeStoreEdit(storeId, token);
  if (!auth.ok)
    return {
      success: false,
      error: "권한이 없어요. 매장 PIN으로 다시 로그인해 주세요. (관리자는 관리자 로그인을 다시 해 주세요)",
    };

  const parsed = StoreOffersEditSchema.safeParse(input?.offers ?? []);
  if (!parsed.success) return { success: false, error: firstIssue(parsed.error) };
  const offers = parsed.data as StoreOfferInput[];
  const leagueListing = input?.leagueListing === true;

  const code = (input?.confirmCode ?? "").trim();
  if (code) {
    const codeErr = await checkConfirmCode(code);
    if (codeErr) return { success: false, error: codeErr };
    // 남용 제한(검토 4·8번): 「PIN 과 같다」 오류로 수정 권한자가 PIN 을 대입해 알아내지 못하게,
    // bcrypt 비교 · 해시 전에 매장당 · IP 당 시도를 예약한다(setStorePin 과 같은 장치).
    if (!(await hitThrottle(...Limits.pinSet("storecode", storeId, await clientIpHash()))))
      return { success: false, error: RATE_LIMIT_MESSAGE };
    if (await codeMatchesStorePin(storeId, code))
      return { success: false, error: "매장 확인 번호는 수정용 PIN과 다른 번호로 정해 주세요." };
  }

  // 앱에 소개하려면 켜진 혜택과 확인 번호가 있어야 한다(직원이 혜택 사용을 확인할 번호).
  if (leagueListing && !offers.some((o) => o.is_active !== false))
    return {
      success: false,
      error: "런하우스 리그 앱에 소개하려면 켜 둔 혜택이 하나 이상 있어야 해요.",
    };
  if (leagueListing && !code && !(await hasConfirmCode(storeId)))
    return {
      success: false,
      error: "런하우스 리그 앱에 소개하려면 매장 확인 번호를 정해 주세요.",
    };

  // 혜택이 있던 매장은 0개로 만들 수 없다 — 0개가 되면 옛 두 칸(혜택에서 만든 문장)이 그대로 공개되기 때문.
  // 잠시 멈추려면 혜택을 끈다(켜진 혜택이 없으면 두 칸이 「잠시 쉬고 있어요」로 바뀐다).
  if (offers.length === 0) {
    const { count, error: cntErr } = await serverSupabase
      .from("store_offers")
      .select("id", { count: "exact", head: true })
      .eq("store_id", storeId);
    if (cntErr) return { success: false, error: cntErr.message };
    if ((count ?? 0) > 0)
      return {
        success: false,
        error: "혜택을 모두 지울 수는 없어요. 잠시 멈추려면 「이 혜택 켜 두기」를 꺼 주세요.",
      };
  }

  const sync = await syncStoreOffers(storeId, offers);
  if (sync.error) return { success: false, error: sync.error };

  const patch: Record<string, unknown> = {
    league_listing: leagueListing,
    ...(await computeStoreRegion(storeId)),
  };
  if (code) {
    const saved = await saveConfirmCode(storeId, code);
    if (saved.error) return { success: false, error: saved.error };
    patch.confirm_code_set_at = saved.setAt;
  }
  // 혜택이 있으면 기존 웹 화면용 두 칸을 다시 만든다. 없으면(기존 매장) 옛 글을 그대로 둔다.
  if (offers.length > 0) Object.assign(patch, summarizeOffers(offers));

  const { error } = await serverSupabase.from("stores").update(patch).eq("id", storeId);
  if (error) return { success: false, error: error.message };

  await revalidateStoresCache();
  void notifyStoreLeagueEdit(storeId, offers, leagueListing, !!code, auth.isAdmin);
  const after = await loadStoreLeagueSettings(storeId);
  return {
    success: true,
    saved: {
      offers: after.offers,
      league_listing: after.league_listing,
      has_confirm_code: after.has_confirm_code,
      confirm_code_set_at: after.confirm_code_set_at,
    },
  };
}

async function notifyStoreLeagueEdit(
  storeId: string,
  offers: StoreOfferInput[],
  leagueListing: boolean,
  codeChanged: boolean,
  byAdmin: boolean
) {
  const webhookUrl =
    process.env.DISCORD_STORE_WEBHOOK_URL || process.env.DISCORD_REGISTRATION_WEBHOOK_URL;
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [
          {
            title: "🎁 매장 혜택 · 앱 소개 수정",
            color: 0x6b8e5a,
            description: `store id: ${storeId}${byAdmin ? " (관리자)" : ""}`,
            fields: [
              { name: "혜택", value: offersDigest(offers).slice(0, 1000) },
              { name: "리그 앱 소개", value: leagueListing ? "동의" : "안 함", inline: true },
              { name: "확인 번호", value: codeChanged ? "새로 정함" : "그대로", inline: true },
            ],
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
  } catch (e) {
    console.warn("[store] league edit webhook failed:", e);
  }
}
