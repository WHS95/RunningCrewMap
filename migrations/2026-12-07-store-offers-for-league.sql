-- migrations/2026-12-07-store-offers-for-league.sql
-- =====================================================================
-- 2026-12-07 (2026-12-09 사장님 결정 반영): 「러너를 반기는 매장」 혜택 · 매장 확인 번호 · 리그 앱 소개
-- =====================================================================
--
-- Why
--   런하우스 리그 앱(별도 저장소 runhouse-league)에 「러너를 반기는 매장」을 넣는다.
--   매장 등록은 이 웹(runhouse.club, public.stores) 한 곳에서만 받고, 앱은 승인된 매장을 **읽기만** 한다.
--   - 혜택은 사장님이 자유롭게 정한다(매장당 1~3개). 혜택마다
--       title(혜택 문구, 필수 40자) · conditions(조건, 선택 100자) · label(표시, 선택 12자)
--     표시는 「크루원 누구나」「러닝 인증」「크루 단체」 중 고르거나 직접 적는다(값 검사는 글자 수만).
--     최소 km · 최소 인원 같은 구조화 칸은 두지 않는다 — 러닝 인증 여부는 사장님이 매장에서 본다.
--   - 사용 확인: 크루원이 앱에서 혜택을 열고, 직원이 그 폰에 「매장 확인 번호」 4자리를 누른다.
--     (수정용 PIN 과 다른 번호. 평문은 어디에도 저장하지 않는다.)
--   - 앱은 러너 위치를 서버로 보내지 않고 크루 활동 지역(시·도 + 시·군·구)으로 매장을 맞춘다
--     → stores.region_sido · region_sigungu (league.crew_places 와 같은 표기: 서울/경기…, 마포구/성남시…)
--   - 기존 웹 화면은 stores.verification_method · reward_description 을 그대로 보여 준다.
--     두 칸은 지우지 않고, 혜택이 있는 매장은 서버가 혜택에서 문장을 만들어 다시 채운다(src/lib/store/offers.ts).
--
-- 보안 모델 (2026-12-08 RLS 잠금 A/B 와 같은 규칙)
--   - store_offers: RLS + 공개 SELECT 정책 「매장 is_visible AND 혜택 is_active」. anon/authenticated 는
--     SELECT 권한만, 쓰기는 service role(서버 액션)만.
--   - 확인 번호 해시는 stores 가 아니라 **별도 표 store_confirm_codes** 에 둔다. RLS 켜고 정책 없음 +
--     anon/authenticated 권한 전부 회수. stores 에는 정한 시각(confirm_code_set_at)만 두고, 이 열도
--     공개 GRANT 하지 않는다(B 이후 stores SELECT 는 「열 허용 목록」이라 GRANT 안 한 열은 자동으로 막힌다).
--   - 해시는 bcrypt(cost 12). 서버가 `$2a$` 표기로 저장한다 — pgcrypto crypt() 로도 검증할 수 있게.
--   - 공개 열 league_listing · region_sido · region_sigungu 는 이 파일에서 GRANT SELECT 한다.
--     ⚠️ B 는 `REVOKE ALL ON public.stores` 뒤 고정된 열 목록만 다시 GRANT 한다. 그래서
--        **이 파일을 B 보다 먼저 돌리거나, 이 파일 뒤에 B 를 다시 돌리면 이 GRANT 가 지워진다**
--        → 리그 앱이 league_listing · region_* 를 고르는 순간 permission denied.
--        B 를 (다시) 돌렸으면 이 파일도 다시 돌린다(멱등). 확인 쿼리 ③ 으로 본다.
--        A(테이블 단위 SELECT/INSERT/UPDATE 회수)를 다시 돌리거나 B 의 ROLLBACK 을 돌린 뒤에도 같다.
--   - 새 열(league_listing · confirm_code_set_at · region_*)은 A 의 anon INSERT/UPDATE 열 목록에 없다
--     → B 전에도 브라우저(anon)는 이 열을 쓸 수 없고, 쓰기는 서버 액션(service role)만 한다.
--
-- 적용 순서 (사람이 SQL Editor 에서 실행 — 각 단계 뒤 확인 쿼리로 조회해 본다. "Success" 만으로 판단하지 않는다)
--   1. 2026-12-08-rls-lockdown-A-now.sql            (이미 했으면 건너뜀)
--   2. RunningCrewMap PR #46(fix/public-rls-lockdown) 운영 배포
--   3. 2026-12-08-rls-lockdown-B-after-deploy.sql
--   4. **이 파일** (멱등 — 두 번 실행해도 같다)
--   5. 이 기능(feat/store-partner) 운영 배포
--   ⚠️ 5 를 4 보다 먼저 하면 안 된다: 새 등록 코드는 stores insert 에 league_listing · region_* 를 넣고
--      store_offers · store_confirm_codes 에 쓴다 → 열·표가 없으면 매장 등록이 통째로 실패한다.
--   (A → 이 파일 → 배포 순으로 B 없이 먼저 해도 동작은 한다. 그 경우 나중에 B 를 돌린 뒤 이 파일을 다시 돌린다.)
--
-- 호환
--   - 열 추가는 모두 기본값이 있거나 NULL 허용 → 기존 INSERT/SELECT 그대로 동작.
--   - 기존 정책·열은 건드리지 않는다. 기존 매장 데이터는 region_* 채우기 외에는 바꾸지 않는다
--     (league_listing 은 기존 매장 모두 false — 동의한 적 없음).
--
-- 롤백: 파일 끝 ROLLBACK 블록.
-- =====================================================================

