-- migrations/2026-12-08-rls-lockdown-B-after-deploy.sql
-- =====================================================================
-- 2026-12-08: public 스키마 잠금 2단계 — 새 코드(fix/public-rls-lockdown) 운영 배포 "뒤"에 실행.
-- =====================================================================
--
-- Why
--   A 파일 머리말의 구멍 목록 참고. 요약하면 anon 키(브라우저에 공개)로
--   crews·자식 표·stores 계열의 모든 행을 읽고(edit_token·pin_hash 포함) 고치고 지울 수 있다.
--   새 코드는 브라우저의 모든 쓰기를 서버 액션(service role)으로 옮겼고,
--   브라우저 읽기는 공개 열만 명시해서 고른다(별표 select 제거). 그래서 이제 잠글 수 있다.
--
-- 이 파일이 하는 일
--   1. crews + 자식 표 7개 RLS 켜기.
--   2. anon/authenticated 는 "공개된(is_visible) 크루/매장"의 SELECT 만:
--        crews                       USING (is_visible)
--        crew_* 자식(사진·위치 등)    USING (부모 crews 가 is_visible)
--        stores                      USING (is_visible)
--        store_locations/photos      USING (부모 stores 가 is_visible)
--      근거: 브라우저가 읽는 곳은 지도·목록·상세·인증 페이지(crewService.getCrews/getCrew/
--      getCrewDetail/getCrewCount) — 모두 is_visible 크루만 쓴다. 숨김 크루/매장을 보는
--      관리자 화면은 새 코드에서 서버 액션(listAdminCrews · listStoresAdmin)으로 옮겼다.
--      다른 앱 런하우스/custom 의 /api/crews/search 는 anon 키로
--      crews(id, name, logo_image_url, instagram) 을 is_visible=true 조건으로만 읽는다 → 그대로 동작.
--      crew_edit_requests 는 SELECT 정책도 두지 않는다(아무도 안 씀, A 에서 권한 회수).
--   3. stores 계열의 anon INSERT/UPDATE/DELETE 정책 삭제.
--   4. 테이블 권한: anon/authenticated 에서 전부 회수 후
--        - 자식 표: SELECT 만 다시 GRANT (민감 열 없음)
--        - crews/stores: 민감 열(edit_token · pin_hash · pin_set_at · failed_pin_attempts ·
--          pin_locked_until)을 뺀 열만 SELECT GRANT.
--      열 단위 REVOKE 는 테이블 권한이 남아 있으면 효과가 없다 → 반드시 테이블 회수 후 열 GRANT.
--   5. 쓰기는 service_role 만(RLS 우회). service_role 권한은 건드리지 않고 GRANT ALL 로 보장.
--
--   ⚠️ 이후 규칙: crews·stores 의 SELECT 는 이제 "열 허용 목록"이다. 브라우저나 다른 앱(custom)이
--      읽어야 하는 공개 열을 새로 추가하면 같은 마이그레이션에서 `GRANT SELECT (새 열) ON … TO anon,
--      authenticated` 를 함께 해야 한다(안 하면 그 열을 고르는 요청이 permission denied).
--      민감한 새 열은 GRANT 하지 않으면 자동으로 막힌다. 새 표는 Supabase 기본 권한(anon 에 ALL)이
--      붙으므로 RLS 를 켜고 필요한 권한만 남긴다.
--
--   PIN/edit_token 회전은 이 파일에 넣지 않는다 — 크루장·사장님 링크/로그인에 영향이 있어
--   사장님 결정 사항(docs/architecture 01-domain/business-rules.md 참고).
--
-- 적용 순서 (사람이 SQL Editor 에서 실행)
--   1. A 파일 (이미 했으면 건너뜀)
--   2. RunningCrewMap 새 코드 운영 배포 + Vercel Preview/Development 에도
--      SUPABASE_SERVICE_ROLE_KEY 가 있는지 확인(없으면 서버가 anon 으로 떨어져 등록·수정이 막힌다)
--   3. 이 파일(B). 멱등이라 두 번 실행해도 된다.
--   4. 아래 확인 쿼리 + runhouse.club 지도/크루 상세/매장 상세 열어 보기 + custom 크루 검색.
--
-- ⚠️ 테이블 단위 REVOKE 는 열 GRANT 까지 지운다 → B 를 다시 실행하거나 롤백했다면, stores 에 새 공개 열
--    GRANT 를 하는 뒤 마이그레이션(예: 2026-12-07 store-offers)도 다시 실행한다.
--    request_throttle · throttle_hit(A)은 이 파일이 건드리지 않는다.
--
-- 영향: 옛 번들(캐시된 PWA·열린 탭)에서의 크루/매장 등록·관리자 수정은 B 이후 실패한다
--       (실패하며 닫히는 쪽 — 데이터는 안전). 새로고침하면 새 코드로 된다.
--
-- 롤백: 파일 끝 ROLLBACK 블록(구멍을 다시 연다).
-- =====================================================================

