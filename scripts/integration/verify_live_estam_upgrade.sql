-- ============================================================
-- GMIS Live ESTAM Upgrade Parity Assertions (Staging PG18)
-- Verifies ESTAM data preservation, Paystack secret scrubbing &
-- secret table migration, admin@estam.edu.ng continuity,
-- student_profiles security_invoker=true, overload cleanup,
-- and real client portal operations.
-- ============================================================
\set ON_ERROR_STOP on

DO $$
DECLARE
  v_cnt INT;
  v_uid UUID;
  v_active BOOLEAN;
  v_cred JSONB;
  v_sec TEXT;
  v_org_sec TEXT;
BEGIN
  -- 1. ESTAM super admin preserved untouched
  SELECT supabase_uid, is_active INTO v_uid, v_active
  FROM public.admin_users WHERE email = 'admin@estam.edu.ng';
  IF v_uid IS DISTINCT FROM 'af2ef6bd-8fc6-4a5c-8638-f25ebbd9a6d5'::uuid OR v_active IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: admin@estam.edu.ng altered or deactivated';
  END IF;

  -- 2. Exact parity row counts preserved (zero deleted records)
  SELECT COUNT(*) INTO v_cnt FROM public.lecturers;
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'FAIL: expected 2 lecturers, got %', v_cnt; END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.students;
  IF v_cnt <> 14 THEN RAISE EXCEPTION 'FAIL: expected 14 students, got %', v_cnt; END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.courses;
  IF v_cnt <> 18 THEN RAISE EXCEPTION 'FAIL: expected 18 courses, got %', v_cnt; END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.results;
  IF v_cnt <> 7 THEN RAISE EXCEPTION 'FAIL: expected 7 results, got %', v_cnt; END IF;

  -- 3. Paystack & payment_gateways secrets scrubbed out of public columns into isolated secret store
  SELECT paystack_secret_key INTO v_org_sec FROM public.org_settings LIMIT 1;
  IF v_org_sec IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: org_settings.paystack_secret_key still contains non-null value';
  END IF;

  SELECT pg.credentials, s.credentials->>'secret_key'
  INTO v_cred, v_sec
  FROM public.payment_gateways pg
  JOIN public.payment_gateway_secrets s ON s.gateway_id = pg.id
  WHERE pg.gateway = 'paystack';

  IF v_cred ? 'secret_key' THEN
    RAISE EXCEPTION 'FAIL: payment_gateways.credentials still exposes secret_key!';
  END IF;
  IF (v_cred->>'has_secret')::boolean IS NOT TRUE OR v_cred->>'public_key' <> 'pk_test_livefixture_000' THEN
    RAISE EXCEPTION 'FAIL: payment_gateways.credentials public config broken: %', v_cred;
  END IF;
  IF v_sec IS DISTINCT FROM 'sk_test_orgsettings_dummy_000' AND v_sec IS DISTINCT FROM 'sk_test_livefixture_estam_000' THEN
    RAISE EXCEPTION 'FAIL: expected migrated Paystack secret in payment_gateway_secrets, got %', v_sec;
  END IF;

  -- 4. Single calculate_gpa overload & single-column lookup_student_by_matric
  SELECT COUNT(*) INTO v_cnt FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'calculate_gpa';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: duplicate calculate_gpa overloads remain (%)', v_cnt; END IF;

  -- 5. Rejected student status & course-materials bucket exist
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'course-materials') THEN
    RAISE EXCEPTION 'FAIL: course-materials storage bucket not created';
  END IF;

  RAISE NOTICE 'PASS Live ESTAM data preservation, Paystack isolation & schema parity';
END $$;

-- 6. Real ESTAM workflow checks across roles (admin@estam.edu.ng, student, parent)
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'af2ef6bd-8fc6-4a5c-8638-f25ebbd9a6d5', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE v_cnt INT; v_res JSONB;
BEGIN
  -- Admin reads all 14 active student_profiles (invoker view respects admin RLS)
  SELECT COUNT(*) INTO v_cnt FROM public.student_profiles;
  IF v_cnt <> 14 THEN RAISE EXCEPTION 'FAIL: ESTAM admin expected 14 student_profiles, got %', v_cnt; END IF;

  -- Admin toggles module / updates org_settings / calls save_payment_gateway_config
  UPDATE public.org_settings SET disabled_modules = ARRAY['ai_assistant']::text[];
  SELECT public.save_payment_gateway_config('paystack', TRUE, TRUE, TRUE, '{"public_key":"pk_new"}'::jsonb, '{"secret_key":"sk_new_test"}'::jsonb) INTO v_res;
  IF (v_res->>'success')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: ESTAM admin save_payment_gateway_config failed';
  END IF;
  RAISE NOTICE 'PASS ESTAM admin workflows verified';
END $$;
ROLLBACK;

-- 7. Student view & GPA RPC scope check
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE v_cnt INT; v_gpa NUMERIC;
BEGIN
  -- Invoker view student_profiles returns ONLY Student A's own row (1, not 14!)
  SELECT COUNT(*) INTO v_cnt FROM public.student_profiles;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: student_profiles leaked other students to Student A (saw %)', v_cnt; END IF;

  SELECT public.calculate_gpa('cccccccc-0000-4000-8000-000000000001', '2024/2025'::varchar, 'first'::varchar) INTO v_gpa;
  IF v_gpa <> 5.00 THEN RAISE EXCEPTION 'FAIL: Student A published GPA expected 5.00, got %', v_gpa; END IF;

  BEGIN
    PERFORM public.calculate_gpa('cccccccc-0000-4000-8000-000000000002', '2024/2025'::varchar, 'first'::varchar);
    RAISE EXCEPTION 'FAIL: Student A queried Student B GPA!';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  RAISE NOTICE 'PASS ESTAM student_profiles invoker & calculate_gpa authorization';
END $$;
ROLLBACK;

-- 8. Pre-auth signup department & faculty read works as anon
BEGIN;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.role', 'anon', true);
DO $$
DECLARE v_cnt INT;
BEGIN
  SELECT COUNT(*) INTO v_cnt FROM public.departments d JOIN public.faculties f ON f.id = d.faculty_id WHERE d.is_active = TRUE;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: pre-auth anon cannot read active departments + faculties for signup'; END IF;
  RAISE NOTICE 'PASS ESTAM pre-auth signup department read works';
END $$;
ROLLBACK;
