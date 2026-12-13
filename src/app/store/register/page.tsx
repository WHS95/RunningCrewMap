// src/app/store/register/page.tsx
import type { Metadata } from "next";
import Link from "next/link";
import { StoreRegisterForm } from "@/components/store/StoreRegisterForm";
import { CSS_VARIABLES } from "@/lib/constants";

// 등록 서버 액션(registerStore)은 bcrypt 해시 2번 + DB 쓰기 여러 번이라 Vercel 기본 10초를
// 넘길 수 있다(2026-12-11 시간 초과로 매장이 반쯤 저장됨). 이 페이지의 서버 액션에 60초를 준다.
export const maxDuration = 60;

export const metadata: Metadata = {
  title: "매장 등록 — 런하우스",
  description: "러너를 반기는 매장으로 등록해요. 입점은 무료예요.",
};

export default function StoreRegisterPage() {
  return (
    <main
      className="mx-auto max-w-xl px-4"
      style={{
        paddingTop: `calc(${CSS_VARIABLES.HEADER_PADDING} + 1rem)`,
        paddingBottom: `calc(${CSS_VARIABLES.MOBILE_NAV_PADDING} + 1.5rem)`,
      }}
    >
      <h1 className="mb-2 text-2xl font-semibold">매장 등록</h1>
      <p className="mb-4 text-sm text-cart-ink-60">
        러너를 반기는 매장으로 등록해요. 입점은 무료예요. 신청하면 런하우스가 확인한 뒤
        공개돼요. 네이버 지도 링크가 있으면 매장 정보를 채워 드려서 더 빨라요.
      </p>
      <Link
        href="/store/intro"
        className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-cart-rule bg-cart-paper px-3 py-3 hover:border-[hsl(var(--lime))]/40"
      >
        <span className="min-w-0 text-[13px] text-cart-ink-60">
          <span className="block font-semibold text-cart-ink">앱에서 어떻게 보이는지 먼저 보기</span>
          러너가 지도에서 매장을 찾고 혜택을 쓰는 화면을 눌러 볼 수 있어요.
        </span>
        <span className="shrink-0 text-[12px] text-[hsl(var(--lime))]">체험 →</span>
      </Link>
      <StoreRegisterForm />
    </main>
  );
}
