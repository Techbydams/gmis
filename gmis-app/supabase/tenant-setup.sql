-- ============================================================
-- GMIS — Tenant Database Setup SQL
-- Run this on a fresh Supabase project to provision a new institution.
--
-- Covers every table, constraint, function, trigger, seed data,
-- and RLS policy used by the GMIS tenant portal.
--
-- Usage:
--   1. Create a new Supabase project for the institution.
--   2. Open the SQL Editor and run this entire file.
--   3. Fill in org_settings with the institution's real data.
--   4. Update organizations table in the PLATFORM DB with the
--      new project's URL + anon key.
--
-- GMIS · A product of DAMS Technologies · gmis.app
-- ============================================================

-- Enable UUID extension (usually pre-enabled on Supabase)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- SECTION 1 — CORE ACADEMIC STRUCTURE
-- ============================================================

-- ── Academic Sessions ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS academic_sessions (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       VARCHAR NOT NULL,              -- e.g. "2024/2025"
  start_year INT     NOT NULL,
  end_year   INT     NOT NULL,
  is_current BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT academic_sessions_years_check CHECK (end_year > start_year),
  CONSTRAINT academic_sessions_start_year_end_year_key UNIQUE (start_year, end_year)
);

-- ── Semesters ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS semesters (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id UUID NOT NULL REFERENCES academic_sessions(id) ON DELETE CASCADE,
  name       VARCHAR NOT NULL,             -- "First Semester", "Second Semester"
  start_date DATE,
  end_date   DATE,
  is_open    BOOLEAN DEFAULT FALSE,        -- registration window open
  is_current BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT semesters_dates_check CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  CONSTRAINT semesters_session_id_name_key UNIQUE (session_id, name)
);

