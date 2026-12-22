# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**런하우스 (RunHouse)** — a Korean-language Next.js 15 PWA that maps running crews across South Korea. Map of registered crews, crew detail/registration flow, marathon event calendar, running clothing shop, MBTI/calculator side tools.

Stack: Next.js 15 (App Router) on React 19, TypeScript strict, Tailwind, Radix UI, Supabase (DB + storage), Naver Maps, Serwist (PWA), Framer Motion, Zustand, React Hook Form + Zod.

Language: UI copy, commit messages, and most code comments are Korean. Keep that convention when adding strings.

## ⚠️ 아키텍처 문서 갱신 의무 (CRITICAL)

`docs/architecture/`는 ISO/IEC/IEEE 42010 기반 Architecture Description(AD)입니다.
**모든 개발 작업(기능 추가/변경, 마이그레이션, Server Action·라우트 변경, 캐시 규약·인증 흐름 변경, 컴포넌트/컨테이너 구조 변경)을 완료할 때마다 관련 문서를 반드시 함께 갱신하세요.**

- 테이블/컬럼·마이그레이션 변경 → `02-data/erd.md`, `02-data/tables.md`
- Server Action·API 라우트·`CREWS_CACHE_TAG`/`STORES_CACHE_TAG` revalidate 규약 변경 → `04-interface/api-and-actions.md`, `03-process/sequences.md`
- 승인큐·edit_token·매장 PIN 등 도메인 규칙/유스케이스 변경 → `01-domain/*`
- 외부 연동(Supabase server/client, Naver Maps, Discord webhook, Serwist PWA)·컴포넌트 구조 변경 → `05-architecture/c4-*.md`
- 이해관계자·품질속성 변경 → `00-overview/*`, `06-quality/quality-attributes.md`
- 새 View를 추가하면 `architecture-description.md`의 Stakeholder→Concern→Viewpoint→View 매핑표와 `README.md` 링크도 갱신
- 코드와 문서가 어긋난 채로 작업을 종료하지 마세요. 문서 갱신은 "완료(done)"의 일부입니다.

## Commands

```bash
npm run dev      # next dev --turbo (Turbopack). Service worker is disabled in dev.
npm run build    # next build (also emits public/sw.js via @serwist/next)
npm run start    # production server
npm run lint     # next lint (eslint-config-next)
```

No test runner is configured. There is no `typecheck` script — run `npx tsc --noEmit` if you need it.

Path alias: `@/*` → `./src/*`.

## Required env vars

Both `.env` and `.env.local` are used. Server-side Supabase calls fall back from `SUPABASE_SERVICE_ROLE_KEY` to `NEXT_PUBLIC_SUPABASE_ANON_KEY`; service role is required for admin/approval/edit-token flows.

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — server-only, used by `src/lib/server/supabase.ts`
- `NEXT_PUBLIC_RUN_NAVER_CLIENT_ID` / `_SECRET` — Naver Maps + geocoding
- `ADMIN_USERNAME`, `ADMIN_PASSWORD` — `/admin/login` credentials
- `DISCORD_REGISTRATION_WEBHOOK_URL` — fire-and-forget webhook for crew register/edit events
- `DISCORD_STORE_WEBHOOK_URL` — 매장 등록/수정 알림 전용. 미설정 시 `DISCORD_REGISTRATION_WEBHOOK_URL`로 fallback.
- `DISCORD_RECORD_WEBHOOK_URL` — (선택) 기록 인증 신청·각인 주문 신청 알림. 미설정 시 `DISCORD_REGISTRATION_WEBHOOK_URL`로 fallback — Vercel 에 새 env 추가 없이 동작.
- `GROBLE_PAYMENT_URL` — 키링 결제창 링크(상품 FWqHYD). 미설정이면 주문 버튼이 "결제 준비 중"으로 비활성. 커피챗 후원 상품 번호는 코드 상수(`SUPPORT_OPTIONS`)라 env 가 필요 없다(`GROBLE_SUPPORT_PAYMENT_URL` 은 더 이상 읽지 않음).
- `CREW_SESSION_SECRET` — **필수(32자 이상)**. 크루 PIN 세션 쿠키 HMAC 시크릿. 미설정이면 PIN 설정/로그인이 실패하고 `/crew/edit/[id]` 서버 렌더가 깨진다.
- `STORE_SESSION_SECRET` — 매장 PIN 세션 HMAC 시크릿. 미설정 시 `CREW_SESSION_SECRET` fallback.
- `NEXT_PUBLIC_NAVER_SITE_VERIFICATION` — (선택) 네이버 서치어드바이저 소유 확인 값(`<meta name="naver-site-verification">`의 content). 미설정이면 태그를 내지 않는다. 구글 확인 값은 `layout.tsx`에 고정.
- `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL` — used to build absolute URLs in Discord embeds and edit links

