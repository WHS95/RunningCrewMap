"use client";

// /store/intro — 매장 사장님 소개 · 체험. 매장 정보를 넣어 보면 폰 안 앱 화면이 바로 바뀐다.
// 입력값은 이 화면에서만 쓰고 어디에도 저장하거나 보내지 않는다(서버 호출 없음).
// 앱 화면 조각(목록 카드 · 혜택 카드)은 등록 양식 미리보기와 같은 컴포넌트를 쓴다.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, Coffee, Info, Users, X } from "lucide-react";
import {
  AppOfferCard,
  AppStoreListItem,
  appPreviewStyles as ap,
} from "@/components/store/appPreview/AppPreview";
import {
  OFFER_CONDITIONS_MAX,
  OFFER_LABEL_MAX,
  OFFER_LABEL_PRESETS,
  OFFER_TITLE_MAX,
  STORE_OFFER_MAX,
  charCount,
  cleanOptional,
  type StoreOfferView,
} from "@/lib/store/offers";
import {
  STORE_CATEGORIES,
  STORE_CATEGORY_LABELS,
  type StoreCategory,
} from "@/lib/types/store";
import s from "./intro.module.css";

// ── 입력 ──
interface DraftOffer {
  key: number;
  label: string;
  custom: boolean;
  title: string;
  conditions: string;
}
const DEF_NAME: Record<StoreCategory, string> = {
  cafe: "○○카페",
  restaurant: "○○식당",
  pub: "○○주점",
  other: "○○매장",
};
const NEW_OFFER_EXAMPLES = [
  { label: "크루원 누구나", title: "아메리카노 10% 할인", conditions: "1인 1회" },
  { label: "러닝 인증", title: "음료 사이즈업", conditions: "오늘 달린 기록을 보여 주면" },
  { label: "크루 단체", title: "디저트 하나 서비스", conditions: "정기런 끝나고 4명 이상 오면" },
];
const DAYS = ["월", "화", "수", "목", "금", "토", "일"] as const;
type Day = (typeof DAYS)[number];
const WEEKDAYS: Day[] = ["월", "화", "수", "목", "금"];

// 등록 양식(StoreRegisterForm)의 summarizeDays · composeBusinessHours 와 같은 규칙
function summarizeDays(selected: Day[]): string {
  if (selected.length === 0) return "";
  if (selected.length === 7) return "매일";
  const ordered = DAYS.filter((d) => selected.includes(d));
  const runs: Day[][] = [];
  let run: Day[] = [];
  ordered.forEach((d) => {
    const last = run[run.length - 1];
    if (!last || DAYS.indexOf(last) === DAYS.indexOf(d) - 1) run.push(d);
    else {
      runs.push(run);
      run = [d];
    }
  });
  if (run.length) runs.push(run);
  return runs.map((r) => (r.length >= 3 ? `${r[0]}–${r[r.length - 1]}` : r.join("·"))).join("·");
}
function composeHours(days: Day[], open: string, close: string): string {
  const ds = summarizeDays(days);
  if (ds && open && close) return `${ds} ${open}–${close}`;
  if (ds) return ds;
  if (open && close) return `${open}–${close}`;
  return "";
}

// ── 예시 매장 ──
interface PhoneStore {
  id: string;
  name: string;
  cat: StoreCategory;
  area: 0 | 1;
  dong: string;
  hood: string;
  hours: string;
  offers: StoreOfferView[];
  mine?: boolean;
}
const ex = (label: string | null, title: string, conditions: string | null = null): StoreOfferView => ({
  label,
  title,
  conditions,
});
const EXAMPLES: Array<Omit<PhoneStore, "dong" | "hood" | "hours">> = [
  { id: "e1", name: "○○로스터리", cat: "cafe", area: 0, offers: [ex("크루원 누구나", "음료 10% 할인", "1인 1회")] },
  { id: "e2", name: "○○커피", cat: "cafe", area: 0, offers: [ex("러닝 인증", "아메리카노 사이즈업", "오늘 달린 기록을 보여 주면")] },
  { id: "e3", name: "○○주점", cat: "pub", area: 0, offers: [ex("크루 단체", "감자튀김 하나", "정기런 끝나고 4명 이상")] },
  { id: "e4", name: "○○식당", cat: "restaurant", area: 0, offers: [ex("크루원 누구나", "공깃밥 한 그릇 무료")] },
  { id: "e5", name: "○○베이커리", cat: "other", area: 1, offers: [ex(null, "음료 500원 할인")] },
];

