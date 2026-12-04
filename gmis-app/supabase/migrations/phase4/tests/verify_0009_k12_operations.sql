-- GMIS 0009 verification (staging tenant after 0001 + 0003 + 0004 + 0006 + 0007 + 0008 + 0009)
-- AC-4.1 capacity · AC-4.2 teacher least privilege · AC-4.3 assignments · AC-4.4 timetable conflicts
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0090000-0000-4000-8000-000000000001', 'v9.admin@test.edu', NOW(), NOW()),
  ('a0090000-0000-4000-8000-000000000002', 'v9.teach.a@test.edu', NOW(), NOW()),
  ('a0090000-0000-4000-8000-000000000003', 'v9.teach.b@test.edu', NOW(), NOW()),
  ('a0090000-0000-4000-8000-000000000011', 'v9.pupil.a@test.edu', NOW(), NOW()),
  ('a0090000-0000-4000-8000-000000000012', 'v9.pupil.b@test.edu', NOW(), NOW()),
  ('a0090000-0000-4000-8000-000000000013', 'v9.pupil.c@test.edu', NOW(), NOW()),
  ('a0090000-0000-4000-8000-000000000021', 'v9.parent.a@test.edu', NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('a9000000-0000-4000-8000-000000000001', 'a0090000-0000-4000-8000-000000000001', 'v9.admin@test.edu', 'V9 Admin', 'super_admin', TRUE) ON CONFLICT DO NOTHING;
INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('c9000000-0000-4000-8000-000000000001', 'a0090000-0000-4000-8000-000000000002', 'v9.teach.a@test.edu', 'Teacher A', 'V9/TA', TRUE),
  ('c9000000-0000-4000-8000-000000000002', 'a0090000-0000-4000-8000-000000000003', 'v9.teach.b@test.edu', 'Teacher B', 'V9/TB', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO academic_sessions (id, name, start_year, end_year, is_current) VALUES
  ('5e900000-0000-4000-8000-000000000001', 'V9 2060/2061', 2060, 2061, FALSE) ON CONFLICT DO NOTHING;
INSERT INTO semesters (id, session_id, name, start_date, end_date, sequence_order) VALUES
  ('5e910000-0000-4000-8000-000000000001', '5e900000-0000-4000-8000-000000000001', 'V9 First Term', '2060-09-01', '2060-12-15', 1),
  ('5e910000-0000-4000-8000-000000000002', '5e900000-0000-4000-8000-000000000001', 'V9 Second Term', '2061-01-05', '2061-04-01', 2) ON CONFLICT DO NOTHING;
INSERT INTO education_stages (id, stage_key, name, age_tier, sort_order) VALUES
  ('57900000-0000-4000-8000-000000000001', 'v9_primary', 'V9 Primary', 'child', 1) ON CONFLICT DO NOTHING;
INSERT INTO academic_levels (id, stage_id, level_code, name, sequence_order) VALUES
  ('17900000-0000-4000-8000-000000000004', '57900000-0000-4000-8000-000000000001', 'V9P4', 'Primary 4', 4),
  ('17900000-0000-4000-8000-000000000005', '57900000-0000-4000-8000-000000000001', 'V9P5', 'Primary 5', 5) ON CONFLICT DO NOTHING;
INSERT INTO class_sections (id, academic_session_id, stage_id, level_id, section_code, name, capacity, homeroom_teacher_id) VALUES
  ('c5900000-0000-4000-8000-000000000004', '5e900000-0000-4000-8000-000000000001', '57900000-0000-4000-8000-000000000001', '17900000-0000-4000-8000-000000000004', 'A', 'Primary 4A', 2, 'c9000000-0000-4000-8000-000000000001'),
  ('c5900000-0000-4000-8000-000000000005', '5e900000-0000-4000-8000-000000000001', '57900000-0000-4000-8000-000000000001', '17900000-0000-4000-8000-000000000005', 'B', 'Primary 5B', 30, 'c9000000-0000-4000-8000-000000000002')
ON CONFLICT DO NOTHING;
INSERT INTO students (id, supabase_uid, admission_number, email, first_name, last_name, status, email_verified, parent_supabase_uid) VALUES
  ('b9000000-0000-4000-8000-000000000001', 'a0090000-0000-4000-8000-000000000011', 'V9-001', 'v9.pupil.a@test.edu', 'Amaka', 'FourA', 'active', TRUE, 'a0090000-0000-4000-8000-000000000021'),
  ('b9000000-0000-4000-8000-000000000002', 'a0090000-0000-4000-8000-000000000012', 'V9-002', 'v9.pupil.b@test.edu', 'Bayo', 'FiveB', 'active', TRUE, NULL),
  ('b9000000-0000-4000-8000-000000000003', 'a0090000-0000-4000-8000-000000000013', 'V9-003', 'v9.pupil.c@test.edu', 'Chidi', 'FourA', 'active', TRUE, NULL)
ON CONFLICT DO NOTHING;
INSERT INTO student_enrollments (student_id, academic_session_id, stage_id, level_id, class_section_id, enrollment_status, is_current) VALUES
  ('b9000000-0000-4000-8000-000000000001', '5e900000-0000-4000-8000-000000000001', '57900000-0000-4000-8000-000000000001', '17900000-0000-4000-8000-000000000004', 'c5900000-0000-4000-8000-000000000004', 'active', TRUE),
  ('b9000000-0000-4000-8000-000000000002', '5e900000-0000-4000-8000-000000000001', '57900000-0000-4000-8000-000000000001', '17900000-0000-4000-8000-000000000005', 'c5900000-0000-4000-8000-000000000005', 'active', TRUE)
ON CONFLICT DO NOTHING;
UPDATE students SET class_section_id = 'c5900000-0000-4000-8000-000000000004', level_id = '17900000-0000-4000-8000-000000000004' WHERE id = 'b9000000-0000-4000-8000-000000000001';
UPDATE students SET class_section_id = 'c5900000-0000-4000-8000-000000000005', level_id = '17900000-0000-4000-8000-000000000005' WHERE id = 'b9000000-0000-4000-8000-000000000002';
-- One subject taught across both classes; owned by nobody, allocated per section.
INSERT INTO courses (id, course_code, course_name, credit_units, is_active, stage_id, lecturer_id) VALUES
  ('e9000000-0000-4000-8000-000000000001', 'V9 SCI', 'Basic Science', 0, TRUE, '57900000-0000-4000-8000-000000000001', NULL) ON CONFLICT DO NOTHING;
INSERT INTO teaching_allocations (lecturer_id, academic_session_id, class_section_id, course_id, allocation_role) VALUES
  ('c9000000-0000-4000-8000-000000000001', '5e900000-0000-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000004', 'e9000000-0000-4000-8000-000000000001', 'subject_teacher'),
  ('c9000000-0000-4000-8000-000000000002', '5e900000-0000-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000005', 'e9000000-0000-4000-8000-000000000001', 'subject_teacher')
ON CONFLICT DO NOTHING;
INSERT INTO semester_registrations (student_id, course_id, session, semester, status) VALUES
  ('b9000000-0000-4000-8000-000000000001', 'e9000000-0000-4000-8000-000000000001', 'V9 2060/2061', 'V9 First Term', 'registered'),
  ('b9000000-0000-4000-8000-000000000002', 'e9000000-0000-4000-8000-000000000001', 'V9 2060/2061', 'V9 First Term', 'registered')
ON CONFLICT DO NOTHING;
INSERT INTO rooms (id, code, name, capacity) VALUES
  ('a0090000-aaaa-4000-8000-000000000001', 'V9-R1', 'Room 1', 40) ON CONFLICT DO NOTHING;
INSERT INTO assignments (id, course_id, class_section_id, title, status, max_score, created_by) VALUES
  ('a5900000-0000-4000-8000-0000000000b5', 'e9000000-0000-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000005', '5B homework', 'published', 10, 'c9000000-0000-4000-8000-000000000002')
ON CONFLICT DO NOTHING;
INSERT INTO assessment_scores (student_id, course_id, period_id, component_id, raw_score, max_score)
SELECT 'b9000000-0000-4000-8000-000000000002', 'e9000000-0000-4000-8000-000000000001', '5e910000-0000-4000-8000-000000000001', c.id, 30, 40
FROM assessment_components c JOIN assessment_blueprints b ON b.id = c.blueprint_id WHERE b.is_default AND c.code = 'ca'
ON CONFLICT DO NOTHING;
COMMIT;

-- T1: AC-4.4 timetable conflicts (room / teacher / class), different period OK, bad times rejected
BEGIN;
DO $$
DECLARE kind TEXT;
BEGIN
  INSERT INTO timetable (course_id, lecturer_id, day_of_week, start_time, end_time, room_id, class_section_id, period_id)
  VALUES ('e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000001', 'monday', '09:00', '10:00',
          'a0090000-aaaa-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000004', '5e910000-0000-4000-8000-000000000001');
  -- same room, different teacher & class, overlapping
  BEGIN
    INSERT INTO timetable (course_id, lecturer_id, day_of_week, start_time, end_time, room_id, class_section_id, period_id)
    VALUES ('e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000002', 'monday', '09:30', '10:30',
            'a0090000-aaaa-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000005', '5e910000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'T1 FAILED room clash accepted';
  EXCEPTION WHEN exclusion_violation THEN GET STACKED DIAGNOSTICS kind = PG_EXCEPTION_HINT; IF kind <> 'room' THEN RAISE EXCEPTION 'T1 FAILED kind %', kind; END IF;
  END;
  -- same teacher elsewhere
  BEGIN
    INSERT INTO timetable (course_id, lecturer_id, day_of_week, start_time, end_time, class_section_id, period_id)
    VALUES ('e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000001', 'monday', '09:59', '11:00',
            'c5900000-0000-4000-8000-000000000005', '5e910000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'T1 FAILED teacher clash accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  -- same class, other teacher, no room
  BEGIN
    INSERT INTO timetable (course_id, lecturer_id, day_of_week, start_time, end_time, class_section_id, period_id)
    VALUES ('e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000002', 'monday', '08:30', '09:15',
            'c5900000-0000-4000-8000-000000000004', '5e910000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'T1 FAILED class clash accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  -- back-to-back is fine; another period is fine
  INSERT INTO timetable (course_id, lecturer_id, day_of_week, start_time, end_time, room_id, class_section_id, period_id)
  VALUES ('e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000001', 'monday', '10:00', '11:00',
          'a0090000-aaaa-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000004', '5e910000-0000-4000-8000-000000000001');
  INSERT INTO timetable (course_id, lecturer_id, day_of_week, start_time, end_time, room_id, class_section_id, period_id)
  VALUES ('e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000001', 'monday', '09:00', '10:00',
          'a0090000-aaaa-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000004', '5e910000-0000-4000-8000-000000000002');
  BEGIN
    INSERT INTO timetable (course_id, day_of_week, start_time, end_time) VALUES ('e9000000-0000-4000-8000-000000000001', 'friday', '10:00', '10:00');
    RAISE EXCEPTION 'T1 FAILED zero-length slot accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  RAISE NOTICE 'T1 PASS room/teacher/class clashes blocked; adjacent + other period allowed; invalid times rejected';
END $$;
ROLLBACK;

-- T2: AC-4.4 bulk import reports per-row errors and keeps valid rows
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000001', true);
DO $$
DECLARE r JSONB;
BEGIN
  r := public.bulk_upsert_timetable(jsonb_build_array(
    jsonb_build_object('course_code','V9 SCI','day','Tuesday','start_time','09:00','end_time','10:00','room_code','v9-r1','period_id','5e910000-0000-4000-8000-000000000001'),
    jsonb_build_object('course_code','V9 SCI','day','tuesday','start_time','09:30','end_time','10:30','room_code','V9-R1','period_id','5e910000-0000-4000-8000-000000000001'),
    jsonb_build_object('course_code','NOPE','day','tuesday','start_time','12:00','end_time','13:00')
  ));
  IF (r->>'inserted')::INT <> 1 OR jsonb_array_length(r->'errors') <> 2 OR (r->'errors'->0->>'row')::INT <> 2
     OR position('timetable_conflict' IN r->'errors'->0->>'error') = 0 THEN
    RAISE EXCEPTION 'T2 FAILED %', r;
  END IF;
  RAISE NOTICE 'T2 PASS bulk import: 1 inserted, conflict + unknown course reported per row';
END $$;
ROLLBACK;

-- T3: AC-4.1 capacity enforced, explicit admin override works
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000001', true);
DO $$
DECLARE r JSONB;
BEGIN
  UPDATE class_sections SET capacity = 1 WHERE id = 'c5900000-0000-4000-8000-000000000004';
  BEGIN
    PERFORM public.assign_student_enrollment('b9000000-0000-4000-8000-000000000003', '5e900000-0000-4000-8000-000000000001',
      '17900000-0000-4000-8000-000000000004', 'c5900000-0000-4000-8000-000000000004');
    RAISE EXCEPTION 'T3 FAILED over-capacity placement accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  r := public.assign_student_enrollment('b9000000-0000-4000-8000-000000000003', '5e900000-0000-4000-8000-000000000001',
      '17900000-0000-4000-8000-000000000004', 'c5900000-0000-4000-8000-000000000004', NULL, NULL, NULL, 'active', TRUE);
  IF NOT (r->>'capacity_overridden')::BOOLEAN THEN RAISE EXCEPTION 'T3 FAILED override'; END IF;
  IF COALESCE(current_setting('gmis.capacity_override', TRUE), '') = 'on' THEN RAISE EXCEPTION 'T3 FAILED override leaked'; END IF;
  RAISE NOTICE 'T3 PASS capacity enforced; explicit override allowed and reset';
END $$;
ROLLBACK;

-- T4: AC-4.2 Teacher A (Primary 4A) sees nothing of Primary 5B
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000002', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM students WHERE id = 'b9000000-0000-4000-8000-000000000002') <> 0 THEN RAISE EXCEPTION 'T4 FAILED 5B student visible'; END IF;
  IF (SELECT count(*) FROM assignments WHERE class_section_id = 'c5900000-0000-4000-8000-000000000005') <> 0 THEN RAISE EXCEPTION 'T4 FAILED 5B assignment visible'; END IF;
  IF (SELECT count(*) FROM assessment_scores WHERE student_id = 'b9000000-0000-4000-8000-000000000002') <> 0 THEN RAISE EXCEPTION 'T4 FAILED 5B scores visible'; END IF;
  IF (SELECT count(*) FROM students WHERE id = 'b9000000-0000-4000-8000-000000000001') <> 1 THEN RAISE EXCEPTION 'T4 FAILED own class student hidden'; END IF;
  IF (SELECT count(*) FROM public.get_course_roster('e9000000-0000-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000004')) <> 1 THEN RAISE EXCEPTION 'T4 FAILED roster'; END IF;
  BEGIN
    PERFORM * FROM public.get_course_roster('e9000000-0000-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000005');
    IF (SELECT count(*) FROM public.get_course_roster('e9000000-0000-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000005')) <> 0 THEN
      RAISE EXCEPTION 'T4 FAILED other section roster visible';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'T4 PASS teacher A gets 0 rows for 5B students/assignments/scores; roster scoped';
END $$;
ROLLBACK;

-- T5: AC-4.3 assignment create → submit → grade (feeds CA component) → parent view
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE aid UUID; sid UUID; ca UUID; raw NUMERIC;
BEGIN
  ca := (SELECT c.id FROM assessment_components c JOIN assessment_blueprints b ON b.id = c.blueprint_id WHERE b.is_default AND c.code = 'ca');
  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000002', true);
  INSERT INTO assignments (course_id, class_section_id, period_id, component_id, title, max_score, status, created_by, due_at)
  VALUES ('e9000000-0000-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000004', '5e910000-0000-4000-8000-000000000001', ca,
          'Plants worksheet', 20, 'published', 'c9000000-0000-4000-8000-000000000001', NOW() + INTERVAL '2 days')
  RETURNING id INTO aid;
  BEGIN
    INSERT INTO assignments (course_id, class_section_id, title, created_by)
    VALUES ('e9000000-0000-4000-8000-000000000001', 'c5900000-0000-4000-8000-000000000005', 'Sneaky', 'c9000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'T5 FAILED teacher A created a 5B assignment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000012', true);   -- 5B pupil
  IF (SELECT count(*) FROM assignments WHERE id = aid) <> 0 THEN RAISE EXCEPTION 'T5 FAILED 5B pupil sees 4A assignment'; END IF;

  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000011', true);   -- 4A pupil
  IF (SELECT count(*) FROM assignments WHERE id = aid) <> 1 THEN RAISE EXCEPTION 'T5 FAILED 4A pupil cannot see assignment'; END IF;
  sid := (public.submit_assignment(aid, 'Photosynthesis makes food.')->>'submission_id')::UUID;
  BEGIN
    PERFORM public.submit_assignment(aid, 'x', 'assignments/' || aid::TEXT || '/b9000000-0000-4000-8000-000000000002/hack.pdf');
    RAISE EXCEPTION 'T5 FAILED foreign attachment path accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000002', true);
  PERFORM public.grade_submission(sid, 15, 'Good work');
  SELECT raw_score INTO raw FROM assessment_scores WHERE student_id = 'b9000000-0000-4000-8000-000000000001'
    AND course_id = 'e9000000-0000-4000-8000-000000000001' AND component_id = ca;
  IF raw <> 30 THEN RAISE EXCEPTION 'T5 FAILED component feed % (expected 15/20 of 40 = 30)', raw; END IF;

  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000011', true);
  BEGIN
    PERFORM public.submit_assignment(aid, 'changed after grading');
    RAISE EXCEPTION 'T5 FAILED resubmitted after grading';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000021', true);   -- parent of 4A pupil
  IF (SELECT count(*) FROM assignments WHERE id = aid) <> 1 OR (SELECT score FROM assignment_submissions WHERE id = sid) <> 15 THEN
    RAISE EXCEPTION 'T5 FAILED parent view';
  END IF;
  RAISE NOTICE 'T5 PASS create → submit → grade (→ CA component) → parent view; scoping & path checks';
END $$;
ROLLBACK;

-- T6: private assignment storage paths
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE aid UUID := 'a5900000-0000-4000-8000-0000000000b5';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000012', true);   -- 5B pupil (target)
  INSERT INTO storage.objects (bucket_id, name) VALUES ('assignments', 'assignments/' || aid || '/b9000000-0000-4000-8000-000000000002/answer.pdf');
  BEGIN
    INSERT INTO storage.objects (bucket_id, name) VALUES ('assignments', 'assignments/' || aid || '/b9000000-0000-4000-8000-000000000001/x.pdf');
    RAISE EXCEPTION 'T6 FAILED wrote into another pupil folder';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name) VALUES ('assignments', 'assignments/' || aid || '/brief/x.pdf');
    RAISE EXCEPTION 'T6 FAILED pupil wrote brief';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000003', true);   -- teacher B
  INSERT INTO storage.objects (bucket_id, name) VALUES ('assignments', 'assignments/' || aid || '/brief/sheet.pdf');
  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000002', true);   -- teacher A
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'assignments') <> 0 THEN RAISE EXCEPTION 'T6 FAILED teacher A reads 5B files'; END IF;
  RAISE NOTICE 'T6 PASS assignment storage scoped by owner/role';
END $$;
ROLLBACK;

-- T7: staff attendance — admin records, staff read own only
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000001', true);
  INSERT INTO staff_attendance_records (lecturer_id, record_date, status, check_in) VALUES
    ('c9000000-0000-4000-8000-000000000001', '2060-09-02', 'present', '07:45'),
    ('c9000000-0000-4000-8000-000000000002', '2060-09-02', 'late', '08:20');
  PERFORM set_config('request.jwt.claim.sub', 'a0090000-0000-4000-8000-000000000002', true);
  IF (SELECT count(*) FROM staff_attendance_records) <> 1 THEN RAISE EXCEPTION 'T7 FAILED staff sees others'; END IF;
  BEGIN
    INSERT INTO staff_attendance_records (lecturer_id, record_date) VALUES ('c9000000-0000-4000-8000-000000000001', '2060-09-03');
    RAISE EXCEPTION 'T7 FAILED staff self-recorded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'T7 PASS staff attendance admin-recorded, own-read only';
END $$;
ROLLBACK;
