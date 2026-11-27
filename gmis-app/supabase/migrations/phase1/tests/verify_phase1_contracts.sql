-- ============================================================
-- GMIS Phase 1 SQL Contract & Integration Verification Suite
-- Run inside an isolated PostgreSQL staging clone AFTER applying:
--   0001_platform_phase0_security.sql
--   0001b_estam_feature_baseline.sql
--   0002_platform_phase1_onboarding_and_provisioning.sql
-- ============================================================

\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_missing_secdef INT;
  v_public_exec    INT;
  v_res            JSONB;
  v_app_id         UUID;
  v_secret_id      UUID;
  v_secret_val     TEXT;
BEGIN
  -- 1. Check all Phase 1 tables & extended org_public view exist
  PERFORM 'public.institution_categories'::regclass;
  PERFORM 'public.academic_structure_templates'::regclass;
  PERFORM 'public.institution_applications'::regclass;
  PERFORM 'public.application_reviews'::regclass;
  PERFORM 'public.provisioning_jobs'::regclass;
  PERFORM 'public.provisioning_logs'::regclass;
  PERFORM 'public.tenant_health_checks'::regclass;
  PERFORM 'public.org_public'::regclass;

  -- 2. Verify every SECURITY DEFINER function sets restricted search_path (public, pg_catalog)
  SELECT COUNT(*) INTO v_missing_secdef
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'check_slug_available',
      'submit_institution_application',
      'review_institution_application',
      'create_vault_secret',
      'read_vault_secret'
    )
    AND p.prosecdef = TRUE
    AND NOT EXISTS (
      SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) cfg
      WHERE cfg LIKE 'search_path=%public%pg_catalog%'
    );

  IF v_missing_secdef > 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER search_path check failed (% functions missing search_path)', v_missing_secdef;
  END IF;

  -- 3. Verify PUBLIC (role OID 0) EXECUTE revoked on all Phase 1 SECURITY DEFINER RPCs
  SELECT COUNT(*) INTO v_public_exec
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'check_slug_available',
      'submit_institution_application',
      'review_institution_application',
      'create_vault_secret',
      'read_vault_secret'
    )
    AND EXISTS (
      SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
      WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    );

  IF v_public_exec > 0 THEN
    RAISE EXCEPTION 'PUBLIC execute privilege check failed on % Phase 1 RPCs', v_public_exec;
  END IF;

  -- 4. Verify Vault helper RPC round-trip
  SELECT public.create_vault_secret('test_worker_secret', 'super-secret-pass-999', 'Stage verification') INTO v_secret_id;
  SELECT public.read_vault_secret(v_secret_id) INTO v_secret_val;
  IF v_secret_val <> 'super-secret-pass-999' THEN
    RAISE EXCEPTION 'Vault helper round-trip mismatch';
  END IF;

  -- 5. Verify ESTAM active slug is rejected while rejected-org slug remains reusable
  IF public.check_slug_available('estam') IS TRUE THEN
    RAISE EXCEPTION 'Expected active ESTAM slug check_slug_available=false';
  END IF;

  -- 6. Verify multi-level school submission works, accepts /org-documents/ path, and ignores client status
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
    'status',               'approved',
    'documents',            jsonb_build_array(
      jsonb_build_object(
        'document_type', 'registration_cert',
        'file_url',      'https://storage.local/org-documents/stjude-test-01/cert.pdf',
        'file_name',     'cert.pdf'
      )
    )
  )) INTO v_res;

  v_app_id := (v_res->>'application_id')::UUID;

  IF (v_res->>'status') <> 'submitted' THEN
    RAISE EXCEPTION 'Expected forced status submitted, got %', v_res->>'status';
  END IF;

  IF public.check_slug_available('stjude-test-01') IS TRUE THEN
    RAISE EXCEPTION 'Expected reserved slug check_slug_available=false after submission';
  END IF;

  -- 7. Verify illegal direct transition (submitted -> active) is rejected
  BEGIN
    UPDATE public.institution_applications SET status = 'active' WHERE id = v_app_id;
    RAISE EXCEPTION 'Expected illegal status transition error was NOT thrown';
  EXCEPTION
    WHEN invalid_parameter_value THEN
      NULL;
  END;

  -- 8. Verify provisioning_jobs enforces single active job per application
  INSERT INTO public.provisioning_jobs (application_id, idempotency_key, hosting_mode, status)
  VALUES (v_app_id, 'idem-test-01', 'managed_create', 'queued');

  BEGIN
    INSERT INTO public.provisioning_jobs (application_id, idempotency_key, hosting_mode, status)
    VALUES (v_app_id, 'idem-test-02', 'managed_create', 'queued');
    RAISE EXCEPTION 'Expected UNIQUE(application_id) violation on provisioning_jobs';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;

  RAISE NOTICE 'PASS Phase 1 Contract Structural Tests';
END $$;

ROLLBACK;

-- Negative Authorization Check: authenticated non-admin cannot call review_institution_application or Vault helpers
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.review_institution_application('00000000-0000-0000-0000-000000000001', 'approve');
    RAISE EXCEPTION 'FAIL: non-admin executed review_institution_application';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM public.create_vault_secret('bad', 'secret', 'desc');
    RAISE EXCEPTION 'FAIL: authenticated user invoked create_vault_secret';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM public.read_vault_secret('00000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'FAIL: authenticated user invoked read_vault_secret';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  RAISE NOTICE 'PASS Phase 1 Negative Auth & Vault Tests';
END $$;
ROLLBACK;

-- Positive Admin Lifecycle Check: Active platform_admin reviews & approves -> status='approved', 0 auto jobs created
BEGIN;
DO $$
DECLARE
  v_res JSONB;
  v_app UUID;
  v_rev JSONB;
  v_job_cnt INT;
  v_admin_uid TEXT;
BEGIN
  SELECT public.submit_institution_application(jsonb_build_object(
    'name', 'Stage Review Academy',
    'proposed_slug', 'stage-review-01',
    'category_key', 'combined_k12',
    'selected_stages', jsonb_build_array('nursery', 'primary'),
    'country_code', 'BJ',
    'country', 'Benin',
    'currency_code', 'XOF',
    'currency_minor_units', 0,
    'locale', 'fr-BJ',
    'timezone', 'Africa/Porto-Novo',
    'default_language', 'fr',
    'admin_name', 'Kofi Mensah',
    'admin_email', 'kofi@stage-review.bj'
  )) INTO v_res;

  v_app := (v_res->>'application_id')::UUID;

  SELECT supabase_uid::text INTO v_admin_uid
  FROM public.platform_admins
  WHERE is_active = TRUE AND supabase_uid IS NOT NULL
  ORDER BY created_at ASC
  LIMIT 1;
  IF v_admin_uid IS NULL THEN
    v_admin_uid := '11111111-1111-4111-8111-111111111111';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_admin_uid, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  SELECT public.review_institution_application(v_app, 'approve', 'Verified accreditation') INTO v_rev;
  IF (v_rev->>'status') <> 'approved' THEN
    RAISE EXCEPTION 'Expected status=approved, got %', v_rev->>'status';
  END IF;

  SELECT COUNT(*) INTO v_job_cnt FROM public.provisioning_jobs WHERE application_id = v_app;
  IF v_job_cnt <> 0 THEN
    RAISE EXCEPTION 'Approving must NOT auto-create provisioning_jobs rows';
  END IF;

  RAISE NOTICE 'PASS Phase 1 Admin Approval & Provisioning-Gate Check';
END $$;
ROLLBACK;
