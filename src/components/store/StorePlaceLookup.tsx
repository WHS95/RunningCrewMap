"use client";

// 매장 위치 찾기 — 네이버 지도 링크로 불러오기 + 주소 검색. 등록 양식(2단계)과 수정 화면(위치 탭)이 같이 쓴다.
// 이 컴포넌트는 찾기만 한다. 핀 · 주소 칸 · 다른 칸 채우기는 부르는 쪽이 콜백에서 한다.
import { useState } from "react";
import { Check, Loader2, MapPin, Search } from "lucide-react";
import { lookupNaverPlaceAction } from "@/app/actions/naverPlace";
import type { NaverPlaceResult } from "@/lib/server/naverPlace";

const inputCls =
  "w-full rounded-md border border-cart-rule bg-transparent px-3 py-2 text-sm text-cart-ink placeholder:text-cart-ink-40 focus:outline-none focus:border-cart-ink";

export function StorePlaceLookup({
  onPlace,
  onAddress,
  autoFocus,
  showLink = true,
}: {
  /** 링크로 장소를 불러왔을 때. 함께 채운 칸 안내 한 줄을 돌려주면 성공 문구 끝에 붙인다. */
  onPlace: (place: NaverPlaceResult) => string | undefined;
  /** 주소 검색으로 위치를 찾았을 때 */
  onAddress: (r: { lat: number; lng: number; address: string }) => void;
  autoFocus?: boolean;
  /** false 면 주소 검색만 — 등록 화면에서 「링크 없이 직접 적기」를 고른 경우 */
  showLink?: boolean;
}) {
  const [link, setLink] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string; extra?: string } | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<string | null>(null);

  async function onImport() {
    if (!link.trim() || importing) return;
    setImportMsg(null);
    setImporting(true);
    try {
      const res = await lookupNaverPlaceAction(link);
      if (!res.ok) {
        const next = res.reason === "not_found" ? " 아래에서 주소를 검색하거나 지도에서 핀을 찍어 주세요." : "";
        setImportMsg({ ok: false, text: res.error + next });
        return;
      }
      const p = res.place;
      const extra = onPlace(p);
      setImportMsg({ ok: true, text: `${p.name ? `${p.name} · ` : ""}${p.address}`, extra });
    } catch {
      setImportMsg({ ok: false, text: "네트워크 오류로 불러오지 못했어요. 다시 시도해 주세요." });
    } finally {
      setImporting(false);
    }
  }

  async function onSearch() {
    if (!query.trim()) return;
    setSearchErr(null);
    setSearching(true);
    try {
      const res = await fetch(`/api/geocode?query=${encodeURIComponent(query)}`);
      if (!res.ok) {
        setSearchErr("정확한 주소가 아니면 검색이 안 돼요. 지도를 이동해 핀을 직접 찍어주세요.");
        return;
      }
      const data = await res.json();
      const first = data?.addresses?.[0];
      if (!first) {
        setSearchErr("검색 결과가 없어요. 지도에서 직접 핀을 찍어 위치를 지정해주세요.");
        return;
      }
      const lat = parseFloat(first.y);
      const lng = parseFloat(first.x);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        setSearchErr("좌표를 가져오지 못했어요. 지도에서 직접 지정해주세요.");
        return;
      }
      onAddress({ lat, lng, address: first.roadAddress || first.jibunAddress || query });
    } catch {
      setSearchErr("네트워크 오류로 검색에 실패했어요.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <>
      {showLink && (
      <div className="space-y-1.5 rounded-md border border-cart-rule p-3">
        <label
          htmlFor="naver-place-link"
          className="text-[13px] font-semibold text-cart-ink flex items-center gap-1.5"
        >
          <MapPin className="w-3.5 h-3.5 text-[hsl(var(--lime))]" />
          네이버 지도 링크로 불러오기
        </label>
        <div className="flex gap-2">
          <input
            id="naver-place-link"
            type="text"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onImport();
              }
            }}
            placeholder="https://naver.me/… 링크나 공유 글 전체"
            className={inputCls}
            autoFocus={autoFocus}
          />
          <button
            type="button"
            onClick={onImport}
            disabled={importing || !link.trim()}
            className="shrink-0 px-3 rounded-md bg-[hsl(var(--lime))] text-[12px] font-semibold text-black disabled:opacity-40 flex items-center gap-1.5"
          >
            {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            주소 불러오기
          </button>
        </div>
        <p className="text-[11px] text-cart-ink-40">
          네이버 지도에서 매장을 찾아 「공유」를 누르고 「링크 복사」한 걸 붙여 넣어 주세요.
        </p>
        {importMsg && (
          <p
            role={importMsg.ok ? "status" : "alert"}
            className={
              importMsg.ok
                ? "text-[11px] text-[hsl(var(--lime))] flex items-start gap-1"
                : "text-[11px] text-red-500"
            }
          >
            {importMsg.ok && <Check className="w-3 h-3 mt-[1px] shrink-0" strokeWidth={2.5} />}
            {importMsg.ok
              ? `불러왔어요: ${importMsg.text} · 아래 지도에서 핀을 확인해 주세요.${importMsg.extra ? ` ${importMsg.extra}` : ""}`
              : importMsg.text}
          </p>
        )}
      </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="store-address-search" className="text-[13px] font-semibold text-cart-ink">
          {showLink ? "링크가 없으면 주소로 검색" : "주소로 검색"}
        </label>
        <div className="flex gap-2">
          <input
            id="store-address-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onSearch();
              }
            }}
            placeholder="예: 강남구 테헤란로 123"
            className={inputCls}
          />
          <button
            type="button"
            onClick={onSearch}
            disabled={searching || !query.trim()}
            className="shrink-0 whitespace-nowrap px-3 rounded-md border border-cart-rule text-[12px] tracking-[0.18em] text-cart-ink-60 disabled:opacity-40 flex items-center gap-1.5"
          >
            {searching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            검색
          </button>
        </div>
        <p className="text-[11px] text-cart-ink-40">
          도로명/지번이 정확하면 자동으로 핀이 이동해요. 검색이 안되면 아래
          지도에서 직접 핀을 찍거나 드래그해 위치를 지정할 수 있어요.
        </p>
        {searchErr && <p className="text-[11px] text-red-500">{searchErr}</p>}
      </div>
    </>
  );
}
