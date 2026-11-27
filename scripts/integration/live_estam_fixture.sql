-- ============================================================
-- GMIS Local PG18 Fixture — Live ESTAM Tenant Parity (lwcwfofplegdgdsvwbus)
-- Staging ONLY. Mirrors the exact 35 pre-Phase-0 tables, legacy functions,
-- insecure SECURITY DEFINER student_profiles view, ALL legacy permissive RLS
-- policies, storage objects policies, and parity row counts (1 admin,
-- 2 lecturers, 14 students, 18 courses, 7 results, dummy Paystack creds).
-- ============================================================
\set ON_ERROR_STOP on

INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('af2ef6bd-8fc6-4a5c-8638-f25ebbd9a6d5', 'admin@estam.edu.ng', NOW(), NOW()),
  ('11111111-1111-4111-8111-111111111111', 'parent.a@estam.edu', NOW(), NOW()),
  ('22222222-2222-4222-8222-222222222222', 'student.a@estam.edu', NOW(), NOW()),
  ('33333333-3333-4333-8333-333333333333', 'student.b@estam.edu', NOW(), NOW()),
  ('44444444-4444-4444-8444-444444444444', 'lecturer.a@estam.edu', NOW(), NOW()),
  ('55555555-5555-4555-8555-555555555555', 'lecturer.b@estam.edu', NOW(), NOW()),
  ('77777777-7777-4777-8777-777777777777', 'nobody@estam.edu', NOW(), NOW()),
  ('88888888-8888-4888-8888-888888888888', 'unverified@estam.edu', NULL, NOW())
ON CONFLICT (id) DO NOTHING;

-- Pre-Phase 0 35 tables (NO course_materials, NO payment_gateway_secrets, NO payment_verification_logs, NO schema_migrations)
CREATE TABLE public.health (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.faculties (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), name VARCHAR NOT NULL, code VARCHAR NOT NULL UNIQUE, is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.departments (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), name VARCHAR NOT NULL, code VARCHAR NOT NULL UNIQUE, faculty_id UUID REFERENCES public.faculties(id), is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.admin_users (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), supabase_uid UUID UNIQUE, email VARCHAR NOT NULL UNIQUE, full_name VARCHAR NOT NULL, role VARCHAR DEFAULT 'admin', is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW(), profile_picture_url TEXT);
CREATE TABLE public.lecturers (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), supabase_uid UUID UNIQUE, email VARCHAR NOT NULL UNIQUE, full_name VARCHAR NOT NULL, staff_id VARCHAR NOT NULL UNIQUE, department_id UUID REFERENCES public.departments(id), phone VARCHAR, profile_photo VARCHAR, specialization VARCHAR, is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(), profile_picture_url TEXT);

CREATE TABLE public.students (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  supabase_uid UUID UNIQUE,
  matric_number VARCHAR NOT NULL UNIQUE,
  application_no VARCHAR,
  email VARCHAR NOT NULL UNIQUE,
  email_verified BOOLEAN DEFAULT FALSE,
  first_name VARCHAR NOT NULL,
  last_name VARCHAR NOT NULL,
  other_names VARCHAR,
  date_of_birth DATE,
  gender VARCHAR,
  phone VARCHAR,
  address TEXT,
  state_of_origin VARCHAR,
  profile_photo TEXT,
  department_id UUID REFERENCES public.departments(id),
  level VARCHAR DEFAULT '100',
  mode_of_entry VARCHAR DEFAULT 'UTME',
  entry_session VARCHAR,
  current_session VARCHAR,
  gpa NUMERIC,
  cgpa NUMERIC,
  status VARCHAR DEFAULT 'pending',
  approved_at TIMESTAMPTZ,
  id_card_printed BOOLEAN DEFAULT FALSE,
  id_card_paid BOOLEAN DEFAULT FALSE,
  parent_email VARCHAR,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  parent_supabase_uid UUID,
  force_password_reset BOOLEAN DEFAULT FALSE,
  profile_picture_url TEXT,
  entry_year VARCHAR,
  id_card_photo_url TEXT,
  CONSTRAINT students_status_check CHECK (status = ANY (ARRAY['pending','active','suspended','graduated','withdrawn']))
);