Server env reads in `src/lib/server/supabase.ts` defensively `.trim()` values — some past `.env` lines had stray whitespace around `=`.

## Architecture (big picture)

### Two Supabase clients, two data paths

- **Server (`src/lib/server/supabase.ts`)** — service-role client used only in Server Components and Server Actions. Bypasses RLS; required for approval queue and token-edit logic.
- **Client (`src/lib/supabase/client.ts`)** — anon-key client used by `src/lib/services/crew.service.ts` and the admin UI for browser-side queries and image uploads to Storage buckets (`crewLogos`, `crewActivePicture`).

Public pages (root `/`, `/map`, etc.) read crews through the **server** path. The legacy client-side `CrewService` singleton is still wired up for the admin pages and registration flow; do not delete it.

### Caching contract — `CREWS_CACHE_TAG`

`src/lib/server/crews.ts` wraps the public crew list in `unstable_cache(..., { revalidate: 60, tags: [CREWS_CACHE_TAG] })` and a per-render `cache()`. **Any server mutation that touches `crews`, `crew_locations`, `crew_activity_locations`, etc. must call `revalidateTag(CREWS_CACHE_TAG)` and the relevant `revalidatePath("/")`, `revalidatePath("/map")`, `revalidatePath("/crew/list")`.** See `src/app/actions/crew.ts` for the established pattern.

`STORES_CACHE_TAG`("stores"): 매장 도메인 전용. `stores`/`store_locations`/`store_photos`/`store_offers`/`store_confirm_codes` 관련 mutation 시 `revalidateTag(STORES_CACHE_TAG)` + `revalidatePath("/", "/map", "/store", "/sitemap.xml")` 호출.