set search_path = public;

BEGIN;

-- 1. stores 에 열 추가 (추가만) ---------------------------------------
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS league_listing      BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS confirm_code_set_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS region_sido         TEXT,
  ADD COLUMN IF NOT EXISTS region_sigungu      TEXT;

COMMENT ON COLUMN public.stores.league_listing IS
  '런하우스 리그 앱 소개 동의. 앱은 is_visible AND league_listing 인 매장만 보여 준다.';
COMMENT ON COLUMN public.stores.confirm_code_set_at IS
  '매장 확인 번호를 마지막으로 정한 시각(비공개 열). 해시는 store_confirm_codes 에 따로 둔다.';
COMMENT ON COLUMN public.stores.region_sido IS
  '주소에서 서버가 채운 시·도(짧은 이름: 서울, 경기, 강원 …). league.crew_places.sido 와 같은 표기.';
COMMENT ON COLUMN public.stores.region_sigungu IS
  '주소에서 서버가 채운 시·군·구 한 단계(마포구, 성남시, 세종시 …). league.crew_places.sigungu 와 같은 표기.';

CREATE INDEX IF NOT EXISTS idx_stores_league_region
  ON public.stores (region_sido, region_sigungu)
  WHERE is_visible AND league_listing;

-- 새 공개 열 SELECT (B 의 열 허용 목록 규칙). confirm_code_set_at 은 GRANT 하지 않는다.
GRANT SELECT (league_listing, region_sido, region_sigungu) ON public.stores TO anon, authenticated;

-- 2. store_offers (1:N, 매장당 최대 3개) ------------------------------
CREATE TABLE IF NOT EXISTS public.store_offers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id    UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  label       TEXT,                      -- 표시(선택, 12자): 「크루원 누구나」「러닝 인증」「크루 단체」 또는 직접 적은 글
  title       TEXT NOT NULL,             -- 혜택 문구(필수, 40자)
  conditions  TEXT,                      -- 조건(선택, 100자)
  is_active   BOOLEAN NOT NULL DEFAULT true,
  sort        SMALLINT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- CHECK 는 drop-if-exists → add 로 멱등. 글자 수는 src/lib/store/offers.ts 와 같다(char_length = 코드 포인트).
ALTER TABLE public.store_offers DROP CONSTRAINT IF EXISTS store_offers_title_ck;
ALTER TABLE public.store_offers ADD CONSTRAINT store_offers_title_ck
  CHECK (char_length(btrim(title)) BETWEEN 1 AND 40);

ALTER TABLE public.store_offers DROP CONSTRAINT IF EXISTS store_offers_conditions_ck;
ALTER TABLE public.store_offers ADD CONSTRAINT store_offers_conditions_ck
  CHECK (conditions IS NULL OR char_length(conditions) <= 100);

ALTER TABLE public.store_offers DROP CONSTRAINT IF EXISTS store_offers_label_ck;
ALTER TABLE public.store_offers ADD CONSTRAINT store_offers_label_ck
  CHECK (label IS NULL OR char_length(btrim(label)) BETWEEN 1 AND 12);

