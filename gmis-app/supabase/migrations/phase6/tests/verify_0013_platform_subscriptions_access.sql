-- ============================================================
-- GMIS 0013 — platform subscriptions & portal access verification
-- Run on platform staging after 0001 + 0001b + 0002 + 0005 + 0013.
-- Every test runs in its own transaction and rolls back.
-- ============================================================
\set ON_ERROR_STOP on

-- Fixtures (committed, removed at the end)
BEGIN;
INSERT INTO public.platform_admins (id, supabase_uid, email, full_name, role, is_active)
VALUES ('13000000-0000-0000-0000-0000000000a1', '13000000-0000-0000-0000-0000000000b1', 'v13-admin@gmis.test', 'V13 Admin', 'super_admin', TRUE)
ON CONFLICT (email) DO NOTHING;

INSERT INTO public.subscription_plans (id, name, slug, billing_cycle, price_ngn, max_students, max_lecturers, is_active, currency_code, price_minor, plan_key)
VALUES ('13000000-0000-0000-0000-0000000000c1', 'V13 Pro Monthly', 'v13pro-monthly', 'monthly', 35000, 2000, 100, TRUE, 'NGN', 3500000, 'v13pro')
ON CONFLICT (id) DO NOTHING;

-- An org approved AFTER 0013 (not grandfathered) → automatic, unpaid.
INSERT INTO public.organizations (id, name, slug, email, status, supabase_url, supabase_anon_key, access_override)
VALUES ('13000000-0000-0000-0000-0000000000d1', 'V13 Unpaid School', 'v13-unpaid', 'v13@school.test', 'approved', 'https://v13.supabase.co', 'anon-v13', NULL)
ON CONFLICT (id) DO NOTHING;
COMMIT;

-- T1: structure + SECURITY DEFINER hygiene
DO $$
DECLARE v_bad INT;
BEGIN
  PERFORM 'public.org_subscriptions'::regclass;
  PERFORM 'public.org_billing_secrets'::regclass;
  PERFORM 'public.billing_events'::regclass;
  PERFORM 'public.rpc_rate_limits'::regclass;

  SELECT count(*) INTO v_bad FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('set_org_access', 'set_org_plan', 'record_manual_subscription', 'org_portal_access',
                      'is_platform_admin', 'is_platform_admin_mfa', 'platform_admin_id_mfa',
                      'enforce_rate_limit', 'limit_application_submissions', 'check_slug_available')
    AND p.prosecdef
    AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) c WHERE c LIKE 'search_path=%public%pg_catalog%');
  IF v_bad > 0 THEN RAISE EXCEPTION 'T1 FAILED: % definer functions without pinned search_path', v_bad; END IF;

  SELECT count(*) INTO v_bad FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('set_org_access', 'set_org_plan', 'record_manual_subscription', 'enforce_rate_limit', 'platform_admin_id_mfa')
    AND EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
                WHERE a.privilege_type = 'EXECUTE'
                  AND (a.grantee = 0 OR a.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'anon')));
  IF v_bad > 0 THEN RAISE EXCEPTION 'T1 FAILED: % admin RPCs executable by PUBLIC/anon', v_bad; END IF;
  RAISE NOTICE 'T1 PASS structure and definer hygiene';
END $$;

-- T2: grandfathering — every org approved before 0013 is 'open'
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.organizations
             WHERE status = 'approved' AND id <> '13000000-0000-0000-0000-0000000000d1'
               AND public.org_portal_access(id) <> 'open') THEN
    RAISE EXCEPTION 'T2 FAILED: a pre-0013 approved org is not open';
  END IF;
  RAISE NOTICE 'T2 PASS existing schools stay open';
END $$;

-- T3: unpaid automatic school is restricted; the view never says why
BEGIN;
SET LOCAL ROLE anon;
DO $$
DECLARE v_access TEXT; v_cols TEXT;
BEGIN
  SELECT portal_access INTO v_access FROM public.org_public WHERE slug = 'v13-unpaid';
  IF v_access IS DISTINCT FROM 'restricted' THEN RAISE EXCEPTION 'T3 FAILED: unpaid org is %', v_access; END IF;
  SELECT string_agg(column_name, ',') INTO v_cols FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'org_public'
    AND column_name ~ '(payment|billing|subscription|override|reason)';
  IF v_cols IS NOT NULL THEN RAISE EXCEPTION 'T3 FAILED: org_public leaks billing columns: %', v_cols; END IF;
  RAISE NOTICE 'T3 PASS unpaid school restricted, no billing detail exposed';
