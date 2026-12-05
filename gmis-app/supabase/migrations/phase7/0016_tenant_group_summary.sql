/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0016 — Tenant: school summary for multi-school groups (Phase 7)
-- Applies after 0014. Idempotent and additive: one read-only function,
-- no tables, no change to existing behaviour.
--
-- get_tenant_summary() returns counts, rates and totals only — never a
-- name, e-mail, identifier or individual record. It can only be called
-- with the school's service role, i.e. by the platform's group-portal
-- Edge Function after it has checked the caller is an active group admin
-- for a group this school belongs to. Students, staff, parents and
-- school admins cannot call it.
--
-- Windows: attendance over the last 30 days; fees over 30 and 365 days;
-- results and report cards published in the last 365 days.
-- Amounts are in major units, grouped by currency (never converted).
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_tenant_summary()
  RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_currency TEXT;
  v_minor    INT;
  v_out      JSONB;
BEGIN
  SELECT COALESCE(NULLIF(upper(btrim(o.currency_code)), ''), 'NGN'), COALESCE(o.currency_minor_units, 2)
    INTO v_currency, v_minor
  FROM public.org_settings o LIMIT 1;
  v_currency := COALESCE(v_currency, 'NGN');
  v_minor    := COALESCE(v_minor, 2);

  SELECT jsonb_build_object(
    'schema', 1,
    'generated_at', NOW(),
    'currency_code', v_currency,
    'currency_minor_units', v_minor,

    'students', (
      SELECT jsonb_build_object(
        'active',  COUNT(*) FILTER (WHERE s.status = 'active'),
        'pending', COUNT(*) FILTER (WHERE s.status = 'pending'),
        'total',   COUNT(*) FILTER (WHERE s.status IN ('active', 'pending', 'suspended')))
      FROM public.students s),

    'by_stage', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('stage', x.stage, 'count', x.n) ORDER BY x.ord NULLS LAST, x.stage)
      FROM (
        SELECT es.name::TEXT AS stage, MIN(es.sort_order) AS ord, COUNT(*) AS n
        FROM public.students s
        LEFT JOIN public.education_stages es ON es.id = s.stage_id
        WHERE s.status = 'active'
        GROUP BY es.name
      ) x), '[]'::JSONB),

    'staff', (
      SELECT jsonb_build_object('active', COUNT(*) FILTER (WHERE l.is_active IS NOT FALSE))
      FROM public.lecturers l),

    'attendance_30d', (
      SELECT jsonb_build_object(
        'marked',  COUNT(*) FILTER (WHERE a.status <> 'excused'),
        'present', COUNT(*) FILTER (WHERE a.status IN ('present', 'late')),
        'late',    COUNT(*) FILTER (WHERE a.status = 'late'))
      FROM public.attendance_records a
      WHERE a.class_date >= CURRENT_DATE - 30 AND a.class_date <= CURRENT_DATE),

    'staff_attendance_30d', (
      SELECT jsonb_build_object(
        'marked',  COUNT(*) FILTER (WHERE r.status NOT IN ('leave', 'official')),
        'present', COUNT(*) FILTER (WHERE r.status IN ('present', 'late')))
      FROM public.staff_attendance_records r
      WHERE r.record_date >= CURRENT_DATE - 30 AND r.record_date <= CURRENT_DATE),

    'fees', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'currency_code', f.cur,
               'collected_30d',  f.c30,
               'collected_365d', f.c365,
               'payments_365d',  f.n365) ORDER BY f.cur)
      FROM (
        SELECT COALESCE(NULLIF(upper(btrim(p.currency_code)), ''), v_currency) AS cur,
               COALESCE(SUM(p.amount) FILTER (WHERE COALESCE(p.paid_at, p.verified_at, p.created_at) >= NOW() - INTERVAL '30 days'), 0) AS c30,
               COALESCE(SUM(p.amount), 0) AS c365,
               COUNT(*) AS n365
        FROM public.student_payments p
        WHERE p.status = 'success'
          AND COALESCE(p.paid_at, p.verified_at, p.created_at) >= NOW() - INTERVAL '365 days'
        GROUP BY 1
      ) f), '[]'::JSONB),

    'payments_awaiting_review', (
      SELECT COUNT(*) FROM public.student_payments p WHERE p.status = 'under_review'),

    'results_365d', (
      SELECT jsonb_build_object(
        'published', COUNT(*),
        'average_score', ROUND(AVG(q.pct)::NUMERIC, 1),
        'graded', COUNT(q.passed),
        'passed', COUNT(*) FILTER (WHERE q.passed))
      FROM (
        SELECT
          CASE WHEN COALESCE(r.max_possible, 0) > 0
               THEN COALESCE(r.score, r.ca_score + r.exam_score) * 100.0 / r.max_possible
               ELSE COALESCE(r.score, r.ca_score + r.exam_score) END AS pct,
          CASE WHEN r.grade IS NULL OR btrim(r.grade) = '' THEN NULL
               ELSE COALESCE(
                 (SELECT b.is_pass FROM public.grading_scale_bands b
                  WHERE b.scale_id = r.grading_scale_id AND b.label = r.grade LIMIT 1),
                 upper(btrim(r.grade)) NOT IN ('F', 'F9'))
          END AS passed
        FROM public.results r
        WHERE r.published
          AND COALESCE(r.released_at, r.updated_at, r.created_at) >= NOW() - INTERVAL '365 days'
      ) q),

    'report_cards_published_365d', (
      SELECT COUNT(*) FROM public.report_cards rc
      WHERE rc.status = 'published' AND rc.published_at >= NOW() - INTERVAL '365 days')
  ) INTO v_out;

  RETURN v_out;
END $$;

-- Service role only (the platform Edge Function). Supabase grants EXECUTE
-- on new functions to anon/authenticated by default, so revoke explicitly.
REVOKE ALL ON FUNCTION public.get_tenant_summary() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.get_tenant_summary() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.get_tenant_summary() FROM authenticated;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.get_tenant_summary() TO service_role;

COMMIT;