**러너 환영 매장 · 런하우스 리그 앱 (2026-12-09 사장님 결정)**: 매장 등록은 이 웹(`public.stores`)에서만 받고, 런하우스 리그 앱(별도 저장소 runhouse-league)은 `is_visible AND league_listing` 매장과 켜진 `store_offers` 를 **읽기만** 한다.
- 혜택은 사장님 자유: 매장당 1~3개, 혜택마다 `title`(필수 40자) · `conditions`(선택 100자) · `label`(표시, 선택 12자 — 프리셋 「크루원 누구나」「러닝 인증」「크루 단체」 또는 직접). 최소 km · 인원 같은 구조화 칸과 앱의 러닝 기록 자동 확인은 **없다**. 규칙은 `src/lib/store/offers.ts` 한 곳(DB CHECK 와 같은 글자 수).
- 사용 확인은 매장 확인 번호 4자리뿐(직원이 크루원 폰에 누름). 해시는 `store_confirm_codes`(RLS·정책 없음·anon 권한 전부 회수)에만, `$2a$` bcrypt 로 저장(pgcrypto `crypt()` 로도 검증 가능). 수정용 PIN 과 같으면 거부한다.
- 쓰기: 등록은 `registerStore`(`src/app/actions/store.ts`) 한 요청 안에서 stores insert(+`league_listing`·`region_*`·혜택에서 만든 `verification_method`·`reward_description`) → 위치·사진 → 혜택 → 확인 번호, 실패하면 stores 삭제(CASCADE). 수정은 `updateStoreLeagueSettings`(`src/app/actions/storeLeague.ts`). 권한 헬퍼는 `src/lib/server/storeAuth.ts`(서명 관리자 · PIN 세션 · edit_token) — `"use server"` 파일에 권한 없는 export 를 두지 않는다.
- B 이후 stores SELECT 는 열 허용 목록이다. 공개 열(`league_listing`·`region_*`) GRANT 는 `migrations/2026-12-07-store-offers-for-league.sql` 에 있다 — **B 를 (다시) 돌리면 이 파일도 다시 돌린다.** `confirm_code_set_at` 은 공개하지 않는다.
- 공개 화면의 혜택은 `loadActiveOffersByStore()` 로 따로 읽어 `Store.offers` 에 붙인다(실패해도 매장 목록은 나온다). 혜택이 있으면 상세에서 옛 「인증 방법 · 혜택」 칸 대신 혜택 카드를 보여 준다.
- 등록 신청이 끝나면 `/store/register/done` 으로 보낸다. 새 매장은 승인 전(`is_visible=false`)이라 `/store/[id]` 가 404 이고, 숨긴 매장을 id 로 열어 주지 않는다.
- 매장 사장님 소개 `/store/start`(2026-12-22): 단독 정적 HTML `public/store-start/`(rewrite). 스크롤하면 3D 매장에서 앱 화면으로 이어진다. 이름 입력은 사장님 결정으로 뺐다(2026-12-23). 등록은 `/store/register` 로 보낸다. 서버 호출 · 저장 없음. 3D 그림이 커서 서비스 워커 사전 저장에서 뺐다(`globPublicPatterns`). `/store/intro` 는 그대로 둔다.
- 사장님 소개 · 체험 `/store/intro`(서버 호출 없음). 2026-12-11부터 폰 첫 화면은 앱 시안의 지도(핀 → 아래 카드 → 상세 → 혜택 사용 → 완료)이고 입력 칸은 없다. 매장 상세는 위에 매장 정보, 아래에 「혜택 · 지도」 탭 — 매장 정보 입력은 `/store/register` 에서만 한다. 앱 화면 조각은 `src/components/store/appPreview/` — 등록 양식의 「앱에서 이렇게 보여요」와 같이 쓴다. 숫자(크루 81곳 · 1,775명)는 2026.12.07 운영 조회값 고정.
- 등록 화면 「매장 위치」의 **네이버 지도 링크로 불러오기**: `lookupNaverPlaceAction`(`src/app/actions/naverPlace.ts`, IP 당 10분 20건) → `src/lib/server/naverPlace.ts`. 공식 API 가 없어 공개 장소 페이지 `m.place.naver.com/place/<id>/home` 의 `__APOLLO_STATE__` 에서 `PlaceDetailBase:<id>` 만 읽는다(비공식 — 네이버가 바꾸면 깨진다. 그때는 공유 글의 주소 줄을 지오코딩, 그래도 안 되면 수동 검색·핀). 붙여 넣은 URL 은 열지 않는다: naver.me 만 리다이렉트를 손으로(매 단계 네이버 호스트 확인) 따라가 장소 ID 를 찾고, 장소 페이지 주소는 서버가 만든다. 이름 · 연락처(가게 번호, 없으면 0507 안심번호) · 인스타그램(`homepages` 의 instagram.com 주소에서 아이디) · 영업시간(`newBusinessHours`)은 비었을 때만, `naver_map_url` 은 비었을 때만 깨끗한 `map.naver.com/p/entry/place/<id>` 로 채운다.
- **영업시간**은 글(`stores.business_hours`, ≤500자, 여러 줄)이다. 등록 화면은 요일마다 오픈 · 마감 · 휴무를 받아(`BusinessHoursEditor`) `src/lib/store/businessHours.ts` 의 `composeBusinessHours` 로 「월–목·일 17:00–24:00 / 금·토 17:00–다음 날 01:00 / 화 휴무」처럼 만든다. 마감이 오픈보다 이르면 다음 날, 24:00 은 자정. 매장 상세는 `whitespace-pre-wrap` 으로 줄바꿈을 보여 주고, 수정 화면은 `parseBusinessHours` 로 저장된 글을 요일별 초안으로 되읽는다 — 다시 만든 글이 저장된 글과 똑같을 때만 요일별 입력, 아니면 옛 글을 지우지 않게 여러 줄 칸 + 「요일별로 다시 적기」(한 줄 input 이면 줄바꿈이 사라진다).
- **매장 수정 화면** `/store/edit/[id]`(사장님) · `/admin/store/edit/[id]`(관리자)는 `StoreEditForm` 하나를 같이 쓴다(2026-12-12). 등록에서 받는 항목을 모두 고칠 수 있고, 탭 「기본 정보 · 위치 · 영업 · 연락 · 사진 · 혜택 · 번호 · 앱」으로 나눠 **탭마다 저장**한다. 탭 ↔ 서버 액션: 기본 정보 · 영업 · 연락 · 위치 → `updateStoreByToken`(주소·좌표가 바뀌면 사장님 수정은 `is_visible=false`), 사진 → `storeService.updateStore` → `updateStoreImages`(추가 사진 순서 `photo_order` 포함), 혜택 → `updateStoreLeagueSettings`(+ 혜택이 없을 때 옛 두 칸), 번호 · 앱 → `updateStoreLeagueSettings`(확인 번호 · 리그 앱 소개) + `setStorePin`(수정용 PIN, 사장님만 — `canChangePin`). 탭 패널은 처음 열 때 그리고 그 뒤로는 숨기기만 해서 저장 안 한 값 · 지도가 탭을 바꿔도 남는다. `updateStoreLeagueSettings` 는 저장 뒤 혜택(새 id 포함)을 `saved` 로 돌려준다 — 화면은 이걸로 다시 맞춰야 다음 저장에서 혜택이 중복으로 들어가지 않는다. 네이버 링크 불러오기 · 주소 검색은 등록과 같은 `StorePlaceLookup`. `/store/edit/[id]/layout.tsx` 가 네이버 지도 SDK 를 싣는다(없으면 수정 링크로 바로 들어왔을 때 지도가 안 뜬다).
- 지오코딩은 `maps.apigw.ntruss.com/map-geocode/v2/geocode`. 옛 `naveropenapi.apigw.ntruss.com` 은 지금 키로 401(구독 필요)이다. `/api/geocode` 는 요청을 받은 호스트와 Origin/Referer 호스트가 같으면 허용한다(env 만 보던 때 운영 www 요청이 403).
- 시·도 · 시·군·구 표기는 `src/lib/store/region.ts`(리그 앱 `crew_places` 와 같음). 매장 상세 지도는 매장 핀만(러너 위치 안 씀) + 네이버 지도 · 카카오맵 링크(`src/lib/store/mapLinks.ts`).

