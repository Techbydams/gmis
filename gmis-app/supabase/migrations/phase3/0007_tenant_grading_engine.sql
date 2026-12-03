/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0007 — Phase 3a: configurable grading engine (tenant). Idempotent.
-- Requires 0001, 0003, 0004, 0006.
--
--  * grading_scales / grading_scale_bands / award_classes (distinctions)
--  * assessment_blueprints / assessment_components / assessment_scores
--  * results gains period/scale/blueprint/breakdown columns (legacy text
--    session/semester stay populated → existing screens keep working)
--  * Server-side evaluator: grade_for_score, scores entry + rollup RPC,
--    recompute, student standing (GPA/CGPA/average/award)
--  * Backfill: default scale from the school's grading_system + default
--    "CA 40 + Exam 60" blueprint → identical results for existing schools
--
-- Evaluator rules (mirrored in gmis-app/lib/grading/engine.ts):
--   score in scale units (0..score_max); band = highest band with
--   min_score <= round(score, decimals); below all bands → lowest band.
-- ============================================================

BEGIN;

-- ── A. Tables ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.grading_scales (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  code            VARCHAR(48)  NOT NULL UNIQUE,
  name            VARCHAR(120) NOT NULL,
  scale_type      VARCHAR(16)  NOT NULL DEFAULT 'gpa'
    CHECK (scale_type IN ('gpa','percentage','letter','points','competency','pass_fail')),
  score_max       NUMERIC(6,2) NOT NULL DEFAULT 100 CHECK (score_max > 0),
  point_max       NUMERIC(5,2) CHECK (point_max IS NULL OR point_max > 0),
  pass_mark       NUMERIC(6,2) NOT NULL DEFAULT 40 CHECK (pass_mark >= 0),
  decimals        SMALLINT     NOT NULL DEFAULT 0 CHECK (decimals BETWEEN 0 AND 3),
  show_class_rank BOOLEAN      NOT NULL DEFAULT FALSE,
  language        VARCHAR(8)   NOT NULL DEFAULT 'en',
  is_default      BOOLEAN      NOT NULL DEFAULT FALSE,
  is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT grading_scales_pass_le_max CHECK (pass_mark <= score_max)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_grading_scales_single_default
  ON public.grading_scales (is_default) WHERE is_default;

CREATE TABLE IF NOT EXISTS public.grading_scale_bands (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  scale_id    UUID         NOT NULL REFERENCES public.grading_scales(id) ON DELETE CASCADE,
  label       VARCHAR(48)  NOT NULL,
  min_score   NUMERIC(6,2) NOT NULL CHECK (min_score >= 0),
  max_score   NUMERIC(6,2) NOT NULL,
  grade_point NUMERIC(5,2),
  remark      VARCHAR(120),
  is_pass     BOOLEAN      NOT NULL DEFAULT TRUE,
  sort_order  INT          NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT grading_scale_bands_range CHECK (max_score >= min_score),
  UNIQUE (scale_id, label)
);
CREATE INDEX IF NOT EXISTS idx_grading_scale_bands_lookup ON public.grading_scale_bands (scale_id, min_score DESC);

CREATE TABLE IF NOT EXISTS public.award_classes (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  scale_id    UUID         NOT NULL REFERENCES public.grading_scales(id) ON DELETE CASCADE,
  label       VARCHAR(80)  NOT NULL,
  applies_to  VARCHAR(12)  NOT NULL DEFAULT 'cumulative' CHECK (applies_to IN ('cumulative','period')),
  min_value   NUMERIC(6,2) NOT NULL,
  max_value   NUMERIC(6,2) NOT NULL,
  sort_order  INT          NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT award_classes_range CHECK (max_value >= min_value),
  UNIQUE (scale_id, applies_to, label)
);

CREATE TABLE IF NOT EXISTS public.assessment_blueprints (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  code             VARCHAR(48)  NOT NULL UNIQUE,
  name             VARCHAR(120) NOT NULL,
  stage_id         UUID         REFERENCES public.education_stages(id) ON DELETE SET NULL,
  grading_scale_id UUID         REFERENCES public.grading_scales(id) ON DELETE SET NULL,
  is_default       BOOLEAN      NOT NULL DEFAULT FALSE,
  is_active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_assessment_blueprints_single_default
  ON public.assessment_blueprints (is_default) WHERE is_default;

CREATE TABLE IF NOT EXISTS public.assessment_components (
  id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  blueprint_id   UUID         NOT NULL REFERENCES public.assessment_blueprints(id) ON DELETE CASCADE,
  code           VARCHAR(32)  NOT NULL,
  name           VARCHAR(80)  NOT NULL,
  component_type VARCHAR(16)  NOT NULL DEFAULT 'ca'
    CHECK (component_type IN ('ca','test','exam','assignment','practical','observation')),
  weight         NUMERIC(5,2) NOT NULL CHECK (weight > 0 AND weight <= 100),
  max_score      NUMERIC(6,2) NOT NULL CHECK (max_score > 0),
  sort_order     INT          NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (blueprint_id, code)
);

CREATE TABLE IF NOT EXISTS public.assessment_scores (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id   UUID         NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  course_id    UUID         NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  period_id    UUID         NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  component_id UUID         NOT NULL REFERENCES public.assessment_components(id) ON DELETE CASCADE,
  raw_score    NUMERIC(6,2) CHECK (raw_score IS NULL OR raw_score >= 0),
  max_score    NUMERIC(6,2) NOT NULL,
  comment      VARCHAR(240),
  status       VARCHAR(12)  NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted')),
  entered_by   UUID,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, course_id, period_id, component_id)
);
CREATE INDEX IF NOT EXISTS idx_assessment_scores_course_period ON public.assessment_scores (course_id, period_id);

-- Blueprint weights must total 100 (checked when a blueprint is used and by the studio).
CREATE OR REPLACE FUNCTION public.blueprint_weight_total(p_blueprint_id UUID)
  RETURNS NUMERIC LANGUAGE sql STABLE
  SET search_path = public, pg_catalog
AS $$ SELECT COALESCE(SUM(weight), 0) FROM public.assessment_components WHERE blueprint_id = p_blueprint_id; $$;

-- ── B. Columns on existing tables ───────────────────────────
ALTER TABLE public.education_stages
  ADD COLUMN IF NOT EXISTS default_grading_scale_id UUID REFERENCES public.grading_scales(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS default_blueprint_id     UUID REFERENCES public.assessment_blueprints(id) ON DELETE SET NULL;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS grading_scale_id        UUID REFERENCES public.grading_scales(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assessment_blueprint_id UUID REFERENCES public.assessment_blueprints(id) ON DELETE SET NULL;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS period_id            UUID REFERENCES public.semesters(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS class_section_id     UUID REFERENCES public.class_sections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS grading_scale_id     UUID REFERENCES public.grading_scales(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS blueprint_id         UUID REFERENCES public.assessment_blueprints(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assessment_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS max_possible         NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS grade_remark         VARCHAR(120),
  ADD COLUMN IF NOT EXISTS teacher_remark       VARCHAR(240);
ALTER TABLE public.results ALTER COLUMN grade_point TYPE NUMERIC(6,2);
CREATE INDEX IF NOT EXISTS idx_results_period ON public.results (period_id, course_id);

ALTER TABLE public.grading_system
  ADD COLUMN IF NOT EXISTS scale_id UUID REFERENCES public.grading_scales(id) ON DELETE SET NULL;

ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS enable_rankings BOOLEAN NOT NULL DEFAULT FALSE;

-- updated_at triggers
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['grading_scales','assessment_blueprints','assessment_scores'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS t_%1$s_updated ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER t_%1$s_updated BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at()', t);
  END LOOP;
END $$;

-- ── C. Helpers ──────────────────────────────────────────────

-- Can the caller grade this student in this course?
--   admin · course owner · course allocation without section · allocation
--   for the course + the student's class section
CREATE OR REPLACE FUNCTION public.lecturer_can_grade(p_course_id UUID, p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_lec UUID := public.current_lecturer_id();
BEGIN
  IF public.is_active_admin() THEN RETURN TRUE; END IF;
  IF v_lec IS NULL OR p_course_id IS NULL THEN RETURN FALSE; END IF;
  IF EXISTS (SELECT 1 FROM public.courses c WHERE c.id = p_course_id AND c.lecturer_id = v_lec) THEN RETURN TRUE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.teaching_allocations ta
    WHERE ta.lecturer_id = v_lec AND ta.is_active AND ta.course_id = p_course_id
      AND (
        ta.class_section_id IS NULL
        OR (p_student_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM public.students s
              LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current
              WHERE s.id = p_student_id AND ta.class_section_id IN (s.class_section_id, se.class_section_id)))
      )
  );
END $$;
REVOKE ALL ON FUNCTION public.lecturer_can_grade(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lecturer_can_grade(UUID, UUID) TO authenticated, service_role;

-- Default scale from the school's grading_system (or a 5.0 preset) and a
-- default CA 40 + Exam 60 blueprint, created once.
CREATE OR REPLACE FUNCTION public.ensure_default_grading()
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_scale UUID;
  v_bp    UUID;
  v_max_gp NUMERIC;
BEGIN
  SELECT id INTO v_scale FROM public.grading_scales WHERE is_default LIMIT 1;
  IF v_scale IS NULL THEN
    SELECT MAX(grade_point) INTO v_max_gp FROM public.grading_system;
    INSERT INTO public.grading_scales (code, name, scale_type, score_max, point_max, pass_mark, decimals, is_default)
    VALUES ('school_default', 'School grading scale', 'gpa', 100, COALESCE(NULLIF(v_max_gp, 0), 5),
            COALESCE((SELECT MIN(min_score) FROM public.grading_system WHERE grade_point > 0), 40), 0, TRUE)
    ON CONFLICT (code) DO UPDATE SET is_default = TRUE
    RETURNING id INTO v_scale;

    IF EXISTS (SELECT 1 FROM public.grading_system) THEN
      INSERT INTO public.grading_scale_bands (scale_id, label, min_score, max_score, grade_point, remark, is_pass, sort_order)
      SELECT v_scale, g.grade, g.min_score, g.max_score, g.grade_point, g.remark,
             g.grade_point > 0, ROW_NUMBER() OVER (ORDER BY g.min_score DESC)
      FROM public.grading_system g
      ON CONFLICT (scale_id, label) DO NOTHING;
      UPDATE public.grading_system SET scale_id = v_scale WHERE scale_id IS NULL;
    ELSE
      INSERT INTO public.grading_scale_bands (scale_id, label, min_score, max_score, grade_point, remark, is_pass, sort_order) VALUES
        (v_scale, 'A', 70, 100, 5, 'Excellent', TRUE, 1), (v_scale, 'B', 60, 69, 4, 'Very good', TRUE, 2),
        (v_scale, 'C', 50, 59, 3, 'Good', TRUE, 3),        (v_scale, 'D', 45, 49, 2, 'Fair', TRUE, 4),
        (v_scale, 'E', 40, 44, 1, 'Pass', TRUE, 5),         (v_scale, 'F', 0, 39, 0, 'Fail', FALSE, 6)
      ON CONFLICT (scale_id, label) DO NOTHING;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.assessment_blueprints WHERE is_default) THEN
    INSERT INTO public.assessment_blueprints (code, name, grading_scale_id, is_default)
    VALUES ('ca40_exam60', 'Continuous assessment 40 + Exam 60', v_scale, TRUE)
    ON CONFLICT (code) DO UPDATE SET is_default = TRUE
    RETURNING id INTO v_bp;
    INSERT INTO public.assessment_components (blueprint_id, code, name, component_type, weight, max_score, sort_order) VALUES
      (v_bp, 'ca',   'Continuous assessment', 'ca',   40, 40, 1),
      (v_bp, 'exam', 'Examination',           'exam', 60, 60, 2)
    ON CONFLICT (blueprint_id, code) DO NOTHING;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.ensure_default_grading() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_default_grading() TO service_role;

-- course → stage default → institution default
CREATE OR REPLACE FUNCTION public.resolve_grading_scale(p_course_id UUID)
  RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT COALESCE(
    (SELECT c.grading_scale_id FROM public.courses c WHERE c.id = p_course_id),
    (SELECT st.default_grading_scale_id FROM public.courses c JOIN public.education_stages st ON st.id = c.stage_id WHERE c.id = p_course_id),
    (SELECT bp.grading_scale_id FROM public.courses c JOIN public.assessment_blueprints bp ON bp.id = c.assessment_blueprint_id WHERE c.id = p_course_id),
    (SELECT id FROM public.grading_scales WHERE is_default LIMIT 1)
  );
$$;
REVOKE ALL ON FUNCTION public.resolve_grading_scale(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_grading_scale(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.resolve_blueprint(p_course_id UUID)
  RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT COALESCE(
    (SELECT c.assessment_blueprint_id FROM public.courses c WHERE c.id = p_course_id),
    (SELECT st.default_blueprint_id FROM public.courses c JOIN public.education_stages st ON st.id = c.stage_id WHERE c.id = p_course_id),
    (SELECT id FROM public.assessment_blueprints WHERE is_default LIMIT 1)
  );
$$;
REVOKE ALL ON FUNCTION public.resolve_blueprint(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_blueprint(UUID) TO authenticated, service_role;

-- Evaluator (pure lookup)
CREATE OR REPLACE FUNCTION public.grade_for_score(p_scale_id UUID, p_score NUMERIC)
  RETURNS TABLE(score NUMERIC, label TEXT, grade_point NUMERIC, remark TEXT, is_pass BOOLEAN)
  LANGUAGE plpgsql STABLE
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_scale RECORD;
  v_score NUMERIC;
BEGIN
  SELECT gs.score_max, gs.decimals, gs.pass_mark INTO v_scale FROM public.grading_scales gs WHERE gs.id = p_scale_id;
  IF NOT FOUND THEN RETURN; END IF;
  v_score := round(LEAST(GREATEST(COALESCE(p_score, 0), 0), v_scale.score_max), v_scale.decimals);
  RETURN QUERY
  SELECT v_score, b.label::TEXT, b.grade_point, b.remark::TEXT, b.is_pass
  FROM public.grading_scale_bands b
  WHERE b.scale_id = p_scale_id
  ORDER BY (b.min_score <= v_score) DESC, CASE WHEN b.min_score <= v_score THEN b.min_score END DESC NULLS LAST, b.min_score ASC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN QUERY SELECT v_score, '—'::TEXT, NULL::NUMERIC, NULL::TEXT, (v_score >= v_scale.pass_mark);
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.grade_for_score(UUID, NUMERIC) TO authenticated, service_role;

-- ── D. Rollup (internal) ────────────────────────────────────
CREATE OR REPLACE FUNCTION public._rollup_result(
  p_student_id UUID, p_course_id UUID, p_period_id UUID, p_actor UUID, p_finalize BOOLEAN
)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_scale_id   UUID := public.resolve_grading_scale(p_course_id);
  v_bp_id      UUID := public.resolve_blueprint(p_course_id);
  v_scale      RECORD;
  v_pct        NUMERIC := 0;
  v_exam_pct   NUMERIC := 0;
  v_complete   BOOLEAN := TRUE;
  v_breakdown  JSONB := '{}'::jsonb;
  v_comp       RECORD;
  v_raw        NUMERIC;
  v_w          NUMERIC;
  v_total      NUMERIC;
  v_exam       NUMERIC;
  v_grade      RECORD;
  v_session    TEXT;
  v_semester   TEXT;
  v_section    UUID;
  v_lecturer   UUID;
BEGIN
  SELECT gs.score_max, gs.decimals INTO v_scale FROM public.grading_scales gs WHERE gs.id = v_scale_id;
  SELECT a.name, s.name INTO v_session, v_semester
  FROM public.semesters s JOIN public.academic_sessions a ON a.id = s.session_id WHERE s.id = p_period_id;

  FOR v_comp IN
    SELECT c.id, c.code, c.weight, c.max_score, c.component_type
    FROM public.assessment_components c WHERE c.blueprint_id = v_bp_id ORDER BY c.sort_order
  LOOP
    SELECT sc.raw_score INTO v_raw FROM public.assessment_scores sc
    WHERE sc.student_id = p_student_id AND sc.course_id = p_course_id AND sc.period_id = p_period_id AND sc.component_id = v_comp.id;
    IF v_raw IS NULL THEN v_complete := FALSE; END IF;
    v_w := (LEAST(GREATEST(COALESCE(v_raw, 0), 0), v_comp.max_score) / v_comp.max_score) * v_comp.weight;
    v_pct := v_pct + v_w;
    IF v_comp.component_type = 'exam' THEN v_exam_pct := v_exam_pct + v_w; END IF;
    v_breakdown := v_breakdown || jsonb_build_object(v_comp.code, jsonb_build_object(
      'raw', v_raw, 'max', v_comp.max_score, 'weight', v_comp.weight,
      'weighted', round(v_w / 100 * v_scale.score_max, 4)));
  END LOOP;

  v_total := round(v_pct / 100 * v_scale.score_max, v_scale.decimals);
  v_exam  := round(v_exam_pct / 100 * v_scale.score_max, v_scale.decimals);
  SELECT * INTO v_grade FROM public.grade_for_score(v_scale_id, v_total);

  SELECT COALESCE(se.class_section_id, s.class_section_id) INTO v_section
  FROM public.students s LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current
  WHERE s.id = p_student_id LIMIT 1;
  SELECT lecturer_id INTO v_lecturer FROM public.courses WHERE id = p_course_id;

  INSERT INTO public.results (
    student_id, course_id, lecturer_id, uploaded_by, session, semester,
    ca_score, exam_score, grade, grade_point, remark,
    period_id, class_section_id, grading_scale_id, blueprint_id,
    assessment_breakdown, max_possible, grade_remark,
    is_submitted, submitted_at, is_locked, published
  ) VALUES (
    p_student_id, p_course_id, v_lecturer, public.current_lecturer_id(), v_session, v_semester,
    v_total - v_exam, v_exam, v_grade.label,
    v_grade.grade_point, CASE WHEN NOT v_complete THEN 'incomplete' WHEN v_grade.is_pass THEN 'pass' ELSE 'fail' END,
    p_period_id, v_section, v_scale_id, v_bp_id,
    v_breakdown, v_scale.score_max, v_grade.remark,
    p_finalize, CASE WHEN p_finalize THEN NOW() END, p_finalize, FALSE
  )
  ON CONFLICT (student_id, course_id, session, semester) DO UPDATE SET
    ca_score             = EXCLUDED.ca_score,
    exam_score           = EXCLUDED.exam_score,
    grade                = EXCLUDED.grade,
    grade_point          = EXCLUDED.grade_point,
    remark               = EXCLUDED.remark,
    period_id            = EXCLUDED.period_id,
    class_section_id     = COALESCE(EXCLUDED.class_section_id, public.results.class_section_id),
    grading_scale_id     = EXCLUDED.grading_scale_id,
    blueprint_id         = EXCLUDED.blueprint_id,
    assessment_breakdown = EXCLUDED.assessment_breakdown,
    max_possible         = EXCLUDED.max_possible,
    grade_remark         = EXCLUDED.grade_remark,
    uploaded_by          = COALESCE(EXCLUDED.uploaded_by, public.results.uploaded_by),
    is_submitted         = public.results.is_submitted OR EXCLUDED.is_submitted,
    submitted_at         = COALESCE(public.results.submitted_at, EXCLUDED.submitted_at),
    is_locked            = public.results.is_locked OR EXCLUDED.is_locked;

  RETURN jsonb_build_object('student_id', p_student_id, 'score', v_total, 'grade', v_grade.label,
    'grade_point', v_grade.grade_point, 'is_pass', v_grade.is_pass, 'complete', v_complete);
END $$;
REVOKE ALL ON FUNCTION public._rollup_result(UUID, UUID, UUID, UUID, BOOLEAN) FROM PUBLIC;

-- ── E. Public RPCs ──────────────────────────────────────────

-- Teacher/admin score entry. p_rows: [{student_id, component_id, raw_score|null, comment?}]
CREATE OR REPLACE FUNCTION public.submit_assessment_scores(
  p_course_id UUID, p_period_id UUID, p_rows JSONB, p_finalize BOOLEAN DEFAULT FALSE
)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid      UUID := auth.uid();
  v_admin    BOOLEAN := public.is_active_admin();
  v_bp_id    UUID;
  v_row      JSONB;
  v_student  UUID;
  v_comp     RECORD;
  v_raw      NUMERIC;
  v_students UUID[] := ARRAY[]::UUID[];
  v_out      JSONB := '[]'::jsonb;
  v_sess     TEXT;
  v_sem      TEXT;
  v_locked   BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' THEN RAISE EXCEPTION 'p_rows must be an array' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(p_rows) > 2000 THEN RAISE EXCEPTION 'Too many rows in one request' USING ERRCODE = '22023'; END IF;
  SELECT a.name, s.name INTO v_sess, v_sem FROM public.semesters s JOIN public.academic_sessions a ON a.id = s.session_id WHERE s.id = p_period_id;
  IF v_sess IS NULL THEN RAISE EXCEPTION 'Period not found' USING ERRCODE = 'P0002'; END IF;

  PERFORM public.ensure_default_grading();
  v_bp_id := public.resolve_blueprint(p_course_id);
  IF public.blueprint_weight_total(v_bp_id) <> 100 THEN
    RAISE EXCEPTION 'The assessment blueprint weights must add up to 100' USING ERRCODE = '22023';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_student := NULLIF(v_row->>'student_id', '')::UUID;
    IF NOT public.lecturer_can_grade(p_course_id, v_student) THEN
      RAISE EXCEPTION 'You are not allowed to grade this student in this course' USING ERRCODE = '42501';
    END IF;
    SELECT c.id, c.max_score INTO v_comp FROM public.assessment_components c
    WHERE c.id = NULLIF(v_row->>'component_id', '')::UUID AND c.blueprint_id = v_bp_id;
    IF v_comp.id IS NULL THEN RAISE EXCEPTION 'Component does not belong to this course''s blueprint' USING ERRCODE = '22023'; END IF;

    SELECT r.is_locked OR r.published INTO v_locked FROM public.results r
    WHERE r.student_id = v_student AND r.course_id = p_course_id AND r.session = v_sess AND r.semester = v_sem;
    IF COALESCE(v_locked, FALSE) AND NOT v_admin THEN
      RAISE EXCEPTION 'Results for this student are already submitted or published' USING ERRCODE = '42501';
    END IF;

    v_raw := NULLIF(v_row->>'raw_score', '')::NUMERIC;
    IF v_raw IS NOT NULL AND (v_raw < 0 OR v_raw > v_comp.max_score) THEN
      RAISE EXCEPTION 'Score % is outside 0–% for this component', v_raw, v_comp.max_score USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.assessment_scores (student_id, course_id, period_id, component_id, raw_score, max_score, comment, status, entered_by)
    VALUES (v_student, p_course_id, p_period_id, v_comp.id, v_raw, v_comp.max_score,
            NULLIF(trim(COALESCE(v_row->>'comment', '')), ''), CASE WHEN p_finalize THEN 'submitted' ELSE 'draft' END, v_uid)
    ON CONFLICT (student_id, course_id, period_id, component_id) DO UPDATE SET
      raw_score = EXCLUDED.raw_score, max_score = EXCLUDED.max_score, comment = EXCLUDED.comment,
      status = EXCLUDED.status, entered_by = EXCLUDED.entered_by;

    IF NOT v_student = ANY(v_students) THEN v_students := array_append(v_students, v_student); END IF;
  END LOOP;

  FOREACH v_student IN ARRAY v_students LOOP
    v_out := v_out || jsonb_build_array(public._rollup_result(v_student, p_course_id, p_period_id, v_uid, p_finalize));
  END LOOP;

  RETURN jsonb_build_object('success', TRUE, 'results', v_out);
END $$;
REVOKE ALL ON FUNCTION public.submit_assessment_scores(UUID, UUID, JSONB, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_assessment_scores(UUID, UUID, JSONB, BOOLEAN) TO authenticated, service_role;

-- Admin: recompute every result of a course/period (after scale or blueprint edits).
CREATE OR REPLACE FUNCTION public.recompute_results(p_course_id UUID, p_period_id UUID)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_student UUID;
  v_n INT := 0;
BEGIN
  IF NOT public.is_active_admin() AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Only active administrators can recompute results' USING ERRCODE = '42501';
  END IF;
  FOR v_student IN
    SELECT DISTINCT student_id FROM public.assessment_scores WHERE course_id = p_course_id AND period_id = p_period_id
  LOOP
    PERFORM public._rollup_result(v_student, p_course_id, p_period_id, auth.uid(), FALSE);
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('success', TRUE, 'recomputed', v_n);
END $$;
REVOKE ALL ON FUNCTION public.recompute_results(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.recompute_results(UUID, UUID) TO authenticated, service_role;

-- GPA / CGPA / average / distinction from PUBLISHED results.
CREATE OR REPLACE FUNCTION public.get_student_standing(p_student_id UUID, p_period_id UUID DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_scale_id UUID;
  v_scale    RECORD;
  v_cgpa     NUMERIC;
  v_gpa      NUMERIC;
  v_avg      NUMERIC;
  v_units    NUMERIC;
  v_value_c  NUMERIC;
  v_value_p  NUMERIC;
BEGIN
  IF NOT (public.is_active_admin() OR public.is_own_student(p_student_id) OR public.is_ward_student(p_student_id)
          OR public.lecturer_teaches_student(p_student_id)) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_scale_id FROM public.grading_scales WHERE is_default LIMIT 1;
  SELECT * INTO v_scale FROM public.grading_scales WHERE id = v_scale_id;

  -- Cumulative
  SELECT CASE WHEN SUM(COALESCE(c.credit_units,0)) FILTER (WHERE r.grade_point IS NOT NULL) > 0
              THEN SUM(r.grade_point * COALESCE(c.credit_units,0)) / SUM(COALESCE(c.credit_units,0)) FILTER (WHERE r.grade_point IS NOT NULL)
              ELSE AVG(r.grade_point) END,
         SUM(COALESCE(c.credit_units,0))
  INTO v_cgpa, v_units
  FROM public.results r JOIN public.courses c ON c.id = r.course_id
  WHERE r.student_id = p_student_id AND r.published;

  -- Period
  IF p_period_id IS NOT NULL THEN
    SELECT CASE WHEN SUM(COALESCE(c.credit_units,0)) FILTER (WHERE r.grade_point IS NOT NULL) > 0
                THEN SUM(r.grade_point * COALESCE(c.credit_units,0)) / SUM(COALESCE(c.credit_units,0)) FILTER (WHERE r.grade_point IS NOT NULL)
                ELSE AVG(r.grade_point) END,
           AVG(r.score)
    INTO v_gpa, v_avg
    FROM public.results r JOIN public.courses c ON c.id = r.course_id
    WHERE r.student_id = p_student_id AND r.published AND r.period_id = p_period_id;
  END IF;

  v_value_c := CASE WHEN v_scale.point_max IS NOT NULL THEN v_cgpa END;
  v_value_p := COALESCE(v_avg, NULL);

  RETURN jsonb_build_object(
    'cgpa',            round(v_cgpa, 2),
    'gpa',             round(v_gpa, 2),
    'average',         round(v_avg, 2),
    'total_units',     v_units,
    'point_max',       v_scale.point_max,
    'score_max',       v_scale.score_max,
    'scale_type',      v_scale.scale_type,
    'award_cumulative', (SELECT ac.label FROM public.award_classes ac
                         WHERE ac.scale_id = v_scale_id AND ac.applies_to = 'cumulative'
                           AND v_value_c BETWEEN ac.min_value AND ac.max_value
                         ORDER BY ac.min_value DESC LIMIT 1),
    'award_period',    (SELECT ac.label FROM public.award_classes ac
                         WHERE ac.scale_id = v_scale_id AND ac.applies_to = 'period'
                           AND v_value_p BETWEEN ac.min_value AND ac.max_value
                         ORDER BY ac.min_value DESC LIMIT 1)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_student_standing(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_student_standing(UUID, UUID) TO authenticated, service_role;

-- Grading config visible to every signed-in user (rankings switch + default scale).
CREATE OR REPLACE FUNCTION public.get_grading_config()
  RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT jsonb_build_object(
    'enable_rankings', COALESCE((SELECT enable_rankings FROM public.org_settings LIMIT 1), FALSE),
    'default_scale_id', (SELECT id FROM public.grading_scales WHERE is_default LIMIT 1),
    'default_blueprint_id', (SELECT id FROM public.assessment_blueprints WHERE is_default LIMIT 1)
  );
$$;
REVOKE ALL ON FUNCTION public.get_grading_config() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_grading_config() TO authenticated, service_role;

-- Admin: switch class rankings on/off institution-wide.
CREATE OR REPLACE FUNCTION public.set_enable_rankings(p_enabled BOOLEAN)
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NOT public.is_active_admin() THEN RAISE EXCEPTION 'Only active administrators' USING ERRCODE = '42501'; END IF;
  UPDATE public.org_settings SET enable_rankings = COALESCE(p_enabled, FALSE);
END $$;
REVOKE ALL ON FUNCTION public.set_enable_rankings(BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_enable_rankings(BOOLEAN) TO authenticated, service_role;

-- Admin / service: upsert a scale (+bands, awards) and/or blueprint (+components)
-- by code, optionally as institution default and/or for given stage keys.
-- p_payload: { scale?: {code,name,scale_type,score_max,point_max,pass_mark,decimals,show_class_rank,language,bands:[{label,min_score,max_score,grade_point,remark,is_pass}]},
--              awards?: [{label,applies_to,min_value,max_value}],
--              blueprint?: {code,name,components:[{code,name,component_type,weight,max_score}]},
--              make_default?: bool, stage_keys?: [text] }
CREATE OR REPLACE FUNCTION public.seed_grading_preset(p_payload JSONB)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_scale_id UUID;
  v_bp_id    UUID;
  v_item     JSONB;
  v_i        INT := 0;
  v_default  BOOLEAN := COALESCE((p_payload->>'make_default')::BOOLEAN, FALSE);
  v_s        JSONB := p_payload->'scale';
  v_b        JSONB := p_payload->'blueprint';
BEGIN
  IF NOT public.is_active_admin() AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Only active administrators can configure grading' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(v_s) = 'object' THEN
    IF v_default THEN UPDATE public.grading_scales SET is_default = FALSE WHERE is_default AND code <> v_s->>'code'; END IF;
    INSERT INTO public.grading_scales (code, name, scale_type, score_max, point_max, pass_mark, decimals, show_class_rank, language, is_default)
    VALUES (trim(v_s->>'code'), trim(v_s->>'name'), COALESCE(v_s->>'scale_type', 'gpa'),
            COALESCE((v_s->>'score_max')::NUMERIC, 100), NULLIF(v_s->>'point_max', '')::NUMERIC,
            COALESCE((v_s->>'pass_mark')::NUMERIC, 40), COALESCE((v_s->>'decimals')::SMALLINT, 0),
            COALESCE((v_s->>'show_class_rank')::BOOLEAN, FALSE), COALESCE(v_s->>'language', 'en'), v_default)
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name, scale_type = EXCLUDED.scale_type, score_max = EXCLUDED.score_max,
      point_max = EXCLUDED.point_max, pass_mark = EXCLUDED.pass_mark, decimals = EXCLUDED.decimals,
      show_class_rank = EXCLUDED.show_class_rank, language = EXCLUDED.language,
      is_default = public.grading_scales.is_default OR EXCLUDED.is_default
    RETURNING id INTO v_scale_id;

    IF jsonb_typeof(v_s->'bands') = 'array' THEN
      DELETE FROM public.grading_scale_bands WHERE scale_id = v_scale_id;
      FOR v_item IN SELECT value FROM jsonb_array_elements(v_s->'bands') LOOP
        v_i := v_i + 1;
        INSERT INTO public.grading_scale_bands (scale_id, label, min_score, max_score, grade_point, remark, is_pass, sort_order)
        VALUES (v_scale_id, trim(v_item->>'label'), (v_item->>'min_score')::NUMERIC, (v_item->>'max_score')::NUMERIC,
                NULLIF(v_item->>'grade_point', '')::NUMERIC, v_item->>'remark',
                COALESCE((v_item->>'is_pass')::BOOLEAN, TRUE), v_i);
      END LOOP;
    END IF;

    IF jsonb_typeof(p_payload->'awards') = 'array' THEN
      DELETE FROM public.award_classes WHERE scale_id = v_scale_id;
      v_i := 0;
      FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload->'awards') LOOP
        v_i := v_i + 1;
        INSERT INTO public.award_classes (scale_id, label, applies_to, min_value, max_value, sort_order)
        VALUES (v_scale_id, trim(v_item->>'label'), COALESCE(v_item->>'applies_to', 'cumulative'),
                (v_item->>'min_value')::NUMERIC, (v_item->>'max_value')::NUMERIC, v_i);
      END LOOP;
    END IF;
  END IF;

  IF jsonb_typeof(v_b) = 'object' THEN
    IF v_default THEN UPDATE public.assessment_blueprints SET is_default = FALSE WHERE is_default AND code <> v_b->>'code'; END IF;
    INSERT INTO public.assessment_blueprints (code, name, grading_scale_id, is_default)
    VALUES (trim(v_b->>'code'), trim(v_b->>'name'), v_scale_id, v_default)
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      grading_scale_id = COALESCE(EXCLUDED.grading_scale_id, public.assessment_blueprints.grading_scale_id),
      is_default = public.assessment_blueprints.is_default OR EXCLUDED.is_default
    RETURNING id INTO v_bp_id;
    IF jsonb_typeof(v_b->'components') = 'array' THEN
      DELETE FROM public.assessment_components WHERE blueprint_id = v_bp_id;
      v_i := 0;
      FOR v_item IN SELECT value FROM jsonb_array_elements(v_b->'components') LOOP
        v_i := v_i + 1;
        INSERT INTO public.assessment_components (blueprint_id, code, name, component_type, weight, max_score, sort_order)
        VALUES (v_bp_id, trim(v_item->>'code'), trim(v_item->>'name'), COALESCE(v_item->>'component_type', 'ca'),
                (v_item->>'weight')::NUMERIC, (v_item->>'max_score')::NUMERIC, v_i);
      END LOOP;
      IF public.blueprint_weight_total(v_bp_id) <> 100 THEN
        RAISE EXCEPTION 'Component weights must add up to 100 (got %)', public.blueprint_weight_total(v_bp_id) USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  IF jsonb_typeof(p_payload->'stage_keys') = 'array' THEN
    UPDATE public.education_stages SET
      default_grading_scale_id = COALESCE(v_scale_id, default_grading_scale_id),
      default_blueprint_id     = COALESCE(v_bp_id, default_blueprint_id)
    WHERE stage_key IN (SELECT jsonb_array_elements_text(p_payload->'stage_keys'));
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'scale_id', v_scale_id, 'blueprint_id', v_bp_id);
END $$;
REVOKE ALL ON FUNCTION public.seed_grading_preset(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.seed_grading_preset(JSONB) TO authenticated, service_role;

-- ── F. RLS ──────────────────────────────────────────────────
ALTER TABLE public.grading_scales        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grading_scale_bands   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.award_classes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_blueprints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_scores     ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['grading_scales','grading_scale_bands','award_classes','assessment_blueprints','assessment_components'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS auth_read_%1$s ON public.%1$I', t);
    EXECUTE format('DROP POLICY IF EXISTS admin_manage_%1$s ON public.%1$I', t);
    EXECUTE format('CREATE POLICY auth_read_%1$s ON public.%1$I FOR SELECT TO authenticated USING (TRUE)', t);
    EXECUTE format('CREATE POLICY admin_manage_%1$s ON public.%1$I FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin())', t);
    EXECUTE format('REVOKE ALL ON public.%1$I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%1$I TO authenticated', t);
  END LOOP;
END $$;

-- Scores: read-only through RLS; all writes go through submit_assessment_scores.
DROP POLICY IF EXISTS read_assessment_scores ON public.assessment_scores;
CREATE POLICY read_assessment_scores ON public.assessment_scores
  FOR SELECT TO authenticated
  USING (
    public.lecturer_can_grade(course_id, student_id)
    OR (
      (public.is_own_student(student_id) OR public.is_ward_student(student_id))
      AND EXISTS (SELECT 1 FROM public.results r
                  WHERE r.student_id = assessment_scores.student_id AND r.course_id = assessment_scores.course_id
                    AND r.period_id = assessment_scores.period_id AND r.published)
    )
  );
REVOKE ALL ON public.assessment_scores FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.assessment_scores FROM authenticated;
GRANT SELECT ON public.assessment_scores TO authenticated;

-- ── G. Backfill defaults for existing schools ───────────────
SELECT public.ensure_default_grading();

COMMIT;
