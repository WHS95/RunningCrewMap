"use client";

/**
 * StoreLocationMiniMap
 *
 * 매장 상세의 작은 지도. 매장 핀 하나만 보여 주는 보기 전용 지도다.
 * - 러너의 현재 위치는 읽지도 표시하지도 않는다(geolocation 없음).
 * - 시트 안에서 스크롤을 먹지 않도록 끌기·휠·핀치·더블탭 확대를 모두 끈다.
 * - SDK 가 없거나 끝내 못 불러오면 지도 영역을 통째로 숨긴다(버튼은 부모가 그린다).
 */

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import {
  HAS_NAVER_MAPS_KEY,
  NAVER_MAPS_SDK_URL,
  waitForNaverMaps,
} from "@/lib/map/naverMapsSdk";
import {
  CART_INK,
  MAP_DARK_FILTER,
  MARKER_COUNTER_FILTER,
  MARKER_TEARDROP_PATH,
} from "@/components/map/markerTokens";

const CART_LIME = "#C7FF00";

function buildPinHTML(): string {
  return `<div style="filter:${MARKER_COUNTER_FILTER};width:36px;height:42px;position:relative;pointer-events:none;">
    <svg width="36" height="42" viewBox="0 0 36 42" style="position:absolute;inset:0;display:block;">
      <path d="${MARKER_TEARDROP_PATH}" fill="${CART_LIME}" stroke="${CART_INK}" stroke-width="1.4" stroke-linejoin="round"/>
      <circle cx="18" cy="16" r="5" fill="${CART_INK}"/>
      <circle cx="18" cy="16" r="2.2" fill="${CART_LIME}"/>
    </svg>
  </div>`;
}

interface Props {
  lat: number;
  lng: number;
  name: string;
  height?: number;
}

export function StoreLocationMiniMap({ lat, lng, name, height = 150 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let alive = true;
    let map: naver.maps.Map | null = null;
    let marker: naver.maps.Marker | null = null;
    let resizeObserver: ResizeObserver | null = null;

    waitForNaverMaps().then((ok) => {
      if (!alive) return;
      if (!ok || !containerRef.current) {
        setState("failed");
        return;
      }
      const center = new window.naver.maps.LatLng(lat, lng);
      map = new window.naver.maps.Map(containerRef.current, {
        center,
        zoom: 16,
        zoomControl: false,
        mapTypeControl: false,
        scaleControl: false,
        logoControl: true,
        mapDataControl: false,
        draggable: false,
        scrollWheel: false,
        pinchZoom: false,
        keyboardShortcuts: false,
        disableDoubleClickZoom: true,
        disableDoubleTapZoom: true,
        disableTwoFingerTapZoom: true,
      });
      marker = new window.naver.maps.Marker({
        position: center,
        map,
        clickable: false,
        title: name,
        icon: {
          content: buildPinHTML(),
          size: new window.naver.maps.Size(36, 42),
          anchor: new window.naver.maps.Point(18, 42),
        },
      });
      // 시트가 열리는 중에 만들어지면 크기가 0 으로 잡힐 수 있다 → 크기가 바뀌면 다시 맞춘다.
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          if (!map || !containerRef.current) return;
          const { clientWidth, clientHeight } = containerRef.current;
          if (clientWidth === 0 || clientHeight === 0) return;
          map.setSize(new window.naver.maps.Size(clientWidth, clientHeight));
          map.setCenter(center);
        });
        resizeObserver.observe(containerRef.current);
      }
      setState("ready");
    });

    return () => {
      alive = false;
      resizeObserver?.disconnect();
      marker?.setMap(null);
      map?.destroy();
    };
  }, [lat, lng, name]);

  if (state === "failed") return null;

  return (
    <>
    {/* `/` 에서는 MapPageClient 가 같은 src 로 이미 넣었다 — next/script 가 한 번만 받는다. */}
    {HAS_NAVER_MAPS_KEY && <Script src={NAVER_MAPS_SDK_URL} strategy="afterInteractive" />}
    <div
      className="relative w-full overflow-hidden bg-cart-paper"
      style={{ height }}
      role="img"
      aria-label={`${name} 위치 지도`}
    >
      <div ref={containerRef} className="w-full h-full" style={{ filter: MAP_DARK_FILTER }} />
      {state === "loading" && (
        <div className="absolute inset-0 bg-cart-paper animate-pulse" aria-hidden="true" />
      )}
    </div>
    </>
  );
}