`RECORDS_CACHE_TAG`("records", `src/lib/server/records.ts`): 기록 각인 도메인. 승인·반려·기록장 공개 설정·주문 상태 변경 시 `revalidateTag(RECORDS_CACHE_TAG)` + `revalidatePath("/record", "/record/hall")` (`revalidateRecordsCache`, `src/app/actions/record.ts`).

### 기록 각인 (RECORD) — `/record/**`

- 티어(풀코스 넷 타임): SUB-3 < 3:00:00 · SINGLE ≤ 3:09:59 · SUB-4 ≤ 3:59:59 · SUB-5 ≤ 4:59:59. 규칙은 `src/lib/record/tier.ts` 한 곳이고, **서버가 항상 재판정**한다.
- `hall_of_fame_entries`/`record_orders`는 RLS 활성 + 정책 없음 → service role(`serverSupabase`) 전용. 기록증은 비공개 버킷 `recordCertificates`, 관리자만 signed URL 로 연다. anon 클라이언트로 이 테이블을 읽지 마세요.
- 본인 링크 `/record/r/<id>?token=<purchase_token>` — id·token 동시 일치(edit_token 패턴). 각인 문구는 승인된 DB 행에서 서버가 만든다(`buildEngraving`); 클라이언트 입력으로 문구를 받지 마세요.
- **1차는 비노출 개발 링크 운영**: noindex, sitemap·메뉴·`DesktopSidePanel`·홈에 진입점을 넣지 않는다. 홈 진입점은 검토 후 2차.
- 결제: Groble 결제창. `GROBLE_PAYMENT_URL`(결제창 링크, 상품 FWqHYD)에 `?ref=<record_orders.id>` 를 붙여 보내고, `POST /api/webhooks/groble` 이 `payment.completed`(HMAC `X-Groble-Signature`, 시크릿 `GROBLE_WEBHOOK_SECRET`)를 받아 `payment_status=paid`·`status=confirmed` 로 바꾼다. 멱등 키는 `groble_webhook_events`. 그로블은 계정당 웹훅 URL 이 하나라 이 엔드포인트가 허브이고, `GROBLE_FORWARD_URL`(커스텀햇 앱 웹훅)로 원문+서명 헤더를 그대로 전달한다(두 앱이 같은 시크릿 사용). 결제 후 이동 페이지 `/record/paid` 는 sessionStorage 로 주문을 잇는다.
- 상품은 아크릴 키링 1종(`keyring`), 배송비 포함 `RECORD_PRICE_KRW`=20,000원, 한정 `RECORD_LIMIT_QTY`=30(결제 완료 수로 계산). 배송지·이름·연락처는 우리 폼에서 받고(`record_orders.buyer_*`, `shipping_*`), 웹훅의 shipping 블록이 오면 덮어쓴다.
- NFC 공개 페이지 `/record/c/<cert_no>`: 토큰 없이 인증번호로 연다. 비공개 기록은 티어·기록만.
- 홈 팝업 `RecordPromoModal` 은 `NEXT_PUBLIC_RECORD_PROMO=on` 일 때만 마운트(1차 비노출 유지).
- 커피챗 후원 `/record/support`: 1,500 · 3,000 · 5,000원 중 선택(`SUPPORT_OPTIONS`, `src/lib/record/tier.ts`). 그로블 결제창은 상품당 가격이 하나라 잔마다 상품이 따로 있다(QS9tnF · k6PbFx · EkNZVv). 결제 링크는 `https://groble.im/payment/<상품>?ref=<record_supports.id>` 로 코드에서 만든다. 가격을 바꾸면 그로블 상품 가격도 같이 바꿔야 한다. 기록 링크(`?id&token`)로 들어오면 `record_supports.entry_id` 에 연결되고, 웹훅 `payment.completed` 가 `record_orders` 에서 못 찾으면 `record_supports` 를 paid 로 바꾼다 → 기록장에 SUPPORTER 배지. 결제 후 이동 `/record/support/thanks`(sessionStorage). 배송·개인정보 폼 없음.

