-- ============================================================
-- GMIS Live Platform Upgrade Parity Assertions (Staging PG18)
-- Verifies data preservation, dynamic damstech@gmis.app UID mapping,
-- ESTAM feature toggles, audit_logs jsonb writes, and non-admin blocking.
-- ============================================================
\set ON_ERROR_STOP on

DO $$
DECLARE
  v_cnt INT;
  v_uid UUID;
  v_proj TEXT;
BEGIN
  -- 1. Existing legacy admin preserved untouched
  SELECT COUNT(*) INTO v_cnt FROM public.platform_admins
  WHERE id = '621dc312-43ee-402a-9ff0-c7d70f115c0c'
    AND email = 'admin@damstechnologies.com'
    AND is_active = TRUE;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAIL: legacy admin@damstechnologies.com row was altered or lost';
  END IF;

  -- 2. Confirmed damstech@gmis.app dynamically mapped from auth.users
  SELECT supabase_uid INTO v_uid FROM public.platform_admins
  WHERE lower(email) = 'damstech@gmis.app' AND is_active = TRUE AND role = 'super_admin';
  IF v_uid IS DISTINCT FROM '4daa5d99-6477-4ca2-add6-06ada8482c36'::uuid THEN
    RAISE EXCEPTION 'FAIL: damstech@gmis.app not dynamically mapped to confirmed auth UID (got %)', v_uid;
  END IF;

  -- 3. Unconfirmed email MUST NOT be auto-linked
  SELECT COUNT(*) INTO v_cnt FROM public.platform_admins WHERE lower(email) = 'unconfirmed.admin@gmis.app';
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL: unconfirmed user was incorrectly granted platform_admins access';
  END IF;

  -- 4. ESTAM org, project id, documents, plans, backup & toggles preserved/aligned
  SELECT supabase_project_id INTO v_proj FROM public.organizations WHERE id = '51c85f22-5d16-4012-99ff-169736efa361';
  IF v_proj IS DISTINCT FROM 'lwcwfofplegdgdsvwbus' THEN
    RAISE EXCEPTION 'FAIL: ESTAM supabase_project_id not backfilled cleanly (got %)', v_proj;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public._phase0_estam_toggle_backup_20261125;
  IF v_cnt <> 30 THEN
    RAISE EXCEPTION 'FAIL: ESTAM backup table expected 30 rows, got %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.org_feature_toggles WHERE org_id = '51c85f22-5d16-4012-99ff-169736efa361' AND is_enabled = TRUE;
  IF v_cnt < 27 THEN
    RAISE EXCEPTION 'FAIL: ESTAM enabled toggle count expected >= 27, got %', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.organization_documents WHERE org_id = '51c85f22-5d16-4012-99ff-169736efa361';
  IF v_cnt <> 3 THEN
    RAISE EXCEPTION 'FAIL: organization_documents count expected 3, got %', v_cnt;
  END IF;

  RAISE NOTICE 'PASS Live Platform data & dynamic admin mapping invariants';
END $$;

-- 5. Full E2E onboarding -> review_institution_application -> audit_logs(details jsonb) check as damstech@gmis.app
BEGIN;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.role', 'anon', true);
DO $$
DECLARE v_app JSONB; v_cat_cnt INT; v_tpl_cnt INT;
BEGIN
  -- Verify pre-auth /register catalog loads cleanly as anon WITHOUT touching platform_admins
  SELECT COUNT(*) INTO v_cat_cnt FROM public.institution_categories WHERE is_active = TRUE;
  SELECT COUNT(*) INTO v_tpl_cnt FROM public.academic_structure_templates WHERE is_active = TRUE;
  IF v_cat_cnt < 5 OR v_tpl_cnt < 5 THEN
    RAISE EXCEPTION 'FAIL: anon catalog query returned % categories, % templates', v_cat_cnt, v_tpl_cnt;
  END IF;

  SELECT public.submit_institution_application(jsonb_build_object(
    'name', 'Parity College London',
    'proposed_slug', 'parity-london',
    'category_key', 'combined_k12',
    'selected_stages', jsonb_build_array('primary', 'senior_secondary'),
    'hosting_mode', 'managed_create',
    'country_code', 'GB',
    'country', 'United Kingdom',
    'currency_code', 'GBP',
    'currency_minor_units', 2,
    'locale', 'en-GB',
    'timezone', 'Europe/London',
    'default_language', 'en',
    'date_format', 'DD/MM/YYYY',
    'admin_name', 'Jane Doe',
    'admin_email', 'jane@parity-london.ac.uk',
    'documents', jsonb_build_array(
      jsonb_build_object('document_type', 'registration_cert', 'file_url', 'https://storage.local/org-documents/parity/cert.pdf', 'file_name', 'cert.pdf')
    )
  )) INTO v_app;
  PERFORM set_config('gmis.test_app_id', v_app->>'application_id', true);
END $$;

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '4daa5d99-6477-4ca2-add6-06ada8482c36', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE
  v_app_id UUID := current_setting('gmis.test_app_id')::UUID;
  v_rev JSONB;
  v_n INT;
BEGIN
  -- platform/login.tsx last_login update works
  UPDATE public.platform_admins SET last_login = NOW() WHERE supabase_uid = '4daa5d99-6477-4ca2-add6-06ada8482c36';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'FAIL: damstech@gmis.app could not update own last_login'; END IF;

  -- Review RPC transitions + writes jsonb audit_logs.details cleanly
  PERFORM public.review_institution_application(v_app_id, 'start_review', 'Review started');
  SELECT public.review_institution_application(v_app_id, 'approve', 'Verified docs') INTO v_rev;
  IF v_rev->>'status' <> 'approved' THEN
    RAISE EXCEPTION 'FAIL: expected approved, got %', v_rev->>'status';
  END IF;

  SELECT COUNT(*) INTO v_n FROM public.audit_logs WHERE action = 'APPLICATION_APPROVED';
  IF v_n <> 1 THEN RAISE EXCEPTION 'FAIL: audit_logs entry missing after review RPC'; END IF;

  -- Direct client audit_logs write from platform dashboard succeeds for damstech@gmis.app
  INSERT INTO public.audit_logs (admin_id, action, details)
  VALUES ('621dc312-43ee-402a-9ff0-c7d70f115c0c', 'MANUAL_CHECK', '{"ok":true}'::jsonb);

  RAISE NOTICE 'PASS Live Platform E2E damstech@gmis.app login, review RPC & audit_logs jsonb';
END $$;
ROLLBACK;