CREATE TABLE public.courses (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), course_code VARCHAR NOT NULL UNIQUE, course_name VARCHAR NOT NULL, credit_units INT DEFAULT 3, department_id UUID REFERENCES public.departments(id), level VARCHAR DEFAULT '100', semester VARCHAR DEFAULT 'first', lecturer_id UUID REFERENCES public.lecturers(id), description TEXT, max_students INT, session VARCHAR, is_active BOOLEAN DEFAULT TRUE, is_elective BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT NOW(), published BOOLEAN DEFAULT FALSE, is_locked BOOLEAN DEFAULT FALSE, is_general BOOLEAN DEFAULT FALSE);
CREATE TABLE public.course_departments (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE, department_id UUID REFERENCES public.departments(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.semester_registrations (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE, session VARCHAR NOT NULL, semester VARCHAR NOT NULL, status VARCHAR DEFAULT 'registered', registered_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.course_edit_requests (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, registration_id UUID, request_type VARCHAR NOT NULL, old_course_id UUID, new_course_id UUID, reason TEXT, status VARCHAR DEFAULT 'pending', reviewed_by UUID, reviewed_at TIMESTAMPTZ, session VARCHAR, semester VARCHAR, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.results (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE, lecturer_id UUID REFERENCES public.lecturers(id), session VARCHAR NOT NULL, semester VARCHAR NOT NULL, ca_score NUMERIC, exam_score NUMERIC, grade VARCHAR, grade_point NUMERIC, remark VARCHAR, published BOOLEAN DEFAULT FALSE, released_at TIMESTAMPTZ, released_by UUID, is_locked BOOLEAN DEFAULT FALSE, submitted_at TIMESTAMPTZ, uploaded_by UUID, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(), score NUMERIC, is_submitted BOOLEAN DEFAULT FALSE, UNIQUE (student_id, course_id, session, semester));
CREATE TABLE public.timetable (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE, lecturer_id UUID REFERENCES public.lecturers(id), day_of_week VARCHAR, start_time TIME, end_time TIME, venue VARCHAR, session VARCHAR, semester VARCHAR, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.exam_timetable (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE, exam_date DATE, start_time TIME, end_time TIME, venue VARCHAR, session VARCHAR, semester VARCHAR, instructions TEXT, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.qr_codes (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE, lecturer_id UUID REFERENCES public.lecturers(id) ON DELETE CASCADE, class_date DATE NOT NULL, venue VARCHAR, expires_at TIMESTAMPTZ NOT NULL, used_count INT DEFAULT 0, is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.attendance_records (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE, class_date DATE NOT NULL, status VARCHAR DEFAULT 'present', session VARCHAR, device_hash VARCHAR, gps_lat NUMERIC, gps_lng NUMERIC, qr_code_id UUID, created_at TIMESTAMPTZ DEFAULT NOW(), device_id TEXT, UNIQUE (student_id, course_id, class_date));
CREATE TABLE public.fee_types (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), name VARCHAR NOT NULL UNIQUE, description TEXT, paystack_subaccount VARCHAR, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.payment_gateways (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), gateway VARCHAR NOT NULL UNIQUE, is_enabled BOOLEAN DEFAULT FALSE, is_default BOOLEAN DEFAULT FALSE, test_mode BOOLEAN DEFAULT TRUE, credentials JSONB DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.fee_structure (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), fee_type_id UUID REFERENCES public.fee_types(id) ON DELETE CASCADE, amount NUMERIC NOT NULL, session VARCHAR, semester VARCHAR, level VARCHAR, department_id UUID REFERENCES public.departments(id), is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW(), name VARCHAR, description TEXT, payment_gateway_id UUID REFERENCES public.payment_gateways(id));
CREATE TABLE public.student_payments (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, fee_type_id UUID REFERENCES public.fee_types(id), amount NUMERIC NOT NULL, reference VARCHAR NOT NULL UNIQUE, paystack_ref VARCHAR, status VARCHAR DEFAULT 'pending', session VARCHAR, semester VARCHAR, paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.notifications (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), user_id UUID, title VARCHAR NOT NULL, message TEXT NOT NULL, type VARCHAR DEFAULT 'info', action_url VARCHAR, is_read BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT NOW(), attachment_url TEXT, attachment_type VARCHAR);
CREATE TABLE public.news (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), title VARCHAR NOT NULL, content TEXT, image_url VARCHAR, author_name VARCHAR, is_published BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.announcements (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), title VARCHAR NOT NULL, message TEXT NOT NULL, type VARCHAR, attachment_url TEXT, attachment_type VARCHAR, target_audience VARCHAR, session VARCHAR, is_published BOOLEAN DEFAULT TRUE, created_by UUID, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.chat_messages (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), sender_id UUID NOT NULL, receiver_id UUID, course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE, message TEXT NOT NULL, is_read BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.social_posts (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, content TEXT NOT NULL, image_url VARCHAR, likes_count INT DEFAULT 0, comments_count INT DEFAULT 0, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.post_likes (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), post_id UUID REFERENCES public.social_posts(id) ON DELETE CASCADE, student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE (post_id, student_id));
CREATE TABLE public.post_comments (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), post_id UUID REFERENCES public.social_posts(id) ON DELETE CASCADE, student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, content TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW());
-- Note: academic_calendar lacks is_published on live ESTAM; org_settings lacks disabled_modules
CREATE TABLE public.academic_calendar (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), title VARCHAR NOT NULL, description TEXT, event_date DATE NOT NULL, end_date DATE, event_type VARCHAR, session VARCHAR, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.academic_sessions (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), name VARCHAR NOT NULL UNIQUE, start_year INT NOT NULL, end_year INT NOT NULL, is_current BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.semesters (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), session_id UUID REFERENCES public.academic_sessions(id) ON DELETE CASCADE, name VARCHAR NOT NULL, start_date DATE, end_date DATE, is_open BOOLEAN DEFAULT FALSE, is_current BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.elections (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), title VARCHAR NOT NULL, description TEXT, position VARCHAR, start_date TIMESTAMPTZ, end_date TIMESTAMPTZ, status VARCHAR DEFAULT 'draft', created_at TIMESTAMPTZ DEFAULT NOW(), scope VARCHAR DEFAULT 'sug', department_id UUID, nomination_open BOOLEAN DEFAULT FALSE);
CREATE TABLE public.election_candidates (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), election_id UUID REFERENCES public.elections(id) ON DELETE CASCADE, student_id UUID REFERENCES public.students(id), full_name VARCHAR NOT NULL, manifesto TEXT, photo_url VARCHAR, created_at TIMESTAMPTZ DEFAULT NOW(), nomination_status VARCHAR DEFAULT 'approved');
CREATE TABLE public.election_votes (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), election_id UUID REFERENCES public.elections(id) ON DELETE CASCADE, candidate_id UUID REFERENCES public.election_candidates(id) ON DELETE CASCADE, voter_id UUID REFERENCES public.students(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE (election_id, voter_id));
CREATE TABLE public.clearance_items (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), student_id UUID REFERENCES public.students(id) ON DELETE CASCADE, department VARCHAR NOT NULL, status VARCHAR DEFAULT 'pending', cleared_by VARCHAR, notes TEXT, session VARCHAR, updated_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE public.org_settings (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), paystack_public_key VARCHAR, paystack_secret_key VARCHAR, school_name VARCHAR, school_logo VARCHAR, school_address TEXT, school_phone VARCHAR, school_email VARCHAR, current_session VARCHAR, current_semester VARCHAR, allow_self_registration BOOLEAN DEFAULT TRUE, require_fee_before_reg BOOLEAN DEFAULT FALSE, updated_at TIMESTAMPTZ DEFAULT NOW(), registration_open BOOLEAN DEFAULT FALSE, id_card_template TEXT);
CREATE TABLE public.grading_system (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), grade VARCHAR NOT NULL UNIQUE, min_score NUMERIC NOT NULL, max_score NUMERIC NOT NULL, grade_point NUMERIC NOT NULL, remark VARCHAR, created_at TIMESTAMPTZ DEFAULT NOW());

-- Pre-Phase 0 SECURITY DEFINER student_profiles view (missing security_invoker=true)
CREATE VIEW public.student_profiles AS
  SELECT id, supabase_uid, first_name, last_name, matric_number, email
  FROM public.students
  WHERE status::text = 'active'::text;

-- Pre-Phase 0 legacy functions (overloads, 6-col lookup, SECURITY DEFINER triggers)
CREATE OR REPLACE FUNCTION public.update_updated_at()
  RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END $$;

CREATE OR REPLACE FUNCTION public.lock_result_on_submit()
  RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.submitted_at IS NOT NULL AND OLD.submitted_at IS NULL THEN NEW.is_locked = TRUE; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.lookup_student_by_matric(p_matric TEXT)
  RETURNS TABLE(id UUID, supabase_uid UUID, matric_number TEXT, first_name TEXT, last_name TEXT, email TEXT)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  SELECT s.id, s.supabase_uid, s.matric_number::TEXT, s.first_name::TEXT, s.last_name::TEXT, s.email::TEXT
  FROM public.students s WHERE upper(s.matric_number) = upper(p_matric) LIMIT 1;
END $$;

CREATE OR REPLACE FUNCTION public.calculate_gpa(p_student_id UUID, p_session TEXT, p_semester TEXT)
  RETURNS NUMERIC LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN RETURN 0; END $$;

CREATE OR REPLACE FUNCTION public.register_student(
  p_supabase_uid UUID, p_matric_number TEXT, p_email TEXT, p_first_name TEXT, p_last_name TEXT,
  p_gender TEXT, p_level TEXT, p_department_id UUID, p_current_session TEXT,
  p_date_of_birth DATE, p_phone TEXT, p_parent_email TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN RETURN jsonb_build_object('success', FALSE); END $$;

-- Broad live table grants & legacy insecure policies
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lecturers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semester_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_edit_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_gateways ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clearance_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_calendar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.news ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_structure ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.elections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.election_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.election_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_timetable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semesters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grading_system ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_departments ENABLE ROW LEVEL SECURITY;

-- Exact live permissive policies
CREATE POLICY lecturer_read_students ON public.students FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE));
CREATE POLICY parent_read_wards ON public.students FOR SELECT TO authenticated USING (parent_supabase_uid = auth.uid());
CREATE POLICY student_read_own ON public.students FOR SELECT TO authenticated USING (supabase_uid = auth.uid());
CREATE POLICY student_insert_self ON public.students FOR INSERT TO authenticated WITH CHECK (supabase_uid = auth.uid());
CREATE POLICY admin_all_students ON public.students FOR ALL TO authenticated USING (auth.email() IN (SELECT email FROM public.admin_users WHERE is_active = TRUE));
CREATE POLICY admins_read_self ON public.admin_users FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY admins_can_insert ON public.admin_users FOR INSERT TO authenticated WITH CHECK (auth.email() IN (SELECT email FROM public.admin_users WHERE is_active = TRUE));
CREATE POLICY auth_read_org_settings ON public.org_settings FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY admin_only_payment_gateways ON public.payment_gateways FOR ALL TO authenticated USING (auth.email() IN (SELECT email FROM public.admin_users WHERE is_active = TRUE));
CREATE POLICY lecturer_read_all_attendance ON public.attendance_records FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE));
CREATE POLICY student_insert_own_attendance ON public.attendance_records FOR INSERT TO authenticated WITH CHECK (TRUE);
CREATE POLICY parent_read_ward_attendance ON public.attendance_records FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY parent_read_ward_payments ON public.student_payments FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY student_manage_own_payments ON public.student_payments FOR ALL TO authenticated USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY parent_read_ward_results ON public.results FOR SELECT TO authenticated USING (published = TRUE);
CREATE POLICY auth_read_active_lecturers ON public.lecturers FOR SELECT TO authenticated USING (is_active = TRUE);
CREATE POLICY auth_read_academic_calendar ON public.academic_calendar FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY lecturer_manage_edit_requests ON public.course_edit_requests FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE));
CREATE POLICY auth_read_published_news ON public.news FOR SELECT TO authenticated USING (is_published = TRUE);
CREATE POLICY auth_read_published_announcements ON public.announcements FOR SELECT TO authenticated USING (is_published = TRUE);
CREATE POLICY auth_read_active_fees ON public.fee_structure FOR SELECT TO authenticated USING (is_active = TRUE);
CREATE POLICY auth_read_courses ON public.courses FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY public_read_faculties ON public.faculties FOR SELECT TO public USING (TRUE);
CREATE POLICY public_read_active_depts ON public.departments FOR SELECT TO public USING (is_active = TRUE);
CREATE POLICY auth_read_election_candidates ON public.election_candidates FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY student_nominate_self ON public.election_candidates FOR INSERT TO authenticated WITH CHECK (TRUE);
CREATE POLICY admin_manage_timetable ON public.timetable FOR ALL TO authenticated USING (auth.email() IN (SELECT email FROM public.admin_users));
CREATE POLICY admin_manage_notifications ON public.notifications FOR ALL TO authenticated USING (auth.email() IN (SELECT email FROM public.admin_users));
CREATE POLICY auth_read_notifications ON public.notifications FOR SELECT TO authenticated USING (TRUE);

