-- migrations/2026-12-12-store-amenities.sql
-- =====================================================================
-- 2026-12-12 사장님 결정: 매장 등록 · 수정에서 「할인 없이 러너 환영만」을 고를 수 있게 하고,
-- 그때 크루가 쓸 수 있는 편의(러너 편의 칩)를 받는다.
-- =====================================================================
--
-- Why
--   할인을 넣으면 직원이 사장님께 여쭤야 하고, 할인율을 정하지 못해 등록을 미루는 사장님도 있다
--   (런하이 러닝크루 의견). 첫 등록 문턱을 낮추되, 지도가 평범한 카페 목록이 되지 않게 할인 대신
--   크루가 쓸 수 있는 편의(물 · 화장실 · 짐 보관 · 단체 자리 · 모임 장소 · 옷 갈아입을 곳 · 휴대폰 충전)를
--   남긴다. 규칙: 할인 혜택(store_offers) 1~3개 또는 편의 1개 이상 — 서버 액션이 확인한다.
--
-- 저장 모양
--   stores.amenities TEXT[] NOT NULL DEFAULT '{}' — src/lib/store/amenities.ts 의 key 만 넣는다
--   (water, restroom, bag_storage, group_seating, meetup_spot, changing, charging).
--   값 목록 CHECK 는 두지 않는다 — 칩을 더하거나 바꿀 때 SQL 없이 코드만 바꾸도록.
--   모르는 key 는 서버가 쓰기 전에 거르고, 화면은 보여 주지 않는다. 개수만 DB 가 막는다(최대 10).
--
-- 호환 (추가만 한다)
--   - 기존 행은 빈 배열 '{}' — 지금 운영 중인 웹 · 리그 앱 읽기는 이 열을 모르므로 그대로 동작한다.
--   - 새 웹 코드는 이 열을 「따로」 읽고(실패하면 빈 값) 매장 목록 쿼리에는 넣지 않는다 → 열이 없어도
--     공개 매장 목록 · 상세는 깨지지 않는다. 다만 **편의를 고른 매장 등록 · 저장은 열이 있어야 된다.**
--   - 혜택(store_offers) · 확인 번호 · league_listing 열은 바꾸지 않는다.
--     리그 앱 소개(league_listing)는 2026-12-13부터 「켜 둔 할인 혜택 또는 러너 편의」가 있으면 켤 수 있다
--     (할인 없는 매장도 소개하고 앱이 필터로 나눈다 — 규칙은 웹 서버 코드에 있고 이 SQL 과는 상관없다).
--
-- 권한
--   B(2026-12-08-rls-lockdown-B-after-deploy) 이후 stores SELECT 는 「열 허용 목록」이다.
--   새 열은 GRANT 해야 anon/authenticated 가 읽는다(공개 정보 — 공개 매장의 편의 칩).
--   ⚠️ A · B 를 다시 돌리거나 B 의 ROLLBACK 을 돌리면 테이블 단위 REVOKE 가 이 열 GRANT 를 지운다
--      → 2026-12-07-store-offers-for-league.sql 과 **이 파일도 다시 돌린다**(둘 다 멱등). 확인 쿼리 ② 로 본다.
--   쓰기는 서버 액션(service role)만 한다 — anon INSERT/UPDATE 열 목록에 넣지 않는다.
--
-- 적용 순서 (사람이 SQL Editor 에서 실행 — 각 단계 뒤 확인 쿼리로 조회해 본다. "Success" 만으로 판단하지 않는다)
--   1. **이 파일** (멱등 — 두 번 실행해도 같다)
--   2. 이 기능(feat: 할인 없이 러너 환영 + 편의 칩) 운영 배포
--   ⚠️ 2 를 1 보다 먼저 하면: 공개 화면은 동작하지만(편의 칩이 안 보일 뿐), 「할인 없이」 등록과
--      편의를 고른 수정 저장이 실패한다.
--
-- 롤백: 파일 끝 ROLLBACK 블록.
-- =====================================================================

set search_path = public;

BEGIN;

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS amenities TEXT[] NOT NULL DEFAULT '{}'::text[];

COMMENT ON COLUMN public.stores.amenities IS
  '러너 편의 칩 key 목록(src/lib/store/amenities.ts). 할인 혜택 0개 매장은 1개 이상(서버 규칙). 공개 열.';

ALTER TABLE public.stores DROP CONSTRAINT IF EXISTS stores_amenities_count_ck;
ALTER TABLE public.stores ADD CONSTRAINT stores_amenities_count_ck
  CHECK (cardinality(amenities) <= 10);

-- 공개 열 SELECT (B 의 열 허용 목록 규칙)
GRANT SELECT (amenities) ON public.stores TO anon, authenticated;

COMMIT;

-- PostgREST 가 새 열을 바로 보게
NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- 확인 쿼리 (적용 뒤 조회로 확인 — 기대값을 주석에 적었다)
-- =====================================================================
-- ① 열 · 기본값
-- SELECT column_name, data_type, column_default, is_nullable FROM information_schema.columns
--  WHERE table_schema='public' AND table_name='stores' AND column_name='amenities';
--  -- 1행: ARRAY, '{}'::text[], NO
-- ② anon 권한
-- SELECT has_column_privilege('anon','public.stores','amenities','SELECT')        AS amenities_sel, -- true
--        has_column_privilege('anon','public.stores','league_listing','SELECT')   AS listing_sel;   -- true (2026-12-07 GRANT 가 살아 있는지)
-- ③ 기존 매장: 개수 그대로, 모두 빈 배열
-- SELECT count(*), count(*) FILTER (WHERE cardinality(amenities) = 0) FROM public.stores;           -- 두 값이 같다

-- =====================================================================
-- ROLLBACK (웹을 이 기능 이전 버전으로 되돌린 뒤 실행):
--   BEGIN;
--   ALTER TABLE public.stores DROP CONSTRAINT IF EXISTS stores_amenities_count_ck;
--   ALTER TABLE public.stores DROP COLUMN IF EXISTS amenities;
--   COMMIT;
--   NOTIFY pgrst, 'reload schema';
--   ⚠️ 고른 편의 칩이 사라진다. 할인 없이 등록한 매장의 옛 두 칸(verification_method ·
--      reward_description)에는 서버가 만든 「할인 없이 러너를 반겨요 / 러너 편의: …」 문장이 남는다.
-- =====================================================================