set search_path = public;

BEGIN;

-- 1. RLS 켜기
ALTER TABLE public.crews                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_locations           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_age_ranges          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_activity_days       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_activity_locations  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_join_methods        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_photos              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_edit_requests       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_accounts            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stores                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_locations          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_photos             ENABLE ROW LEVEL SECURITY;

-- 2. stores 계열: 열려 있던 쓰기 정책 삭제 + SELECT 를 공개 행으로 좁힘
DROP POLICY IF EXISTS "stores insert public"          ON public.stores;
DROP POLICY IF EXISTS "stores update public"          ON public.stores;
DROP POLICY IF EXISTS "stores delete public"          ON public.stores;
DROP POLICY IF EXISTS "store_locations insert public" ON public.store_locations;
DROP POLICY IF EXISTS "store_locations update public" ON public.store_locations;
DROP POLICY IF EXISTS "store_locations delete public" ON public.store_locations;
DROP POLICY IF EXISTS "store_photos insert public"    ON public.store_photos;
DROP POLICY IF EXISTS "store_photos update public"    ON public.store_photos;
DROP POLICY IF EXISTS "store_photos delete public"    ON public.store_photos;

DROP POLICY IF EXISTS "stores select public" ON public.stores;
CREATE POLICY "stores select public"
  ON public.stores FOR SELECT TO anon, authenticated
  USING (is_visible);

DROP POLICY IF EXISTS "store_locations select public" ON public.store_locations;
CREATE POLICY "store_locations select public"
  ON public.store_locations FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.is_visible));

DROP POLICY IF EXISTS "store_photos select public" ON public.store_photos;
CREATE POLICY "store_photos select public"
  ON public.store_photos FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.is_visible));

-- 3. crews 계열: 공개 크루만 SELECT
DROP POLICY IF EXISTS "crews select public" ON public.crews;
CREATE POLICY "crews select public"
  ON public.crews FOR SELECT TO anon, authenticated
  USING (is_visible);

DROP POLICY IF EXISTS "crew_locations select public" ON public.crew_locations;
CREATE POLICY "crew_locations select public"
  ON public.crew_locations FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.crews c WHERE c.id = crew_id AND c.is_visible));

DROP POLICY IF EXISTS "crew_age_ranges select public" ON public.crew_age_ranges;
CREATE POLICY "crew_age_ranges select public"
  ON public.crew_age_ranges FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.crews c WHERE c.id = crew_id AND c.is_visible));

DROP POLICY IF EXISTS "crew_activity_days select public" ON public.crew_activity_days;
CREATE POLICY "crew_activity_days select public"
  ON public.crew_activity_days FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.crews c WHERE c.id = crew_id AND c.is_visible));

DROP POLICY IF EXISTS "crew_activity_locations select public" ON public.crew_activity_locations;
CREATE POLICY "crew_activity_locations select public"
  ON public.crew_activity_locations FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.crews c WHERE c.id = crew_id AND c.is_visible));

