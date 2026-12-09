-- migrations/2026-12-08-rls-lockdown-A-now.sql
-- =====================================================================
-- 2026-12-08: public 스키마 잠금 1단계 — 코드 배포 없이 지금 실행해도 되는 것만.
-- =====================================================================
--
-- Why
--   운영 DB 를 읽기 전용으로 조회해 확인한 구멍(2026-12-08):
--   - crews 와 자식 표 7개(crew_locations · crew_age_ranges · crew_activity_days ·
--     crew_activity_locations · crew_join_methods · crew_photos · crew_edit_requests)와
--     crew_accounts 는 RLS 가 꺼져 있고, anon/authenticated 에 테이블 권한이 전부 있다.
--     → 브라우저에 실린 anon 키만으로 모든 행·열을 읽고/고치고/지울 수 있다.
--   - stores · store_locations · store_photos 는 RLS 가 켜져 있지만
--     SELECT/INSERT/UPDATE/DELETE 정책이 모두 USING(true)·WITH CHECK(true) 다.
--   - 2026-05-16 / 05-18 / 05-22 마이그레이션의 `REVOKE SELECT (edit_token, pin_hash …)`
--     는 효과가 없었다. 테이블 단위 SELECT 권한이 남아 있으면 열 단위 REVOKE 는 아무것도
--     막지 못한다(PostgreSQL 권한은 테이블 권한 OR 열 권한). 그래서 운영에서 anon 이
--     crews 15열 · stores 23열을 전부 읽는다.
--   - 지금 지도 화면(crewStore → crewService.getCrews, select "*")은 매 요청 응답에
--     crews.edit_token · pin_hash 를 실어 브라우저로 보낸다. → B 를 빨리 해야 하는 이유.
--
--   이 파일은 "지금 배포된 코드(브라우저 anon 쓰기 포함)를 하나도 깨지 않는 것"만 담는다.
--   1) crew_accounts · crew_edit_requests: 어떤 저장소 코드도 참조하지 않는다
--      (RunningCrewMap · 런하우스/custom · web_run_house_check · runhouse-ops ·
--       runhouse-league · runhouse-content grep, DB 함수·뷰·정책 참조 0건).
--      → RLS 켜기(정책 없음) + anon/authenticated 권한 전부 회수. service_role 만 남는다.
--      crew_accounts.password 는 평문 열이다 — 값은 읽지 않았고, 회전·삭제는 사장님 결정.
--   2) 대상 표 전부: anon/authenticated 의 TRUNCATE · TRIGGER · REFERENCES 회수.
--      PostgREST(Supabase REST)는 이 권한을 쓰지 않는다. TRUNCATE 는 RLS 를 타지 않으므로
--      남겨 둘 이유가 없다.
--   3) stores: 테이블 단위 SELECT 회수 → 민감 열을 뺀 열만 SELECT GRANT.
--      지금 브라우저 코드는 stores 의 민감 열을 읽지 않는다:
--        - 관리자 목록(getStoreListAdmin)은 명시 열만 고른다.
--        - updateStore 는 main_image_url · logo_url · logo_thumb_url 만 읽는다.
--        - insert 는 RETURNING id(select("id")), update/delete 는 WHERE id 만 쓴다.
--      PostgREST 는 select= 에 고른 열만 RETURNING 하므로 insert().select("id") 는 계속 된다
--      (로컬 PostgREST v16.2 로 확인). INSERT/UPDATE 권한과 stores 정책은 여기서 건드리지 않는다.
--   crews 의 열 잠금은 여기 넣을 수 없다 — 지금 배포된 코드의 select("*") 가 permission
--   denied 로 깨진다. crews 는 B(새 코드 배포 뒤)에서 잠근다.
--
-- 적용 순서 (사람이 SQL Editor 에서 실행)
--   1. 이 파일(A) — 지금 바로. 멱등이라 두 번 실행해도 된다.
--   2. RunningCrewMap 새 코드(fix/public-rls-lockdown) 운영 배포.
--   3. 2026-12-08-rls-lockdown-B-after-deploy.sql.
--
-- 롤백: 파일 끝 ROLLBACK 블록.
-- =====================================================================

set search_path = public;

-- 1. 아무도 쓰지 않는 표: RLS 켜기(정책 없음) + anon/authenticated 권한 회수
ALTER TABLE public.crew_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_edit_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crew_accounts FROM anon, authenticated;
REVOKE ALL ON TABLE public.crew_edit_requests FROM anon, authenticated;
GRANT ALL ON TABLE public.crew_accounts TO service_role;
GRANT ALL ON TABLE public.crew_edit_requests TO service_role;

-- 2. REST 가 쓰지 않는 권한 회수 (TRUNCATE 는 RLS 를 우회한다)
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE
  public.crews,
  public.crew_locations,
  public.crew_age_ranges,
  public.crew_activity_days,
  public.crew_activity_locations,
  public.crew_join_methods,
  public.crew_photos,
  public.stores,
  public.store_locations,
  public.store_photos
FROM anon, authenticated;

-- 3. stores 민감 열 읽기 차단: 테이블 SELECT 회수 후 공개 열만 GRANT
REVOKE SELECT ON TABLE public.stores FROM anon, authenticated;
GRANT SELECT (
  id, name, category, description, verification_method, reward_description,
  owner_message, business_hours, contact, instagram, naver_map_url,
  event_post_url, main_image_url, is_visible, created_at, updated_at,
  logo_url, logo_thumb_url
) ON public.stores TO anon, authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- 확인 쿼리 (전부 false/0 이어야 한다)
--
-- select r.rolname, t.tbl, p.priv,
--        has_table_privilege(r.rolname, t.tbl, p.priv) as allowed
-- from (values ('anon'), ('authenticated')) r(rolname)
-- cross join (values ('public.crew_accounts'), ('public.crew_edit_requests')) t(tbl)
-- cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(priv)
-- where has_table_privilege(r.rolname, t.tbl, p.priv);              -- 0행
--
-- select r.rolname, c.col
-- from (values ('anon'), ('authenticated')) r(rolname)
-- cross join (values ('edit_token'), ('pin_hash'), ('pin_set_at'),
--                    ('failed_pin_attempts'), ('pin_locked_until')) c(col)
-- where has_column_privilege(r.rolname, 'public.stores', c.col, 'SELECT');  -- 0행
--
-- select relname, relrowsecurity from pg_class
-- where oid in ('public.crew_accounts'::regclass, 'public.crew_edit_requests'::regclass);  -- 둘 다 true
--
-- -- 공개 열은 그대로 읽혀야 한다(true)
-- select has_column_privilege('anon', 'public.stores', 'name', 'SELECT');
-- =====================================================================
-- ROLLBACK (구멍을 다시 연다 — 문제가 생겼을 때만):
--   ALTER TABLE public.crew_accounts DISABLE ROW LEVEL SECURITY;
--   ALTER TABLE public.crew_edit_requests DISABLE ROW LEVEL SECURITY;
--   GRANT ALL ON TABLE public.crew_accounts, public.crew_edit_requests TO anon, authenticated;
--   GRANT TRUNCATE, TRIGGER, REFERENCES ON TABLE public.crews, public.crew_locations,
--     public.crew_age_ranges, public.crew_activity_days, public.crew_activity_locations,
--     public.crew_join_methods, public.crew_photos, public.stores, public.store_locations,
--     public.store_photos TO anon, authenticated;
--   GRANT SELECT ON TABLE public.stores TO anon, authenticated;
--   notify pgrst, 'reload schema';
-- =====================================================================
