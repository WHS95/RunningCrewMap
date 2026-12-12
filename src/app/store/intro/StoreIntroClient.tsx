"use client";

// /store/intro — 매장 사장님 소개. 앱에서 매장이 어떻게 보이는지 예시 화면을 직접 눌러 본다.
// 2026-12-11: 앱 시안이 목록 → 지도로 바뀌어 폰 첫 화면을 지도(핀 → 아래 카드 → 상세)로 바꿨다.
//   입력 칸(우리 매장 넣어 보기)은 뺐다 — 넣어 보는 건 마음에 들었을 때 /store/register 에서 한다.
// 원본 시안: claude.ai artifact NFNHccB1mZjL5dy2m2hx7g 보드 2 지도 · 3 상세 · 4 혜택 사용 · 6 사용 완료.
// 2026-12-11: 매장 상세는 시안처럼 위에 매장 정보, 아래에 「혜택 · 지도」 탭 — 지도를 보려고 끝까지 내리지 않게.
// 서버 호출 · 저장 없음. 앱 화면 조각(매장 카드 · 혜택 카드)은 등록 양식 미리보기와 같은 컴포넌트를 쓴다.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Beer,
  Check,
  ChevronLeft,
  Coffee,
  Info,
  LocateFixed,
  Plus,
  Store as StoreIcon,
  UtensilsCrossed,
  X,
} from "lucide-react";
import {
  AppAmenityCard,
  AppOfferCard,
  AppStoreListItem,
  appPreviewStyles as ap,
} from "@/components/store/appPreview/AppPreview";
import { cleanOptional, type StoreOfferView } from "@/lib/store/offers";
import type { StoreAmenity } from "@/lib/store/amenities";
import {
  STORE_CATEGORIES,
  STORE_CATEGORY_LABELS,
  type StoreCategory,
} from "@/lib/types/store";
import s from "./intro.module.css";

// ── 예시 매장 ──
interface PhoneStore {
  id: string;
  name: string;
  cat: StoreCategory;
  dong: string;
  hood: string;
  hours: string;
  offers: StoreOfferView[];
  /** 러너 편의 칩 key (2026-12-12) — 할인 없는 매장은 이것만 */
  amenities?: StoreAmenity[];
  /** 지도 위 자리(지도 칸 기준 %) */
  x: number;
  y: number;
  /** 「내 위치」를 켰을 때 보이는 거리 */
  km: string;
  mine?: boolean;
}
const ex = (label: string | null, title: string, conditions: string | null = null): StoreOfferView => ({
  label,
  title,
  conditions,
});
const STORES: PhoneStore[] = [
  {
    id: "mine",
    name: "○○카페",
    cat: "cafe",
    dong: "망원동",
    hood: "마포구 망원동",
    hours: "매일 07:00–22:00",
    offers: [
      ex("크루원 누구나", "크루원이면 음료 10% 할인", "런하우스 크루원이면 누구나, 하루 한 번"),
      ex("러닝 인증", "오늘 5km 뛰고 오면 아메리카노 사이즈업", "오늘 5km 이상 달린 러닝 기록을 직원에게 보여 주세요."),
      ex("크루 단체", "정기런 끝나고 5명 이상 오면 디저트 하나", "같은 크루원 5명 이상이 함께 왔을 때, 크루마다 하루 한 번"),
    ],
    amenities: ["water", "restroom", "bag_storage"],
    x: 30,
    y: 58,
    km: "850m",
    mine: true,
  },
  {
    id: "e1",
    name: "○○로스터리",
    cat: "cafe",
    dong: "연남동",
    hood: "마포구 연남동",
    hours: "매일 08:00–21:00",
    offers: [ex("러닝 인증", "아메리카노 사이즈업", "오늘 달린 기록을 보여 주면")],
    x: 74,
    y: 24,
    km: "2.1km",
  },
  {
    id: "e2",
    name: "○○주점",
    cat: "pub",
    dong: "망원동",
    hood: "마포구 망원동",
    hours: "화–일 17:00–01:00",
    offers: [ex("크루 단체", "감자튀김 하나", "정기런 끝나고 4명 이상")],
    x: 21,
    y: 38,
    km: "600m",
  },
  {
    id: "e3",
    name: "○○식당",
    cat: "restaurant",
    dong: "합정동",
    hood: "마포구 합정동",
    hours: "월–토 11:00–21:00",
    offers: [ex("크루원 누구나", "공깃밥 한 그릇 무료")],
    x: 61,
    y: 45,
    km: "1.4km",
  },
  {
    id: "e4",
    name: "○○베이커리",
    cat: "other",
    dong: "합정동",
    hood: "마포구 합정동",
    hours: "매일 09:00–20:00",
    // 할인 없이 러너 환영만 하는 매장 예시 — 「혜택 사용」 흐름 없이 편의만 보인다.
    offers: [],
    amenities: ["water", "restroom", "group_seating", "meetup_spot"],
    x: 47,
    y: 30,
    km: "1.1km",
  },
];
const MAP_LABELS = [
  { t: "망원동", x: 22, y: 30, c: "#7C8088" },
  { t: "합정동", x: 62, y: 53, c: "#7C8088" },
  { t: "연남동", x: 72, y: 15, c: "#7C8088" },
  { t: "망원 한강공원", x: 33, y: 71, c: "#6E8F74" },
  { t: "한강", x: 80, y: 77, c: "#5D7A92" },
];
/** 「내 위치」 점 자리(%) */
const ME = { x: 44, y: 36 };

