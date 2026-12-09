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
--   4) crews · stores 의 INSERT/UPDATE: 테이블 권한 회수 → "지금 배포된 main 브라우저 코드가
--      실제로 쓰는 열"만 열 단위 GRANT (2026-12-09 검토 5번 — A 와 B 사이 탈취 방지).
--      A 만 하고 B 전이면 anon 이 crews(RLS 꺼짐)·stores(UPDATE 정책 true)의 edit_token ·
--      pin_hash 를 고쳐 남의 크루/매장 수정 권한을 가져갈 수 있었다. crews 는 RLS 가 꺼져 있어
--      열 GRANT 로만 막힌다. 열 목록 근거(git show origin/main:, 33e5af3):
--        crews  INSERT  — crew.service.ts createCrew: name, description, instagram,
--                         logo_image_url, logo_thumb_url, founded_date
--        crews  UPDATE  — crew.service.ts updateCrew: name, description, instagram, founded_date,
--                         logo_image_url, logo_thumb_url / updateCrewVisibility(관리자 화면): is_visible
--        stores INSERT  — store.service.ts createStore: name, category, description,
--                         verification_method, reward_description, owner_message, business_hours,
--                         contact, instagram, naver_map_url, event_post_url, is_visible(false)
--        stores UPDATE  — store.service.ts createStore 사진 패치 · updateStore: 위 텍스트 열 11개 +
--                         main_image_url, logo_url, logo_thumb_url (is_visible 은 서버 액션만 바꾼다)
--      main 서버 액션(PIN · edit_token · is_visible=false)은 service role 이라 영향 없다
--      — 단 운영 Vercel 에 SUPABASE_SERVICE_ROLE_KEY 가 있어야 한다(없으면 anon 으로 떨어져 막힌다).
--      stores INSERT 정책은 WITH CHECK (NOT is_visible) 로 좁힌다(main 은 false 로 넣는다).
--      DELETE 는 열 단위 권한이 없고 main 관리자 화면이 브라우저에서 지우므로 B 까지 남는다.
--   5) 남용 제한 카운터: public.request_throttle 표 + public.throttle_hit() 함수.
--      service_role 전용(RLS 켜고 정책 없음, anon/authenticated/PUBLIC 권한 0). 새 서버 코드
--      (등록 · PIN 로그인 · PIN/확인 번호 바꾸기)가 bcrypt · DB 쓰기 전에 부른다. 지금 배포된 코드는
--      쓰지 않으므로 먼저 만들어 두어도 영향 없다(새 코드는 함수가 없으면 제한 없이 진행 + 에러 로그).
--   crews 의 열 SELECT 잠금은 여기 넣을 수 없다 — 지금 배포된 코드의 select("*") 가 permission
--   denied 로 깨진다. crews 는 B(새 코드 배포 뒤)에서 잠근다. 그래서 A 상태에서도 anon 은
--   crews.edit_token · pin_hash 를 "읽을" 수는 있다(고치지는 못한다) → B 를 빨리 해야 하는 이유.
--
-- 적용 순서 (사람이 SQL Editor 에서 실행)
--   0. 운영 Vercel Production env 에 SUPABASE_SERVICE_ROLE_KEY 가 있는지 확인(값은 보지 않는다).
--   1. 이 파일(A) — 지금 바로. 멱등이라 두 번 실행해도 된다.
--   2. RunningCrewMap 새 코드(fix/public-rls-lockdown) 운영 배포.
--   3. 2026-12-08-rls-lockdown-B-after-deploy.sql.
--   B 를 적용한 뒤 A 를 다시 실행하면 4번은 스스로 건너뛴다(B 의 잠금을 되돌리지 않는다).
--   ⚠️ A 는 crews · stores 의 테이블 단위 SELECT/INSERT/UPDATE 를 회수한다. 테이블 단위 REVOKE 는
--      그 표의 같은 종류 열 GRANT 까지 함께 지운다. 이후 마이그레이션(예: 2026-12-07 store-offers)이
--      stores 에 새 공개 열 GRANT 를 했다면, A 나 B 를 다시 실행한 뒤 그 마이그레이션도 다시 실행한다.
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

