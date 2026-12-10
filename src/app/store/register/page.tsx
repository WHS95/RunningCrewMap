// src/app/store/register/page.tsx
import type { Metadata } from "next";
import Link from "next/link";
import { StoreRegisterForm } from "@/components/store/StoreRegisterForm";
import { CSS_VARIABLES } from "@/lib/constants";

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
        공개돼요. 8단계, 5분 정도 걸려요.
      </p>
      <p className="mb-4 text-sm text-cart-ink-60">
        12월은 무료 파일럿 기간이에요. 유료 광고는 2027년 1월부터 월 10만원/20만원이며, 자세한
        내용은{" "}
        <Link href="/store/intro" className="underline">
          소개 페이지
        </Link>
        에서 볼 수 있어요.
      </p>
      <Link
        href="/store/intro"
        className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-cart-rule bg-cart-paper px-3 py-3 hover:border-[hsl(var(--lime))]/40"
      >
        <span className="min-w-0 text-[13px] text-cart-ink-60">
          <span className="block font-semibold text-cart-ink">앱에서 어떻게 보이는지 먼저 보기</span>
          매장 이름과 혜택을 넣어 보면 앱 화면이 바로 바뀌어요.
        </span>
        <span className="shrink-0 text-[12px] text-[hsl(var(--lime))]">체험 →</span>
      </Link>
      <StoreRegisterForm />
    </main>
  );
}