type Screen = "list" | "detail" | "use" | "done";
const STEP_LABELS = ["매장 목록", "매장 상세", "혜택 사용", "사용 완료"];
const STEP_OF: Record<Screen, number> = { list: 0, detail: 1, use: 2, done: 3 };

function hoodParts(hood: string) {
  const t = hood.trim().split(/\s+/).filter(Boolean);
  return t.length
    ? { gu: t[0], dong: t[t.length - 1], full: t.join(" ") }
    : { gu: "○○구", dong: "○○동", full: "○○구 ○○동" };
}

function toView(o: DraftOffer): StoreOfferView {
  return { label: cleanOptional(o.label), title: o.title, conditions: cleanOptional(o.conditions) };
}

export function StoreIntroClient() {
  // 입력 상태
  const keyRef = useRef(1);
  const [name, setName] = useState("○○카페");
  const [nameTouched, setNameTouched] = useState(false);
  const [cat, setCat] = useState<StoreCategory>("cafe");
  const [hood, setHood] = useState("마포구 망원동");
  const [days, setDays] = useState<Day[]>([...DAYS]);
  const [open, setOpen] = useState("07:00");
  const [close, setClose] = useState("22:00");
  const [offers, setOffers] = useState<DraftOffer[]>([
    { key: 0, custom: false, ...NEW_OFFER_EXAMPLES[0] },
  ]);

  // 폰 상태
  const [screen, setScreen] = useState<Screen>("list");
  const [storeId, setStoreId] = useState("mine");
  const [oi, setOi] = useState(0);
  const [catFilter, setCatFilter] = useState<"all" | StoreCategory>("all");
  const [area, setArea] = useState<0 | 1>(0);
  const [pin, setPin] = useState("");
  const [tips, setTips] = useState({ list: true, detail: true, use: true });
  const [toast, setToast] = useState("");
  const [doneAt, setDoneAt] = useState<Date | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2400);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [screen]);

  const h = hoodParts(hood);
  const hours = composeHours(days, open, close);
  const mine: PhoneStore = {
    id: "mine",
    name: name.trim() || "매장 이름",
    cat,
    area: 0,
    dong: h.dong,
    hood: h.full,
    hours,
    offers: offers.map(toView),
    mine: true,
  };
  const stores: PhoneStore[] = [
    mine,
    ...EXAMPLES.filter((e) => e.area === 1 || e.cat !== cat).map((e) => ({
      ...e,
      dong: "○○동",
      hood: "○○구 ○○동",
      hours: "매일 07:00–22:00",
    })),
  ];
  const cur = stores.find((x) => x.id === storeId) ?? stores[0];
  const curOffer = cur.offers[Math.max(0, Math.min(oi, cur.offers.length - 1))];

  function go(next: Screen) {
    if (next !== "use") setPin("");
    setScreen(next);
  }
  function reset() {
    setScreen("list");
    setStoreId("mine");
    setOi(0);
    setCatFilter("all");
    setArea(0);
    setPin("");
    setToast("");
    setTips({ list: true, detail: true, use: true });
  }

  // 지금 폰이 보고 있는 내 매장 혜택이 지워지면 상세로 돌린다.
  function patchOffer(i: number, p: Partial<DraftOffer>) {
    setOffers((prev) => prev.map((o, idx) => (idx === i ? { ...o, ...p } : o)));
  }
  function removeOffer(i: number) {
    if (offers.length <= 1) return;
    setOffers((prev) => prev.filter((_, idx) => idx !== i));
    if (storeId === "mine") {
      if ((screen === "use" || screen === "done") && oi === i) go("detail");
      setOi((v) => Math.max(0, Math.min(v > i ? v - 1 : v, offers.length - 2)));
    }
  }
  function addOffer() {
    if (offers.length >= STORE_OFFER_MAX) return;
    const used = new Set(offers.map((o) => o.label));
    const next = NEW_OFFER_EXAMPLES.find((e) => !used.has(e.label)) ?? NEW_OFFER_EXAMPLES[0];
    setOffers((prev) => [...prev, { key: keyRef.current++, custom: false, ...next }]);
  }
  function toggleDay(d: Day) {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  }

  // ── 폰 화면 ──
  const renderList = () => {
    const all = stores.filter((x) => x.area === area && (catFilter === "all" || x.cat === catFilter));
    return (
      <div className={s.pad}>
        <div className={s.hd}>
          <span className={s.ib} aria-hidden="true">
            <ChevronLeft size={24} />
          </span>
          <h1>러너 환영 매장</h1>
        </div>
        <div className={s.sub}>러닝 끝나고 들를 곳이에요. 앱에서 혜택을 열어 보여 주면 받아요.</div>
        <div style={{ paddingTop: 20, display: "flex", flexDirection: "column", gap: 8 }}>
          <div className={s.areaL}>
            <Users size={16} />
            <span>○○런클럽 활동 지역</span>
          </div>
          <div className={s.tabs} role="tablist" aria-label="활동 지역">
            <button type="button" role="tab" aria-selected={area === 0} onClick={() => setArea(0)}>
              {h.gu}
            </button>
            <button type="button" role="tab" aria-selected={area === 1} onClick={() => setArea(1)}>
              ○○구
            </button>
          </div>
        </div>
        <div className={s.cats} style={{ paddingTop: 12 }}>
          {(["all", ...STORE_CATEGORIES] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={catFilter === v}
              onClick={() => setCatFilter(v)}
            >
              {v === "all" ? "전체" : STORE_CATEGORY_LABELS[v]}
            </button>
          ))}
        </div>
        <div className={s.items} style={{ paddingTop: 16 }}>
          {all.length === 0 ? (
            <div className={s.empty}>
              <div style={{ fontSize: 16, fontWeight: 700 }}>아직 우리 지역 혜택이 없어요</div>
              <div className={ap.mute}>러닝 뒤에 자주 가는 곳을 추천해 주세요.</div>
            </div>
          ) : (
            all.map((x) => (
              <div key={x.id} style={{ display: "contents" }}>
                <AppStoreListItem
                  name={x.name}
                  meta={`${STORE_CATEGORY_LABELS[x.cat]} · ${x.dong}`}
                  offers={x.offers}
                  highlight={x.mine && tips.list ? s.ring : undefined}
                  onClick={() => {
                    setTips((t) => ({ ...t, list: false }));
                    setStoreId(x.id);
                    setOi(0);
                    go("detail");
                  }}
                />
                {x.mine && tips.list && (
                  <div className={s.tip} role="note">
                    사장님 매장이 맨 위에 보여요
                    <small>눌러서 매장 상세를 열어 보세요</small>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
        <div className={s.foot}>「제휴」 표시는 런하우스와 혜택을 함께 정한 매장이에요.</div>
      </div>
    );
  };

  const renderDetail = () => {
    const areaName = cur.mine ? h.gu : "○○구";
    return (
      <div className={s.pad}>
        <div className={s.hd}>
          <button type="button" className={s.ib} onClick={() => go("list")} aria-label="뒤로">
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
            <div style={{ fontWeight: 700 }}>이 동네에서 뛰는 크루 ○곳</div>
            <div className={ap.mute} style={{ fontSize: 13 }}>
              우리 ○○런클럽 외 ○곳이 {areaName}에서 뛰어요.
            </div>
          </div>
        </div>
        <div style={{ paddingTop: 24, display: "flex", flexDirection: "column", gap: 4 }}>
          <h2 style={{ margin: 0, padding: "0 4px", fontSize: 17, lineHeight: "24px" }}>
            혜택 {cur.offers.length}개
          </h2>
          <div className={s.sub} style={{ fontSize: 13 }}>
            매장에 도착한 뒤에 눌러 주세요.
          </div>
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
        </div>
        <div className={s.rows}>
          {cur.hours && (
            <div>
              <span>영업 시간</span>
              <span>{cur.hours}</span>
            </div>
          )}
          <div>
            <span>주소</span>
            <span>{cur.hood} ○○로 00, 1층</span>
          </div>
        </div>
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
        <div className={s.rows}>
          <div>
            <span>인스타그램</span>
            <span style={{ color: "var(--lime)", fontWeight: 700 }}>@○○</span>
          </div>
        </div>
      </div>
    );
  };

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
                크루원 ○○명 · {cur.mine ? h.gu : "○○구"}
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
              {curOffer?.title.trim() || "혜택 문구를 적어 주세요"}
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
              <span style={{ fontWeight: 700 }}>{curOffer?.title.trim() || "혜택 문구"}</span>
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
        <button type="button" className={`${ap.btn} ${ap.btnLg}`} onClick={() => go("list")}>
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
          전국 러닝 크루 <b>81곳</b> · 크루원 <b>1,775명</b>이 함께 쓰는 앱이에요(2026.12.07 기준). 매장
          정보를 넣으면 폰 화면이 바로 바뀌어요.
        </p>
        <p className={s.notice}>
          <Info size={16} />
          <span>예시 화면이에요. 앱 「혜택」 메뉴는 곧 열려요.</span>
        </p>
        <nav className={s.jump} aria-label="바로 가기">
          <a href="#try">우리 매장 넣어 보기</a>
          <Link href="/store/register" className={s.jumpMain}>
            매장 등록
          </Link>
        </nav>
      </header>

      <form className={s.panel} id="try" autoComplete="off" onSubmit={(e) => e.preventDefault()}>
        <div>
          <h2>우리 매장 넣어 보기</h2>
          <p>실제 매장 등록 양식과 같은 칸이에요. 넣은 내용은 이 화면에서만 쓰고, 어디에도 저장하지 않아요.</p>
        </div>

        <label className={s.fld}>
          <span className={s.lab}>매장 이름</span>
          <input
            className={s.inp}
            type="text"
            maxLength={20}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameTouched(true);
            }}
            placeholder="매장 이름"
          />
        </label>

        <div className={s.fld}>
          <span className={s.lab}>업종</span>
          <div className={s.chips} role="radiogroup" aria-label="업종">
            {STORE_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={cat === c}
                className={s.chip}
                onClick={() => {
                  setCat(c);
                  if (!nameTouched || !name.trim()) {
                    setName(DEF_NAME[c]);
                    setNameTouched(false);
                  }
                  setCatFilter("all");
                }}
              >
                {STORE_CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
        </div>

        <label className={s.fld}>
          <span className={s.lab}>동네</span>
          <input
            className={s.inp}
            type="text"
            maxLength={24}
            value={hood}
            onChange={(e) => setHood(e.target.value)}
            placeholder="예: 마포구 망원동"
          />
          <span className={s.hint}>구와 동을 적어 주세요. 실제 등록에서는 주소로 정해지고, 그 지역에서 뛰는 크루에게 먼저 보여요.</span>
        </label>

        <div className={s.fld}>
          <span className={s.lab}>영업 요일 · 시간</span>
          <div className={s.days}>
            {DAYS.map((d) => (
              <button
                key={d}
                type="button"
                className={s.day}
                aria-pressed={days.includes(d)}
                onClick={() => toggleDay(d)}
              >
                {d}
              </button>
            ))}
          </div>
          <div className={s.chips}>
            <button
              type="button"
              className={`${s.chip} ${s.chipSm}`}
              onClick={() => setDays(days.length === 7 ? [] : [...DAYS])}
            >
              매일
            </button>
            <button
              type="button"
              className={`${s.chip} ${s.chipSm}`}
              onClick={() =>
                setDays(days.length === 5 && WEEKDAYS.every((d) => days.includes(d)) ? [] : WEEKDAYS)
              }
            >
              평일
            </button>
            <button type="button" className={`${s.chip} ${s.chipSm}`} onClick={() => setDays(["토", "일"])}>
              주말
            </button>
          </div>
          <div className={s.times}>
            <label className={s.fld} style={{ gap: 4 }}>
              <span className={s.lab}>오픈</span>
              <input className={s.inp} type="time" value={open} onChange={(e) => setOpen(e.target.value)} />
            </label>
            <span className={s.sep} aria-hidden="true">
              –
            </span>
            <label className={s.fld} style={{ gap: 4 }}>
              <span className={s.lab}>마감</span>
              <input className={s.inp} type="time" value={close} onChange={(e) => setClose(e.target.value)} />
            </label>
          </div>
          <p className={s.hoursOut}>
            {hours ? (
              <>
                앱에는 <b>{hours}</b>로 보여요.
              </>
            ) : (
              "비워 두면 앱에 영업 시간 줄이 보이지 않아요."
            )}
          </p>
        </div>

        <div className={s.fld}>
          <span className={s.lab}>러너 혜택</span>
          <span className={s.hint}>
            크루원이 앱에서 혜택을 열어 보여 주면 받는 혜택이에요. 1~3개까지 자유롭게 정하고, 등록 뒤에도 언제든
            바꿀 수 있어요.
          </span>
          <div className={s.offers}>
            {offers.map((o, i) => {
              const isPreset = (OFFER_LABEL_PRESETS as readonly string[]).includes(o.label);
              const mode = o.custom ? "custom" : isPreset ? "preset" : o.label ? "custom" : "none";
              return (
                <div key={o.key} className={s.offer}>
                  <div className={s.offerHd}>
                    <span>혜택 {i + 1}</span>
                    <button
                      type="button"
                      disabled={offers.length <= 1}
                      onClick={() => removeOffer(i)}
                      aria-label={`혜택 ${i + 1} 삭제`}
                    >
                      삭제
                    </button>
                  </div>
                  <label className={s.fld}>
                    <span className={`${s.lab} ${s.labRow}`}>
                      <span>혜택 문구</span>
                      <span className={`${s.cnt} ${charCount(o.title) > OFFER_TITLE_MAX ? s.cntOver : ""}`}>
                        {charCount(o.title)}/{OFFER_TITLE_MAX}
                      </span>
                    </span>
                    <input
                      className={s.inp}
                      type="text"
                      maxLength={OFFER_TITLE_MAX}
                      value={o.title}
                      onChange={(e) => patchOffer(i, { title: e.target.value })}
                      placeholder="예: 아메리카노 10% 할인"
                    />
                    <span className={s.hint}>앱 매장 카드에 크게 보이는 한 줄이에요.</span>
                  </label>
                  <label className={s.fld}>
                    <span className={`${s.lab} ${s.labRow}`}>
                      <span>조건 (선택)</span>
                      <span className={s.cnt}>
                        {charCount(o.conditions)}/{OFFER_CONDITIONS_MAX}
                      </span>
                    </span>
                    <input
                      className={s.inp}
                      type="text"
                      maxLength={OFFER_CONDITIONS_MAX}
                      value={o.conditions}
                      onChange={(e) => patchOffer(i, { conditions: e.target.value })}
                      placeholder="예: 러닝 끝나고 오면 · 1인 1회"
                    />
                  </label>
                  <div className={s.fld}>
                    <span className={s.lab}>표시 (선택)</span>
                    <div className={s.chips} role="radiogroup" aria-label={`혜택 ${i + 1} 표시`}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === "none"}
                        className={`${s.chip} ${s.chipSm}`}
                        onClick={() => patchOffer(i, { label: "", custom: false })}
                      >
                        표시 없음
                      </button>
                      {OFFER_LABEL_PRESETS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          role="radio"
                          aria-checked={mode === "preset" && o.label === p}
                          className={`${s.chip} ${s.chipSm}`}
                          onClick={() => patchOffer(i, { label: p, custom: false })}
                        >
                          {p}
                        </button>
                      ))}
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === "custom"}
                        className={`${s.chip} ${s.chipSm}`}
                        onClick={() => patchOffer(i, { label: mode === "custom" ? o.label : "", custom: true })}
                      >
                        직접 적기
                      </button>
                    </div>
                    {mode === "custom" && (
                      <input
                        className={s.inp}
                        type="text"
                        maxLength={OFFER_LABEL_MAX}
                        value={o.label}
                        onChange={(e) => patchOffer(i, { label: e.target.value, custom: true })}
                        placeholder="예: 첫 방문, 주말 한정"
                        aria-label={`혜택 ${i + 1} 표시 직접 적기`}
                      />
                    )}
                    <span className={s.hint}>
                      {o.label === OFFER_LABEL_PRESETS[1]
                        ? "앱이 러닝 기록을 확인하지는 않아요. 크루원 폰의 기록을 매장에서 보고 판단해 주세요."
                        : "혜택 위에 작은 표로 보여요."}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          {offers.length < STORE_OFFER_MAX && (
            <button type="button" className={s.add} onClick={addOffer}>
              + 혜택 추가 ({offers.length}/{STORE_OFFER_MAX})
            </button>
          )}
        </div>
      </form>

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
                {screen === "list"
                  ? renderList()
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
        <p className={s.note}>이름과 크루 정보는 모두 예시예요.</p>
      </section>

      <ul className={s.why} aria-label="사장님에게 좋은 점">
        <li>
          <span>
            <b>러너가 알아서 찾아와요</b>「혜택」이 열리면 크루 활동 지역의 매장으로 보여요.
          </span>
        </li>
        <li>
          <span>
            <b>지도로 바로 찾아와요</b>매장 위치를 지도에 보여 주고, 네이버 지도 · 카카오맵으로 길을 안내해요.
          </span>
        </li>
        <li>
          <span>
            <b>혜택은 사장님 마음대로</b>문구와 조건을 자유롭게 정하고, 언제든 바꾸거나 잠시 꺼 둘 수 있어요.
          </span>
        </li>
        <li>
          <span>
            <b>입점은 무료예요</b>인스타그램으로도 소개해요.
          </span>
        </li>
      </ul>

      <section className={s.reg} aria-labelledby="paid-title">
        <h2 id="paid-title">12월은 무료 파일럿, 1월부터 유료 광고</h2>
        <ol>
          <li>
            <span>
              <b>12월 파일럿은 무료예요</b>혜택을 정하고 등록하면, 런하우스가 확인한 뒤 매장 목록과
              앱에 소개해요. 크루가 실제로 오는지 먼저 확인해 보세요.
            </span>
          </li>
          <li>
            <span>
              <b>유료 광고는 2027년 1월부터</b>월 10만원 또는 월 20만원, 매월 자동결제예요. 전국
              러닝크루 319개와 앱 출석·기록 데이터, 인스타 노출을 묶어 크루가 가게에 오는 것을
              보여 드려요.
            </span>
          </li>
          <li>
            <span>
              <b>방문 확인은 매장 확인 번호 4자리</b>크루원이 앱에서 혜택을 열면, 직원이 그 폰에
              4자리 번호를 눌러 사용을 확인해요.
            </span>
          </li>
        </ol>
        <p className={s.afterOk}>
          광고비 결제:{" "}
          <a href="https://groble.im/payment/CkiyEY" target="_blank" rel="noopener noreferrer">
            월 10만원
          </a>{" "}
          ·{" "}
          <a href="https://groble.im/payment/LAwgJS" target="_blank" rel="noopener noreferrer">
            월 20만원
          </a>
        </p>
      </section>

      <section className={s.reg} aria-labelledby="reg-title">
        <h2 id="reg-title">등록할 때 정하는 것</h2>
        <ol>
          <li>
            <span>
              <b>러너 혜택 1~3개</b>혜택마다 혜택 문구, 조건(선택), 표시(선택 — 크루원 누구나 · 러닝 인증 · 크루
              단체 또는 직접 적기)를 정해요. 등록 뒤에도 바꿀 수 있어요.
            </span>
          </li>
          <li>
            <span>
              <b>매장 확인 번호 4자리</b>직원이 크루원 폰에 눌러 혜택 사용을 확인하는 번호예요. 매장 정보를 고칠
              때 쓰는 수정용 PIN과 달라야 해요.
            </span>
          </li>
          <li>
            <span>
              <b>런하우스 리그 앱에도 소개</b>동의하면 크루 활동 지역이 같은 크루원에게 먼저 보여요. 매장 수정
              화면에서 언제든 끌 수 있어요.
            </span>
          </li>
        </ol>
        <p className={s.afterOk}>
          승인되면 <b>runhouse.club 매장 목록</b>에 바로 보여요. 앱 소개에 동의했다면 앱 「혜택」에도 보여요(앱
          「혜택」은 곧 열려요).
        </p>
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
