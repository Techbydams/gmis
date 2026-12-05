-- ============================================================
-- GMIS 0015 — multi-school groups verification (platform)
-- Run on platform staging after 0013 + 0015. Fixtures are committed and
-- removed at the end; every test runs in its own transaction.
-- ============================================================
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO public.platform_admins (id, supabase_uid, email, full_name, role, is_active)
VALUES ('15000000-0000-0000-0000-0000000000a1', '15000000-0000-0000-0000-0000000000b1', 'v15-admin@gmis.test', 'V15 Admin', 'super_admin', TRUE)
ON CONFLICT (email) DO NOTHING;

INSERT INTO public.organizations (id, name, slug, email, status, supabase_url, supabase_anon_key, access_override) VALUES
  ('15000000-0000-0000-0000-0000000000d1', 'V15 School One',   'v15-one',   'one@v15.test',   'approved', 'https://v15one.supabase.co', 'anon-1', 'open'),
  ('15000000-0000-0000-0000-0000000000d2', 'V15 School Two',   'v15-two',   'two@v15.test',   'approved', 'https://v15two.supabase.co', 'anon-2', 'open'),
  ('15000000-0000-0000-0000-0000000000d3', 'V15 Pending',      'v15-pend',  'pend@v15.test',  'pending',  NULL, NULL, NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.institution_groups (id, name, slug) VALUES
  ('15000000-0000-0000-0000-0000000000e1', 'V15 Group A', 'v15-group-a'),
  ('15000000-0000-0000-0000-0000000000e2', 'V15 Group B', 'v15-group-b')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.institution_group_members (group_id, org_id) VALUES
  ('15000000-0000-0000-0000-0000000000e1', '15000000-0000-0000-0000-0000000000d1'),
  ('15000000-0000-0000-0000-0000000000e2', '15000000-0000-0000-0000-0000000000d2')
ON CONFLICT DO NOTHING;
INSERT INTO public.group_admins (id, group_id, supabase_uid, email, role, is_active) VALUES
  ('15000000-0000-0000-0000-0000000000f1', '15000000-0000-0000-0000-0000000000e1', '15000000-0000-0000-0000-0000000000c1', 'ga@v15.test', 'owner', TRUE),
  ('15000000-0000-0000-0000-0000000000f2', '15000000-0000-0000-0000-0000000000e2', '15000000-0000-0000-0000-0000000000c2', 'gb@v15.test', 'owner', TRUE),
  ('15000000-0000-0000-0000-0000000000f3', '15000000-0000-0000-0000-0000000000e1', '15000000-0000-0000-0000-0000000000c3', 'gx@v15.test', 'analyst', FALSE)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.group_summary_snapshots (group_id, org_id, metrics) VALUES
  ('15000000-0000-0000-0000-0000000000e1', '15000000-0000-0000-0000-0000000000d1', '{"students_active": 10}'),
  ('15000000-0000-0000-0000-0000000000e2', '15000000-0000-0000-0000-0000000000d2', '{"students_active": 20}')
ON CONFLICT DO NOTHING;
COMMIT;

-- T1: structure, definer hygiene, privileges
DO $$
DECLARE v_bad INT;
BEGIN
  PERFORM 'public.institution_groups'::regclass, 'public.institution_group_members'::regclass,
          'public.group_admins'::regclass, 'public.group_summary_snapshots'::regclass;

  SELECT count(*) INTO v_bad FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN ('institution_groups', 'institution_group_members', 'group_admins', 'group_summary_snapshots')
    AND NOT c.relrowsecurity;
  IF v_bad > 0 THEN RAISE EXCEPTION 'T1 FAILED: % group tables without RLS', v_bad; END IF;

  SELECT count(*) INTO v_bad FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('is_group_admin', 'is_group_admin_mfa', 'auth_user_id_by_email', 'get_group_members',
                      'upsert_institution_group', 'set_group_member', 'set_group_admin', 'touch_group_admin_login')
    AND p.prosecdef
    AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) c WHERE c LIKE 'search_path=%public%pg_catalog%');
  IF v_bad > 0 THEN RAISE EXCEPTION 'T1 FAILED: % definer functions without pinned search_path', v_bad; END IF;

  SELECT count(*) INTO v_bad FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('is_group_admin', 'is_group_admin_mfa', 'auth_user_id_by_email', 'get_group_members',
                      'upsert_institution_group', 'set_group_member', 'set_group_admin', 'touch_group_admin_login')
    AND EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
                WHERE a.privilege_type = 'EXECUTE'
                  AND (a.grantee = 0 OR a.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'anon')));
  IF v_bad > 0 THEN RAISE EXCEPTION 'T1 FAILED: % group functions executable by PUBLIC/anon', v_bad; END IF;

  IF has_function_privilege('authenticated', 'public.auth_user_id_by_email(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'T1 FAILED: authenticated can look up Auth users by e-mail';
  END IF;
  IF has_table_privilege('anon', 'public.group_summary_snapshots', 'SELECT')
     OR has_table_privilege('authenticated', 'public.group_summary_snapshots', 'INSERT')
     OR has_table_privilege('authenticated', 'public.institution_group_members', 'INSERT')
     OR has_table_privilege('authenticated', 'public.group_admins', 'UPDATE') THEN
    RAISE EXCEPTION 'T1 FAILED: unexpected table privileges';
  END IF;
  RAISE NOTICE 'T1 PASS structure, RLS, definer hygiene, privileges';
END $$;

-- T2: platform admin needs aal2 to create a group; the action is audited
BEGIN;
SELECT set_config('request.jwt.claim.sub', '15000000-0000-0000-0000-0000000000b1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"15000000-0000-0000-0000-0000000000b1","aal":"aal1"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.upsert_institution_group(NULL, 'V15 Denied', 'v15-denied');
    RAISE EXCEPTION 'T2 FAILED: aal1 platform admin created a group';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"15000000-0000-0000-0000-0000000000b1","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_id UUID;
BEGIN
  v_id := public.upsert_institution_group(NULL, 'V15 New Group', 'v15-new', 'ng', 'fr');
  IF v_id IS NULL THEN RAISE EXCEPTION 'T2 FAILED: no id'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.institution_groups WHERE slug = 'v15-new' AND country_code = 'NG' AND default_language = 'fr') THEN
    RAISE EXCEPTION 'T2 FAILED: group not stored as given';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'GROUP_CREATED'
                 AND admin_id = '15000000-0000-0000-0000-0000000000a1') THEN
    RAISE EXCEPTION 'T2 FAILED: no audit row';
  END IF;
  RAISE NOTICE 'T2 PASS group creation needs aal2 and is audited';