-- Exact live storage buckets & insecure TO public write policies
INSERT INTO storage.buckets (id, name, public) VALUES
  ('avatars', 'avatars', TRUE),
  ('profile-photos', 'profile-photos', TRUE),
  ('announcements', 'announcements', TRUE),
  ('id-photos', 'id-photos', TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Authenticated upload announcements" ON storage.objects FOR INSERT TO public WITH CHECK (bucket_id = 'announcements');
CREATE POLICY "Authenticated update announcements" ON storage.objects FOR UPDATE TO public USING (bucket_id = 'announcements');
CREATE POLICY "Authenticated upload avatars" ON storage.objects FOR INSERT TO public WITH CHECK (bucket_id = 'avatars');
CREATE POLICY "Authenticated update avatars" ON storage.objects FOR UPDATE TO public USING (bucket_id = 'avatars');
CREATE POLICY "Authenticated upload id-photos" ON storage.objects FOR INSERT TO public WITH CHECK (bucket_id = 'id-photos');
CREATE POLICY "Authenticated update id-photos" ON storage.objects FOR UPDATE TO public USING (bucket_id = 'id-photos');
CREATE POLICY "Public read announcements" ON storage.objects FOR SELECT TO public USING (bucket_id = 'announcements');
CREATE POLICY "Public read avatars" ON storage.objects FOR SELECT TO public USING (bucket_id = 'avatars');
CREATE POLICY "Public read id-photos" ON storage.objects FOR SELECT TO public USING (bucket_id = 'id-photos');

-- Parity ESTAM data: 1 admin (linked admin@estam.edu.ng), 2 lecturers, 14 students, 18 courses, 7 results
INSERT INTO public.faculties (id, name, code) VALUES
  ('f0000000-0000-4000-8000-000000000001', 'Science & Computing', 'FSOC');
INSERT INTO public.departments (id, name, code, faculty_id, is_active) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'Computer Science', 'CSC', 'f0000000-0000-4000-8000-000000000001', TRUE);

