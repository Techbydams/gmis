/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0011 — Phase 6a: daily/late attendance + biometric bridge
-- Applies after 0010. Idempotent and additive.
--
--  * attendance_records: course_id becomes nullable; daily rows carry
--    attendance_scope = 'daily', class_section_id, source, check-in/out.
--    One daily row per learner per day (partial unique index).
--  * org_settings.daily_attendance_cutoff (school local time, org timezone).
--  * mark_daily_attendance(): class teacher / admin registers a whole class.
--  * Late or absent → in-app notification to verified guardians.
--  * Biometric bridge: devices + server-only HMAC secrets, opaque
--    hardware_user_ref enrollments (NO fingerprint images/templates), event log.
--    Hardware events arrive through the ingest-biometric-attendance Edge
--    Function, which verifies the HMAC and calls ingest_biometric_event()
--    (service_role only).
-- ============================================================

BEGIN;

-- ── Attendance shape ─────────────────────────────────────────
ALTER TABLE public.attendance_records ALTER COLUMN course_id DROP NOT NULL;
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS attendance_scope   VARCHAR(10) NOT NULL DEFAULT 'session',
  ADD COLUMN IF NOT EXISTS class_section_id   UUID REFERENCES public.class_sections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source             VARCHAR(12) NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS checked_in_at      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_out_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS marked_by          UUID,
  ADD COLUMN IF NOT EXISTS biometric_device_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_scope_check') THEN
    ALTER TABLE public.attendance_records ADD CONSTRAINT attendance_scope_check CHECK (attendance_scope IN ('daily', 'session'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_source_check') THEN
    ALTER TABLE public.attendance_records ADD CONSTRAINT attendance_source_check CHECK (source IN ('manual', 'qr', 'biometric', 'kiosk'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_session_needs_course') THEN
    ALTER TABLE public.attendance_records ADD CONSTRAINT attendance_session_needs_course
      CHECK (attendance_scope = 'daily' OR course_id IS NOT NULL);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS attendance_daily_one_per_day
  ON public.attendance_records (student_id, class_date) WHERE attendance_scope = 'daily';
CREATE INDEX IF NOT EXISTS attendance_daily_section_idx
  ON public.attendance_records (class_section_id, class_date) WHERE attendance_scope = 'daily';

ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS daily_attendance_cutoff TIME NOT NULL DEFAULT '08:00';

-- Teachers of the class read its daily register.
DROP POLICY IF EXISTS teacher_read_section_daily_attendance ON public.attendance_records;
CREATE POLICY teacher_read_section_daily_attendance ON public.attendance_records FOR SELECT TO authenticated
  USING (attendance_scope = 'daily' AND class_section_id IS NOT NULL AND public.is_teacher_for_section(class_section_id));

-- ── Helpers ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.school_local_now()
  RETURNS TIMESTAMP LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT NOW() AT TIME ZONE COALESCE((SELECT NULLIF(o.timezone, '') FROM public.org_settings o LIMIT 1), 'UTC');
$$;
REVOKE ALL ON FUNCTION public.school_local_now() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_local_now() TO authenticated, service_role;

-- In-app notification to every verified guardian (and legacy parent) of a learner.
CREATE OR REPLACE FUNCTION public.notify_ward_guardians(p_student_id UUID, p_title TEXT, p_message TEXT, p_type TEXT DEFAULT 'alert')
  RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_n INTEGER;
BEGIN
  INSERT INTO public.notifications (user_id, title, message, type, action_url)
  SELECT DISTINCT uid, p_title, p_message, p_type, '/(tenant)/(parent)/attendance?ward=' || p_student_id
  FROM (
    SELECT g.supabase_uid AS uid FROM public.student_guardians sg JOIN public.guardians g ON g.id = sg.guardian_id
     WHERE sg.student_id = p_student_id AND sg.is_active AND sg.verified_at IS NOT NULL
       AND sg.can_view_attendance AND g.is_active AND g.supabase_uid IS NOT NULL
    UNION
    SELECT s.parent_supabase_uid FROM public.students s WHERE s.id = p_student_id AND s.parent_supabase_uid IS NOT NULL
  ) t;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.notify_ward_guardians(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_ward_guardians(UUID, TEXT, TEXT, TEXT) TO service_role;

-- ── Teacher / admin daily register ───────────────────────────
-- p_rows: [{"student_id": "...", "status": "present|absent|late|excused"}]
CREATE OR REPLACE FUNCTION public.mark_daily_attendance(p_section_id UUID, p_date DATE, p_rows JSONB)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  r JSONB; v_student UUID; v_status TEXT; v_prev TEXT; v_saved INTEGER := 0; v_notified INTEGER := 0;
  v_name TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_active_admin() OR public.is_teacher_for_section(p_section_id)) THEN
    RAISE EXCEPTION 'Only the class teacher or an administrator can mark this register' USING ERRCODE = '42501';
  END IF;
  IF p_date IS NULL OR p_date > public.school_local_now()::DATE THEN
    RAISE EXCEPTION 'Attendance cannot be marked for a future date';
  END IF;
  IF jsonb_typeof(p_rows) <> 'array' THEN RAISE EXCEPTION 'rows must be an array'; END IF;

  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_student := (r->>'student_id')::UUID;
    v_status  := lower(COALESCE(r->>'status', ''));
    IF v_status NOT IN ('present', 'absent', 'late', 'excused') THEN RAISE EXCEPTION 'Invalid status %', v_status; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.students s
      LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current
      WHERE s.id = v_student AND p_section_id IN (s.class_section_id, se.class_section_id)
    ) THEN
      RAISE EXCEPTION 'Learner % is not in this class', v_student USING ERRCODE = '42501';
    END IF;

    SELECT status INTO v_prev FROM public.attendance_records
     WHERE student_id = v_student AND class_date = p_date AND attendance_scope = 'daily';

    INSERT INTO public.attendance_records (student_id, course_id, class_date, status, attendance_scope, class_section_id,
                                           source, checked_in_at, marked_by)
    VALUES (v_student, NULL, p_date, v_status, 'daily', p_section_id, 'manual',
            CASE WHEN v_status IN ('present', 'late') THEN NOW() END, auth.uid())
    ON CONFLICT (student_id, class_date) WHERE attendance_scope = 'daily'
    DO UPDATE SET status = EXCLUDED.status, class_section_id = EXCLUDED.class_section_id, marked_by = EXCLUDED.marked_by,
                  checked_in_at = COALESCE(public.attendance_records.checked_in_at, EXCLUDED.checked_in_at);
    v_saved := v_saved + 1;

    IF v_status IN ('late', 'absent') AND v_prev IS DISTINCT FROM v_status THEN
      SELECT trim(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) INTO v_name FROM public.students WHERE id = v_student;
      v_notified := v_notified + public.notify_ward_guardians(v_student,
        CASE v_status WHEN 'late' THEN 'Arrived late' ELSE 'Marked absent' END,
        format('%s was marked %s on %s.', v_name, v_status, to_char(p_date, 'DD Mon YYYY')));
    END IF;
  END LOOP;
  RETURN jsonb_build_object('saved', v_saved, 'notified', v_notified);
END $$;
REVOKE ALL ON FUNCTION public.mark_daily_attendance(UUID, DATE, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_daily_attendance(UUID, DATE, JSONB) TO authenticated;

-- ── Biometric bridge ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.biometric_devices (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         VARCHAR(120) NOT NULL,
  location     VARCHAR(160),
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ,
  created_by   UUID,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Server-only: RLS on, no policies, no grants (service_role bypasses RLS).
CREATE TABLE IF NOT EXISTS public.biometric_device_secrets (
  device_id   UUID PRIMARY KEY REFERENCES public.biometric_devices(id) ON DELETE CASCADE,
  hmac_secret TEXT NOT NULL,
  rotated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Opaque reference only (the ID the reader assigns); never a template or image.
CREATE TABLE IF NOT EXISTS public.biometric_enrollments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id        UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  hardware_user_ref VARCHAR(64) NOT NULL UNIQUE CHECK (hardware_user_ref ~ '^[A-Za-z0-9._-]{1,64}$'),
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_by        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.biometric_attendance_logs (
  id                BIGSERIAL PRIMARY KEY,
  device_id         UUID REFERENCES public.biometric_devices(id) ON DELETE SET NULL,
  hardware_user_ref VARCHAR(64),
  student_id        UUID REFERENCES public.students(id) ON DELETE SET NULL,
  event_at          TIMESTAMPTZ NOT NULL,
  received_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  outcome           VARCHAR(20) NOT NULL CHECK (outcome IN ('checked_in', 'late', 'checked_out', 'unmapped', 'inactive_device', 'duplicate'))
);
CREATE INDEX IF NOT EXISTS biometric_logs_recent_idx ON public.biometric_attendance_logs (received_at DESC);

ALTER TABLE public.biometric_devices         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.biometric_device_secrets  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.biometric_enrollments     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.biometric_attendance_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.biometric_devices, public.biometric_device_secrets, public.biometric_enrollments,
              public.biometric_attendance_logs FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.biometric_devices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.biometric_enrollments TO authenticated;
GRANT SELECT ON public.biometric_attendance_logs TO authenticated;

DROP POLICY IF EXISTS biometric_devices_admin ON public.biometric_devices;
CREATE POLICY biometric_devices_admin ON public.biometric_devices FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS biometric_enrollments_admin ON public.biometric_enrollments;
CREATE POLICY biometric_enrollments_admin ON public.biometric_enrollments FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
DROP POLICY IF EXISTS biometric_logs_admin ON public.biometric_attendance_logs;
CREATE POLICY biometric_logs_admin ON public.biometric_attendance_logs FOR SELECT TO authenticated
  USING (public.is_active_admin());

-- Admin: register a device (or rotate its secret). The secret is returned ONCE.
CREATE OR REPLACE FUNCTION public.register_biometric_device(p_name TEXT, p_location TEXT DEFAULT NULL, p_device_id UUID DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_id UUID := p_device_id; v_secret TEXT;
BEGIN
  IF NOT public.is_active_admin() THEN RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501'; END IF;
  IF v_id IS NULL THEN
    IF NULLIF(trim(COALESCE(p_name, '')), '') IS NULL THEN RAISE EXCEPTION 'Device name is required'; END IF;
    INSERT INTO public.biometric_devices (name, location, created_by)
    VALUES (trim(p_name), NULLIF(trim(COALESCE(p_location, '')), ''), auth.uid()) RETURNING id INTO v_id;
  ELSIF NOT EXISTS (SELECT 1 FROM public.biometric_devices WHERE id = v_id) THEN
    RAISE EXCEPTION 'Device not found';
  END IF;
  v_secret := replace(gen_random_uuid()::TEXT, '-', '') || replace(gen_random_uuid()::TEXT, '-', '');
  INSERT INTO public.biometric_device_secrets (device_id, hmac_secret) VALUES (v_id, v_secret)
  ON CONFLICT (device_id) DO UPDATE SET hmac_secret = EXCLUDED.hmac_secret, rotated_at = NOW();
  RETURN jsonb_build_object('device_id', v_id, 'secret', v_secret);
END $$;
REVOKE ALL ON FUNCTION public.register_biometric_device(TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_biometric_device(TEXT, TEXT, UUID) TO authenticated;

-- Called ONLY by the ingest-biometric-attendance Edge Function after HMAC checks.
-- First scan of the day = check-in (late after the cutoff); later scans = check-out.
CREATE OR REPLACE FUNCTION public.ingest_biometric_event(p_device_id UUID, p_hardware_user_ref TEXT, p_event_at TIMESTAMPTZ)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_student UUID; v_section UUID; v_tz TEXT; v_cutoff TIME; v_local TIMESTAMP; v_outcome TEXT;
  v_existing RECORD; v_name TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.biometric_devices WHERE id = p_device_id AND is_active) THEN
    INSERT INTO public.biometric_attendance_logs (device_id, hardware_user_ref, event_at, outcome)
    VALUES (NULL, left(p_hardware_user_ref, 64), p_event_at, 'inactive_device');
    RETURN jsonb_build_object('outcome', 'inactive_device');
  END IF;
  UPDATE public.biometric_devices SET last_seen_at = NOW() WHERE id = p_device_id;

  SELECT be.student_id INTO v_student FROM public.biometric_enrollments be
   WHERE be.hardware_user_ref = p_hardware_user_ref AND be.is_active;
  IF v_student IS NULL THEN
    INSERT INTO public.biometric_attendance_logs (device_id, hardware_user_ref, event_at, outcome)
    VALUES (p_device_id, left(p_hardware_user_ref, 64), p_event_at, 'unmapped');
    RETURN jsonb_build_object('outcome', 'unmapped');
  END IF;

  SELECT COALESCE(NULLIF(o.timezone, ''), 'UTC'), o.daily_attendance_cutoff INTO v_tz, v_cutoff FROM public.org_settings o LIMIT 1;
  v_local := p_event_at AT TIME ZONE COALESCE(v_tz, 'UTC');
  SELECT COALESCE(s.class_section_id, se.class_section_id) INTO v_section
    FROM public.students s LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current
   WHERE s.id = v_student LIMIT 1;

  SELECT id, checked_in_at INTO v_existing FROM public.attendance_records
   WHERE student_id = v_student AND class_date = v_local::DATE AND attendance_scope = 'daily';

  IF v_existing.id IS NULL THEN
    v_outcome := CASE WHEN v_local::TIME > COALESCE(v_cutoff, '08:00'::TIME) THEN 'late' ELSE 'checked_in' END;
    INSERT INTO public.attendance_records (student_id, course_id, class_date, status, attendance_scope, class_section_id,
                                           source, checked_in_at, biometric_device_id)
    VALUES (v_student, NULL, v_local::DATE, CASE v_outcome WHEN 'late' THEN 'late' ELSE 'present' END, 'daily', v_section,
            'biometric', p_event_at, p_device_id);
    IF v_outcome = 'late' THEN
      SELECT trim(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) INTO v_name FROM public.students WHERE id = v_student;
      PERFORM public.notify_ward_guardians(v_student, 'Arrived late',
        format('%s checked in at %s, after the %s cutoff.', v_name, to_char(v_local, 'HH24:MI'), to_char(v_cutoff, 'HH24:MI')));
    END IF;
  ELSIF p_event_at - v_existing.checked_in_at < INTERVAL '2 minutes' THEN
    v_outcome := 'duplicate';
  ELSE
    v_outcome := 'checked_out';
    UPDATE public.attendance_records SET checked_out_at = p_event_at WHERE id = v_existing.id;
  END IF;

  INSERT INTO public.biometric_attendance_logs (device_id, hardware_user_ref, student_id, event_at, outcome)
  VALUES (p_device_id, p_hardware_user_ref, v_student, p_event_at, v_outcome);
  RETURN jsonb_build_object('outcome', v_outcome);
END $$;
REVOKE ALL ON FUNCTION public.ingest_biometric_event(UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_biometric_event(UUID, TEXT, TIMESTAMPTZ) TO service_role;

COMMIT;
