-- ============================================================
-- GMIS — Phase 2 Global Academic Structure, Multi-Stage Calendars,
--        Adaptive Localization & Cohort Operations (Tenant DB)
-- File: 0003_tenant_phase2_global_academic_structure.sql
-- Rollback: rollback/0003_tenant_phase2_global_academic_structure_rollback.sql
--
-- Prerequisites:
--   - 0000_tenant_canonical_baseline (tenant-setup.sql)
--   - 0001_tenant_phase0_security_and_parity.sql
--
-- Architectural Invariants:
--   1. Idempotent & Transactional (BEGIN ... COMMIT).
--   2. Non-destructive evolution of existing university tables:
--      faculties, departments, courses, academic_sessions, semesters,
--      students, lecturers, org_settings remain backwards-compatible.
--   3. ZERO medical/allergy/emergency columns added to `students`
--      (strictly reserved for Phase 4 `student_safety_profiles`).
--   4. Every SECURITY DEFINER function pins SET search_path = public, pg_catalog,
--      revokes EXECUTE from PUBLIC (OID 0), and enforces role/ownership checks.
--   5. RLS enabled on every new table; zero unauthenticated PII exposure.
--
-- GMIS · A product of DAMS Technologies · gmis.app
-- ============================================================

BEGIN;

-- ── 0. Pre-checks & Constraint Evolution (Wave 0) ──────────────

-- Drop legacy university-only CHECK constraints safely by inspecting catalog
DO $$
DECLARE
  r RECORD;