END $$;
ROLLBACK;

-- T4: anon / authenticated cannot read subscriptions, events or secrets
BEGIN;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM 1 FROM public.org_subscriptions LIMIT 1;
    RAISE EXCEPTION 'T4 FAILED: anon read org_subscriptions';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM 1 FROM public.org_billing_secrets LIMIT 1;
    RAISE EXCEPTION 'T4 FAILED: anon read org_billing_secrets';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'T4a PASS anon blocked from billing tables';
END $$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '13000000-0000-0000-0000-0000000000ff', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"13000000-0000-0000-0000-0000000000ff","aal":"aal2"}', TRUE);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.org_subscriptions) <> 0 THEN RAISE EXCEPTION 'T4 FAILED: non-admin sees subscriptions'; END IF;
  BEGIN
    PERFORM 1 FROM public.org_billing_secrets LIMIT 1;
    RAISE EXCEPTION 'T4 FAILED: authenticated read org_billing_secrets';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.set_org_access('13000000-0000-0000-0000-0000000000d1', 'open', 'x');
    RAISE EXCEPTION 'T4 FAILED: non-admin changed access';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'T4b PASS signed-in non-admin blocked';
END $$;
ROLLBACK;

-- T5: an admin WITHOUT MFA (aal1) cannot use the access RPCs
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '13000000-0000-0000-0000-0000000000b1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"13000000-0000-0000-0000-0000000000b1","aal":"aal1"}', TRUE);
DO $$ BEGIN
  BEGIN
    PERFORM public.set_org_access('13000000-0000-0000-0000-0000000000d1', 'open', 'no mfa');
    RAISE EXCEPTION 'T5 FAILED: aal1 admin changed access';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.organizations SET access_override = 'open' WHERE id = '13000000-0000-0000-0000-0000000000d1';
    RAISE EXCEPTION 'T5 FAILED: direct update of access_override allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'T5 PASS access changes need MFA and the RPC';
END $$;
ROLLBACK;

-- T6: MFA admin — lock (needs reason), open, auto; manual payment opens an auto school
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '13000000-0000-0000-0000-0000000000b1', TRUE);
SELECT set_config('request.jwt.claims', '{"sub":"13000000-0000-0000-0000-0000000000b1","aal":"aal2"}', TRUE);
DO $$
DECLARE v JSONB;
BEGIN
  BEGIN
    PERFORM public.set_org_access('13000000-0000-0000-0000-0000000000d1', 'locked', NULL);
    RAISE EXCEPTION 'T6 FAILED: lock without reason accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  v := public.set_org_access('13000000-0000-0000-0000-0000000000d1', 'open', 'Pilot school');
  IF v->>'portal_access' <> 'open' THEN RAISE EXCEPTION 'T6 FAILED: open override → %', v; END IF;

  v := public.set_org_access('13000000-0000-0000-0000-0000000000d1', 'auto', NULL);
  IF v->>'portal_access' <> 'restricted' THEN RAISE EXCEPTION 'T6 FAILED: auto unpaid → %', v; END IF;

  v := public.record_manual_subscription('13000000-0000-0000-0000-0000000000d1', '13000000-0000-0000-0000-0000000000c1', 1, 'BANK-TRF-001', NULL);
  IF v->>'portal_access' <> 'open' THEN RAISE EXCEPTION 'T6 FAILED: paid auto school → %', v; END IF;

  v := public.set_org_access('13000000-0000-0000-0000-0000000000d1', 'locked', 'Terms breach');
  IF v->>'portal_access' <> 'restricted' THEN RAISE EXCEPTION 'T6 FAILED: master lock ignored on a paid school'; END IF;

  IF (SELECT count(*) FROM public.audit_logs WHERE org_id = '13000000-0000-0000-0000-0000000000d1'
        AND action IN ('ORG_ACCESS_OPEN', 'ORG_ACCESS_AUTO', 'ORG_MANUAL_PAYMENT', 'ORG_ACCESS_LOCKED')) < 4 THEN
    RAISE EXCEPTION 'T6 FAILED: actions not audited server-side';
  END IF;
  RAISE NOTICE 'T6 PASS master override beats payment, payment opens auto schools, all audited';
