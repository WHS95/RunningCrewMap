import withSerwist from "@serwist/next";

/** @type {import('next').NextConfig} */
const nextConfig = {
  skipTrailingSlashRedirect: true,
  async headers() {
    return [
      {
        // SSO 토큰이 리다이렉트 URL 쿼리에 포함되므로 Referer 헤더로 유출되지 않도록 차단
        source: "/sso/:path*",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
      {
        // 기록 결과·각인 신청 링크는 ?token= 이 본인 열쇠다 — Referer 로 새지 않게 차단
        source: "/record/:path*",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
      {
        // 매장 사장님 소개(/store/start)의 3D 그림 136장 — 다시 열 때 한 장씩 확인하지 않게 하루 저장
        source: "/store-start/:dir(frames|phone|img)/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
    ];
  },
  async redirects() {
    return [
      // 앱 소개 페이지 QR(/app?get=1) — 찍은 휴대폰에 맞는 스토어로 바로 보낸다. PC 등은 소개 페이지를 그대로 연다.
      {
        source: "/app",
        has: [
          { type: "query", key: "get", value: "1" },
          { type: "header", key: "user-agent", value: ".*(iPhone|iPad|iPod).*" },
        ],
        destination: "https://apps.apple.com/kr/app/id6808215626",
        permanent: false,
      },
      {
        source: "/app",
        has: [
          { type: "query", key: "get", value: "1" },
          { type: "header", key: "user-agent", value: ".*Android.*" },
        ],
        destination: "https://play.google.com/store/apps/details?id=com.runhouse.app",
        permanent: false,
      },
      // 정식 도메인(www.runhouse.club)으로 단일화.
      // 프로덕션 별칭 running-crew-map.vercel.app 로 들어온 요청만 잡는다.
      // 정확한 호스트 일치라서 브랜치 프리뷰(*-git-*, *-alex-seos-projects)와
      // localhost 는 그대로 200 으로 남는다.
      // /api·/sso·/ingest 는 제외 — 위성 앱(커스텀햇·인증서메이커)의
      // 백채널 POST 와 PostHog 프록시가 크로스 오리진 리다이렉트에
      // 걸리지 않게 하기 위함.
      {
        source: "/:path((?!api/|sso/|ingest/).*)",
        has: [{ type: "host", value: "running-crew-map.vercel.app" }],
        destination: "https://www.runhouse.club/:path",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      // 런하우스 리그 앱 체험판 — 단독 정적 HTML(public/league/demo.html)을 /league 주소로 연다.
      // 앱 레이아웃(모바일 프레임 · 좌우 패널) 밖에서 자체 화면으로 렌더된다.
      { source: "/league", destination: "/league/demo.html" },
      // RUNHOUSE CLUB 앱 소개 — 단독 정적 HTML(public/app/index.html)을 /app 주소로 연다. 원본·생성기는 scripts/app-page/.
      { source: "/app", destination: "/app/index.html" },
      // 매장 사장님 소개 — 3D 매장 · 앱 화면 체험 단독 정적 HTML(public/store-start/index.html). 등록은 /store/register 로 보낸다.
      { source: "/store/start", destination: "/store-start/index.html" },
      // 리그 앱 기록 연동 안내 — 카카오톡 자동응답에 거는 단독 정적 HTML(public/app-connect-guide/*.html).
      // 원본·생성기는 runhouse-league 저장소 docs/연동-메뉴얼/build-web.py.
      { source: "/app-connect-guide", destination: "/app-connect-guide/index.html" },
      {
        source: "/app-connect-guide/:slug(iphone-applewatch|iphone-smartwatch|iphone-apps|galaxy-samsung|galaxy-smartwatch|galaxy-apps|galaxy-fix)",
        destination: "/app-connect-guide/:slug.html",
      },
      // PostHog 인제스트 역방향 프록시 — 광고 차단기 우회
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/decide",
        destination: "https://us.i.posthog.com/decide",
      },
      {
        source: "/ingest/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ];
  },
  experimental: {
    // 기록증 이미지를 Server Action 으로 올린다(클라이언트에서 ~0.9MB 로 압축). Vercel 한도 4.5MB 미만.
    serverActions: { bodySizeLimit: "4mb" },
    optimizePackageImports: ["lucide-react", "date-fns", "recharts", "@radix-ui/react-dialog", "@radix-ui/react-select", "framer-motion"],
  },
  modularizeImports: {
    "lucide-react": {
      transform: "lucide-react/dist/esm/icons/{{kebabCase member}}",
    },
  },
  images: {
    // Vercel Image Optimization 전체 비활성화 — Hobby 무료 한도(5K Transformations/월)
    // 초과로 402 Payment Required가 발생해 이미지 로드 자체가 실패하던 사고 대응.
    // 모든 next/image 요청은 원본 URL로 직접 서비스(Supabase 등 자체 CDN 통과).
    // 업로드 파이프라인에서 이미 webp 변환 + 256px 썸네일 사전 생성을 마쳤으므로
    // 런타임 변환 의존성이 없다. Pro 플랜 전환 시 unoptimized:false로 복귀 가능.
    unoptimized: true,
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "**.cloudfront.net",
      },
      {
        protocol: "https",
        hostname: "**.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
      {
        protocol: "https",
        hostname: "**.supabase.in",
      },
    ],
    deviceSizes: [640, 828, 1200, 1920],
    imageSizes: [40, 64, 128, 256],
    minimumCacheTTL: 2678400,
  },
};

export default withSerwist({
  swSrc: "src/sw.ts",
  swDest: "public/sw.js",
  // public 파일은 방문자 기기에 미리 저장된다. 앱 소개(/app)는 영상(4.5MB), 매장 소개(/store-start)는 3D 그림(6MB)이 커서 뺀다.
  globPublicPatterns: ["*", "!(app|store-start)/**/*"],
  disable: process.env.NODE_ENV === "development",
})(nextConfig);
