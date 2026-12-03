-- GMIS 0007 verification (staging tenant after 0001 + 0003 + 0004 + 0006 + 0007)
-- Fixture values mirror gmis-app/lib/grading/engine.test.ts (AC-3.1 / AC-3.2).
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0070000-0000-4000-8000-000000000001', 'v7.admin@test.edu',   NOW(), NOW()),
  ('a0070000-0000-4000-8000-000000000002', 'v7.lec.a@test.edu',   NOW(), NOW()),
  ('a0070000-0000-4000-8000-000000000003', 'v7.lec.b@test.edu',   NOW(), NOW()),
  ('a0070000-0000-4000-8000-000000000004', 'v7.stu.a@test.edu',   NOW(), NOW()),
  ('a0070000-0000-4000-8000-000000000005', 'v7.stu.b@test.edu',   NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('a7000000-0000-4000-8000-000000000001', 'a0070000-0000-4000-8000-000000000001', 'v7.admin@test.edu', 'V7 Admin', 'super_admin', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('c7000000-0000-4000-8000-000000000001', 'a0070000-0000-4000-8000-000000000002', 'v7.lec.a@test.edu', 'V7 Lec A', 'V7/LA', TRUE),
  ('c7000000-0000-4000-8000-000000000002', 'a0070000-0000-4000-8000-000000000003', 'v7.lec.b@test.edu', 'V7 Lec B', 'V7/LB', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO students (id, supabase_uid, matric_number, email, first_name, last_name, status, email_verified) VALUES
  ('b7000000-0000-4000-8000-000000000001', 'a0070000-0000-4000-8000-000000000004', 'V7/001', 'v7.stu.a@test.edu', 'V7', 'A', 'active', TRUE),
  ('b7000000-0000-4000-8000-000000000002', 'a0070000-0000-4000-8000-000000000005', 'V7/002', 'v7.stu.b@test.edu', 'V7', 'B', 'active', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO academic_sessions (id, name, start_year, end_year, is_current) VALUES
  ('5e700000-0000-4000-8000-000000000001', 'V7 2040/2041', 2040, 2041, FALSE) ON CONFLICT DO NOTHING;
INSERT INTO semesters (id, session_id, name, start_date, end_date) VALUES
  ('5e710000-0000-4000-8000-000000000001', '5e700000-0000-4000-8000-000000000001', 'V7 First Term', '2040-09-01', '2040-12-15')
ON CONFLICT DO NOTHING;
INSERT INTO education_stages (id, stage_key, name, age_tier, sort_order) VALUES
  ('57700000-0000-4000-8000-000000000001', 'v7_secondary', 'V7 Secondary', 'teen', 1) ON CONFLICT DO NOTHING;
INSERT INTO courses (id, course_code, course_name, credit_units, semester, lecturer_id, is_active, session, stage_id) VALUES
  ('e7000000-0000-4000-8000-000000000001', 'V7U 101', 'V7 University course', 3, 'first', 'c7000000-0000-4000-8000-000000000001', TRUE, 'V7 2040/2041', NULL),
  ('e7000000-0000-4000-8000-000000000002', 'V7S MTH', 'V7 Secondary maths',   0, NULL,    'c7000000-0000-4000-8000-000000000001', TRUE, 'V7 2040/2041', '57700000-0000-4000-8000-000000000001')
ON CONFLICT DO NOTHING;
COMMIT;

-- T1: default scale + CA40/Exam60 blueprint backfilled, weights total 100
DO $$ BEGIN
  IF (SELECT count(*) FROM grading_scales WHERE is_default) <> 1 THEN RAISE EXCEPTION 'T1 FAILED no default scale'; END IF;
  IF (SELECT count(*) FROM assessment_blueprints WHERE is_default) <> 1 THEN RAISE EXCEPTION 'T1 FAILED no default blueprint'; END IF;
  IF public.blueprint_weight_total((SELECT id FROM assessment_blueprints WHERE is_default)) <> 100 THEN RAISE EXCEPTION 'T1 FAILED weights'; END IF;
  IF COALESCE((public.get_grading_config()->>'enable_rankings')::BOOLEAN, TRUE) THEN RAISE EXCEPTION 'T1 FAILED rankings should default off'; END IF;
  RAISE NOTICE 'T1 PASS defaults backfilled, rankings off';
END $$;

-- Seed reference scales as admin (same values as lib/grading/catalog.ts)
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000001', true);
SELECT public.seed_grading_preset('{"scale":{"code":"v7_waec","name":"WAEC","scale_type":"letter","score_max":100,"point_max":5,"pass_mark":40,"decimals":0,
  "bands":[{"label":"A1","min_score":75,"max_score":100,"grade_point":5},{"label":"B2","min_score":70,"max_score":74,"grade_point":4.5},{"label":"B3","min_score":65,"max_score":69,"grade_point":4},
  {"label":"C4","min_score":60,"max_score":64,"grade_point":3.5},{"label":"C5","min_score":55,"max_score":59,"grade_point":3},{"label":"C6","min_score":50,"max_score":54,"grade_point":2.5},
  {"label":"D7","min_score":45,"max_score":49,"grade_point":2},{"label":"E8","min_score":40,"max_score":44,"grade_point":1},{"label":"F9","min_score":0,"max_score":39,"grade_point":0,"is_pass":false}]},
  "blueprint":{"code":"v7_k12","name":"K12 term","components":[{"code":"homework","name":"Homework","component_type":"assignment","weight":10,"max_score":10},
  {"code":"test","name":"Test","component_type":"test","weight":20,"max_score":20},{"code":"midterm","name":"Midterm","component_type":"test","weight":20,"max_score":20},
  {"code":"exam","name":"Exam","component_type":"exam","weight":50,"max_score":100}]},
  "stage_keys":["v7_secondary"]}'::jsonb);
SELECT public.seed_grading_preset('{"scale":{"code":"v7_fr20","name":"Sur 20","scale_type":"points","score_max":20,"pass_mark":10,"decimals":2,
  "bands":[{"label":"Très bien","min_score":16,"max_score":20},{"label":"Bien","min_score":14,"max_score":15.99},{"label":"Assez bien","min_score":12,"max_score":13.99},
  {"label":"Passable","min_score":10,"max_score":11.99},{"label":"Insuffisant","min_score":0,"max_score":9.99,"is_pass":false}]}}'::jsonb);
SELECT public.seed_grading_preset('{"scale":{"code":"v7_comp","name":"Competency","scale_type":"competency","score_max":100,"pass_mark":40,
  "bands":[{"label":"Exceeding","min_score":75,"max_score":100},{"label":"Meeting","min_score":40,"max_score":74},{"label":"Emerging","min_score":0,"max_score":39,"is_pass":false}]}}'::jsonb);
SELECT public.seed_grading_preset('{"scale":{"code":"v7_us4","name":"US 4.0","scale_type":"gpa","score_max":100,"point_max":4,"pass_mark":60,
  "bands":[{"label":"A","min_score":90,"max_score":100,"grade_point":4},{"label":"B","min_score":80,"max_score":89,"grade_point":3},{"label":"C","min_score":70,"max_score":79,"grade_point":2},
  {"label":"D","min_score":60,"max_score":69,"grade_point":1},{"label":"F","min_score":0,"max_score":59,"grade_point":0,"is_pass":false}]}}'::jsonb);
