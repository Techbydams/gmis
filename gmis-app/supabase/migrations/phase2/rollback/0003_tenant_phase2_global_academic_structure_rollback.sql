-- ============================================================
-- ROLLBACK — 0003_tenant_phase2_global_academic_structure.sql
-- Reverses Phase 2 tenant additions cleanly while restoring Phase 0
-- RPCs, triggers, guards, and org_settings_public view without
-- destroying pre-existing university academic/student/payment rows.
-- ============================================================

BEGIN;

-- 1. Drop Phase 2 views, policies & RPCs
DROP VIEW IF EXISTS public.academic_periods;

DROP POLICY IF EXISTS scoped_read_teaching_allocations  ON public.teaching_allocations;
DROP POLICY IF EXISTS admin_manage_teaching_allocations ON public.teaching_allocations;
DROP POLICY IF EXISTS scoped_read_student_enrollments   ON public.student_enrollments;
DROP POLICY IF EXISTS admin_manage_student_enrollments  ON public.student_enrollments;
DROP POLICY IF EXISTS scoped_read_class_sections        ON public.class_sections;
DROP POLICY IF EXISTS admin_manage_class_sections       ON public.class_sections;
DROP POLICY IF EXISTS auth_read_programme_curricula     ON public.programme_curricula;
DROP POLICY IF EXISTS admin_manage_curricula            ON public.programme_curricula;
DROP POLICY IF EXISTS public_read_active_programmes     ON public.academic_programmes;
DROP POLICY IF EXISTS admin_manage_programmes           ON public.academic_programmes;
DROP POLICY IF EXISTS public_read_active_divisions      ON public.academic_divisions;
DROP POLICY IF EXISTS admin_manage_divisions            ON public.academic_divisions;
DROP POLICY IF EXISTS public_read_active_levels         ON public.academic_levels;
DROP POLICY IF EXISTS admin_manage_levels               ON public.academic_levels;
DROP POLICY IF EXISTS public_read_active_stages         ON public.education_stages;
DROP POLICY IF EXISTS admin_manage_stages               ON public.education_stages;

