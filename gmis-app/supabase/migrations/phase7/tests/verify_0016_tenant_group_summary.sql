-- ============================================================
-- GMIS 0016 — tenant group summary verification
-- Run on tenant staging after 0016. Each test rolls back.
-- ============================================================
\set ON_ERROR_STOP on

-- T1: definer hygiene; only service_role may execute
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'get_tenant_summary' AND p.prosecdef
                   AND EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::TEXT[])) c WHERE c LIKE 'search_path=%public%pg_catalog%')) THEN
    RAISE EXCEPTION 'T1 FAILED: get_tenant_summary is not a pinned SECURITY DEFINER function';
  END IF;
  IF has_function_privilege('anon', 'public.get_tenant_summary()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.get_tenant_summary()', 'EXECUTE') THEN
    RAISE EXCEPTION 'T1 FAILED: anon/authenticated can call get_tenant_summary';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.get_tenant_summary()', 'EXECUTE') THEN
    RAISE EXCEPTION 'T1 FAILED: service_role cannot call get_tenant_summary';
  END IF;
  RAISE NOTICE 'T1 PASS service role only';
END $$;

-- T2: a signed-in student (authenticated) is refused
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.get_tenant_summary();
    RAISE EXCEPTION 'T2 FAILED: authenticated user read the summary';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'T2 PASS tenant users cannot read the summary';
END $$;
ROLLBACK;

-- T3: counts move with the data; no personal data in the output
BEGIN;
CREATE TEMP TABLE v16_before ON COMMIT DROP AS SELECT public.get_tenant_summary() AS s;

INSERT INTO public.students (id, first_name, last_name, email, status, matric_number) VALUES
  ('16000000-0000-0000-0000-0000000000a1', 'Zebedee', 'Quillfeather', 'zq.v16@school.test', 'active',  'V16/ZQ/001'),
  ('16000000-0000-0000-0000-0000000000a2', 'Pending', 'Person',       'pp.v16@school.test', 'pending', 'V16/PP/002');
INSERT INTO public.lecturers (id, full_name, email, is_active) VALUES
  ('16000000-0000-0000-0000-0000000000b1', 'Teacher V16', 't.v16@school.test', TRUE);
INSERT INTO public.attendance_records (student_id, class_date, status, attendance_scope) VALUES
  ('16000000-0000-0000-0000-0000000000a1', CURRENT_DATE,     'present', 'daily'),
  ('16000000-0000-0000-0000-0000000000a1', CURRENT_DATE - 1, 'late',    'daily'),
  ('16000000-0000-0000-0000-0000000000a1', CURRENT_DATE - 2, 'absent',  'daily'),
  ('16000000-0000-0000-0000-0000000000a1', CURRENT_DATE - 3, 'excused', 'daily'),
  ('16000000-0000-0000-0000-0000000000a1', CURRENT_DATE - 60, 'absent', 'daily');
INSERT INTO public.staff_attendance_records (lecturer_id, record_date, status) VALUES
  ('16000000-0000-0000-0000-0000000000b1', CURRENT_DATE, 'present'),
  ('16000000-0000-0000-0000-0000000000b1', CURRENT_DATE - 1, 'absent'),
  ('16000000-0000-0000-0000-0000000000b1', CURRENT_DATE - 2, 'leave');
INSERT INTO public.student_payments (student_id, reference, amount, status, currency_code, paid_at) VALUES
  ('16000000-0000-0000-0000-0000000000a1', 'V16-REF-1', 1500, 'success',      'ZZZ', NOW() - INTERVAL '2 days'),
  ('16000000-0000-0000-0000-0000000000a1', 'V16-REF-2', 2500, 'success',      'ZZZ', NOW() - INTERVAL '100 days'),
  ('16000000-0000-0000-0000-0000000000a1', 'V16-REF-3', 9999, 'pending',      'ZZZ', NULL),
  ('16000000-0000-0000-0000-0000000000a1', 'V16-REF-4', 700,  'under_review', 'ZZZ', NULL);

DO $$
DECLARE b JSONB; a JSONB; f JSONB; v_txt TEXT;
BEGIN
  SELECT s INTO b FROM v16_before;
  a := public.get_tenant_summary();

  IF (a->'students'->>'active')::INT - (b->'students'->>'active')::INT <> 1
     OR (a->'students'->>'pending')::INT - (b->'students'->>'pending')::INT <> 1 THEN
    RAISE EXCEPTION 'T3 FAILED: student counts %', a->'students';
  END IF;
  IF (a->'staff'->>'active')::INT - (b->'staff'->>'active')::INT <> 1 THEN
    RAISE EXCEPTION 'T3 FAILED: staff count';
  END IF;
  -- 4 in window, excused not counted as marked: marked +3, present(+late) +2
  IF (a->'attendance_30d'->>'marked')::INT - (b->'attendance_30d'->>'marked')::INT <> 3
     OR (a->'attendance_30d'->>'present')::INT - (b->'attendance_30d'->>'present')::INT <> 2 THEN
    RAISE EXCEPTION 'T3 FAILED: attendance %', a->'attendance_30d';
  END IF;
  IF (a->'staff_attendance_30d'->>'marked')::INT - (b->'staff_attendance_30d'->>'marked')::INT <> 2
     OR (a->'staff_attendance_30d'->>'present')::INT - (b->'staff_attendance_30d'->>'present')::INT <> 1 THEN
    RAISE EXCEPTION 'T3 FAILED: staff attendance %', a->'staff_attendance_30d';
  END IF;
  SELECT x INTO f FROM jsonb_array_elements(a->'fees') x WHERE x->>'currency_code' = 'ZZZ';
  IF f IS NULL OR (f->>'collected_30d')::NUMERIC <> 1500 OR (f->>'collected_365d')::NUMERIC <> 4000
     OR (f->>'payments_365d')::INT <> 2 THEN
    RAISE EXCEPTION 'T3 FAILED: fees %', a->'fees';
  END IF;
  IF (a->>'payments_awaiting_review')::INT - (b->>'payments_awaiting_review')::INT <> 1 THEN
    RAISE EXCEPTION 'T3 FAILED: awaiting review';
  END IF;

  v_txt := a::TEXT;
  IF v_txt ILIKE '%Zebedee%' OR v_txt ILIKE '%Quillfeather%' OR v_txt ILIKE '%v16@school.test%'
     OR v_txt ILIKE '%V16/ZQ%' OR v_txt ILIKE '%16000000-%' OR v_txt ILIKE '%V16-REF%' THEN
    RAISE EXCEPTION 'T3 FAILED: personal data or identifiers in the summary';
  END IF;
  RAISE NOTICE 'T3 PASS counts, rates and per-currency totals; no personal data';
END $$;
ROLLBACK;

-- T4: works with an empty school (no rows anywhere)
DO $$
DECLARE a JSONB;
BEGIN
  a := public.get_tenant_summary();
  IF a->>'schema' <> '1' OR jsonb_typeof(a->'fees') <> 'array' OR jsonb_typeof(a->'by_stage') <> 'array' THEN
    RAISE EXCEPTION 'T4 FAILED: unexpected shape %', a;
  END IF;
  RAISE NOTICE 'T4 PASS stable shape';
END $$;

\echo 'verify_0016 PASSED'