END $$;
ROLLBACK;

-- T3: membership rules — one group per school, approved schools only
BEGIN;
SELECT set_config('request.jwt.claim.sub', '15000000-0000-0000-0000-0000000000b1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"15000000-0000-0000-0000-0000000000b1","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.set_group_member('15000000-0000-0000-0000-0000000000e2', '15000000-0000-0000-0000-0000000000d1');
    RAISE EXCEPTION 'T3 FAILED: school joined a second group';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'school_in_other_group' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.set_group_member('15000000-0000-0000-0000-0000000000e1', '15000000-0000-0000-0000-0000000000d3');
    RAISE EXCEPTION 'T3 FAILED: pending school joined a group';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'school_not_found' THEN RAISE; END IF;
  END;
  PERFORM public.set_group_member('15000000-0000-0000-0000-0000000000e1', '15000000-0000-0000-0000-0000000000d1', 'flagship');
  PERFORM public.set_group_member('15000000-0000-0000-0000-0000000000e2', '15000000-0000-0000-0000-0000000000d2', 'member', TRUE);
END $$;
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.institution_group_members WHERE org_id = '15000000-0000-0000-0000-0000000000d1' AND role = 'flagship') THEN
    RAISE EXCEPTION 'T3 FAILED: role not updated';
  END IF;
  IF EXISTS (SELECT 1 FROM public.group_summary_snapshots WHERE org_id = '15000000-0000-0000-0000-0000000000d2') THEN
    RAISE EXCEPTION 'T3 FAILED: removed member kept its snapshot';
  END IF;
  RAISE NOTICE 'T3 PASS one group per school, approved only, removal clears snapshot';
END $$;
ROLLBACK;

