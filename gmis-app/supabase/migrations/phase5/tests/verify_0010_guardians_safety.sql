-- GMIS 0010 verification (staging tenant after 0001 … 0010)
-- AC-5.1 M:N guardians + verified codes · AC-5.2 permission-scoped RLS · AC-5.3 age-safe + safety isolation
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0100000-0000-4000-8000-000000000001', 'v10.admin@test.edu',  NOW(), NOW()),
  ('a0100000-0000-4000-8000-000000000002', 'v10.home@test.edu',   NOW(), NOW()),
  ('a0100000-0000-4000-8000-000000000003', 'v10.other@test.edu',  NOW(), NOW()),
  ('a0100000-0000-4000-8000-000000000011', 'v10.minor@test.edu',  NOW(), NOW()),
  ('a0100000-0000-4000-8000-000000000012', 'v10.teen@test.edu',   NOW(), NOW()),
  ('a0100000-0000-4000-8000-000000000021', 'v10.g1@test.edu',     NOW(), NOW()),
  ('a0100000-0000-4000-8000-000000000022', 'v10.g2@test.edu',     NOW(), NOW()),
  ('a0100000-0000-4000-8000-000000000023', 'v10.unconf@test.edu', NULL,  NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('aa100000-0000-4000-8000-000000000001', 'a0100000-0000-4000-8000-000000000001', 'v10.admin@test.edu', 'V10 Admin', 'super_admin', TRUE) ON CONFLICT DO NOTHING;
INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('ca100000-0000-4000-8000-000000000001', 'a0100000-0000-4000-8000-000000000002', 'v10.home@test.edu',  'Homeroom T', 'V10/H', TRUE),
  ('ca100000-0000-4000-8000-000000000002', 'a0100000-0000-4000-8000-000000000003', 'v10.other@test.edu', 'Other T',    'V10/O', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO academic_sessions (id, name, start_year, end_year, is_current) VALUES
  ('5ea00000-0000-4000-8000-000000000001', 'V10 2070/2071', 2070, 2071, FALSE) ON CONFLICT DO NOTHING;
INSERT INTO education_stages (id, stage_key, name, age_tier, sort_order) VALUES
  ('57a00000-0000-4000-8000-000000000001', 'v10_primary', 'V10 Primary', 'child', 1),
  ('57a00000-0000-4000-8000-000000000002', 'v10_senior',  'V10 Senior',  'teen',  2) ON CONFLICT DO NOTHING;
INSERT INTO academic_levels (id, stage_id, level_code, name, sequence_order) VALUES
  ('17a00000-0000-4000-8000-000000000001', '57a00000-0000-4000-8000-000000000001', 'V10P3', 'Primary 3', 3),
  ('17a00000-0000-4000-8000-000000000002', '57a00000-0000-4000-8000-000000000002', 'V10S1', 'SS 1', 1) ON CONFLICT DO NOTHING;
INSERT INTO class_sections (id, academic_session_id, stage_id, level_id, section_code, name, capacity, homeroom_teacher_id) VALUES
  ('c5a00000-0000-4000-8000-000000000001', '5ea00000-0000-4000-8000-000000000001', '57a00000-0000-4000-8000-000000000001',
   '17a00000-0000-4000-8000-000000000001', 'V10P3A', 'Primary 3A', 30, 'ca100000-0000-4000-8000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO students (id, supabase_uid, admission_number, email, first_name, last_name, status, email_verified, stage_id, level_id, class_section_id) VALUES
  ('ba100000-0000-4000-8000-000000000001', 'a0100000-0000-4000-8000-000000000011', 'V10-001', 'v10.minor@test.edu', 'Mini', 'Pupil', 'active', TRUE,
   '57a00000-0000-4000-8000-000000000001', '17a00000-0000-4000-8000-000000000001', 'c5a00000-0000-4000-8000-000000000001'),
  ('ba100000-0000-4000-8000-000000000002', 'a0100000-0000-4000-8000-000000000012', 'V10-002', 'v10.teen@test.edu', 'Tola', 'Senior', 'active', TRUE,
   '57a00000-0000-4000-8000-000000000002', '17a00000-0000-4000-8000-000000000002', NULL)
ON CONFLICT DO NOTHING;
INSERT INTO student_payments (student_id, amount, reference, status) VALUES
  ('ba100000-0000-4000-8000-000000000001', 5000, 'V10-PAY-1', 'success') ON CONFLICT DO NOTHING;
INSERT INTO student_safety_profiles (student_id, allergies, blood_group) VALUES
  ('ba100000-0000-4000-8000-000000000001', 'Peanuts', 'O+') ON CONFLICT DO NOTHING;
-- re-runnable: start every run with no V10 guardian links
DELETE FROM guardians WHERE email LIKE 'v10.%@test.edu';
DELETE FROM rpc_rate_limits WHERE subject LIKE 'a0100000-%';
COMMIT;

-- ── T1 AC-5.1: admin issues codes; guardians claim; one guardian, two stages ──
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000001', true);
CREATE TEMP TABLE v10_codes ON COMMIT DROP AS
SELECT 'g1_minor' AS k, public.create_guardian_link('ba100000-0000-4000-8000-000000000001', 'Guardian One', 'v10.g1@test.edu', NULL, 'aunt',
         '{"can_view_fees": false}'::jsonb)->>'code' AS code
UNION ALL
SELECT 'g1_teen', public.create_guardian_link('ba100000-0000-4000-8000-000000000002', 'Guardian One', 'v10.g1@test.edu', NULL, 'aunt', '{}'::jsonb)->>'code'
UNION ALL
SELECT 'g2_minor', public.create_guardian_link('ba100000-0000-4000-8000-000000000001', 'Guardian Two', 'v10.g2@test.edu', NULL, 'mother',
         '{"is_primary": true}'::jsonb)->>'code'
UNION ALL
SELECT 'unconf', public.create_guardian_link('ba100000-0000-4000-8000-000000000002', 'Unconfirmed', 'v10.unconf@test.edu', NULL, 'uncle', '{}'::jsonb)->>'code';

DO $$
DECLARE n INT; c TEXT;
BEGIN
  -- a non-admin cannot issue codes
  PERFORM set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000021', true);
  BEGIN PERFORM public.create_guardian_link('ba100000-0000-4000-8000-000000000001', 'X', NULL, NULL, 'x', '{}'::jsonb);
        RAISE EXCEPTION 'T1 FAILED non-admin issued a code';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- unverified guardian sees nothing yet
  SELECT count(*) INTO n FROM public.get_my_wards(); IF n <> 0 THEN RAISE EXCEPTION 'T1 FAILED unverified wards=%', n; END IF;

  SELECT code INTO c FROM v10_codes WHERE k = 'g1_minor'; PERFORM public.claim_guardian_with_token(lower(c));
  SELECT code INTO c FROM v10_codes WHERE k = 'g1_teen';  PERFORM public.claim_guardian_with_token(c);
  SELECT count(*) INTO n FROM public.get_my_wards(); IF n <> 2 THEN RAISE EXCEPTION 'T1 FAILED g1 wards=%', n; END IF;

  -- code is single use
  BEGIN PERFORM public.claim_guardian_with_token(c); RAISE EXCEPTION 'T1 FAILED code reused';
  EXCEPTION WHEN no_data_found THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000022', true);
  SELECT code INTO c FROM v10_codes WHERE k = 'g2_minor'; PERFORM public.claim_guardian_with_token(c);
  SELECT count(*) INTO n FROM public.get_my_wards(); IF n <> 1 THEN RAISE EXCEPTION 'T1 FAILED g2 wards=%', n; END IF;
  IF NOT public.is_ward_student('ba100000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'T1 FAILED g2 not a ward'; END IF;

  -- email must be confirmed
  PERFORM set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000023', true);
  SELECT code INTO c FROM v10_codes WHERE k = 'unconf';
  BEGIN PERFORM public.claim_guardian_with_token(c); RAISE EXCEPTION 'T1 FAILED unconfirmed email claimed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;

-- ── T2 AC-5.2: fees hidden for G1 while academics stay ─────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000021', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n FROM public.student_payments WHERE student_id = 'ba100000-0000-4000-8000-000000000001';
  IF n <> 0 THEN RAISE EXCEPTION 'T2 FAILED g1 sees payments (%)', n; END IF;
  IF NOT public.is_ward_student('ba100000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'T2 FAILED g1 lost academics'; END IF;
  SELECT count(*) INTO n FROM public.students WHERE id = 'ba100000-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'T2 FAILED g1 cannot read ward row'; END IF;
  BEGIN PERFORM public.initiate_student_payment('ba100000-0000-4000-8000-000000000001', gen_random_uuid(), 'paystack');
        RAISE EXCEPTION 'T2 FAILED g1 may pay';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000022', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n FROM public.student_payments WHERE student_id = 'ba100000-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'T2 FAILED g2 should see payment (%)', n; END IF;
END $$;
ROLLBACK;

-- ── T3 AC-5.3: safety profile isolation ────────────────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE n INT; who TEXT; expected INT;
BEGIN
  FOR who, expected IN VALUES ('a0100000-0000-4000-8000-000000000001', 1),  -- admin
                              ('a0100000-0000-4000-8000-000000000002', 1),  -- homeroom teacher
                              ('a0100000-0000-4000-8000-000000000022', 1),  -- primary guardian
                              ('a0100000-0000-4000-8000-000000000021', 0),  -- guardian, not primary/emergency
                              ('a0100000-0000-4000-8000-000000000003', 0),  -- other teacher
                              ('a0100000-0000-4000-8000-000000000011', 0)   -- the pupil
  LOOP
    PERFORM set_config('request.jwt.claim.sub', who, true);
    SELECT count(*) INTO n FROM public.student_safety_profiles WHERE student_id = 'ba100000-0000-4000-8000-000000000001';
    IF n <> expected THEN RAISE EXCEPTION 'T3 FAILED safety profile for % = % (want %)', who, n, expected; END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000022', true);
  BEGIN UPDATE public.student_safety_profiles SET allergies = 'none' WHERE student_id = 'ba100000-0000-4000-8000-000000000001';
        GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'T3 FAILED guardian edited safety profile'; END IF;
  END;
END $$;
ROLLBACK;

-- ── T4 AC-5.3: minors blocked from social feed & elections ────────────────
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000012', true);
INSERT INTO public.social_posts (student_id, content) VALUES ('ba100000-0000-4000-8000-000000000002', 'V10 teen post');
SELECT set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000011', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n FROM public.social_posts; IF n <> 0 THEN RAISE EXCEPTION 'T4 FAILED minor reads feed (%)', n; END IF;
  SELECT count(*) INTO n FROM public.elections;    IF n <> 0 THEN RAISE EXCEPTION 'T4 FAILED minor reads elections'; END IF;
  BEGIN INSERT INTO public.social_posts (student_id, content) VALUES ('ba100000-0000-4000-8000-000000000001', 'hi');
        RAISE EXCEPTION 'T4 FAILED minor posted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;

-- ── T5 messages: guardian ↔ teacher only where the teacher teaches the child ─
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000022', true);
INSERT INTO public.guardian_teacher_messages (student_id, guardian_id, lecturer_id, sender_role, body)
VALUES ('ba100000-0000-4000-8000-000000000001', public.current_guardian_id(), 'ca100000-0000-4000-8000-000000000001', 'guardian', 'Hello');
DO $$
BEGIN
  BEGIN
    INSERT INTO public.guardian_teacher_messages (student_id, guardian_id, lecturer_id, sender_role, body)
    VALUES ('ba100000-0000-4000-8000-000000000001', public.current_guardian_id(), 'ca100000-0000-4000-8000-000000000002', 'guardian', 'Hi');
    RAISE EXCEPTION 'T5 FAILED message to unrelated teacher';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000003', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n FROM public.guardian_teacher_messages; IF n <> 0 THEN RAISE EXCEPTION 'T5 FAILED other teacher reads thread'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub', 'a0100000-0000-4000-8000-000000000002', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n FROM public.guardian_teacher_messages; IF n <> 1 THEN RAISE EXCEPTION 'T5 FAILED homeroom teacher thread=%', n; END IF;
END $$;
ROLLBACK;

-- ── T6 no function still checks parent_supabase_uid directly ──────────────
DO $$
DECLARE bad TEXT;
BEGIN
  SELECT string_agg(p.proname, ', ') INTO bad FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname NOT IN ('is_ward_student_with', 'can_read_safety_profile', 'get_my_wards')
    AND (p.prosrc LIKE '%s.parent_supabase_uid = auth.uid()%' OR p.prosrc LIKE '%s.parent_supabase_uid = v_uid%');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'T6 FAILED legacy parent checks left in: %', bad; END IF;
  RAISE NOTICE 'verify_0010: ALL PASS';
END $$;
