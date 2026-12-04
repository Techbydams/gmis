-- GMIS staging demo school (persistent, re-runnable: nothing is overwritten).
-- psql vars: :pw (test password for all demo accounts), :url, :anon (this project's URL + anon key)
-- Accounts (all use :pw): admin@demo.gmis.test, teacher.a@demo.gmis.test, teacher.b@demo.gmis.test,
--   pupil1..pupil5@demo.gmis.test, parent@demo.gmis.test
\set ON_ERROR_STOP on
BEGIN;

-- Platform stand-in row (school slug: demo)
INSERT INTO public.org_public (id, name, slug, type, status, supabase_url, supabase_anon_key)
VALUES ('0d000000-0000-4000-8000-000000000001', 'GMIS Demo Academy', 'demo', 'combined_k12', 'approved', :'url', :'anon')
ON CONFLICT (id) DO UPDATE SET supabase_url = EXCLUDED.supabase_url, supabase_anon_key = EXCLUDED.supabase_anon_key;

-- Auth users (confirmed, email provider)
CREATE OR REPLACE FUNCTION pg_temp.mk_user(p_id UUID, p_email TEXT, p_pw TEXT, p_name TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  VALUES ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_pw, extensions.gen_salt('bf')), NOW(),
    '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', p_name), NOW(), NOW(), '', '', '', '')
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO auth.identities (user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  VALUES (p_id, p_id::TEXT, jsonb_build_object('sub', p_id::TEXT, 'email', p_email, 'email_verified', TRUE), 'email', NOW(), NOW(), NOW())
  ON CONFLICT DO NOTHING;
END $$;

SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000001', 'admin@demo.gmis.test',     :'pw', 'Demo Admin');
SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000002', 'teacher.a@demo.gmis.test', :'pw', 'Mrs Ada Okafor');
SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000003', 'teacher.b@demo.gmis.test', :'pw', 'Mr Tunde Bello');
SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000011', 'pupil1@demo.gmis.test',    :'pw', 'Chioma Eze');
SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000012', 'pupil2@demo.gmis.test',    :'pw', 'David Musa');
SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000013', 'pupil3@demo.gmis.test',    :'pw', 'Fatima Sani');
SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000014', 'pupil4@demo.gmis.test',    :'pw', 'Emeka Obi');
SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000015', 'pupil5@demo.gmis.test',    :'pw', 'Grace Adeyemi');
SELECT pg_temp.mk_user('d0000000-0000-4000-8000-000000000021', 'parent@demo.gmis.test',    :'pw', 'Mr Eze (parent)');

-- Institution settings
INSERT INTO public.org_settings (school_name) SELECT 'GMIS Demo Academy' WHERE NOT EXISTS (SELECT 1 FROM public.org_settings);
UPDATE public.org_settings SET school_name = 'GMIS Demo Academy', current_session = '2026/2027', current_semester = 'First Term',
  institution_category = 'combined_k12', enabled_stages = ARRAY['primary','junior_secondary'], country_code = 'NG',
  currency_code = 'NGN', currency_minor_units = 2, locale = 'en-NG', timezone = 'Africa/Lagos', default_language = 'en';

-- Calendar
INSERT INTO public.academic_sessions (id, name, start_year, end_year, is_current) VALUES
  ('d5000000-0000-4000-8000-000000000001', '2026/2027', 2026, 2027, TRUE),
  ('d5000000-0000-4000-8000-000000000002', '2027/2028', 2027, 2028, FALSE)
ON CONFLICT DO NOTHING;
INSERT INTO public.semesters (id, session_id, name, period_type, sequence_order, start_date, end_date, is_current, is_open, is_published) VALUES
  ('d5100000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000001', 'First Term',  'term', 1, '2026-09-14', '2026-12-18', TRUE,  TRUE,  TRUE),
  ('d5100000-0000-4000-8000-000000000002', 'd5000000-0000-4000-8000-000000000001', 'Second Term', 'term', 2, '2027-01-11', '2027-04-09', FALSE, FALSE, TRUE),
  ('d5100000-0000-4000-8000-000000000003', 'd5000000-0000-4000-8000-000000000001', 'Third Term',  'term', 3, '2027-04-26', '2027-07-23', FALSE, FALSE, TRUE)
ON CONFLICT DO NOTHING;

-- Structure: Primary (P4 → P5) and JSS (JSS1 → JSS2)
INSERT INTO public.education_stages (id, stage_key, name, short_label, age_tier, sort_order) VALUES
  ('d5700000-0000-4000-8000-000000000001', 'primary', 'Primary School', 'PRY', 'child', 1),
  ('d5700000-0000-4000-8000-000000000002', 'junior_secondary', 'Junior Secondary', 'JSS', 'teen', 2)
ON CONFLICT DO NOTHING;
INSERT INTO public.academic_levels (id, stage_id, level_code, name, sequence_order) VALUES
  ('d1700000-0000-4000-8000-000000000004', 'd5700000-0000-4000-8000-000000000001', 'P4', 'Primary 4', 4),
  ('d1700000-0000-4000-8000-000000000005', 'd5700000-0000-4000-8000-000000000001', 'P5', 'Primary 5', 5),
  ('d1700000-0000-4000-8000-000000000011', 'd5700000-0000-4000-8000-000000000002', 'JSS1', 'JSS 1', 1),
  ('d1700000-0000-4000-8000-000000000012', 'd5700000-0000-4000-8000-000000000002', 'JSS2', 'JSS 2', 2)
ON CONFLICT DO NOTHING;
UPDATE public.academic_levels SET next_level_id = 'd1700000-0000-4000-8000-000000000005' WHERE id = 'd1700000-0000-4000-8000-000000000004' AND next_level_id IS NULL;
UPDATE public.academic_levels SET next_level_id = 'd1700000-0000-4000-8000-000000000012' WHERE id = 'd1700000-0000-4000-8000-000000000011' AND next_level_id IS NULL;

-- People
INSERT INTO public.admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('da000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'admin@demo.gmis.test', 'Demo Admin', 'super_admin', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO public.lecturers (id, supabase_uid, email, full_name, staff_id, is_active, staff_role) VALUES
  ('dc000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'teacher.a@demo.gmis.test', 'Mrs Ada Okafor', 'DEMO/T001', TRUE, 'class_teacher'),
  ('dc000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003', 'teacher.b@demo.gmis.test', 'Mr Tunde Bello', 'DEMO/T002', TRUE, 'teacher')
ON CONFLICT DO NOTHING;

INSERT INTO public.rooms (id, code, name, capacity, room_type) VALUES
  ('d0000000-aaaa-4000-8000-000000000001', 'R1', 'Classroom 1', 35, 'classroom'),
  ('d0000000-aaaa-4000-8000-000000000002', 'LAB1', 'Science Lab', 30, 'laboratory')
ON CONFLICT DO NOTHING;

INSERT INTO public.class_sections (id, academic_session_id, stage_id, level_id, section_code, name, capacity, homeroom_teacher_id, room_id) VALUES
  ('dcc00000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000001', 'd5700000-0000-4000-8000-000000000001', 'd1700000-0000-4000-8000-000000000004', 'A', 'Primary 4A', 30, 'dc000000-0000-4000-8000-000000000001', 'd0000000-aaaa-4000-8000-000000000001'),
  ('dcc00000-0000-4000-8000-000000000002', 'd5000000-0000-4000-8000-000000000001', 'd5700000-0000-4000-8000-000000000002', 'd1700000-0000-4000-8000-000000000011', 'A', 'JSS 1A', 35, 'dc000000-0000-4000-8000-000000000002', NULL),
  ('dcc00000-0000-4000-8000-000000000003', 'd5000000-0000-4000-8000-000000000002', 'd5700000-0000-4000-8000-000000000001', 'd1700000-0000-4000-8000-000000000005', 'A', 'Primary 5A', 30, NULL, NULL)
ON CONFLICT DO NOTHING;

INSERT INTO public.students (id, supabase_uid, admission_number, email, first_name, last_name, status, email_verified,
                             stage_id, level_id, class_section_id, parent_email, parent_supabase_uid) VALUES
  ('db000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000011', 'DEMO/P4/001', 'pupil1@demo.gmis.test', 'Chioma', 'Eze',     'active', TRUE, 'd5700000-0000-4000-8000-000000000001', 'd1700000-0000-4000-8000-000000000004', 'dcc00000-0000-4000-8000-000000000001', 'parent@demo.gmis.test', 'd0000000-0000-4000-8000-000000000021'),
  ('db000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000012', 'DEMO/P4/002', 'pupil2@demo.gmis.test', 'David',  'Musa',    'active', TRUE, 'd5700000-0000-4000-8000-000000000001', 'd1700000-0000-4000-8000-000000000004', 'dcc00000-0000-4000-8000-000000000001', NULL, NULL),
  ('db000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000013', 'DEMO/P4/003', 'pupil3@demo.gmis.test', 'Fatima', 'Sani',    'active', TRUE, 'd5700000-0000-4000-8000-000000000001', 'd1700000-0000-4000-8000-000000000004', 'dcc00000-0000-4000-8000-000000000001', NULL, NULL),
  ('db000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000014', 'DEMO/J1/001', 'pupil4@demo.gmis.test', 'Emeka',  'Obi',     'active', TRUE, 'd5700000-0000-4000-8000-000000000002', 'd1700000-0000-4000-8000-000000000011', 'dcc00000-0000-4000-8000-000000000002', NULL, NULL),
  ('db000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000015', 'DEMO/J1/002', 'pupil5@demo.gmis.test', 'Grace',  'Adeyemi', 'active', TRUE, 'd5700000-0000-4000-8000-000000000002', 'd1700000-0000-4000-8000-000000000011', 'dcc00000-0000-4000-8000-000000000002', NULL, NULL)
ON CONFLICT DO NOTHING;

INSERT INTO public.student_enrollments (student_id, academic_session_id, stage_id, level_id, class_section_id, enrollment_status, is_current)
SELECT s.id, 'd5000000-0000-4000-8000-000000000001', s.stage_id, s.level_id, s.class_section_id, 'active', TRUE
FROM public.students s WHERE s.id::TEXT LIKE 'db000000-%'
  AND NOT EXISTS (SELECT 1 FROM public.student_enrollments e WHERE e.student_id = s.id AND e.is_current);

-- Subjects (whole-class) + allocations + registrations
INSERT INTO public.courses (id, course_code, course_name, credit_units, is_active, unit_type, enrollment_mode, stage_id, level_id, lecturer_id, is_compulsory) VALUES
  ('dd000000-0000-4000-8000-000000000001', 'P4-MTH', 'Mathematics',   0, TRUE, 'subject', 'cohort_assigned', 'd5700000-0000-4000-8000-000000000001', 'd1700000-0000-4000-8000-000000000004', 'dc000000-0000-4000-8000-000000000001', TRUE),
  ('dd000000-0000-4000-8000-000000000002', 'P4-ENG', 'English',       0, TRUE, 'subject', 'cohort_assigned', 'd5700000-0000-4000-8000-000000000001', 'd1700000-0000-4000-8000-000000000004', 'dc000000-0000-4000-8000-000000000001', TRUE),
  ('dd000000-0000-4000-8000-000000000003', 'P4-SCI', 'Basic Science', 0, TRUE, 'subject', 'cohort_assigned', 'd5700000-0000-4000-8000-000000000001', 'd1700000-0000-4000-8000-000000000004', NULL, TRUE),
  ('dd000000-0000-4000-8000-000000000004', 'J1-MTH', 'Mathematics',   0, TRUE, 'subject', 'cohort_assigned', 'd5700000-0000-4000-8000-000000000002', 'd1700000-0000-4000-8000-000000000011', 'dc000000-0000-4000-8000-000000000002', TRUE),
  ('dd000000-0000-4000-8000-000000000005', 'J1-ENG', 'English',       0, TRUE, 'subject', 'cohort_assigned', 'd5700000-0000-4000-8000-000000000002', 'd1700000-0000-4000-8000-000000000011', 'dc000000-0000-4000-8000-000000000002', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO public.teaching_allocations (lecturer_id, academic_session_id, stage_id, class_section_id, course_id, allocation_role) VALUES
  ('dc000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000001', 'd5700000-0000-4000-8000-000000000001', 'dcc00000-0000-4000-8000-000000000001', NULL, 'class_teacher'),
  ('dc000000-0000-4000-8000-000000000002', 'd5000000-0000-4000-8000-000000000001', 'd5700000-0000-4000-8000-000000000001', 'dcc00000-0000-4000-8000-000000000001', 'dd000000-0000-4000-8000-000000000003', 'subject_teacher'),
  ('dc000000-0000-4000-8000-000000000002', 'd5000000-0000-4000-8000-000000000001', 'd5700000-0000-4000-8000-000000000002', 'dcc00000-0000-4000-8000-000000000002', NULL, 'class_teacher')
ON CONFLICT DO NOTHING;

INSERT INTO public.semester_registrations (student_id, course_id, session, semester, status)
SELECT s.id, c.id, '2026/2027', 'First Term', 'registered'
FROM public.students s JOIN public.courses c ON c.level_id = s.level_id
WHERE s.id::TEXT LIKE 'db000000-%' AND c.id::TEXT LIKE 'dd000000-%'
  AND NOT EXISTS (SELECT 1 FROM public.semester_registrations r WHERE r.student_id = s.id AND r.course_id = c.id);

-- Grading: WAEC-style default scale, K-12 term structure, distinctions
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
SELECT set_config('request.jwt.claim.role', 'service_role', TRUE);
SELECT public.seed_grading_preset('{
  "scale":{"code":"waec_a1_f9","name":"WAEC style (A1–F9)","scale_type":"letter","score_max":100,"point_max":5,"pass_mark":40,"decimals":0,
    "bands":[{"label":"A1","min_score":75,"max_score":100,"grade_point":5,"remark":"Excellent"},{"label":"B2","min_score":70,"max_score":74,"grade_point":4.5,"remark":"Very good"},
      {"label":"B3","min_score":65,"max_score":69,"grade_point":4,"remark":"Good"},{"label":"C4","min_score":60,"max_score":64,"grade_point":3.5,"remark":"Credit"},
      {"label":"C5","min_score":55,"max_score":59,"grade_point":3,"remark":"Credit"},{"label":"C6","min_score":50,"max_score":54,"grade_point":2.5,"remark":"Credit"},
      {"label":"D7","min_score":45,"max_score":49,"grade_point":2,"remark":"Pass"},{"label":"E8","min_score":40,"max_score":44,"grade_point":1,"remark":"Pass"},
      {"label":"F9","min_score":0,"max_score":39,"grade_point":0,"remark":"Fail","is_pass":false}]},
  "awards":[{"label":"Distinction","applies_to":"period","min_value":75,"max_value":100},{"label":"Credit","applies_to":"period","min_value":60,"max_value":74.99},
            {"label":"Pass","applies_to":"period","min_value":40,"max_value":59.99}],
  "blueprint":{"code":"k12_term","name":"Term: HW 10 + Test 20 + Mid-term 20 + Exam 50","components":[
    {"code":"homework","name":"Homework","component_type":"assignment","weight":10,"max_score":10},
    {"code":"test","name":"Class test","component_type":"test","weight":20,"max_score":20},
    {"code":"midterm","name":"Mid-term","component_type":"test","weight":20,"max_score":20},
    {"code":"exam","name":"Examination","component_type":"exam","weight":50,"max_score":100}]},
  "make_default":true,"stage_keys":["primary","junior_secondary"]}'::jsonb);
INSERT INTO public.student_progression_rules (name, basis, min_value, max_failed_units, outcome_on_fail, probation_min)
SELECT 'Demo school rule', 'average', 50, 1, 'repeated', 40
WHERE NOT EXISTS (SELECT 1 FROM public.student_progression_rules);

COMMIT;
SELECT 'Seed OK: ' || (SELECT count(*) FROM public.students WHERE id::TEXT LIKE 'db000000-%') || ' pupils, '
  || (SELECT count(*) FROM public.courses WHERE id::TEXT LIKE 'dd000000-%') || ' subjects' AS result;
