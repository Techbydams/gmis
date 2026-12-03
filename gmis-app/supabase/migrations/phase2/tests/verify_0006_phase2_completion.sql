-- GMIS 0006 verification (staging tenant after 0001 + 0003 + 0004 + 0006)
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0060000-0000-4000-8000-000000000001', 'v6.admin@test.edu',   NOW(), NOW()),
  ('a0060000-0000-4000-8000-000000000002', 'v6.student@test.edu', NOW(), NOW()),
  ('a0060000-0000-4000-8000-000000000003', 'v6.teacher@test.edu', NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('a6000000-0000-4000-8000-000000000001', 'a0060000-0000-4000-8000-000000000001', 'v6.admin@test.edu', 'V6 Admin', 'super_admin', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('c6000000-0000-4000-8000-000000000001', 'a0060000-0000-4000-8000-000000000003', 'v6.teacher@test.edu', 'V6 Teacher', 'V6/T1', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO students (id, supabase_uid, admission_number, email, first_name, last_name, status, email_verified) VALUES
  ('b6000000-0000-4000-8000-000000000001', 'a0060000-0000-4000-8000-000000000002', 'V6-ADM-001', 'v6.student@test.edu', 'V6', 'Pupil', 'active', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO academic_sessions (id, name, start_year, end_year, is_current) VALUES
  ('5e600000-0000-4000-8000-000000000001', 'V6 2030/2031', 2030, 2031, FALSE)
ON CONFLICT DO NOTHING;
INSERT INTO education_stages (id, stage_key, name, age_tier, sort_order) VALUES
  ('57600000-0000-4000-8000-000000000001', 'v6_primary', 'V6 Primary', 'child', 1)
ON CONFLICT DO NOTHING;
INSERT INTO academic_levels (id, stage_id, level_code, name, sequence_order) VALUES
  ('17600000-0000-4000-8000-000000000001', '57600000-0000-4000-8000-000000000001', 'P1', 'Primary 1', 1),
  ('17600000-0000-4000-8000-000000000002', '57600000-0000-4000-8000-000000000001', 'P2', 'Primary 2', 2)
ON CONFLICT DO NOTHING;
INSERT INTO class_sections (id, academic_session_id, stage_id, level_id, section_code, name, capacity) VALUES
  ('c5600000-0000-4000-8000-000000000001', '5e600000-0000-4000-8000-000000000001', '57600000-0000-4000-8000-000000000001', '17600000-0000-4000-8000-000000000001', 'A', 'Primary 1A', 30),
  ('c5600000-0000-4000-8000-000000000002', '5e600000-0000-4000-8000-000000000001', '57600000-0000-4000-8000-000000000001', '17600000-0000-4000-8000-000000000002', 'A', 'Primary 2A', 30)
ON CONFLICT DO NOTHING;
COMMIT;

-- T1: helper functions resolve the caller
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0060000-0000-4000-8000-000000000001', true);
  IF NOT public.is_active_admin() THEN RAISE EXCEPTION 'T1 FAILED admin not detected'; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'a0060000-0000-4000-8000-000000000003', true);
  IF public.is_active_admin() OR public.current_lecturer_id() <> 'c6000000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'T1 FAILED lecturer helper';
  END IF;
  RAISE NOTICE 'T1 PASS caller helpers';
END $$;
ROLLBACK;

-- T2: next_level_id is backfilled from sequence order on re-run of the backfill statement
DO $$ BEGIN
  UPDATE public.academic_levels l
  SET next_level_id = (
    SELECT n.id FROM public.academic_levels n
    WHERE n.stage_id = l.stage_id AND n.sequence_order > l.sequence_order AND n.is_active
    ORDER BY n.sequence_order LIMIT 1)
  WHERE l.id = '17600000-0000-4000-8000-000000000001' AND l.next_level_id IS NULL;
  IF (SELECT next_level_id FROM academic_levels WHERE id = '17600000-0000-4000-8000-000000000001')
     IS DISTINCT FROM '17600000-0000-4000-8000-000000000002' THEN
    RAISE EXCEPTION 'T2 FAILED next level chain';
  END IF;
  RAISE NOTICE 'T2 PASS level progression chain';
END $$;

-- T3: non-admin cannot place students
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0060000-0000-4000-8000-000000000003', true);
DO $$ BEGIN
  PERFORM public.assign_student_enrollment('b6000000-0000-4000-8000-000000000001', '5e600000-0000-4000-8000-000000000001', '17600000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'T3 FAILED teacher placed a student';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'T3 PASS non-admin placement denied';
END $$;
ROLLBACK;

-- T4: admin placement creates one current enrollment, re-placement updates it, mismatched section rejected
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0060000-0000-4000-8000-000000000001', true);
DO $$
DECLARE r JSONB;
BEGIN
  r := public.assign_student_enrollment('b6000000-0000-4000-8000-000000000001', '5e600000-0000-4000-8000-000000000001',
                                        '17600000-0000-4000-8000-000000000001', 'c5600000-0000-4000-8000-000000000001');
  r := public.assign_student_enrollment('b6000000-0000-4000-8000-000000000001', '5e600000-0000-4000-8000-000000000001',
                                        '17600000-0000-4000-8000-000000000002', 'c5600000-0000-4000-8000-000000000002', NULL, NULL, '07');
  IF (SELECT count(*) FROM student_enrollments WHERE student_id = 'b6000000-0000-4000-8000-000000000001' AND is_current) <> 1 THEN
    RAISE EXCEPTION 'T4 FAILED duplicate current enrollment';
  END IF;
  IF (SELECT class_section_id FROM student_enrollments WHERE student_id = 'b6000000-0000-4000-8000-000000000001' AND is_current)
     <> 'c5600000-0000-4000-8000-000000000002' THEN
    RAISE EXCEPTION 'T4 FAILED re-placement not applied';
  END IF;
  IF (SELECT level_id FROM students WHERE id = 'b6000000-0000-4000-8000-000000000001') <> '17600000-0000-4000-8000-000000000002' THEN
    RAISE EXCEPTION 'T4 FAILED students placement not synced';
  END IF;
  BEGIN
    PERFORM public.assign_student_enrollment('b6000000-0000-4000-8000-000000000001', '5e600000-0000-4000-8000-000000000001',
                                             '17600000-0000-4000-8000-000000000001', 'c5600000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'T4 FAILED mismatched section accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  IF (SELECT enrolled FROM section_enrollment_counts WHERE class_section_id = 'c5600000-0000-4000-8000-000000000002') <> 1 THEN
    RAISE EXCEPTION 'T4 FAILED occupancy view';
  END IF;
  RAISE NOTICE 'T4 PASS admin placement, re-placement, validation, occupancy';
END $$;
ROLLBACK;