CREATE INDEX IF NOT EXISTS idx_store_offers_store
  ON public.store_offers (store_id, sort);

-- 매장당 최대 3개 — 화면·서버 액션이 막더라도 DB 가 다시 막는다.
CREATE OR REPLACE FUNCTION public.store_offers_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (SELECT count(*) FROM public.store_offers WHERE store_id = NEW.store_id) >= 3 THEN
    RAISE EXCEPTION '매장 혜택은 3개까지 넣을 수 있어요' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_store_offers_limit ON public.store_offers;
CREATE TRIGGER trg_store_offers_limit
  BEFORE INSERT ON public.store_offers
  FOR EACH ROW EXECUTE FUNCTION public.store_offers_limit();

ALTER TABLE public.store_offers ENABLE ROW LEVEL SECURITY;

-- 공개 SELECT: 매장이 승인(is_visible)되었고 혜택이 켜진(is_active) 것만. (CREATE POLICY IF NOT EXISTS 는 없다)
DROP POLICY IF EXISTS "store_offers select public" ON public.store_offers;
CREATE POLICY "store_offers select public"
  ON public.store_offers FOR SELECT
  TO anon, authenticated
  USING (
    is_active
    AND EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = store_offers.store_id AND s.is_visible
    )
  );

-- 권한: Supabase 기본 권한(새 표에 anon ALL)을 걷어 내고 SELECT 만. 쓰기는 service role 만.
REVOKE ALL ON TABLE public.store_offers FROM anon, authenticated;
GRANT SELECT ON TABLE public.store_offers TO anon, authenticated;
GRANT ALL ON TABLE public.store_offers TO service_role;