-- ── Faculties ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS faculties (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       VARCHAR NOT NULL,
  code       VARCHAR NOT NULL UNIQUE,      -- e.g. "FENS"
  is_active  BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Departments ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS departments (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       VARCHAR NOT NULL,
  code       VARCHAR NOT NULL UNIQUE,      -- e.g. "CSC"
  faculty_id UUID REFERENCES faculties(id) ON DELETE SET NULL,
  is_active  BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Grading System ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS grading_system (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  grade       VARCHAR NOT NULL UNIQUE,     -- "A", "B", "C", "D", "E", "F"
  min_score   NUMERIC NOT NULL,
  max_score   NUMERIC NOT NULL,
  grade_point NUMERIC NOT NULL,
  remark      VARCHAR,                     -- "Pass", "Fail", etc.
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT grading_system_range_check  CHECK (max_score >= min_score),
  CONSTRAINT grading_system_score_check  CHECK (min_score >= 0 AND max_score <= 100),
  CONSTRAINT grading_system_point_check  CHECK (grade_point >= 0 AND grade_point <= 5)
);

-- ── Fee Types ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS fee_types (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name                 VARCHAR NOT NULL,   -- "Tuition", "Development Levy", etc.
  description          TEXT,
  paystack_subaccount  VARCHAR,            -- optional Paystack split code
  created_at           TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- SECTION 2 — PEOPLE
-- ============================================================

-- ── Admin Users ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS admin_users (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  supabase_uid        UUID UNIQUE,
  email               VARCHAR NOT NULL UNIQUE,
  full_name           VARCHAR NOT NULL,
  role                VARCHAR NOT NULL DEFAULT 'admin',
  is_active           BOOLEAN DEFAULT TRUE,
  profile_picture_url TEXT,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT admin_users_role_check CHECK (
    role = ANY (ARRAY['super_admin','admin','registrar','bursary'])
  )
);

-- ── Lecturers ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS lecturers (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  supabase_uid        UUID UNIQUE,
  email               VARCHAR NOT NULL UNIQUE,
  full_name           VARCHAR NOT NULL,
  staff_id            VARCHAR,
  department_id       UUID REFERENCES departments(id) ON DELETE SET NULL,
  phone               VARCHAR,
  profile_photo       VARCHAR,
  profile_picture_url TEXT,
  specialization      VARCHAR,
  is_active           BOOLEAN DEFAULT TRUE,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

-- ── Students ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS students (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  supabase_uid          UUID UNIQUE,
  matric_number         VARCHAR NOT NULL UNIQUE,
  application_no        VARCHAR,
  email                 VARCHAR NOT NULL UNIQUE,
  email_verified        BOOLEAN DEFAULT FALSE,
  first_name            VARCHAR NOT NULL,
  last_name             VARCHAR NOT NULL,
  other_names           VARCHAR,
  date_of_birth         DATE,
  gender                VARCHAR,
  phone                 VARCHAR,
  address               TEXT,
  state_of_origin       VARCHAR,
  profile_photo         TEXT,
  profile_picture_url   TEXT,
  id_card_photo_url     TEXT,
  department_id         UUID REFERENCES departments(id) ON DELETE SET NULL,
  level                 VARCHAR NOT NULL DEFAULT '100',
  mode_of_entry         VARCHAR DEFAULT 'utme',
  entry_session         VARCHAR,
  entry_year            VARCHAR,
  current_session       VARCHAR,
  gpa                   NUMERIC(4,2) DEFAULT 0,
  cgpa                  NUMERIC(4,2) DEFAULT 0,
  status                VARCHAR DEFAULT 'pending',
  approved_at           TIMESTAMPTZ,
  id_card_printed       BOOLEAN DEFAULT FALSE,
  id_card_paid          BOOLEAN DEFAULT FALSE,
  parent_email          VARCHAR,
  parent_supabase_uid   UUID,             -- parent auth UID (no separate table)
  force_password_reset  BOOLEAN DEFAULT TRUE,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT students_status_check CHECK (
    status = ANY (ARRAY['pending','active','suspended','graduated','withdrawn','rejected'])
  ),
  CONSTRAINT students_level_check CHECK (
    level = ANY (ARRAY['100','200','300','400','500','600'])
  ),
  CONSTRAINT students_gender_check CHECK (
    gender IS NULL OR lower(gender) = ANY (ARRAY['male','female','other','prefer not to say'])
  ),
  CONSTRAINT students_mode_of_entry_check CHECK (
    mode_of_entry = ANY (ARRAY['utme','direct_entry','transfer'])
  )
);

-- ============================================================
-- SECTION 3 — COURSES & REGISTRATION
-- ============================================================

-- ── Courses ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS courses (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_code   VARCHAR NOT NULL UNIQUE,   -- "CSC 301"
  course_name   VARCHAR NOT NULL,
  credit_units  INT NOT NULL DEFAULT 2,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  level         VARCHAR,
  semester      VARCHAR,
  lecturer_id   UUID REFERENCES lecturers(id) ON DELETE SET NULL,
  description   TEXT,
  max_students  INT,
  session       VARCHAR,
  is_active     BOOLEAN DEFAULT TRUE,
  is_elective   BOOLEAN DEFAULT FALSE,
  is_general    BOOLEAN DEFAULT FALSE,     -- cross-departmental general studies
  published     BOOLEAN DEFAULT FALSE,
  is_locked     BOOLEAN DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT courses_level_check CHECK (
    level IS NULL OR level = ANY (ARRAY['100','200','300','400','500','600'])
  ),
  CONSTRAINT courses_semester_check CHECK (
    semester IS NULL OR lower(semester) = ANY (
      ARRAY['first','second','third','first semester','second semester','third semester']
    )
  )
);

-- ── Course → Departments (general courses span depts) ─────
CREATE TABLE IF NOT EXISTS course_departments (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id     UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT course_departments_course_id_department_id_key UNIQUE (course_id, department_id)
);

-- ── Semester Registrations ────────────────────────────────
CREATE TABLE IF NOT EXISTS semester_registrations (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id    UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_id     UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  session       VARCHAR NOT NULL,
  semester      VARCHAR NOT NULL,
  status        VARCHAR DEFAULT 'registered',
  registered_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT semester_registrations_status_check CHECK (
    status = ANY (ARRAY['registered','dropped','completed'])
  ),
  CONSTRAINT semester_registrations_student_id_course_id_session_semeste_key
    UNIQUE (student_id, course_id, session, semester)
);

-- ── Course Edit Requests ──────────────────────────────────
CREATE TABLE IF NOT EXISTS course_edit_requests (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id      UUID NOT NULL REFERENCES students(id),
  registration_id UUID REFERENCES semester_registrations(id),
  request_type    VARCHAR NOT NULL,       -- 'edit', 'add', 'drop'
  old_course_id   UUID REFERENCES courses(id),
  new_course_id   UUID REFERENCES courses(id),
  reason          TEXT,
  status          VARCHAR DEFAULT 'pending',
  reviewed_by     UUID REFERENCES admin_users(id),
  reviewed_at     TIMESTAMPTZ,
  session         VARCHAR,
  semester        VARCHAR,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT course_edit_requests_request_type_check CHECK (
    request_type = ANY (ARRAY['edit','add','drop'])
  ),
  CONSTRAINT course_edit_requests_status_check CHECK (
    status = ANY (ARRAY['pending','approved','rejected'])
  )
);

-- ============================================================
-- SECTION 4 — RESULTS & GRADING
-- ============================================================

-- ── Results ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS results (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id   UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_id    UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lecturer_id  UUID REFERENCES lecturers(id),
  uploaded_by  UUID REFERENCES lecturers(id),
  session      VARCHAR NOT NULL,
  semester     VARCHAR NOT NULL,
  ca_score     NUMERIC(5,2),             -- Continuous Assessment
  exam_score   NUMERIC(5,2),            -- Examination score
  score        NUMERIC(5,2),            -- Total (ca + exam)
  grade        VARCHAR,                  -- "A", "B", "C", "D", "F"
  grade_point  NUMERIC(3,1),            -- 5.0, 4.0, 3.0, 2.0, 0.0
  remark       VARCHAR DEFAULT 'pending',
  published    BOOLEAN DEFAULT FALSE,    -- visible to student
  released_at  TIMESTAMPTZ,
  released_by  UUID,
  is_locked    BOOLEAN DEFAULT FALSE,    -- locked after submission
  is_submitted BOOLEAN DEFAULT FALSE,
  submitted_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT results_remark_check CHECK (
    remark = ANY (ARRAY['pass','fail','absent','incomplete','pending'])
  ),
  CONSTRAINT results_student_id_course_id_session_semester_key
    UNIQUE (student_id, course_id, session, semester)
);

-- ============================================================
-- SECTION 5 — TIMETABLE & ATTENDANCE
-- ============================================================

-- ── Class Timetable ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS timetable (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lecturer_id UUID REFERENCES lecturers(id),
  day_of_week VARCHAR NOT NULL,           -- "monday", "tuesday", …
  start_time  TIME NOT NULL,
  end_time    TIME NOT NULL,
  venue       VARCHAR,
  session     VARCHAR,
  semester    VARCHAR,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT timetable_day_of_week_check CHECK (
    day_of_week = ANY (ARRAY['monday','tuesday','wednesday','thursday','friday','saturday'])
  )
);

-- ── Exam Timetable ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS exam_timetable (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id    UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  exam_date    DATE NOT NULL,
  start_time   TIME NOT NULL,
  end_time     TIME NOT NULL,
  venue        VARCHAR,
  session      VARCHAR,
  semester     VARCHAR,
  instructions TEXT,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ── QR Codes (for attendance) ─────────────────────────────
CREATE TABLE IF NOT EXISTS qr_codes (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lecturer_id UUID REFERENCES lecturers(id),
  class_date  DATE NOT NULL,
  venue       VARCHAR,
  expires_at  TIMESTAMPTZ NOT NULL,       -- QR is valid until this time
  used_count  INT DEFAULT 0,
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── Attendance Records ────────────────────────────────────
CREATE TABLE IF NOT EXISTS attendance_records (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  qr_code_id  UUID,                       -- which QR was scanned
  class_date  DATE NOT NULL,
  status      VARCHAR DEFAULT 'present',
  session     VARCHAR,
  device_id   TEXT,                        -- device fingerprint (anti-proxy)
  device_hash VARCHAR,
  gps_lat     NUMERIC,
  gps_lng     NUMERIC,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT attendance_records_status_check CHECK (
    status = ANY (ARRAY['present','absent','late','excused'])
  ),
  CONSTRAINT attendance_records_student_id_course_id_class_date_key
    UNIQUE (student_id, course_id, class_date)
);

-- ============================================================
-- SECTION 6 — FEES & PAYMENTS
-- ============================================================

-- ── Fee Structure ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS fee_structure (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  fee_type_id        UUID NOT NULL REFERENCES fee_types(id) ON DELETE CASCADE,
  name               VARCHAR,
  description        TEXT,
  amount             NUMERIC(12,2) NOT NULL,
  session            VARCHAR NOT NULL,
  semester           VARCHAR,             -- NULL = applies to whole session
  level              VARCHAR,             -- NULL = applies to all levels
  department_id      UUID REFERENCES departments(id),  -- NULL = all depts
  payment_gateway_id UUID,
  is_active          BOOLEAN DEFAULT TRUE,
  created_at         TIMESTAMPTZ DEFAULT NOW()
);

-- ── Payment Gateways ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS payment_gateways (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  gateway     VARCHAR NOT NULL UNIQUE,    -- 'paystack', 'flutterwave', etc.
  is_enabled  BOOLEAN DEFAULT FALSE,
  is_default  BOOLEAN DEFAULT FALSE,
  test_mode   BOOLEAN DEFAULT TRUE,
  credentials JSONB,                      -- {secret_key, public_key, ...}
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT payment_gateways_gateway_check CHECK (
    gateway = ANY (ARRAY['paystack','flutterwave','remita','interswitch','squad','custom'])
  )
);

-- ── Payment Gateway Secrets (server-only, zero client access) ─
CREATE TABLE IF NOT EXISTS payment_gateway_secrets (
  gateway_id      UUID PRIMARY KEY REFERENCES payment_gateways(id) ON DELETE CASCADE,
  credentials     JSONB NOT NULL DEFAULT '{}'::JSONB,
  vault_secret_id UUID,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Student Payments ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS student_payments (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id           UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  fee_type_id          UUID REFERENCES fee_types(id),
  fee_structure_id     UUID REFERENCES fee_structure(id) ON DELETE SET NULL,
  amount               NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reference            VARCHAR NOT NULL UNIQUE,   -- our internal reference
  paystack_ref         VARCHAR,                   -- gateway reference
  status               VARCHAR DEFAULT 'pending',
  session              VARCHAR,
  semester             VARCHAR,
  paid_at              TIMESTAMPTZ,
  verified_at          TIMESTAMPTZ,
  gateway_payload_hash VARCHAR,
  -- Authoritative gateway & currency recorded server-side by initiate_student_payment().
  gateway              VARCHAR(32) NOT NULL DEFAULT 'paystack',
  currency_code        CHAR(3) NOT NULL DEFAULT 'NGN',
  created_at           TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT student_payments_status_check CHECK (
    status = ANY (ARRAY['pending','success','failed','refunded'])
  ),
  CONSTRAINT student_payments_gateway_check CHECK (
    gateway = ANY (ARRAY['paystack','flutterwave','remita','interswitch','squad','custom'])
  )
);

-- ── Payment Verification Audit Ledger (service_role only) ──
CREATE TABLE IF NOT EXISTS payment_verification_logs (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  payment_id     UUID REFERENCES student_payments(id) ON DELETE SET NULL,
  reference      VARCHAR NOT NULL,
  gateway        VARCHAR(32) NOT NULL,
  gateway_status VARCHAR,
  amount_minor   NUMERIC,
  currency_code  CHAR(3),
  caller_kind    VARCHAR NOT NULL CHECK (caller_kind IN ('jwt','webhook')),
  outcome        VARCHAR NOT NULL CHECK (outcome IN ('verified','rejected','already_verified')),
  detail         TEXT,
  verified_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_verification_logs_payment ON payment_verification_logs(payment_id);

-- ── Course Materials (handouts) ───────────────────────────
CREATE TABLE IF NOT EXISTS course_materials (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lecturer_id UUID NOT NULL REFERENCES lecturers(id) ON DELETE CASCADE,
  title       VARCHAR NOT NULL,
  file_name   VARCHAR NOT NULL,
  file_url    TEXT NOT NULL,
  file_size   BIGINT DEFAULT 0,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- SECTION 7 — COMMUNICATION & SOCIAL
-- ============================================================

-- ── Notifications ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID,                    -- NULL = campus broadcast; otherwise student or lecturer UID
  title           VARCHAR NOT NULL,
  message         TEXT NOT NULL,
  type            VARCHAR DEFAULT 'info',
  action_url      VARCHAR,
  attachment_url  TEXT,
  attachment_type VARCHAR,
  is_read         BOOLEAN DEFAULT FALSE,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT notifications_type_check CHECK (
    type IS NULL OR type = ANY (ARRAY['info','warning','success','alert','result','payment','announcement','general'])
  ),
  CONSTRAINT notifications_attachment_type_check CHECK (
    attachment_type IS NULL OR attachment_type = ANY (ARRAY['image','pdf'])
  )
);

-- ── News / Announcements Board ────────────────────────────
CREATE TABLE IF NOT EXISTS news (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title        VARCHAR NOT NULL,
  content      TEXT NOT NULL,
  image_url    VARCHAR,
  author_name  VARCHAR,
  is_published BOOLEAN DEFAULT FALSE,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ── Announcements (targeted) ──────────────────────────────
CREATE TABLE IF NOT EXISTS announcements (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title           VARCHAR NOT NULL,
  message         TEXT NOT NULL,
  type            VARCHAR DEFAULT 'announcement',
  attachment_url  TEXT,
  attachment_type VARCHAR,
  target_audience VARCHAR DEFAULT 'all',  -- 'all', 'students', 'lecturers', 'level_100', …
  session         VARCHAR,
  is_published    BOOLEAN DEFAULT FALSE,
  created_by      UUID REFERENCES admin_users(id),
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT announcements_type_check CHECK (
    type = ANY (ARRAY['announcement','result','payment','alert','general','info'])
  ),
  CONSTRAINT announcements_attachment_type_check CHECK (
    attachment_type = ANY (ARRAY['image','pdf'])
  ),
  CONSTRAINT announcements_target_audience_check CHECK (
    target_audience = ANY (ARRAY['all','students','lecturers',
      'level_100','level_200','level_300','level_400','level_500','level_600'])
  )
);

-- ── Chat Messages (course group chat) ────────────────────
CREATE TABLE IF NOT EXISTS chat_messages (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  sender_id   UUID NOT NULL,              -- student or lecturer UID
  receiver_id UUID,                       -- NULL = group message
  course_id   UUID REFERENCES courses(id),
  message     TEXT NOT NULL,
  is_read     BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── Social Posts ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS social_posts (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id     UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  content        TEXT NOT NULL,
  image_url      VARCHAR,
  likes_count    INT DEFAULT 0,
  comments_count INT DEFAULT 0,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ── Post Likes ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_likes (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  post_id    UUID NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT post_likes_post_id_student_id_key UNIQUE (post_id, student_id)
);

-- ── Post Comments ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_comments (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  post_id    UUID NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  content    TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- SECTION 8 — ACADEMIC CALENDAR & ELECTIONS
-- ============================================================

-- ── Academic Calendar ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS academic_calendar (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title        VARCHAR NOT NULL,
  description  TEXT,
  event_date   DATE NOT NULL,
  end_date     DATE,
  event_type   VARCHAR NOT NULL DEFAULT 'academic',
  session      VARCHAR,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT academic_calendar_event_type_check CHECK (
    event_type = ANY (ARRAY['academic','exam','registration','holiday','deadline','election'])
  )
);

-- ── Elections ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS elections (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title            VARCHAR NOT NULL,
  description      TEXT,
  position         VARCHAR NOT NULL,      -- "SUG President", "Dept. Rep", etc.
  start_date       TIMESTAMPTZ NOT NULL,
  end_date         TIMESTAMPTZ NOT NULL,
  status           VARCHAR DEFAULT 'draft',
  scope            VARCHAR DEFAULT 'sug',
  department_id    UUID REFERENCES departments(id) ON DELETE SET NULL,
  nomination_open  BOOLEAN DEFAULT FALSE,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT elections_status_check CHECK (
    status = ANY (ARRAY['draft','active','closed'])
  ),
  CONSTRAINT elections_scope_check CHECK (
    scope = ANY (ARRAY['sug','departmental'])
  )
);

-- ── Election Candidates ───────────────────────────────────
CREATE TABLE IF NOT EXISTS election_candidates (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  election_id       UUID NOT NULL REFERENCES elections(id) ON DELETE CASCADE,
  student_id        UUID NOT NULL REFERENCES students(id),
  full_name         VARCHAR NOT NULL,
  manifesto         TEXT,
  photo_url         VARCHAR,
  nomination_status VARCHAR DEFAULT 'pending',
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT election_candidates_nomination_status_check CHECK (
    nomination_status = ANY (ARRAY['pending','approved','rejected'])
  )
);

-- ── Election Votes ────────────────────────────────────────
-- UNIQUE on (election_id, voter_id) enforces one vote per student per election
CREATE TABLE IF NOT EXISTS election_votes (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  election_id  UUID NOT NULL REFERENCES elections(id) ON DELETE CASCADE,
  candidate_id UUID NOT NULL REFERENCES election_candidates(id),
  voter_id     UUID NOT NULL REFERENCES students(id),
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT election_votes_election_id_voter_id_key UNIQUE (election_id, voter_id)
);

-- ============================================================
-- SECTION 9 — CLEARANCE & SETTINGS
-- ============================================================

-- ── Student Clearance ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS clearance_items (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  department  VARCHAR NOT NULL,           -- "Library", "Bursary", "Dean", etc.
  status      VARCHAR DEFAULT 'pending',
  cleared_by  VARCHAR,
  notes       TEXT,
  session     VARCHAR,
  updated_at  TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT clearance_items_status_check CHECK (
    status = ANY (ARRAY['pending','cleared','rejected'])
  )
);

-- ── Org Settings (one row per institution) ────────────────
CREATE TABLE IF NOT EXISTS org_settings (
  id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_name             VARCHAR,
  school_logo             VARCHAR,
  school_address          TEXT,
  school_phone            VARCHAR,
  school_email            VARCHAR,
  current_session         VARCHAR,        -- "2024/2025"
  current_semester        VARCHAR,        -- "First Semester"
  allow_self_registration BOOLEAN DEFAULT TRUE,
  registration_open       BOOLEAN DEFAULT FALSE,
  require_fee_before_reg  BOOLEAN DEFAULT FALSE,
  id_card_template        TEXT,           -- base64 or URL of ID card template
  paystack_public_key     VARCHAR,        -- public key only
  paystack_secret_key     VARCHAR,        -- legacy placeholder; store secrets strictly in payment_gateway_secrets
  disabled_modules        TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  updated_at              TIMESTAMPTZ DEFAULT NOW()
);

-- ── Schema Migrations (Phase 0 Version Tracking) ──────────
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     VARCHAR PRIMARY KEY,
  description TEXT NOT NULL,
  checksum    VARCHAR NOT NULL,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- SECTION 10 — FUNCTIONS & SECURITY DEFINER RPCS
-- ============================================================

-- ── update_updated_at (timestamp trigger) ─────────────────
CREATE OR REPLACE FUNCTION public.update_updated_at()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.update_updated_at() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_updated_at() TO authenticated, service_role;

-- ── compute_result_total_score ────────────────────────────
CREATE OR REPLACE FUNCTION public.compute_result_total_score()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.ca_score IS NOT NULL OR NEW.exam_score IS NOT NULL THEN
    NEW.score := COALESCE(NEW.ca_score, 0) + COALESCE(NEW.exam_score, 0);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.compute_result_total_score() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.compute_result_total_score() TO authenticated, service_role;

-- ── guard_admin_self_update ───────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_admin_self_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    RETURN NEW;
  END IF;
  IF (NEW.role IS DISTINCT FROM OLD.role
      OR NEW.is_active IS DISTINCT FROM OLD.is_active
      OR NEW.supabase_uid IS DISTINCT FROM OLD.supabase_uid
      OR NEW.email IS DISTINCT FROM OLD.email)
     AND NOT public.is_active_super_admin() THEN
    RAISE EXCEPTION 'Unauthorized: cannot self-modify admin role, email, uid, or active flag'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_admin_self_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_admin_self_update() TO authenticated, service_role;

-- ── guard_student_self_update ─────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_student_self_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE) THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.supabase_uid IS DISTINCT FROM OLD.supabase_uid
     OR NEW.parent_supabase_uid IS DISTINCT FROM OLD.parent_supabase_uid
     OR NEW.matric_number IS DISTINCT FROM OLD.matric_number
     OR NEW.application_no IS DISTINCT FROM OLD.application_no
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
     OR NEW.department_id IS DISTINCT FROM OLD.department_id
     OR NEW.level IS DISTINCT FROM OLD.level
     OR NEW.mode_of_entry IS DISTINCT FROM OLD.mode_of_entry
     OR NEW.entry_session IS DISTINCT FROM OLD.entry_session
     OR NEW.entry_year IS DISTINCT FROM OLD.entry_year
     OR NEW.current_session IS DISTINCT FROM OLD.current_session
     OR NEW.gpa IS DISTINCT FROM OLD.gpa
     OR NEW.cgpa IS DISTINCT FROM OLD.cgpa
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.id_card_printed IS DISTINCT FROM OLD.id_card_printed
     OR NEW.id_card_paid IS DISTINCT FROM OLD.id_card_paid
     OR NEW.parent_email IS DISTINCT FROM OLD.parent_email
     OR NEW.force_password_reset IS DISTINCT FROM OLD.force_password_reset THEN
    RAISE EXCEPTION 'Unauthorized: students may only update contact/profile fields'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_student_self_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_student_self_update() TO authenticated, service_role;

-- ── guard_lecturer_self_update ────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_lecturer_self_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE) THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.supabase_uid IS DISTINCT FROM OLD.supabase_uid
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.staff_id IS DISTINCT FROM OLD.staff_id
     OR NEW.department_id IS DISTINCT FROM OLD.department_id
     OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'Unauthorized: lecturers cannot modify identity, department, or active status'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_lecturer_self_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_lecturer_self_update() TO authenticated, service_role;

-- ── guard_course_lecturer_update ──────────────────────────
CREATE OR REPLACE FUNCTION public.guard_course_lecturer_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE) THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.course_code IS DISTINCT FROM OLD.course_code
     OR NEW.course_name IS DISTINCT FROM OLD.course_name
     OR NEW.credit_units IS DISTINCT FROM OLD.credit_units
     OR NEW.department_id IS DISTINCT FROM OLD.department_id
     OR NEW.level IS DISTINCT FROM OLD.level
     OR NEW.semester IS DISTINCT FROM OLD.semester
     OR NEW.lecturer_id IS DISTINCT FROM OLD.lecturer_id
     OR NEW.session IS DISTINCT FROM OLD.session
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.published IS DISTINCT FROM OLD.published THEN
    RAISE EXCEPTION 'Unauthorized: lecturers may only submit/lock their assigned course'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_course_lecturer_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_course_lecturer_update() TO authenticated, service_role;

-- ── guard_notification_read_only_update ───────────────────
CREATE OR REPLACE FUNCTION public.guard_notification_read_only_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE) THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.message IS DISTINCT FROM OLD.message
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.action_url IS DISTINCT FROM OLD.action_url
     OR NEW.attachment_url IS DISTINCT FROM OLD.attachment_url
     OR NEW.attachment_type IS DISTINCT FROM OLD.attachment_type THEN
    RAISE EXCEPTION 'Unauthorized: non-admin users may only toggle is_read on notifications'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_notification_read_only_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_notification_read_only_update() TO authenticated, service_role;

-- ── lock_result_on_submit ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.lock_result_on_submit()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.submitted_at IS NOT NULL AND OLD.submitted_at IS NULL THEN
    NEW.is_locked = TRUE;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.lock_result_on_submit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lock_result_on_submit() TO authenticated, service_role;

-- ── calculate_gpa (SECURITY DEFINER + caller authorization) ──
CREATE OR REPLACE FUNCTION public.calculate_gpa(
  p_student_id UUID,
  p_session    VARCHAR,
  p_semester   VARCHAR
)
  RETURNS NUMERIC
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid          UUID := auth.uid();
  v_total_points NUMERIC := 0;
  v_total_units  INT     := 0;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    IF v_uid IS NULL OR NOT (
      EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND (s.supabase_uid = v_uid OR s.parent_supabase_uid = v_uid))
      OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE)
      OR EXISTS (
        SELECT 1 FROM public.semester_registrations sr
        JOIN public.courses c ON c.id = sr.course_id
        JOIN public.lecturers l ON l.id = c.lecturer_id
        WHERE sr.student_id = p_student_id AND l.supabase_uid = v_uid AND l.is_active = TRUE
      )
    ) THEN
      RAISE EXCEPTION 'Unauthorized GPA calculation request' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT
    COALESCE(SUM(r.grade_point * c.credit_units), 0),
    COALESCE(SUM(c.credit_units), 0)
  INTO v_total_points, v_total_units
  FROM public.results r
  JOIN public.courses c ON r.course_id = c.id
  WHERE r.student_id = p_student_id
    AND r.session    = p_session
    AND r.semester   = p_semester
    AND r.published  = TRUE
    AND r.grade_point IS NOT NULL;

  IF v_total_units = 0 THEN RETURN 0; END IF;
  RETURN ROUND(v_total_points / v_total_units, 2);
END;
$$;

REVOKE ALL ON FUNCTION public.calculate_gpa(UUID, VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_gpa(UUID, VARCHAR, VARCHAR) TO authenticated, service_role;

-- ── lookup_student_by_matric ──────────────────────────────
CREATE OR REPLACE FUNCTION public.lookup_student_by_matric(p_matric TEXT)
  RETURNS TABLE(email TEXT)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_clean TEXT := upper(trim(COALESCE(p_matric, '')));
BEGIN
  IF length(v_clean) < 3 THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT s.email::TEXT
  FROM public.students s
  WHERE upper(trim(s.matric_number)) = v_clean AND s.status <> 'rejected'
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_student_by_matric(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_student_by_matric(TEXT) TO anon, authenticated, service_role;

-- ── register_student ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.register_student(
  p_supabase_uid    UUID,
  p_matric_number   TEXT,
  p_email           TEXT,
  p_first_name      TEXT,
  p_last_name       TEXT,
  p_gender          TEXT,
  p_level           TEXT,
  p_department_id   UUID DEFAULT NULL,
  p_current_session TEXT DEFAULT '2024/2025',
  p_date_of_birth   DATE DEFAULT NULL,
  p_phone           TEXT DEFAULT NULL,
  p_parent_email    TEXT DEFAULT NULL
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_matric  TEXT := upper(trim(COALESCE(p_matric_number, '')));
  v_email   TEXT := lower(trim(COALESCE(p_email, '')));
  v_parent  TEXT := NULLIF(lower(trim(COALESCE(p_parent_email, ''))), '');
  v_auth_ok BOOLEAN := FALSE;
  v_id      UUID;
BEGIN
  IF p_supabase_uid IS NULL OR v_email = '' OR v_matric = '' THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'invalid_input');
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_auth_ok := (auth.uid() = p_supabase_uid);
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM auth.users u
      WHERE u.id = p_supabase_uid
        AND lower(u.email) = v_email
        AND u.created_at > NOW() - INTERVAL '30 minutes'
    ) INTO v_auth_ok;
  END IF;

  IF NOT v_auth_ok THEN
    RAISE EXCEPTION 'Unauthorized registration identity binding' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.students WHERE upper(matric_number) = v_matric) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'matric_taken');
  END IF;
  IF EXISTS (SELECT 1 FROM public.students WHERE lower(email) = v_email) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'email_taken');
  END IF;
  IF EXISTS (SELECT 1 FROM public.students WHERE supabase_uid = p_supabase_uid) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'account_already_linked');
  END IF;

  INSERT INTO public.students (
    supabase_uid, matric_number, email, first_name, last_name,
    gender, level, department_id, current_session, entry_session,
    date_of_birth, phone, parent_email, status, force_password_reset
  ) VALUES (
    p_supabase_uid, v_matric, v_email, trim(p_first_name), trim(p_last_name),
    lower(trim(COALESCE(p_gender, 'other'))), trim(p_level), p_department_id,
    COALESCE(NULLIF(trim(p_current_session), ''), '2024/2025'),
    COALESCE(NULLIF(trim(p_current_session), ''), '2024/2025'),
    p_date_of_birth, NULLIF(trim(COALESCE(p_phone, '')), ''), v_parent,
    'pending', FALSE
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object('success', TRUE, 'student_id', v_id, 'status', 'pending');
END;
$$;

REVOKE ALL ON FUNCTION public.register_student(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_student(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, TEXT, TEXT) TO anon, authenticated, service_role;

-- Remove only an immediately-created, unlinked Auth user after a definitive
-- registration rejection. Network failures must not call this function.
CREATE OR REPLACE FUNCTION public.cleanup_unlinked_student_signup(
  p_supabase_uid UUID,
  p_email TEXT
)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_deleted BOOLEAN := FALSE;
BEGIN
  IF p_supabase_uid IS NULL OR lower(trim(COALESCE(p_email, ''))) = '' THEN
    RETURN FALSE;
  END IF;

  IF auth.uid() IS NULL OR auth.uid() <> p_supabase_uid THEN
    RAISE EXCEPTION 'Unauthorized cleanup request' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.students WHERE supabase_uid = p_supabase_uid) THEN
    RETURN FALSE;
  END IF;

  DELETE FROM auth.users
  WHERE id = p_supabase_uid
    AND lower(email) = lower(trim(p_email))
    AND created_at > NOW() - INTERVAL '10 minutes';
  v_deleted := FOUND;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_unlinked_student_signup(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_unlinked_student_signup(UUID, TEXT) TO authenticated, service_role;

-- ── cast_election_vote ────────────────────────────────────
-- Voting is RPC-only so the server enforces election windows,
-- departmental eligibility, approved candidates and one vote.
CREATE OR REPLACE FUNCTION public.cast_election_vote(p_election_id UUID, p_candidate_id UUID)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid       UUID := auth.uid();
  v_student   RECORD;
  v_election  RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT s.id, s.department_id INTO v_student
  FROM public.students s
  WHERE s.supabase_uid = v_uid AND s.status = 'active'
  LIMIT 1;
  IF v_student.id IS NULL THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'not_eligible', 'message', 'Only active students can vote.');
  END IF;

  SELECT e.id, e.status, e.start_date, e.end_date, e.scope, e.department_id INTO v_election
  FROM public.elections e WHERE e.id = p_election_id;
  IF v_election.id IS NULL OR v_election.status <> 'active'
     OR now() < v_election.start_date OR now() > v_election.end_date THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'election_closed', 'message', 'This election is not open for voting.');
  END IF;

  IF v_election.scope = 'departmental'
     AND v_election.department_id IS NOT NULL
     AND v_student.department_id IS DISTINCT FROM v_election.department_id THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'not_eligible', 'message', 'You are not eligible to vote in this departmental election.');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.election_candidates c
    WHERE c.id = p_candidate_id AND c.election_id = p_election_id AND c.nomination_status = 'approved'
  ) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'invalid_candidate', 'message', 'Candidate is not on this ballot.');
  END IF;

  BEGIN
    INSERT INTO public.election_votes (election_id, candidate_id, voter_id)
    VALUES (p_election_id, p_candidate_id, v_student.id);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'already_voted', 'message', 'You have already voted in this election.');
  END;

  RETURN jsonb_build_object('success', TRUE, 'message', 'Vote cast successfully.');
