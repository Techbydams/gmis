-- GMIS 0014 verification (staging tenant after 0001 … 0014)
-- Registration windows, course rules (prerequisite, clash, places, credits,
-- fee clearance), adviser approval, course-form verification, opt-in guard,
-- approval chains (add/drop applies changes), ledger and access rules.
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0140000-0000-4000-8000-000000000001', 'v14.admin@test.edu', NOW(), NOW()),
  ('a0140000-0000-4000-8000-000000000002', 'v14.ada@test.edu',   NOW(), NOW()),
  ('a0140000-0000-4000-8000-000000000003', 'v14.ben@test.edu',   NOW(), NOW()),
  ('a0140000-0000-4000-8000-000000000004', 'v14.adv@test.edu',   NOW(), NOW()),
  ('a0140000-0000-4000-8000-000000000005', 'v14.adv2@test.edu',  NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('aa140000-0000-4000-8000-000000000001', 'a0140000-0000-4000-8000-000000000001', 'v14.admin@test.edu', 'V14 Admin', 'super_admin', TRUE) ON CONFLICT DO NOTHING;
INSERT INTO departments (id, name, code) VALUES
  ('de140000-0000-4000-8000-000000000001', 'V14 Computing', 'V14CMP'),
  ('de140000-0000-4000-8000-000000000002', 'V14 Law', 'V14LAW') ON CONFLICT DO NOTHING;
INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('cb140000-0000-4000-8000-000000000001', 'a0140000-0000-4000-8000-000000000004', 'v14.adv@test.edu',  'Adviser One', 'V14/A1', TRUE),
  ('cb140000-0000-4000-8000-000000000002', 'a0140000-0000-4000-8000-000000000005', 'v14.adv2@test.edu', 'Adviser Two', 'V14/A2', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO students (id, matric_number, email, first_name, last_name, status, email_verified, supabase_uid, department_id, level) VALUES
  ('bb140000-0000-4000-8000-000000000001', 'V14/0001', 'v14.ada@test.edu', 'Ada', 'Reg', 'active', TRUE, 'a0140000-0000-4000-8000-000000000002', 'de140000-0000-4000-8000-000000000001', '200'),
  ('bb140000-0000-4000-8000-000000000002', 'V14/0002', 'v14.ben@test.edu', 'Ben', 'Reg', 'active', TRUE, 'a0140000-0000-4000-8000-000000000003', 'de140000-0000-4000-8000-000000000001', '200')
ON CONFLICT DO NOTHING;
INSERT INTO courses (id, course_code, course_name, credit_units, department_id, level, semester, max_students, is_active) VALUES
  ('c0140000-0000-4000-8000-000000000001', 'V14-101', 'Intro',        3, 'de140000-0000-4000-8000-000000000001', '100', 'First', NULL, TRUE),
  ('c0140000-0000-4000-8000-000000000002', 'V14-201', 'Needs Intro',  3, 'de140000-0000-4000-8000-000000000001', '200', 'First', NULL, TRUE),
  ('c0140000-0000-4000-8000-000000000003', 'V14-202', 'Mon 9-11',     3, 'de140000-0000-4000-8000-000000000001', '200', 'First', NULL, TRUE),
  ('c0140000-0000-4000-8000-000000000004', 'V14-203', 'Mon 10-12',    3, 'de140000-0000-4000-8000-000000000001', '200', 'First', NULL, TRUE),
  ('c0140000-0000-4000-8000-000000000005', 'V14-204', 'One seat',     3, 'de140000-0000-4000-8000-000000000001', '200', 'First', 1,    TRUE),
  ('c0140000-0000-4000-8000-000000000006', 'V14-205', 'Big',         12, 'de140000-0000-4000-8000-000000000001', '200', 'First', NULL, TRUE),
  ('c0140000-0000-4000-8000-000000000007', 'V14-206', 'Later add',    2, 'de140000-0000-4000-8000-000000000001', '200', 'First', NULL, TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO fee_types (id, name) VALUES ('fe140000-0000-4000-8000-000000000001', 'V14 Tuition') ON CONFLICT DO NOTHING;
INSERT INTO fee_structure (id, fee_type_id, name, amount, session, level, is_active) VALUES
  ('f5140000-0000-4000-8000-000000000001', 'fe140000-0000-4000-8000-000000000001', 'V14 Tuition', 900.00, 'V14S', '200', TRUE) ON CONFLICT DO NOTHING;

-- re-runnable
DELETE FROM approval_requests WHERE student_id IN ('bb140000-0000-4000-8000-000000000001','bb140000-0000-4000-8000-000000000002');
DELETE FROM student_term_registrations WHERE student_id IN ('bb140000-0000-4000-8000-000000000001','bb140000-0000-4000-8000-000000000002');
DELETE FROM semester_registrations WHERE student_id IN ('bb140000-0000-4000-8000-000000000001','bb140000-0000-4000-8000-000000000002');
DELETE FROM student_payments WHERE student_id IN ('bb140000-0000-4000-8000-000000000001','bb140000-0000-4000-8000-000000000002');
DELETE FROM results WHERE student_id = 'bb140000-0000-4000-8000-000000000001';
DELETE FROM timetable WHERE course_id::TEXT LIKE 'c0140000-%';
DELETE FROM course_prerequisites WHERE course_id::TEXT LIKE 'c0140000-%';
DELETE FROM academic_windows WHERE label LIKE 'V14 %';
DELETE FROM academic_advisers WHERE lecturer_id::TEXT LIKE 'cb140000-%';
DELETE FROM registration_rules WHERE level = '200';
DELETE FROM rpc_rate_limits WHERE subject LIKE 'a0140000-%';
UPDATE org_settings SET enforce_registration_rules = FALSE;

INSERT INTO course_prerequisites (course_id, prerequisite_course_id) VALUES ('c0140000-0000-4000-8000-000000000002', 'c0140000-0000-4000-8000-000000000001');
INSERT INTO timetable (course_id, day_of_week, start_time, end_time, session, semester) VALUES
  ('c0140000-0000-4000-8000-000000000003', 'monday', '09:00', '11:00', 'V14S', 'First'),
  ('c0140000-0000-4000-8000-000000000004', 'monday', '10:00', '12:00', 'V14S', 'First');
INSERT INTO registration_rules (level, min_credits, max_credits, max_extra_credits, requires_approval, clearance_fee_type_ids)
VALUES ('200', 6, 15, 6, TRUE, ARRAY['fe140000-0000-4000-8000-000000000001'::UUID]);
INSERT INTO academic_advisers (lecturer_id, department_id, level) VALUES
  ('cb140000-0000-4000-8000-000000000001', 'de140000-0000-4000-8000-000000000001', '200'),
  ('cb140000-0000-4000-8000-000000000002', 'de140000-0000-4000-8000-000000000002', NULL);
-- Ben already holds the single seat in V14-204
INSERT INTO semester_registrations (student_id, course_id, session, semester, status)
VALUES ('bb140000-0000-4000-8000-000000000002', 'c0140000-0000-4000-8000-000000000005', 'V14S', 'First', 'registered');
COMMIT;

-- ── T1 window closed ─────────────────────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000002', true);
  BEGIN PERFORM public.save_course_registration('V14S', 'First semester', ARRAY['c0140000-0000-4000-8000-000000000003'::UUID], FALSE);
        RAISE EXCEPTION 'T1 FAILED saved with no window';
  EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM NOT LIKE 'window_closed%' THEN RAISE; END IF; END;
END $$;
COMMIT;

INSERT INTO academic_windows (window_type, label, session, semester, opens_at, closes_at)
VALUES ('course_registration', 'V14 registration', 'V14S', 'First', NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day');

-- ── T2 course rules ──────────────────────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB; ctx JSONB;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000002', true);
  ctx := public.get_registration_context('V14S', 'First');
  IF ctx->'window' IS NULL OR (ctx->'rules'->>'max_credits')::INT <> 15 THEN RAISE EXCEPTION 'T2 FAILED context %', ctx->'rules'; END IF;
  IF (ctx->'fee_clearance'->>'cleared')::BOOLEAN THEN RAISE EXCEPTION 'T2 FAILED fees cleared before payment'; END IF;

  r := public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000002'::UUID], FALSE);
  IF (r->>'ok')::BOOLEAN OR r->'problems'->0->>'code' <> 'prerequisite' THEN RAISE EXCEPTION 'T2 FAILED prerequisite %', r; END IF;
  r := public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000003'::UUID, 'c0140000-0000-4000-8000-000000000004'::UUID], FALSE);
  IF (r->>'ok')::BOOLEAN OR r->'problems'->0->>'code' <> 'clash' THEN RAISE EXCEPTION 'T2 FAILED clash %', r; END IF;
  r := public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000005'::UUID], FALSE);
  IF (r->>'ok')::BOOLEAN OR r->'problems'->0->>'code' <> 'full' THEN RAISE EXCEPTION 'T2 FAILED places %', r; END IF;
  r := public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000003'::UUID, 'c0140000-0000-4000-8000-000000000006'::UUID, 'c0140000-0000-4000-8000-000000000007'::UUID], FALSE);
  IF (r->>'ok')::BOOLEAN OR r->'problems'->0->>'code' <> 'over_limit' THEN RAISE EXCEPTION 'T2 FAILED credit limit %', r; END IF;

  r := public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000003'::UUID, 'c0140000-0000-4000-8000-000000000007'::UUID], FALSE);
  IF NOT (r->>'ok')::BOOLEAN OR r->>'status' <> 'draft' OR (r->>'total_credits')::INT <> 5 THEN RAISE EXCEPTION 'T2 FAILED draft %', r; END IF;
  r := public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000003'::UUID, 'c0140000-0000-4000-8000-000000000007'::UUID], TRUE);
  IF (r->>'ok')::BOOLEAN OR r->'problems'->0->>'code' <> 'under_limit' THEN RAISE EXCEPTION 'T2 FAILED minimum %', r; END IF;
  r := public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000003'::UUID, 'c0140000-0000-4000-8000-000000000006'::UUID], TRUE);
  IF (r->>'ok')::BOOLEAN OR r->'problems'->0->>'code' <> 'fees' THEN RAISE EXCEPTION 'T2 FAILED fee clearance %', r; END IF;
END $$;
COMMIT;

-- Fee paid (written server-side, as verify-payment would)
INSERT INTO student_payments (student_id, fee_type_id, fee_structure_id, amount, reference, status, session, gateway, currency_code)
VALUES ('bb140000-0000-4000-8000-000000000001', 'fe140000-0000-4000-8000-000000000001', 'f5140000-0000-4000-8000-000000000001', 900, 'GMIS-V14PAID0000000000000000000001', 'success', 'V14S', 'paystack', 'USD');

BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB; n INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000002', true);
  r := public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000003'::UUID, 'c0140000-0000-4000-8000-000000000006'::UUID], TRUE);
  IF NOT (r->>'ok')::BOOLEAN OR r->>'status' <> 'submitted' THEN RAISE EXCEPTION 'T2 FAILED submit %', r; END IF;
  BEGIN PERFORM public.save_course_registration('V14S', 'First', ARRAY['c0140000-0000-4000-8000-000000000003'::UUID], FALSE);
        RAISE EXCEPTION 'T2 FAILED edited after submit';
  EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM NOT LIKE 'locked%' THEN RAISE; END IF; END;
  SELECT count(*) INTO n FROM public.semester_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001' AND status = 'registered';
  IF n <> 2 THEN RAISE EXCEPTION 'T2 FAILED stored % courses', n; END IF;

  -- another learner sees nothing of Ada's
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000003', true);
  SELECT count(*) INTO n FROM public.student_term_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001';
  IF n <> 0 THEN RAISE EXCEPTION 'T2 FAILED other learner sees the registration'; END IF;
  BEGIN PERFORM public.get_student_ledger('bb140000-0000-4000-8000-000000000001');
        RAISE EXCEPTION 'T2 FAILED other learner read ledger';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;

-- ── T3 adviser approval + course-form verification ───────────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_id UUID; r JSONB; n INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000001', true);
  SELECT id INTO v_id FROM public.student_term_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001';
  IF v_id IS NULL THEN RAISE EXCEPTION 'T3 FAILED admin cannot see the registration'; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000005', true);  -- adviser of another department
  SELECT count(*) INTO n FROM public.semester_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001';
  IF n <> 0 THEN RAISE EXCEPTION 'T3 FAILED other adviser sees courses'; END IF;
  BEGIN PERFORM public.decide_term_registration(v_id, TRUE, NULL);
        RAISE EXCEPTION 'T3 FAILED wrong adviser decided';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000002', true);  -- the learner
  BEGIN PERFORM public.decide_term_registration(v_id, TRUE, NULL);
        RAISE EXCEPTION 'T3 FAILED learner approved own registration';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000004', true);  -- correct adviser
  SELECT count(*) INTO n FROM public.semester_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001';
  IF n < 2 THEN RAISE EXCEPTION 'T3 FAILED adviser cannot see advisee courses'; END IF;
  SELECT count(*) INTO n FROM public.students WHERE id = 'bb140000-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'T3 FAILED adviser cannot see advisee'; END IF;
  r := public.decide_term_registration(v_id, TRUE, NULL);
  IF r->>'status' <> 'approved' THEN RAISE EXCEPTION 'T3 FAILED approve %', r; END IF;
END $$;
COMMIT;

BEGIN;
SET LOCAL ROLE anon;
DO $$
DECLARE v_code TEXT; r JSONB;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT form_code INTO v_code FROM public.student_term_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001';
  RAISE EXCEPTION 'T3 FAILED anon read term registrations';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
COMMIT;
DO $$
DECLARE v_code TEXT; r JSONB;
BEGIN
  SELECT form_code INTO v_code FROM student_term_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001';
  PERFORM set_config('gmis.v14_code', v_code, false);
  IF v_code IS NULL THEN RAISE EXCEPTION 'T3 FAILED no form code'; END IF;
END $$;
BEGIN;
SET LOCAL ROLE anon;
DO $$
DECLARE r JSONB;
BEGIN
  r := public.verify_course_form(current_setting('gmis.v14_code'));
  IF NOT (r->>'valid')::BOOLEAN OR r->>'identifier' NOT LIKE '%0001' OR r->>'identifier' LIKE 'V14%' OR jsonb_array_length(r->'courses') <> 2 THEN
    RAISE EXCEPTION 'T3 FAILED verify %', r; END IF;
  r := public.verify_course_form('NOTAREALCODE');
  IF (r->>'valid')::BOOLEAN THEN RAISE EXCEPTION 'T3 FAILED bogus code valid'; END IF;
END $$;
COMMIT;

-- ── T4 opt-in guard on direct writes ─────────────────────────
UPDATE org_settings SET enforce_registration_rules = TRUE;
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000003', true);
  BEGIN
    INSERT INTO public.semester_registrations (student_id, course_id, session, semester)
    VALUES ('bb140000-0000-4000-8000-000000000002', 'c0140000-0000-4000-8000-000000000003', 'V14S', 'First');
    RAISE EXCEPTION 'T4 FAILED direct insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;

-- ── T5 approval chain: add/drop applies on final approval ────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000002', true);
  BEGIN PERFORM public.submit_approval_request('add_drop', 'I need to swap one course please',
          '{"session":"V14S","semester":"First","add":["c0140000-0000-4000-8000-000000000007"],"drop":["c0140000-0000-4000-8000-000000000006"]}');
        RAISE EXCEPTION 'T5 FAILED add/drop outside its window';
  EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM NOT LIKE 'window_closed%' THEN RAISE; END IF; END;
END $$;
COMMIT;
INSERT INTO academic_windows (window_type, label, session, semester, opens_at, closes_at)
VALUES ('add_drop', 'V14 add/drop', 'V14S', 'First', NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day');

BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB; v_id UUID; n INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000002', true);
  r := public.submit_approval_request('add_drop', 'I need to swap one course please',
        '{"session":"V14S","semester":"First","add":["c0140000-0000-4000-8000-000000000007"],"drop":["c0140000-0000-4000-8000-000000000006"]}');
  v_id := (r->>'id')::UUID;
  IF (r->>'steps')::INT <> 2 THEN RAISE EXCEPTION 'T5 FAILED steps %', r; END IF;
  BEGIN PERFORM public.decide_approval_step(v_id, TRUE, NULL);
        RAISE EXCEPTION 'T5 FAILED learner decided own request';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000004', true);  -- adviser: step 1
  r := public.decide_approval_step(v_id, TRUE, NULL);
  IF r->>'status' <> 'pending' THEN RAISE EXCEPTION 'T5 FAILED step 1 %', r; END IF;
  BEGIN PERFORM public.decide_approval_step(v_id, TRUE, NULL);
        RAISE EXCEPTION 'T5 FAILED adviser decided the admin step';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000001', true);  -- admin: step 2
  r := public.decide_approval_step(v_id, TRUE, NULL);
  IF r->>'status' <> 'approved' THEN RAISE EXCEPTION 'T5 FAILED final %', r; END IF;
  SELECT count(*) INTO n FROM public.semester_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001'
    AND status = 'registered' AND course_id IN ('c0140000-0000-4000-8000-000000000003', 'c0140000-0000-4000-8000-000000000007');
  IF n <> 2 THEN RAISE EXCEPTION 'T5 FAILED add/drop not applied (% rows)', n; END IF;
  SELECT total_credits INTO n FROM public.student_term_registrations WHERE student_id = 'bb140000-0000-4000-8000-000000000001';
  IF n <> 5 THEN RAISE EXCEPTION 'T5 FAILED credits not recalculated (%)', n; END IF;
END $$;
COMMIT;

-- ── T6 ledger + privileges ───────────────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0140000-0000-4000-8000-000000000002', true);
  r := public.get_student_ledger('bb140000-0000-4000-8000-000000000001');
  IF (r->>'total_paid')::NUMERIC <> 900 OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'items') i
       WHERE i->>'name' = 'V14 Tuition' AND (i->>'paid')::NUMERIC = 900) THEN RAISE EXCEPTION 'T6 FAILED ledger %', r; END IF;
END $$;
COMMIT;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.save_course_registration(text,text,uuid[],boolean)', 'execute') THEN RAISE EXCEPTION 'T6 FAILED anon can register'; END IF;
  IF has_function_privilege('anon', 'public.decide_approval_step(uuid,boolean,text)', 'execute') THEN RAISE EXCEPTION 'T6 FAILED anon can decide'; END IF;
  IF has_table_privilege('authenticated', 'public.student_term_registrations', 'insert') THEN RAISE EXCEPTION 'T6 FAILED clients can write term registrations'; END IF;
  IF has_table_privilege('authenticated', 'public.approval_steps', 'update') THEN RAISE EXCEPTION 'T6 FAILED clients can write approval steps'; END IF;
  RAISE NOTICE 'verify_0014: ALL PASS';
END $$;

UPDATE org_settings SET enforce_registration_rules = FALSE;
