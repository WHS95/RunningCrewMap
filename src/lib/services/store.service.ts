// src/lib/services/store.service.ts
import { supabase } from "@/lib/supabase/client";
import imageCompression from "browser-image-compression";
import { generateThumbnail } from "@/lib/utils/imageCompression";
import type {
  Store,
  StoreAdmin,
  StoreCategory,
} from "@/lib/types/store";
import type {
  CreateStoreInput,
  UpdateStoreInput,
  StoreFilterOptions,
} from "@/lib/types/storeInsert";
import {
  registerStore,
  updateStoreImages,
  listStoresAdmin,
  deleteStoreAction,
  type StoreImagesPatch,
} from "@/app/actions/store";

// 2026-12-08 RLS 잠금: 브라우저(anon)는 stores 계열 표에 쓰지 않는다.
// 이미지만 Storage(storePhotos)에 올리고, 표 쓰기·옛 파일 삭제는 서버 액션이 service role 로 한다.

class StoreService {
  private BUCKET = "storePhotos";
  // 원본 상한 — 폰 사진(3~15MB)을 그대로 받는다. 저장 크기는 압축 뒤 MAX_BYTES 로 본다.
  private MAX_RAW_BYTES = 30 * 1024 * 1024;
  private MAX_BYTES = 2 * 1024 * 1024;
  private ALLOWED = ["image/jpeg", "image/png", "image/webp"] as const;

  // ---------- 이미지 ----------
  private validateImage(file: File) {
    if (!this.ALLOWED.includes(file.type as (typeof this.ALLOWED)[number]))
      throw new Error("JPG, PNG, WebP 사진만 올릴 수 있어요.");
    if (file.size > this.MAX_RAW_BYTES)
      throw new Error("사진이 너무 커요. 30MB보다 작은 사진을 골라 주세요.");
  }

