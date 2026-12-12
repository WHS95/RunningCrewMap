"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import type { Store } from "@/lib/types/store";
import { STORE_CATEGORY_LABELS } from "@/lib/types/store";
import {
  MapPin,
  Instagram,
  Clock,
  Phone,
  ExternalLink,
  ShieldCheck,
  Gift,
  MessageSquare,
  Tag,
  X,
  ChevronLeft,
  ChevronRight,
  HandHeart,
} from "lucide-react";
import { StoreCategoryIcon } from "./StoreCategoryIcon";
import { StoreLocationMiniMap } from "./StoreLocationMiniMap";
import { hasStoreCoords, kakaoMapHref, naverMapHref } from "@/lib/store/mapLinks";
import { OFFER_LABEL_PRESETS } from "@/lib/store/offers";
import { AmenityChips } from "./StoreAmenities";

type TabType = "info" | "photos";

export function StoreDetailView({ store }: { store: Store }) {
  const [activeTab, setActiveTab] = useState<TabType>("info");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxIndex(null);
      else if (e.key === "ArrowLeft")
        setLightboxIndex((idx) => (idx === null ? null : (idx - 1 + allPhotos.length) % allPhotos.length));
      else if (e.key === "ArrowRight")
        setLightboxIndex((idx) => (idx === null ? null : (idx + 1) % allPhotos.length));
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightboxIndex]);

  const igHandle = store.instagram?.replace(/^@/, "");
  const hasCoords = hasStoreCoords(store);
  const naverHref = naverMapHref(store);
  const kakaoHref = kakaoMapHref(store);
  const offers = store.offers ?? [];
  const amenities = store.amenities ?? [];
  // 할인 혜택도 편의도 없는 옛 매장만 직접 적은 「인증 방법 · 혜택」 칸을 보여 준다.
  const showLegacy = offers.length === 0 && amenities.length === 0;

  // 카테고리별 fallback 로고 배경색
  const categoryColorMap: Record<string, string> = {
    cafe: "bg-amber-900/40",
    restaurant: "bg-red-900/40",
    pub: "bg-purple-900/40",
    other: "bg-cart-paper",
  };
  const fallbackBg = categoryColorMap[store.category] ?? "bg-cart-paper";

  // 사진 목록: main_image_url + photos 중복 제거
  const allPhotos = [
    ...(store.main_image_url ? [store.main_image_url] : []),
    ...store.photos.filter((p) => p !== store.main_image_url),
  ];

  return (
    <div>
      {/* 헤더 */}
      <div className="relative p-4 pb-3 border-b border-cart-rule">
        <div className="flex items-center justify-between">
          {/* 왼쪽 여백 (닫기 버튼은 부모 Sheet에 있음) */}
          <div className="w-9" />
          <div className="flex-1 text-center">
            <div className="font-mono text-[9px] tracking-[0.22em] text-[hsl(var(--lime))] font-semibold uppercase mb-0.5">
              · STORE
            </div>
            <h2 className="font-display text-[18px] font-bold tracking-[-0.02em] text-cart-ink">
              {store.name}
            </h2>
          </div>
          <div className="w-9" />
        </div>
      </div>

      {/* 탭 네비게이션 */}
      <div className="flex border-b border-cart-rule">
        <button
          className={`flex-1 py-3 text-center font-mono text-[10px] tracking-[0.22em] uppercase ${
            activeTab === "info"
              ? "text-[hsl(var(--lime))] border-b border-[hsl(var(--lime))] font-semibold"
              : "text-cart-ink-60"
          }`}
          onClick={() => setActiveTab("info")}
        >
          INFO · 정보
        </button>
        <button
          className={`flex-1 py-3 text-center font-mono text-[10px] tracking-[0.22em] uppercase ${
            activeTab === "photos"
              ? "text-[hsl(var(--lime))] border-b border-[hsl(var(--lime))] font-semibold"
              : "text-cart-ink-60"
          }`}
          onClick={() => setActiveTab("photos")}
        >
          PHOTOS · 사진
        </button>
      </div>

      {/* 탭 콘텐츠 */}
      <div className="overflow-y-auto h-[calc(85vh-100px)] pb-3">
        {activeTab === "info" && (
          <div className="p-3 pb-8 space-y-4">
            {/* 매장 로고 + 인스타그램 헤더 블록 */}
            <div className="flex items-center gap-3 mb-1">
              {/* 로고: logo_url → main_image_url → 카테고리 fallback */}
              {store.logo_url ? (
                <Image
                  src={store.logo_url}
                  alt={`${store.name} 로고`}
                  width={56}
                  height={56}
                  quality={20}
                  className="object-cover rounded-[4px] w-14 h-14 border border-cart-rule"
                  style={{ width: "56px", height: "56px" }}
                />
              ) : store.main_image_url ? (
                <Image
                  src={store.main_image_url}
                  alt={`${store.name} 대표 이미지`}
                  width={56}
                  height={56}
                  quality={20}
                  className="object-cover rounded-[4px] w-14 h-14 border border-cart-rule"
                  style={{ width: "56px", height: "56px" }}
                />
              ) : (
                <div
                  className={`flex items-center justify-center rounded-[4px] w-14 h-14 border border-cart-rule ${fallbackBg}`}
                >
                  <StoreCategoryIcon
                    category={store.category}
                    className="w-6 h-6 text-[hsl(var(--lime))]"
                  />
                </div>
              )}

              <div className="flex flex-col justify-center h-14 gap-1">
                {/* 카테고리 칩 */}
                <span className="inline-flex items-center gap-1 rounded-full border border-cart-rule px-2 py-0.5 text-xs text-cart-ink-60 w-fit">
                  <StoreCategoryIcon
                    category={store.category}
                    className="h-3 w-3"
                  />
                  {STORE_CATEGORY_LABELS[store.category]}
                </span>

                {/* 인스타그램 링크 */}
                {igHandle && (
                  <a
                    href={`https://www.instagram.com/${igHandle}`}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="flex items-center gap-1.5 text-blue-600 hover:underline"
                  >
                    <Instagram className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm">@{igHandle}</span>
                  </a>
                )}
              </div>
            </div>

            {/* 러너 혜택 (store_offers) — 있으면 옛 「인증 방법 · 혜택」 칸 대신 보여 준다 */}
            {offers.length > 0 && (
              <section aria-labelledby="store-offers-title" className="space-y-2">
                <div className="flex items-baseline justify-between px-0.5">
                  <h3
                    id="store-offers-title"
                    className="flex items-center gap-1.5 text-[13px] font-semibold text-cart-ink"
                  >
                    <Gift className="w-4 h-4 text-[hsl(var(--lime))]" />
                    러너 혜택 {offers.length}개
                  </h3>
                </div>
                <ul className="space-y-2">
                  {offers.map((o, i) => (
                    <li
                      key={`${o.title}-${i}`}
                      className="rounded-[4px] border border-cart-rule bg-cart-paper p-3 space-y-1.5"
                    >
                      {o.label && (
                        <span
                          className={`inline-block max-w-full truncate rounded-full px-2 py-0.5 text-[11px] font-semibold ${offerLabelCls(o.label)}`}
                        >
                          {o.label}
                        </span>
                      )}
                      <p className="text-[15px] font-semibold leading-snug text-cart-ink break-words">
                        {o.title}
                      </p>
                      {o.conditions && (
                        <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">
                          <span className="mr-1.5 text-cart-ink-40">조건</span>
                          {o.conditions}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="flex items-start gap-1.5 px-0.5 text-[11px] text-muted-foreground">
                  <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                  크루원이 런하우스 리그 앱에서 혜택을 열어 보여 주면, 직원이 매장 확인 번호를 눌러 확인해요.
                </p>
              </section>
            )}

            {/* 러너 편의 (2026-12-12) — 할인 없는 매장은 「사용」 · 확인 번호 흐름 없이 편의만 보인다 */}
            {amenities.length > 0 && (
              <section aria-labelledby="store-amenities-title" className="space-y-2">
                <h3
                  id="store-amenities-title"
                  className="flex items-center gap-1.5 px-0.5 text-[13px] font-semibold text-cart-ink"
                >
                  <HandHeart className="w-4 h-4 text-[hsl(var(--lime))]" />
                  {offers.length > 0 ? "러너 편의" : "할인 없이 러너 환영"}
                </h3>
                <AmenityChips amenities={amenities} />
                {offers.length === 0 && (
                  <p className="px-0.5 text-[11px] text-muted-foreground">
                    크루원이면 따로 보여 주지 않아도 돼요. 편하게 들러 주세요.
                  </p>
                )}
              </section>
            )}

            {/* 정보 카드 목록 */}
            <div className="grid grid-cols-1 gap-2">
              {/* 위치 — 주소 + 매장 핀 지도 + 네이버 지도 · 카카오맵 버튼.
                  러너 위치는 읽지 않는다. 길찾기는 넘어간 지도 앱이 맡는다. */}
              <div className="rounded-[4px] bg-cart-paper border border-cart-rule overflow-hidden">
                <div className="flex items-start gap-2 p-2.5">
                  <MapPin className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="mr-1 text-xs font-medium">위치</p>
                    <p className="text-xs text-muted-foreground">
                      {store.location.address}
                    </p>
                  </div>
                </div>
                {hasCoords && (
                  <div className="border-t border-cart-rule">
                    <StoreLocationMiniMap
                      lat={store.location.lat}
                      lng={store.location.lng}
                      name={store.name}
                    />
                  </div>
                )}
                <div className={`grid gap-2 p-2.5 border-t border-cart-rule ${kakaoHref ? "grid-cols-2" : "grid-cols-1"}`}>
                  <a
                    href={naverHref}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="flex items-center justify-center gap-1.5 h-10 rounded-[4px] border border-cart-rule bg-background text-[13px] font-semibold text-cart-ink hover:border-[hsl(var(--lime))]/40 active:scale-95 transition-transform"
                  >
                    <span
                      aria-hidden="true"
                      className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-[5px] bg-[#03C75A] text-white text-[11px] font-black leading-none"
                    >
                      N
                    </span>
                    네이버 지도
                  </a>
                  {kakaoHref && (
                    <a
                      href={kakaoHref}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="flex items-center justify-center gap-1.5 h-10 rounded-[4px] border border-cart-rule bg-background text-[13px] font-semibold text-cart-ink hover:border-[hsl(var(--lime))]/40 active:scale-95 transition-transform"
                    >
                      <span
                        aria-hidden="true"
                        className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-[5px] bg-[#FEE500] text-[#191919] text-[11px] font-black leading-none"
                      >
                        K
                      </span>
                      카카오맵
                    </a>
                  )}
                </div>
                <p className="px-2.5 pb-2.5 text-[11px] text-muted-foreground">
                  누르면 길찾기 앱으로 넘어가요. 내 위치는 런하우스가 아니라 그 앱이 써요.
                </p>
              </div>

              {/* 영업시간 */}
              {store.business_hours && (
                <div className="flex items-start gap-2 p-2.5 rounded-[4px] bg-cart-paper border border-cart-rule">
                  <Clock className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="mr-1 text-xs font-medium">영업시간</p>
                    <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                      {store.business_hours}
                    </p>
                  </div>
                </div>
              )}

              {/* 인증 방법 (옛 매장 — 러너 혜택이 없을 때만) */}
              {showLegacy && store.verification_method && (
                <div className="flex items-start gap-2 p-2.5 rounded-[4px] bg-cart-paper border border-cart-rule">
                  <ShieldCheck className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="mr-1 text-xs font-medium">인증 방법</p>
                    <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                      {store.verification_method}
                    </p>
                  </div>
                </div>
              )}

              {/* 혜택 (옛 매장 — 러너 혜택이 없을 때만) */}
              {showLegacy && store.reward_description && (
                <div className="flex items-start gap-2 p-2.5 rounded-[4px] bg-cart-paper border border-cart-rule">
                  <Gift className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="mr-1 text-xs font-medium">혜택</p>
                    <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                      {store.reward_description}
                    </p>
                  </div>
                </div>
              )}

              {/* 연락처 */}
              {store.contact && (
                <div className="flex items-center gap-2 p-2.5 rounded-[4px] bg-cart-paper border border-cart-rule">
                  <Phone className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="mr-1 text-xs font-medium">연락처</p>
                    <p className="text-xs text-muted-foreground">
                      {store.contact}
                    </p>
                  </div>
                </div>
              )}

              {/* 사장님 한마디 */}
              {store.owner_message && (
                <div className="flex items-start gap-2 p-2.5 rounded-[4px] bg-cart-paper border border-cart-rule">
                  <MessageSquare className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="mr-1 text-xs font-medium">사장님 한마디</p>
                    <p className="text-xs text-muted-foreground italic">
                      {store.owner_message}
                    </p>
                  </div>
                </div>
              )}

              {/* 링크 (이벤트글 / 인스타) — 네이버 지도는 위치 카드 버튼으로 옮겼다 */}
              {(store.event_post_url || igHandle) && (
                <div className="p-2.5 rounded-[4px] bg-cart-paper border border-cart-rule">
                  <h3 className="mb-1.5 text-xs font-medium flex items-center gap-1">
                    <ExternalLink className="w-3.5 h-3.5 text-muted-foreground" />
                    링크
                  </h3>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {store.event_post_url && (
                      <a
                        href={store.event_post_url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.12em] uppercase font-semibold px-3.5 py-2 rounded-[4px] bg-[hsl(var(--lime))] text-[hsl(var(--lime-foreground))] active:scale-95 transition-transform"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        이벤트 글
                      </a>
                    )}
                    {igHandle && (
                      <a
                        href={`https://www.instagram.com/${igHandle}`}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.12em] uppercase font-semibold px-3.5 py-2 rounded-[4px] bg-cart-paper border border-cart-rule text-cart-ink hover:border-[hsl(var(--lime))]/40 active:scale-95 transition-transform"
                      >
                        <Instagram className="w-3.5 h-3.5" />
                        인스타그램
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 소개글 */}
            {store.description && (
              <div className="p-2 mb-3 rounded-[4px] bg-cart-paper border border-cart-rule">
                <h3 className="mb-1 text-sm font-medium">소개글</h3>
                <div className="max-h-[35vh] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-accent-foreground/20 scrollbar-track-transparent hover:scrollbar-thumb-accent-foreground/40">
                  <p className="pb-1 text-xs whitespace-pre-wrap text-muted-foreground">
                    {store.description}
                  </p>
                </div>
              </div>
            )}

            {/* 하단 여백 */}
            <div className="h-4" />
          </div>
        )}

        {activeTab === "photos" && (
          <div className="p-4 pb-8">
            <div className="mb-4">
              <div className="font-mono text-[9px] tracking-[0.22em] text-[hsl(var(--lime))] font-semibold mb-1">
                · STORE · PHOTOS
              </div>
              <h3 className="font-display text-[18px] font-bold tracking-[-0.02em] text-cart-ink">
                매장 사진
              </h3>
            </div>

            {allPhotos.length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {allPhotos.map((url, i) => (
                  <button
                    type="button"
                    key={url}
                    onClick={() => setLightboxIndex(i)}
                    className={`relative overflow-hidden rounded-[4px] border border-cart-rule bg-cart-paper cursor-zoom-in active:scale-[0.98] transition-transform ${
                      i === 0 && allPhotos.length > 1
                        ? "col-span-2 aspect-video"
                        : "aspect-square"
                    }`}
                    aria-label={`${store.name} 사진 ${i + 1} 크게 보기`}
                  >
                    <Image
                      src={url}
                      alt={i === 0 ? `${store.name} 대표 사진` : `${store.name} 사진 ${i + 1}`}
                      fill
                      sizes="(max-width: 768px) 100vw, 430px"
                      className="object-cover"
                      quality={70}
                      priority={i === 0}
                      style={{ objectFit: "cover" }}
                    />
                  </button>
                ))}
              </div>
            ) : (
              <div className="relative w-full overflow-hidden rounded-[4px] border border-cart-rule bg-cart-paper aspect-square">
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="font-mono text-[10px] tracking-[0.2em] text-cart-ink-60 uppercase">
                    · 사진 준비 중 ·
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {lightboxIndex !== null && allPhotos[lightboxIndex] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="사진 크게 보기"
          className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/95 animate-fade-in"
          onClick={() => setLightboxIndex(null)}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIndex(null);
            }}
            className="absolute top-4 right-4 w-10 h-10 rounded-[4px] bg-white/10 hover:bg-white/20 flex items-center justify-center text-white z-10"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>

          {allPhotos.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((lightboxIndex - 1 + allPhotos.length) % allPhotos.length);
                }}
                className="absolute left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-[4px] bg-white/10 hover:bg-white/20 flex items-center justify-center text-white z-10"
                aria-label="이전 사진"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((lightboxIndex + 1) % allPhotos.length);
                }}
                className="absolute right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-[4px] bg-white/10 hover:bg-white/20 flex items-center justify-center text-white z-10"
                aria-label="다음 사진"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 font-mono text-[11px] tracking-[0.2em] text-white/70 uppercase">
                {lightboxIndex + 1} / {allPhotos.length}
              </div>
            </>
          )}

          <div
            className="relative w-[92vw] h-[80vh] max-w-[1100px]"
            onClick={(e) => e.stopPropagation()}
          >
            <Image
              src={allPhotos[lightboxIndex]}
              alt={`${store.name} 사진 ${lightboxIndex + 1}`}
              fill
              sizes="100vw"
              className="object-contain"
              quality={90}
              unoptimized
              priority
            />
          </div>
        </div>
      )}
    </div>
  );
}

/** 표시 칩 색 — 앱 시안과 같은 규칙(러닝 인증 = 라임, 크루 단체 = 파랑, 나머지 = 테두리). */
function offerLabelCls(label: string): string {
  if (label === OFFER_LABEL_PRESETS[1]) return "bg-[hsl(var(--lime))]/15 text-[hsl(var(--lime))]";
  if (label === OFFER_LABEL_PRESETS[2]) return "bg-[#93B8FA]/15 text-[#93B8FA]";
  return "border border-cart-rule text-cart-ink";
}