DROP FUNCTION IF EXISTS public.instantiate_academic_template(JSONB);
DROP FUNCTION IF EXISTS public.bulk_assign_cohort_units(UUID, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.student_in_section(UUID);
DROP FUNCTION IF EXISTS public.is_teacher_for_section(UUID);

-- 2. Drop Phase 2 triggers
DROP TRIGGER IF EXISTS trg_validate_semester_period ON public.semesters;
DROP FUNCTION IF EXISTS public.validate_semester_period();

DROP TRIGGER IF EXISTS trg_sync_department_to_division ON public.departments;
DROP FUNCTION IF EXISTS public.sync_department_to_division();

DROP TRIGGER IF EXISTS trg_sync_faculty_to_division ON public.faculties;
DROP FUNCTION IF EXISTS public.sync_faculty_to_division();

DROP TRIGGER IF EXISTS trg_check_academic_division_no_cycle ON public.academic_divisions;
DROP FUNCTION IF EXISTS public.check_academic_division_no_cycle();

-- 3. Remove Phase 2 linkage columns on existing tables
ALTER TABLE public.fee_structure
  DROP COLUMN IF EXISTS class_section_id,
  DROP COLUMN IF EXISTS programme_id,
  DROP COLUMN IF EXISTS level_id,
  DROP COLUMN IF EXISTS stage_id;

ALTER TABLE public.timetable
  DROP COLUMN IF EXISTS period_id,
  DROP COLUMN IF EXISTS class_section_id;

ALTER TABLE public.lecturers
  DROP COLUMN IF EXISTS preferred_language,
  DROP COLUMN IF EXISTS division_id,
  DROP COLUMN IF EXISTS stage_ids;

ALTER TABLE public.students
  DROP COLUMN IF EXISTS student_identifier,
  DROP COLUMN IF EXISTS preferred_language,
  DROP COLUMN IF EXISTS class_section_id,
  DROP COLUMN IF EXISTS programme_id,
  DROP COLUMN IF EXISTS division_id,
  DROP COLUMN IF EXISTS level_id,
  DROP COLUMN IF EXISTS stage_id,
  DROP COLUMN IF EXISTS admission_number;

DROP INDEX IF EXISTS public.uq_students_admission_number;

ALTER TABLE public.courses
  DROP COLUMN IF EXISTS prerequisites,
  DROP COLUMN IF EXISTS subject_combination,
  DROP COLUMN IF EXISTS subject_category,
  DROP COLUMN IF EXISTS is_compulsory,
  DROP COLUMN IF EXISTS programme_id,
  DROP COLUMN IF EXISTS division_id,
  DROP COLUMN IF EXISTS level_id,
  DROP COLUMN IF EXISTS stage_id,
  DROP COLUMN IF EXISTS enrollment_mode,
  DROP COLUMN IF EXISTS unit_type;

ALTER TABLE public.faculties
  DROP COLUMN IF EXISTS division_id;

ALTER TABLE public.departments
  DROP COLUMN IF EXISTS division_id;

DROP INDEX IF EXISTS public.uq_semesters_scope_name;
DROP INDEX IF EXISTS public.uq_semesters_scope_seq;

ALTER TABLE public.semesters
  DROP CONSTRAINT IF EXISTS semesters_reg_window_check,
  DROP CONSTRAINT IF EXISTS semesters_exam_dates_check,
  DROP CONSTRAINT IF EXISTS semesters_sequence_order_check,
  DROP CONSTRAINT IF EXISTS semesters_period_type_check;

ALTER TABLE public.semesters
  DROP COLUMN IF EXISTS is_published,
  DROP COLUMN IF EXISTS exam_end_date,
  DROP COLUMN IF EXISTS exam_start_date,
  DROP COLUMN IF EXISTS reg_close_at,
  DROP COLUMN IF EXISTS reg_open_at,
  DROP COLUMN IF EXISTS class_section_id,
  DROP COLUMN IF EXISTS stage_id,
  DROP COLUMN IF EXISTS sequence_order,
  DROP COLUMN IF EXISTS period_type;

ALTER TABLE public.academic_sessions
  DROP CONSTRAINT IF EXISTS academic_sessions_cycle_type_check,
  DROP COLUMN IF EXISTS is_archived,
  DROP COLUMN IF EXISTS cycle_type;

-- 4. Drop Phase 2 tables in reverse dependency order
DROP TABLE IF EXISTS public.teaching_allocations;
DROP TABLE IF EXISTS public.student_enrollments;
DROP TABLE IF EXISTS public.programme_curricula;
DROP TABLE IF EXISTS public.class_sections;
DROP TABLE IF EXISTS public.academic_programmes;
DROP TABLE IF EXISTS public.academic_divisions;
DROP TABLE IF EXISTS public.academic_levels;
DROP TABLE IF EXISTS public.education_stages;

-- 5. Restore Phase 0 org_settings_public view & drop Phase 2 org_settings columns
DROP VIEW IF EXISTS public.org_settings_public;

ALTER TABLE public.org_settings
  DROP CONSTRAINT IF EXISTS org_settings_currency_minor_units_check,
  DROP COLUMN IF EXISTS config,
  DROP COLUMN IF EXISTS terminology_overrides,
  DROP COLUMN IF EXISTS date_format,
  DROP COLUMN IF EXISTS default_language,
  DROP COLUMN IF EXISTS timezone,
  DROP COLUMN IF EXISTS locale,
  DROP COLUMN IF EXISTS currency_minor_units,
  DROP COLUMN IF EXISTS currency_code,
  DROP COLUMN IF EXISTS country_code,
  DROP COLUMN IF EXISTS enabled_stages,
  DROP COLUMN IF EXISTS institution_category;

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
    updated_at
  FROM public.org_settings;

ALTER VIEW public.org_settings_public SET (security_invoker = false);
REVOKE ALL ON public.org_settings_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_settings_public TO anon, authenticated, service_role;

-- 6. Restore Phase 0 guards & RPC signatures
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

CREATE OR REPLACE FUNCTION public.lecturer_teaches_student(p_student_id UUID)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.semester_registrations sr
    JOIN public.courses c ON c.id = sr.course_id
    JOIN public.lecturers l ON l.id = c.lecturer_id
    WHERE sr.student_id = p_student_id
      AND l.supabase_uid = auth.uid()
      AND l.is_active = TRUE
  );
END;
$$;
REVOKE ALL ON FUNCTION public.lecturer_teaches_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lecturer_teaches_student(UUID) TO authenticated, service_role;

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

DROP FUNCTION IF EXISTS public.register_student(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, TEXT, TEXT, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT);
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

DELETE FROM public.schema_migrations
WHERE version = '0003_tenant_phase2_global_academic_structure';

COMMIT;
