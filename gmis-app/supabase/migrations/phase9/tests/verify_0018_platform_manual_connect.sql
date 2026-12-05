-- ============================================================
-- GMIS 0018 — manual connect verification + negative (attack) tests (platform)
-- Run on platform staging after 0013 + 0018. Fixtures are removed at the end.
-- ============================================================
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO public.platform_admins (id, supabase_uid, email, full_name, role, is_active)
VALUES ('18000000-0000-0000-0000-0000000000a1', '18000000-0000-0000-0000-0000000000b1', 'v18-admin@gmis.test', 'V18 Admin', 'super_admin', TRUE)
ON CONFLICT (email) DO NOTHING;
INSERT INTO public.institution_applications
  (id, name, proposed_slug, category_id, selected_stages, country, admin_name, admin_email, status)
SELECT '18000000-0000-0000-0000-0000000000d1', 'V18 Approved School', 'v18-approved', c.id, ARRAY['primary'], 'Nigeria', 'Ada', 'ada@v18.test', 'approved'
FROM public.institution_categories c LIMIT 1
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.institution_applications
  (id, name, proposed_slug, category_id, selected_stages, country, admin_name, admin_email, status)
SELECT '18000000-0000-0000-0000-0000000000d2', 'V18 Pending School', 'v18-pending', c.id, ARRAY['primary'], 'Nigeria', 'Bo', 'bo@v18.test', 'submitted'
FROM public.institution_categories c LIMIT 1
ON CONFLICT (id) DO NOTHING;
COMMIT;

-- T1: structure, RLS, definer hygiene, privileges
DO $$
DECLARE v_bad INT;
BEGIN
  SELECT count(*) INTO v_bad FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN ('school_connections', 'provisioning_workers') AND NOT c.relrowsecurity;
  IF v_bad > 0 THEN RAISE EXCEPTION 'T1 FAILED: % credential tables without RLS', v_bad; END IF;

  IF has_table_privilege('anon', 'public.school_connections', 'SELECT')
     OR has_table_privilege('authenticated', 'public.school_connections', 'SELECT')
     OR has_table_privilege('authenticated', 'public.school_connections', 'INSERT')
     OR has_table_privilege('authenticated', 'public.school_connections', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.provisioning_workers', 'SELECT')
     OR has_table_privilege('anon', 'public.provisioning_workers', 'SELECT') THEN
    RAISE EXCEPTION 'T1 FAILED: clients hold privileges on server-only credential tables';
  END IF;
  IF has_column_privilege('authenticated', 'public.school_connections', 'service_role_key', 'SELECT') THEN
    RAISE EXCEPTION 'T1 FAILED: service-role key column readable by clients';
  END IF;

  SELECT count(*) INTO v_bad FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND p.proname IN ('set_school_connection','clear_school_connection','get_school_connection_status',
                      'record_school_connection_test','upsert_provisioning_worker','delete_provisioning_worker',
                      'list_provisioning_workers','claim_provisioning_job','release_provisioning_job')
    AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) c WHERE c LIKE 'search_path=%public%pg_catalog%');
  IF v_bad > 0 THEN RAISE EXCEPTION 'T1 FAILED: % definer functions without pinned search_path', v_bad; END IF;

  SELECT count(*) INTO v_bad FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('set_school_connection','clear_school_connection','get_school_connection_status',
                      'record_school_connection_test','upsert_provisioning_worker','delete_provisioning_worker',
                      'list_provisioning_workers','claim_provisioning_job','release_provisioning_job')
    AND EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
                WHERE a.privilege_type = 'EXECUTE'
                  AND (a.grantee = 0 OR a.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'anon')));
  IF v_bad > 0 THEN RAISE EXCEPTION 'T1 FAILED: % functions executable by PUBLIC/anon', v_bad; END IF;

  IF has_function_privilege('authenticated', 'public.claim_provisioning_job(uuid,text,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.record_school_connection_test(uuid,boolean,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'T1 FAILED: service-only functions callable by authenticated';
  END IF;
  RAISE NOTICE 'T1 PASS structure, RLS, privileges';
END $$;

-- T2: aal1 platform admin cannot save credentials; aal2 can; audit row has no secret
BEGIN;
SELECT set_config('request.jwt.claim.sub', '18000000-0000-0000-0000-0000000000b1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"18000000-0000-0000-0000-0000000000b1","aal":"aal1"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.set_school_connection('18000000-0000-0000-0000-0000000000d1', 'https://abcdefghij1234567890.supabase.co',
      'abcdefghij1234567890', 'anon-key-aaaaaaaaaaaaaaaaaaaa', 'service-key-bbbbbbbbbbbbbbbbbb',
      'postgresql://postgres.abcdefghij1234567890:SECRETPW@aws-0-eu-west-1.pooler.supabase.com:5432/postgres');
    RAISE EXCEPTION 'T2 FAILED: aal1 admin saved credentials';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"18000000-0000-0000-0000-0000000000b1","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM public.set_school_connection('18000000-0000-0000-0000-0000000000d1', 'https://abcdefghij1234567890.supabase.co/',
    'abcdefghij1234567890', 'anon-key-aaaaaaaaaaaaaaaaaaaa', 'service-key-bbbbbbbbbbbbbbbbbb',
    'postgresql://postgres.abcdefghij1234567890:SECRETPW@aws-0-eu-west-1.pooler.supabase.com:5432/postgres');