END $$;
REVOKE ALL ON FUNCTION public.cast_election_vote(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cast_election_vote(UUID, UUID) TO authenticated, service_role;

-- ── claim_institution_account ─────────────────────────────
CREATE OR REPLACE FUNCTION public.claim_institution_account(p_role TEXT)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid            UUID := auth.uid();
  v_verified_email TEXT;
  v_confirmed_at   TIMESTAMPTZ;
  v_clean_role     TEXT := lower(trim(COALESCE(p_role, '')));
  v_claimed        INT  := 0;
  v_rec_id         UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF v_clean_role NOT IN ('admin', 'lecturer', 'parent', 'student') THEN
    RAISE EXCEPTION 'Invalid claim role: %', p_role USING ERRCODE = '22023';
  END IF;

  SELECT u.email, u.email_confirmed_at INTO v_verified_email, v_confirmed_at
  FROM auth.users u WHERE u.id = v_uid;

  IF v_verified_email IS NULL OR v_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Email must be confirmed before claiming an institutional account' USING ERRCODE = '42501';
  END IF;

  v_verified_email := lower(trim(v_verified_email));

  IF v_clean_role = 'admin' THEN
    UPDATE public.admin_users SET supabase_uid = v_uid
    WHERE lower(trim(email)) = v_verified_email AND supabase_uid IS NULL AND is_active = TRUE
    RETURNING id INTO v_rec_id;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
  ELSIF v_clean_role = 'lecturer' THEN
    UPDATE public.lecturers SET supabase_uid = v_uid, updated_at = NOW()
    WHERE lower(trim(email)) = v_verified_email AND supabase_uid IS NULL AND is_active = TRUE
    RETURNING id INTO v_rec_id;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
  ELSIF v_clean_role = 'student' THEN
    UPDATE public.students SET supabase_uid = v_uid, email_verified = TRUE, updated_at = NOW()
    WHERE lower(trim(email)) = v_verified_email AND supabase_uid IS NULL AND status <> 'rejected'
    RETURNING id INTO v_rec_id;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
  ELSIF v_clean_role = 'parent' THEN
    UPDATE public.students SET parent_supabase_uid = v_uid, updated_at = NOW()
    WHERE lower(trim(parent_email)) = v_verified_email AND parent_supabase_uid IS NULL AND status = 'active';
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
  END IF;

  IF v_claimed = 0 THEN
    RAISE EXCEPTION 'No unclaimed active % record found for verified email', v_clean_role USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'role', v_clean_role, 'claimed_count', v_claimed, 'record_id', v_rec_id);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_institution_account(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_institution_account(TEXT) TO authenticated, service_role;

-- ── record_qr_attendance ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.record_qr_attendance(
  p_qr_id      UUID,
  p_course_id  UUID,
  p_class_date DATE,
  p_device_id  TEXT
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid         UUID := auth.uid();
  v_student_id  UUID;
  v_course_name TEXT;
  v_dev_owner   UUID;
  v_att_id      UUID;
  v_att_status  VARCHAR;
  v_clean_dev   TEXT := NULLIF(trim(COALESCE(p_device_id, '')), '');
  v_qr          RECORD;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF v_clean_dev IS NULL THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'missing_device_id', 'message', 'Device identifier missing.');
  END IF;

  SELECT s.id INTO v_student_id FROM public.students s WHERE s.supabase_uid = v_uid AND s.status = 'active' LIMIT 1;
  IF v_student_id IS NULL THEN RAISE EXCEPTION 'Active student profile not found for caller' USING ERRCODE = '42501'; END IF;

  SELECT q.id, q.course_id, q.class_date, q.expires_at, q.is_active, c.course_code || ' — ' || c.course_name AS cname
  INTO v_qr FROM public.qr_codes q JOIN public.courses c ON c.id = q.course_id WHERE q.id = p_qr_id FOR UPDATE OF q;

  IF v_qr.id IS NULL OR v_qr.is_active = FALSE THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'qr_inactive', 'message', 'QR code not found or deactivated.');
  END IF;
  IF v_qr.course_id <> p_course_id OR v_qr.class_date <> p_class_date THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'qr_mismatch', 'message', 'QR code does not match this class session.');
  END IF;
  IF v_qr.expires_at IS NOT NULL AND v_qr.expires_at < NOW() THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'qr_expired', 'message', 'This QR code has expired.');
  END IF;

  v_course_name := v_qr.cname;

  IF NOT EXISTS (
    SELECT 1 FROM public.semester_registrations sr
    WHERE sr.student_id = v_student_id AND sr.course_id = p_course_id AND sr.status = 'registered'
  ) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'not_registered', 'course_name', v_course_name, 'message', 'You are not registered for this course.');
  END IF;

  SELECT a.student_id INTO v_dev_owner FROM public.attendance_records a
  WHERE a.device_id = v_clean_dev AND a.course_id = p_course_id AND a.class_date = p_class_date LIMIT 1;
  IF v_dev_owner IS NOT NULL AND v_dev_owner <> v_student_id THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'device_used', 'course_name', v_course_name, 'message', 'This device was already used by another student for this class today.');
  END IF;

  SELECT a.id, a.status INTO v_att_id, v_att_status FROM public.attendance_records a
  WHERE a.student_id = v_student_id AND a.course_id = p_course_id AND a.class_date = p_class_date LIMIT 1;

  IF v_att_id IS NOT NULL THEN
    IF v_att_status = 'present' THEN
      RETURN jsonb_build_object('success', TRUE, 'already_marked', TRUE, 'course_name', v_course_name, 'message', 'Your attendance was already marked for this class today.');
    END IF;
    UPDATE public.attendance_records SET status = 'present', device_id = v_clean_dev, qr_code_id = p_qr_id WHERE id = v_att_id;
  ELSE
    INSERT INTO public.attendance_records (student_id, course_id, qr_code_id, class_date, status, device_id)
    VALUES (v_student_id, p_course_id, p_qr_id, p_class_date, 'present', v_clean_dev);
  END IF;

  UPDATE public.qr_codes SET used_count = COALESCE(used_count, 0) + 1 WHERE id = p_qr_id;
  RETURN jsonb_build_object('success', TRUE, 'already_marked', FALSE, 'course_name', v_course_name, 'message', 'Your attendance has been successfully recorded.');
