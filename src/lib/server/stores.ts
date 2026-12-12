// src/lib/server/stores.ts
import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { serverSupabase } from "./supabase";
import type { Store, StoreCategory } from "@/lib/types/store";
import { loadActiveOffersByStore, loadAmenitiesByStore } from "./storeLeague";

export const STORES_CACHE_TAG = "stores";
const STORES_CACHE_TTL_SECS = 60;

interface DbStoreRow {
  id: string;
  name: string;
  category: StoreCategory;
  description?: string;
  verification_method?: string;
  reward_description?: string;
  owner_message?: string;
  business_hours?: string;
  contact?: string;
  instagram?: string;
  naver_map_url?: string;
  event_post_url?: string;
  main_image_url?: string;
  logo_url?: string;
  created_at: string;
  store_locations: Array<{
    main_address: string;
    detail_address?: string;
    latitude: number;
    longitude: number;
  }>;
  store_photos?: Array<{
    photo_url: string;
    display_order: number;
  }>;
}

function transformStore(row: DbStoreRow): Store {
  const loc = row.store_locations[0];
  const photos = (row.store_photos ?? [])
    .slice()
    .sort((a, b) => a.display_order - b.display_order)
    .map((p) => p.photo_url);

  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    verification_method: row.verification_method,
    reward_description: row.reward_description,
    owner_message: row.owner_message,
    business_hours: row.business_hours,
    contact: row.contact,
    instagram: row.instagram,
    naver_map_url: row.naver_map_url,
    event_post_url: row.event_post_url,
    main_image_url: row.main_image_url,
    logo_url: row.logo_url,
    location: {
      lat: loc.latitude,
      lng: loc.longitude,
      address: loc.detail_address || loc.main_address,
      main_address: loc.main_address,
    },
    photos,
    created_at: row.created_at,
  };
}

async function fetchStoresFromDb(): Promise<Store[]> {
  const { data, error } = await serverSupabase
    .from("stores")
    .select(
      `
      id, name, category, description, verification_method,
      reward_description, owner_message, business_hours, contact,
      instagram, naver_map_url, event_post_url, main_image_url,
      logo_url, created_at,
      store_locations (*),
      store_photos ( photo_url, display_order )
      `
    )
    .eq("is_visible", true)
    .order("name");

  if (error) throw error;
  const stores = (data as DbStoreRow[]).map(transformStore);
  // 켜진 러너 혜택 — 따로 읽어 붙인다(마이그레이션 전이거나 실패해도 매장 목록은 그대로 나온다).
  // 러너 편의 칩도 따로 읽는다(열이 없거나 실패해도 목록은 그대로).
  const ids = stores.map((s) => s.id);
  const [offers, amenities] = await Promise.all([
    loadActiveOffersByStore(ids),
    loadAmenitiesByStore(ids),
  ]);
  return stores.map((s) => ({
    ...s,
    ...(offers.has(s.id) ? { offers: offers.get(s.id) } : {}),
    ...(amenities.has(s.id) ? { amenities: amenities.get(s.id) } : {}),
  }));
}

const fetchStoresCached = unstable_cache(
  fetchStoresFromDb,
  ["server-stores-v3"],
  { revalidate: STORES_CACHE_TTL_SECS, tags: [STORES_CACHE_TAG] }
);

export const getVisibleStores = cache(async (): Promise<Store[]> => {
  return fetchStoresCached();
});

export const getStoreCount = cache(async (): Promise<number> => {
  const { count, error } = await serverSupabase
    .from("stores")
    .select("*", { count: "exact", head: true })
    .eq("is_visible", true);
  if (error) throw error;
  return count ?? 0;
});

/**
 * 어드민 + 토큰 수정 진입용. is_visible 무관 단건 조회.
 * 캐시 태깅 안 함 (소량 단건, 항상 fresh).
 */
export const getStoreByIdAdmin = cache(
  async (id: string): Promise<(Store & { is_visible: boolean }) | null> => {
    const { data, error } = await serverSupabase
      .from("stores")
      .select(
        `
        id, name, category, description, verification_method,
        reward_description, owner_message, business_hours, contact,
        instagram, naver_map_url, event_post_url, main_image_url,
        logo_url, is_visible, created_at,
        store_locations (*),
        store_photos ( photo_url, display_order )
        `
      )
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    const row = data as DbStoreRow & { is_visible: boolean };
    const [offerMap, amenityMap] = await Promise.all([
      loadActiveOffersByStore([row.id]),
      loadAmenitiesByStore([row.id]),
    ]);
    const offers = offerMap.get(row.id);
    const amenities = amenityMap.get(row.id);
    return {
      ...transformStore(row),
      ...(offers ? { offers } : {}),
      ...(amenities ? { amenities } : {}),
      is_visible: row.is_visible,
    };
  }
);