SELECT public.seed_grading_preset('{"scale":{"code":"v7_pf","name":"Pass/Fail","scale_type":"pass_fail","score_max":100,"pass_mark":50,
  "bands":[{"label":"Pass","min_score":50,"max_score":100},{"label":"Fail","min_score":0,"max_score":49,"is_pass":false}]}}'::jsonb);
COMMIT;

-- T2: SQL evaluator == TS engine fixtures (AC-3.1)
DO $$
DECLARE
  sid UUID;
  FUNCTION_CHECK TEXT;
  r RECORD;
  cases TEXT[][] := ARRAY[
    ['school_default','70','A','5'], ['school_default','69','B','4'], ['school_default','69.5','A','5'],
    ['school_default','40','E','1'], ['school_default','39','F','0'],
    ['v7_us4','90','A','4'], ['v7_us4','59','F','0'],
    ['v7_waec','75','A1','5'], ['v7_waec','74','B2','4.5'], ['v7_waec','60','C4','3.5'], ['v7_waec','39','F9','0'],
    ['v7_fr20','16','Très bien',NULL], ['v7_fr20','15.99','Bien',NULL], ['v7_fr20','9.99','Insuffisant',NULL], ['v7_fr20','25','Très bien',NULL],
    ['v7_comp','85','Exceeding',NULL], ['v7_comp','60','Meeting',NULL], ['v7_comp','30','Emerging',NULL],
    ['v7_pf','50','Pass',NULL], ['v7_pf','49','Fail',NULL]
  ];
  i INT;