END $$;
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.school_connections WHERE application_id = '18000000-0000-0000-0000-0000000000d1'
                 AND supabase_url = 'https://abcdefghij1234567890.supabase.co') THEN
    RAISE EXCEPTION 'T2 FAILED: connection not stored normalised';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.institution_applications WHERE id = '18000000-0000-0000-0000-0000000000d1'
                 AND hosting_mode = 'byo_verified') THEN
    RAISE EXCEPTION 'T2 FAILED: hosting mode not switched';
  END IF;
  IF EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'SCHOOL_CONNECTION_SAVED'
             AND (details::TEXT LIKE '%SECRETPW%' OR details::TEXT LIKE '%service-key%' OR details::TEXT LIKE '%anon-key%')) THEN
    RAISE EXCEPTION 'T2 FAILED: secret leaked into audit log';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'SCHOOL_CONNECTION_SAVED'
                 AND admin_id = '18000000-0000-0000-0000-0000000000a1') THEN
    RAISE EXCEPTION 'T2 FAILED: no audit row';
  END IF;
  RAISE NOTICE 'T2 PASS aal2 required, audited, no secret in audit';
END $$;
ROLLBACK;

-- T3: validation (mismatched ref, bad URL, same key twice, pending application)
BEGIN;
SELECT set_config('request.jwt.claim.sub', '18000000-0000-0000-0000-0000000000b1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"18000000-0000-0000-0000-0000000000b1","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$
DECLARE d TEXT := 'postgresql://postgres.abcdefghij1234567890:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres';
BEGIN
  BEGIN PERFORM public.set_school_connection('18000000-0000-0000-0000-0000000000d1','https://abcdefghij1234567890.supabase.co','zzzzzzzzzzzzzzzzzzzz','anon-key-aaaaaaaaaaaaaaaaaaaa','service-key-bbbbbbbbbbbbbbbbbb',d);
    RAISE EXCEPTION 'T3 FAILED: ref mismatch accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'project_ref_mismatch' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_school_connection('18000000-0000-0000-0000-0000000000d1','http://evil.example.com','abcdefghij1234567890','anon-key-aaaaaaaaaaaaaaaaaaaa','service-key-bbbbbbbbbbbbbbbbbb',d);
    RAISE EXCEPTION 'T3 FAILED: non-supabase URL accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'invalid_url' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_school_connection('18000000-0000-0000-0000-0000000000d1','https://abcdefghij1234567890.supabase.co','abcdefghij1234567890','same-key-aaaaaaaaaaaaaaaaaaaa','same-key-aaaaaaaaaaaaaaaaaaaa',d);
    RAISE EXCEPTION 'T3 FAILED: identical anon/service key accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'invalid_key' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_school_connection('18000000-0000-0000-0000-0000000000d1','https://abcdefghij1234567890.supabase.co','abcdefghij1234567890','anon-key-aaaaaaaaaaaaaaaaaaaa','service-key-bbbbbbbbbbbbbbbbbb','mysql://x@y/z');
    RAISE EXCEPTION 'T3 FAILED: non-postgres DB URL accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'invalid_db_url' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_school_connection('18000000-0000-0000-0000-0000000000d2','https://abcdefghij1234567890.supabase.co','abcdefghij1234567890','anon-key-aaaaaaaaaaaaaaaaaaaa','service-key-bbbbbbbbbbbbbbbbbb',d);
    RAISE EXCEPTION 'T3 FAILED: unapproved application accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'application_not_ready' THEN RAISE; END IF; END;
  RAISE NOTICE 'T3 PASS input validation';
END $$;
ROLLBACK;

-- T4: attack — authenticated non-admin, anon, direct table access; status RPC never returns secrets
BEGIN;
INSERT INTO public.school_connections (application_id, supabase_url, project_ref, anon_key, service_role_key, db_url)
VALUES ('18000000-0000-0000-0000-0000000000d1', 'https://abcdefghij1234567890.supabase.co', 'abcdefghij1234567890',
        'anon-key-aaaaaaaaaaaaaaaaaaaa', 'service-key-bbbbbbbbbbbbbbbbbb',
        'postgresql://postgres.abcdefghij1234567890:SECRETPW@aws-0-eu-west-1.pooler.supabase.com:5432/postgres');
SELECT set_config('request.jwt.claim.sub', '18000000-0000-0000-0000-0000000000f9', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"18000000-0000-0000-0000-0000000000f9","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM * FROM public.school_connections; RAISE EXCEPTION 'T4 FAILED: authenticated read school_connections';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM public.provisioning_workers; RAISE EXCEPTION 'T4 FAILED: authenticated read provisioning_workers';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.get_school_connection_status('18000000-0000-0000-0000-0000000000d1');
    RAISE EXCEPTION 'T4 FAILED: non-admin read connection status';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.upsert_provisioning_worker(NULL, 'evil', 'https://evil.example.com');
    RAISE EXCEPTION 'T4 FAILED: non-admin added a worker endpoint';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.clear_school_connection('18000000-0000-0000-0000-0000000000d1');
    RAISE EXCEPTION 'T4 FAILED: non-admin cleared a connection';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.claim_provisioning_job('18000000-0000-0000-0000-0000000000d1', 'x', 60);
    RAISE EXCEPTION 'T4 FAILED: authenticated claimed a job';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- admin at aal2: status carries no secret
SELECT set_config('request.jwt.claim.sub', '18000000-0000-0000-0000-0000000000b1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"18000000-0000-0000-0000-0000000000b1","aal":"aal2"}', TRUE);
SET LOCAL ROLE authenticated;
DO $$
DECLARE r RECORD;
BEGIN
  SELECT * INTO r FROM public.get_school_connection_status('18000000-0000-0000-0000-0000000000d1');
  IF NOT r.has_connection OR r.project_ref <> 'abcdefghij1234567890' THEN RAISE EXCEPTION 'T4 FAILED: status wrong'; END IF;
  IF to_jsonb(r)::TEXT LIKE '%SECRETPW%' OR to_jsonb(r)::TEXT LIKE '%service-key%' OR to_jsonb(r)::TEXT LIKE '%anon-key%' THEN
    RAISE EXCEPTION 'T4 FAILED: status returned a secret';
  END IF;
  IF r.db_host <> 'aws-0-eu-west-1.pooler.supabase.com' THEN RAISE EXCEPTION 'T4 FAILED: db_host=%', r.db_host; END IF;
  PERFORM public.upsert_provisioning_worker(NULL, 'Render', 'https://worker.example.com/', 10, TRUE, 'a-very-long-signing-secret-1234567890');
  IF EXISTS (SELECT 1 FROM public.list_provisioning_workers() w WHERE to_jsonb(w)::TEXT LIKE '%signing-secret%') THEN
    RAISE EXCEPTION 'T4 FAILED: worker list leaked the secret';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.list_provisioning_workers() w WHERE w.has_signing_secret AND w.url = 'https://worker.example.com') THEN
    RAISE EXCEPTION 'T4 FAILED: worker not listed normalised';
  END IF;
  RAISE NOTICE 'T4 PASS clients cannot read credentials; admin views carry no secret';
END $$;
ROLLBACK;

-- T5: job lease — a second worker cannot claim a fresh lease; stale leases and released jobs can be claimed
BEGIN;
INSERT INTO public.provisioning_jobs (id, application_id, idempotency_key, hosting_mode, status)
VALUES ('18000000-0000-0000-0000-0000000000e1', '18000000-0000-0000-0000-0000000000d1', 'v18-claim-test', 'byo_verified', 'queued');
DO $$ BEGIN
  IF NOT public.claim_provisioning_job('18000000-0000-0000-0000-0000000000e1', 'worker-a', 300) THEN RAISE EXCEPTION 'T5 FAILED: first claim refused'; END IF;
  IF public.claim_provisioning_job('18000000-0000-0000-0000-0000000000e1', 'worker-b', 300) THEN RAISE EXCEPTION 'T5 FAILED: duplicate claim accepted'; END IF;
  UPDATE public.provisioning_jobs SET claimed_at = NOW() - INTERVAL '10 minutes' WHERE id = '18000000-0000-0000-0000-0000000000e1';
  IF NOT public.claim_provisioning_job('18000000-0000-0000-0000-0000000000e1', 'worker-b', 300) THEN RAISE EXCEPTION 'T5 FAILED: stale lease not reclaimed'; END IF;
  PERFORM public.release_provisioning_job('18000000-0000-0000-0000-0000000000e1');
  IF NOT public.claim_provisioning_job('18000000-0000-0000-0000-0000000000e1', 'worker-c', 300) THEN RAISE EXCEPTION 'T5 FAILED: released job not claimable'; END IF;
  UPDATE public.provisioning_jobs SET status = 'completed', claimed_by = NULL WHERE id = '18000000-0000-0000-0000-0000000000e1';
  IF public.claim_provisioning_job('18000000-0000-0000-0000-0000000000e1', 'worker-d', 300) THEN RAISE EXCEPTION 'T5 FAILED: completed job claimed'; END IF;
  RAISE NOTICE 'T5 PASS job lease';
END $$;
ROLLBACK;

-- cleanup
DELETE FROM public.provisioning_workers WHERE url LIKE 'https://worker.example.com%';
DELETE FROM public.audit_logs WHERE admin_id = '18000000-0000-0000-0000-0000000000a1';
DELETE FROM public.institution_applications WHERE id IN ('18000000-0000-0000-0000-0000000000d1', '18000000-0000-0000-0000-0000000000d2');
DELETE FROM public.platform_admins WHERE id = '18000000-0000-0000-0000-0000000000a1';