function CatIcon({ cat }: { cat: StoreCategory }) {
  const p = { size: 16, strokeWidth: 2.2, "aria-hidden": true } as const;
  if (cat === "cafe") return <Coffee {...p} />;
  if (cat === "restaurant") return <UtensilsCrossed {...p} />;
  if (cat === "pub") return <Beer {...p} />;
  return <StoreIcon {...p} />;
}

type Screen = "map" | "detail" | "use" | "done";
const STEP_LABELS = ["지도", "매장 상세", "혜택 사용", "사용 완료"];
const STEP_OF: Record<Screen, number> = { map: 0, detail: 1, use: 2, done: 3 };

export function StoreIntroClient() {
  const [screen, setScreen] = useState<Screen>("map");
  const [sel, setSel] = useState<string | null>("mine");
  const [oi, setOi] = useState(0);
  const [catFilter, setCatFilter] = useState<"all" | StoreCategory>("all");
  const [myLoc, setMyLoc] = useState(false);
  const [pin, setPin] = useState("");
  const [tips, setTips] = useState({ map: true, detail: true, use: true });
  const [toast, setToast] = useState("");
  const [doneAt, setDoneAt] = useState<Date | null>(null);
  const [detailTab, setDetailTab] = useState<"offers" | "map">("offers");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2400);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [screen]);

  const shown = STORES.filter((x) => catFilter === "all" || x.cat === catFilter);
  const selStore = shown.find((x) => x.id === sel) ?? null;
  const cur = selStore ?? STORES[0];
  const curOffer = cur.offers[Math.max(0, Math.min(oi, cur.offers.length - 1))];

  function go(next: Screen) {
    if (next !== "use") setPin("");
    setScreen(next);
  }
  function reset() {
    setScreen("map");
    setSel("mine");
    setOi(0);
    setCatFilter("all");
    setMyLoc(false);
    setPin("");
    setToast("");
    setDetailTab("offers");
    setTips({ map: true, detail: true, use: true });
  }

  // ── 폰 화면 ──
  const renderMap = () => (
    <div className={s.mapScr}>
      <div className={s.mapHd}>
        <span className={s.ib} aria-hidden="true">
          <ChevronLeft size={24} />
        </span>
        <h1>러너 환영 매장</h1>
        <button
          type="button"
          className={s.suggest}
          onClick={() => setToast("러너가 자주 가는 매장을 여기서 추천해요. 런하우스가 사장님께 연락드려요.")}
        >
          <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
          매장 추천
        </button>
      </div>
      <div className={s.map}>
        <svg viewBox="0 0 390 700" preserveAspectRatio="none" aria-hidden="true">
          <rect width="390" height="700" fill="#1A1C1F" />
          <path d="M40 500 C110 462 200 484 260 462 L280 488 C200 512 120 498 50 530 Z" fill="#1C2A20" />
          <path d="M0 545 C90 500 170 526 250 500 S360 445 390 436 L390 700 L0 700 Z" fill="#15232F" />
          <g stroke="#2B2F34" strokeWidth="10" fill="none" strokeLinecap="round">
            <path d="M0 268 L390 232 M150 0 L190 500 M300 0 L320 445 M0 418 L390 374" vectorEffect="non-scaling-stroke" />
          </g>
          <g stroke="#25282C" strokeWidth="4" fill="none" strokeLinecap="round">
            <path
              d="M0 108 L390 90 M0 178 L390 156 M60 0 L90 525 M240 0 L255 480 M0 338 L390 307 M350 0 L360 428"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        </svg>
        {MAP_LABELS.map((l) => (
          <span key={l.t} className={s.mlab} style={{ left: `${l.x}%`, top: `${l.y}%`, color: l.c }} aria-hidden="true">
            {l.t}
          </span>
        ))}
        {myLoc && <span className={s.me} style={{ left: `${ME.x}%`, top: `${ME.y}%` }} aria-label="내 위치" />}
        {shown.map((x) => {
          const on = sel === x.id;
          return (
            <button
              key={x.id}
              type="button"
              className={`${s.pin} ${on ? s.pinOn : ""}`}
              style={{ left: `${x.x}%`, top: `${x.y}%` }}
              aria-label={x.name}
              aria-pressed={on}
              onClick={() => setSel(on ? null : x.id)}
            >
              <span>
                <CatIcon cat={x.cat} />
                {on && <span>{x.name}</span>}
              </span>
              <i aria-hidden="true" />
            </button>
          );
        })}
        <div className={s.mcats} role="group" aria-label="업종">
          {(["all", ...STORE_CATEGORIES] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={catFilter === v}
              onClick={() => {
                setCatFilter(v);
                setSel(null);
              }}
            >
              {v === "all" ? "전체" : STORE_CATEGORY_LABELS[v]}
            </button>
          ))}
        </div>
        <div className={s.sheet}>
          <div className={s.sheetRow}>
            <span className={s.attr}>© OpenStreetMap 기여자</span>
            <button
              type="button"
              className={s.locBtn}
              aria-label="내 위치"
              aria-pressed={myLoc}
              style={myLoc ? { color: "#4C8DF6" } : undefined}
              onClick={() => setMyLoc((v) => !v)}
            >
              <LocateFixed size={22} aria-hidden="true" />
            </button>
          </div>
          {selStore ? (
            <>
              {selStore.mine && tips.map && (
                <div className={s.tip} role="note" style={{ margin: 0 }}>
                  사장님 매장은 지도에 이렇게 보여요
                  <small>카드를 눌러 매장 상세를 열어 보세요</small>
                </div>
              )}
              <div className={s.sheetCard}>
                <AppStoreListItem
                  name={selStore.name}
                  meta={`${STORE_CATEGORY_LABELS[selStore.cat]} · ${selStore.dong}${myLoc ? ` · 내 위치에서 ${selStore.km}` : ""}`}
                  offers={selStore.offers}
                  amenities={selStore.amenities}
                  highlight={selStore.mine && tips.map ? s.ring : undefined}
                  onClick={() => {
                    setTips((t) => ({ ...t, map: false }));
                    setOi(0);
                    setDetailTab("offers");
                    go("detail");
                  }}
                />
              </div>
            </>
          ) : (
            <div className={s.mhint}>러너 환영 매장 {shown.length}곳 · 마커를 누르면 혜택이 보여요</div>
          )}
        </div>
      </div>
    </div>
  );

  const renderDetail = () => (
    <div className={s.pad}>
      <div className={s.hd}>
        <button type="button" className={s.ib} onClick={() => go("map")} aria-label="뒤로">
          <ChevronLeft size={24} />
        </button>
        <div className={s.hdT}>매장 상세</div>
      </div>
      <div className={s.photoLg} style={{ marginTop: 8 }} aria-hidden="true">
        <Coffee size={28} strokeWidth={1.6} />
        매장이 보낸 사진
      </div>
      <div style={{ paddingTop: 20, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span className={ap.aff}>제휴</span>
          <span className={ap.mute} style={{ fontSize: 13 }}>
            {STORE_CATEGORY_LABELS[cur.cat]} · {cur.hood}
          </span>
        </div>
        <h1 style={{ margin: 0, fontSize: 24, lineHeight: "34px", fontWeight: 700, overflowWrap: "anywhere" }}>
          {cur.name}
        </h1>
      </div>
      <div className={s.boxrow}>
        <div className={s.dotlogo} aria-hidden="true">
          ○
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700 }}>이 동네에서 뛰는 크루 3곳</div>
          <div className={ap.mute} style={{ fontSize: 13 }}>
            우리 ○○런클럽 외 2곳이 망원 한강공원 근처에서 뛰어요.
          </div>
        </div>
      </div>
      <div className={s.rows} style={{ paddingTop: 8 }}>
        <div>
          <span>영업 시간</span>
          <span>{cur.hours}</span>
        </div>
        <div>
          <span>주소</span>
          <span>{cur.hood} ○○로 00, 1층</span>
        </div>
        <div>
          <span>인스타그램</span>
          <span style={{ color: "var(--lime)", fontWeight: 700 }}>@○○</span>
        </div>
      </div>
      <div
        className={s.tabs}
        role="tablist"
        aria-label="매장 정보"
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const next = detailTab === "offers" ? "map" : "offers";
          setDetailTab(next);
          document.getElementById(`intro-tab-${next}`)?.focus();
        }}
      >
        <button
          type="button"
          role="tab"
          id="intro-tab-offers"
          aria-controls="intro-panel-offers"
          aria-selected={detailTab === "offers"}
          tabIndex={detailTab === "offers" ? 0 : -1}
          onClick={() => setDetailTab("offers")}
        >
          {cur.offers.length > 0 ? `혜택 ${cur.offers.length}` : "러너 편의"}
        </button>
        <button
          type="button"
          role="tab"
          id="intro-tab-map"
          aria-controls="intro-panel-map"
          aria-selected={detailTab === "map"}
          tabIndex={detailTab === "map" ? 0 : -1}
          onClick={() => setDetailTab("map")}
        >
          지도
        </button>
      </div>
      {detailTab === "offers" ? (
        <div role="tabpanel" id="intro-panel-offers" aria-labelledby="intro-tab-offers">
          <div className={s.sub} style={{ fontSize: 13, paddingTop: 14 }}>
            {cur.offers.length > 0
              ? "혜택과 조건은 매장이 정해요. 매장에 도착한 뒤에 눌러 주세요."
              : "할인 없이 러너를 반기는 매장이에요. 아래 편의를 쓸 수 있어요."}
          </div>
          <div style={{ paddingTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
            {cur.offers.map((o, i) => (
              <div key={i} style={{ display: "contents" }}>
                <AppOfferCard
                  offer={o}
                  buttonClassName={i === 0 && tips.detail ? s.ring : undefined}
                  onUse={() => {
                    setTips((t) => ({ ...t, detail: false }));
                    setOi(i);
                    setPin("");
                    setScreen("use");
                  }}
                />
                {i === 0 && tips.detail && (
                  <div className={s.tip} role="note" style={{ marginTop: 0 }}>
                    매장에 온 크루원이 이 버튼을 눌러요
                    <small>눌러 보세요</small>
                  </div>
                )}
              </div>
            ))}
            <AppAmenityCard amenities={cur.amenities ?? []} />
          </div>
        </div>
      ) : (
        <div role="tabpanel" id="intro-panel-map" aria-labelledby="intro-tab-map" style={{ paddingTop: 12 }}>
          <div className={s.mapbox}>
            <MapSketch name={cur.name} />
            <div className={s.mapbtns}>
              <button type="button" onClick={() => setToast("실제 앱에서는 네이버 지도가 매장 위치로 열려요.")}>
                <span className={s.nv} aria-hidden="true">
                  N
                </span>
                네이버 지도
              </button>
              <button type="button" onClick={() => setToast("실제 앱에서는 카카오맵이 매장 위치로 열려요.")}>
                <span className={s.kk} aria-hidden="true">
                  K
                </span>
                카카오맵
              </button>
            </div>
            <div className={s.maphint}>누르면 길찾기 앱으로 넘어가요. 내 위치는 런하우스가 아니라 그 앱이 써요.</div>
          </div>
        </div>
      )}
    </div>
  );

  const renderUse = () => {
    const label = cleanOptional(curOffer?.label);
    return (
      <div className={`${s.pad} ${s.padUse}`}>
        <div className={`${s.hd} ${s.hdR}`}>
          <h1>혜택 사용</h1>
          <button type="button" className={s.ib} onClick={() => go("detail")} aria-label="닫기">
            <X size={24} />
          </button>
        </div>
        <div className={s.pass}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div className={s.coin} aria-hidden="true">
              ○
            </div>
            <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              <span className={s.role}>크루원</span>
              <div style={{ fontSize: 20, lineHeight: "28px", fontWeight: 800 }}>○○런클럽</div>
              <div className={s.passM} style={{ fontSize: 13, lineHeight: "18px" }}>
                크루원 ○○명
              </div>
            </div>
          </div>
          <hr />
          <div>
            <div className={s.passM} style={{ fontSize: 13 }}>
              {cur.name}
              {label ? ` · ${label}` : ""}
            </div>
            <div style={{ fontSize: 17, lineHeight: "25px", fontWeight: 700, overflowWrap: "anywhere" }}>
              {curOffer?.title}
            </div>
            {cleanOptional(curOffer?.conditions) && (
              <div className={s.passM} style={{ fontSize: 13, marginTop: 2, overflowWrap: "anywhere" }}>
                조건 · {curOffer?.conditions}
              </div>
            )}
          </div>
        </div>
        <div className={s.say}>
          <div className={s.sayH}>직원에게 이 화면을 보여 주세요</div>
          <div className={ap.mute}>직원이 매장 확인 번호 4자리를 누르면 끝나요.</div>
        </div>
        <div className={s.pins} aria-label={`입력한 자리 수 ${pin.length}/4`}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={i === pin.length ? s.pinCur : undefined}>
              {i < pin.length ? "●" : ""}
            </div>
          ))}
        </div>
        {tips.use && (
          <div className={s.tip} role="note" style={{ marginTop: "auto" }}>
            이 칸은 직원이 눌러요
            <small>아무 숫자 4자리를 눌러 보세요</small>
          </div>
        )}
        <div className={s.keys} style={tips.use ? { marginTop: 0, paddingTop: 14 } : undefined}>
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].map((k, i) =>
            k === "" ? (
              <span key={i} />
            ) : k === "del" ? (
              <button
                key={i}
                type="button"
                className={s.bare}
                onClick={() => setPin((p) => p.slice(0, -1))}
                aria-label="한 자리 지움"
              >
                ←
              </button>
            ) : (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setTips((t) => ({ ...t, use: false }));
                  setPin((p) => (p.length < 4 ? p + k : p));
                }}
              >
                {k}
              </button>
            )
          )}
        </div>
        <div className={s.after}>
          <button
            type="button"
            className={`${ap.btn} ${ap.btnLg}`}
            disabled={pin.length !== 4}
            onClick={() => {
              setDoneAt(new Date());
              go("done");
            }}
          >
            사용 완료
          </button>
        </div>
      </div>
    );
  };

  const renderDone = () => {
    const d = doneAt ?? new Date();
    const p2 = (n: number) => String(n).padStart(2, "0");
    const when = `${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
    return (
      <div className={`${s.pad} ${s.padUse}`}>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 20,
            textAlign: "center",
          }}
        >
          <div className={s.donec} aria-hidden="true">
            <Check size={36} strokeWidth={2.6} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 24, lineHeight: "34px" }}>사용했어요</h1>
            <div className={ap.mute} style={{ fontSize: 15, overflowWrap: "anywhere" }}>
              {cur.name}에서 직원이 확인했어요.
            </div>
          </div>
          <div className={s.doneBox}>
            <div>
              <span>혜택</span>
              <span style={{ fontWeight: 700 }}>{curOffer?.title}</span>
            </div>
            <div>
              <span>크루</span>
              <span>○○런클럽</span>
            </div>
            <div>
              <span>확인 시각</span>
              <span>{when}</span>
            </div>
          </div>
          <div className={ap.mute} style={{ fontSize: 13 }}>
            같은 혜택을 다시 쓸 수 있는지는 매장 조건을 따라요.
          </div>
        </div>
        <button type="button" className={`${ap.btn} ${ap.btnLg}`} onClick={() => go("map")}>
          다른 혜택 보기
        </button>
      </div>
    );
  };

  const stepNow = STEP_OF[screen];

  return (
    <div className={s.page}>
      <header className={s.hero}>
        <div className={s.eyebrow}>러닝 크루 앱 런하우스 · 매장 사장님용</div>
        <h1>
          런하우스 앱에서
          <br />
          <em>사장님 매장</em>은 이렇게 보여요
        </h1>
        <p className={s.lead}>
          전국 러닝 크루 <b>81곳</b> · 크루원 <b>1,775명</b>이 함께 쓰는 앱이에요(2026.12.07 기준). 러너가 지도에서
          매장을 찾고 혜택을 쓰는 화면을 직접 눌러 보세요.
        </p>
        <p className={s.notice}>
          <Info size={16} />
          <span>예시 화면이에요. 앱 「러너 환영 매장」은 곧 열려요.</span>
        </p>
      </header>

      <section className={s.stage} aria-label="앱 화면 미리보기">
        <ol className={s.steps} aria-label="화면 순서">
          {STEP_LABELS.map((l, i) => (
            <li
              key={l}
              className={i === stepNow ? s.stepNow : i < stepNow ? s.stepDone : undefined}
              aria-current={i === stepNow ? "step" : undefined}
            >
              <b>{i + 1}</b>
              {l}
            </li>
          ))}
        </ol>
        <div className={s.phone}>
          <div className={`${s.screen} ${ap.app}`}>
            <div className={s.island} aria-hidden="true" />
            <div className={s.sbar} aria-hidden="true">
              <span>9:41</span>
              <i>●●●● 5G ▮</i>
            </div>
            <div className={s.scroll} ref={scrollRef}>
              <div key={screen} style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
                {screen === "map"
                  ? renderMap()
                  : screen === "detail"
                    ? renderDetail()
                    : screen === "use"
                      ? renderUse()
                      : renderDone()}
              </div>
            </div>
            {toast && (
              <div className={s.toast} role="status">
                {toast}
              </div>
            )}
          </div>
        </div>
        <button type="button" className={s.ctl} onClick={reset}>
          ↺ 처음부터 보기
        </button>
        <p className={s.note}>매장 · 크루 이름과 혜택은 모두 예시예요.</p>
      </section>

      <section className={s.cta} aria-labelledby="cta-title">
        <h2 id="cta-title">
          러닝 끝나고 들를 곳,
          <br />
          사장님 매장을 올려 보세요
        </h2>
        <Link className={s.go} href="/store/register">
          매장 등록
        </Link>
        <p>
          궁금하면 DM 주세요{" "}
          <a href="https://www.instagram.com/run_house_club/" target="_blank" rel="noopener noreferrer">
            @run_house_club
          </a>
        </p>
      </section>
    </div>
  );
}

/** 매장 위치 지도 예시(그림). 실제 앱은 매장 핀 지도를 보여 준다. */
function MapSketch({ name }: { name: string }) {
  const label = Array.from(name).slice(0, 10).join("");
  return (
    <svg viewBox="0 0 340 150" preserveAspectRatio="xMidYMid slice" role="img" aria-label={`${name} 위치를 보여 주는 지도 예시`}>
      <rect width="340" height="150" fill="#1d201d" />
      <path d="M-10 118 C 60 100, 120 128, 190 108 S 300 90, 350 104" fill="none" stroke="#24384a" strokeWidth="18" />
      <g stroke="#2c2f2c" strokeWidth="7" fill="none">
        <path d="M0 40 H340" />
        <path d="M0 78 H340" />
        <path d="M70 0 V150" />
        <path d="M160 0 V150" />
        <path d="M250 0 V150" />
        <path d="M110 0 L210 150" />
      </g>
      <g stroke="#3a3d3a" strokeWidth="2" fill="none">
        <path d="M0 20 H340" />
        <path d="M0 58 H340" />
        <path d="M30 0 V150" />
        <path d="M205 0 V150" />
        <path d="M300 0 V150" />
      </g>
      <circle cx="170" cy="66" r="22" fill="rgba(207,239,104,0.16)" />
      <path
        d="M170 74 C 160 62, 156 56, 156 50 a14 14 0 0 1 28 0 c0 6 -4 12 -14 24 Z"
        fill="#CFEF68"
        stroke="#121212"
        strokeWidth="2"
      />
      <circle cx="170" cy="50" r="5" fill="#121212" />
      <rect
        x="190"
        y="38"
        rx="8"
        width={Math.min(140, 20 + Array.from(name).length * 12)}
        height="24"
        fill="#121212"
        stroke="rgba(207,239,104,0.6)"
      />
      <text x="200" y="55" fill="#F7F7F8" fontSize="12" fontWeight="700">
        {label}
      </text>
    </svg>
  );
}
