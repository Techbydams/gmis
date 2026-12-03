/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0006 — Phase 2 completion (tenant). Applies after 0003 + 0004. Idempotent.
--
--  * Shared caller helpers used by Phase 3/4: is_active_admin(),
--    current_lecturer_id()
--  * Progression links: academic_levels.next_level_id,
--    class_sections.next_class_section_id
--  * assign_student_enrollment(): admin places a learner in a
--    session / level / class section (+ keeps students.* in sync)
--  * section_enrollment_counts view for capacity display
-- ============================================================

BEGIN;

-- ── Caller helpers ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_active_admin()
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE
  );
$$;
REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_lecturer_id()
  RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT l.id FROM public.lecturers l
  WHERE auth.uid() IS NOT NULL AND l.supabase_uid = auth.uid() AND l.is_active = TRUE
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.current_lecturer_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_lecturer_id() TO authenticated, service_role;

-- ── Progression links ──────────────────────────────────────
ALTER TABLE public.academic_levels
  ADD COLUMN IF NOT EXISTS next_level_id UUID REFERENCES public.academic_levels(id) ON DELETE SET NULL;
ALTER TABLE public.class_sections
  ADD COLUMN IF NOT EXISTS next_class_section_id UUID REFERENCES public.class_sections(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'academic_levels_next_not_self') THEN
    ALTER TABLE public.academic_levels
      ADD CONSTRAINT academic_levels_next_not_self CHECK (next_level_id IS NULL OR next_level_id <> id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'class_sections_next_not_self') THEN
    ALTER TABLE public.class_sections
      ADD CONSTRAINT class_sections_next_not_self CHECK (next_class_section_id IS NULL OR next_class_section_id <> id);
  END IF;
END $$;

-- Default the chain inside each stage by sequence_order where not set yet.
UPDATE public.academic_levels l
SET next_level_id = (
  SELECT n.id FROM public.academic_levels n
  WHERE n.stage_id = l.stage_id AND n.sequence_order > l.sequence_order AND n.is_active
  ORDER BY n.sequence_order LIMIT 1
)
WHERE l.next_level_id IS NULL AND l.is_terminal = FALSE
  AND EXISTS (
    SELECT 1 FROM public.academic_levels n
    WHERE n.stage_id = l.stage_id AND n.sequence_order > l.sequence_order AND n.is_active
  );

-- ── Section occupancy (current enrollments) ────────────────
CREATE OR REPLACE VIEW public.section_enrollment_counts
WITH (security_invoker = true) AS
SELECT cs.id AS class_section_id,
       cs.capacity,
       COUNT(se.id) FILTER (WHERE se.is_current AND se.enrollment_status IN ('pending','active')) AS enrolled
FROM public.class_sections cs
LEFT JOIN public.student_enrollments se ON se.class_section_id = cs.id
GROUP BY cs.id, cs.capacity;
GRANT SELECT ON public.section_enrollment_counts TO authenticated;

-- ── assign_student_enrollment ──────────────────────────────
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