BEGIN
  FOR i IN 1 .. array_length(cases, 1) LOOP
    SELECT id INTO sid FROM grading_scales WHERE code = cases[i][1];
    SELECT * INTO r FROM public.grade_for_score(sid, cases[i][2]::NUMERIC);
    IF r.label IS DISTINCT FROM cases[i][3] OR r.grade_point IS DISTINCT FROM cases[i][4]::NUMERIC THEN
      RAISE EXCEPTION 'T2 FAILED % @ % → % / % (expected % / %)', cases[i][1], cases[i][2], r.label, r.grade_point, cases[i][3], cases[i][4];
    END IF;
  END LOOP;
  RAISE NOTICE 'T2 PASS SQL evaluator matches engine fixtures (% cases)', array_length(cases, 1);
END $$;

-- T3: ESTAM parity — course owner enters CA 28 + Exam 47 on the default blueprint → 75 / A / 5 / pass
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000002', true);
DO $$
DECLARE r JSONB; v RECORD;
BEGIN
  r := public.submit_assessment_scores('e7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001',
    jsonb_build_array(
      jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',(SELECT c.id FROM assessment_components c JOIN assessment_blueprints b ON b.id=c.blueprint_id WHERE b.is_default AND c.code='ca'),'raw_score',28),
      jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',(SELECT c.id FROM assessment_components c JOIN assessment_blueprints b ON b.id=c.blueprint_id WHERE b.is_default AND c.code='exam'),'raw_score',47)
    ), FALSE);
  SELECT score, ca_score, exam_score, grade, grade_point, remark, session, semester INTO v FROM results
  WHERE student_id = 'b7000000-0000-4000-8000-000000000001' AND course_id = 'e7000000-0000-4000-8000-000000000001';
  IF v.score <> 75 OR v.ca_score <> 28 OR v.exam_score <> 47 OR v.grade <> 'A' OR v.grade_point <> 5 OR v.remark <> 'pass'
     OR v.session <> 'V7 2040/2041' OR v.semester <> 'V7 First Term' THEN
    RAISE EXCEPTION 'T3 FAILED %', row_to_json(v);
  END IF;
  RAISE NOTICE 'T3 PASS CA40+Exam60 parity (75 A 5.0, legacy session/semester filled)';
END $$;
ROLLBACK;

-- T4: stage blueprint + WAEC scale roll up automatically (AC-3.2): 8 + 15 + 14 + 62/2 = 68 → B3
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000002', true);
DO $$
DECLARE v RECORD; bp UUID := (SELECT id FROM assessment_blueprints WHERE code = 'v7_k12');
BEGIN
  PERFORM public.submit_assessment_scores('e7000000-0000-4000-8000-000000000002', '5e710000-0000-4000-8000-000000000001',
    (SELECT jsonb_agg(jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000002','component_id',c.id,'raw_score',
       CASE c.code WHEN 'homework' THEN 8 WHEN 'test' THEN 15 WHEN 'midterm' THEN 14 ELSE 62 END))
     FROM assessment_components c WHERE c.blueprint_id = bp), FALSE);
  SELECT score, exam_score, grade, grade_point, (assessment_breakdown ? 'midterm') AS has_mid INTO v FROM results
  WHERE student_id = 'b7000000-0000-4000-8000-000000000002' AND course_id = 'e7000000-0000-4000-8000-000000000002';
  IF v.score <> 68 OR v.exam_score <> 31 OR v.grade <> 'B3' OR v.grade_point <> 4 OR NOT v.has_mid THEN
    RAISE EXCEPTION 'T4 FAILED %', row_to_json(v);
  END IF;
  RAISE NOTICE 'T4 PASS stage blueprint/scale rollup (68 → B3)';
END $$;
ROLLBACK;

