// src/app/store/register/done/page.tsx — 매장 등록 신청 완료
//
// 등록 직후 매장은 승인 대기(is_visible=false)라 `/store/[id]` 는 404 다(2026-12-12 구보먼트 등록 때 발견).
// 그래서 신청이 끝나면 매장 id 없이 이 화면으로 보낸다. 숨긴 매장 내용을 id 로 열어 주지 않는다.
import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { CSS_VARIABLES } from "@/lib/constants";

export const metadata: Metadata = {
  title: "매장 등록 신청 완료 — 런하우스",
  robots: { index: false, follow: false },
};

export default function StoreRegisterDonePage() {
  return (
    <main
      className="mx-auto max-w-xl px-4"
      style={{
        paddingTop: `calc(${CSS_VARIABLES.HEADER_PADDING} + 2rem)`,
        paddingBottom: `calc(${CSS_VARIABLES.MOBILE_NAV_PADDING} + 1.5rem)`,
      }}
    >
      <CheckCircle2 className="mb-4 h-10 w-10 text-[hsl(var(--lime))]" aria-hidden />
      <h1 className="mb-2 text-2xl font-semibold">신청을 받았어요</h1>
      <p className="mb-1 text-sm text-cart-ink-60">
        런하우스가 확인한 뒤 공개해요. 승인되면 연락처나 인스타그램으로 알려 드려요.
      </p>
      <p className="mb-8 text-sm text-cart-ink-60">
        승인 전에도 매장 이름과 수정용 PIN으로 내용을 고칠 수 있어요.
      </p>
      <div className="flex flex-col gap-2">
        <Link
          href="/store/edit/login"
          className="flex h-12 items-center justify-center rounded-lg bg-[hsl(var(--lime))] text-[15px] font-semibold text-black"
        >
          매장 정보 고치기
        </Link>
        <Link
          href="/store"
          className="flex h-12 items-center justify-center rounded-lg border border-cart-rule text-[15px] text-cart-ink"
        >
          매장 목록 보기
        </Link>
      </div>
    </main>
  );
}