DROP POLICY IF EXISTS "crew_join_methods select public" ON public.crew_join_methods;
CREATE POLICY "crew_join_methods select public"
  ON public.crew_join_methods FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.crews c WHERE c.id = crew_id AND c.is_visible));

DROP POLICY IF EXISTS "crew_photos select public" ON public.crew_photos;
CREATE POLICY "crew_photos select public"
  ON public.crew_photos FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.crews c WHERE c.id = crew_id AND c.is_visible));

-- 4. 테이블 권한: anon/authenticated 전부 회수 → 필요한 SELECT 만 다시
REVOKE ALL ON TABLE
  public.crews, public.crew_locations, public.crew_age_ranges, public.crew_activity_days,
  public.crew_activity_locations, public.crew_join_methods, public.crew_photos,
  public.crew_edit_requests, public.crew_accounts,
  public.stores, public.store_locations, public.store_photos
FROM anon, authenticated;

GRANT SELECT ON TABLE
  public.crew_locations, public.crew_age_ranges, public.crew_activity_days,
  public.crew_activity_locations, public.crew_join_methods, public.crew_photos,
  public.store_locations, public.store_photos
TO anon, authenticated;

GRANT SELECT (
  id, name, description, instagram, logo_image_url, logo_thumb_url,
  founded_date, is_visible, created_at, updated_at
) ON public.crews TO anon, authenticated;

GRANT SELECT (
  id, name, category, description, verification_method, reward_description,
  owner_message, business_hours, contact, instagram, naver_map_url,
  event_post_url, main_image_url, is_visible, created_at, updated_at,
  logo_url, logo_thumb_url
) ON public.stores TO anon, authenticated;

-- 5. 쓰기는 service_role 만 (RLS 우회 역할)
GRANT ALL ON TABLE
  public.crews, public.crew_locations, public.crew_age_ranges, public.crew_activity_days,
  public.crew_activity_locations, public.crew_join_methods, public.crew_photos,
  public.crew_edit_requests, public.crew_accounts,
  public.stores, public.store_locations, public.store_photos
TO service_role;

COMMIT;

notify pgrst, 'reload schema';