END;
$$;

REVOKE ALL ON FUNCTION public.record_qr_attendance(UUID, UUID, DATE, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_qr_attendance(UUID, UUID, DATE, TEXT) TO authenticated, service_role;

-- ── initiate_student_payment ──────────────────────────────
CREATE OR REPLACE FUNCTION public.initiate_student_payment(
  p_student_id       UUID,
  p_fee_structure_id UUID,
  p_gateway          TEXT DEFAULT 'paystack'
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_fee RECORD;
  v_ref TEXT;
  v_id  UUID;
  v_gw  TEXT := lower(trim(COALESCE(p_gateway, 'paystack')));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF NOT (
    EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND (s.supabase_uid = v_uid OR s.parent_supabase_uid = v_uid))
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE)
  ) THEN
    RAISE EXCEPTION 'Unauthorized payment initiation for target student' USING ERRCODE = '42501';
  END IF;

  SELECT f.id, f.fee_type_id, f.amount, f.session, f.semester INTO v_fee
  FROM public.fee_structure f WHERE f.id = p_fee_structure_id AND f.is_active = TRUE;

  IF v_fee.id IS NULL OR v_fee.amount IS NULL OR v_fee.amount <= 0 THEN
    RAISE EXCEPTION 'Active positive fee item not found' USING ERRCODE = 'P0002';
  END IF;

  v_ref := 'GMIS-' || UPPER(REPLACE(gen_random_uuid()::TEXT, '-', ''));
  INSERT INTO public.student_payments (student_id, fee_type_id, fee_structure_id, amount, reference, status, session, semester, gateway, currency_code)
  VALUES (p_student_id, v_fee.fee_type_id, v_fee.id, v_fee.amount, v_ref, 'pending', v_fee.session, v_fee.semester, v_gw, 'NGN')
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id, 'reference', v_ref, 'amount', v_fee.amount, 'currency_code', 'NGN', 'gateway', v_gw, 'status', 'pending');
END;
$$;