-- T4: group admin A (aal2) sees group A only
BEGIN;
SELECT set_config('request.jwt.claim.sub', '15000000-0000-0000-0000-0000000000c1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"15000000-0000-0000-0000-0000000000c1","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$
DECLARE v INT;
BEGIN
  SELECT count(*) INTO v FROM public.institution_groups WHERE slug LIKE 'v15-%';
  IF v <> 1 THEN RAISE EXCEPTION 'T4 FAILED: sees % groups', v; END IF;
  SELECT count(*) INTO v FROM public.group_summary_snapshots WHERE org_id::TEXT LIKE '15000000-%';
  IF v <> 1 THEN RAISE EXCEPTION 'T4 FAILED: sees % snapshots', v; END IF;
  SELECT count(*) INTO v FROM public.institution_group_members WHERE org_id = '15000000-0000-0000-0000-0000000000d2';
  IF v <> 0 THEN RAISE EXCEPTION 'T4 FAILED: sees group B members'; END IF;
  SELECT count(*) INTO v FROM public.group_admins WHERE email LIKE '%@v15.test';
  IF v <> 2 THEN RAISE EXCEPTION 'T4 FAILED: sees % group admins (expected own group only)', v; END IF;
  SELECT count(*) INTO v FROM public.get_group_members('15000000-0000-0000-0000-0000000000e1');
  IF v <> 1 THEN RAISE EXCEPTION 'T4 FAILED: get_group_members returned %', v; END IF;
  BEGIN
    PERFORM * FROM public.get_group_members('15000000-0000-0000-0000-0000000000e2');
    RAISE EXCEPTION 'T4 FAILED: read group B members';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'T4 PASS group admin A sees only group A';
END $$;
ROLLBACK;

-- T5: group admin at aal1 sees only their own admin row
BEGIN;
SELECT set_config('request.jwt.claim.sub', '15000000-0000-0000-0000-0000000000c1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"15000000-0000-0000-0000-0000000000c1","aal":"aal1"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$
DECLARE v INT;
BEGIN
  SELECT count(*) INTO v FROM public.institution_groups WHERE slug LIKE 'v15-%';
  IF v <> 0 THEN RAISE EXCEPTION 'T5 FAILED: aal1 sees % groups', v; END IF;
  SELECT count(*) INTO v FROM public.group_summary_snapshots WHERE org_id::TEXT LIKE '15000000-%';
  IF v <> 0 THEN RAISE EXCEPTION 'T5 FAILED: aal1 sees snapshots'; END IF;
  SELECT count(*) INTO v FROM public.group_admins WHERE email LIKE '%@v15.test';
  IF v <> 1 THEN RAISE EXCEPTION 'T5 FAILED: aal1 sees % admin rows (expected own)', v; END IF;
  RAISE NOTICE 'T5 PASS aal1 group admin sees nothing but their own row';
END $$;
ROLLBACK;

-- T6: group admins cannot write or use admin RPCs
BEGIN;
SELECT set_config('request.jwt.claim.sub', '15000000-0000-0000-0000-0000000000c1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"15000000-0000-0000-0000-0000000000c1","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    INSERT INTO public.institution_group_members (group_id, org_id)
    VALUES ('15000000-0000-0000-0000-0000000000e1', '15000000-0000-0000-0000-0000000000d2');
    RAISE EXCEPTION 'T6 FAILED: group admin inserted a member';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.group_admins SET role = 'owner' WHERE id = '15000000-0000-0000-0000-0000000000f3';
    RAISE EXCEPTION 'T6 FAILED: group admin updated an admin row';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.set_group_member('15000000-0000-0000-0000-0000000000e1', '15000000-0000-0000-0000-0000000000d2');
    RAISE EXCEPTION 'T6 FAILED: group admin used set_group_member';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.upsert_institution_group(NULL, 'Rogue', 'v15-rogue');
    RAISE EXCEPTION 'T6 FAILED: group admin created a group';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'T6 PASS group admins are read-only';
END $$;
ROLLBACK;

-- T7: inactive group admin and anonymous callers see nothing
BEGIN;
SELECT set_config('request.jwt.claim.sub', '15000000-0000-0000-0000-0000000000c3', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"15000000-0000-0000-0000-0000000000c3","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$
DECLARE v INT;
BEGIN
  SELECT count(*) INTO v FROM public.institution_groups WHERE slug LIKE 'v15-%';
  IF v <> 0 THEN RAISE EXCEPTION 'T7 FAILED: inactive admin sees % groups', v; END IF;
  SELECT count(*) INTO v FROM public.group_summary_snapshots WHERE org_id::TEXT LIKE '15000000-%';
  IF v <> 0 THEN RAISE EXCEPTION 'T7 FAILED: inactive admin sees snapshots'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM 1 FROM public.institution_groups LIMIT 1;
    RAISE EXCEPTION 'T7 FAILED: anon can read institution_groups';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'T7 PASS inactive admins and anon see nothing';
END $$;
ROLLBACK;

-- T8: deactivating a group hides it from its admins
BEGIN;
UPDATE public.institution_groups SET is_active = FALSE WHERE id = '15000000-0000-0000-0000-0000000000e1';
SELECT set_config('request.jwt.claim.sub', '15000000-0000-0000-0000-0000000000c1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"15000000-0000-0000-0000-0000000000c1","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$
DECLARE v INT;
BEGIN
  SELECT count(*) INTO v FROM public.group_summary_snapshots WHERE org_id::TEXT LIKE '15000000-%';
  IF v <> 0 THEN RAISE EXCEPTION 'T8 FAILED: deactivated group still readable'; END IF;
  RAISE NOTICE 'T8 PASS deactivated group is hidden';
END $$;
ROLLBACK;

-- Cleanup
BEGIN;
DELETE FROM public.institution_groups WHERE id::TEXT LIKE '15000000-%';
DELETE FROM public.audit_logs WHERE admin_id = '15000000-0000-0000-0000-0000000000a1';
DELETE FROM public.organizations WHERE id::TEXT LIKE '15000000-%';
DELETE FROM public.platform_admins WHERE id = '15000000-0000-0000-0000-0000000000a1';
COMMIT;

\echo 'verify_0015 PASSED'