### Approval queue + self-service edit tokens

- New crew registrations are force-set to `is_visible = false` server-side in `notifyCrewRegistration` (`src/app/actions/crew.ts`). They appear only after an admin flips visibility via `updateCrewVisibility`.
- Every crew has an `edit_token` (UUID; migration `migrations/2026-05-16-add-edit-token.sql`). The user-facing edit URL is `/crew/edit/<id>?token=<token>` — admin DMs the link via the crew's registered Instagram. `getCrewForEdit` / `updateCrewByToken` gate on token equality.
- If a token-edit changes coordinates or main address, `is_visible` is forced back to `false` to re-trigger admin review. Preserve this behavior — it's a deliberate anti-abuse rule, not incidental.

### Admin auth

Cookie-based, dead simple. `src/middleware.ts` gates `/admin/**` on `auth=true` cookie set by `/admin/login`. Do not bolt on RLS-based auth here without rewriting the middleware.

`auth=true` is unsigned (forgeable). `/admin/login` also issues an HMAC-signed `admin_sig` cookie (`src/lib/server/adminSession.ts`, key = `ADMIN_SESSION_SECRET`‖`CREW_SESSION_SECRET` + `ADMIN_PASSWORD`). Admin actions that touch PII — currently every record admin action in `src/app/actions/record.ts` — must check `isSignedAdmin()`, not just `auth`. Sessions from before this change must log in again to use `/admin/record`.