REVOKE ALL ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) TO authenticated, service_role;

-- ── save_payment_gateway_config ───────────────────────────
CREATE OR REPLACE FUNCTION public.save_payment_gateway_config(
  p_gateway            TEXT,
  p_is_enabled         BOOLEAN DEFAULT NULL,
  p_is_default         BOOLEAN DEFAULT NULL,
  p_test_mode          BOOLEAN DEFAULT TRUE,
  p_public_credentials JSONB DEFAULT '{}'::JSONB,
  p_secret_credentials JSONB DEFAULT '{}'::JSONB
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_gw      TEXT := lower(trim(COALESCE(p_gateway, '')));
  v_gw_id   UUID;
  v_pub     JSONB;
  v_sec     JSONB;
  v_has_sec BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE) THEN
    RAISE EXCEPTION 'Only active institution admins may manage payment gateways' USING ERRCODE = '42501';
  END IF;

  v_pub := COALESCE(p_public_credentials, '{}'::JSONB) - 'secret_key' - 'webhook_secret' - 'encryption_key' - 'api_key' - 'mac_key';
  SELECT jsonb_object_agg(k, v) INTO v_sec
  FROM jsonb_each(COALESCE(p_secret_credentials, '{}'::JSONB)) AS kv(k, v)
  WHERE k IN ('secret_key', 'webhook_secret', 'encryption_key', 'api_key', 'mac_key')
    AND jsonb_typeof(v) = 'string' AND length(trim(v #>> '{}')) > 0;

  IF p_is_default IS TRUE THEN UPDATE public.payment_gateways SET is_default = FALSE WHERE gateway <> v_gw; END IF;

  INSERT INTO public.payment_gateways (gateway, is_enabled, is_default, test_mode, credentials)
  VALUES (v_gw, COALESCE(p_is_enabled, TRUE), COALESCE(p_is_default, FALSE), COALESCE(p_test_mode, TRUE), v_pub)
  ON CONFLICT (gateway) DO UPDATE SET
    is_enabled  = COALESCE(p_is_enabled, public.payment_gateways.is_enabled),
    is_default  = COALESCE(p_is_default, public.payment_gateways.is_default),
    test_mode   = COALESCE(p_test_mode,  public.payment_gateways.test_mode),
    credentials = COALESCE(public.payment_gateways.credentials, '{}'::JSONB) || v_pub,
    updated_at  = NOW()
  RETURNING id INTO v_gw_id;

  IF v_sec IS NOT NULL AND v_sec <> '{}'::JSONB THEN
    INSERT INTO public.payment_gateway_secrets (gateway_id, credentials, updated_at)
    VALUES (v_gw_id, v_sec, NOW())
    ON CONFLICT (gateway_id) DO UPDATE SET credentials = public.payment_gateway_secrets.credentials || EXCLUDED.credentials, updated_at = NOW();
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.payment_gateway_secrets s WHERE s.gateway_id = v_gw_id AND s.credentials <> '{}'::JSONB) INTO v_has_sec;
  UPDATE public.payment_gateways SET credentials = COALESCE(credentials, '{}'::JSONB) || jsonb_build_object('has_secret', v_has_sec) WHERE id = v_gw_id;
  IF v_gw = 'paystack' AND COALESCE(v_pub->>'public_key', '') <> '' THEN
    UPDATE public.org_settings SET paystack_public_key = v_pub->>'public_key';
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'id', v_gw_id, 'has_secret', v_has_sec);
END;
$$;

