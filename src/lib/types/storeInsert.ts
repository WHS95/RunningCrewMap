// src/lib/types/storeInsert.ts
// 등록·수정 입력 타입과 raw DB row 타입.

import type { StoreCategory } from "./store";
import type { StoreOfferInput } from "@/lib/store/offers";

// DB row 형태 (snake_case)
export interface StoreRow {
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
  logo_url: string | null; // 매장 로고 (nullable)
  logo_thumb_url: string | null;
  is_visible: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoreLocationRow {
  id: string;
  store_id: string;
  main_address: string;
  detail_address?: string;
  latitude: number;
  longitude: number;
}

export interface StorePhotoRow {
  id: string;
  store_id: string;
  photo_url: string;
  display_order: number;
}

// 등록 입력 — verification_method · reward_description 은 서버가 offers 에서 만든다(2026-12-09).
export interface CreateStoreInput {
  name: string;
  category: StoreCategory;
  description?: string;
  owner_message?: string;
  business_hours?: string;
  contact?: string;
  instagram?: string;
  naver_map_url?: string;
  event_post_url?: string;
  location: {
    main_address: string;
    detail_address?: string;
    latitude: number;
    longitude: number;
  };
  main_image?: File;     // 등록 시 필수
  logo?: File;            // 매장 로고 (선택). 1:1 정사각 JPEG.
  photos?: File[];        // 추가 사진 (최대 6장)
  pin?: string;           // 4자리. 서버에서 해싱.
  offers: StoreOfferInput[];   // 할인 혜택 0~3개 (0개면 amenities 1개 이상)
  amenities?: string[];        // 러너 편의 칩 key (src/lib/store/amenities.ts)
  confirm_code?: string;       // 매장 확인 번호 4자리 — 할인 혜택이 있을 때만 (PIN 과 달라야 한다)
  league_listing: boolean;     // 런하우스 리그 앱 소개 동의
}

// 수정 입력 (자가 수정 + 어드민)
export interface UpdateStoreInput {
  name?: string;
  category?: StoreCategory;
  description?: string;
  verification_method?: string;
  reward_description?: string;
  owner_message?: string;
  business_hours?: string;
  contact?: string;
  instagram?: string;
  naver_map_url?: string;
  event_post_url?: string;
  location?: {
    main_address: string;
    detail_address?: string;
    latitude: number;
    longitude: number;
  };
  main_image?: File;       // 신규 업로드 시
  remove_main_image?: boolean;
  logo?: File;             // 매장 로고 신규 업로드 시
  remove_logo?: boolean;   // 로고 제거 시 (logo 없을 때만 적용)
  /** 추가 사진 최종 목록(보이는 순서). url = 이미 올린 사진, file = 새로 올릴 사진. 없으면 추가 사진을 건드리지 않는다. */
  photos?: Array<{ url?: string; file?: File }>;
  removed_photo_urls?: string[]; // 기존 사진 중 삭제할 URL 목록
}

// 어드민·검색용 필터
export interface StoreFilterOptions {
  category?: StoreCategory;
  visibilityFilter?: "all" | "live" | "pending";
}
