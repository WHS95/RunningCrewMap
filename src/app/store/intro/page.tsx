// src/app/store/intro/page.tsx — 매장 사장님 소개 · 체험 페이지 (2026-12-09)
// 사장님이 앱을 깔지 않고 링크만 눌러 「앱에서 이렇게 보이는구나」를 확인한다. 영업용 링크다.
// 2026-12-11: 앱 시안대로 지도 → 상세 → 혜택 사용 → 완료. 입력 칸은 빼고 등록은 /store/register 로 보낸다.
// 서버 호출 · 저장 없음. 원본 디자인: runhouse-league docs/올리기/11-매장-혜택-모집/웹-미리보기/store-preview.html
import type { Metadata } from "next";
import { CSS_VARIABLES } from "@/lib/constants";
import { StoreIntroClient } from "./StoreIntroClient";

const TITLE = "앱에서 사장님 매장은 이렇게 보여요 — 런하우스";
const DESCRIPTION =
  "러닝 크루 앱 런하우스에서 사장님 매장이 어떻게 보일지 직접 눌러 볼 수 있어요. 러너가 지도에서 매장을 찾고 혜택을 쓰는 화면 그대로예요. 입점은 무료예요.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/store/intro" },
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: "런하우스",
    url: "/store/intro",
    title: TITLE,
    description: DESCRIPTION,
    // 전용 OG 이미지는 아직 없다 — 사이트 로고를 쓴다.
    images: [{ url: "/android-chrome-512x512.png", width: 512, height: 512, alt: "런하우스" }],
  },
  twitter: {
    card: "summary",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/android-chrome-512x512.png"],
  },
};

export default function StoreIntroPage() {
  return (
    <main
      className="px-4"
      style={{
        paddingTop: `calc(${CSS_VARIABLES.HEADER_PADDING} + 1rem)`,
        paddingBottom: `calc(${CSS_VARIABLES.MOBILE_NAV_PADDING} + 1.5rem)`,
      }}
    >
      <StoreIntroClient />
    </main>
  );
}