### Layout of `src/`

- `app/` — App Router. `app/actions/*` are Server Actions; `app/_components/` and `app/<route>/...` hold per-route components.
- `lib/server/*` — server-only data + caching layer (`import "server-only"`).
- `lib/services/*` — legacy client-side service singletons (still used by admin + registration).
- `lib/supabase/client.ts` — browser Supabase client.
- `lib/types/*` — domain types (`crew.ts`, `crewInsert.ts`, `event.ts`, `marathon.ts`, etc.).
- `lib/utils/*` — image compression, logger, etc. Image uploads run through `browser-image-compression` + WebP conversion before hitting Storage.
- `components/` — shared components grouped by feature (`crew/`, `map/`, `events/`, `ui/` for shadcn primitives, `design/cartographic.tsx` for design system primitives).
- `sw.ts` — Serwist service worker source, compiled to `public/sw.js` at build time (disabled in dev via `next.config.mjs`).

### Design system

`DESIGN.md` is the source of truth. Dark, near-black canvas, lime (`#C7FF00`) as a restrained accent (≤10% of any screen), JetBrains Mono for anything numeric/measured, hairline borders instead of card shadows. Tokens live in `src/app/globals.css` (`.dark`) and `tailwind.config.ts` (`cart.*` colors). Use the primitives in `src/components/design/cartographic.tsx` (`CartographicHeader`, `HairlineRow`, etc.) rather than re-rolling.

### Maps

Naver Maps is the only map provider (`@types/navermaps`). Geocoding API key is the `NEXT_PUBLIC_RUN_NAVER_CLIENT_*` pair. The map page (`/map`) was the original root and is rendered through `src/app/_components/MapPageClient.tsx`; the new landing page is at `/`.

## Conventions and gotchas

- **Don't reintroduce file-backed services.** A previous `FileCrewService` JSON-file path was removed; all crew data lives in Supabase (`결정.md`).
- **Icons:** use `lucide-react` only. `react-icons` was deliberately removed.
- **Page transitions:** `framer-motion`. Don't reach for the View Transitions API.
- **PWA:** the service worker only runs in production builds. Bumping the Serwist config or cache strategy in `src/sw.ts` requires a full `npm run build` to see effects.
- **Image upload:** logos cap at 2MB, compressed + converted to WebP before upload to `crewLogos`. Crew activity photos go to `crewActivePicture`.
- **매장 사진(`storePhotos`, `store.service.ts`)**: 원본은 30MB까지 받고, 2MB 검사는 **압축 뒤** 크기로 한다(폰 사진 3~15MB 를 원본 크기로 막으면 안 된다). iOS Safari 캔버스는 WebP 를 못 만들어 PNG 를 돌려주므로, 결과가 WebP 가 아니면 JPEG 로 다시 줄이고 확장자·contentType 도 실제 형식을 따른다. 사진은 브라우저 → Storage 로 바로 가서 Server Action 본문 한도와 상관없다.
- **Discord webhooks are fire-and-forget.** Never block a user flow on the webhook result — log and continue.
- **Korean copy in errors / Discord embeds** is intentional; keep the language consistent when editing those code paths.
- **`결정.md`** documents past architectural decisions. Read it before reversing one of them.