INSERT INTO public.admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('bbbbbbbb-0000-4000-8000-000000000099', 'af2ef6bd-8fc6-4a5c-8638-f25ebbd9a6d5', 'admin@estam.edu.ng', 'ESTAM Super Admin', 'super_admin', TRUE);

INSERT INTO public.lecturers (id, supabase_uid, email, full_name, staff_id, department_id, is_active) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'lecturer.a@estam.edu', 'Lecturer A', 'STA/001', 'd0000000-0000-4000-8000-000000000001', TRUE),
  ('aaaaaaaa-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'lecturer.b@estam.edu', 'Lecturer B', 'STA/002', 'd0000000-0000-4000-8000-000000000001', TRUE);

-- 14 students (first 2 match attack-test UUIDs & parent link; 12 additional parity students)
INSERT INTO public.students (id, supabase_uid, matric_number, email, first_name, last_name, department_id, level, status, parent_email, parent_supabase_uid, email_verified) VALUES
  ('cccccccc-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'EST/2024/001', 'student.a@estam.edu', 'Student', 'A', 'd0000000-0000-4000-8000-000000000001', '400', 'active', 'parent.a@estam.edu', '11111111-1111-4111-8111-111111111111', TRUE),
  ('cccccccc-0000-4000-8000-000000000002', '33333333-3333-4333-8333-333333333333', 'EST/2024/002', 'student.b@estam.edu', 'Student', 'B', 'd0000000-0000-4000-8000-000000000001', '400', 'active', 'parent.b@estam.edu', NULL, TRUE);
INSERT INTO public.students (matric_number, email, first_name, last_name, department_id, level, status, parent_supabase_uid, email_verified)
SELECT
  'EST/2024/' || lpad(i::text, 3, '0'),
  'student.' || i || '@estam.edu',
  'Student', i::text,
  'd0000000-0000-4000-8000-000000000001',
  '200',
  'active',
  CASE WHEN i = 3 THEN '99999999-9999-4999-8999-999999999999'::uuid ELSE NULL END,
  TRUE
FROM generate_series(3, 14) AS s(i);

-- 18 courses
INSERT INTO public.courses (id, course_code, course_name, credit_units, department_id, semester, lecturer_id, is_active, session) VALUES
  ('dddddddd-0000-4000-8000-000000000001', 'CSC 401', 'Course A', 3, 'd0000000-0000-4000-8000-000000000001', 'first', 'aaaaaaaa-0000-4000-8000-000000000001', TRUE, '2024/2025'),
  ('dddddddd-0000-4000-8000-000000000002', 'CSC 402', 'Course B', 3, 'd0000000-0000-4000-8000-000000000001', 'first', 'aaaaaaaa-0000-4000-8000-000000000002', TRUE, '2024/2025');
INSERT INTO public.courses (course_code, course_name, credit_units, department_id, semester, lecturer_id, is_active, session)
SELECT 'CSC ' || (100 + i), 'Parity Course ' || i, 3, 'd0000000-0000-4000-8000-000000000001', 'first', 'aaaaaaaa-0000-4000-8000-000000000001', TRUE, '2024/2025'
FROM generate_series(3, 18) AS s(i);

INSERT INTO public.semester_registrations (student_id, course_id, session, semester, status) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', '2024/2025', 'first', 'registered'),
  ('cccccccc-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000002', '2024/2025', 'first', 'registered');

-- 7 results
INSERT INTO public.results (student_id, course_id, lecturer_id, session, semester, ca_score, exam_score, score, grade_point, published, is_locked) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '2024/2025', 'first', 30, 50, 80, 5.0, TRUE, FALSE),
  ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002', '2024/2025', 'first', 20, 40, 60, 4.0, FALSE, FALSE),
  ('cccccccc-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002', '2024/2025', 'first', 25, 45, 70, 5.0, TRUE, TRUE),
  ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '2024/2025', 'second', 10, 20, 30, 0.0, FALSE, FALSE);