REVOKE ALL ON FUNCTION public.save_payment_gateway_config(TEXT, BOOLEAN, BOOLEAN, BOOLEAN, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_payment_gateway_config(TEXT, BOOLEAN, BOOLEAN, BOOLEAN, JSONB, JSONB) TO authenticated, service_role;

-- ============================================================
-- SECTION 11 — TRIGGERS
-- ============================================================

-- ── Results: lock on submit & auto-compute total score ────
DROP TRIGGER IF EXISTS auto_lock_results ON results;
CREATE TRIGGER auto_lock_results
  BEFORE UPDATE ON results
  FOR EACH ROW
  EXECUTE FUNCTION lock_result_on_submit();

DROP TRIGGER IF EXISTS compute_results_score ON results;
CREATE TRIGGER compute_results_score
  BEFORE INSERT OR UPDATE ON results
  FOR EACH ROW
  EXECUTE FUNCTION compute_result_total_score();

DROP TRIGGER IF EXISTS trg_guard_admin_self_update ON admin_users;
CREATE TRIGGER trg_guard_admin_self_update
  BEFORE UPDATE ON admin_users
  FOR EACH ROW
  EXECUTE FUNCTION guard_admin_self_update();

DROP TRIGGER IF EXISTS trg_guard_student_self_update ON students;
CREATE TRIGGER trg_guard_student_self_update
  BEFORE UPDATE ON students
  FOR EACH ROW
  EXECUTE FUNCTION guard_student_self_update();

DROP TRIGGER IF EXISTS trg_guard_lecturer_self_update ON lecturers;
CREATE TRIGGER trg_guard_lecturer_self_update
  BEFORE UPDATE ON lecturers
  FOR EACH ROW
  EXECUTE FUNCTION guard_lecturer_self_update();

DROP TRIGGER IF EXISTS trg_guard_course_lecturer_update ON courses;
CREATE TRIGGER trg_guard_course_lecturer_update
  BEFORE UPDATE ON courses
  FOR EACH ROW
  EXECUTE FUNCTION guard_course_lecturer_update();

DROP TRIGGER IF EXISTS trg_guard_notification_read_only_update ON notifications;
CREATE TRIGGER trg_guard_notification_read_only_update
  BEFORE UPDATE ON notifications
  FOR EACH ROW
  EXECUTE FUNCTION guard_notification_read_only_update();

-- ── Results: updated_at ───────────────────────────────────
DROP TRIGGER IF EXISTS t_results ON results;
CREATE TRIGGER t_results
  BEFORE UPDATE ON results
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ── Lecturers: updated_at ─────────────────────────────────
DROP TRIGGER IF EXISTS t_lecturers ON lecturers;
CREATE TRIGGER t_lecturers
  BEFORE UPDATE ON lecturers
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ── Students: updated_at ──────────────────────────────────
DROP TRIGGER IF EXISTS t_students ON students;
CREATE TRIGGER t_students
  BEFORE UPDATE ON students
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ── Org Settings: updated_at ──────────────────────────────
DROP TRIGGER IF EXISTS t_org_settings ON org_settings;
CREATE TRIGGER t_org_settings
  BEFORE UPDATE ON org_settings
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ── News: updated_at ──────────────────────────────────────
DROP TRIGGER IF EXISTS t_news ON news;
CREATE TRIGGER t_news
  BEFORE UPDATE ON news
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ── Announcements: updated_at ─────────────────────────────
DROP TRIGGER IF EXISTS t_announcements ON announcements;
CREATE TRIGGER t_announcements
  BEFORE UPDATE ON announcements
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ── Payment Gateways: updated_at ──────────────────────────
DROP TRIGGER IF EXISTS t_payment_gateways ON payment_gateways;
CREATE TRIGGER t_payment_gateways
  BEFORE UPDATE ON payment_gateways
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- SECTION 12 — INDEXES (performance)
-- ============================================================

-- Students
CREATE INDEX IF NOT EXISTS idx_students_matric    ON students(matric_number);
CREATE INDEX IF NOT EXISTS idx_students_email     ON students(email);
CREATE INDEX IF NOT EXISTS idx_students_uid       ON students(supabase_uid);
CREATE INDEX IF NOT EXISTS idx_students_status    ON students(status);
CREATE INDEX IF NOT EXISTS idx_students_dept      ON students(department_id);

-- Lecturers
CREATE INDEX IF NOT EXISTS idx_lecturers_uid      ON lecturers(supabase_uid);
CREATE INDEX IF NOT EXISTS idx_lecturers_dept     ON lecturers(department_id);

-- Results
CREATE INDEX IF NOT EXISTS idx_results_student    ON results(student_id);
CREATE INDEX IF NOT EXISTS idx_results_course     ON results(course_id);
CREATE INDEX IF NOT EXISTS idx_results_session    ON results(session, semester);
CREATE INDEX IF NOT EXISTS idx_results_published  ON results(published);

-- Semester Registrations
CREATE INDEX IF NOT EXISTS idx_semreg_student     ON semester_registrations(student_id);
CREATE INDEX IF NOT EXISTS idx_semreg_course      ON semester_registrations(course_id);

-- Attendance
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_records(student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_course  ON attendance_records(course_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date    ON attendance_records(class_date);

-- Notifications
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(is_read);

-- Social
CREATE INDEX IF NOT EXISTS idx_posts_student      ON social_posts(student_id);

-- Elections
CREATE INDEX IF NOT EXISTS idx_votes_election     ON election_votes(election_id);
CREATE INDEX IF NOT EXISTS idx_votes_voter        ON election_votes(voter_id);

-- Courses
CREATE INDEX IF NOT EXISTS idx_courses_dept       ON courses(department_id);
CREATE INDEX IF NOT EXISTS idx_courses_session    ON courses(session, semester);

-- Chat
CREATE INDEX IF NOT EXISTS idx_chat_course        ON chat_messages(course_id);
CREATE INDEX IF NOT EXISTS idx_chat_sender        ON chat_messages(sender_id);

-- Payments
CREATE INDEX IF NOT EXISTS idx_payments_student   ON student_payments(student_id);
CREATE INDEX IF NOT EXISTS idx_payments_status    ON student_payments(status);

-- ============================================================
-- SECTION 13 — SEED DATA
-- ============================================================

-- ── Grading System (Nigerian 5-point scale) ───────────────
INSERT INTO grading_system (grade, min_score, max_score, grade_point, remark) VALUES
  ('A',  70, 100, 5.0, 'Excellent'),
  ('B',  60,  69, 4.0, 'Good'),
  ('C',  50,  59, 3.0, 'Average'),
  ('D',  45,  49, 2.0, 'Below Average'),
  ('E',  40,  44, 1.0, 'Pass'),
  ('F',   0,  39, 0.0, 'Fail')
ON CONFLICT (grade) DO NOTHING;

-- ── Default Org Settings Row ──────────────────────────────
-- Fill in with institution's real data after running this script.
INSERT INTO org_settings (
  school_name, current_session, current_semester,
  allow_self_registration, registration_open
) VALUES (
  'Institution Name',
  '2024/2025',
  'First Semester',
  TRUE,
  FALSE
) ON CONFLICT DO NOTHING;

-- ── Default Current Academic Session ─────────────────────
INSERT INTO academic_sessions (name, start_year, end_year, is_current) VALUES
  ('2024/2025', 2024, 2025, TRUE)
ON CONFLICT (start_year, end_year) DO NOTHING;

-- ── Default Semesters ─────────────────────────────────────
WITH sess AS (SELECT id FROM academic_sessions WHERE start_year = 2024 LIMIT 1)
INSERT INTO semesters (session_id, name, is_current, is_open)
SELECT s.id, sem.name, sem.is_current, FALSE
FROM sess s,
  (VALUES
    ('First Semester',  TRUE),
    ('Second Semester', FALSE)
  ) AS sem(name, is_current)
ON CONFLICT (session_id, name) DO NOTHING;

-- ── Paystack Payment Gateway (disabled by default, zero client secrets) ──
INSERT INTO payment_gateways (gateway, is_enabled, is_default, test_mode, credentials) VALUES
  ('paystack', FALSE, TRUE, TRUE, '{"public_key": "", "has_secret": false}')
ON CONFLICT (gateway) DO NOTHING;

-- ============================================================
-- SECTION 14 — VIEWS, SERVICE GRANTS & ROW LEVEL SECURITY
-- ============================================================

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Close broad default anon/PUBLIC table & sequence grants across all public tenant tables
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', r.tablename);
    IF r.tablename IN ('faculties', 'departments', 'health') THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon, authenticated', r.tablename);
    ELSIF r.tablename IN ('payment_gateway_secrets', 'payment_verification_logs', 'schema_migrations') THEN
      NULL; -- strictly service_role only
    ELSIF r.tablename = 'student_payments' THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', r.tablename);
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', r.tablename);
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Safe non-secret projections for client portals
CREATE OR REPLACE VIEW public.org_settings_public AS
  SELECT
    id, school_name, school_logo, school_address, school_phone, school_email,
    current_session, current_semester, allow_self_registration,
    registration_open, require_fee_before_reg, id_card_template,
    paystack_public_key, disabled_modules, updated_at
  FROM public.org_settings;

ALTER VIEW public.org_settings_public SET (security_invoker = false);
REVOKE ALL ON public.org_settings_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_settings_public TO anon, authenticated, service_role;

CREATE OR REPLACE VIEW public.payment_gateways_public AS
  SELECT
    id, gateway, is_enabled, is_default, test_mode,
    (COALESCE(credentials, '{}'::jsonb) - 'secret_key' - 'webhook_secret' - 'encryption_key' - 'api_key' - 'mac_key') AS public_config,
    updated_at
  FROM public.payment_gateways;

ALTER VIEW public.payment_gateways_public SET (security_invoker = false);
REVOKE ALL ON public.payment_gateways_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payment_gateways_public TO authenticated, service_role;

-- Enable RLS on all tables
ALTER TABLE faculties              ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments            ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE lecturers              ENABLE ROW LEVEL SECURITY;
ALTER TABLE students               ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses                ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_departments     ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_materials       ENABLE ROW LEVEL SECURITY;
ALTER TABLE semester_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_edit_requests   ENABLE ROW LEVEL SECURITY;
ALTER TABLE results                ENABLE ROW LEVEL SECURITY;
ALTER TABLE timetable              ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_timetable         ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_codes               ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records     ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_types              ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_structure          ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_gateways       ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_gateway_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_payments       ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications          ENABLE ROW LEVEL SECURITY;
ALTER TABLE news                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements          ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages          ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_posts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_likes             ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_comments          ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_calendar      ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_sessions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE semesters              ENABLE ROW LEVEL SECURITY;
ALTER TABLE elections              ENABLE ROW LEVEL SECURITY;
ALTER TABLE election_candidates    ENABLE ROW LEVEL SECURITY;
ALTER TABLE election_votes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE clearance_items        ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_settings           ENABLE ROW LEVEL SECURITY;
ALTER TABLE grading_system         ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_verification_logs ENABLE ROW LEVEL SECURITY;

-- ── RLS-safe identity helpers ──────────────────────────────
-- Direct subqueries on `students` inside RLS expressions recurse
-- (students -> semester_registrations -> students). These SECURITY DEFINER
-- helpers run as owner, expose only a boolean, and obey the same four
-- Phase 0 invariants as all other SECURITY DEFINER functions.
CREATE OR REPLACE FUNCTION public.is_own_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$ BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND s.supabase_uid = auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.is_own_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_own_student(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_ward_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$ BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND s.parent_supabase_uid = auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.is_ward_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_ward_student(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lecturer_teaches_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$ BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.semester_registrations sr
    JOIN public.courses c ON c.id = sr.course_id
    JOIN public.lecturers l ON l.id = c.lecturer_id
    WHERE sr.student_id = p_student_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE
  );
END $$;
REVOKE ALL ON FUNCTION public.lecturer_teaches_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lecturer_teaches_student(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_sees_lecturer(p_lecturer_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$ BEGIN
  IF auth.uid() IS NULL OR p_lecturer_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.students s
    JOIN public.semester_registrations sr ON sr.student_id = s.id
    JOIN public.courses c ON c.id = sr.course_id
    WHERE s.supabase_uid = auth.uid() AND c.lecturer_id = p_lecturer_id
  );
END $$;
REVOKE ALL ON FUNCTION public.student_sees_lecturer(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_sees_lecturer(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_enrolled_in_course(p_course_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$ BEGIN
  IF auth.uid() IS NULL OR p_course_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.students s
    JOIN public.semester_registrations sr ON sr.student_id = s.id
    WHERE s.supabase_uid = auth.uid() AND sr.course_id = p_course_id AND sr.status = 'registered'
  );
END $$;
REVOKE ALL ON FUNCTION public.student_enrolled_in_course(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_enrolled_in_course(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_super_admin()
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$ BEGIN
  IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.supabase_uid = auth.uid() AND a.role = 'super_admin' AND a.is_active = TRUE
  );
END $$;
REVOKE ALL ON FUNCTION public.is_active_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_super_admin() TO authenticated, service_role;

-- Server-only gateway secrets & verification ledger (zero anon/authenticated grants)
REVOKE ALL ON public.payment_gateway_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.payment_gateway_secrets TO service_role;
REVOKE ALL ON public.payment_verification_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.payment_verification_logs TO service_role;

-- ── Public catalog & authenticated shared reads ───────────
CREATE POLICY public_read_faculties   ON faculties        FOR SELECT TO anon, authenticated USING (TRUE);
CREATE POLICY public_read_active_depts ON departments     FOR SELECT TO anon, authenticated USING (is_active = TRUE);
CREATE POLICY admin_read_all_depts    ON departments      FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_courses       ON courses          FOR SELECT USING (auth.uid() IS NOT NULL AND (is_active = TRUE OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)));
CREATE POLICY auth_read_timetable     ON timetable        FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_read_exam_tt       ON exam_timetable   FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_read_calendar      ON academic_calendar FOR SELECT USING (
  (auth.uid() IS NOT NULL AND is_published = TRUE)
  OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
);
CREATE POLICY auth_read_sessions      ON academic_sessions FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_read_semesters     ON semesters        FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_read_grades        ON grading_system   FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_read_news          ON news             FOR SELECT USING (auth.uid() IS NOT NULL AND (is_published = TRUE OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)));
CREATE POLICY auth_read_announcements ON announcements    FOR SELECT USING (auth.uid() IS NOT NULL AND (is_published = TRUE OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)));
CREATE POLICY auth_read_fee_types     ON fee_types        FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_read_fee_structure ON fee_structure    FOR SELECT USING (auth.uid() IS NOT NULL AND (is_active = TRUE OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)));
CREATE POLICY auth_read_elections     ON elections        FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_read_candidates    ON election_candidates FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY admin_read_org_settings ON org_settings     FOR SELECT USING (
  EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
);
CREATE POLICY auth_read_course_depts  ON course_departments FOR SELECT USING (auth.uid() IS NOT NULL);

-- ── Students: least-privilege isolation per role ──────────
CREATE POLICY student_read_own ON students FOR SELECT
  USING (supabase_uid = auth.uid());
CREATE POLICY student_update_own_profile ON students FOR UPDATE
  USING (supabase_uid = auth.uid())
  WITH CHECK (supabase_uid = auth.uid());
CREATE POLICY parent_read_own_wards ON students FOR SELECT
  USING (parent_supabase_uid = auth.uid());
CREATE POLICY lecturer_read_enrolled_students ON students FOR SELECT
  USING (public.lecturer_teaches_student(students.id));
CREATE POLICY admin_all_students ON students FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- ── Results: student/parent published read, scoped lecturer ─
CREATE POLICY student_read_own_published_results ON results FOR SELECT
  USING (
    public.is_own_student(student_id)
    AND published = TRUE
  );
CREATE POLICY parent_read_own_ward_published_results ON results FOR SELECT
  USING (
    public.is_ward_student(student_id)
    AND published = TRUE
  );
CREATE POLICY lecturer_manage_results ON results FOR ALL
  USING (
    is_locked = FALSE AND published = FALSE
    AND EXISTS (
      SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id
      WHERE c.id = results.course_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE
    )
  )
  WITH CHECK (
    is_locked = FALSE AND published = FALSE
    AND EXISTS (
      SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id
      WHERE c.id = results.course_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE
    )
  );
CREATE POLICY admin_all_results ON results FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- ── Semester registrations, course edit requests & materials ─
CREATE POLICY student_manage_own_regs ON semester_registrations FOR ALL
  USING (public.is_own_student(student_id))
  WITH CHECK (public.is_own_student(student_id));
CREATE POLICY lecturer_read_course_regs ON semester_registrations FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id
      WHERE c.id = semester_registrations.course_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  );
CREATE POLICY admin_all_regs ON semester_registrations FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

CREATE POLICY admin_manage_edit_requests ON course_edit_requests FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY student_manage_own_edit_requests ON course_edit_requests FOR ALL
  USING (public.is_own_student(student_id))
  WITH CHECK (public.is_own_student(student_id));
CREATE POLICY lecturer_manage_course_edit_requests ON course_edit_requests FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id
      WHERE (c.id = course_edit_requests.old_course_id OR c.id = course_edit_requests.new_course_id)
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id
      WHERE (c.id = course_edit_requests.old_course_id OR c.id = course_edit_requests.new_course_id)
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  );

CREATE POLICY admin_manage_materials ON course_materials FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY lecturer_manage_materials ON course_materials FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM lecturers l JOIN courses c ON c.lecturer_id = l.id
      WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE
        AND l.id = course_materials.lecturer_id AND c.id = course_materials.course_id
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM lecturers l JOIN courses c ON c.lecturer_id = l.id
      WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE
        AND l.id = course_materials.lecturer_id AND c.id = course_materials.course_id
    )
  );
