import { notFound, redirect } from "next/navigation";
import { getStoreByIdAdmin } from "@/lib/server/stores";
import { isSignedAdmin } from "@/lib/server/adminSession";
import { loadStoreLeagueSettings } from "@/lib/server/storeLeague";
import type { StoreEditInitial } from "@/components/store/StoreEditForm";
import { StoreEditClient } from "./StoreEditClient";

export const runtime = "nodejs";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function AdminStoreEditPage({ params }: Props) {
  // 미들웨어의 auth=true 는 서명이 없어 위조할 수 있다 → 숨김 매장을 service role 로
  // 읽기 전에 서명된 관리자 세션을 확인한다 (2026-12-08).
  if (!(await isSignedAdmin())) redirect("/admin/login");
  const { id } = await params;
  const store = await getStoreByIdAdmin(id);
  if (!store) notFound();
  const league = await loadStoreLeagueSettings(id);

  // Store → StoreEditInitial 형 변환. transformStore가 detail_address를
  // 별도 필드로 보존하지 않으므로 address ≠ main_address 휴리스틱으로 복원.
  const detailAddress =
    store.location.address && store.location.address !== store.location.main_address
      ? store.location.address
      : undefined;

  const initial: StoreEditInitial = {
    id: store.id,
    name: store.name,
    category: store.category,
    description: store.description,
    verification_method: store.verification_method,
    reward_description: store.reward_description,
    owner_message: store.owner_message,
    business_hours: store.business_hours,
    contact: store.contact,
    instagram: store.instagram,
    naver_map_url: store.naver_map_url,
    event_post_url: store.event_post_url,
    main_image_url: store.main_image_url,
    logo_url: store.logo_url,
    location: {
      main_address: store.location.main_address,
      detail_address: detailAddress,
      latitude: store.location.lat,
      longitude: store.location.lng,
    },
    // Store.photos는 URL 배열. display_order는 배열 인덱스로 복원 가능.
    photos: store.photos.map((photo_url, idx) => ({
      photo_url,
      display_order: idx,
    })),
    league: {
      offers: league.offers,
      league_listing: league.league_listing,
      has_confirm_code: league.has_confirm_code,
      confirm_code_set_at: league.confirm_code_set_at,
      amenities: league.amenities,
    },
  };

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <div className="mb-4">
        <h1 className="text-2xl font-semibold">매장 수정</h1>
        <p className="text-sm text-cart-ink-60 mt-1">
          어드민 모드 — 토큰 없이 진입 (미들웨어 권한 검증)
        </p>
        <p className="text-xs text-cart-ink-60 mt-2">
          리그 앱 소개: {league.league_listing ? "동의" : "안 함"} · 지역:{" "}
          {league.region_sido
            ? `${league.region_sido} ${league.region_sigungu ?? "(시·군·구 미확인)"}`
            : "미확인"}{" "}
          · 확인 번호: {league.has_confirm_code ? "있음" : "없음"}
        </p>
        {!store.is_visible && (
          <p className="text-xs text-amber-300 mt-2">
            ● PENDING — 가시성 OFF 상태입니다.
          </p>
        )}
      </div>
      <StoreEditClient initial={initial} />
    </main>
  );
}
