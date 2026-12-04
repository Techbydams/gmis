/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback for 0009_tenant_k12_operations.sql. Idempotent.
-- Restores 0006's assign_student_enrollment (without capacity override).
BEGIN;
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "assignments_read"   ON storage.objects;
    DROP POLICY IF EXISTS "assignments_write"  ON storage.objects;
    DROP POLICY IF EXISTS "assignments_update" ON storage.objects;
    DROP POLICY IF EXISTS "assignments_delete" ON storage.objects;
  END IF;
END $$;
DROP TABLE IF EXISTS public.staff_attendance_records;
DROP TABLE IF EXISTS public.assignment_submissions;
DROP TABLE IF EXISTS public.assignments;
DROP FUNCTION IF EXISTS public.can_access_assignment_object(TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.grade_submission(UUID, NUMERIC, TEXT);
DROP FUNCTION IF EXISTS public.submit_assignment(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.can_view_assignment(UUID);
DROP FUNCTION IF EXISTS public.assignment_visible_to_learner(UUID, UUID);
DROP FUNCTION IF EXISTS public.assignment_targets_student(UUID, UUID);
DROP FUNCTION IF EXISTS public.can_manage_assignment(UUID, UUID);
DROP FUNCTION IF EXISTS public.get_course_roster(UUID, UUID);
DROP TRIGGER IF EXISTS trg_guard_section_capacity ON public.student_enrollments;
DROP FUNCTION IF EXISTS public.guard_section_capacity();
DROP FUNCTION IF EXISTS public.bulk_upsert_timetable(JSONB);
DROP TRIGGER IF EXISTS trg_guard_timetable_conflicts ON public.timetable;
DROP FUNCTION IF EXISTS public.guard_timetable_conflicts();
DROP INDEX IF EXISTS public.idx_timetable_day;
ALTER TABLE public.timetable DROP COLUMN IF EXISTS is_exam, DROP COLUMN IF EXISTS room_id;
-- timetable.class_section_id predates 0009 on Phase 2 schemas (0003) — keep it.
ALTER TABLE public.class_sections DROP COLUMN IF EXISTS room_id;
DROP TABLE IF EXISTS public.rooms;
ALTER TABLE public.lecturers DROP CONSTRAINT IF EXISTS lecturers_staff_role_check;
ALTER TABLE public.lecturers DROP CONSTRAINT IF EXISTS lecturers_employment_type_check;
ALTER TABLE public.lecturers DROP COLUMN IF EXISTS staff_role, DROP COLUMN IF EXISTS employment_type,
  DROP COLUMN IF EXISTS qualification, DROP COLUMN IF EXISTS hire_date;

DROP FUNCTION IF EXISTS public.assign_student_enrollment(UUID, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, BOOLEAN);
CREATE OR REPLACE FUNCTION public.assign_student_enrollment(
  p_student_id          UUID,
  p_academic_session_id UUID,
  p_level_id            UUID,
  p_class_section_id    UUID    DEFAULT NULL,
  p_programme_id        UUID    DEFAULT NULL,
  p_division_id         UUID    DEFAULT NULL,
  p_roll_number         TEXT    DEFAULT NULL,
  p_status              TEXT    DEFAULT 'active'
)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_stage_id   UUID;
  v_sec_session  UUID;
  v_sec_level    UUID;
  v_sec_division UUID;
  v_enroll_id  UUID;
BEGIN
  IF NOT public.is_active_admin() AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Only active administrators can place students' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('pending','active') THEN
    RAISE EXCEPTION 'Invalid placement status %', p_status USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id) THEN
    RAISE EXCEPTION 'Student not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.academic_sessions WHERE id = p_academic_session_id) THEN
    RAISE EXCEPTION 'Academic session not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT stage_id INTO v_stage_id FROM public.academic_levels WHERE id = p_level_id;
  IF v_stage_id IS NULL THEN
    RAISE EXCEPTION 'Level not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_class_section_id IS NOT NULL THEN
    SELECT academic_session_id, level_id, division_id INTO v_sec_session, v_sec_level, v_sec_division
    FROM public.class_sections WHERE id = p_class_section_id;
    IF v_sec_session IS NULL THEN
      RAISE EXCEPTION 'Class section not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_sec_session <> p_academic_session_id OR v_sec_level <> p_level_id THEN
      RAISE EXCEPTION 'Class section does not belong to that session and level' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- One current enrollment per student per session: update it, else insert.
  SELECT id INTO v_enroll_id FROM public.student_enrollments
  WHERE student_id = p_student_id AND academic_session_id = p_academic_session_id AND is_current
  FOR UPDATE;

  IF v_enroll_id IS NULL THEN
    INSERT INTO public.student_enrollments (
      student_id, academic_session_id, stage_id, level_id, division_id, programme_id,
      class_section_id, roll_number, enrollment_status, is_current
    ) VALUES (
      p_student_id, p_academic_session_id, v_stage_id, p_level_id,
      COALESCE(p_division_id, v_sec_division), p_programme_id,
      p_class_section_id, NULLIF(trim(COALESCE(p_roll_number, '')), ''), p_status, TRUE
    ) RETURNING id INTO v_enroll_id;
  ELSE
    UPDATE public.student_enrollments SET
      stage_id          = v_stage_id,
      level_id          = p_level_id,
      division_id       = COALESCE(p_division_id, v_sec_division),
      programme_id      = p_programme_id,
      class_section_id  = p_class_section_id,
      roll_number       = NULLIF(trim(COALESCE(p_roll_number, '')), ''),
      enrollment_status = p_status
    WHERE id = v_enroll_id;
  END IF;

  -- Keep the denormalised "current placement" on students in sync, unless the
  -- student is actively enrolled in a *different* session that is the
  -- institution's current one (e.g. pre-placing for next year).
  IF NOT EXISTS (
    SELECT 1 FROM public.student_enrollments se
    JOIN public.academic_sessions a ON a.id = se.academic_session_id
    WHERE se.student_id = p_student_id AND se.is_current AND a.is_current
      AND se.academic_session_id <> p_academic_session_id
  ) THEN
    UPDATE public.students SET
      stage_id         = v_stage_id,
      level_id         = p_level_id,
      class_section_id = p_class_section_id,
      division_id      = COALESCE(p_division_id, v_sec_division, division_id),
      programme_id     = COALESCE(p_programme_id, programme_id)
    WHERE id = p_student_id;
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'enrollment_id', v_enroll_id);
END $$;
REVOKE ALL ON FUNCTION public.assign_student_enrollment(UUID, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_student_enrollment(UUID, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT) TO authenticated, service_role;
COMMIT;
