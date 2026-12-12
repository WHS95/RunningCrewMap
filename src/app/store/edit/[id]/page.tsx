import Link from "next/link";
import { notFound } from "next/navigation";
import { getStoreForEdit } from "@/app/actions/store";
import { serverSupabase } from "@/lib/server/supabase";
import { loadStoreLeagueSettings } from "@/lib/server/storeLeague";
import { CSS_VARIABLES } from "@/lib/constants";
import type { StoreCategory } from "@/lib/types/store";
import type { StoreEditInitial } from "@/components/store/StoreEditForm";
import { StoreEditClient } from "./StoreEditClient";
import SetPinForm from "./SetPinForm";

export const runtime = "nodejs";
// 수정 서버 액션(확인 번호 해시 · 사진 교체 · PIN 해시)이 Vercel 기본 10초를 넘지 않게.
export const maxDuration = 60;

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}

export default async function StoreEditPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { token } = await searchParams;
  const r = await getStoreForEdit(id, token);
  if (!r.success) notFound();

  // PIN 설정 여부
  const { data } = await serverSupabase
    .from("stores")
    .select("pin_hash")
    .eq("id", id)
    .maybeSingle();
  const pinSet = !!(data as { pin_hash?: string | null } | null)?.pin_hash;

  // 혜택 · 확인 번호 설정 여부 · 리그 앱 소개 동의 (위 getStoreForEdit 가 권한을 확인했다)
  const league = await loadStoreLeagueSettings(id);

  const initial: StoreEditInitial = {
    ...r.store,
    category: r.store.category as StoreCategory,
    // 로고 (선택). getStoreForEdit가 logo_url을 반환하면 그대로 전달.
    logo_url: (r.store as { logo_url?: string }).logo_url,
    league: {
      offers: league.offers,
      league_listing: league.league_listing,
      has_confirm_code: league.has_confirm_code,
      confirm_code_set_at: league.confirm_code_set_at,
      amenities: league.amenities,
    },
  };

  return (
    <main
      className="mx-auto max-w-2xl px-4"
      style={{
        // 위에 고정 헤더(3.5rem)가 있다 — 예전에는 첫 칸이 헤더 밑에 가려졌다.
        paddingTop: `calc(${CSS_VARIABLES.HEADER_PADDING} + 1rem)`,
        paddingBottom: `calc(${CSS_VARIABLES.MOBILE_NAV_PADDING} + 1.5rem)`,
      }}
    >
      {!pinSet ? <SetPinForm storeId={id} token={token ?? null} /> : null}
      <header className="mb-2 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] text-cart-ink-60">매장 수정</p>
          <h1 className="truncate text-[20px] font-semibold text-cart-ink">{r.store.name}</h1>
        </div>
        <Link
          href={`/store/${id}`}
          className="shrink-0 text-[12px] text-cart-ink-60 underline underline-offset-2"
        >
          매장 페이지 보기
        </Link>
      </header>
      <StoreEditClient initial={initial} token={token ?? null} />
    </main>
  );
}
