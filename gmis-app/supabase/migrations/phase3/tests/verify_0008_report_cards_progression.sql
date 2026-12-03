-- GMIS 0008 verification (staging tenant after 0001 + 0003 + 0004 + 0006 + 0007 + 0008)
-- AC-3.3 progression outcomes + logs, AC-3.4 rank opt-in, report card access & workflow.
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0080000-0000-4000-8000-000000000001', 'v8.admin@test.edu', NOW(), NOW()),
  ('a0080000-0000-4000-8000-000000000002', 'v8.class@test.edu', NOW(), NOW()),
  ('a0080000-0000-4000-8000-000000000003', 'v8.other@test.edu', NOW(), NOW()),
  ('a0080000-0000-4000-8000-000000000011', 'v8.s1@test.edu', NOW(), NOW()),
  ('a0080000-0000-4000-8000-000000000012', 'v8.s2@test.edu', NOW(), NOW()),
  ('a0080000-0000-4000-8000-000000000013', 'v8.s3@test.edu', NOW(), NOW()),
  ('a0080000-0000-4000-8000-000000000014', 'v8.s4@test.edu', NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('a8000000-0000-4000-8000-000000000001', 'a0080000-0000-4000-8000-000000000001', 'v8.admin@test.edu', 'V8 Admin', 'super_admin', TRUE) ON CONFLICT DO NOTHING;
INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('c8000000-0000-4000-8000-000000000001', 'a0080000-0000-4000-8000-000000000002', 'v8.class@test.edu', 'V8 Class Teacher', 'V8/CT', TRUE),
  ('c8000000-0000-4000-8000-000000000002', 'a0080000-0000-4000-8000-000000000003', 'v8.other@test.edu', 'V8 Other Teacher', 'V8/OT', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO students (id, supabase_uid, admission_number, email, first_name, last_name, status, email_verified) VALUES
  ('b8000000-0000-4000-8000-000000000001', 'a0080000-0000-4000-8000-000000000011', 'V8-001', 'v8.s1@test.edu', 'Ada', 'Top', 'active', TRUE),
  ('b8000000-0000-4000-8000-000000000002', 'a0080000-0000-4000-8000-000000000012', 'V8-002', 'v8.s2@test.edu', 'Bola', 'Mid', 'active', TRUE),
  ('b8000000-0000-4000-8000-000000000003', 'a0080000-0000-4000-8000-000000000013', 'V8-003', 'v8.s3@test.edu', 'Chi', 'Low', 'active', TRUE),
  ('b8000000-0000-4000-8000-000000000004', 'a0080000-0000-4000-8000-000000000014', 'V8-004', 'v8.s4@test.edu', 'Dayo', 'Final', 'active', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO academic_sessions (id, name, start_year, end_year, is_current) VALUES
  ('5e800000-0000-4000-8000-000000000001', 'V8 2050/2051', 2050, 2051, FALSE),
  ('5e800000-0000-4000-8000-000000000002', 'V8 2051/2052', 2051, 2052, FALSE) ON CONFLICT DO NOTHING;
INSERT INTO semesters (id, session_id, name, start_date, end_date) VALUES
  ('5e810000-0000-4000-8000-000000000001', '5e800000-0000-4000-8000-000000000001', 'V8 Third Term', '2051-04-01', '2051-07-20') ON CONFLICT DO NOTHING;
INSERT INTO education_stages (id, stage_key, name, age_tier, sort_order) VALUES
  ('57800000-0000-4000-8000-000000000001', 'v8_primary', 'V8 Primary', 'child', 1) ON CONFLICT DO NOTHING;
INSERT INTO academic_levels (id, stage_id, level_code, name, sequence_order, is_terminal) VALUES
  ('17800000-0000-4000-8000-000000000006', '57800000-0000-4000-8000-000000000001', 'V8P6', 'V8 Primary 6', 6, TRUE),
  ('17800000-0000-4000-8000-000000000005', '57800000-0000-4000-8000-000000000001', 'V8P5', 'V8 Primary 5', 5, FALSE) ON CONFLICT DO NOTHING;
UPDATE academic_levels SET next_level_id = '17800000-0000-4000-8000-000000000006' WHERE id = '17800000-0000-4000-8000-000000000005';
INSERT INTO class_sections (id, academic_session_id, stage_id, level_id, section_code, name, capacity, homeroom_teacher_id) VALUES
  ('c5800000-0000-4000-8000-000000000001', '5e800000-0000-4000-8000-000000000001', '57800000-0000-4000-8000-000000000001', '17800000-0000-4000-8000-000000000005', 'A', 'V8 Primary 5A', 30, 'c8000000-0000-4000-8000-000000000001'),
  ('c5800000-0000-4000-8000-000000000002', '5e800000-0000-4000-8000-000000000001', '57800000-0000-4000-8000-000000000001', '17800000-0000-4000-8000-000000000006', 'A', 'V8 Primary 6A', 30, NULL),
  ('c5800000-0000-4000-8000-000000000003', '5e800000-0000-4000-8000-000000000002', '57800000-0000-4000-8000-000000000001', '17800000-0000-4000-8000-000000000006', 'A', 'V8 Primary 6A (next)', 30, NULL),
  ('c5800000-0000-4000-8000-000000000004', '5e800000-0000-4000-8000-000000000002', '57800000-0000-4000-8000-000000000001', '17800000-0000-4000-8000-000000000005', 'A', 'V8 Primary 5A (next)', 30, NULL)
ON CONFLICT DO NOTHING;
INSERT INTO student_enrollments (student_id, academic_session_id, stage_id, level_id, class_section_id, enrollment_status, is_current) VALUES
  ('b8000000-0000-4000-8000-000000000001', '5e800000-0000-4000-8000-000000000001', '57800000-0000-4000-8000-000000000001', '17800000-0000-4000-8000-000000000005', 'c5800000-0000-4000-8000-000000000001', 'active', TRUE),
  ('b8000000-0000-4000-8000-000000000002', '5e800000-0000-4000-8000-000000000001', '57800000-0000-4000-8000-000000000001', '17800000-0000-4000-8000-000000000005', 'c5800000-0000-4000-8000-000000000001', 'active', TRUE),
  ('b8000000-0000-4000-8000-000000000003', '5e800000-0000-4000-8000-000000000001', '57800000-0000-4000-8000-000000000001', '17800000-0000-4000-8000-000000000005', 'c5800000-0000-4000-8000-000000000001', 'active', TRUE),
  ('b8000000-0000-4000-8000-000000000004', '5e800000-0000-4000-8000-000000000001', '57800000-0000-4000-8000-000000000001', '17800000-0000-4000-8000-000000000006', 'c5800000-0000-4000-8000-000000000002', 'active', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO courses (id, course_code, course_name, credit_units, is_active, stage_id) VALUES
  ('e8000000-0000-4000-8000-000000000001', 'V8 MTH', 'Mathematics', 0, TRUE, '57800000-0000-4000-8000-000000000001'),
  ('e8000000-0000-4000-8000-000000000002', 'V8 ENG', 'English',     0, TRUE, '57800000-0000-4000-8000-000000000001') ON CONFLICT DO NOTHING;
-- Results (as if rolled up by 0007): Ada 80/70 → 75, Bola 50/40 → 45 (one fail), Chi 30/30 → 30, Dayo 70/70
INSERT INTO results (student_id, course_id, session, semester, period_id, class_section_id, ca_score, exam_score, grade, grade_point, remark, max_possible) VALUES
  ('b8000000-0000-4000-8000-000000000001','e8000000-0000-4000-8000-000000000001','V8 2050/2051','V8 Third Term','5e810000-0000-4000-8000-000000000001','c5800000-0000-4000-8000-000000000001',30,50,'A',5,'pass',100),
  ('b8000000-0000-4000-8000-000000000001','e8000000-0000-4000-8000-000000000002','V8 2050/2051','V8 Third Term','5e810000-0000-4000-8000-000000000001','c5800000-0000-4000-8000-000000000001',30,40,'A',5,'pass',100),
  ('b8000000-0000-4000-8000-000000000002','e8000000-0000-4000-8000-000000000001','V8 2050/2051','V8 Third Term','5e810000-0000-4000-8000-000000000001','c5800000-0000-4000-8000-000000000001',20,30,'C',3,'pass',100),
  ('b8000000-0000-4000-8000-000000000002','e8000000-0000-4000-8000-000000000002','V8 2050/2051','V8 Third Term','5e810000-0000-4000-8000-000000000001','c5800000-0000-4000-8000-000000000001',15,25,'E',1,'fail',100),
  ('b8000000-0000-4000-8000-000000000003','e8000000-0000-4000-8000-000000000001','V8 2050/2051','V8 Third Term','5e810000-0000-4000-8000-000000000001','c5800000-0000-4000-8000-000000000001',10,20,'F',0,'fail',100),
  ('b8000000-0000-4000-8000-000000000003','e8000000-0000-4000-8000-000000000002','V8 2050/2051','V8 Third Term','5e810000-0000-4000-8000-000000000001','c5800000-0000-4000-8000-000000000001',10,20,'F',0,'fail',100),
  ('b8000000-0000-4000-8000-000000000004','e8000000-0000-4000-8000-000000000001','V8 2050/2051','V8 Third Term','5e810000-0000-4000-8000-000000000001','c5800000-0000-4000-8000-000000000002',30,40,'A',5,'pass',100)
ON CONFLICT DO NOTHING;
INSERT INTO attendance_records (student_id, course_id, class_date, status) VALUES
  ('b8000000-0000-4000-8000-000000000001','e8000000-0000-4000-8000-000000000001','2051-05-02','present'),
  ('b8000000-0000-4000-8000-000000000001','e8000000-0000-4000-8000-000000000001','2051-05-03','late'),
  ('b8000000-0000-4000-8000-000000000001','e8000000-0000-4000-8000-000000000001','2051-05-04','absent'),
  ('b8000000-0000-4000-8000-000000000001','e8000000-0000-4000-8000-000000000001','2050-01-04','present')  -- outside the term
ON CONFLICT DO NOTHING;
INSERT INTO award_classes (scale_id, label, applies_to, min_value, max_value)
SELECT id, 'V8 Distinction', 'period', 70, 100 FROM grading_scales WHERE is_default ON CONFLICT DO NOTHING;
INSERT INTO student_progression_rules (name, stage_id, basis, min_value, max_failed_units, outcome_on_fail, probation_min)
VALUES ('V8 primary rule', '57800000-0000-4000-8000-000000000001', 'average', 50, 0, 'repeated', 40);
COMMIT;

-- T1: generation permissions + contents (subjects, average, attendance within term, distinction, no ranks by default)
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB; c RECORD;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000003', true);
  BEGIN
    PERFORM public.generate_report_cards('c5800000-0000-4000-8000-000000000001', '5e810000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'T1 FAILED other teacher generated cards';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000002', true);
  r := public.generate_report_cards('c5800000-0000-4000-8000-000000000001', '5e810000-0000-4000-8000-000000000001');
  IF (r->>'generated')::INT <> 3 OR (r->>'ranked')::BOOLEAN THEN RAISE EXCEPTION 'T1 FAILED generate %', r; END IF;
  SELECT * INTO c FROM report_cards WHERE student_id = 'b8000000-0000-4000-8000-000000000001';
  IF c.subjects_count <> 2 OR c.average <> 75 OR c.total_score <> 150 OR c.attendance_present <> 2 OR c.attendance_total <> 3
     OR c.award_label <> 'V8 Distinction' OR c.position IS NOT NULL THEN
    RAISE EXCEPTION 'T1 FAILED card %', row_to_json(c);
  END IF;
  RAISE NOTICE 'T1 PASS class teacher generates; totals/average/attendance/distinction; no ranks by default';
END $$;
ROLLBACK;

-- T2: ranks appear only when BOTH the institution switch and the scale allow them (AC-3.4)
BEGIN;
DO $$
DECLARE p1 INT; p2 INT; sz INT;
BEGIN
  UPDATE org_settings SET enable_rankings = TRUE;
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000001', true);
  PERFORM public.generate_report_cards('c5800000-0000-4000-8000-000000000001', '5e810000-0000-4000-8000-000000000001');
  IF EXISTS (SELECT 1 FROM report_cards WHERE position IS NOT NULL) THEN RAISE EXCEPTION 'T2 FAILED ranked with scale rank off'; END IF;
  UPDATE grading_scales SET show_class_rank = TRUE WHERE is_default;
  PERFORM public.generate_report_cards('c5800000-0000-4000-8000-000000000001', '5e810000-0000-4000-8000-000000000001');
  SELECT position, class_size INTO p1, sz FROM report_cards WHERE student_id = 'b8000000-0000-4000-8000-000000000001';
  SELECT position INTO p2 FROM report_cards WHERE student_id = 'b8000000-0000-4000-8000-000000000003';
  IF p1 <> 1 OR p2 <> 3 OR sz <> 3 THEN RAISE EXCEPTION 'T2 FAILED positions % % %', p1, p2, sz; END IF;
  RAISE NOTICE 'T2 PASS ranks only with institution + scale opt-in';
END $$;
ROLLBACK;

-- T3: drafts hidden from students; published visible to owner only; comments workflow
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE card UUID;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000002', true);
  PERFORM public.generate_report_cards('c5800000-0000-4000-8000-000000000001', '5e810000-0000-4000-8000-000000000001');
  SELECT id INTO card FROM report_cards WHERE student_id = 'b8000000-0000-4000-8000-000000000001';
  PERFORM public.update_report_card(card, 'Excellent term, keep it up.', NULL, '{"punctuality":5,"neatness":4}'::jsonb);
  BEGIN
    PERFORM public.update_report_card(card, NULL, 'Head comment by teacher');
    RAISE EXCEPTION 'T3 FAILED teacher wrote head comment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000011', true);
  IF (SELECT count(*) FROM report_cards) <> 0 THEN RAISE EXCEPTION 'T3 FAILED draft visible to student'; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000001', true);
  PERFORM public.update_report_card(card, NULL, 'Well done. — Head Teacher');
  PERFORM public.publish_report_cards('c5800000-0000-4000-8000-000000000001', '5e810000-0000-4000-8000-000000000001');
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000011', true);
  IF (SELECT count(*) FROM report_cards) <> 1 OR (SELECT count(*) FROM report_card_items) <> 2 THEN RAISE EXCEPTION 'T3 FAILED own published card not visible'; END IF;
  IF (SELECT class_teacher_comment FROM report_cards) <> 'Excellent term, keep it up.' THEN RAISE EXCEPTION 'T3 FAILED comment'; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000002', true);
  BEGIN
    PERFORM public.update_report_card(card, 'late edit');
    RAISE EXCEPTION 'T3 FAILED edited a published card';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'T3 PASS draft/publish visibility, comment roles, published read-only';
END $$;
ROLLBACK;

-- T4: AC-3.3 progression — preview classifies promoted / probation / repeated / graduated; commit applies + logs (incl. transferred)
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000001', true);
DO $$
DECLARE p JSONB; v_outcomes TEXT; r JSONB;
BEGIN
  p := public.preview_promotions('5e800000-0000-4000-8000-000000000001', '5e800000-0000-4000-8000-000000000002');
  SELECT string_agg((e->>'identifier') || '=' || (e->>'suggested_outcome'), ',' ORDER BY e->>'identifier') INTO v_outcomes FROM jsonb_array_elements(p) e;
  IF v_outcomes <> 'V8-001=promoted,V8-002=probation,V8-003=repeated,V8-004=graduated' THEN RAISE EXCEPTION 'T4 FAILED preview %', v_outcomes; END IF;
  IF (SELECT e->>'to_section_id' FROM jsonb_array_elements(p) e WHERE e->>'identifier' = 'V8-001') <> 'c5800000-0000-4000-8000-000000000003' THEN
    RAISE EXCEPTION 'T4 FAILED target section mapping';
  END IF;

  r := public.commit_promotions('5e800000-0000-4000-8000-000000000001', '5e800000-0000-4000-8000-000000000002', jsonb_build_array(
    jsonb_build_object('student_id','b8000000-0000-4000-8000-000000000001','outcome','promoted','to_section_id','c5800000-0000-4000-8000-000000000003'),
    jsonb_build_object('student_id','b8000000-0000-4000-8000-000000000002','outcome','probation'),
    jsonb_build_object('student_id','b8000000-0000-4000-8000-000000000003','outcome','transferred','to_level_id','17800000-0000-4000-8000-000000000005','to_section_id','c5800000-0000-4000-8000-000000000004','reason','Parent request'),
    jsonb_build_object('student_id','b8000000-0000-4000-8000-000000000004','outcome','graduated')));
  IF (r->>'applied')::INT <> 4 THEN RAISE EXCEPTION 'T4 FAILED commit %', r; END IF;

  IF (SELECT level_id FROM students WHERE id = 'b8000000-0000-4000-8000-000000000001') <> '17800000-0000-4000-8000-000000000006'
     OR (SELECT class_section_id FROM student_enrollments WHERE student_id = 'b8000000-0000-4000-8000-000000000001' AND academic_session_id = '5e800000-0000-4000-8000-000000000002') <> 'c5800000-0000-4000-8000-000000000003' THEN
    RAISE EXCEPTION 'T4 FAILED promoted placement';
  END IF;
  IF (SELECT level_id FROM student_enrollments WHERE student_id = 'b8000000-0000-4000-8000-000000000002' AND academic_session_id = '5e800000-0000-4000-8000-000000000002') <> '17800000-0000-4000-8000-000000000005' THEN
    RAISE EXCEPTION 'T4 FAILED probation stays at level';
  END IF;
  IF (SELECT status FROM students WHERE id = 'b8000000-0000-4000-8000-000000000004') <> 'graduated' THEN RAISE EXCEPTION 'T4 FAILED graduation'; END IF;
  IF (SELECT string_agg(outcome, ',' ORDER BY outcome) FROM student_progression_logs WHERE from_session_id = '5e800000-0000-4000-8000-000000000001') <> 'graduated,probation,promoted,transferred' THEN
    RAISE EXCEPTION 'T4 FAILED logs';
  END IF;
  RAISE NOTICE 'T4 PASS preview outcomes, commit placements, graduation, transfer, logs';
END $$;
ROLLBACK;

-- T5: logs are append-only; non-admins can't run promotions
BEGIN;
DO $$ BEGIN
  INSERT INTO student_progression_logs (student_id, outcome) VALUES ('b8000000-0000-4000-8000-000000000001', 'promoted');
  BEGIN
    UPDATE student_progression_logs SET outcome = 'graduated';
    RAISE EXCEPTION 'T5 FAILED log updated';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', 'a0080000-0000-4000-8000-000000000002', true);
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.preview_promotions('5e800000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'T5 FAILED teacher previewed promotions';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'T5 PASS logs immutable; promotions admin-only';
END $$;
ROLLBACK;
