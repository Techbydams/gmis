/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0008 — Phase 3b: report cards & rule-based progression (tenant). Idempotent.
-- Requires 0001, 0003, 0004, 0006, 0007.
--
--  * report_cards / report_card_items: per-term snapshot for a class section
--    (subject breakdown, totals, average, attendance, comments, traits,
--    distinction, optional position — only when the scale shows ranks AND
--    the institution has rankings switched on)
--  * generate / publish / comment RPCs (class teacher or admin)
--  * student_progression_rules + immutable student_progression_logs
--  * preview_promotions / commit_promotions (admin)
-- ============================================================

BEGIN;

-- ── Helpers ─────────────────────────────────────────────────
-- Class teacher = homeroom teacher or an allocation with a class-teacher role.
CREATE OR REPLACE FUNCTION public.is_class_teacher_of(p_section_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT public.current_lecturer_id() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.class_sections cs WHERE cs.id = p_section_id AND cs.homeroom_teacher_id = public.current_lecturer_id())
    OR EXISTS (SELECT 1 FROM public.teaching_allocations ta
               WHERE ta.class_section_id = p_section_id AND ta.lecturer_id = public.current_lecturer_id()
                 AND ta.is_active AND ta.allocation_role IN ('class_teacher','homeroom'))
  );
$$;
REVOKE ALL ON FUNCTION public.is_class_teacher_of(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_class_teacher_of(UUID) TO authenticated, service_role;

-- Current roster of a section (current enrollment, falling back to students.class_section_id).
CREATE OR REPLACE FUNCTION public.section_roster(p_section_id UUID)
  RETURNS TABLE(student_id UUID) LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT se.student_id FROM public.student_enrollments se
  WHERE se.class_section_id = p_section_id AND se.is_current AND se.enrollment_status IN ('pending','active')
  UNION
  SELECT s.id FROM public.students s
  WHERE s.class_section_id = p_section_id AND s.status = 'active'
    AND NOT EXISTS (SELECT 1 FROM public.student_enrollments se2
                    JOIN public.class_sections cs2 ON cs2.id = p_section_id
                    WHERE se2.student_id = s.id AND se2.is_current AND se2.academic_session_id = cs2.academic_session_id
                      AND se2.class_section_id IS DISTINCT FROM p_section_id);
$$;
REVOKE ALL ON FUNCTION public.section_roster(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.section_roster(UUID) TO service_role;

-- ── Report cards ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.report_cards (
  id                    UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id            UUID         NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  period_id             UUID         NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  class_section_id      UUID         REFERENCES public.class_sections(id) ON DELETE SET NULL,
  grading_scale_id      UUID         REFERENCES public.grading_scales(id) ON DELETE SET NULL,
  subjects_count        INT          NOT NULL DEFAULT 0,
  total_score           NUMERIC(8,2),
  average               NUMERIC(6,2),
  gpa                   NUMERIC(5,2),
  position              INT,
  class_size            INT,
  attendance_present    INT,
  attendance_total      INT,
  class_teacher_comment VARCHAR(600),
  head_comment          VARCHAR(600),
  traits                JSONB        NOT NULL DEFAULT '{}'::jsonb,
  award_label           VARCHAR(80),
  promotion_status      VARCHAR(16)  CHECK (promotion_status IS NULL OR promotion_status IN ('promoted','repeated','probation','conditional','transferred','graduated','withdrawn')),
  next_term_begins      DATE,
  status                VARCHAR(12)  NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  generated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  published_at          TIMESTAMPTZ,
  published_by          UUID,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, period_id)
);
CREATE INDEX IF NOT EXISTS idx_report_cards_section_period ON public.report_cards (class_section_id, period_id);

CREATE TABLE IF NOT EXISTS public.report_card_items (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  report_card_id   UUID         NOT NULL REFERENCES public.report_cards(id) ON DELETE CASCADE,
  course_id        UUID         REFERENCES public.courses(id) ON DELETE SET NULL,
  course_code      VARCHAR(40),
  course_name      VARCHAR(160) NOT NULL,
  credit_units     NUMERIC(5,2),
  components       JSONB        NOT NULL DEFAULT '{}'::jsonb,
  score            NUMERIC(6,2),
  max_possible     NUMERIC(6,2),
  grade            VARCHAR(48),
  grade_point      NUMERIC(6,2),
  grade_remark     VARCHAR(120),
  is_pass          BOOLEAN,
  subject_position INT,
  teacher_remark   VARCHAR(240),
  sort_order       INT          NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_report_card_items_card ON public.report_card_items (report_card_id, sort_order);

DROP TRIGGER IF EXISTS t_report_cards_updated ON public.report_cards;
CREATE TRIGGER t_report_cards_updated BEFORE UPDATE ON public.report_cards FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Generate (or regenerate drafts) for a class section and period.
CREATE OR REPLACE FUNCTION public.generate_report_cards(p_section_id UUID, p_period_id UUID)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_scale_id   UUID := (SELECT id FROM public.grading_scales WHERE is_default LIMIT 1);
  v_show_rank  BOOLEAN;
  v_start      DATE;
  v_end        DATE;
  v_student    UUID;
  v_card       UUID;
  v_n          INT := 0;
  v_skipped    INT := 0;
BEGIN
  IF NOT (public.is_active_admin() OR public.is_class_teacher_of(p_section_id)) THEN
    RAISE EXCEPTION 'Only administrators or the class teacher can generate report cards' USING ERRCODE = '42501';
  END IF;
  SELECT start_date, end_date INTO v_start, v_end FROM public.semesters WHERE id = p_period_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Period not found' USING ERRCODE = 'P0002'; END IF;

  v_show_rank := COALESCE((SELECT enable_rankings FROM public.org_settings LIMIT 1), FALSE)
             AND COALESCE((SELECT show_class_rank FROM public.grading_scales WHERE id = v_scale_id), FALSE);

  FOR v_student IN SELECT student_id FROM public.section_roster(p_section_id) LOOP
    IF EXISTS (SELECT 1 FROM public.report_cards WHERE student_id = v_student AND period_id = p_period_id AND status = 'published') THEN
      v_skipped := v_skipped + 1; CONTINUE;
    END IF;

    INSERT INTO public.report_cards (student_id, period_id, class_section_id, grading_scale_id, status, generated_at)
    VALUES (v_student, p_period_id, p_section_id, v_scale_id, 'draft', NOW())
    ON CONFLICT (student_id, period_id) DO UPDATE SET
      class_section_id = EXCLUDED.class_section_id, grading_scale_id = EXCLUDED.grading_scale_id, generated_at = NOW()
    RETURNING id INTO v_card;

    DELETE FROM public.report_card_items WHERE report_card_id = v_card;
    INSERT INTO public.report_card_items (report_card_id, course_id, course_code, course_name, credit_units, components,
                                          score, max_possible, grade, grade_point, grade_remark, is_pass, teacher_remark, sort_order)
    SELECT v_card, r.course_id, c.course_code, c.course_name, c.credit_units, r.assessment_breakdown,
           r.score, r.max_possible, r.grade, r.grade_point, r.grade_remark, (r.remark = 'pass'), r.teacher_remark,
           ROW_NUMBER() OVER (ORDER BY c.course_name)
    FROM public.results r JOIN public.courses c ON c.id = r.course_id
    WHERE r.student_id = v_student AND r.period_id = p_period_id;

    UPDATE public.report_cards rc SET
      subjects_count = agg.n,
      total_score    = agg.total,
      average        = agg.avg,
      gpa            = agg.gpa,
      attendance_present = att.present,
      attendance_total   = att.total
    FROM (
      SELECT COUNT(*) AS n, SUM(score) AS total, round(AVG(score), 2) AS avg,
             round(CASE WHEN SUM(COALESCE(credit_units,0)) FILTER (WHERE grade_point IS NOT NULL) > 0
                        THEN SUM(grade_point * COALESCE(credit_units,0)) / SUM(COALESCE(credit_units,0)) FILTER (WHERE grade_point IS NOT NULL)
                        ELSE AVG(grade_point) END, 2) AS gpa
      FROM public.report_card_items WHERE report_card_id = v_card
    ) agg,
    (
      SELECT COUNT(*) FILTER (WHERE a.status IN ('present','late')) AS present, COUNT(*) AS total
      FROM public.attendance_records a
      WHERE a.student_id = v_student
        AND (v_start IS NULL OR a.class_date >= v_start) AND (v_end IS NULL OR a.class_date <= v_end)
    ) att
    WHERE rc.id = v_card;

    UPDATE public.report_cards rc SET award_label = (
      SELECT ac.label FROM public.award_classes ac
      WHERE ac.scale_id = v_scale_id AND ac.applies_to = 'period' AND rc.average BETWEEN ac.min_value AND ac.max_value
      ORDER BY ac.min_value DESC LIMIT 1)
    WHERE rc.id = v_card;
    v_n := v_n + 1;
  END LOOP;

  -- Positions (competition ranking 1,2,2,4) only when enabled; otherwise cleared.
  UPDATE public.report_cards rc SET position = NULL, class_size = NULL
  WHERE rc.class_section_id = p_section_id AND rc.period_id = p_period_id AND rc.status = 'draft';
  UPDATE public.report_card_items i SET subject_position = NULL
  FROM public.report_cards rc WHERE rc.id = i.report_card_id AND rc.class_section_id = p_section_id AND rc.period_id = p_period_id AND rc.status = 'draft';

  IF v_show_rank THEN
    UPDATE public.report_cards rc SET position = rk.pos, class_size = rk.cnt
    FROM (
      SELECT id, RANK() OVER (ORDER BY average DESC NULLS LAST) AS pos, COUNT(*) OVER () AS cnt
      FROM public.report_cards WHERE class_section_id = p_section_id AND period_id = p_period_id AND average IS NOT NULL
    ) rk
    WHERE rc.id = rk.id AND rc.status = 'draft';

    UPDATE public.report_card_items i SET subject_position = rk.pos
    FROM (
      SELECT i2.id, RANK() OVER (PARTITION BY i2.course_id ORDER BY i2.score DESC NULLS LAST) AS pos
      FROM public.report_card_items i2 JOIN public.report_cards rc2 ON rc2.id = i2.report_card_id
      WHERE rc2.class_section_id = p_section_id AND rc2.period_id = p_period_id AND i2.score IS NOT NULL
    ) rk, public.report_cards rc
    WHERE i.id = rk.id AND rc.id = i.report_card_id AND rc.status = 'draft';
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'generated', v_n, 'skipped_published', v_skipped, 'ranked', v_show_rank);
END $$;
REVOKE ALL ON FUNCTION public.generate_report_cards(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.generate_report_cards(UUID, UUID) TO authenticated, service_role;

-- Comments / traits / next-term date. Class teacher: own comment + traits on drafts.
-- Admin: everything incl. head's comment, on drafts.
CREATE OR REPLACE FUNCTION public.update_report_card(
  p_card_id UUID, p_class_teacher_comment TEXT DEFAULT NULL, p_head_comment TEXT DEFAULT NULL,
  p_traits JSONB DEFAULT NULL, p_next_term_begins DATE DEFAULT NULL
)
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_card  RECORD;
  v_admin BOOLEAN := public.is_active_admin();
BEGIN
  SELECT id, class_section_id, status INTO v_card FROM public.report_cards WHERE id = p_card_id FOR UPDATE;
  IF v_card.id IS NULL THEN RAISE EXCEPTION 'Report card not found' USING ERRCODE = 'P0002'; END IF;
  IF v_card.status <> 'draft' THEN RAISE EXCEPTION 'Published report cards are read-only' USING ERRCODE = '42501'; END IF;
  IF NOT (v_admin OR public.is_class_teacher_of(v_card.class_section_id)) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_head_comment IS NOT NULL AND NOT v_admin THEN
    RAISE EXCEPTION 'Only administrators can write the head''s comment' USING ERRCODE = '42501';
  END IF;
  IF p_traits IS NOT NULL AND jsonb_typeof(p_traits) <> 'object' THEN
    RAISE EXCEPTION 'traits must be an object' USING ERRCODE = '22023';
  END IF;
  UPDATE public.report_cards SET
    class_teacher_comment = COALESCE(NULLIF(left(trim(p_class_teacher_comment), 600), ''), class_teacher_comment),
    head_comment          = COALESCE(NULLIF(left(trim(p_head_comment), 600), ''), head_comment),
    traits                = COALESCE(p_traits, traits),
    next_term_begins      = COALESCE(p_next_term_begins, next_term_begins)
  WHERE id = p_card_id;
END $$;
REVOKE ALL ON FUNCTION public.update_report_card(UUID, TEXT, TEXT, JSONB, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_report_card(UUID, TEXT, TEXT, JSONB, DATE) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.publish_report_cards(p_section_id UUID, p_period_id UUID, p_publish BOOLEAN DEFAULT TRUE)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_n INT;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only administrators can publish report cards' USING ERRCODE = '42501';
  END IF;
  UPDATE public.report_cards SET
    status = CASE WHEN p_publish THEN 'published' ELSE 'draft' END,
    published_at = CASE WHEN p_publish THEN NOW() END,
    published_by = CASE WHEN p_publish THEN auth.uid() END
  WHERE class_section_id = p_section_id AND period_id = p_period_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('success', TRUE, 'updated', v_n);
END $$;
REVOKE ALL ON FUNCTION public.publish_report_cards(UUID, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.publish_report_cards(UUID, UUID, BOOLEAN) TO authenticated, service_role;

ALTER TABLE public.report_cards      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_card_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS read_report_cards ON public.report_cards;
CREATE POLICY read_report_cards ON public.report_cards FOR SELECT TO authenticated
  USING (
    public.is_active_admin()
    OR public.is_teacher_for_section(class_section_id)
    OR (status = 'published' AND (public.is_own_student(student_id) OR public.is_ward_student(student_id)))
  );
DROP POLICY IF EXISTS admin_manage_report_cards ON public.report_cards;
CREATE POLICY admin_manage_report_cards ON public.report_cards FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS read_report_card_items ON public.report_card_items;
CREATE POLICY read_report_card_items ON public.report_card_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.report_cards rc WHERE rc.id = report_card_items.report_card_id));  -- inherits report_cards RLS
DROP POLICY IF EXISTS admin_manage_report_card_items ON public.report_card_items;
CREATE POLICY admin_manage_report_card_items ON public.report_card_items FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

REVOKE ALL ON public.report_cards, public.report_card_items FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.report_cards, public.report_card_items TO authenticated;

-- ── Progression ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.student_progression_rules (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name             VARCHAR(120) NOT NULL,
  stage_id         UUID         REFERENCES public.education_stages(id) ON DELETE CASCADE,
  level_id         UUID         REFERENCES public.academic_levels(id) ON DELETE CASCADE,
  basis            VARCHAR(12)  NOT NULL DEFAULT 'average' CHECK (basis IN ('average','gpa','cgpa')),
  min_value        NUMERIC(6,2) NOT NULL DEFAULT 0,
  max_failed_units INT          CHECK (max_failed_units IS NULL OR max_failed_units >= 0),
  outcome_on_fail  VARCHAR(16)  NOT NULL DEFAULT 'repeated' CHECK (outcome_on_fail IN ('repeated','probation','conditional')),
  probation_min    NUMERIC(6,2),
  is_active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.student_progression_logs (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id       UUID         NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  from_session_id  UUID         REFERENCES public.academic_sessions(id) ON DELETE SET NULL,
  to_session_id    UUID         REFERENCES public.academic_sessions(id) ON DELETE SET NULL,
  from_level_id    UUID         REFERENCES public.academic_levels(id) ON DELETE SET NULL,
  to_level_id      UUID         REFERENCES public.academic_levels(id) ON DELETE SET NULL,
  from_section_id  UUID         REFERENCES public.class_sections(id) ON DELETE SET NULL,
  to_section_id    UUID         REFERENCES public.class_sections(id) ON DELETE SET NULL,
  outcome          VARCHAR(16)  NOT NULL CHECK (outcome IN ('promoted','repeated','probation','conditional','transferred','graduated','withdrawn')),
  basis_value      NUMERIC(6,2),
  reason           VARCHAR(400),
  decided_by       UUID,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_progression_logs_student ON public.student_progression_logs (student_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.guard_progression_log_immutable()
  RETURNS TRIGGER LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'Progression logs are append-only' USING ERRCODE = '42501';
END $$;
DROP TRIGGER IF EXISTS trg_progression_log_immutable ON public.student_progression_logs;
CREATE TRIGGER trg_progression_log_immutable BEFORE UPDATE OR DELETE ON public.student_progression_logs
  FOR EACH ROW EXECUTE FUNCTION public.guard_progression_log_immutable();

ALTER TABLE public.student_progression_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_progression_logs  ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS admin_manage_progression_rules ON public.student_progression_rules;
CREATE POLICY admin_manage_progression_rules ON public.student_progression_rules FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS read_progression_logs ON public.student_progression_logs;
CREATE POLICY read_progression_logs ON public.student_progression_logs FOR SELECT TO authenticated
  USING (public.is_active_admin() OR public.is_own_student(student_id) OR public.is_ward_student(student_id));
REVOKE ALL ON public.student_progression_rules, public.student_progression_logs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_progression_rules TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.student_progression_logs FROM authenticated;
GRANT SELECT ON public.student_progression_logs TO authenticated;

-- Session average (published or not, admin view) and failed units per student.
CREATE OR REPLACE FUNCTION public._session_performance(p_student_id UUID, p_session_id UUID)
  RETURNS TABLE(average NUMERIC, gpa NUMERIC, cgpa NUMERIC, failed_units INT, subjects INT)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH sess AS (
    SELECT r.score, r.grade_point, r.remark, COALESCE(c.credit_units, 0) AS units
    FROM public.results r
    JOIN public.semesters s ON s.id = r.period_id
    JOIN public.courses c ON c.id = r.course_id
    WHERE r.student_id = p_student_id AND s.session_id = p_session_id
  ),
  allr AS (
    SELECT r.grade_point, COALESCE(c.credit_units, 0) AS units
    FROM public.results r JOIN public.courses c ON c.id = r.course_id
    WHERE r.student_id = p_student_id AND r.grade_point IS NOT NULL
  )
  SELECT
    round(AVG(score), 2),
    round(CASE WHEN SUM(units) FILTER (WHERE grade_point IS NOT NULL) > 0
               THEN SUM(grade_point * units) / SUM(units) FILTER (WHERE grade_point IS NOT NULL)
               ELSE AVG(grade_point) END, 2),
    (SELECT round(CASE WHEN SUM(units) > 0 THEN SUM(grade_point * units) / SUM(units) ELSE AVG(grade_point) END, 2) FROM allr),
    COALESCE(SUM(CASE WHEN remark = 'fail' THEN GREATEST(units, 1) ELSE 0 END), 0)::INT,
    COUNT(*)::INT
  FROM sess;
$$;
REVOKE ALL ON FUNCTION public._session_performance(UUID, UUID) FROM PUBLIC;

-- Preview outcomes for everyone enrolled in a session (optionally one stage).
-- Target sections: next_class_section_id, else same arm code at the next level in the target session.
CREATE OR REPLACE FUNCTION public.preview_promotions(p_session_id UUID, p_target_session_id UUID DEFAULT NULL, p_stage_id UUID DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_out  JSONB := '[]'::jsonb;
  v_row  RECORD;
  v_perf RECORD;
  v_rule RECORD;
  v_val  NUMERIC;
  v_ok   BOOLEAN;
  v_outcome TEXT;
  v_next_level UUID;
  v_next_section UUID;
  v_terminal BOOLEAN;
BEGIN
  IF NOT public.is_active_admin() THEN RAISE EXCEPTION 'Only administrators' USING ERRCODE = '42501'; END IF;

  FOR v_row IN
    SELECT se.student_id, se.level_id, se.class_section_id, se.stage_id, s.first_name, s.last_name,
           COALESCE(s.admission_number, s.matric_number) AS identifier,
           l.is_terminal, l.next_level_id, cs.section_code, cs.next_class_section_id
    FROM public.student_enrollments se
    JOIN public.students s ON s.id = se.student_id
    LEFT JOIN public.academic_levels l ON l.id = se.level_id
    LEFT JOIN public.class_sections cs ON cs.id = se.class_section_id
    WHERE se.academic_session_id = p_session_id AND se.is_current
      AND se.enrollment_status IN ('pending','active')
      AND (p_stage_id IS NULL OR se.stage_id = p_stage_id)
    ORDER BY l.sequence_order NULLS LAST, cs.section_code, s.last_name, s.first_name
  LOOP
    SELECT * INTO v_perf FROM public._session_performance(v_row.student_id, p_session_id);

    SELECT * INTO v_rule FROM public.student_progression_rules r
    WHERE r.is_active AND (r.level_id = v_row.level_id OR (r.level_id IS NULL AND r.stage_id = v_row.stage_id) OR (r.level_id IS NULL AND r.stage_id IS NULL))
    ORDER BY (r.level_id IS NOT NULL) DESC, (r.stage_id IS NOT NULL) DESC LIMIT 1;

    v_val := CASE COALESCE(v_rule.basis, 'average') WHEN 'gpa' THEN v_perf.gpa WHEN 'cgpa' THEN v_perf.cgpa ELSE v_perf.average END;
    v_ok := v_rule.id IS NULL
            OR ((v_val IS NULL OR v_val >= v_rule.min_value)
                AND (v_rule.max_failed_units IS NULL OR v_perf.failed_units <= v_rule.max_failed_units));
    v_terminal := COALESCE(v_row.is_terminal, FALSE) OR v_row.next_level_id IS NULL;

    IF v_ok THEN
      v_outcome := CASE WHEN v_terminal THEN 'graduated' ELSE 'promoted' END;
    ELSIF v_rule.outcome_on_fail = 'repeated' AND v_rule.probation_min IS NOT NULL AND v_val >= v_rule.probation_min THEN
      v_outcome := 'probation';
    ELSE
      v_outcome := v_rule.outcome_on_fail;
    END IF;

    v_next_level := CASE WHEN v_outcome = 'promoted' THEN v_row.next_level_id
                         WHEN v_outcome IN ('repeated','probation','conditional') THEN v_row.level_id END;
    v_next_section := NULL;
    IF p_target_session_id IS NOT NULL AND v_next_level IS NOT NULL THEN
      SELECT cs.id INTO v_next_section FROM public.class_sections cs
      WHERE cs.academic_session_id = p_target_session_id AND cs.level_id = v_next_level
        AND (cs.id = v_row.next_class_section_id OR lower(cs.section_code) = lower(v_row.section_code))
      ORDER BY (cs.id = v_row.next_class_section_id) DESC LIMIT 1;
    END IF;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'student_id', v_row.student_id, 'name', trim(COALESCE(v_row.first_name,'') || ' ' || COALESCE(v_row.last_name,'')),
      'identifier', v_row.identifier, 'level_id', v_row.level_id, 'section_id', v_row.class_section_id,
      'average', v_perf.average, 'gpa', v_perf.gpa, 'cgpa', v_perf.cgpa, 'failed_units', v_perf.failed_units,
      'subjects', v_perf.subjects, 'rule', v_rule.name, 'basis_value', v_val,
      'suggested_outcome', v_outcome, 'to_level_id', v_next_level, 'to_section_id', v_next_section));
  END LOOP;
  RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION public.preview_promotions(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_promotions(UUID, UUID, UUID) TO authenticated, service_role;

-- Apply decisions: [{student_id, outcome, to_level_id?, to_section_id?, reason?}]
CREATE OR REPLACE FUNCTION public.commit_promotions(p_from_session_id UUID, p_to_session_id UUID, p_decisions JSONB)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_d        JSONB;
  v_student  UUID;
  v_outcome  TEXT;
  v_cur      RECORD;
  v_to_level UUID;
  v_to_sec   UUID;
  v_stage    UUID;
  v_n        INT := 0;
  v_perf     RECORD;
BEGIN
  IF NOT public.is_active_admin() THEN RAISE EXCEPTION 'Only administrators' USING ERRCODE = '42501'; END IF;
  IF p_from_session_id = p_to_session_id THEN RAISE EXCEPTION 'Target session must differ from the current one' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(p_decisions) <> 'array' THEN RAISE EXCEPTION 'p_decisions must be an array' USING ERRCODE = '22023'; END IF;

  FOR v_d IN SELECT value FROM jsonb_array_elements(p_decisions) LOOP
    v_student := (v_d->>'student_id')::UUID;
    v_outcome := v_d->>'outcome';
    IF v_outcome NOT IN ('promoted','repeated','probation','conditional','transferred','graduated','withdrawn') THEN
      RAISE EXCEPTION 'Invalid outcome %', v_outcome USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_cur FROM public.student_enrollments
    WHERE student_id = v_student AND academic_session_id = p_from_session_id AND is_current FOR UPDATE;
    IF v_cur.id IS NULL THEN RAISE EXCEPTION 'Student % has no enrollment in the source session', v_student USING ERRCODE = 'P0002'; END IF;

    v_to_level := COALESCE(NULLIF(v_d->>'to_level_id','')::UUID,
                           CASE WHEN v_outcome = 'promoted' THEN (SELECT next_level_id FROM public.academic_levels WHERE id = v_cur.level_id)
                                WHEN v_outcome IN ('repeated','probation','conditional') THEN v_cur.level_id END);
    v_to_sec := NULLIF(v_d->>'to_section_id','')::UUID;
    IF v_outcome = 'promoted' AND v_to_level IS NULL THEN
      RAISE EXCEPTION 'No next level configured for student %; graduate them or set a target level', v_student USING ERRCODE = '22023';
    END IF;
    IF v_to_sec IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.class_sections WHERE id = v_to_sec AND academic_session_id = p_to_session_id AND level_id = v_to_level) THEN
      RAISE EXCEPTION 'Target section does not match the target session and level' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_perf FROM public._session_performance(v_student, p_from_session_id);

    UPDATE public.student_enrollments SET enrollment_status = CASE
      WHEN v_outcome IN ('probation','conditional') THEN 'promoted'
      WHEN v_outcome = 'repeated' THEN 'repeated' ELSE v_outcome END
    WHERE id = v_cur.id;

    IF v_outcome IN ('graduated','withdrawn') THEN
      UPDATE public.students SET status = v_outcome WHERE id = v_student;
    ELSE
      SELECT stage_id INTO v_stage FROM public.academic_levels WHERE id = v_to_level;
      INSERT INTO public.student_enrollments (student_id, academic_session_id, stage_id, level_id, division_id, programme_id, class_section_id, enrollment_status, is_current)
      VALUES (v_student, p_to_session_id, v_stage, v_to_level, v_cur.division_id, v_cur.programme_id, v_to_sec, 'active', TRUE)
      ON CONFLICT (student_id, academic_session_id) WHERE is_current DO UPDATE SET
        stage_id = EXCLUDED.stage_id, level_id = EXCLUDED.level_id, class_section_id = EXCLUDED.class_section_id, enrollment_status = 'active';
      UPDATE public.students SET stage_id = v_stage, level_id = v_to_level, class_section_id = v_to_sec WHERE id = v_student;
    END IF;

    INSERT INTO public.student_progression_logs (student_id, from_session_id, to_session_id, from_level_id, to_level_id,
      from_section_id, to_section_id, outcome, basis_value, reason, decided_by)
    VALUES (v_student, p_from_session_id, p_to_session_id, v_cur.level_id, v_to_level, v_cur.class_section_id, v_to_sec,
      v_outcome, COALESCE(v_perf.average, v_perf.gpa), NULLIF(left(trim(COALESCE(v_d->>'reason','')), 400), ''), auth.uid());

    UPDATE public.report_cards SET promotion_status = v_outcome
    WHERE student_id = v_student AND period_id IN (SELECT id FROM public.semesters WHERE session_id = p_from_session_id)
      AND status = 'draft';
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('success', TRUE, 'applied', v_n);
END $$;
REVOKE ALL ON FUNCTION public.commit_promotions(UUID, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commit_promotions(UUID, UUID, JSONB) TO authenticated, service_role;

COMMIT;
