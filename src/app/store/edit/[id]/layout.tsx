import type { Metadata } from "next";
import Script from "next/script";

export const metadata: Metadata = {
  title: "매장 수정 | 런하우스",
  robots: { index: false, follow: false },
};

// 위치 탭의 지도(CrewLocationPickerMap)와 주소 찾기가 네이버 지도 SDK 를 쓴다.
// 수정 링크는 보통 처음 여는 페이지라 SDK 가 아직 없다 — 등록 화면과 같이 여기서 싣는다.
export default function StoreEditLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Script
        src={`https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${process.env.NEXT_PUBLIC_RUN_NAVER_CLIENT_ID}&submodules=geocoder`}
        strategy="beforeInteractive"
      />
      {children}
    </>
  );
}