BEGIN
  -- students: drop level & mode_of_entry hardcoded Nigerian checks
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.students'::regclass
      AND contype = 'c'
      AND (
        conname IN ('students_level_check', 'students_mode_of_entry_check')
        OR pg_get_constraintdef(oid) ~* '\y(100|200|300|400|500|600|UTME)\y'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.students DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  -- courses: drop level (100..600) & semester (first/second/both) checks
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.courses'::regclass
      AND contype = 'c'
      AND (
        conname IN ('courses_level_check', 'courses_semester_check')
        OR pg_get_constraintdef(oid) ~* '\y(100|200|300|400|500|600|first|second)\y'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.courses DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  -- academic_sessions: allow single calendar year (end_year >= start_year)
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.academic_sessions'::regclass
      AND contype = 'c'
      AND (
        conname = 'academic_sessions_years_check'
        OR pg_get_constraintdef(oid) ILIKE '%end_year%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.academic_sessions DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  -- semesters: replace rigid UNIQUE(session_id, name) with scoped unique indexes
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.semesters'::regclass
      AND contype = 'u'
  LOOP
    EXECUTE format('ALTER TABLE public.semesters DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  -- grading_system: expand point scale beyond 5.0 (supports /20, 4.0, 5.0, 100%)
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.grading_system'::regclass
      AND contype = 'c'
      AND (
        conname = 'grading_system_point_check'
        OR pg_get_constraintdef(oid) ILIKE '%grade_point%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.grading_system DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.academic_sessions
  ADD COLUMN IF NOT EXISTS cycle_type  VARCHAR(32) NOT NULL DEFAULT 'academic_year',
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN     NOT NULL DEFAULT FALSE;

ALTER TABLE public.academic_sessions
  ADD CONSTRAINT academic_sessions_years_check CHECK (end_year >= start_year);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'academic_sessions_cycle_type_check'
  ) THEN
    ALTER TABLE public.academic_sessions
      ADD CONSTRAINT academic_sessions_cycle_type_check
      CHECK (cycle_type IN ('academic_year','calendar_year','cohort_cycle','custom'));
  END IF;
END $$;

ALTER TABLE public.grading_system
  ADD CONSTRAINT grading_system_point_check CHECK (grade_point >= 0 AND grade_point <= 100);

ALTER TABLE public.courses
  ALTER COLUMN credit_units SET DEFAULT 0;

ALTER TABLE public.courses
  ALTER COLUMN level DROP NOT NULL,
  ALTER COLUMN semester DROP NOT NULL;

ALTER TABLE public.students
  ALTER COLUMN matric_number DROP NOT NULL,
  ALTER COLUMN level DROP NOT NULL;

-- ── 1. org_settings Localization & org_settings_public View (Wave 1) ──

ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS institution_category  VARCHAR(64)  NOT NULL DEFAULT 'university',
  ADD COLUMN IF NOT EXISTS enabled_stages        TEXT[]       NOT NULL DEFAULT ARRAY['undergraduate']::TEXT[],
  ADD COLUMN IF NOT EXISTS country_code          CHAR(2)      NOT NULL DEFAULT 'NG',
  ADD COLUMN IF NOT EXISTS currency_code         CHAR(3)      NOT NULL DEFAULT 'NGN',
  ADD COLUMN IF NOT EXISTS currency_minor_units  SMALLINT     NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS locale                VARCHAR(16)  NOT NULL DEFAULT 'en-NG',
  ADD COLUMN IF NOT EXISTS timezone              VARCHAR(64)  NOT NULL DEFAULT 'Africa/Lagos',
  ADD COLUMN IF NOT EXISTS default_language      VARCHAR(16)  NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS date_format           VARCHAR(24)  NOT NULL DEFAULT 'DD/MM/YYYY',
  ADD COLUMN IF NOT EXISTS terminology_overrides JSONB        NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS config                JSONB        NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'org_settings_currency_minor_units_check'
  ) THEN
    ALTER TABLE public.org_settings
      ADD CONSTRAINT org_settings_currency_minor_units_check
      CHECK (currency_minor_units BETWEEN 0 AND 4);
  END IF;
END $$;

-- Strictly append new columns after existing Phase 0 projection columns
CREATE OR REPLACE VIEW public.org_settings_public AS
  SELECT
    id,
    school_name,
    school_logo,
    school_address,
    school_phone,
    school_email,
    current_session,
    current_semester,
    allow_self_registration,
    registration_open,
    require_fee_before_reg,
    id_card_template,
    paystack_public_key,
    disabled_modules,
    updated_at,
    institution_category,
    enabled_stages,
    country_code,
    currency_code,
    currency_minor_units,
    locale,
    timezone,
    default_language,
    date_format,
    terminology_overrides,
    config
  FROM public.org_settings;

ALTER VIEW public.org_settings_public SET (security_invoker = false);
REVOKE ALL ON public.org_settings_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_settings_public TO anon, authenticated, service_role;

-- ── 2. Five-Layer Global Academic Structure Tables (Waves 2–4) ──

-- Layer 2a: Education Stages (Nursery, Primary, JSS, SSS, Undergraduate, etc.)
CREATE TABLE IF NOT EXISTS public.education_stages (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_key             VARCHAR(48) NOT NULL UNIQUE,
  name                  VARCHAR(120) NOT NULL,
  short_label           VARCHAR(40),
  age_tier              VARCHAR(24) NOT NULL DEFAULT 'adult'
    CHECK (age_tier IN ('early_childhood','child','teen','adult')),
  grading_scale_id      VARCHAR(48),
  terminology_overrides JSONB       NOT NULL DEFAULT '{}'::jsonb,
  sort_order            INT         NOT NULL DEFAULT 0,
  is_active             BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_education_stages_active_sort
  ON public.education_stages (is_active, sort_order, name);

-- Layer 2b: Academic Levels / Grades / Classes within Stages
CREATE TABLE IF NOT EXISTS public.academic_levels (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id       UUID        NOT NULL REFERENCES public.education_stages(id) ON DELETE CASCADE,
  level_code     VARCHAR(32) NOT NULL,
  name           VARCHAR(120) NOT NULL,
  sequence_order INT         NOT NULL DEFAULT 1,
  is_terminal    BOOLEAN     NOT NULL DEFAULT FALSE,
  is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (stage_id, level_code)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_academic_levels_stage_code_ci
  ON public.academic_levels (stage_id, lower(trim(level_code)));

CREATE INDEX IF NOT EXISTS idx_academic_levels_stage_seq
  ON public.academic_levels (stage_id, sequence_order, name);

-- Layer 3: Recursive Organisational Divisions (Faculties, Schools, Sections, Departments, Cycles)
CREATE TABLE IF NOT EXISTS public.academic_divisions (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id        UUID         REFERENCES public.academic_divisions(id) ON DELETE CASCADE,
  stage_id         UUID         REFERENCES public.education_stages(id) ON DELETE SET NULL,
  division_type    VARCHAR(48)  NOT NULL DEFAULT 'department'
    CHECK (division_type IN (
      'faculty','school','college','institute','centre','section',
      'cycle','key_stage','division','department','pathway','stream','custom'
    )),
  code             VARCHAR(40),
  name             VARCHAR(160) NOT NULL,
  head_lecturer_id UUID         REFERENCES public.lecturers(id) ON DELETE SET NULL,
  sort_order       INT          NOT NULL DEFAULT 0,
  is_active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_academic_divisions_parent_name
  ON public.academic_divisions (
    COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(trim(name))
  );

CREATE INDEX IF NOT EXISTS idx_academic_divisions_parent_stage
  ON public.academic_divisions (parent_id, stage_id, sort_order);

-- Prevent circular parent hierarchies in academic_divisions
CREATE OR REPLACE FUNCTION public.check_academic_division_no_cycle()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_has_cycle BOOLEAN := FALSE;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'Academic division cannot be its own parent' USING ERRCODE = '22023';
  END IF;

  WITH RECURSIVE ancestors AS (
    SELECT id, parent_id
    FROM public.academic_divisions
    WHERE id = NEW.parent_id
    UNION ALL
    SELECT d.id, d.parent_id
    FROM public.academic_divisions d
    JOIN ancestors a ON a.parent_id = d.id
  )
  SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = NEW.id) INTO v_has_cycle;

  IF v_has_cycle THEN
    RAISE EXCEPTION 'Circular academic_divisions parent hierarchy is not allowed' USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_academic_division_no_cycle() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_academic_division_no_cycle() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_check_academic_division_no_cycle ON public.academic_divisions;
CREATE TRIGGER trg_check_academic_division_no_cycle
  BEFORE INSERT OR UPDATE OF parent_id ON public.academic_divisions
  FOR EACH ROW
  EXECUTE FUNCTION public.check_academic_division_no_cycle();

-- Backfill & keep faculties/departments linked to academic_divisions
ALTER TABLE public.faculties
  ADD COLUMN IF NOT EXISTS division_id UUID REFERENCES public.academic_divisions(id) ON DELETE SET NULL;

ALTER TABLE public.departments
  ADD COLUMN IF NOT EXISTS division_id UUID REFERENCES public.academic_divisions(id) ON DELETE SET NULL;

INSERT INTO public.academic_divisions (division_type, code, name, is_active)
SELECT
  'faculty',
  NULLIF(trim(f.code), ''),
  trim(f.name),
  COALESCE(f.is_active, TRUE)
FROM public.faculties f
WHERE f.division_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.academic_divisions d
    WHERE d.parent_id IS NULL AND lower(trim(d.name)) = lower(trim(f.name))
  );

UPDATE public.faculties f
SET division_id = d.id
FROM public.academic_divisions d
WHERE f.division_id IS NULL
  AND d.parent_id IS NULL
  AND lower(trim(d.name)) = lower(trim(f.name));

INSERT INTO public.academic_divisions (parent_id, division_type, code, name, is_active)
SELECT
  f.division_id,
  'department',
  NULLIF(trim(dep.code), ''),
  trim(dep.name),
  COALESCE(dep.is_active, TRUE)
FROM public.departments dep
LEFT JOIN public.faculties f ON f.id = dep.faculty_id
WHERE dep.division_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.academic_divisions d
    WHERE COALESCE(d.parent_id, '00000000-0000-0000-0000-000000000000'::uuid)
          = COALESCE(f.division_id, '00000000-0000-0000-0000-000000000000'::uuid)
      AND lower(trim(d.name)) = lower(trim(dep.name))
  );

UPDATE public.departments dep
SET division_id = d.id
FROM public.academic_divisions d
LEFT JOIN public.faculties f ON f.division_id = d.parent_id
WHERE dep.division_id IS NULL
  AND lower(trim(d.name)) = lower(trim(dep.name))
  AND (
    (dep.faculty_id IS NULL AND d.parent_id IS NULL)
    OR f.id = dep.faculty_id
  );

-- Forward sync triggers so writes to legacy faculties/departments auto-maintain academic_divisions
CREATE OR REPLACE FUNCTION public.sync_faculty_to_division()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_div_id UUID;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF NEW.division_id IS NULL THEN
    SELECT id INTO v_div_id
    FROM public.academic_divisions
    WHERE parent_id IS NULL AND lower(trim(name)) = lower(trim(NEW.name))
    LIMIT 1;

    IF v_div_id IS NULL THEN
      INSERT INTO public.academic_divisions (division_type, code, name, is_active)
      VALUES ('faculty', NULLIF(trim(COALESCE(NEW.code, '')), ''), trim(NEW.name), COALESCE(NEW.is_active, TRUE))
      RETURNING id INTO v_div_id;
    END IF;
    NEW.division_id := v_div_id;
  ELSE
    UPDATE public.academic_divisions
    SET name = trim(NEW.name),
        code = NULLIF(trim(COALESCE(NEW.code, '')), ''),
        is_active = COALESCE(NEW.is_active, TRUE),
        updated_at = NOW()
    WHERE id = NEW.division_id;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_faculty_to_division() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_faculty_to_division() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_sync_faculty_to_division ON public.faculties;
CREATE TRIGGER trg_sync_faculty_to_division
  BEFORE INSERT OR UPDATE ON public.faculties
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_faculty_to_division();

CREATE OR REPLACE FUNCTION public.sync_department_to_division()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_parent_div UUID := NULL;
  v_div_id     UUID;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF NEW.faculty_id IS NOT NULL THEN
    SELECT division_id INTO v_parent_div FROM public.faculties WHERE id = NEW.faculty_id LIMIT 1;
  END IF;

  IF NEW.division_id IS NULL THEN
    SELECT id INTO v_div_id
    FROM public.academic_divisions
    WHERE COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid)
          = COALESCE(v_parent_div, '00000000-0000-0000-0000-000000000000'::uuid)
      AND lower(trim(name)) = lower(trim(NEW.name))
    LIMIT 1;

    IF v_div_id IS NULL THEN
      INSERT INTO public.academic_divisions (parent_id, division_type, code, name, is_active)
      VALUES (v_parent_div, 'department', NULLIF(trim(COALESCE(NEW.code, '')), ''), trim(NEW.name), COALESCE(NEW.is_active, TRUE))
      RETURNING id INTO v_div_id;
    END IF;
    NEW.division_id := v_div_id;
  ELSE
    UPDATE public.academic_divisions
    SET parent_id = v_parent_div,
        name = trim(NEW.name),
        code = NULLIF(trim(COALESCE(NEW.code, '')), ''),
        is_active = COALESCE(NEW.is_active, TRUE),
        updated_at = NOW()
    WHERE id = NEW.division_id;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_department_to_division() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_department_to_division() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_sync_department_to_division ON public.departments;
CREATE TRIGGER trg_sync_department_to_division
  BEFORE INSERT OR UPDATE ON public.departments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_department_to_division();

-- Layer 4: Academic Programmes / Tracks / Curricula
CREATE TABLE IF NOT EXISTS public.academic_programmes (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id         UUID         REFERENCES public.education_stages(id) ON DELETE SET NULL,
  division_id      UUID         REFERENCES public.academic_divisions(id) ON DELETE SET NULL,
  code             VARCHAR(48)  NOT NULL UNIQUE,
  name             VARCHAR(160) NOT NULL,
  award_title      VARCHAR(120),
  duration_cycles  INT          NOT NULL DEFAULT 4 CHECK (duration_cycles > 0),
  min_credit_units INT          NOT NULL DEFAULT 0 CHECK (min_credit_units >= 0),
  is_active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Layer 5: Class Sections / Cohorts / Homeroom Groups
CREATE TABLE IF NOT EXISTS public.class_sections (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_session_id UUID        NOT NULL REFERENCES public.academic_sessions(id) ON DELETE CASCADE,
  stage_id            UUID        REFERENCES public.education_stages(id) ON DELETE SET NULL,
  level_id            UUID        NOT NULL REFERENCES public.academic_levels(id) ON DELETE CASCADE,
  division_id         UUID        REFERENCES public.academic_divisions(id) ON DELETE SET NULL,
  section_code        VARCHAR(32) NOT NULL,
  name                VARCHAR(120) NOT NULL,
  capacity            INT         CHECK (capacity IS NULL OR capacity > 0),
  homeroom_teacher_id UUID        REFERENCES public.lecturers(id) ON DELETE SET NULL,
  room_label          VARCHAR(80),
  is_active           BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_class_sections_cohort
  ON public.class_sections (
    academic_session_id,
    level_id,
    COALESCE(division_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(trim(section_code))
  );

CREATE INDEX IF NOT EXISTS idx_class_sections_session_stage_level
  ON public.class_sections (academic_session_id, stage_id, level_id);

-- ── 3. Global Multi-Stage Academic Calendar Engine (Semesters) ───

ALTER TABLE public.semesters
  ADD COLUMN IF NOT EXISTS period_type      VARCHAR(32) NOT NULL DEFAULT 'semester',
  ADD COLUMN IF NOT EXISTS sequence_order   INT         NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS stage_id         UUID        REFERENCES public.education_stages(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS class_section_id UUID        REFERENCES public.class_sections(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS reg_open_at      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reg_close_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exam_start_date  DATE,
  ADD COLUMN IF NOT EXISTS exam_end_date    DATE,
  ADD COLUMN IF NOT EXISTS is_published     BOOLEAN     NOT NULL DEFAULT TRUE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'semesters_period_type_check'
  ) THEN
    ALTER TABLE public.semesters
      ADD CONSTRAINT semesters_period_type_check
      CHECK (period_type IN ('term','semester','trimester','quarter','module_cycle','session_block','custom'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'semesters_sequence_order_check'
  ) THEN
    ALTER TABLE public.semesters
      ADD CONSTRAINT semesters_sequence_order_check CHECK (sequence_order > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'semesters_exam_dates_check'
  ) THEN
    ALTER TABLE public.semesters
      ADD CONSTRAINT semesters_exam_dates_check
      CHECK (exam_end_date IS NULL OR exam_start_date IS NULL OR exam_end_date >= exam_start_date);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'semesters_reg_window_check'
  ) THEN
    ALTER TABLE public.semesters
      ADD CONSTRAINT semesters_reg_window_check
      CHECK (reg_close_at IS NULL OR reg_open_at IS NULL OR reg_close_at >= reg_open_at);
  END IF;
END $$;

-- Assign deterministic sequence_order for existing seeded rows prior to unique indexing
WITH ordered AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY session_id, stage_id, class_section_id
           ORDER BY created_at ASC, start_date ASC NULLS LAST, name ASC
         ) AS rn
  FROM public.semesters
)
UPDATE public.semesters s
SET sequence_order = o.rn
FROM ordered o
WHERE s.id = o.id
  AND s.sequence_order = 1
  AND o.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_semesters_scope_name
  ON public.semesters (
    session_id,
    COALESCE(stage_id,         '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(class_section_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(trim(name))
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_semesters_scope_seq
  ON public.semesters (
    session_id,
    COALESCE(stage_id,         '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(class_section_id, '00000000-0000-0000-0000-000000000000'::uuid),
    sequence_order
  );

-- Validate period date ranges and detect overlaps ONLY within matching (session, stage, section) scope
CREATE OR REPLACE FUNCTION public.validate_semester_period()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_conflict RECORD;
BEGIN
  IF NEW.start_date IS NOT NULL AND NEW.end_date IS NOT NULL AND NEW.end_date < NEW.start_date THEN
    RAISE EXCEPTION 'Academic period end date must be on or after start date' USING ERRCODE = '22023';
  END IF;

  IF NEW.exam_start_date IS NOT NULL AND NEW.exam_end_date IS NOT NULL AND NEW.exam_end_date < NEW.exam_start_date THEN
    RAISE EXCEPTION 'Exam window end date must be on or after exam start date' USING ERRCODE = '22023';
  END IF;

  IF NEW.reg_open_at IS NOT NULL AND NEW.reg_close_at IS NOT NULL AND NEW.reg_close_at < NEW.reg_open_at THEN
    RAISE EXCEPTION 'Registration closing timestamp must be after opening timestamp' USING ERRCODE = '22023';
  END IF;

  IF NEW.start_date IS NOT NULL AND NEW.end_date IS NOT NULL THEN
    SELECT s.id, s.name INTO v_conflict
    FROM public.semesters s
    WHERE s.id IS DISTINCT FROM NEW.id
      AND s.session_id = NEW.session_id
      AND s.stage_id IS NOT DISTINCT FROM NEW.stage_id
      AND s.class_section_id IS NOT DISTINCT FROM NEW.class_section_id
      AND s.start_date IS NOT NULL
      AND s.end_date IS NOT NULL
      AND daterange(s.start_date, s.end_date, '[]') && daterange(NEW.start_date, NEW.end_date, '[]')
    LIMIT 1;

    IF v_conflict.id IS NOT NULL THEN
      RAISE EXCEPTION 'Overlapping academic period dates with "%" within the same scope', v_conflict.name
        USING ERRCODE = '23P01';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_semester_period() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_semester_period() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_validate_semester_period ON public.semesters;
CREATE TRIGGER trg_validate_semester_period
  BEFORE INSERT OR UPDATE ON public.semesters
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_semester_period();

-- Compatibility read view over authoritative semesters table
CREATE OR REPLACE VIEW public.academic_periods AS
  SELECT
    id,
    session_id,
    name,
    period_type,
    sequence_order,
    stage_id,
    class_section_id,
    start_date,
    end_date,
    reg_open_at,
    reg_close_at,
    exam_start_date,
    exam_end_date,
    is_open,
    is_current,
    is_published,
    created_at
  FROM public.semesters;

ALTER VIEW public.academic_periods SET (security_invoker = true);
REVOKE ALL ON public.academic_periods FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.academic_periods TO authenticated, service_role;

-- ── 4. Evolve Unified Learning Units (`courses`), `students`, `lecturers` & Curricula ──

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS unit_type           VARCHAR(32) NOT NULL DEFAULT 'course',
  ADD COLUMN IF NOT EXISTS enrollment_mode     VARCHAR(32) NOT NULL DEFAULT 'self_registration',
  ADD COLUMN IF NOT EXISTS stage_id            UUID        REFERENCES public.education_stages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS level_id            UUID        REFERENCES public.academic_levels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS division_id         UUID        REFERENCES public.academic_divisions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS programme_id        UUID        REFERENCES public.academic_programmes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_compulsory       BOOLEAN     NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS subject_category    VARCHAR(48),
  ADD COLUMN IF NOT EXISTS subject_combination TEXT[]      NOT NULL DEFAULT '{}'::TEXT[],
  ADD COLUMN IF NOT EXISTS prerequisites       TEXT[]      NOT NULL DEFAULT '{}'::TEXT[];

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_unit_type_check') THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_unit_type_check
      CHECK (unit_type IN ('course','subject','module','competency','workshop'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_enrollment_mode_check') THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_enrollment_mode_check
      CHECK (enrollment_mode IN ('cohort_assigned','self_registration'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_courses_stage_level_division
  ON public.courses (stage_id, level_id, division_id);

-- Programme Curricula mapping units -> programmes/levels
CREATE TABLE IF NOT EXISTS public.programme_curricula (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_id    UUID        NOT NULL REFERENCES public.academic_programmes(id) ON DELETE CASCADE,
  level_id        UUID        REFERENCES public.academic_levels(id) ON DELETE SET NULL,
  course_id       UUID        NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  period_sequence INT         DEFAULT 1 CHECK (period_sequence IS NULL OR period_sequence > 0),
  is_compulsory   BOOLEAN     NOT NULL DEFAULT TRUE,
  min_grade       VARCHAR(16),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (programme_id, course_id)
);

-- Extend `students` strictly with academic/language fields (ZERO medical data)
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS admission_number   VARCHAR(64),
  ADD COLUMN IF NOT EXISTS stage_id           UUID REFERENCES public.education_stages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS level_id           UUID REFERENCES public.academic_levels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS division_id        UUID REFERENCES public.academic_divisions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS programme_id       UUID REFERENCES public.academic_programmes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS class_section_id   UUID REFERENCES public.class_sections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(16);

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_admission_number
  ON public.students (upper(trim(admission_number)))
  WHERE admission_number IS NOT NULL AND length(trim(admission_number)) > 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'students' AND column_name = 'student_identifier'
  ) THEN
    ALTER TABLE public.students
      ADD COLUMN student_identifier VARCHAR GENERATED ALWAYS AS (COALESCE(matric_number, admission_number)) STORED;
  END IF;
END $$;

-- Extend `lecturers` (Educators)
ALTER TABLE public.lecturers
  ADD COLUMN IF NOT EXISTS stage_ids          UUID[]      NOT NULL DEFAULT '{}'::UUID[],
  ADD COLUMN IF NOT EXISTS division_id        UUID        REFERENCES public.academic_divisions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(16);

-- ── 5. Cohort Enrollments & Teaching Allocations (Wave 5) ───────

CREATE TABLE IF NOT EXISTS public.student_enrollments (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id          UUID        NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_session_id UUID        NOT NULL REFERENCES public.academic_sessions(id) ON DELETE CASCADE,
  stage_id            UUID        REFERENCES public.education_stages(id) ON DELETE SET NULL,
  level_id            UUID        REFERENCES public.academic_levels(id) ON DELETE SET NULL,
  division_id         UUID        REFERENCES public.academic_divisions(id) ON DELETE SET NULL,
  programme_id        UUID        REFERENCES public.academic_programmes(id) ON DELETE SET NULL,
  class_section_id    UUID        REFERENCES public.class_sections(id) ON DELETE SET NULL,
  roll_number         VARCHAR(32),
  enrollment_status   VARCHAR(24) NOT NULL DEFAULT 'active'
    CHECK (enrollment_status IN ('pending','active','promoted','repeated','transferred','graduated','withdrawn')),
  is_current          BOOLEAN     NOT NULL DEFAULT TRUE,
  enrolled_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_enrollments_current_session
  ON public.student_enrollments (student_id, academic_session_id)
  WHERE is_current = TRUE;

CREATE INDEX IF NOT EXISTS idx_student_enrollments_section
  ON public.student_enrollments (class_section_id, academic_session_id);

CREATE TABLE IF NOT EXISTS public.teaching_allocations (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  lecturer_id         UUID        NOT NULL REFERENCES public.lecturers(id) ON DELETE CASCADE,
  academic_session_id UUID        REFERENCES public.academic_sessions(id) ON DELETE CASCADE,
  stage_id            UUID        REFERENCES public.education_stages(id) ON DELETE SET NULL,
  class_section_id    UUID        REFERENCES public.class_sections(id) ON DELETE CASCADE,
  course_id           UUID        REFERENCES public.courses(id) ON DELETE CASCADE,
  allocation_role     VARCHAR(32) NOT NULL DEFAULT 'subject_teacher'
    CHECK (allocation_role IN (
      'class_teacher','homeroom','subject_teacher','lecturer',
      'instructor','lab_demonstrator','teaching_assistant'
    )),
  is_active           BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT teaching_allocations_target_check CHECK (course_id IS NOT NULL OR class_section_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_teaching_allocations_assignment
  ON public.teaching_allocations (
    lecturer_id,
    COALESCE(academic_session_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(class_section_id,    '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(course_id,           '00000000-0000-0000-0000-000000000000'::uuid),
    allocation_role
  );

-- Timetable, attendance & fee_structure Phase 2 scoping FKs
ALTER TABLE public.timetable
  ADD COLUMN IF NOT EXISTS class_section_id UUID REFERENCES public.class_sections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS period_id        UUID REFERENCES public.semesters(id) ON DELETE SET NULL;

ALTER TABLE public.fee_structure
  ADD COLUMN IF NOT EXISTS stage_id         UUID REFERENCES public.education_stages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS level_id         UUID REFERENCES public.academic_levels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS programme_id     UUID REFERENCES public.academic_programmes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS class_section_id UUID REFERENCES public.class_sections(id) ON DELETE SET NULL;

-- Attach updated_at triggers on mutable Phase 2 tables
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'education_stages','academic_levels','academic_divisions',
    'academic_programmes','programme_curricula','class_sections',
    'student_enrollments','teaching_allocations'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS t_%I_updated ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER t_%I_updated BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at()',
      t, t
    );
  END LOOP;
END $$;

-- ── 6. Harden Self-Update Guards & Authoritative RPCs (Wave 6) ──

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
     OR NEW.admission_number IS DISTINCT FROM OLD.admission_number
     OR NEW.application_no IS DISTINCT FROM OLD.application_no
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
     OR NEW.department_id IS DISTINCT FROM OLD.department_id
     OR NEW.division_id IS DISTINCT FROM OLD.division_id
     OR NEW.stage_id IS DISTINCT FROM OLD.stage_id
     OR NEW.level_id IS DISTINCT FROM OLD.level_id
     OR NEW.programme_id IS DISTINCT FROM OLD.programme_id
     OR NEW.class_section_id IS DISTINCT FROM OLD.class_section_id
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
    RAISE EXCEPTION 'Unauthorized: students may only update contact, language, and profile fields'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_student_self_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_student_self_update() TO authenticated, service_role;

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
     OR NEW.division_id IS DISTINCT FROM OLD.division_id
     OR NEW.stage_ids IS DISTINCT FROM OLD.stage_ids
     OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'Unauthorized: lecturers cannot modify identity, department, stage, or active status'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_lecturer_self_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_lecturer_self_update() TO authenticated, service_role;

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
     OR NEW.division_id IS DISTINCT FROM OLD.division_id
     OR NEW.stage_id IS DISTINCT FROM OLD.stage_id
     OR NEW.level_id IS DISTINCT FROM OLD.level_id
     OR NEW.programme_id IS DISTINCT FROM OLD.programme_id
     OR NEW.unit_type IS DISTINCT FROM OLD.unit_type
     OR NEW.enrollment_mode IS DISTINCT FROM OLD.enrollment_mode
     OR NEW.is_compulsory IS DISTINCT FROM OLD.is_compulsory
     OR NEW.subject_category IS DISTINCT FROM OLD.subject_category
     OR NEW.subject_combination IS DISTINCT FROM OLD.subject_combination
     OR NEW.prerequisites IS DISTINCT FROM OLD.prerequisites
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

-- Extend lookup_student_by_matric to support Admission Number or Matric Number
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
  WHERE (
      upper(trim(COALESCE(s.matric_number, ''))) = v_clean
      OR upper(trim(COALESCE(s.admission_number, ''))) = v_clean
    )
    AND s.status <> 'rejected'
  LIMIT 1;
END;
$$;
REVOKE ALL ON FUNCTION public.lookup_student_by_matric(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_student_by_matric(TEXT) TO anon, authenticated, service_role;

-- Replace register_student with single non-ambiguous Phase 2 signature preserving all 12 Phase 0 parameters
DROP FUNCTION IF EXISTS public.register_student(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.register_student(
  p_supabase_uid       UUID,
  p_matric_number      TEXT,
  p_email              TEXT,
  p_first_name         TEXT,
  p_last_name          TEXT,
  p_gender             TEXT,
  p_level              TEXT,
  p_department_id      UUID DEFAULT NULL,
  p_current_session    TEXT DEFAULT '2024/2025',
  p_date_of_birth      DATE DEFAULT NULL,
  p_phone              TEXT DEFAULT NULL,
  p_parent_email       TEXT DEFAULT NULL,
  p_stage_id           UUID DEFAULT NULL,
  p_level_id           UUID DEFAULT NULL,
  p_division_id        UUID DEFAULT NULL,
  p_programme_id       UUID DEFAULT NULL,
  p_class_section_id   UUID DEFAULT NULL,
  p_preferred_language TEXT DEFAULT NULL,
  p_admission_number   TEXT DEFAULT NULL,
  p_mode_of_entry      TEXT DEFAULT NULL
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_matric    TEXT := NULLIF(upper(trim(COALESCE(p_matric_number, ''))), '');
  v_admission TEXT := NULLIF(upper(trim(COALESCE(p_admission_number, ''))), '');
  v_email     TEXT := lower(trim(COALESCE(p_email, '')));
  v_parent    TEXT := NULLIF(lower(trim(COALESCE(p_parent_email, ''))), '');
  v_level     TEXT := NULLIF(trim(COALESCE(p_level, '')), '');
  v_lang      TEXT := NULLIF(lower(trim(COALESCE(p_preferred_language, ''))), '');
  v_session   TEXT;
  v_sess_id   UUID;
  v_dept_id   UUID := p_department_id;
  v_div_id    UUID := p_division_id;
  v_auth_ok   BOOLEAN := FALSE;
  v_id        UUID;
BEGIN
  IF p_supabase_uid IS NULL OR v_email = '' OR (v_matric IS NULL AND v_admission IS NULL) THEN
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

  IF v_matric IS NOT NULL AND EXISTS (SELECT 1 FROM public.students WHERE upper(trim(matric_number)) = v_matric) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'matric_taken');
  END IF;

  IF v_admission IS NOT NULL AND EXISTS (SELECT 1 FROM public.students WHERE upper(trim(admission_number)) = v_admission) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'admission_taken');
  END IF;

  IF EXISTS (SELECT 1 FROM public.students WHERE lower(trim(email)) = v_email) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'email_taken');
  END IF;

  IF EXISTS (SELECT 1 FROM public.students WHERE supabase_uid = p_supabase_uid) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'account_already_linked');
  END IF;

  -- Derive human-readable level from academic_levels if caller supplied p_level_id
  IF v_level IS NULL AND p_level_id IS NOT NULL THEN
    SELECT level_code INTO v_level FROM public.academic_levels WHERE id = p_level_id LIMIT 1;
  END IF;

  -- Keep legacy department_id <-> division_id in sync cleanly
  IF v_dept_id IS NOT NULL AND v_div_id IS NULL THEN
    SELECT division_id INTO v_div_id FROM public.departments WHERE id = v_dept_id LIMIT 1;
  ELSIF v_div_id IS NOT NULL AND v_dept_id IS NULL THEN
    SELECT id INTO v_dept_id FROM public.departments WHERE division_id = v_div_id LIMIT 1;
  END IF;

  SELECT COALESCE(NULLIF(trim(p_current_session), ''), NULLIF(trim(current_session), ''), '2024/2025')
  INTO v_session
  FROM public.org_settings
  LIMIT 1;
  v_session := COALESCE(v_session, NULLIF(trim(p_current_session), ''), '2024/2025');

  INSERT INTO public.students (
    supabase_uid, matric_number, admission_number, email, first_name, last_name,
    gender, level, department_id, division_id, stage_id, level_id, programme_id, class_section_id,
    mode_of_entry, current_session, entry_session, date_of_birth, phone, parent_email,
    preferred_language, status, force_password_reset
  ) VALUES (
    p_supabase_uid,
    v_matric,
    v_admission,
    v_email,
    trim(p_first_name),
    trim(p_last_name),
    lower(trim(COALESCE(p_gender, 'other'))),
    v_level,
    v_dept_id,
    v_div_id,
    p_stage_id,
    p_level_id,
    p_programme_id,
    p_class_section_id,
    NULLIF(trim(COALESCE(p_mode_of_entry, '')), ''),
    v_session,
    v_session,
    p_date_of_birth,
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    v_parent,
    v_lang,
    'pending',
    FALSE
  ) RETURNING id INTO v_id;

  IF p_stage_id IS NOT NULL OR p_level_id IS NOT NULL OR p_class_section_id IS NOT NULL THEN
    SELECT id INTO v_sess_id
    FROM public.academic_sessions
    WHERE is_current = TRUE OR name = v_session
    ORDER BY is_current DESC, created_at DESC
    LIMIT 1;

    IF v_sess_id IS NOT NULL THEN
      INSERT INTO public.student_enrollments (
        student_id, academic_session_id, stage_id, level_id, division_id,
        programme_id, class_section_id, enrollment_status, is_current
      ) VALUES (
        v_id, v_sess_id, p_stage_id, p_level_id, v_div_id,
        p_programme_id, p_class_section_id, 'pending', TRUE
      )
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'student_id', v_id, 'status', 'pending');
END;
$$;
REVOKE ALL ON FUNCTION public.register_student(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, TEXT, TEXT, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_student(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, TEXT, TEXT, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

-- Update initiate_student_payment to record tenant org_settings.currency_code (never hardcode NGN)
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
  v_uid      UUID := auth.uid();
  v_fee      RECORD;
  v_ref      TEXT;
  v_id       UUID;
  v_gw       TEXT := lower(trim(COALESCE(p_gateway, 'paystack')));
  v_currency CHAR(3);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND (s.supabase_uid = v_uid OR s.parent_supabase_uid = v_uid))
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE)
  ) THEN
    RAISE EXCEPTION 'Unauthorized payment initiation for target student' USING ERRCODE = '42501';
  END IF;

  SELECT f.id, f.fee_type_id, f.amount, f.session, f.semester
  INTO v_fee
  FROM public.fee_structure f
  WHERE f.id = p_fee_structure_id
    AND f.is_active = TRUE;

  IF v_fee.id IS NULL OR v_fee.amount IS NULL OR v_fee.amount <= 0 THEN
    RAISE EXCEPTION 'Active positive fee item not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(NULLIF(upper(trim(o.currency_code)), ''), 'NGN')::CHAR(3)
  INTO v_currency
  FROM public.org_settings o
  LIMIT 1;
  v_currency := COALESCE(v_currency, 'NGN');

  v_ref := 'GMIS-' || UPPER(REPLACE(gen_random_uuid()::TEXT, '-', ''));

  INSERT INTO public.student_payments (
    student_id, fee_type_id, fee_structure_id, amount,
    reference, status, session, semester, gateway, currency_code
  ) VALUES (
    p_student_id,
    v_fee.fee_type_id,
    v_fee.id,
    v_fee.amount,
    v_ref,
    'pending',
    v_fee.session,
    v_fee.semester,
    v_gw,
    v_currency
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'id',            v_id,
    'reference',     v_ref,
    'amount',        v_fee.amount,
    'currency_code', v_currency,
    'gateway',       v_gw,
    'status',        'pending'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) TO authenticated, service_role;

-- RLS-safe Phase 2 scoping helpers (non-recursive boolean helpers)
CREATE OR REPLACE FUNCTION public.is_teacher_for_section(p_section_id UUID)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_section_id IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.class_sections cs
    JOIN public.lecturers l ON l.id = cs.homeroom_teacher_id
    WHERE cs.id = p_section_id
      AND l.supabase_uid = auth.uid()
      AND l.is_active = TRUE
  )
  OR EXISTS (
    SELECT 1
    FROM public.teaching_allocations ta
    JOIN public.lecturers l ON l.id = ta.lecturer_id
    WHERE ta.class_section_id = p_section_id
      AND ta.is_active = TRUE
      AND l.supabase_uid = auth.uid()
      AND l.is_active = TRUE
  );
END;
$$;
REVOKE ALL ON FUNCTION public.is_teacher_for_section(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_teacher_for_section(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_in_section(p_section_id UUID)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_section_id IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.students s
    WHERE (s.supabase_uid = auth.uid() OR s.parent_supabase_uid = auth.uid())
      AND (
        s.class_section_id = p_section_id
        OR EXISTS (
          SELECT 1 FROM public.student_enrollments se
          WHERE se.student_id = s.id AND se.class_section_id = p_section_id AND se.is_current = TRUE
        )
      )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.student_in_section(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_in_section(UUID) TO authenticated, service_role;

-- Update lecturer_teaches_student cleanly so teachers assigned via teaching_allocations / homeroom
-- also see their own allocated section pupils (while staying strictly blocked from other sections)
CREATE OR REPLACE FUNCTION public.lecturer_teaches_student(p_student_id UUID)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.semester_registrations sr
    JOIN public.courses c ON c.id = sr.course_id
    JOIN public.lecturers l ON l.id = c.lecturer_id
    WHERE sr.student_id = p_student_id
      AND l.supabase_uid = auth.uid()
      AND l.is_active = TRUE
  )
  OR EXISTS (
    SELECT 1
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = TRUE
    JOIN public.lecturers l ON l.supabase_uid = auth.uid() AND l.is_active = TRUE
    WHERE s.id = p_student_id
      AND (
        EXISTS (
          SELECT 1 FROM public.class_sections cs
          WHERE cs.id IN (s.class_section_id, se.class_section_id)
            AND cs.homeroom_teacher_id = l.id
        )
        OR EXISTS (
          SELECT 1 FROM public.teaching_allocations ta
          WHERE ta.lecturer_id = l.id
            AND ta.is_active = TRUE
            AND ta.class_section_id IN (s.class_section_id, se.class_section_id)
        )
      )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.lecturer_teaches_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lecturer_teaches_student(UUID) TO authenticated, service_role;

-- Authoritative cohort unit assignment RPC (enrolls cohort students into matching cohort_assigned units)
CREATE OR REPLACE FUNCTION public.bulk_assign_cohort_units(
  p_section_id UUID,
  p_period_id  UUID DEFAULT NULL,
  p_session    TEXT DEFAULT NULL,
  p_semester   TEXT DEFAULT NULL
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_sec        RECORD;
  v_session    TEXT;
  v_semester   TEXT;
  v_inserted   INT := 0;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    IF v_uid IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'Only active admins may bulk assign cohort learning units' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT cs.*, sess.name AS session_name
  INTO v_sec
  FROM public.class_sections cs
  JOIN public.academic_sessions sess ON sess.id = cs.academic_session_id
  WHERE cs.id = p_section_id;

  IF v_sec.id IS NULL THEN
    RAISE EXCEPTION 'Class section not found' USING ERRCODE = 'P0002';
  END IF;

  v_session := COALESCE(NULLIF(trim(COALESCE(p_session, '')), ''), v_sec.session_name);
  IF p_semester IS NOT NULL AND length(trim(p_semester)) > 0 THEN
    v_semester := trim(p_semester);
  ELSIF p_period_id IS NOT NULL THEN
    SELECT name INTO v_semester FROM public.semesters WHERE id = p_period_id LIMIT 1;
  ELSE
    SELECT COALESCE(NULLIF(trim(current_semester), ''), 'First Term') INTO v_semester FROM public.org_settings LIMIT 1;
  END IF;
  v_semester := COALESCE(v_semester, 'First Term');

  WITH cohort_students AS (
    SELECT s.id AS student_id
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = TRUE
    WHERE s.status = 'active'
      AND (s.class_section_id = p_section_id OR se.class_section_id = p_section_id)
  ),
  cohort_units AS (
    SELECT DISTINCT c.id AS course_id
    FROM public.courses c
    WHERE c.is_active = TRUE
      AND c.enrollment_mode = 'cohort_assigned'
      AND (
        c.level_id = v_sec.level_id
        OR (c.level_id IS NULL AND c.stage_id IS NOT DISTINCT FROM v_sec.stage_id)
      )
      AND (c.division_id IS NULL OR c.division_id = v_sec.division_id)
  )
  INSERT INTO public.semester_registrations (student_id, course_id, session, semester, status)
  SELECT cs.student_id, cu.course_id, v_session, v_semester, 'registered'
  FROM cohort_students cs
  CROSS JOIN cohort_units cu
  ON CONFLICT (student_id, course_id, session, semester) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  RETURN jsonb_build_object(
    'success',        TRUE,
    'section_id',     p_section_id,
    'session',        v_session,
    'semester',       v_semester,
    'enrolled_count', v_inserted
  );
END;
$$;
REVOKE ALL ON FUNCTION public.bulk_assign_cohort_units(UUID, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bulk_assign_cohort_units(UUID, UUID, TEXT, TEXT) TO authenticated, service_role;

-- Admin / Provisioner Template Instantiation RPC (idempotent starter setup)
CREATE OR REPLACE FUNCTION public.instantiate_academic_template(p_payload JSONB)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_stage         JSONB;
  v_level         JSONB;
  v_div           JSONB;
  v_period        JSONB;
  v_grade         JSONB;
  v_stage_id      UUID;
  v_parent_div_id UUID;
  v_session_id    UUID;
  v_session_name  TEXT := COALESCE(NULLIF(trim(p_payload->>'session_name'), ''), to_char(CURRENT_DATE, 'YYYY') || '/' || (EXTRACT(YEAR FROM CURRENT_DATE)::INT + 1)::TEXT);
  v_start_year    INT  := COALESCE(NULLIF(p_payload->>'start_year', '')::INT, EXTRACT(YEAR FROM CURRENT_DATE)::INT);
  v_end_year      INT  := COALESCE(NULLIF(p_payload->>'end_year', '')::INT, EXTRACT(YEAR FROM CURRENT_DATE)::INT + 1);
  v_first_period  TEXT := NULL;
  v_stages_cnt    INT  := 0;
  v_levels_cnt    INT  := 0;
  v_divs_cnt      INT  := 0;
  v_periods_cnt   INT  := 0;
  v_stage_keys    TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    IF v_uid IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'Only active admins may instantiate academic templates' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 1. Education stages
  IF jsonb_typeof(p_payload->'stages') = 'array' THEN
    FOR v_stage IN SELECT value FROM jsonb_array_elements(p_payload->'stages')
    LOOP
      INSERT INTO public.education_stages (stage_key, name, short_label, age_tier, sort_order, is_active)
      VALUES (
        trim(v_stage->>'key'),
        COALESCE(NULLIF(trim(v_stage->>'label'), ''), trim(v_stage->>'key')),
        NULLIF(trim(COALESCE(v_stage->>'short_label', '')), ''),
        COALESCE(NULLIF(trim(v_stage->>'age_tier'), ''), 'adult'),
        COALESCE((v_stage->>'sort_order')::INT, v_stages_cnt + 1),
        TRUE
      )
      ON CONFLICT (stage_key) DO UPDATE SET
        name       = EXCLUDED.name,
        age_tier   = EXCLUDED.age_tier,
        sort_order = EXCLUDED.sort_order,
        is_active  = TRUE;

      v_stage_keys := array_append(v_stage_keys, trim(v_stage->>'key'));
      v_stages_cnt := v_stages_cnt + 1;
    END LOOP;
  END IF;

  -- 2. Academic levels mapped cleanly by explicit stage_key or fallback first stage
  IF jsonb_typeof(p_payload->'levels') = 'array' THEN
    FOR v_level IN SELECT value FROM jsonb_array_elements(p_payload->'levels')
    LOOP
      SELECT id INTO v_stage_id
      FROM public.education_stages
      WHERE stage_key = COALESCE(NULLIF(trim(v_level->>'stage_key'), ''), v_stage_keys[1])
      LIMIT 1;

      IF v_stage_id IS NULL THEN
        SELECT id INTO v_stage_id FROM public.education_stages ORDER BY sort_order ASC LIMIT 1;
      END IF;

      IF v_stage_id IS NOT NULL THEN
        INSERT INTO public.academic_levels (stage_id, level_code, name, sequence_order, is_terminal, is_active)
        VALUES (
          v_stage_id,
          trim(v_level->>'code'),
          COALESCE(NULLIF(trim(v_level->>'name'), ''), trim(v_level->>'code')),
          COALESCE((v_level->>'sequence_order')::INT, v_levels_cnt + 1),
          COALESCE((v_level->>'is_terminal')::BOOLEAN, FALSE),
          TRUE
        )
        ON CONFLICT (stage_id, level_code) DO UPDATE SET
          name           = EXCLUDED.name,
          sequence_order = EXCLUDED.sequence_order,
          is_terminal    = EXCLUDED.is_terminal,
          is_active      = TRUE;
        v_levels_cnt := v_levels_cnt + 1;
      END IF;
    END LOOP;
  END IF;

  -- 3. Academic divisions
  IF jsonb_typeof(p_payload->'divisions') = 'array' THEN
    FOR v_div IN SELECT value FROM jsonb_array_elements(p_payload->'divisions')
    LOOP
      v_parent_div_id := NULL;
      IF NULLIF(trim(COALESCE(v_div->>'parent_name', '')), '') IS NOT NULL THEN
        SELECT id INTO v_parent_div_id
        FROM public.academic_divisions
        WHERE lower(trim(name)) = lower(trim(v_div->>'parent_name'))
        LIMIT 1;
      END IF;

      INSERT INTO public.academic_divisions (parent_id, division_type, code, name, sort_order, is_active)
      VALUES (
        v_parent_div_id,
        COALESCE(NULLIF(trim(v_div->>'division_type'), ''), 'section'),
        NULLIF(trim(COALESCE(v_div->>'code', '')), ''),
        trim(v_div->>'name'),
        COALESCE((v_div->>'sort_order')::INT, v_divs_cnt + 1),
        TRUE
      )
      ON CONFLICT DO NOTHING;
      v_divs_cnt := v_divs_cnt + 1;
    END LOOP;
  END IF;

  -- 4. Academic session & periods
  UPDATE public.academic_sessions SET is_current = FALSE WHERE start_year <> v_start_year OR end_year <> v_end_year;
  INSERT INTO public.academic_sessions (name, start_year, end_year, cycle_type, is_current)
  VALUES (
    v_session_name,
    v_start_year,
    GREATEST(v_start_year, v_end_year),
    COALESCE(NULLIF(trim(p_payload->>'cycle_type'), ''), 'academic_year'),
    TRUE
  )
  ON CONFLICT (start_year, end_year) DO UPDATE SET name = EXCLUDED.name, is_current = TRUE
  RETURNING id INTO v_session_id;

  IF jsonb_typeof(p_payload->'periods') = 'array' THEN
    FOR v_period IN SELECT value FROM jsonb_array_elements(p_payload->'periods')
    LOOP
      v_periods_cnt := v_periods_cnt + 1;
      IF v_first_period IS NULL THEN
        v_first_period := trim(v_period->>'name');
      END IF;

      v_stage_id := NULL;
      IF NULLIF(trim(COALESCE(v_period->>'stage_key', '')), '') IS NOT NULL THEN
        SELECT id INTO v_stage_id FROM public.education_stages WHERE stage_key = trim(v_period->>'stage_key') LIMIT 1;
      END IF;

      INSERT INTO public.semesters (
        session_id, name, period_type, sequence_order, stage_id,
        start_date, end_date, is_current, is_open, is_published
      ) VALUES (
        v_session_id,
        trim(v_period->>'name'),
        COALESCE(NULLIF(trim(v_period->>'period_type'), ''), 'term'),
        COALESCE((v_period->>'order')::INT, v_periods_cnt),
        v_stage_id,
        NULLIF(trim(COALESCE(v_period->>'start_date', '')), '')::DATE,
        NULLIF(trim(COALESCE(v_period->>'end_date', '')), '')::DATE,
        v_periods_cnt = 1,
        FALSE,
        TRUE
      )
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  -- 5. Grading scale rows (optional)
  IF jsonb_typeof(p_payload->'grading') = 'array' THEN
    FOR v_grade IN SELECT value FROM jsonb_array_elements(p_payload->'grading')
    LOOP
      INSERT INTO public.grading_system (grade, min_score, max_score, grade_point, remark)
      VALUES (
        trim(v_grade->>'grade'),
        COALESCE((v_grade->>'min')::NUMERIC, 0),
        COALESCE((v_grade->>'max')::NUMERIC, 100),
        GREATEST(0, LEAST(100, COALESCE((v_grade->>'gp')::NUMERIC, 0))),
        COALESCE(v_grade->>'remark', '')
      )
      ON CONFLICT (grade) DO UPDATE SET
        min_score   = EXCLUDED.min_score,
        max_score   = EXCLUDED.max_score,
        grade_point = EXCLUDED.grade_point,
        remark      = EXCLUDED.remark;
    END LOOP;
  END IF;

  -- 6. Localization, category & terminology overrides on org_settings
  UPDATE public.org_settings
  SET
    institution_category  = COALESCE(NULLIF(trim(p_payload->>'institution_category'), ''), institution_category),
    enabled_stages        = CASE WHEN cardinality(v_stage_keys) > 0 THEN v_stage_keys ELSE enabled_stages END,
    country_code          = COALESCE(NULLIF(upper(trim(p_payload->>'country_code')), ''), country_code),
    currency_code         = COALESCE(NULLIF(upper(trim(p_payload->>'currency_code')), ''), currency_code),
    currency_minor_units  = COALESCE(NULLIF(p_payload->>'currency_minor_units', '')::SMALLINT, currency_minor_units),
    locale                = COALESCE(NULLIF(trim(p_payload->>'locale'), ''), locale),
    timezone              = COALESCE(NULLIF(trim(p_payload->>'timezone'), ''), timezone),
    default_language      = COALESCE(NULLIF(lower(trim(p_payload->>'default_language')), ''), default_language),
    date_format           = COALESCE(NULLIF(trim(p_payload->>'date_format'), ''), date_format),
    terminology_overrides = COALESCE(p_payload->'terminology_overrides', terminology_overrides),
    current_session       = COALESCE(v_session_name, current_session),
    current_semester      = COALESCE(v_first_period, current_semester),
    updated_at            = NOW();

  RETURN jsonb_build_object(
    'success',   TRUE,
    'stages',    v_stages_cnt,
    'levels',    v_levels_cnt,
    'divisions', v_divs_cnt,
    'periods',   v_periods_cnt
  );
END;
$$;
REVOKE ALL ON FUNCTION public.instantiate_academic_template(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.instantiate_academic_template(JSONB) TO authenticated, service_role;

-- ── 7. Row Level Security & Least-Privilege Grants on Phase 2 Tables ──

ALTER TABLE public.education_stages    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_levels     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_divisions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_programmes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.programme_curricula ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_sections      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teaching_allocations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.education_stages, public.academic_levels, public.academic_divisions,
              public.academic_programmes, public.programme_curricula, public.class_sections,
              public.student_enrollments, public.teaching_allocations
  FROM PUBLIC, anon, authenticated;

-- Taxonomy tables needed by pre-auth signup/admissions
GRANT SELECT ON public.education_stages, public.academic_levels, public.academic_divisions, public.academic_programmes TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.education_stages, public.academic_levels, public.academic_divisions, public.academic_programmes TO authenticated;

-- Authenticated-only structural & cohort tables (zero anon access)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.programme_curricula, public.class_sections, public.student_enrollments, public.teaching_allocations TO authenticated;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- education_stages
DROP POLICY IF EXISTS public_read_active_stages ON public.education_stages;
DROP POLICY IF EXISTS admin_manage_stages       ON public.education_stages;
CREATE POLICY public_read_active_stages ON public.education_stages
  FOR SELECT TO anon, authenticated
  USING (
    is_active = TRUE
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );
CREATE POLICY admin_manage_stages ON public.education_stages
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- academic_levels
DROP POLICY IF EXISTS public_read_active_levels ON public.academic_levels;
DROP POLICY IF EXISTS admin_manage_levels       ON public.academic_levels;
CREATE POLICY public_read_active_levels ON public.academic_levels
  FOR SELECT TO anon, authenticated
  USING (
    is_active = TRUE
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );
CREATE POLICY admin_manage_levels ON public.academic_levels
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- academic_divisions
DROP POLICY IF EXISTS public_read_active_divisions ON public.academic_divisions;
DROP POLICY IF EXISTS admin_manage_divisions       ON public.academic_divisions;
CREATE POLICY public_read_active_divisions ON public.academic_divisions
  FOR SELECT TO anon, authenticated
  USING (
    is_active = TRUE
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );
CREATE POLICY admin_manage_divisions ON public.academic_divisions
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- academic_programmes
DROP POLICY IF EXISTS public_read_active_programmes ON public.academic_programmes;
DROP POLICY IF EXISTS admin_manage_programmes       ON public.academic_programmes;
CREATE POLICY public_read_active_programmes ON public.academic_programmes
  FOR SELECT TO anon, authenticated
  USING (
    is_active = TRUE
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );
CREATE POLICY admin_manage_programmes ON public.academic_programmes
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- programme_curricula
DROP POLICY IF EXISTS auth_read_programme_curricula ON public.programme_curricula;
DROP POLICY IF EXISTS admin_manage_curricula        ON public.programme_curricula;
CREATE POLICY auth_read_programme_curricula ON public.programme_curricula
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY admin_manage_curricula ON public.programme_curricula
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- class_sections (zero anon; scoped to active admins, assigned teachers, and enrolled students/parents)
DROP POLICY IF EXISTS scoped_read_class_sections ON public.class_sections;
DROP POLICY IF EXISTS admin_manage_class_sections ON public.class_sections;
CREATE POLICY scoped_read_class_sections ON public.class_sections
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
    OR public.is_teacher_for_section(id)
    OR public.student_in_section(id)
  );
CREATE POLICY admin_manage_class_sections ON public.class_sections
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- student_enrollments (zero anon; scoped identically to students PII boundaries)
DROP POLICY IF EXISTS scoped_read_student_enrollments  ON public.student_enrollments;
DROP POLICY IF EXISTS admin_manage_student_enrollments ON public.student_enrollments;
CREATE POLICY scoped_read_student_enrollments ON public.student_enrollments
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
    OR public.is_own_student(student_id)
    OR public.is_ward_student(student_id)
    OR public.lecturer_teaches_student(student_id)
  );
CREATE POLICY admin_manage_student_enrollments ON public.student_enrollments
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- teaching_allocations
DROP POLICY IF EXISTS scoped_read_teaching_allocations  ON public.teaching_allocations;
DROP POLICY IF EXISTS admin_manage_teaching_allocations ON public.teaching_allocations;
CREATE POLICY scoped_read_teaching_allocations ON public.teaching_allocations
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
    OR EXISTS (
      SELECT 1 FROM public.lecturers l
      WHERE l.id = teaching_allocations.lecturer_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
    OR (teaching_allocations.class_section_id IS NOT NULL AND public.student_in_section(teaching_allocations.class_section_id))
    OR (teaching_allocations.course_id IS NOT NULL AND public.student_enrolled_in_course(teaching_allocations.course_id))
  );
CREATE POLICY admin_manage_teaching_allocations ON public.teaching_allocations
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- Record schema migration (normalized with SHA-256 checksum by provisioning worker)
INSERT INTO public.schema_migrations (version, description, checksum)
VALUES (
  '0003_tenant_phase2_global_academic_structure',
  'Global 5-layer academic structure, multi-stage calendar periods, adaptive i18n/terminology org_settings, cohort enrollments, and hardened Phase 2 RPCs',
  'phase2-v1'
)
ON CONFLICT (version) DO UPDATE SET
  description = EXCLUDED.description,
  checksum    = EXCLUDED.checksum,
  applied_at  = NOW();

COMMIT;
