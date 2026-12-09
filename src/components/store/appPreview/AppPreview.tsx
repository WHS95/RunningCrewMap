// 런하우스 리그 앱 화면 조각 — 매장 목록 카드 · 혜택 카드.
// /store/intro 체험 페이지와 매장 등록 양식의 「앱에서 이렇게 보여요」가 함께 써서
// 체험 화면과 실제 양식이 어긋나지 않게 한다. 실제 앱 화면이 아니라 예시다.

import { Coffee } from "lucide-react";
import { OFFER_LABEL_PRESETS, cleanOptional, type StoreOfferView } from "@/lib/store/offers";
import s from "./appPreview.module.css";

export const appPreviewStyles = s;

/** 표시(라벨) 색 — 프리셋은 시안의 세 가지 색, 직접 적은 표시는 테두리만. */
export function labelTone(label: string): string {
  if (label === OFFER_LABEL_PRESETS[1]) return `${s.tag} ${s.tagLime}`;
  if (label === OFFER_LABEL_PRESETS[2]) return `${s.tag} ${s.tagBlue}`;
  return s.tag;
}

export function OfferLabelTag({ label }: { label: string | null | undefined }) {
  const l = cleanOptional(label);
  if (!l) return null;
  return <span className={labelTone(l)}>{l}</span>;
}

/** 혜택 문구가 비었을 때 보여 줄 자리 글. */
const TITLE_PLACEHOLDER = "혜택 문구를 적어 주세요";

/** 앱 매장 목록의 카드 한 장. */
export function AppStoreListItem({
  name,
  meta,
  offers,
  photoUrl,
  onClick,
  highlight,
}: {
  name: string;
  meta: string;
  offers: StoreOfferView[];
  photoUrl?: string | null;
  onClick?: () => void;
  highlight?: string;
}) {
  const first = offers[0];
  const labels = Array.from(
    new Set(offers.map((o) => cleanOptional(o.label)).filter((l): l is string => !!l))
  );
  const body = (
    <>
      <span className={s.photo} aria-hidden="true">
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt="" />
        ) : (
          <>
            <Coffee size={20} strokeWidth={1.6} />
            매장 사진
          </>
        )}
      </span>
      <span className={s.tx}>
        <span className={s.nm}>
          <span>{name || "매장 이름"}</span>
          <span className={s.aff}>제휴</span>
        </span>
        <span className={s.meta}>{meta}</span>
        <span className={s.ben}>
          {first?.title.trim() ? first.title : <i className={s.placeholder}>{TITLE_PLACEHOLDER}</i>}
        </span>
        {(labels.length > 0 || offers.length > 1) && (
          <span className={s.tags}>
            {labels.map((l) => (
              <span key={l} className={labelTone(l)}>
                {l}
              </span>
            ))}
            {offers.length > 1 && (
              <span className={s.meta} style={{ lineHeight: "24px" }}>
                혜택 {offers.length}개
              </span>
            )}
          </span>
        )}
      </span>
    </>
  );
  if (onClick)
    return (
      <button type="button" className={`${s.item} ${highlight ?? ""}`} onClick={onClick}>
        {body}
      </button>
    );
  return <div className={s.item}>{body}</div>;
}

/** 매장 상세의 혜택 카드 한 장. 조건이 없으면 조건 줄을 숨긴다. */
export function AppOfferCard({
  offer,
  onUse,
  useLabel = "혜택 사용",
  buttonClassName,
}: {
  offer: StoreOfferView;
  onUse?: () => void;
  useLabel?: string;
  buttonClassName?: string;
}) {
  const cond = cleanOptional(offer.conditions);
  return (
    <div className={s.bcard}>
      <OfferLabelTag label={offer.label} />
      <div className={s.h}>
        {offer.title.trim() ? offer.title : <i className={s.placeholder}>{TITLE_PLACEHOLDER}</i>}
      </div>
      {cond && (
        <div className={s.cond}>
          <span className={s.mute}>조건</span>
          <span>{cond}</span>
        </div>
      )}
      <button
        type="button"
        className={`${s.btn} ${buttonClassName ?? ""}`}
        onClick={onUse}
        tabIndex={onUse ? undefined : -1}
        aria-hidden={onUse ? undefined : true}
      >
        {useLabel}
      </button>
    </div>
  );
}