CREATE POLICY student_read_materials ON course_materials FOR SELECT
  USING (public.student_enrolled_in_course(course_materials.course_id));

-- ── Student payments: read-only for clients; server RPC/Edge writes ──
CREATE POLICY student_read_own_payments ON student_payments FOR SELECT
  USING (public.is_own_student(student_id));
CREATE POLICY parent_read_own_ward_payments ON student_payments FOR SELECT
  USING (public.is_ward_student(student_id));
CREATE POLICY admin_read_payments ON student_payments FOR SELECT
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- ── Notifications: active admin all; broadcast/own read; is_read toggle only ──
CREATE POLICY admin_manage_notifications ON notifications FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_notifications ON notifications FOR SELECT
  USING (auth.uid() IS NOT NULL AND (user_id IS NULL OR public.is_own_student(user_id) OR user_id = auth.uid()));
CREATE POLICY student_mark_own_notifications_read ON notifications FOR UPDATE
  USING (public.is_own_student(user_id) OR user_id = auth.uid())
  WITH CHECK (public.is_own_student(user_id) OR user_id = auth.uid());

-- ── Lecturers & Admin writes (active admins only) ─────────
CREATE POLICY lecturer_read_self ON lecturers FOR SELECT
  USING (
    supabase_uid = auth.uid()
    OR public.student_sees_lecturer(lecturers.id)
    OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );
