/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0014 — University registration operations
-- Applies after 0012. Idempotent and additive.
--
--  * academic_windows: dated windows for course registration, add/drop,
--    suspension, accommodation, exam registration (school-defined).
--  * registration_rules: credit limits, approval need and the fee items
--    that must be paid ("fee clearance"), per level or school-wide.
--  * course_prerequisites, academic_advisers.
--  * student_term_registrations: one record per learner per period
--    (draft → submitted → approved/rejected) with a verification code for
--    the printed course form.
--  * save_course_registration(): the server checks the window, prerequisites,
--    timetable clashes, places left, credit load and fee clearance.
--  * Generic approval chains (add/drop, extra credit, suspension, placement,
--    off-campus…): approval_chains → approval_requests → approval_steps.
--  * get_student_ledger(), get_degree_progress(), verify_course_form().
--  * Opt-in: org_settings.enforce_registration_rules. When on, learners can
--    only change semester_registrations through these RPCs. Off by default,
--    so the existing registration screen keeps working until a school opts in.
-- ============================================================

BEGIN;

ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS enforce_registration_rules BOOLEAN NOT NULL DEFAULT FALSE;

-- Period labels arrive as "First", "first semester", "1st Semester"…
CREATE OR REPLACE FUNCTION public.norm_period(p TEXT)
  RETURNS TEXT LANGUAGE sql IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT NULLIF(regexp_replace(lower(trim(COALESCE(p, ''))), '\s*(semester|term|trimester)$', ''), '');
