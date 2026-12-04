/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0009 — Phase 4: primary & secondary operations (tenant). Idempotent.
-- Requires 0001, 0003, 0004, 0006, 0007, 0008.
--
--  * Staff profile fields on lecturers (staff_role …)
--  * rooms; class_sections.room_id; timetable.room_id / class_section_id / is_exam
--  * Timetable conflict engine (room / teacher / class overlaps) + bulk import
--    RPC with per-row errors (AC-4.4)
--  * Class capacity enforcement with explicit admin override (AC-4.1)
--  * Assignments + submissions (+ private storage bucket), grading that can
--    feed an assessment component (AC-4.3)
--  * staff_attendance_records
--  * get_course_roster() for allocated (section) teachers
-- ============================================================

BEGIN;

-- ── Staff fields ────────────────────────────────────────────
ALTER TABLE public.lecturers
  ADD COLUMN IF NOT EXISTS staff_role      VARCHAR(24) NOT NULL DEFAULT 'lecturer',
  ADD COLUMN IF NOT EXISTS employment_type VARCHAR(24),
  ADD COLUMN IF NOT EXISTS qualification   VARCHAR(160),
  ADD COLUMN IF NOT EXISTS hire_date       DATE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lecturers_staff_role_check') THEN
    ALTER TABLE public.lecturers ADD CONSTRAINT lecturers_staff_role_check
      CHECK (staff_role IN ('lecturer','teacher','class_teacher','head_teacher','principal','assistant','other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lecturers_employment_type_check') THEN
    ALTER TABLE public.lecturers ADD CONSTRAINT lecturers_employment_type_check
      CHECK (employment_type IS NULL OR employment_type IN ('full_time','part_time','contract','volunteer'));
  END IF;
END $$;

-- ── Rooms ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rooms (
  id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  code       VARCHAR(32)  NOT NULL,
  name       VARCHAR(120) NOT NULL,
  building   VARCHAR(120),
  capacity   INT          CHECK (capacity IS NULL OR capacity > 0),
  room_type  VARCHAR(24)  NOT NULL DEFAULT 'classroom'
    CHECK (room_type IN ('classroom','laboratory','hall','library','workshop','sports','other')),
  is_active  BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_rooms_code_ci ON public.rooms (lower(trim(code)));

ALTER TABLE public.class_sections ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES public.rooms(id) ON DELETE SET NULL;
ALTER TABLE public.timetable
  ADD COLUMN IF NOT EXISTS room_id          UUID REFERENCES public.rooms(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS class_section_id UUID REFERENCES public.class_sections(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS is_exam          BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_timetable_day ON public.timetable (day_of_week, start_time);

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS auth_read_rooms ON public.rooms;
CREATE POLICY auth_read_rooms ON public.rooms FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS admin_manage_rooms ON public.rooms;
CREATE POLICY admin_manage_rooms ON public.rooms FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
REVOKE ALL ON public.rooms FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rooms TO authenticated;

-- ── Timetable conflict engine ───────────────────────────────
-- Two entries clash when they share a day, their times overlap, they belong to
-- the same period (period_id, else session+semester text) and they share a
-- room, a teacher or a class section.
CREATE OR REPLACE FUNCTION public.guard_timetable_conflicts()
  RETURNS TRIGGER LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_hit RECORD;
BEGIN
  IF NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'timetable_invalid: end time must be after start time' USING ERRCODE = '22023';
  END IF;
  IF NEW.lecturer_id IS NULL AND NEW.course_id IS NOT NULL THEN
    SELECT lecturer_id INTO NEW.lecturer_id FROM public.courses WHERE id = NEW.course_id;
  END IF;

  SELECT t.id, c.course_code,
         CASE WHEN NEW.room_id IS NOT NULL AND t.room_id = NEW.room_id THEN 'room'
              WHEN NEW.lecturer_id IS NOT NULL AND t.lecturer_id = NEW.lecturer_id THEN 'teacher'
              ELSE 'class' END AS kind,
         t.start_time, t.end_time
  INTO v_hit
  FROM public.timetable t
  LEFT JOIN public.courses c ON c.id = t.course_id
  WHERE t.id IS DISTINCT FROM NEW.id
    AND t.day_of_week = NEW.day_of_week
    AND t.start_time < NEW.end_time AND NEW.start_time < t.end_time
    AND (
      (NEW.period_id IS NOT NULL AND t.period_id = NEW.period_id)
      OR (NEW.period_id IS NULL AND t.period_id IS NULL
          AND COALESCE(lower(t.session), '') = COALESCE(lower(NEW.session), '')
          AND COALESCE(lower(t.semester), '') = COALESCE(lower(NEW.semester), ''))
    )
    AND (
      (NEW.room_id IS NOT NULL AND t.room_id = NEW.room_id)
      OR (NEW.lecturer_id IS NOT NULL AND t.lecturer_id = NEW.lecturer_id)
      OR (NEW.class_section_id IS NOT NULL AND t.class_section_id = NEW.class_section_id)
    )
  LIMIT 1;

  IF v_hit.id IS NOT NULL THEN
    RAISE EXCEPTION 'timetable_conflict: % already booked % % (%-%)',
      v_hit.kind, NEW.day_of_week, COALESCE(v_hit.course_code, ''), to_char(v_hit.start_time, 'HH24:MI'), to_char(v_hit.end_time, 'HH24:MI')
      USING ERRCODE = '23P01', HINT = v_hit.kind;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_timetable_conflicts ON public.timetable;
CREATE TRIGGER trg_guard_timetable_conflicts BEFORE INSERT OR UPDATE ON public.timetable
  FOR EACH ROW EXECUTE FUNCTION public.guard_timetable_conflicts();

-- Bulk import (CSV) with per-row results instead of all-or-nothing.
-- rows: [{course_code|course_id, day, start_time, end_time, venue?, room_code?, section_id?, period_id?, session?, semester?, is_exam?}]
CREATE OR REPLACE FUNCTION public.bulk_upsert_timetable(p_rows JSONB)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_row     JSONB;
  v_i       INT := 0;
  v_ok      INT := 0;
  v_errors  JSONB := '[]'::jsonb;
  v_course  UUID;
  v_room    UUID;
  v_day     TEXT;
BEGIN
  IF NOT public.is_active_admin() THEN RAISE EXCEPTION 'Only administrators' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 1000 THEN
    RAISE EXCEPTION 'p_rows must be an array of at most 1000 rows' USING ERRCODE = '22023';
  END IF;
  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_i := v_i + 1;
    BEGIN
      v_course := COALESCE(NULLIF(v_row->>'course_id','')::UUID,
                           (SELECT id FROM public.courses WHERE lower(course_code) = lower(trim(v_row->>'course_code')) LIMIT 1));
      IF v_course IS NULL THEN RAISE EXCEPTION 'Unknown course %', COALESCE(v_row->>'course_code', '') USING ERRCODE = 'P0002'; END IF;
      v_room := CASE WHEN NULLIF(trim(COALESCE(v_row->>'room_code','')), '') IS NULL THEN NULL
                     ELSE (SELECT id FROM public.rooms WHERE lower(trim(code)) = lower(trim(v_row->>'room_code')) LIMIT 1) END;
      IF NULLIF(trim(COALESCE(v_row->>'room_code','')), '') IS NOT NULL AND v_room IS NULL THEN
        RAISE EXCEPTION 'Unknown room %', v_row->>'room_code' USING ERRCODE = 'P0002';
      END IF;
      v_day := lower(trim(v_row->>'day'));
      INSERT INTO public.timetable (course_id, day_of_week, start_time, end_time, venue, room_id, class_section_id, period_id, session, semester, is_exam)
      VALUES (v_course, v_day, (v_row->>'start_time')::TIME, (v_row->>'end_time')::TIME,
              NULLIF(trim(COALESCE(v_row->>'venue','')), ''), v_room, NULLIF(v_row->>'section_id','')::UUID,
              NULLIF(v_row->>'period_id','')::UUID, NULLIF(trim(COALESCE(v_row->>'session','')), ''),
              NULLIF(trim(COALESCE(v_row->>'semester','')), ''), COALESCE((v_row->>'is_exam')::BOOLEAN, FALSE));
      v_ok := v_ok + 1;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_i, 'error', SQLERRM));
    END;
  END LOOP;
  RETURN jsonb_build_object('success', jsonb_array_length(v_errors) = 0, 'inserted', v_ok, 'errors', v_errors);
END $$;
REVOKE ALL ON FUNCTION public.bulk_upsert_timetable(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bulk_upsert_timetable(JSONB) TO authenticated, service_role;

-- ── Class capacity (AC-4.1) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_section_capacity()
  RETURNS TRIGGER LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_cap  INT;
  v_used INT;
BEGIN
  IF NEW.class_section_id IS NULL OR NOT NEW.is_current OR NEW.enrollment_status NOT IN ('pending','active') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.class_section_id IS NOT DISTINCT FROM NEW.class_section_id AND OLD.is_current = NEW.is_current THEN RETURN NEW; END IF;
  IF COALESCE(current_setting('gmis.capacity_override', TRUE), '') = 'on' THEN RETURN NEW; END IF;
  SELECT capacity INTO v_cap FROM public.class_sections WHERE id = NEW.class_section_id;
  IF v_cap IS NULL THEN RETURN NEW; END IF;
  SELECT COUNT(*) INTO v_used FROM public.student_enrollments
  WHERE class_section_id = NEW.class_section_id AND is_current AND enrollment_status IN ('pending','active') AND id IS DISTINCT FROM NEW.id;
  IF v_used >= v_cap THEN
    RAISE EXCEPTION 'capacity_exceeded: this class is full (% of %)', v_used, v_cap USING ERRCODE = '23514', HINT = 'capacity';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_section_capacity ON public.student_enrollments;
CREATE TRIGGER trg_guard_section_capacity BEFORE INSERT OR UPDATE ON public.student_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.guard_section_capacity();

-- assign_student_enrollment gains an explicit capacity override (admin only, transaction-local).
DROP FUNCTION IF EXISTS public.assign_student_enrollment(UUID, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.assign_student_enrollment(
  p_student_id          UUID,
  p_academic_session_id UUID,
  p_level_id            UUID,
  p_class_section_id    UUID    DEFAULT NULL,
  p_programme_id        UUID    DEFAULT NULL,
  p_division_id         UUID    DEFAULT NULL,
  p_roll_number         TEXT    DEFAULT NULL,
  p_status              TEXT    DEFAULT 'active',
  p_override_capacity   BOOLEAN DEFAULT FALSE
)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_stage_id     UUID;
  v_sec_session  UUID;
  v_sec_level    UUID;
  v_sec_division UUID;
  v_enroll_id    UUID;
BEGIN
  IF NOT public.is_active_admin() AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Only active administrators can place students' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('pending','active') THEN RAISE EXCEPTION 'Invalid placement status %', p_status USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id) THEN RAISE EXCEPTION 'Student not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.academic_sessions WHERE id = p_academic_session_id) THEN RAISE EXCEPTION 'Academic session not found' USING ERRCODE = 'P0002'; END IF;
  SELECT stage_id INTO v_stage_id FROM public.academic_levels WHERE id = p_level_id;
  IF v_stage_id IS NULL THEN RAISE EXCEPTION 'Level not found' USING ERRCODE = 'P0002'; END IF;

  IF p_class_section_id IS NOT NULL THEN
    SELECT academic_session_id, level_id, division_id INTO v_sec_session, v_sec_level, v_sec_division
    FROM public.class_sections WHERE id = p_class_section_id;
    IF v_sec_session IS NULL THEN RAISE EXCEPTION 'Class section not found' USING ERRCODE = 'P0002'; END IF;
    IF v_sec_session <> p_academic_session_id OR v_sec_level <> p_level_id THEN
      RAISE EXCEPTION 'Class section does not belong to that session and level' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_override_capacity THEN PERFORM set_config('gmis.capacity_override', 'on', TRUE); END IF;

  SELECT id INTO v_enroll_id FROM public.student_enrollments
  WHERE student_id = p_student_id AND academic_session_id = p_academic_session_id AND is_current FOR UPDATE;

  IF v_enroll_id IS NULL THEN
    INSERT INTO public.student_enrollments (student_id, academic_session_id, stage_id, level_id, division_id, programme_id,
      class_section_id, roll_number, enrollment_status, is_current)
    VALUES (p_student_id, p_academic_session_id, v_stage_id, p_level_id, COALESCE(p_division_id, v_sec_division), p_programme_id,
      p_class_section_id, NULLIF(trim(COALESCE(p_roll_number, '')), ''), p_status, TRUE)
    RETURNING id INTO v_enroll_id;
  ELSE
    UPDATE public.student_enrollments SET
      stage_id = v_stage_id, level_id = p_level_id, division_id = COALESCE(p_division_id, v_sec_division),
      programme_id = p_programme_id, class_section_id = p_class_section_id,
      roll_number = NULLIF(trim(COALESCE(p_roll_number, '')), ''), enrollment_status = p_status
    WHERE id = v_enroll_id;
  END IF;

  IF p_override_capacity THEN PERFORM set_config('gmis.capacity_override', 'off', TRUE); END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.student_enrollments se JOIN public.academic_sessions a ON a.id = se.academic_session_id
    WHERE se.student_id = p_student_id AND se.is_current AND a.is_current AND se.academic_session_id <> p_academic_session_id
  ) THEN
    UPDATE public.students SET stage_id = v_stage_id, level_id = p_level_id, class_section_id = p_class_section_id,
      division_id = COALESCE(p_division_id, v_sec_division, division_id), programme_id = COALESCE(p_programme_id, programme_id)
    WHERE id = p_student_id;
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'enrollment_id', v_enroll_id, 'capacity_overridden', p_override_capacity);
END $$;
REVOKE ALL ON FUNCTION public.assign_student_enrollment(UUID, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_student_enrollment(UUID, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, BOOLEAN) TO authenticated, service_role;

-- ── Roster for allocated teachers ───────────────────────────
CREATE OR REPLACE FUNCTION public.get_course_roster(p_course_id UUID, p_section_id UUID DEFAULT NULL)
  RETURNS TABLE(student_id UUID, first_name TEXT, last_name TEXT, identifier TEXT, class_section_id UUID)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NOT (public.is_active_admin() OR public.lecturer_can_grade(p_course_id, NULL)
          OR (p_section_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM public.teaching_allocations ta
                WHERE ta.lecturer_id = public.current_lecturer_id() AND ta.is_active
                  AND ta.course_id = p_course_id AND ta.class_section_id = p_section_id))) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT DISTINCT s.id, s.first_name::TEXT, s.last_name::TEXT, COALESCE(s.admission_number, s.matric_number)::TEXT,
         COALESCE(se.class_section_id, s.class_section_id)
  FROM public.semester_registrations sr
  JOIN public.students s ON s.id = sr.student_id
  LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current
  WHERE sr.course_id = p_course_id AND sr.status = 'registered'
    AND (p_section_id IS NULL OR p_section_id IN (se.class_section_id, s.class_section_id))
    AND public.lecturer_can_grade(p_course_id, s.id);
END $$;
REVOKE ALL ON FUNCTION public.get_course_roster(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_course_roster(UUID, UUID) TO authenticated, service_role;

-- ── Assignments (AC-4.3) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.assignments (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id        UUID         NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  class_section_id UUID         REFERENCES public.class_sections(id) ON DELETE CASCADE,
  period_id        UUID         REFERENCES public.semesters(id) ON DELETE SET NULL,
  component_id     UUID         REFERENCES public.assessment_components(id) ON DELETE SET NULL,
  title            VARCHAR(160) NOT NULL,
  instructions     TEXT,
  due_at           TIMESTAMPTZ,
  max_score        NUMERIC(6,2) NOT NULL DEFAULT 10 CHECK (max_score > 0),
  attachment_path  VARCHAR(400),
  status           VARCHAR(12)  NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','closed')),
  created_by       UUID         REFERENCES public.lecturers(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_assignments_course ON public.assignments (course_id, class_section_id);

CREATE TABLE IF NOT EXISTS public.assignment_submissions (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id   UUID         NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  student_id      UUID         NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  body            TEXT,
  attachment_path VARCHAR(400),
  submitted_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  is_late         BOOLEAN      NOT NULL DEFAULT FALSE,
  score           NUMERIC(6,2),
  feedback        VARCHAR(1000),
  graded_by       UUID,
  graded_at       TIMESTAMPTZ,
  UNIQUE (assignment_id, student_id)
);

DROP TRIGGER IF EXISTS t_assignments_updated ON public.assignments;
CREATE TRIGGER t_assignments_updated BEFORE UPDATE ON public.assignments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Teacher may manage assignments for a course (+ optional section) they teach.
CREATE OR REPLACE FUNCTION public.can_manage_assignment(p_course_id UUID, p_section_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT public.is_active_admin()
    OR EXISTS (SELECT 1 FROM public.courses c WHERE c.id = p_course_id AND c.lecturer_id = public.current_lecturer_id())
    OR EXISTS (SELECT 1 FROM public.teaching_allocations ta
               WHERE ta.lecturer_id = public.current_lecturer_id() AND ta.is_active AND ta.course_id = p_course_id
                 AND (ta.class_section_id IS NULL OR ta.class_section_id = p_section_id));
$$;
REVOKE ALL ON FUNCTION public.can_manage_assignment(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_assignment(UUID, UUID) TO authenticated, service_role;

-- Is this learner a target of the assignment? (registered on the course and, if set, in the section)
CREATE OR REPLACE FUNCTION public.assignment_targets_student(p_assignment_id UUID, p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.assignments a
    JOIN public.semester_registrations sr ON sr.course_id = a.course_id AND sr.student_id = p_student_id AND sr.status = 'registered'
    JOIN public.students s ON s.id = p_student_id
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current
    WHERE a.id = p_assignment_id
      AND (a.class_section_id IS NULL OR a.class_section_id IN (s.class_section_id, se.class_section_id))
  );
$$;
REVOKE ALL ON FUNCTION public.assignment_targets_student(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assignment_targets_student(UUID, UUID) TO authenticated, service_role;

-- Learner (self or ward) registered on the course and, if set, in the section.
-- Works on column values so it is safe inside RLS during INSERT … RETURNING.
CREATE OR REPLACE FUNCTION public.assignment_visible_to_learner(p_course_id UUID, p_section_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students s
    JOIN public.semester_registrations sr ON sr.student_id = s.id AND sr.course_id = p_course_id AND sr.status = 'registered'
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current
    WHERE (s.supabase_uid = auth.uid() OR s.parent_supabase_uid = auth.uid())
      AND (p_section_id IS NULL OR p_section_id IN (s.class_section_id, se.class_section_id))
  );
$$;
REVOKE ALL ON FUNCTION public.assignment_visible_to_learner(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assignment_visible_to_learner(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_view_assignment(p_assignment_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.assignments a
    WHERE a.id = p_assignment_id AND (
      public.can_manage_assignment(a.course_id, a.class_section_id)
      OR (a.status <> 'draft' AND EXISTS (
            SELECT 1 FROM public.students s
            WHERE (s.supabase_uid = auth.uid() OR s.parent_supabase_uid = auth.uid())
              AND public.assignment_targets_student(a.id, s.id)))
    )
  );
$$;
REVOKE ALL ON FUNCTION public.can_view_assignment(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_assignment(UUID) TO authenticated, service_role;

ALTER TABLE public.assignments            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS read_assignments ON public.assignments;
CREATE POLICY read_assignments ON public.assignments FOR SELECT TO authenticated
  USING (public.can_manage_assignment(course_id, class_section_id)
         OR (status <> 'draft' AND public.assignment_visible_to_learner(course_id, class_section_id)));
DROP POLICY IF EXISTS teacher_insert_assignments ON public.assignments;
CREATE POLICY teacher_insert_assignments ON public.assignments FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_assignment(course_id, class_section_id)
              AND (public.is_active_admin() OR created_by = public.current_lecturer_id()));
DROP POLICY IF EXISTS teacher_update_assignments ON public.assignments;
CREATE POLICY teacher_update_assignments ON public.assignments FOR UPDATE TO authenticated
  USING (public.can_manage_assignment(course_id, class_section_id))
  WITH CHECK (public.can_manage_assignment(course_id, class_section_id));
DROP POLICY IF EXISTS teacher_delete_assignments ON public.assignments;
CREATE POLICY teacher_delete_assignments ON public.assignments FOR DELETE TO authenticated
  USING (public.can_manage_assignment(course_id, class_section_id));

DROP POLICY IF EXISTS read_submissions ON public.assignment_submissions;
CREATE POLICY read_submissions ON public.assignment_submissions FOR SELECT TO authenticated
  USING (
    public.is_own_student(student_id) OR public.is_ward_student(student_id)
    OR EXISTS (SELECT 1 FROM public.assignments a WHERE a.id = assignment_id AND public.can_manage_assignment(a.course_id, a.class_section_id))
  );
REVOKE ALL ON public.assignments, public.assignment_submissions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignments TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.assignment_submissions FROM authenticated;
GRANT SELECT ON public.assignment_submissions TO authenticated;

-- Learner submits (or resubmits before grading).
CREATE OR REPLACE FUNCTION public.submit_assignment(p_assignment_id UUID, p_body TEXT, p_attachment_path TEXT DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_student UUID;
  v_a       RECORD;
  v_id      UUID;
BEGIN
  SELECT s.id INTO v_student FROM public.students s WHERE s.supabase_uid = auth.uid() AND s.status = 'active' LIMIT 1;
  IF v_student IS NULL THEN RAISE EXCEPTION 'Only active students can submit' USING ERRCODE = '42501'; END IF;
  SELECT id, status, due_at INTO v_a FROM public.assignments WHERE id = p_assignment_id;
  IF v_a.id IS NULL OR NOT public.assignment_targets_student(p_assignment_id, v_student) THEN
    RAISE EXCEPTION 'Assignment not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_a.status <> 'published' THEN RAISE EXCEPTION 'This assignment is not accepting submissions' USING ERRCODE = '42501'; END IF;
  IF NULLIF(trim(COALESCE(p_body, '')), '') IS NULL AND NULLIF(trim(COALESCE(p_attachment_path, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Write an answer or attach a file' USING ERRCODE = '22023';
  END IF;
  IF p_attachment_path IS NOT NULL AND p_attachment_path NOT LIKE ('assignments/' || p_assignment_id::TEXT || '/' || v_student::TEXT || '/%') THEN
    RAISE EXCEPTION 'Invalid attachment path' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.assignment_submissions WHERE assignment_id = p_assignment_id AND student_id = v_student AND score IS NOT NULL) THEN
    RAISE EXCEPTION 'Already graded; you can no longer change this submission' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.assignment_submissions (assignment_id, student_id, body, attachment_path, submitted_at, is_late)
  VALUES (p_assignment_id, v_student, left(p_body, 20000), p_attachment_path, NOW(), v_a.due_at IS NOT NULL AND NOW() > v_a.due_at)
  ON CONFLICT (assignment_id, student_id) DO UPDATE SET
    body = EXCLUDED.body, attachment_path = COALESCE(EXCLUDED.attachment_path, public.assignment_submissions.attachment_path),
    submitted_at = NOW(), is_late = EXCLUDED.is_late
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('success', TRUE, 'submission_id', v_id);
END $$;
REVOKE ALL ON FUNCTION public.submit_assignment(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_assignment(UUID, TEXT, TEXT) TO authenticated, service_role;

-- Teacher grades; if the assignment feeds an assessment component, the score
-- (scaled to the component's max) is written there and the result re-rolled.
CREATE OR REPLACE FUNCTION public.grade_submission(p_submission_id UUID, p_score NUMERIC, p_feedback TEXT DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_sub  RECORD;
  v_a    RECORD;
  v_cmax NUMERIC;
BEGIN
  SELECT * INTO v_sub FROM public.assignment_submissions WHERE id = p_submission_id FOR UPDATE;
  IF v_sub.id IS NULL THEN RAISE EXCEPTION 'Submission not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_a FROM public.assignments WHERE id = v_sub.assignment_id;
  IF NOT public.can_manage_assignment(v_a.course_id, v_a.class_section_id) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_score IS NULL OR p_score < 0 OR p_score > v_a.max_score THEN
    RAISE EXCEPTION 'Score must be between 0 and %', v_a.max_score USING ERRCODE = '22023';
  END IF;
  UPDATE public.assignment_submissions SET score = p_score, feedback = NULLIF(left(trim(COALESCE(p_feedback, '')), 1000), ''),
    graded_by = auth.uid(), graded_at = NOW()
  WHERE id = p_submission_id;

  IF v_a.component_id IS NOT NULL AND v_a.period_id IS NOT NULL THEN
    SELECT max_score INTO v_cmax FROM public.assessment_components WHERE id = v_a.component_id;
    -- Uses the normal scoring path, so locks/permissions apply.
    PERFORM public.submit_assessment_scores(v_a.course_id, v_a.period_id,
      jsonb_build_array(jsonb_build_object('student_id', v_sub.student_id, 'component_id', v_a.component_id,
                                           'raw_score', round(p_score / v_a.max_score * v_cmax, 2))), FALSE);
  END IF;
  RETURN jsonb_build_object('success', TRUE);
END $$;
REVOKE ALL ON FUNCTION public.grade_submission(UUID, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.grade_submission(UUID, NUMERIC, TEXT) TO authenticated, service_role;

-- Private storage for briefs and submissions:
--   assignments/{assignment_id}/brief/{file}           (teacher writes)
--   assignments/{assignment_id}/{student_id}/{file}    (that student writes)
CREATE OR REPLACE FUNCTION public.can_access_assignment_object(p_name TEXT, p_write BOOLEAN)
  RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_parts TEXT[] := string_to_array(COALESCE(p_name, ''), '/');
  v_aid   UUID;
  v_a     RECORD;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(array_length(v_parts, 1), 0) < 4 OR v_parts[1] <> 'assignments' THEN RETURN FALSE; END IF;
  BEGIN v_aid := v_parts[2]::UUID; EXCEPTION WHEN OTHERS THEN RETURN FALSE; END;
  SELECT id, course_id, class_section_id INTO v_a FROM public.assignments WHERE id = v_aid;
  IF v_a.id IS NULL THEN RETURN FALSE; END IF;
  IF public.can_manage_assignment(v_a.course_id, v_a.class_section_id) THEN
    RETURN p_write IS FALSE OR v_parts[3] = 'brief';
  END IF;
  IF v_parts[3] = 'brief' THEN
    RETURN NOT p_write AND public.can_view_assignment(v_aid);
  END IF;
  -- submission folder: owner student writes/reads; parent reads
  RETURN EXISTS (SELECT 1 FROM public.students s WHERE s.id::TEXT = v_parts[3]
                 AND (s.supabase_uid = auth.uid() OR (NOT p_write AND s.parent_supabase_uid = auth.uid()))
                 AND public.assignment_targets_student(v_aid, s.id));
END $$;
REVOKE ALL ON FUNCTION public.can_access_assignment_object(TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_assignment_object(TEXT, BOOLEAN) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('assignments', 'assignments', FALSE, 10485760,
      ARRAY['application/pdf','image/jpeg','image/png','image/webp','application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain'])
    ON CONFLICT (id) DO NOTHING;
    DROP POLICY IF EXISTS "assignments_read"   ON storage.objects;
    DROP POLICY IF EXISTS "assignments_write"  ON storage.objects;
    DROP POLICY IF EXISTS "assignments_update" ON storage.objects;
    DROP POLICY IF EXISTS "assignments_delete" ON storage.objects;
    CREATE POLICY "assignments_read" ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'assignments' AND public.can_access_assignment_object(name, FALSE));
    CREATE POLICY "assignments_write" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'assignments' AND public.can_access_assignment_object(name, TRUE));
    CREATE POLICY "assignments_update" ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'assignments' AND public.can_access_assignment_object(name, TRUE))
      WITH CHECK (bucket_id = 'assignments' AND public.can_access_assignment_object(name, TRUE));
    CREATE POLICY "assignments_delete" ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'assignments' AND public.can_access_assignment_object(name, TRUE));
  END IF;
END $$;

-- ── Staff attendance ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.staff_attendance_records (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  lecturer_id UUID        NOT NULL REFERENCES public.lecturers(id) ON DELETE CASCADE,
  record_date DATE        NOT NULL,
  status      VARCHAR(12) NOT NULL DEFAULT 'present' CHECK (status IN ('present','absent','late','leave','official')),
  check_in    TIME,
  check_out   TIME,
  note        VARCHAR(240),
  recorded_by UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lecturer_id, record_date),
  CONSTRAINT staff_attendance_times CHECK (check_out IS NULL OR check_in IS NULL OR check_out >= check_in)
);
ALTER TABLE public.staff_attendance_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS admin_manage_staff_attendance ON public.staff_attendance_records;
CREATE POLICY admin_manage_staff_attendance ON public.staff_attendance_records FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS staff_read_own_attendance ON public.staff_attendance_records;
CREATE POLICY staff_read_own_attendance ON public.staff_attendance_records FOR SELECT TO authenticated
  USING (lecturer_id = public.current_lecturer_id());
REVOKE ALL ON public.staff_attendance_records FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_attendance_records TO authenticated;

COMMIT;