INSERT INTO public.results (student_id, course_id, lecturer_id, session, semester, ca_score, exam_score, score, grade_point, published, is_locked)
SELECT s.id, 'dddddddd-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '2024/2025', 'first', 25, 45, 70, 5.0, TRUE, FALSE
FROM public.students s WHERE s.matric_number IN ('EST/2024/004','EST/2024/005','EST/2024/006');

-- Synthetic dummy org_settings & payment_gateways matching live key layout
INSERT INTO public.org_settings (school_name, school_email, current_session, current_semester, paystack_public_key, paystack_secret_key, registration_open) VALUES
  ('ESTAM UNIVERSITY', 'info@estam.edu.ng', '2024/2025', 'first', 'pk_test_livefixture_000', 'sk_test_orgsettings_dummy_000', TRUE);

INSERT INTO public.payment_gateways (gateway, is_enabled, is_default, test_mode, credentials) VALUES
  ('paystack', TRUE, TRUE, TRUE, '{"public_key":"pk_test_livefixture_000","secret_key":"sk_test_livefixture_estam_000"}'::jsonb);

INSERT INTO public.fee_types (id, name) VALUES ('eeeeeeee-0000-4000-8000-000000000001', 'Tuition');
INSERT INTO public.fee_structure (id, fee_type_id, name, amount, session, semester, is_active) VALUES
  ('ffffffff-0000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000001', 'Tuition 400L', 500000, '2024/2025', 'first', TRUE);
INSERT INTO public.student_payments (id, student_id, fee_type_id, amount, reference, status, session, semester) VALUES
  ('99999999-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000001', 500000, 'ESTAM-FIX-001', 'pending', '2024/2025', 'first'),
  ('99999999-0000-4000-8000-000000000002', 'cccccccc-0000-4000-8000-000000000002', 'eeeeeeee-0000-4000-8000-000000000001', 500000, 'ESTAM-FIX-002', 'pending', '2024/2025', 'first');

INSERT INTO public.qr_codes (id, course_id, lecturer_id, class_date, expires_at, used_count, is_active) VALUES
  ('abcdefab-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', CURRENT_DATE, NOW() + INTERVAL '1 hour', 0, TRUE);

INSERT INTO public.grading_system (grade, min_score, max_score, grade_point, remark) VALUES
  ('A', 70, 100, 5.0, 'Excellent'), ('B', 60, 69, 4.0, 'Good'), ('C', 50, 59, 3.0, 'Average');
INSERT INTO public.academic_calendar (title, event_date, event_type, session) VALUES
  ('Matriculation Day', CURRENT_DATE + 10, 'ceremony', '2024/2025');