-- T5: finalize locks; lecturer can't edit afterwards, admin can
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE ca UUID := (SELECT c.id FROM assessment_components c JOIN assessment_blueprints b ON b.id=c.blueprint_id WHERE b.is_default AND c.code='ca');
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000002', true);
  PERFORM public.submit_assessment_scores('e7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001',
    jsonb_build_array(jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',ca,'raw_score',30)), TRUE);
  IF NOT (SELECT is_locked FROM results WHERE student_id='b7000000-0000-4000-8000-000000000001' AND course_id='e7000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'T5 FAILED finalize did not lock';
  END IF;
  BEGIN
    PERFORM public.submit_assessment_scores('e7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001',
      jsonb_build_array(jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',ca,'raw_score',40)), FALSE);
    RAISE EXCEPTION 'T5 FAILED lecturer edited a locked result';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000001', true);
  PERFORM public.submit_assessment_scores('e7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001',
    jsonb_build_array(jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',ca,'raw_score',35)), FALSE);
  RAISE NOTICE 'T5 PASS finalize locks lecturer edits; admin correction allowed';
END $$;
ROLLBACK;

-- T6: unrelated teacher can't grade or read scores (AC-4.2 for assessment_scores); out-of-range rejected
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE ca UUID := (SELECT c.id FROM assessment_components c JOIN assessment_blueprints b ON b.id=c.blueprint_id WHERE b.is_default AND c.code='ca');
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000002', true);
  PERFORM public.submit_assessment_scores('e7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001',
    jsonb_build_array(jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',ca,'raw_score',20)), FALSE);
  BEGIN
    PERFORM public.submit_assessment_scores('e7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001',
      jsonb_build_array(jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',ca,'raw_score',41)), FALSE);
    RAISE EXCEPTION 'T6 FAILED out-of-range score accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000003', true);
  IF (SELECT count(*) FROM assessment_scores) <> 0 THEN RAISE EXCEPTION 'T6 FAILED teacher B can read scores'; END IF;
  BEGIN
    PERFORM public.submit_assessment_scores('e7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001',
      jsonb_build_array(jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',ca,'raw_score',39)), FALSE);
    RAISE EXCEPTION 'T6 FAILED teacher B graded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO assessment_scores (student_id, course_id, period_id, component_id, raw_score, max_score)
    VALUES ('b7000000-0000-4000-8000-000000000001','e7000000-0000-4000-8000-000000000001','5e710000-0000-4000-8000-000000000001', ca, 40, 40);
    RAISE EXCEPTION 'T6 FAILED direct insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'T6 PASS unrelated teacher blocked; range + direct-write checks';
END $$;
ROLLBACK;

-- T7: students see their own scores only after publication; standing is self/ward/admin only
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE ca UUID := (SELECT c.id FROM assessment_components c JOIN assessment_blueprints b ON b.id=c.blueprint_id WHERE b.is_default AND c.code='ca');
        s JSONB;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000002', true);
  PERFORM public.submit_assessment_scores('e7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001',
    jsonb_build_array(jsonb_build_object('student_id','b7000000-0000-4000-8000-000000000001','component_id',ca,'raw_score',30)), FALSE);
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000004', true);
  IF (SELECT count(*) FROM assessment_scores) <> 0 THEN RAISE EXCEPTION 'T7 FAILED draft visible to student'; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000001', true);
  UPDATE results SET published = TRUE WHERE student_id = 'b7000000-0000-4000-8000-000000000001';
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000004', true);
  IF (SELECT count(*) FROM assessment_scores) <> 1 THEN RAISE EXCEPTION 'T7 FAILED published scores hidden'; END IF;
  s := public.get_student_standing('b7000000-0000-4000-8000-000000000001', '5e710000-0000-4000-8000-000000000001');
  IF (s->>'average')::NUMERIC <> 30 THEN RAISE EXCEPTION 'T7 FAILED standing %', s; END IF;
  BEGIN
    PERFORM public.get_student_standing('b7000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'T7 FAILED read another student''s standing';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'T7 PASS score visibility follows publication; standing access scoped';
END $$;
ROLLBACK;

-- T8: blueprint weights must add up to 100; non-admin can't configure grading
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000001', true);
  BEGIN
    PERFORM public.seed_grading_preset('{"blueprint":{"code":"v7_bad","name":"Bad","components":[{"code":"a","name":"A","weight":30,"max_score":30},{"code":"b","name":"B","weight":60,"max_score":60}]}}'::jsonb);
    RAISE EXCEPTION 'T8 FAILED weights 90 accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', 'a0070000-0000-4000-8000-000000000002', true);
  BEGIN
    PERFORM public.seed_grading_preset('{"scale":{"code":"v7_hack","name":"x"}}'::jsonb);
    RAISE EXCEPTION 'T8 FAILED lecturer configured grading';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'T8 PASS blueprint weight + admin-only configuration';
END $$;
ROLLBACK;