END $$;
ROLLBACK;

-- T7: lapsed subscription closes after the grace period
BEGIN;
INSERT INTO public.org_subscriptions (org_id, plan_id, status, current_period_end)
VALUES ('13000000-0000-0000-0000-0000000000d1', '13000000-0000-0000-0000-0000000000c1', 'active', NOW() - INTERVAL '3 days')
ON CONFLICT (org_id) DO UPDATE SET status = 'active', current_period_end = NOW() - INTERVAL '3 days';
DO $$ BEGIN
  IF public.org_portal_access('13000000-0000-0000-0000-0000000000d1') <> 'open' THEN
    RAISE EXCEPTION 'T7 FAILED: still inside 7-day grace but restricted';
  END IF;
END $$;
UPDATE public.org_subscriptions SET current_period_end = NOW() - INTERVAL '8 days' WHERE org_id = '13000000-0000-0000-0000-0000000000d1';
DO $$ BEGIN
  IF public.org_portal_access('13000000-0000-0000-0000-0000000000d1') <> 'restricted' THEN
    RAISE EXCEPTION 'T7 FAILED: past grace but still open';
  END IF;
  RAISE NOTICE 'T7 PASS grace period honoured';
END $$;
ROLLBACK;

-- T8: plan limits surface through org_public; anon sees only active plans
BEGIN;
INSERT INTO public.org_subscriptions (org_id, plan_id) VALUES ('13000000-0000-0000-0000-0000000000d1', '13000000-0000-0000-0000-0000000000c1')
ON CONFLICT (org_id) DO UPDATE SET plan_id = EXCLUDED.plan_id;
UPDATE public.subscription_plans SET is_active = FALSE WHERE id = '13000000-0000-0000-0000-0000000000c1';
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF (SELECT plan_max_students FROM public.org_public WHERE slug = 'v13-unpaid') IS DISTINCT FROM 2000 THEN
    RAISE EXCEPTION 'T8 FAILED: plan limit not exposed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.subscription_plans WHERE id = '13000000-0000-0000-0000-0000000000c1') THEN
    RAISE EXCEPTION 'T8 FAILED: anon sees an inactive plan';
  END IF;
  RAISE NOTICE 'T8 PASS limits exposed, inactive plans hidden';
END $$;
ROLLBACK;

-- T9: anonymous application flood is rate limited (6th within the hour fails)
BEGIN;
SET LOCAL ROLE anon;
SELECT set_config('request.headers', '{"cf-connecting-ip":"203.0.113.13"}', TRUE);
DO $$
DECLARE i INT; v_hit BOOLEAN := FALSE;
BEGIN
  FOR i IN 1..6 LOOP
    BEGIN
      PERFORM public.submit_institution_application(jsonb_build_object(
        'name', 'Flood ' || i, 'proposed_slug', 'v13-flood-' || i, 'country', 'Nigeria',
        'admin_name', 'X', 'admin_email', 'x' || i || '@flood.test', 'category_key', 'university',
        'selected_stages', jsonb_build_array('undergraduate')));
    EXCEPTION WHEN others THEN
      IF SQLERRM LIKE 'rate_limited%' THEN v_hit := TRUE; ELSE RAISE; END IF;
    END;
  END LOOP;
  IF NOT v_hit THEN RAISE EXCEPTION 'T9 FAILED: 6 applications in an hour were all accepted'; END IF;
  RAISE NOTICE 'T9 PASS application flood rate limited';
END $$;
ROLLBACK;

-- Cleanup
BEGIN;
DELETE FROM public.audit_logs WHERE org_id = '13000000-0000-0000-0000-0000000000d1';
DELETE FROM public.billing_events WHERE org_id = '13000000-0000-0000-0000-0000000000d1';
DELETE FROM public.org_subscriptions WHERE org_id = '13000000-0000-0000-0000-0000000000d1';
DELETE FROM public.organizations WHERE id = '13000000-0000-0000-0000-0000000000d1';
DELETE FROM public.subscription_plans WHERE id = '13000000-0000-0000-0000-0000000000c1';
DELETE FROM public.platform_admins WHERE id = '13000000-0000-0000-0000-0000000000a1';
DELETE FROM public.rpc_rate_limits WHERE subject = '203.0.113.13';
COMMIT;