-- 4. crews · stores 쓰기: 테이블 INSERT/UPDATE 회수 → main 브라우저 코드가 쓰는 열만 GRANT
--    (edit_token · pin_hash · pin_set_at · failed_pin_attempts · pin_locked_until 은 빠진다)
--    B 를 이미 적용했다면(crews RLS 켜짐) 건너뛴다 — B 뒤에 A 를 다시 돌려도 B 의 잠금(브라우저 쓰기 0,
--    stores insert 정책 없음)을 되돌리지 않게.
DO $lockdown_a4$
BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.crews'::regclass) THEN
    RAISE NOTICE 'rls-lockdown-A: B 이후 상태라 4번(브라우저 쓰기 열 GRANT · stores insert 정책)을 건너뜁니다.';
    RETURN;
  END IF;

  REVOKE INSERT, UPDATE ON TABLE public.crews, public.stores FROM anon, authenticated;
  GRANT INSERT (
    name, description, instagram, logo_image_url, logo_thumb_url, founded_date
  ) ON public.crews TO anon, authenticated;
  GRANT UPDATE (
    name, description, instagram, founded_date, logo_image_url, logo_thumb_url, is_visible
  ) ON public.crews TO anon, authenticated;
  GRANT INSERT (
    name, category, description, verification_method, reward_description, owner_message,
    business_hours, contact, instagram, naver_map_url, event_post_url, is_visible
  ) ON public.stores TO anon, authenticated;
  GRANT UPDATE (
    name, category, description, verification_method, reward_description, owner_message,
    business_hours, contact, instagram, naver_map_url, event_post_url,
    main_image_url, logo_url, logo_thumb_url
  ) ON public.stores TO anon, authenticated;
  GRANT ALL ON TABLE public.crews, public.stores TO service_role;

  -- 브라우저 매장 등록은 승인 대기(is_visible=false)로만 (main 은 false 를 넣는다)
  DROP POLICY IF EXISTS "stores insert public" ON public.stores;
  CREATE POLICY "stores insert public"
    ON public.stores FOR INSERT TO anon, authenticated
    WITH CHECK (NOT is_visible);
END
$lockdown_a4$;

-- 5. 남용 제한 카운터 (service_role 전용)
CREATE TABLE IF NOT EXISTS public.request_throttle (
  key          text        NOT NULL,
  window_start timestamptz NOT NULL,
  hits         integer     NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);
ALTER TABLE public.request_throttle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.request_throttle FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.request_throttle TO service_role;

-- 키 + 고정 시간창 카운터를 원자적으로 1 올리고, 한도 안이면 true.
CREATE OR REPLACE FUNCTION public.throttle_hit(p_key text, p_limit integer, p_window_secs integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start timestamptz;
  v_hits  integer;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0 OR length(p_key) > 200
     OR p_limit IS NULL OR p_limit < 1
     OR p_window_secs IS NULL OR p_window_secs < 1 OR p_window_secs > 604800 THEN
    RAISE EXCEPTION 'throttle_hit: invalid arguments';
  END IF;
  v_start := to_timestamp(floor(extract(epoch FROM now()) / p_window_secs) * p_window_secs);
  INSERT INTO public.request_throttle AS t (key, window_start, hits)
  VALUES (p_key, v_start, 1)
  ON CONFLICT (key, window_start) DO UPDATE SET hits = t.hits + 1
  RETURNING t.hits INTO v_hits;
  -- 지난 창 정리(가끔)
  IF random() < 0.02 THEN
    DELETE FROM public.request_throttle WHERE window_start < now() - interval '8 days';
  END IF;
  RETURN v_hits <= p_limit;
END;
$$;
REVOKE ALL ON FUNCTION public.throttle_hit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.throttle_hit(text, integer, integer) TO service_role;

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
--
-- -- 민감 열 쓰기: 0행이어야 한다
-- select r.rolname, t.tbl, c.col, p.priv
-- from (values ('anon'), ('authenticated')) r(rolname)
-- cross join (values ('public.crews'), ('public.stores')) t(tbl)
-- cross join (values ('edit_token'), ('pin_hash'), ('pin_set_at'),
--                    ('failed_pin_attempts'), ('pin_locked_until')) c(col)
-- cross join (values ('INSERT'), ('UPDATE')) p(priv)
-- where has_column_privilege(r.rolname, t.tbl, c.col, p.priv);
--
-- -- main 브라우저가 쓰는 열은 된다(true 4개)
-- select has_column_privilege('anon', 'public.crews', 'is_visible', 'UPDATE'),
--        has_column_privilege('anon', 'public.crews', 'name', 'INSERT'),
--        has_column_privilege('anon', 'public.stores', 'logo_url', 'UPDATE'),
--        has_column_privilege('anon', 'public.stores', 'is_visible', 'INSERT');
--
-- -- 남용 제한: anon 은 표·함수 모두 못 쓴다(false 3개), service_role 은 된다(true)
-- select has_table_privilege('anon', 'public.request_throttle', 'SELECT'),
--        has_table_privilege('anon', 'public.request_throttle', 'INSERT'),
--        has_function_privilege('anon', 'public.throttle_hit(text,integer,integer)', 'EXECUTE'),
--        has_function_privilege('service_role', 'public.throttle_hit(text,integer,integer)', 'EXECUTE');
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
--   GRANT INSERT, UPDATE ON TABLE public.crews, public.stores TO anon, authenticated;
--   DROP POLICY IF EXISTS "stores insert public" ON public.stores;
--   CREATE POLICY "stores insert public" ON public.stores FOR INSERT TO anon, authenticated WITH CHECK (true);
--   (request_throttle · throttle_hit 은 남겨도 된다 — service_role 전용, 지금 코드는 함수가 없어도 진행)
--   notify pgrst, 'reload schema';
-- =====================================================================