$$;
GRANT EXECUTE ON FUNCTION public.norm_period(TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_student_id()
  RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT s.id FROM public.students s WHERE auth.uid() IS NOT NULL AND s.supabase_uid = auth.uid() LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.current_student_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_student_id() TO authenticated, service_role;

-- ── Windows ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.academic_windows (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  window_type  VARCHAR(24) NOT NULL CHECK (window_type IN
                 ('course_registration','add_drop','suspension','accommodation','exam_registration','placement','custom')),
  label        VARCHAR(120) NOT NULL,
  session      VARCHAR(32),
  semester     VARCHAR(32),
  levels       TEXT[],                     -- NULL = every level
  opens_at     TIMESTAMPTZ NOT NULL,
  closes_at    TIMESTAMPTZ NOT NULL,
  notes        VARCHAR(500),
  is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT academic_windows_order CHECK (closes_at > opens_at)
);
CREATE INDEX IF NOT EXISTS idx_academic_windows_type ON public.academic_windows(window_type, opens_at);
ALTER TABLE public.academic_windows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS windows_read ON public.academic_windows;
CREATE POLICY windows_read ON public.academic_windows FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS windows_admin ON public.academic_windows;
CREATE POLICY windows_admin ON public.academic_windows FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
REVOKE ALL ON public.academic_windows FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.academic_windows TO authenticated;

-- Window for a type/period/level that is open now (NULL session/semester/levels = any).
CREATE OR REPLACE FUNCTION public.open_window(p_type TEXT, p_session TEXT, p_semester TEXT, p_level TEXT)
  RETURNS public.academic_windows LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT w.* FROM public.academic_windows w
  WHERE w.window_type = p_type AND w.is_active AND NOW() >= w.opens_at AND NOW() < w.closes_at
    AND (w.session IS NULL OR w.session = p_session)
    AND (w.semester IS NULL OR public.norm_period(w.semester) = public.norm_period(p_semester))
    AND (w.levels IS NULL OR cardinality(w.levels) = 0 OR p_level = ANY (w.levels))
  ORDER BY w.closes_at LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.open_window(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_window(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- ── Rules ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.registration_rules (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  level              VARCHAR(16),          -- NULL = school-wide default
  min_credits        INT         NOT NULL DEFAULT 0 CHECK (min_credits >= 0),
  max_credits        INT         NOT NULL DEFAULT 30 CHECK (max_credits > 0),
  max_extra_credits  INT         NOT NULL DEFAULT 6 CHECK (max_extra_credits >= 0),
  requires_approval  BOOLEAN     NOT NULL DEFAULT TRUE,
  clearance_fee_type_ids UUID[]  NOT NULL DEFAULT '{}',
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT registration_rules_range CHECK (max_credits >= min_credits)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_registration_rules_level ON public.registration_rules (COALESCE(level, '*'));
ALTER TABLE public.registration_rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rules_read ON public.registration_rules;
CREATE POLICY rules_read ON public.registration_rules FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS rules_admin ON public.registration_rules;
CREATE POLICY rules_admin ON public.registration_rules FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
REVOKE ALL ON public.registration_rules FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.registration_rules TO authenticated;

CREATE TABLE IF NOT EXISTS public.course_prerequisites (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id              UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  prerequisite_course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  UNIQUE (course_id, prerequisite_course_id),
  CONSTRAINT course_prerequisites_not_self CHECK (course_id <> prerequisite_course_id)
);
ALTER TABLE public.course_prerequisites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS prereq_read ON public.course_prerequisites;
CREATE POLICY prereq_read ON public.course_prerequisites FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS prereq_admin ON public.course_prerequisites;
CREATE POLICY prereq_admin ON public.course_prerequisites FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
REVOKE ALL ON public.course_prerequisites FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_prerequisites TO authenticated;

-- Advisers approve registrations for a department and/or level.
CREATE TABLE IF NOT EXISTS public.academic_advisers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lecturer_id   UUID NOT NULL REFERENCES public.lecturers(id) ON DELETE CASCADE,
  department_id UUID REFERENCES public.departments(id) ON DELETE CASCADE,
  level         VARCHAR(16),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_academic_advisers
  ON public.academic_advisers (lecturer_id, COALESCE(department_id, '00000000-0000-0000-0000-000000000000'::UUID), COALESCE(level, '*'));
ALTER TABLE public.academic_advisers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advisers_read ON public.academic_advisers;
CREATE POLICY advisers_read ON public.academic_advisers FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS advisers_admin ON public.academic_advisers;
CREATE POLICY advisers_admin ON public.academic_advisers FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
REVOKE ALL ON public.academic_advisers FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.academic_advisers TO authenticated;

CREATE OR REPLACE FUNCTION public.is_adviser_of(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.academic_advisers a
    JOIN public.students s ON s.id = p_student_id
    WHERE a.lecturer_id = public.current_lecturer_id()
      AND (a.department_id IS NULL OR a.department_id = s.department_id)
      AND (a.level IS NULL OR a.level = s.level)
  );
$$;
REVOKE ALL ON FUNCTION public.is_adviser_of(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_adviser_of(UUID) TO authenticated, service_role;

-- Advisers read the learners they advise and those learners' course registrations.
DROP POLICY IF EXISTS adviser_read_students ON public.students;
CREATE POLICY adviser_read_students ON public.students FOR SELECT TO authenticated USING (public.is_adviser_of(id));
DROP POLICY IF EXISTS adviser_read_regs ON public.semester_registrations;
CREATE POLICY adviser_read_regs ON public.semester_registrations FOR SELECT TO authenticated USING (public.is_adviser_of(student_id));

-- ── Term registrations ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.student_term_registrations (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id     UUID        NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  session        VARCHAR(32) NOT NULL,
  semester       VARCHAR(32) NOT NULL,
  status         VARCHAR(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected')),
  total_credits  INT         NOT NULL DEFAULT 0,
  submitted_at   TIMESTAMPTZ,
  decided_by     UUID,
  decided_at     TIMESTAMPTZ,
  decision_note  VARCHAR(500),
  form_code      VARCHAR(16) UNIQUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_term_registration
  ON public.student_term_registrations (student_id, session, public.norm_period(semester));
ALTER TABLE public.student_term_registrations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS term_reg_read ON public.student_term_registrations;
CREATE POLICY term_reg_read ON public.student_term_registrations FOR SELECT TO authenticated
  USING (public.is_own_student(student_id) OR public.is_ward_student_with(student_id, 'academics')
         OR public.is_active_admin() OR public.is_adviser_of(student_id));
REVOKE ALL ON public.student_term_registrations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.student_term_registrations TO authenticated;

-- ── Guard: when a school opts in, learners change courses only via RPCs ──
CREATE OR REPLACE FUNCTION public.guard_semester_registrations()
  RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF current_setting('gmis.registration_rpc', TRUE) = 'on' OR auth.uid() IS NULL OR public.is_active_admin() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF COALESCE((SELECT o.enforce_registration_rules FROM public.org_settings o LIMIT 1), FALSE) THEN
    RAISE EXCEPTION 'registration_rules: use course registration to change your courses' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS t_guard_semester_registrations ON public.semester_registrations;
CREATE TRIGGER t_guard_semester_registrations
  BEFORE INSERT OR UPDATE OR DELETE ON public.semester_registrations
  FOR EACH ROW EXECUTE FUNCTION public.guard_semester_registrations();

-- ── Fee clearance ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.rule_for_student(p_student_id UUID)
  RETURNS public.registration_rules LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT r.* FROM public.registration_rules r
  JOIN public.students s ON s.id = p_student_id
  WHERE r.level = s.level OR r.level IS NULL
  ORDER BY (r.level IS NULL) LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.rule_for_student(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rule_for_student(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fee_clearance(p_student_id UUID, p_session TEXT)
  RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH req AS (
    SELECT unnest(COALESCE((public.rule_for_student(p_student_id)).clearance_fee_type_ids, '{}'::UUID[])) AS fee_type_id
  ), items AS (
    SELECT req.fee_type_id, ft.name,
           EXISTS (SELECT 1 FROM public.student_payments p
                   WHERE p.student_id = p_student_id AND p.status = 'success' AND p.fee_type_id = req.fee_type_id
                     AND (p.session IS NULL OR p_session IS NULL OR p.session = p_session)) AS paid
    FROM req LEFT JOIN public.fee_types ft ON ft.id = req.fee_type_id
  )
  SELECT jsonb_build_object(
    'cleared', COALESCE(bool_and(paid), TRUE),
    'items', COALESCE(jsonb_agg(jsonb_build_object('fee_type_id', fee_type_id, 'name', name, 'paid', paid)) FILTER (WHERE fee_type_id IS NOT NULL), '[]'::JSONB)
  ) FROM items;
$$;
REVOKE ALL ON FUNCTION public.fee_clearance(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fee_clearance(UUID, TEXT) TO authenticated, service_role;

-- Passed = a result with a positive grade point or a "pass" remark.
CREATE OR REPLACE FUNCTION public.student_passed_course(p_student_id UUID, p_course_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM public.results r
                 WHERE r.student_id = p_student_id AND r.course_id = p_course_id
                   AND (COALESCE(r.grade_point, 0) > 0 OR r.remark = 'pass'));
$$;
REVOKE ALL ON FUNCTION public.student_passed_course(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_passed_course(UUID, UUID) TO authenticated, service_role;

-- ── Registration context for the learner's wizard ───────────
CREATE OR REPLACE FUNCTION public.get_registration_context(p_session TEXT, p_semester TEXT)
  RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_sid  UUID := public.current_student_id();
  v_s    RECORD;
  v_rule public.registration_rules;
  v_win  public.academic_windows;
  v_add  public.academic_windows;
  v_term RECORD;
  v_extra INT := 0;
BEGIN
  IF v_sid IS NULL THEN RAISE EXCEPTION 'Only learners can open course registration' USING ERRCODE = '42501'; END IF;
  SELECT id, level, department_id, programme_id, status INTO v_s FROM public.students WHERE id = v_sid;
  v_rule := public.rule_for_student(v_sid);
  v_win  := public.open_window('course_registration', p_session, p_semester, v_s.level);
  v_add  := public.open_window('add_drop', p_session, p_semester, v_s.level);
  SELECT * INTO v_term FROM public.student_term_registrations t
   WHERE t.student_id = v_sid AND t.session = p_session AND public.norm_period(t.semester) = public.norm_period(p_semester);
  SELECT COALESCE(SUM((r.payload->>'extra_credits')::INT), 0) INTO v_extra FROM public.approval_requests r
   WHERE r.student_id = v_sid AND r.request_type = 'extra_credit' AND r.status = 'approved'
     AND r.payload->>'session' = p_session AND public.norm_period(r.payload->>'semester') = public.norm_period(p_semester);

  RETURN jsonb_build_object(
    'student', jsonb_build_object('id', v_sid, 'level', v_s.level, 'status', v_s.status),
    'window', CASE WHEN v_win.id IS NULL THEN NULL ELSE jsonb_build_object('label', v_win.label, 'closes_at', v_win.closes_at) END,
    'add_drop_window', CASE WHEN v_add.id IS NULL THEN NULL ELSE jsonb_build_object('label', v_add.label, 'closes_at', v_add.closes_at) END,
    'next_window', (SELECT jsonb_build_object('label', w.label, 'opens_at', w.opens_at) FROM public.academic_windows w
                    WHERE w.window_type = 'course_registration' AND w.is_active AND w.opens_at > NOW()
                      AND (w.session IS NULL OR w.session = p_session) ORDER BY w.opens_at LIMIT 1),
    'rules', jsonb_build_object(
      'min_credits', COALESCE(v_rule.min_credits, 0),
      'max_credits', COALESCE(v_rule.max_credits, 30) + LEAST(v_extra, COALESCE(v_rule.max_extra_credits, 0)),
      'base_max_credits', COALESCE(v_rule.max_credits, 30),
      'requires_approval', COALESCE(v_rule.requires_approval, TRUE)),
    'fee_clearance', public.fee_clearance(v_sid, p_session),
    'registration', CASE WHEN v_term.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_term.id, 'status', v_term.status, 'total_credits', v_term.total_credits,
      'decision_note', v_term.decision_note, 'form_code', v_term.form_code, 'submitted_at', v_term.submitted_at) END,
    'selected', COALESCE((SELECT jsonb_agg(sr.course_id) FROM public.semester_registrations sr
                 WHERE sr.student_id = v_sid AND sr.session = p_session
                   AND public.norm_period(sr.semester) = public.norm_period(p_semester) AND sr.status = 'registered'), '[]'::JSONB),
    'courses', COALESCE((
      SELECT jsonb_agg(c ORDER BY (c->>'in_programme')::BOOLEAN DESC, c->>'code') FROM (
        SELECT jsonb_build_object(
          'id', co.id, 'code', co.course_code, 'name', co.course_name, 'credits', co.credit_units,
          'level', co.level, 'semester', co.semester, 'is_elective', COALESCE(co.is_elective, FALSE),
          'in_programme', (pc.course_id IS NOT NULL OR co.department_id = v_s.department_id OR COALESCE(co.is_general, FALSE)
                           OR EXISTS (SELECT 1 FROM public.course_departments cd WHERE cd.course_id = co.id AND cd.department_id = v_s.department_id)),
          'compulsory', COALESCE(pc.is_compulsory, FALSE),
          'carry_over', (co.level IS NOT NULL AND v_s.level IS NOT NULL AND co.level < v_s.level),
          'passed', public.student_passed_course(v_sid, co.id),
          'prereq_missing', COALESCE((SELECT jsonb_agg(p.course_code) FROM public.course_prerequisites cp
                              JOIN public.courses p ON p.id = cp.prerequisite_course_id
                              WHERE cp.course_id = co.id AND NOT public.student_passed_course(v_sid, cp.prerequisite_course_id)), '[]'::JSONB),
          'places_left', CASE WHEN co.max_students IS NULL THEN NULL ELSE co.max_students - (
                           SELECT count(*) FROM public.semester_registrations x WHERE x.course_id = co.id AND x.session = p_session
                             AND public.norm_period(x.semester) = public.norm_period(p_semester) AND x.status = 'registered' AND x.student_id <> v_sid) END,
          'slots', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', t.day_of_week, 'start', t.start_time, 'end', t.end_time, 'venue', t.venue))
                     FROM public.timetable t WHERE t.course_id = co.id
                       AND (t.session IS NULL OR t.session = p_session)
                       AND (t.semester IS NULL OR public.norm_period(t.semester) = public.norm_period(p_semester))), '[]'::JSONB)
        ) AS c
        FROM public.courses co
        LEFT JOIN public.programme_curricula pc ON pc.course_id = co.id AND pc.programme_id = v_s.programme_id
        WHERE co.is_active IS NOT FALSE
          AND (co.semester IS NULL OR public.norm_period(co.semester) = public.norm_period(p_semester))
        LIMIT 600
      ) q), '[]'::JSONB)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_registration_context(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_registration_context(TEXT, TEXT) TO authenticated, service_role;

-- Shared validator: returns a list of problems for a proposed course set ([] = fine).
CREATE OR REPLACE FUNCTION public.check_course_set(p_student_id UUID, p_session TEXT, p_semester TEXT, p_course_ids UUID[])
  RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_problems JSONB := '[]'::JSONB;
  r RECORD;
BEGIN
  -- unknown / inactive courses
  FOR r IN SELECT x AS id FROM unnest(p_course_ids) x
           WHERE NOT EXISTS (SELECT 1 FROM public.courses c WHERE c.id = x AND c.is_active IS NOT FALSE) LOOP
    v_problems := v_problems || jsonb_build_object('course_id', r.id, 'code', 'unknown_course', 'message', 'Course is not available');
  END LOOP;
  -- already passed
  FOR r IN SELECT c.id, c.course_code FROM public.courses c WHERE c.id = ANY (p_course_ids)
           AND public.student_passed_course(p_student_id, c.id) LOOP
    v_problems := v_problems || jsonb_build_object('course_id', r.id, 'code', 'already_passed', 'message', r.course_code || ' is already passed');
  END LOOP;
  -- prerequisites
  FOR r IN SELECT c.id, c.course_code, p.course_code AS pre FROM public.course_prerequisites cp
           JOIN public.courses c ON c.id = cp.course_id JOIN public.courses p ON p.id = cp.prerequisite_course_id
           WHERE cp.course_id = ANY (p_course_ids) AND NOT public.student_passed_course(p_student_id, cp.prerequisite_course_id) LOOP
    v_problems := v_problems || jsonb_build_object('course_id', r.id, 'code', 'prerequisite', 'message', r.course_code || ' needs ' || r.pre || ' first');
  END LOOP;
  -- places
  FOR r IN SELECT c.id, c.course_code FROM public.courses c WHERE c.id = ANY (p_course_ids) AND c.max_students IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.semester_registrations me WHERE me.student_id = p_student_id AND me.course_id = c.id
                           AND me.session = p_session AND public.norm_period(me.semester) = public.norm_period(p_semester) AND me.status = 'registered')
           AND (SELECT count(*) FROM public.semester_registrations x WHERE x.course_id = c.id AND x.session = p_session
                AND public.norm_period(x.semester) = public.norm_period(p_semester) AND x.status = 'registered') >= c.max_students LOOP
    v_problems := v_problems || jsonb_build_object('course_id', r.id, 'code', 'full', 'message', r.course_code || ' has no places left');
  END LOOP;
  -- timetable clashes between chosen courses
  FOR r IN SELECT DISTINCT a.course_id, ca.course_code AS a_code, cb.course_code AS b_code
           FROM public.timetable a JOIN public.timetable b
             ON a.day_of_week = b.day_of_week AND a.course_id < b.course_id
            AND a.start_time < b.end_time AND b.start_time < a.end_time
           JOIN public.courses ca ON ca.id = a.course_id JOIN public.courses cb ON cb.id = b.course_id
           WHERE a.course_id = ANY (p_course_ids) AND b.course_id = ANY (p_course_ids)
             AND (a.session IS NULL OR a.session = p_session) AND (b.session IS NULL OR b.session = p_session)
             AND (a.semester IS NULL OR public.norm_period(a.semester) = public.norm_period(p_semester))
             AND (b.semester IS NULL OR public.norm_period(b.semester) = public.norm_period(p_semester)) LOOP
    v_problems := v_problems || jsonb_build_object('course_id', r.course_id, 'code', 'clash', 'message', r.a_code || ' clashes with ' || r.b_code);
  END LOOP;
  RETURN v_problems;
END $$;
REVOKE ALL ON FUNCTION public.check_course_set(UUID, TEXT, TEXT, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_course_set(UUID, TEXT, TEXT, UUID[]) TO authenticated, service_role;

-- Replace the learner's selection for a period (and optionally submit it).
CREATE OR REPLACE FUNCTION public.save_course_registration(p_session TEXT, p_semester TEXT, p_course_ids UUID[], p_submit BOOLEAN DEFAULT FALSE)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_sid      UUID := public.current_student_id();
  v_ctx      JSONB;
  v_ids      UUID[] := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_course_ids, '{}')) x);
  v_problems JSONB;
  v_credits  INT;
  v_tid      UUID;
  v_tstatus  TEXT;
  v_status   TEXT;
  v_code     TEXT;
BEGIN
  IF v_sid IS NULL OR NOT public.is_own_active_student(v_sid) THEN
    RAISE EXCEPTION 'Only active learners can register courses' USING ERRCODE = '42501';
  END IF;
  PERFORM public.enforce_rate_limit('course_registration', auth.uid()::TEXT, 60, 3600);
  IF trim(COALESCE(p_session, '')) = '' OR public.norm_period(p_semester) IS NULL THEN
    RAISE EXCEPTION 'Session and semester are required' USING ERRCODE = '22023';
  END IF;
  v_ctx := public.get_registration_context(p_session, p_semester);
  IF v_ctx->'window' IS NULL OR v_ctx->'window' = 'null'::JSONB THEN
    RAISE EXCEPTION 'window_closed: course registration is not open' USING ERRCODE = '22023';
  END IF;

  SELECT t.id, t.status INTO v_tid, v_tstatus FROM public.student_term_registrations t
   WHERE t.student_id = v_sid AND t.session = p_session AND public.norm_period(t.semester) = public.norm_period(p_semester) FOR UPDATE;
  IF v_tstatus IN ('submitted', 'approved') THEN
    RAISE EXCEPTION 'locked: this registration was already submitted; use an add/drop request' USING ERRCODE = '22023';
  END IF;

  v_problems := public.check_course_set(v_sid, p_session, p_semester, v_ids);
  IF jsonb_array_length(v_problems) > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'problems', v_problems);
  END IF;
  SELECT COALESCE(SUM(credit_units), 0) INTO v_credits FROM public.courses WHERE id = ANY (v_ids);
  IF v_credits > (v_ctx->'rules'->>'max_credits')::INT THEN
    RETURN jsonb_build_object('ok', FALSE, 'problems', jsonb_build_array(jsonb_build_object('code', 'over_limit',
      'message', format('%s credits is over your limit of %s. Ask for extra credits.', v_credits, v_ctx->'rules'->>'max_credits'))));
  END IF;
  IF p_submit THEN
    IF v_credits < (v_ctx->'rules'->>'min_credits')::INT THEN
      RETURN jsonb_build_object('ok', FALSE, 'problems', jsonb_build_array(jsonb_build_object('code', 'under_limit',
        'message', format('Register at least %s credits (you have %s).', v_ctx->'rules'->>'min_credits', v_credits))));
    END IF;
    IF NOT (v_ctx->'fee_clearance'->>'cleared')::BOOLEAN THEN
      RETURN jsonb_build_object('ok', FALSE, 'problems', jsonb_build_array(jsonb_build_object('code', 'fees',
        'message', 'Pay the required fees before submitting')));
    END IF;
  END IF;

  PERFORM set_config('gmis.registration_rpc', 'on', TRUE);
  DELETE FROM public.semester_registrations sr
   WHERE sr.student_id = v_sid AND sr.session = p_session AND public.norm_period(sr.semester) = public.norm_period(p_semester)
     AND sr.status = 'registered' AND NOT (sr.course_id = ANY (v_ids));
  INSERT INTO public.semester_registrations (student_id, course_id, session, semester, status)
  SELECT v_sid, x, p_session, p_semester, 'registered' FROM unnest(v_ids) x
  ON CONFLICT (student_id, course_id, session, semester) DO UPDATE SET status = 'registered';
  PERFORM set_config('gmis.registration_rpc', 'off', TRUE);

  v_status := CASE WHEN NOT p_submit THEN 'draft'
                   WHEN (v_ctx->'rules'->>'requires_approval')::BOOLEAN THEN 'submitted' ELSE 'approved' END;
  v_code := CASE WHEN v_status = 'approved' THEN upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 10)) END;
  IF v_tid IS NULL THEN
    INSERT INTO public.student_term_registrations (student_id, session, semester, status, total_credits, submitted_at, form_code, decided_at)
    VALUES (v_sid, p_session, p_semester, v_status, v_credits, CASE WHEN p_submit THEN NOW() END, v_code,
            CASE WHEN v_status = 'approved' THEN NOW() END)
    RETURNING id INTO v_tid;
  ELSE
    UPDATE public.student_term_registrations
    SET status = v_status, total_credits = v_credits, updated_at = NOW(),
        submitted_at = CASE WHEN p_submit THEN NOW() ELSE submitted_at END,
        form_code = COALESCE(v_code, form_code), decision_note = NULL,
        decided_at = CASE WHEN v_status = 'approved' THEN NOW() ELSE NULL END
    WHERE id = v_tid;
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_tid, 'status', v_status, 'total_credits', v_credits);
END $$;
REVOKE ALL ON FUNCTION public.save_course_registration(TEXT, TEXT, UUID[], BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_course_registration(TEXT, TEXT, UUID[], BOOLEAN) TO authenticated, service_role;

-- Adviser or admin decides a submitted registration.
CREATE OR REPLACE FUNCTION public.decide_term_registration(p_id UUID, p_approve BOOLEAN, p_note TEXT DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_t RECORD; v_status TEXT := CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END;
BEGIN
  SELECT * INTO v_t FROM public.student_term_registrations WHERE id = p_id FOR UPDATE;
  IF v_t.id IS NULL OR NOT (public.is_active_admin() OR public.is_adviser_of(v_t.student_id)) THEN
    RAISE EXCEPTION 'Not allowed to decide this registration' USING ERRCODE = '42501';
  END IF;
  IF v_t.status <> 'submitted' THEN RAISE EXCEPTION 'Only submitted registrations can be decided' USING ERRCODE = '22023'; END IF;
  IF NOT p_approve AND length(trim(COALESCE(p_note, ''))) = 0 THEN
    RAISE EXCEPTION 'Give a reason when returning a registration' USING ERRCODE = '22023';
  END IF;
  UPDATE public.student_term_registrations
  SET status = v_status, decided_by = auth.uid(), decided_at = NOW(), updated_at = NOW(),
      decision_note = NULLIF(left(trim(COALESCE(p_note, '')), 500), ''),
      form_code = CASE WHEN p_approve THEN COALESCE(form_code, upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 10))) ELSE form_code END
  WHERE id = p_id;
  INSERT INTO public.notifications (user_id, title, message, type)
  SELECT s.supabase_uid, CASE WHEN p_approve THEN 'Registration approved' ELSE 'Registration returned' END,
         CASE WHEN p_approve THEN 'Your course registration was approved. You can print your course form.'
              ELSE 'Your course registration was returned: ' || left(trim(p_note), 200) END, 'info'
  FROM public.students s WHERE s.id = v_t.student_id AND s.supabase_uid IS NOT NULL;
  RETURN jsonb_build_object('id', p_id, 'status', v_status);
END $$;
REVOKE ALL ON FUNCTION public.decide_term_registration(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_term_registration(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- Public check of a printed course form (QR code). Minimal, masked output.
CREATE OR REPLACE FUNCTION public.verify_course_form(p_code TEXT)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v RECORD; v_id TEXT;
BEGIN
  PERFORM public.enforce_rate_limit('verify_course_form', public.request_client_ip(), 30, 3600);
  SELECT t.*, s.first_name, s.last_name, COALESCE(s.matric_number, s.admission_number) AS ident INTO v
  FROM public.student_term_registrations t JOIN public.students s ON s.id = t.student_id
  WHERE t.form_code = upper(trim(COALESCE(p_code, ''))) AND t.status = 'approved';
  IF v.id IS NULL THEN RETURN jsonb_build_object('valid', FALSE); END IF;
  v_id := CASE WHEN length(COALESCE(v.ident, '')) > 4 THEN repeat('•', length(v.ident) - 4) || right(v.ident, 4) ELSE '••••' END;
  RETURN jsonb_build_object('valid', TRUE, 'session', v.session, 'semester', v.semester, 'total_credits', v.total_credits,
    'approved_at', v.decided_at, 'learner', left(COALESCE(v.first_name, ''), 1) || '. ' || COALESCE(v.last_name, ''), 'identifier', v_id,
    'courses', (SELECT jsonb_agg(c.course_code ORDER BY c.course_code) FROM public.semester_registrations sr
                JOIN public.courses c ON c.id = sr.course_id
                WHERE sr.student_id = v.student_id AND sr.session = v.session
                  AND public.norm_period(sr.semester) = public.norm_period(v.semester) AND sr.status = 'registered'));
END $$;
REVOKE ALL ON FUNCTION public.verify_course_form(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_course_form(TEXT) TO anon, authenticated, service_role;

-- ── Approval chains ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.approval_chains (
  request_type VARCHAR(24) PRIMARY KEY CHECK (request_type IN
                 ('add_drop','extra_credit','suspension','placement','off_campus','other')),
  label        VARCHAR(80) NOT NULL,
  steps        JSONB       NOT NULL,       -- [{"label":"Adviser","approver":"adviser"}, {"label":"Registrar","approver":"admin"}]
  needs_document BOOLEAN   NOT NULL DEFAULT FALSE,
  window_type  VARCHAR(24),                -- request only while this window is open (NULL = any time)
  is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
  CONSTRAINT approval_chains_steps CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 1 AND 6)
);
ALTER TABLE public.approval_chains ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chains_read ON public.approval_chains;
CREATE POLICY chains_read ON public.approval_chains FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS chains_admin ON public.approval_chains;
CREATE POLICY chains_admin ON public.approval_chains FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
REVOKE ALL ON public.approval_chains FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.approval_chains TO authenticated;

INSERT INTO public.approval_chains (request_type, label, steps, needs_document, window_type) VALUES
  ('add_drop',     'Add or drop courses',  '[{"label":"Adviser","approver":"adviser"},{"label":"Registry","approver":"admin"}]', FALSE, 'add_drop'),
  ('extra_credit', 'Extra credit load',    '[{"label":"Adviser","approver":"adviser"},{"label":"Head of department","approver":"admin"}]', FALSE, NULL),
  ('suspension',   'Suspend studies',      '[{"label":"Adviser","approver":"adviser"},{"label":"Head of department","approver":"admin"},{"label":"Dean","approver":"admin"},{"label":"Registrar","approver":"admin"}]', TRUE, NULL),
  ('placement',    'Industrial placement / internship', '[{"label":"Placement coordinator","approver":"admin"}]', TRUE, NULL),
  ('off_campus',   'Live off campus',      '[{"label":"Student affairs","approver":"admin"}]', FALSE, NULL),
  ('other',        'Other request',        '[{"label":"Registry","approver":"admin"}]', FALSE, NULL)
ON CONFLICT (request_type) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.approval_requests (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type   VARCHAR(24) NOT NULL REFERENCES public.approval_chains(request_type),
  student_id     UUID        NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  payload        JSONB       NOT NULL DEFAULT '{}',
  reason         VARCHAR(1000) NOT NULL,
  attachment_path TEXT,
  status         VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
  current_step   INT         NOT NULL DEFAULT 1,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_approval_requests_open ON public.approval_requests(status, request_type) WHERE status = 'pending';
CREATE TABLE IF NOT EXISTS public.approval_steps (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  UUID        NOT NULL REFERENCES public.approval_requests(id) ON DELETE CASCADE,
  step_no     INT         NOT NULL,
  label       VARCHAR(80) NOT NULL,
  approver    VARCHAR(12) NOT NULL CHECK (approver IN ('adviser','admin')),
  decision    VARCHAR(10) CHECK (decision IN ('approved','rejected')),
  decided_by  UUID,
  note        VARCHAR(500),
  decided_at  TIMESTAMPTZ,
  UNIQUE (request_id, step_no)
);
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_steps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS approval_requests_read ON public.approval_requests;
CREATE POLICY approval_requests_read ON public.approval_requests FOR SELECT TO authenticated
  USING (public.is_own_student(student_id) OR public.is_ward_student_with(student_id, 'academics')
         OR public.is_active_admin() OR public.is_adviser_of(student_id));
DROP POLICY IF EXISTS approval_steps_read ON public.approval_steps;
CREATE POLICY approval_steps_read ON public.approval_steps FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.approval_requests r WHERE r.id = request_id AND (
           public.is_own_student(r.student_id) OR public.is_ward_student_with(r.student_id, 'academics')
           OR public.is_active_admin() OR public.is_adviser_of(r.student_id))));
REVOKE ALL ON public.approval_requests, public.approval_steps FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.approval_requests, public.approval_steps TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_approval_request(p_type TEXT, p_reason TEXT, p_payload JSONB DEFAULT '{}', p_attachment_path TEXT DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_sid   UUID := public.current_student_id();
  v_chain public.approval_chains;
  v_id    UUID;
  v_level TEXT;
  v_step  JSONB;
  v_i     INT := 0;
BEGIN
  IF v_sid IS NULL OR NOT public.is_own_active_student(v_sid) THEN
    RAISE EXCEPTION 'Only active learners can make requests' USING ERRCODE = '42501';
  END IF;
  PERFORM public.enforce_rate_limit('approval_request', auth.uid()::TEXT, 20, 86400);
  SELECT * INTO v_chain FROM public.approval_chains WHERE request_type = p_type AND is_active;
  IF v_chain.request_type IS NULL THEN RAISE EXCEPTION 'This request type is not available' USING ERRCODE = '22023'; END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 10 THEN RAISE EXCEPTION 'Explain the request in a sentence or two' USING ERRCODE = '22023'; END IF;
  IF v_chain.needs_document AND p_attachment_path IS NULL THEN
    RAISE EXCEPTION 'This request needs a supporting document' USING ERRCODE = '22023';
  END IF;
  IF p_attachment_path IS NOT NULL AND p_attachment_path NOT LIKE v_sid::TEXT || '/%' THEN
    RAISE EXCEPTION 'Upload the document to your own folder' USING ERRCODE = '22023';
  END IF;
  SELECT level INTO v_level FROM public.students WHERE id = v_sid;
  IF v_chain.window_type IS NOT NULL
     AND (public.open_window(v_chain.window_type, p_payload->>'session', p_payload->>'semester', v_level)).id IS NULL THEN
    RAISE EXCEPTION 'window_closed: % requests are not open now', v_chain.label USING ERRCODE = '22023';
  END IF;
  IF p_type = 'extra_credit' AND COALESCE((p_payload->>'extra_credits')::INT, 0) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Say how many extra credits you need' USING ERRCODE = '22023';
  END IF;
  IF p_type = 'add_drop' AND jsonb_array_length(COALESCE(p_payload->'add', '[]')) + jsonb_array_length(COALESCE(p_payload->'drop', '[]')) = 0 THEN
    RAISE EXCEPTION 'Choose at least one course to add or drop' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.approval_requests WHERE student_id = v_sid AND request_type = p_type AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have a pending % request', v_chain.label USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.approval_requests (request_type, student_id, payload, reason, attachment_path)
  VALUES (p_type, v_sid, COALESCE(p_payload, '{}'), left(trim(p_reason), 1000), p_attachment_path) RETURNING id INTO v_id;
  FOR v_step IN SELECT * FROM jsonb_array_elements(v_chain.steps) LOOP
    v_i := v_i + 1;
    INSERT INTO public.approval_steps (request_id, step_no, label, approver)
    VALUES (v_id, v_i, left(COALESCE(v_step->>'label', 'Approver'), 80),
            CASE WHEN v_step->>'approver' = 'adviser' THEN 'adviser' ELSE 'admin' END);
  END LOOP;
  RETURN jsonb_build_object('id', v_id, 'status', 'pending', 'steps', v_i);
END $$;
REVOKE ALL ON FUNCTION public.submit_approval_request(TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_approval_request(TEXT, TEXT, JSONB, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.withdraw_approval_request(p_id UUID)
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  UPDATE public.approval_requests SET status = 'withdrawn', updated_at = NOW()
  WHERE id = p_id AND status = 'pending' AND student_id = public.current_student_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found or already decided' USING ERRCODE = 'P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.withdraw_approval_request(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_approval_request(UUID) TO authenticated, service_role;

-- Decide the current step. Advisers act on adviser steps; admins on any step.
CREATE OR REPLACE FUNCTION public.decide_approval_step(p_request_id UUID, p_approve BOOLEAN, p_note TEXT DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_r    RECORD;
  v_step RECORD;
  v_last INT;
  v_done BOOLEAN := FALSE;
  v_add  UUID[];
  v_drop UUID[];
  v_problems JSONB;
  v_term RECORD;
  v_credits INT;
BEGIN
  SELECT * INTO v_r FROM public.approval_requests WHERE id = p_request_id FOR UPDATE;
  IF v_r.id IS NULL OR v_r.status <> 'pending' THEN RAISE EXCEPTION 'Request not found or already decided' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_step FROM public.approval_steps WHERE request_id = v_r.id AND step_no = v_r.current_step;
  IF NOT (public.is_active_admin() OR (v_step.approver = 'adviser' AND public.is_adviser_of(v_r.student_id))) THEN
    RAISE EXCEPTION 'Not your step to decide' USING ERRCODE = '42501';
  END IF;
  IF NOT p_approve AND length(trim(COALESCE(p_note, ''))) = 0 THEN
    RAISE EXCEPTION 'Give a reason when declining' USING ERRCODE = '22023';
  END IF;
  UPDATE public.approval_steps SET decision = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(), decided_at = NOW(), note = NULLIF(left(trim(COALESCE(p_note, '')), 500), '')
  WHERE id = v_step.id;
  SELECT max(step_no) INTO v_last FROM public.approval_steps WHERE request_id = v_r.id;

  IF NOT p_approve THEN
    UPDATE public.approval_requests SET status = 'rejected', updated_at = NOW() WHERE id = v_r.id;
  ELSIF v_r.current_step < v_last THEN
    UPDATE public.approval_requests SET current_step = current_step + 1, updated_at = NOW() WHERE id = v_r.id;
  ELSE
    v_done := TRUE;
    -- Apply an approved add/drop to the learner's registration.
    IF v_r.request_type = 'add_drop' THEN
      v_add  := ARRAY(SELECT (x)::UUID FROM jsonb_array_elements_text(COALESCE(v_r.payload->'add', '[]')) x);
      v_drop := ARRAY(SELECT (x)::UUID FROM jsonb_array_elements_text(COALESCE(v_r.payload->'drop', '[]')) x);
      v_problems := public.check_course_set(v_r.student_id, v_r.payload->>'session', v_r.payload->>'semester', v_add);
      IF jsonb_array_length(v_problems) > 0 THEN
        RAISE EXCEPTION 'cannot_apply: %', v_problems->0->>'message' USING ERRCODE = '22023';
      END IF;
      PERFORM set_config('gmis.registration_rpc', 'on', TRUE);
      UPDATE public.semester_registrations SET status = 'dropped'
       WHERE student_id = v_r.student_id AND course_id = ANY (v_drop) AND session = v_r.payload->>'session'
         AND public.norm_period(semester) = public.norm_period(v_r.payload->>'semester');
      INSERT INTO public.semester_registrations (student_id, course_id, session, semester, status)
      SELECT v_r.student_id, x, v_r.payload->>'session', v_r.payload->>'semester', 'registered' FROM unnest(v_add) x
      ON CONFLICT (student_id, course_id, session, semester) DO UPDATE SET status = 'registered';
      PERFORM set_config('gmis.registration_rpc', 'off', TRUE);
      SELECT COALESCE(SUM(c.credit_units), 0) INTO v_credits FROM public.semester_registrations sr JOIN public.courses c ON c.id = sr.course_id
       WHERE sr.student_id = v_r.student_id AND sr.session = v_r.payload->>'session'
         AND public.norm_period(sr.semester) = public.norm_period(v_r.payload->>'semester') AND sr.status = 'registered';
      UPDATE public.student_term_registrations SET total_credits = v_credits, updated_at = NOW()
       WHERE student_id = v_r.student_id AND session = v_r.payload->>'session'
         AND public.norm_period(semester) = public.norm_period(v_r.payload->>'semester');
    END IF;
    UPDATE public.approval_requests SET status = 'approved', updated_at = NOW() WHERE id = v_r.id;
  END IF;

  IF NOT p_approve OR v_done THEN
    INSERT INTO public.notifications (user_id, title, message, type)
    SELECT s.supabase_uid, CASE WHEN p_approve THEN 'Request approved' ELSE 'Request declined' END,
           (SELECT c.label FROM public.approval_chains c WHERE c.request_type = v_r.request_type)
             || CASE WHEN p_approve THEN ' was approved.' ELSE ' was declined: ' || left(trim(p_note), 200) END, 'info'
    FROM public.students s WHERE s.id = v_r.student_id AND s.supabase_uid IS NOT NULL;
  END IF;
  RETURN jsonb_build_object('id', v_r.id, 'status', CASE WHEN NOT p_approve THEN 'rejected' WHEN v_done THEN 'approved' ELSE 'pending' END);
END $$;
REVOKE ALL ON FUNCTION public.decide_approval_step(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_approval_step(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- Private bucket for request documents: {student_id}/{file}
CREATE OR REPLACE FUNCTION public.can_access_request_document(p_name TEXT, p_write BOOLEAN)
  RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_sid UUID;
BEGIN
  IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
  BEGIN v_sid := split_part(COALESCE(p_name, ''), '/', 1)::UUID; EXCEPTION WHEN OTHERS THEN RETURN FALSE; END;
  IF p_write THEN RETURN public.is_own_active_student(v_sid); END IF;
  RETURN public.is_own_student(v_sid) OR public.is_active_admin() OR public.is_adviser_of(v_sid);
END $$;
REVOKE ALL ON FUNCTION public.can_access_request_document(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_request_document(TEXT, BOOLEAN) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('request-documents', 'request-documents', FALSE, 5242880, ARRAY['application/pdf','image/jpeg','image/png','image/webp'])
    ON CONFLICT (id) DO NOTHING;
    DROP POLICY IF EXISTS "request_documents_read"  ON storage.objects;
    DROP POLICY IF EXISTS "request_documents_write" ON storage.objects;
    CREATE POLICY "request_documents_read" ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'request-documents' AND public.can_access_request_document(name, FALSE));
    CREATE POLICY "request_documents_write" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'request-documents' AND public.can_access_request_document(name, TRUE));
  END IF;
END $$;

-- ── Ledger & degree progress ────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_student_ledger(p_student_id UUID)
  RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_s RECORD; v_items JSONB; v_pay JSONB;
BEGIN
  IF NOT (public.is_own_student(p_student_id) OR public.is_ward_student_with(p_student_id, 'fees') OR public.is_active_admin()) THEN
    RAISE EXCEPTION 'Not allowed to view this ledger' USING ERRCODE = '42501';
  END IF;
  SELECT id, level, department_id INTO v_s FROM public.students WHERE id = p_student_id;
  SELECT COALESCE(jsonb_agg(i ORDER BY i->>'session' DESC, i->>'name'), '[]'::JSONB) INTO v_items FROM (
    SELECT jsonb_build_object(
      'fee_structure_id', f.id, 'name', COALESCE(f.name, ft.name, 'Fee'), 'session', f.session, 'semester', f.semester,
      'charged', f.amount,
      'paid', COALESCE((SELECT SUM(p.amount) FROM public.student_payments p WHERE p.student_id = p_student_id AND p.status = 'success'
                         AND (p.fee_structure_id = f.id OR (p.fee_structure_id IS NULL AND p.fee_type_id = f.fee_type_id AND p.session = f.session))), 0)
    ) AS i
    FROM public.fee_structure f LEFT JOIN public.fee_types ft ON ft.id = f.fee_type_id
    WHERE f.is_active IS NOT FALSE
      AND (f.level IS NULL OR f.level = v_s.level)
      AND (f.department_id IS NULL OR f.department_id = v_s.department_id)
  ) q;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'reference', p.reference, 'amount', p.amount, 'status', p.status,
           'gateway', p.gateway, 'paid_at', p.paid_at, 'created_at', p.created_at, 'currency_code', p.currency_code) ORDER BY p.created_at DESC), '[]'::JSONB)
    INTO v_pay FROM public.student_payments p WHERE p.student_id = p_student_id;
  RETURN jsonb_build_object(
    'items', v_items,
    'payments', v_pay,
    'total_charged', (SELECT COALESCE(SUM((x->>'charged')::NUMERIC), 0) FROM jsonb_array_elements(v_items) x),
    'total_paid', (SELECT COALESCE(SUM(p.amount), 0) FROM public.student_payments p WHERE p.student_id = p_student_id AND p.status = 'success'));
END $$;
REVOKE ALL ON FUNCTION public.get_student_ledger(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_ledger(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_degree_progress(p_student_id UUID)
  RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_prog UUID; v_rows JSONB;
BEGIN
  IF NOT (public.is_own_student(p_student_id) OR public.is_ward_student_with(p_student_id, 'academics')
          OR public.is_active_admin() OR public.is_adviser_of(p_student_id)) THEN
    RAISE EXCEPTION 'Not allowed to view this progress' USING ERRCODE = '42501';
  END IF;
  SELECT programme_id INTO v_prog FROM public.students WHERE id = p_student_id;
  IF v_prog IS NULL THEN RETURN jsonb_build_object('programme', NULL, 'courses', '[]'::JSONB); END IF;
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'level', x->>'code'), '[]'::JSONB) INTO v_rows FROM (
    SELECT jsonb_build_object('course_id', c.id, 'code', c.course_code, 'name', c.course_name, 'credits', c.credit_units,
      'level', COALESCE(c.level, ''), 'compulsory', pc.is_compulsory,
      'status', CASE
        WHEN public.student_passed_course(p_student_id, c.id) THEN 'passed'
        WHEN EXISTS (SELECT 1 FROM public.results r WHERE r.student_id = p_student_id AND r.course_id = c.id AND r.published) THEN 'failed'
        WHEN EXISTS (SELECT 1 FROM public.semester_registrations sr WHERE sr.student_id = p_student_id AND sr.course_id = c.id AND sr.status = 'registered') THEN 'in_progress'
        ELSE 'not_taken' END) AS x
    FROM public.programme_curricula pc JOIN public.courses c ON c.id = pc.course_id
    WHERE pc.programme_id = v_prog) q;
  RETURN jsonb_build_object(
    'programme', (SELECT p.name FROM public.academic_programmes p WHERE p.id = v_prog),
    'courses', v_rows,
    'credits_required', (SELECT COALESCE(SUM((x->>'credits')::INT), 0) FROM jsonb_array_elements(v_rows) x WHERE (x->>'compulsory')::BOOLEAN),
    'credits_passed', (SELECT COALESCE(SUM((x->>'credits')::INT), 0) FROM jsonb_array_elements(v_rows) x WHERE x->>'status' = 'passed'));
END $$;
REVOKE ALL ON FUNCTION public.get_degree_progress(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_degree_progress(UUID) TO authenticated, service_role;

COMMIT;
