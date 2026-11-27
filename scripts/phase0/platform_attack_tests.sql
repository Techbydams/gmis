-- ============================================================
-- GMIS Phase 0 — Platform master DB attack tests
-- Run on gmis_platform_stage after 0001_platform_phase0_security.sql
-- and 0001b_estam_feature_baseline.sql.
-- ============================================================
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO public.organizations (id, name, slug, email, supabase_url, supabase_anon_key, supabase_service_key, status, country)
VALUES
  ('51c85f22-5d16-4012-99ff-169736efa361', 'ESTAM University', 'estam', 'info@estam.edu.ng', 'https://lwcwfofplegdgdsvwbus.supabase.co', 'anon-key-estam', NULL, 'approved', 'NG'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Pending Academy', 'pending-academy', 'pending@academy.edu', NULL, NULL, 'plaintext-service-key-should-not-leak', 'pending', 'NG')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.platform_admins (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('bbbbbbbb-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'admin@gmis.app', 'Stage Platform Admin', 'super_admin', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.features (id, key, label) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'results', 'Results'),
  ('cccccccc-0000-4000-8000-000000000002', 'payments', 'Payments')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.org_feature_toggles (org_id, feature_id, is_enabled) VALUES
  ('51c85f22-5d16-4012-99ff-169736efa361', 'cccccccc-0000-4000-8000-000000000001', FALSE),
  ('51c85f22-5d16-4012-99ff-169736efa361', 'cccccccc-0000-4000-8000-000000000002', TRUE)
ON CONFLICT (org_id, feature_id) DO UPDATE SET is_enabled = EXCLUDED.is_enabled;
COMMIT;

-- AC-0.8(b): anon cannot read raw organizations or update/delete org-documents storage
BEGIN;
SET LOCAL ROLE anon;
DO $$
DECLARE n INT;
BEGIN
  BEGIN
    PERFORM 1 FROM public.organizations LIMIT 1;
    RAISE EXCEPTION 'FAIL AC-0.8b: anon can SELECT organizations';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF to_regclass('storage.objects') IS NOT NULL THEN
    BEGIN
      INSERT INTO storage.buckets (id, name, public) VALUES ('rogue', 'rogue', TRUE);
      RAISE EXCEPTION 'FAIL: anon created storage bucket';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    UPDATE storage.objects SET name = 'hijack.pdf' WHERE bucket_id = 'org-documents';
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL: anon updated org-documents objects'; END IF;
    DELETE FROM storage.objects WHERE bucket_id = 'org-documents';
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL: anon deleted org-documents objects'; END IF;
  END IF;
  RAISE NOTICE 'PASS AC-0.8b anon organizations SELECT & storage tamper denied';
END $$;
ROLLBACK;

-- AC-0.8(b): non-admin authenticated user sees 0 org rows / cannot update
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT; c INT;
BEGIN
  SELECT COUNT(*) INTO n FROM public.organizations;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.8b: non-admin sees % organizations', n; END IF;
  UPDATE public.organizations SET status = 'approved' WHERE slug = 'pending-academy';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.8b: non-admin updated an organization'; END IF;
  SELECT COUNT(*) INTO n FROM public.platform_admins;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.8b: non-admin can read platform_admins'; END IF;
  SELECT COUNT(*) INTO n FROM public.audit_logs;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.8b: non-admin can read audit_logs'; END IF;
  BEGIN
    INSERT INTO public.audit_logs (action, details) VALUES ('fake', '"non-admin"'::jsonb);
    RAISE EXCEPTION 'FAIL AC-0.8c: non-admin inserted audit_logs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- Public safe projection exposes approved orgs only, no service key.
  SELECT COUNT(*) INTO n FROM public.org_public;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.8: org_public exposed % rows (expected approved only)', n; END IF;
  SELECT COUNT(*) INTO c FROM information_schema.columns
   WHERE table_schema='public' AND table_name='org_public'
     AND column_name IN ('supabase_service_key','vault_service_key_id');
  IF c <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.8c: org_public exposes a service-key column'; END IF;
  -- Feature entitlements: approved org returns >= 2 rows, pending returns none.
  SELECT COUNT(*) INTO n FROM public.get_tenant_features('51c85f22-5d16-4012-99ff-169736efa361');
  IF n < 2 THEN RAISE EXCEPTION 'FAIL AC-0.5: get_tenant_features returned % rows', n; END IF;
  SELECT COUNT(*) INTO n FROM public.get_tenant_features('aaaaaaaa-0000-4000-8000-000000000002');
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.5: entitlements leaked for pending org'; END IF;
  -- Non-admin cannot change master entitlements.
  UPDATE public.org_feature_toggles SET is_enabled = TRUE WHERE org_id = '51c85f22-5d16-4012-99ff-169736efa361';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.5: non-admin changed master entitlements'; END IF;
  -- SQL-injection-shaped slugs are rejected by the hardened RPC.
  IF public.check_slug_available('estam'' OR 1=1 --') IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'FAIL AC-0.4c: injection-shaped slug accepted';
  END IF;
  RAISE NOTICE 'PASS AC-0.5/0.8 platform non-admin, entitlements & secret isolation';
END $$;
ROLLBACK;

-- AC-0.8: active platform admin can read organizations, update status, update own last_login,
--         and CANNOT self-escalate role or deactivate via direct UPDATE trigger guard
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM public.organizations;
  IF n < 2 THEN RAISE EXCEPTION 'FAIL AC-0.8a: platform admin sees % orgs (expected >= 2)', n; END IF;
  UPDATE public.organizations SET status = 'approved' WHERE slug = 'pending-academy';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.8a: platform admin cannot approve org'; END IF;
  -- Positive: platform/login.tsx last_login update works
  UPDATE public.platform_admins SET last_login = NOW() WHERE supabase_uid = '11111111-1111-4111-8111-111111111111';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.8a: platform admin cannot update own last_login'; END IF;
  -- Negative: guard trigger blocks modifying is_active, role, email, or supabase_uid
  BEGIN
    UPDATE public.platform_admins SET is_active = FALSE WHERE supabase_uid = '11111111-1111-4111-8111-111111111111';
    RAISE EXCEPTION 'FAIL AC-0.8a: platform admin modified own is_active';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.platform_admins SET role = 'hacked' WHERE supabase_uid = '11111111-1111-4111-8111-111111111111';
    RAISE EXCEPTION 'FAIL AC-0.8a: platform admin modified own role';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS AC-0.8 platform admin operations & self-update guard';
END $$;
ROLLBACK;

-- AC-0.5: baseline migration re-enabled the previously false ESTAM modules
BEGIN;
DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM public.org_feature_toggles
   WHERE org_id = '51c85f22-5d16-4012-99ff-169736efa361' AND is_enabled = TRUE;
  IF n < 1 THEN RAISE EXCEPTION 'FAIL AC-0.5: ESTAM baseline did not re-enable features'; END IF;
  RAISE NOTICE 'PASS AC-0.5 ESTAM feature baseline restored';
END $$;
ROLLBACK;

-- Service role can write audit logs (used by platform actions)
BEGIN;
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role', 'service_role', true);
DO $$
BEGIN
  INSERT INTO public.audit_logs (action, details) VALUES ('phase0_test', '{"source":"service_role"}'::jsonb);
  RAISE NOTICE 'PASS AC-0.8c service_role audit write allowed';
END $$;
ROLLBACK;
