"use client";

/**
 * DesktopLeaguePanel — 넓은 데스크톱(lg+, ≥1024px)에서 모바일 프레임 왼쪽 빈 공간에 두는 앱 소개.
 * 홈(/)에서는 큰 문구 · 앱 화면 · QR 로 크게, 다른 화면에서는 같은 내용의 작은 카드로 보여 준다.
 *
 * /app 은 앱 라우터 밖의 단독 정적 HTML(public/app/index.html)이라 Link 대신 일반 링크로 연다.
 * 관리자 · 토큰 수정 · 초대 화면에서는 숨긴다.
 */

import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { KickerLabel } from "@/components/design/cartographic";

const PHONE = { src: "/app/phone.webp", width: 720, height: 1473 };

export function DesktopLeaguePanel() {
  const pathname = usePathname();
  if (
    pathname?.startsWith("/admin") ||
    pathname?.startsWith("/crew/edit/") ||
    pathname?.startsWith("/join")
  ) {
    return null;
  }
  // 홈이 배포 뒤 다시 만들어지면(배너 수정 등) 서버에서는 주소가 "/index" 로 들어온다.
  const isHome = pathname === "/" || pathname === "/index";
  return isHome ? <HomeIntro /> : <CompactCard />;
}

// 홈: 왼쪽 여백(50vw - 프레임 절반 215px)을 통째로 쓴다.
function HomeIntro() {
  return (
    <aside
      aria-label='RUNHOUSE CLUB 앱 소개'
      className='hidden lg:block fixed inset-y-0 left-0 z-[5] overflow-hidden pointer-events-none'
      style={{ width: "calc(50vw - 215px)" }}
    >
      <div
        className='absolute inset-y-0 right-0 flex flex-col pt-[clamp(40px,9vh,104px)] pl-5 pr-5 xl:pl-6 xl:pr-10 2xl:pr-16'
        style={{ width: "min(100%, 580px)" }}
      >
        <p className='text-[14px] xl:text-[17px] font-bold tracking-[-0.01em] text-[hsl(var(--lime))]' lang='en'>
          RUNHOUSE CLUB
        </p>
        <h2
          className='mt-3 font-bold text-cart-ink break-keep'
          style={{ fontSize: "clamp(26px, 3.05vw, 50px)", lineHeight: 1.16, letterSpacing: "-0.05em" }}
        >
          혼자만의 기록이
          <br />
          우리 크루의 <span className='text-[hsl(var(--lime))]'>성장으로</span>
        </h2>
        <p className='mt-4 text-[14px] xl:text-[16px] leading-relaxed text-cart-ink-60 break-keep'>
          출석과 거리를 기록하고
          <br />
          시즌 목표를 함께 채우는 크루 앱이에요.
        </p>
        <a
          href='/app'
          className='group pointer-events-auto mt-6 self-start inline-flex items-center gap-2 h-[52px] px-6 rounded-[4px] bg-[hsl(var(--lime))] text-[hsl(var(--lime-foreground))] text-[16px] font-bold
            transition-[transform,box-shadow] duration-200 ease-out hover:shadow-[0_12px_32px_-8px_hsl(var(--lime)/0.5)] active:scale-[0.98]
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--lime))] focus-visible:ring-offset-2 focus-visible:ring-offset-background'
        >
          앱 둘러보기
          <ArrowRight className='w-5 h-5 transition-transform duration-200 group-hover:translate-x-0.5' strokeWidth={2.2} />
        </a>

        <div className='relative flex-1 min-h-0 mt-8'>
          <div
            aria-hidden
            className='absolute -inset-x-10 top-0 h-[480px]'
            style={{ background: "radial-gradient(closest-side, hsl(var(--lime) / 0.13), transparent)" }}
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            {...PHONE}
            alt='크루 레벨 4가 된 런하우스 앱 화면 예시'
            className='absolute left-0 xl:left-2 top-0 h-auto w-[clamp(200px,19vw,310px)] drop-shadow-[0_30px_40px_rgba(0,0,0,0.55)]'
          />
          <div className='hidden xl:block absolute right-0 bottom-10 w-[104px] 2xl:w-[120px]'>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src='/app/qr.svg' alt='앱을 받는 QR 코드' width={120} height={120} className='w-full h-auto rounded-[8px] bg-white' />
            <p className='mt-2.5 text-[12px] font-bold leading-snug text-cart-ink break-keep'>
              휴대폰으로 찍으면 앱을 받을 수 있어요
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}

// 다른 화면: 오른쪽 패널과 대칭인 작은 카드.
function CompactCard() {
  return (
    <aside
      aria-label='RUNHOUSE CLUB 앱 소개'
      className='hidden lg:block fixed top-1/2 -translate-y-1/2 z-20 w-[260px]'
      style={{ right: "calc(50vw + 215px + 24px)" }}
    >
      <a
        href='/app'
        className='group block overflow-hidden rounded-[4px] border border-cart-rule bg-cart-paper px-4 pt-4 h-[330px] hover:border-[hsl(var(--lime))]/50 transition-colors duration-base ease-apple'
      >
        <KickerLabel tone='lime'>· RUNHOUSE CLUB APP</KickerLabel>
        <h3 className='mt-2 text-[17px] font-bold leading-[1.3] tracking-[-0.03em] text-cart-ink break-keep'>
          혼자만의 기록이
          <br />
          우리 크루의 성장으로
        </h3>
        <span className='mt-2.5 inline-flex items-center gap-1 text-[13px] font-bold text-[hsl(var(--lime))]'>
          앱 둘러보기
          <ArrowRight className='w-4 h-4 transition-transform duration-base ease-apple group-hover:translate-x-0.5' strokeWidth={2.2} />
        </span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          {...PHONE}
          alt=''
          className='mt-4 mx-auto h-auto w-[170px] transition-transform duration-slow ease-apple group-hover:-translate-y-1.5'
        />
      </a>
    </aside>
  );
}