  // 이 브라우저 캔버스가 WebP 를 만들 수 있는가(iOS Safari 는 PNG 를 돌려준다). 한 번만 잰다.
  private webpSupport: Promise<boolean> | null = null;
  private canEncodeWebp(): Promise<boolean> {
    this.webpSupport ??= new Promise<boolean>((resolve) => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 1;
        c.toBlob((b) => resolve(b?.type === "image/webp"), "image/webp");
      } catch {
        resolve(false);
      }
    });
    return this.webpSupport;
  }

  // 1920px · 2MB 이하로 줄인다. WebP 를 만들 수 있으면 WebP, 아니면 처음부터 JPEG 로
  // (사진마다 두 번 줄이지 않게). 파일 형식은 결과 blob 기준.
  private async compressForUpload(file: File): Promise<File> {
    const base = file.name.replace(/\.[^.]+$/, "") || "photo";
    const run = (fileType: "image/webp" | "image/jpeg") =>
      imageCompression(file, {
        maxSizeMB: 2,
        maxWidthOrHeight: 1920,
        useWebWorker: true,
        fileType,
      });
    let out: Blob;
    try {
      const webp = await this.canEncodeWebp();
      out = await run(webp ? "image/webp" : "image/jpeg");
      if (webp && out.type !== "image/webp") out = await run("image/jpeg");
    } catch (e) {
      console.warn("store image compression failed:", e);
      throw new Error("사진을 줄이지 못했어요. 다른 사진을 골라 주세요.");
    }
    if (out.size > this.MAX_BYTES)
      throw new Error("사진을 줄이지 못했어요. 다른 사진을 골라 주세요.");
    const isWebp = out.type === "image/webp";
    return new File([out], `${base}.${isWebp ? "webp" : "jpg"}`, {
      type: isWebp ? "image/webp" : "image/jpeg",
    });
  }

  private extOf(file: File) {
    return file.type === "image/webp" ? "webp" : "jpg";
  }

  private async uploadOne(storeId: string, file: File): Promise<string> {
    this.validateImage(file);
    const img = await this.compressForUpload(file);
    const name = `${storeId}_${Date.now()}.${this.extOf(img)}`;
    const { error } = await supabase.storage
      .from(this.BUCKET)
      .upload(name, img, { upsert: true, contentType: img.type });
    if (error) throw error;
    const { data } = supabase.storage.from(this.BUCKET).getPublicUrl(name);
    return `${data.publicUrl}?v=${Date.now()}`;
  }

  // 로고 전용 업로드: 원본 webp + 256px 썸네일을 같은 버킷에 업로드한다.
  // 썸네일 생성/업로드 실패는 원본 업로드를 막지 않는다(thumb URL은 null).
  private async uploadLogoWithThumb(
    storeId: string,
    file: File
  ): Promise<{ url: string; thumbUrl: string | null }> {
    this.validateImage(file);
    const img = await this.compressForUpload(file);
    const ts = Date.now();
    const name = `${storeId}_${ts}.${this.extOf(img)}`;
    const { error } = await supabase.storage
      .from(this.BUCKET)
      .upload(name, img, { upsert: true, contentType: img.type });
    if (error) throw error;
    const { data } = supabase.storage.from(this.BUCKET).getPublicUrl(name);
    const url = `${data.publicUrl}?v=${ts}`;

    let thumbUrl: string | null = null;
    try {
      const thumb = await generateThumbnail(img, 256);
      const thumbName = `${storeId}_${ts}_thumb.webp`;
      const { error: thumbErr } = await supabase.storage
        .from(this.BUCKET)
        .upload(thumbName, thumb, {
          upsert: true,
          contentType: "image/webp",
        });
      if (thumbErr) {
        console.warn("store logo thumbnail upload failed:", thumbErr);
      } else {
        const { data: thumbData } = supabase.storage
          .from(this.BUCKET)
          .getPublicUrl(thumbName);
        thumbUrl = `${thumbData.publicUrl}?v=${ts}`;
      }
    } catch (e) {
      console.warn("store logo thumbnail generation failed:", e);
    }

    return { url, thumbUrl };
  }

  // ---------- ↑ 이미지 ↑ ----------

  async createStore(
    input: CreateStoreInput,
    options?: { pin?: string }
  ): Promise<{ id: string }> {
    if (!input.main_image) throw new Error("대표 사진은 필수입니다.");

    // 아직 store id 가 없으므로 임시 UUID 를 파일명 접두사로 쓴다.
    const uploadKey = crypto.randomUUID();
    const mainUrl = await this.uploadOne(uploadKey, input.main_image);
    const logo = input.logo
      ? await this.uploadLogoWithThumb(uploadKey, input.logo)
      : null;
    const photoUrls: string[] = [];
    for (const f of (input.photos ?? []).slice(0, 6)) {
      photoUrls.push(await this.uploadOne(uploadKey, f));
    }

    const res = await registerStore(
      {
        name: input.name,
        category: input.category,
        description: input.description,
        owner_message: input.owner_message,
        business_hours: input.business_hours,
        contact: input.contact,
        instagram: input.instagram,
        naver_map_url: input.naver_map_url,
        event_post_url: input.event_post_url,
        location: input.location,
        main_image_url: mainUrl,
        logo_url: logo?.url,
        logo_thumb_url: logo?.thumbUrl ?? null,
        photo_urls: photoUrls,
        offers: input.offers,
        amenities: input.amenities,
        confirm_code: input.confirm_code,
        league_listing: input.league_listing,
      },
      { pin: options?.pin ?? input.pin }
    );
    if (!res.success) throw new Error(res.error);
    return { id: res.id };
  }

  async getStoreList(options?: StoreFilterOptions): Promise<Store[]> {
    let q = supabase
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
      .order("name");

    if (options?.visibilityFilter === "live") q = q.eq("is_visible", true);
    else if (options?.visibilityFilter === "pending")
      q = q.eq("is_visible", false);

    if (options?.category) q = q.eq("category", options.category);

    const { data, error } = await q;
    if (error) throw error;
    // transform: server/stores.ts와 동일 로직(필요시 공통 유틸로 추출하지만
    // 일단은 인라인). 결과 타입에 is_visible 포함시키지 않음.
    return ((data ?? []) as unknown as Array<{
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
      store_photos?: Array<{ photo_url: string; display_order: number }>;
    }>).map((r) => {
      const loc = r.store_locations[0];
      return {
        id: r.id,
        name: r.name,
        category: r.category,
        description: r.description,
        verification_method: r.verification_method,
        reward_description: r.reward_description,
        owner_message: r.owner_message,
        business_hours: r.business_hours,
        contact: r.contact,
        instagram: r.instagram,
        naver_map_url: r.naver_map_url,
        event_post_url: r.event_post_url,
        main_image_url: r.main_image_url,
        logo_url: r.logo_url,
        location: {
          lat: loc.latitude,
          lng: loc.longitude,
          address: loc.detail_address || loc.main_address,
          main_address: loc.main_address,
        },
        photos: (r.store_photos ?? [])
          .slice()
          .sort((a, b) => a.display_order - b.display_order)
          .map((p) => p.photo_url),
        created_at: r.created_at,
      };
    });
  }

  async getStoreById(id: string): Promise<Store | null> {
    const list = await this.getStoreList();
    return list.find((s) => s.id === id) ?? null;
  }

  // 어드민 전용: 숨김 매장 포함 목록. 서버 액션(서명된 관리자 세션)으로 읽는다.
  async getStoreListAdmin(options?: StoreFilterOptions): Promise<StoreAdmin[]> {
    const res = await listStoresAdmin();
    if (!res.ok) throw new Error(res.error);
    let list = res.stores;
    if (options?.visibilityFilter === "live") list = list.filter((s) => s.is_visible);
    else if (options?.visibilityFilter === "pending")
      list = list.filter((s) => !s.is_visible);
    if (options?.category) list = list.filter((s) => s.category === options.category);
    return list;
  }

  /**
   * 사진(대표·로고·추가) 수정. 텍스트·위치는 서버 액션 updateStoreByToken 이 맡는다.
   * token: 자가 수정 링크 토큰(없으면 매장 PIN 세션 또는 관리자 세션으로 인가).
   * 돌려주는 값: 저장 뒤 사진 주소 — 수정 화면이 「저장된 상태」를 새로 잡는 데 쓴다.
   */
  async updateStore(
    id: string,
    input: UpdateStoreInput,
    token: string | null = null
  ): Promise<{
    main_image_url?: string | null;
    logo_url?: string | null;
    photo_urls?: string[];
  }> {
    const patch: StoreImagesPatch = {};
    const out: { main_image_url?: string | null; logo_url?: string | null; photo_urls?: string[] } = {};
    if (input.main_image) {
      patch.main_image_url = await this.uploadOne(id, input.main_image);
    } else if (input.remove_main_image) {
      patch.main_image_url = null;
    }
    if (patch.main_image_url !== undefined) out.main_image_url = patch.main_image_url;
    if (input.logo) {
      const { url, thumbUrl } = await this.uploadLogoWithThumb(id, input.logo);
      patch.logo = { url, thumb_url: thumbUrl };
    } else if (input.remove_logo) {
      patch.logo = null;
    }
    if (patch.logo !== undefined) out.logo_url = patch.logo?.url ?? null;
    if (input.removed_photo_urls && input.removed_photo_urls.length > 0) {
      patch.removed_photo_urls = input.removed_photo_urls;
    }
    if (input.photos) {
      // 보이는 순서대로 새 사진을 올리고, 기존 · 새 사진을 합친 최종 순서를 서버에 같이 보낸다.
      const order: string[] = [];
      const fresh: string[] = [];
      for (const p of input.photos.slice(0, 6)) {
        if (p.file) {
          const u = await this.uploadOne(id, p.file);
          fresh.push(u);
          order.push(u);
        } else if (p.url) {
          order.push(p.url);
        }
      }
      if (fresh.length > 0) patch.new_photo_urls = fresh;
      patch.photo_order = order;
      out.photo_urls = order;
    }
    if (Object.keys(patch).length === 0) return out;
    const res = await updateStoreImages(id, token, patch);
    if (!res.success) throw new Error(res.error ?? "사진 수정에 실패했습니다.");
    return out;
  }

  // 어드민 전용 삭제 — 서버 액션(사진 파일 정리 + 캐시 무효화 포함)
  async deleteStore(id: string): Promise<void> {
    const res = await deleteStoreAction(id);
    if (!res.success) throw new Error(res.error ?? "삭제에 실패했습니다.");
  }
}

export const storeService = new StoreService();