CREATE POLICY lecturer_update_own_profile ON lecturers FOR UPDATE
  USING (supabase_uid = auth.uid() AND is_active = TRUE)
  WITH CHECK (supabase_uid = auth.uid() AND is_active = TRUE);
CREATE POLICY admin_write_courses      ON courses       FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY lecturer_lock_own_course ON courses FOR UPDATE
  USING (EXISTS (SELECT 1 FROM lecturers l WHERE l.id = courses.lecturer_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM lecturers l WHERE l.id = courses.lecturer_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE));
CREATE POLICY admin_write_faculties    ON faculties     FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_write_depts        ON departments   FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_write_fees         ON fee_structure FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_write_fee_types    ON fee_types     FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_write_timetable    ON timetable     FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_exam_timetable    ON exam_timetable     FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_academic_sessions ON academic_sessions  FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_semesters         ON semesters          FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_announcements     ON announcements      FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_academic_calendar ON academic_calendar  FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_course_departments ON course_departments FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_grading_system    ON grading_system     FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_write_lecturers    ON lecturers     FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_all_news           ON news          FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_elections   ON elections     FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_candidates  ON election_candidates FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_write_org_settings ON org_settings  FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- ── Admin users: strict super_admin insert, zero privilege escalation ──
CREATE POLICY admins_read_self ON admin_users FOR SELECT
  USING ((supabase_uid = auth.uid() AND is_active = TRUE) OR public.is_active_super_admin());
CREATE POLICY super_admin_insert_admins ON admin_users FOR INSERT
  WITH CHECK (auth.role() = 'service_role' OR public.is_active_super_admin());
CREATE POLICY admins_update_own ON admin_users FOR UPDATE
  USING (supabase_uid = auth.uid() AND is_active = TRUE)
  WITH CHECK (supabase_uid = auth.uid());

-- ── Payment gateways: active admin only ───────────────────
CREATE POLICY admin_manage_gateways ON payment_gateways FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- ── QR codes & attendance (students use record_qr_attendance RPC) ──
CREATE POLICY lecturer_manage_qr ON qr_codes FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id
      WHERE c.id = qr_codes.course_id AND l.id = qr_codes.lecturer_id
        AND l.supabase_uid = auth.uid() AND l.is_active = TRUE
    )
    OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id
      WHERE c.id = qr_codes.course_id AND l.id = qr_codes.lecturer_id
        AND l.supabase_uid = auth.uid() AND l.is_active = TRUE
    )
    OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );
CREATE POLICY student_read_active_qr ON qr_codes FOR SELECT
  USING (auth.uid() IS NOT NULL AND is_active = TRUE AND expires_at > NOW());

CREATE POLICY admin_read_attendance ON attendance_records FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY student_read_own_attendance ON attendance_records FOR SELECT
  USING (public.is_own_student(student_id));
CREATE POLICY parent_read_own_ward_attendance ON attendance_records FOR SELECT
  USING (public.is_ward_student(student_id));
CREATE POLICY lecturer_read_course_attendance ON attendance_records FOR SELECT
  USING (EXISTS (SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id WHERE c.id = attendance_records.course_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE));
CREATE POLICY lecturer_insert_course_attendance ON attendance_records FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id WHERE c.id = attendance_records.course_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE));
CREATE POLICY lecturer_update_course_attendance ON attendance_records FOR UPDATE
  USING (EXISTS (SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id WHERE c.id = attendance_records.course_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id WHERE c.id = attendance_records.course_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE));

-- ── Social, Chat, Clearance & Elections ───────────────────
CREATE POLICY auth_read_posts         ON social_posts FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY student_write_post      ON social_posts FOR INSERT WITH CHECK (public.is_own_student(student_id));
CREATE POLICY student_update_own_post ON social_posts FOR UPDATE USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));
CREATE POLICY student_delete_own_post ON social_posts FOR DELETE USING (public.is_own_student(student_id));
CREATE POLICY admin_manage_social_posts ON social_posts FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_likes         ON post_likes   FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_manage_likes       ON post_likes   FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));
CREATE POLICY auth_read_comments      ON post_comments FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY auth_manage_comments    ON post_comments FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));
CREATE POLICY admin_manage_post_comments ON post_comments FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

CREATE POLICY auth_read_own_chat_messages ON chat_messages FOR SELECT USING (
  public.is_own_student(sender_id)
  OR public.is_own_student(receiver_id)
  OR sender_id IN (SELECT id FROM lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
  OR receiver_id IN (SELECT id FROM lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
  OR (course_id IS NOT NULL AND public.student_enrolled_in_course(course_id))
  OR (course_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM courses c JOIN lecturers l ON l.id = c.lecturer_id
    WHERE c.id = chat_messages.course_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE
  ))
  OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
);
CREATE POLICY auth_insert_own_chat_message ON chat_messages FOR INSERT WITH CHECK (
  (public.is_own_student(sender_id) AND (course_id IS NULL OR public.student_enrolled_in_course(course_id)))
  OR (
    sender_id IN (SELECT id FROM lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
    AND (
      course_id IS NULL
      OR EXISTS (SELECT 1 FROM courses c WHERE c.id = chat_messages.course_id AND c.lecturer_id = chat_messages.sender_id)
    )
  )
);
CREATE POLICY auth_update_own_chat_message ON chat_messages FOR UPDATE
  USING (
    public.is_own_student(receiver_id)
    OR receiver_id IN (SELECT id FROM lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
  )
  WITH CHECK (
    public.is_own_student(receiver_id)
    OR receiver_id IN (SELECT id FROM lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
  );

CREATE POLICY student_read_clearance ON clearance_items FOR SELECT
  USING (public.is_own_student(student_id));
CREATE POLICY admin_manage_clearance ON clearance_items FOR ALL
  USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

DROP POLICY IF EXISTS student_cast_vote ON election_votes;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE INSERT, UPDATE, DELETE ON election_votes FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE INSERT, UPDATE, DELETE ON election_votes FROM anon;
  END IF;
END $$;
CREATE POLICY student_read_own_vote ON election_votes FOR SELECT USING (public.is_own_student(voter_id));
CREATE POLICY admin_manage_votes    ON election_votes FOR ALL USING (EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- ── Storage buckets & hardened policies ───────────────────
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('avatars',          'avatars',          TRUE, 5242880,  ARRAY['image/jpeg','image/png','image/webp','image/gif']),
      ('profile-photos',   'profile-photos',   TRUE, 5242880,  ARRAY['image/jpeg','image/png','image/webp']),
      ('announcements',    'announcements',    TRUE, 20971520, ARRAY['image/jpeg','image/png','image/webp','application/pdf']),
      ('id-photos',        'id-photos',        TRUE, 5242880,  ARRAY['image/jpeg','image/png','image/webp']),
      ('course-materials', 'course-materials', TRUE, 20971520, ARRAY['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','image/jpeg','image/png'])
    ON CONFLICT (id) DO NOTHING;

    CREATE POLICY "Public read announcements"    ON storage.objects FOR SELECT TO public USING (bucket_id = 'announcements');
    CREATE POLICY "Public read avatars"          ON storage.objects FOR SELECT TO public USING (bucket_id = 'avatars');
    CREATE POLICY "Public read id-photos"        ON storage.objects FOR SELECT TO public USING (bucket_id = 'id-photos');
    CREATE POLICY "public_read_course_materials" ON storage.objects FOR SELECT TO public USING (bucket_id = 'course-materials');

    CREATE POLICY "auth_upload_avatars" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id IN ('avatars', 'profile-photos'));
    CREATE POLICY "auth_update_avatars" ON storage.objects
      FOR UPDATE TO authenticated
      USING (bucket_id IN ('avatars', 'profile-photos'))
      WITH CHECK (bucket_id IN ('avatars', 'profile-photos'));
    CREATE POLICY "admin_manage_announcements_obj" ON storage.objects
      FOR ALL TO authenticated
      USING (bucket_id = 'announcements' AND EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
      WITH CHECK (bucket_id = 'announcements' AND EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
    CREATE POLICY "admin_manage_id_photos_obj" ON storage.objects
      FOR ALL TO authenticated
      USING (bucket_id = 'id-photos' AND EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
      WITH CHECK (bucket_id = 'id-photos' AND EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
    CREATE POLICY "lecturer_manage_course_materials" ON storage.objects
      FOR ALL TO authenticated
      USING (
        bucket_id = 'course-materials'
        AND (
          EXISTS (SELECT 1 FROM lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE)
          OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
        )
      )
      WITH CHECK (
        bucket_id = 'course-materials'
        AND (
          EXISTS (SELECT 1 FROM lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE)
          OR EXISTS (SELECT 1 FROM admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
        )
      );
  END IF;
END $$;

-- ── Record Phase 0 baseline migration ─────────────────────
INSERT INTO schema_migrations (version, description, checksum)
VALUES ('0001_tenant_phase0_security_and_parity', 'Phase 0 Tenant RLS isolation, payment hardening, secret isolation & SECURITY DEFINER RPCs', 'phase0-tenant-v1')
ON CONFLICT (version) DO NOTHING;

-- ============================================================
-- DONE — All Phase 0 RLS & RPC Security Controls Enabled
-- ============================================================
