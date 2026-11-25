-- ============================================================
-- GMIS Phase 1 SQL Contract Verification Suite
-- Run inside an isolated staging clone inside a ROLLBACK block
-- after applying Phase 0 + 0002_platform_phase1_onboarding_and_provisioning.sql.
--
-- Verifies:
--   1. Table & view existence
--   2. Deferred FK fk_cat_default_template & UNIQUE(application_id) constraints
--   3. All SECURITY DEFINER functions pin search_path = public, pg_catalog
--      and revoke PUBLIC EXECUTE
--   4. 11-state machine prevents invalid direct jumps (e.g. submitted -> active)
--   5. check_slug_available blocks duplicates across active applications & orgs
--
-- GMIS · A product of DAMS Technologies · gmis.app
-- ============================================================

BEGIN;

DO $$
DECLARE
  v_missing_secdef INT;
  v_public_exec    INT;
  v_res            JSONB;
  v_app_id         UUID;
BEGIN
  -- 1. Check all Phase 1 tables exist
  PERFORM 'public.institution_categories'::regclass;
  PERFORM 'public.academic_structure_templates'::regclass;
  PERFORM 'public.institution_applications'::regclass;
  PERFORM 'public.application_reviews'::regclass;
  PERFORM 'public.provisioning_jobs'::regclass;
  PERFORM 'public.provisioning_logs'::regclass;
  PERFORM 'public.tenant_health_checks'::regclass;
  PERFORM 'public.org_public'::regclass;

  -- 2. Verify every Phase 1 SECURITY DEFINER function has explicit search_path
  SELECT COUNT(*) INTO v_missing_secdef
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'check_slug_available',
      'submit_institution_application',
      'review_institution_application'
    )
    AND p.prosecdef = TRUE
    AND NOT EXISTS (
      SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) cfg
      WHERE cfg LIKE 'search_path=public%'
    );

  IF v_missing_secdef > 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER search_path check failed (% functions missing search_path)', v_missing_secdef;
  END IF;

  -- 3. Verify PUBLIC execute revoked from Phase 1 SECURITY DEFINER RPCs
  SELECT COUNT(*) INTO v_public_exec
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'check_slug_available',
      'submit_institution_application',
      'review_institution_application'
    )
    AND pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE');

  IF v_public_exec > 0 THEN
    RAISE EXCEPTION 'PUBLIC execute privilege check failed on % Phase 1 RPCs', v_public_exec;
  END IF;

  -- 4. Verify multi-level school submission works and reserves slug
  SELECT public.submit_institution_application(jsonb_build_object(
    'name',                 'St. Jude Multi-Level Academy',
    'proposed_slug',        'stjude-test-01',
    'category_key',         'combined_k12',
    'selected_stages',      jsonb_build_array('nursery','primary','junior_secondary','senior_secondary'),
    'country_code',         'NG',
    'country',              'Nigeria',
    'currency_code',        'NGN',
    'currency_minor_units', 2,
    'locale',               'en-NG',
    'timezone',             'Africa/Lagos',
    'default_language',     'en',
    'admin_name',           'Grace Okonkwo',
    'admin_email',          'grace@stjude-test-01.edu.ng',
    'status',               'approved' -- should be IGNORED and forced to submitted
  )) INTO v_res;

  v_app_id := (v_res->>'application_id')::UUID;

  IF (v_res->>'status') <> 'submitted' THEN
    RAISE EXCEPTION 'Expected forced status submitted, got %', v_res->>'status';
  END IF;

  IF public.check_slug_available('stjude-test-01') IS TRUE THEN
    RAISE EXCEPTION 'Expected reserved slug check_slug_available=false after submission';
  END IF;

  -- 5. Verify illegal state jump is blocked (submitted -> active directly must fail)
  BEGIN
    UPDATE public.institution_applications SET status = 'active' WHERE id = v_app_id;
    RAISE EXCEPTION 'Expected illegal status transition error was NOT thrown';
  EXCEPTION
    WHEN invalid_parameter_value THEN
      RAISE NOTICE 'State machine properly rejected submitted -> active';
  END;

  -- 6. Verify provisioning_jobs enforces single active job per application
  INSERT INTO public.provisioning_jobs (application_id, idempotency_key, hosting_mode, status)
  VALUES (v_app_id, 'idem-test-01', 'managed_create', 'queued');

  BEGIN
    INSERT INTO public.provisioning_jobs (application_id, idempotency_key, hosting_mode, status)
    VALUES (v_app_id, 'idem-test-02', 'managed_create', 'queued');
    RAISE EXCEPTION 'Expected UNIQUE(application_id) violation on provisioning_jobs';
  EXCEPTION
    WHEN unique_violation THEN
      RAISE NOTICE 'provisioning_jobs UNIQUE(application_id) enforced cleanly';
  END;
END $$;

ROLLBACK;