-- =====================================================================
-- 확인 쿼리
--
-- (1) RLS: 12개 모두 true
-- select relname, relrowsecurity from pg_class
-- where relnamespace = 'public'::regnamespace and relkind = 'r'
--   and (relname like 'crew%' or relname like 'store%') order by 1;
--
-- (2) anon/authenticated 의 쓰기 권한: 0행이어야 한다
-- select r.rolname, t.relname, p.priv
-- from (values ('anon'), ('authenticated')) r(rolname)
-- cross join (select relname from pg_class where relnamespace = 'public'::regnamespace
--             and relkind = 'r' and (relname like 'crew%' or relname like 'store%')) t
-- cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(priv)
-- where has_table_privilege(r.rolname, 'public.' || t.relname, p.priv)
--    or exists (select 1 from information_schema.column_privileges cp
--               where cp.table_schema = 'public' and cp.table_name = t.relname
--                 and cp.grantee = r.rolname and cp.privilege_type = p.priv);
--
-- (3) 민감 열 SELECT: 0행이어야 한다
-- select r.rolname, t.tbl, c.col
-- from (values ('anon'), ('authenticated')) r(rolname)
-- cross join (values ('public.crews'), ('public.stores')) t(tbl)
-- cross join (values ('edit_token'), ('pin_hash'), ('pin_set_at'),
--                    ('failed_pin_attempts'), ('pin_locked_until')) c(col)
-- where has_column_privilege(r.rolname, t.tbl, c.col, 'SELECT');
--
-- (4) 정책: anon/authenticated 대상은 SELECT 만 있어야 한다
-- select tablename, policyname, cmd, roles, qual from pg_policies
-- where schemaname = 'public' and (tablename like 'crew%' or tablename like 'store%')
-- order by 1, 2;
--
-- (5) 공개 열 SELECT 는 된다(true)
-- select has_column_privilege('anon', 'public.crews', 'name', 'SELECT'),
--        has_column_privilege('anon', 'public.crews', 'is_visible', 'SELECT'),
--        has_table_privilege('anon', 'public.crew_photos', 'SELECT');
--
-- (6) 개수 — 공개 크루 수가 지도와 같은지(값이 아니라 개수만):
-- set local role anon; select count(*) from public.crews; reset role;
-- =====================================================================
-- ROLLBACK — "A 직후 상태"로 되돌린다 (배포 실패로 지도가 안 뜰 때 같은 긴급 상황에서만).
--   2026-12-09 검토 6번: 예전 롤백은 stores 에 테이블 단위 SELECT 를 되돌려 pin_hash 가 다시
--   열렸다. 이제 A 와 같은 열 단위 GRANT 로 되돌린다 — 옛 코드(main)는 그대로 동작하고,
--   stores 민감 열은 계속 못 읽고, crews · stores 민감 열은 계속 못 고친다.
--   (A 상태라 crews 는 select("*") 때문에 테이블 SELECT 가 필요하다 — crews 민감 열 "읽기"는 다시 열린다)
--   아래 ROLLBACK-BEGIN ~ ROLLBACK-END 사이 줄에서 맨 앞 "-- " 를 지우고 실행한다.
--   롤백 뒤 2026-12-07(store-offers) 등 stores 에 열 GRANT 를 하는 마이그레이션을 했다면 그것도 다시 실행한다.
-- ROLLBACK-BEGIN
-- BEGIN;
-- ALTER TABLE public.crews                   DISABLE ROW LEVEL SECURITY;
-- ALTER TABLE public.crew_locations          DISABLE ROW LEVEL SECURITY;
-- ALTER TABLE public.crew_age_ranges         DISABLE ROW LEVEL SECURITY;
-- ALTER TABLE public.crew_activity_days      DISABLE ROW LEVEL SECURITY;
-- ALTER TABLE public.crew_activity_locations DISABLE ROW LEVEL SECURITY;
-- ALTER TABLE public.crew_join_methods       DISABLE ROW LEVEL SECURITY;
-- ALTER TABLE public.crew_photos             DISABLE ROW LEVEL SECURITY;
-- DROP POLICY IF EXISTS "crews select public"                   ON public.crews;
-- DROP POLICY IF EXISTS "crew_locations select public"          ON public.crew_locations;
-- DROP POLICY IF EXISTS "crew_age_ranges select public"         ON public.crew_age_ranges;
-- DROP POLICY IF EXISTS "crew_activity_days select public"      ON public.crew_activity_days;
-- DROP POLICY IF EXISTS "crew_activity_locations select public" ON public.crew_activity_locations;
-- DROP POLICY IF EXISTS "crew_join_methods select public"       ON public.crew_join_methods;
-- DROP POLICY IF EXISTS "crew_photos select public"             ON public.crew_photos;
-- DROP POLICY IF EXISTS "stores select public"          ON public.stores;
-- DROP POLICY IF EXISTS "store_locations select public" ON public.store_locations;
-- DROP POLICY IF EXISTS "store_photos select public"    ON public.store_photos;
-- CREATE POLICY "stores select public"          ON public.stores          FOR SELECT TO anon, authenticated USING (true);
-- CREATE POLICY "store_locations select public" ON public.store_locations FOR SELECT TO anon, authenticated USING (true);
-- CREATE POLICY "store_photos select public"    ON public.store_photos    FOR SELECT TO anon, authenticated USING (true);
-- DROP POLICY IF EXISTS "stores insert public"          ON public.stores;
-- DROP POLICY IF EXISTS "stores update public"          ON public.stores;
-- DROP POLICY IF EXISTS "stores delete public"          ON public.stores;
-- DROP POLICY IF EXISTS "store_locations insert public" ON public.store_locations;
-- DROP POLICY IF EXISTS "store_locations update public" ON public.store_locations;
-- DROP POLICY IF EXISTS "store_locations delete public" ON public.store_locations;
-- DROP POLICY IF EXISTS "store_photos insert public"    ON public.store_photos;
-- DROP POLICY IF EXISTS "store_photos update public"    ON public.store_photos;
-- DROP POLICY IF EXISTS "store_photos delete public"    ON public.store_photos;
-- CREATE POLICY "stores insert public"          ON public.stores          FOR INSERT TO anon, authenticated WITH CHECK (NOT is_visible);
-- CREATE POLICY "stores update public"          ON public.stores          FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
-- CREATE POLICY "stores delete public"          ON public.stores          FOR DELETE TO anon, authenticated USING (true);
-- CREATE POLICY "store_locations insert public" ON public.store_locations FOR INSERT TO anon, authenticated WITH CHECK (true);
-- CREATE POLICY "store_locations update public" ON public.store_locations FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
-- CREATE POLICY "store_locations delete public" ON public.store_locations FOR DELETE TO anon, authenticated USING (true);
-- CREATE POLICY "store_photos insert public"    ON public.store_photos    FOR INSERT TO anon, authenticated WITH CHECK (true);
-- CREATE POLICY "store_photos update public"    ON public.store_photos    FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
-- CREATE POLICY "store_photos delete public"    ON public.store_photos    FOR DELETE TO anon, authenticated USING (true);
-- -- 자식 표: 민감 열 없음 → 테이블 단위 SELECT/INSERT/UPDATE/DELETE (A 상태)
-- GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
--   public.crew_locations, public.crew_age_ranges, public.crew_activity_days,
--   public.crew_activity_locations, public.crew_join_methods, public.crew_photos,
--   public.store_locations, public.store_photos
-- TO anon, authenticated;
-- -- crews: SELECT · DELETE 는 테이블 단위(옛 코드 select("*")), 쓰기는 A 와 같은 열만
-- GRANT SELECT, DELETE ON TABLE public.crews TO anon, authenticated;
-- GRANT INSERT (name, description, instagram, logo_image_url, logo_thumb_url, founded_date)
--   ON public.crews TO anon, authenticated;
-- GRANT UPDATE (name, description, instagram, founded_date, logo_image_url, logo_thumb_url, is_visible)
--   ON public.crews TO anon, authenticated;
-- -- stores: SELECT 는 공개 열만(pin_hash · edit_token 제외), 쓰기도 A 와 같은 열만
-- GRANT DELETE ON TABLE public.stores TO anon, authenticated;
-- GRANT SELECT (
--   id, name, category, description, verification_method, reward_description,
--   owner_message, business_hours, contact, instagram, naver_map_url,
--   event_post_url, main_image_url, is_visible, created_at, updated_at,
--   logo_url, logo_thumb_url
-- ) ON public.stores TO anon, authenticated;
-- GRANT INSERT (
--   name, category, description, verification_method, reward_description, owner_message,
--   business_hours, contact, instagram, naver_map_url, event_post_url, is_visible
-- ) ON public.stores TO anon, authenticated;
-- GRANT UPDATE (
--   name, category, description, verification_method, reward_description, owner_message,
--   business_hours, contact, instagram, naver_map_url, event_post_url,
--   main_image_url, logo_url, logo_thumb_url
-- ) ON public.stores TO anon, authenticated;
-- COMMIT;
-- notify pgrst, 'reload schema';
-- ROLLBACK-END
--   ※ crew_accounts · crew_edit_requests 는 롤백하지 않는다(아무도 안 씀).
--   ※ 롤백 확인: A 확인 쿼리(민감 열 SELECT · INSERT · UPDATE 0행)가 그대로 통과해야 한다.
-- =====================================================================
