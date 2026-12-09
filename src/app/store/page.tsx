// src/app/store/page.tsx
import type { Metadata } from "next";
import Link from "next/link";
import { getVisibleStores } from "@/lib/server/stores";
import { StoreList } from "@/components/store/StoreList";
import { CartographicHeader } from "@/components/design/cartographic";
import { CSS_VARIABLES } from "@/lib/constants";

export const metadata: Metadata = {
  title: "러닝 인증 매장 — 런하우스",
  description: "러닝 인증 시 혜택을 제공하는 카페·식당·주점",
};

export default async function StoreIndexPage() {
  const stores = await getVisibleStores();
  return (
    <main
      className="mx-auto max-w-5xl px-4 pb-6"
      style={{
        paddingTop: `calc(${CSS_VARIABLES.HEADER_PADDING} + 1rem)`,
        paddingBottom: CSS_VARIABLES.MOBILE_NAV_PADDING,
      }}
    >
      {/* 카토그래픽 헤더 — 크루 리스트와 동일한 kicker + title 처리 */}
      <CartographicHeader
        kicker={`STORES · ${stores.length.toString().padStart(3, "0")}`}
        title="러닝 인증 매장"
        size="lg"
        className="px-0 pt-0"
        action={
          <Link
            href="/store/register"
            className="font-mono text-[10px] tracking-[0.12em] uppercase text-cart-ink-60 border border-cart-rule rounded-[4px] px-3 py-1.5 active:scale-95 transition-transform hover:border-[hsl(var(--lime))]/40 mt-1"
          >
            매장 등록
          </Link>
        }
      />
      {/* 사장님 안내 — 앱에서 매장이 어떻게 보이는지 체험(/store/intro) */}
      <Link
        href="/store/intro"
        className="mb-4 flex items-center justify-between gap-3 rounded-[4px] border border-cart-rule bg-cart-paper px-3 py-3 active:scale-[0.99] transition-transform hover:border-[hsl(var(--lime))]/40"
      >
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-cart-ink">
            사장님이세요? 러너를 반기는 매장이 되어 보세요
          </span>
          <span className="block text-[12px] text-cart-ink-60">
            앱에서 매장이 어떻게 보이는지 먼저 눌러 볼 수 있어요. 입점은 무료예요.
          </span>
        </span>
        <span className="shrink-0 font-mono text-[10px] tracking-[0.12em] text-[hsl(var(--lime))]">
          미리 보기 →
        </span>
      </Link>
      <StoreList stores={stores} />
    </main>
  );
}