-- 3. store_confirm_codes (1:1, 비공개) --------------------------------
CREATE TABLE IF NOT EXISTS public.store_confirm_codes (
  store_id   UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,              -- bcrypt(cost 12, `$2a$`). 평문은 어디에도 저장하지 않는다.
  set_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.store_confirm_codes ENABLE ROW LEVEL SECURITY;
-- 정책 없음 = anon/authenticated 는 RLS 로 0행. 권한도 전부 회수(열 단위 REVOKE 가 안 먹는 문제 회피).
REVOKE ALL ON TABLE public.store_confirm_codes FROM anon, authenticated;
GRANT ALL ON TABLE public.store_confirm_codes TO service_role;

-- 4. 기존 매장 region 채우기 (region_sido 가 비어 있는 행만 — 다시 실행해도 같은 결과) ----
--    규칙은 src/lib/store/region.ts 와 같다. 못 알아보는 주소는 NULL 로 남기고, 서버가 다음 저장 때 다시 채운다.
WITH parsed AS (
  SELECT
    l.store_id,
    split_part(btrim(l.main_address), ' ', 1) AS t1,
    split_part(btrim(l.main_address), ' ', 2) AS t2
  FROM public.store_locations l
),
mapped AS (
  SELECT
    store_id,
    t2,
    CASE t1
      WHEN '서울' THEN '서울' WHEN '서울시' THEN '서울' WHEN '서울특별시' THEN '서울'
      WHEN '부산' THEN '부산' WHEN '부산시' THEN '부산' WHEN '부산광역시' THEN '부산'
      WHEN '대구' THEN '대구' WHEN '대구시' THEN '대구' WHEN '대구광역시' THEN '대구'
      WHEN '인천' THEN '인천' WHEN '인천시' THEN '인천' WHEN '인천광역시' THEN '인천'
      WHEN '광주' THEN '광주' WHEN '광주시' THEN '광주' WHEN '광주광역시' THEN '광주'
      WHEN '대전' THEN '대전' WHEN '대전시' THEN '대전' WHEN '대전광역시' THEN '대전'
      WHEN '울산' THEN '울산' WHEN '울산시' THEN '울산' WHEN '울산광역시' THEN '울산'
      WHEN '세종' THEN '세종' WHEN '세종시' THEN '세종' WHEN '세종특별자치시' THEN '세종'
      WHEN '경기' THEN '경기' WHEN '경기도' THEN '경기'
      WHEN '강원' THEN '강원' WHEN '강원도' THEN '강원' WHEN '강원특별자치도' THEN '강원'
      WHEN '충북' THEN '충북' WHEN '충청북도' THEN '충북'
      WHEN '충남' THEN '충남' WHEN '충청남도' THEN '충남'
      WHEN '전북' THEN '전북' WHEN '전라북도' THEN '전북' WHEN '전북특별자치도' THEN '전북'
      WHEN '전남' THEN '전남' WHEN '전라남도' THEN '전남'
      WHEN '경북' THEN '경북' WHEN '경상북도' THEN '경북'
      WHEN '경남' THEN '경남' WHEN '경상남도' THEN '경남'
      WHEN '제주' THEN '제주' WHEN '제주도' THEN '제주' WHEN '제주특별자치도' THEN '제주'
    END AS sido
  FROM parsed
)
UPDATE public.stores s
SET
  region_sido = m.sido,
  region_sigungu = CASE
    WHEN m.sido = '세종' THEN '세종시'
    -- "성남시분당구"처럼 붙여 쓴 경우 앞의 시까지만
    WHEN m.t2 ~ '^[가-힣]+[시군구]$' THEN regexp_replace(m.t2, '^([가-힣]+?시)[가-힣]+구$', '\1')
    ELSE NULL
  END
FROM mapped m
WHERE m.store_id = s.id
  AND m.sido IS NOT NULL
  AND s.region_sido IS NULL;

COMMIT;

-- PostgREST 가 새 표·열을 바로 보게 (앱·웹 모두 REST 로 읽는다)
NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- 확인 쿼리 (적용 뒤 조회로 확인 — 기대값을 주석에 적었다)
-- =====================================================================
-- ① 새 열 4개
-- SELECT column_name FROM information_schema.columns
--  WHERE table_schema='public' AND table_name='stores'
--    AND column_name IN ('league_listing','confirm_code_set_at','region_sido','region_sigungu');   -- 4행
-- ② 새 표 2개 + RLS 켜짐 + 정책(store_offers SELECT 1개, store_confirm_codes 0개)
-- SELECT relname, relrowsecurity FROM pg_class
--  WHERE relnamespace='public'::regnamespace AND relname IN ('store_offers','store_confirm_codes');  -- 둘 다 true
-- SELECT tablename, policyname, cmd FROM pg_policies
--  WHERE schemaname='public' AND tablename IN ('store_offers','store_confirm_codes');               -- 1행
-- ③ anon 권한 (B 이후 기준)
-- SELECT has_column_privilege('anon','public.stores','league_listing','SELECT')      AS listing,    -- true
--        has_column_privilege('anon','public.stores','region_sigungu','SELECT')      AS region,     -- true
--        has_column_privilege('anon','public.stores','confirm_code_set_at','SELECT') AS set_at,     -- false (B 이후)
--        has_table_privilege('anon','public.store_offers','SELECT')                  AS offers_sel, -- true
--        has_table_privilege('anon','public.store_offers','INSERT')                  AS offers_ins, -- false
--        has_table_privilege('anon','public.store_confirm_codes','SELECT')           AS codes_sel;  -- false
-- ④ 기존 매장: 개수 그대로, 앱 소개는 모두 false, region 은 주소에서 채워짐
-- SELECT name, is_visible, league_listing, region_sido, region_sigungu FROM public.stores ORDER BY created_at;

-- =====================================================================
-- ROLLBACK (웹을 이 기능 이전 버전으로 되돌린 뒤 실행):
--   BEGIN;
--   DROP TABLE IF EXISTS public.store_confirm_codes;
--   DROP TRIGGER IF EXISTS trg_store_offers_limit ON public.store_offers;
--   DROP TABLE IF EXISTS public.store_offers;
--   DROP FUNCTION IF EXISTS public.store_offers_limit();
--   DROP INDEX IF EXISTS public.idx_stores_league_region;
--   ALTER TABLE public.stores
--     DROP COLUMN IF EXISTS region_sigungu,
--     DROP COLUMN IF EXISTS region_sido,
--     DROP COLUMN IF EXISTS confirm_code_set_at,
--     DROP COLUMN IF EXISTS league_listing;
--   COMMIT;
--   NOTIFY pgrst, 'reload schema';
--   ⚠️ 혜택 · 확인 번호 · 앱 소개 동의 데이터가 함께 사라진다. verification_method · reward_description 은 남는다.
-- =====================================================================
