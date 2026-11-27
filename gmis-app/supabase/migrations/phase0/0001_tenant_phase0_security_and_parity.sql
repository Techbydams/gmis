-- ============================================================
-- GMIS — Phase 0 Security & Schema Parity Migration (Tenant DB)
-- File: 0001_tenant_phase0_security_and_parity.sql
-- Target Project: lwcwfofplegdgdsvwbus (and new Phase 0 provisions)
-- Rollback: rollback/0001_tenant_phase0_security_and_parity_rollback.sql
--
-- Reconciles live tenant schema gaps & enforces strict non-weakening
-- least-privilege RLS + hardened SECURITY DEFINER RPCs:
--   1. service_role grants + schema_migrations table
--   2. Missing live objects (course_materials, rejected check,
--      academic_calendar.is_published, org_settings.disabled_modules,
--      student_payments.fee_structure_id, amount > 0 check,
--      results score rollup trigger)
--   3. payment_gateway_secrets isolation + org_settings_public &
--      payment_gateways_public non-secret views
--   4. Non-weakening RLS:
--      - Parent RLS isolation (SELECT own wards only)
--      - Lecturer scoped student SELECT + course-owned attendance & results
--      - Admin active-only checks & super_admin admin_users INSERT fix
--      - Zero direct client INSERT/UPDATE/DELETE on student_payments
--      - Zero direct client UPDATE on qr_codes or INSERT on attendance
--   5. Authoritative SECURITY DEFINER RPCs (SET search_path, REVOKE PUBLIC)
-- ============================================================

BEGIN;

-- ── 1. Service Role Privileges, Client Least-Privilege Grants & Schema Migration Table ──
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version     VARCHAR PRIMARY KEY,
  description TEXT NOT NULL,
  checksum    VARCHAR NOT NULL,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;

-- Replace insecure SECURITY DEFINER trigger functions from live ESTAM with clean SECURITY INVOKER
CREATE OR REPLACE FUNCTION public.update_updated_at()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.update_updated_at() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_updated_at() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lock_result_on_submit()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.submitted_at IS NOT NULL AND OLD.submitted_at IS NULL THEN
    NEW.is_locked = TRUE;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.lock_result_on_submit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lock_result_on_submit() TO authenticated, service_role;

-- ── 2. Missing Tenant Schema Objects & Columns ─────────────

-- 2a. Students rejected status compatibility
ALTER TABLE public.students
  DROP CONSTRAINT IF EXISTS students_status_check;

ALTER TABLE public.students
  ADD CONSTRAINT students_status_check CHECK (
    status = ANY (ARRAY['pending','active','suspended','graduated','withdrawn','rejected'])
  );

-- 2b. Academic calendar publish flag & nullable broadcast notifications user_id
ALTER TABLE public.academic_calendar
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.notifications
  ALTER COLUMN user_id DROP NOT NULL;

-- 2c. Campus-level disabled modules (never overrides Master entitlement blocks)
ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS disabled_modules TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

-- 2d. Student payments fee_structure linkage & positive amount guard
ALTER TABLE public.student_payments
  ADD COLUMN IF NOT EXISTS fee_structure_id UUID REFERENCES public.fee_structure(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS gateway_payload_hash VARCHAR,
  -- Authoritative gateway & currency recorded server-side by initiate_student_payment().
  -- verify-payment MUST compare these against the verified gateway response.
  ADD COLUMN IF NOT EXISTS gateway VARCHAR(32) NOT NULL DEFAULT 'paystack',
  ADD COLUMN IF NOT EXISTS currency_code CHAR(3) NOT NULL DEFAULT 'NGN';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'student_payments_gateway_check'
  ) THEN
    ALTER TABLE public.student_payments
      ADD CONSTRAINT student_payments_gateway_check
      CHECK (gateway = ANY (ARRAY['paystack','flutterwave','remita','interswitch','squad','custom']))
      NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'student_payments_amount_positive'
  ) THEN
    ALTER TABLE public.student_payments
      ADD CONSTRAINT student_payments_amount_positive CHECK (amount > 0) NOT VALID;
  END IF;
END $$;

-- 2e. Course materials (handouts.tsx)
CREATE TABLE IF NOT EXISTS public.course_materials (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id   UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  lecturer_id UUID NOT NULL REFERENCES public.lecturers(id) ON DELETE CASCADE,
  title       VARCHAR NOT NULL,
  file_name   VARCHAR NOT NULL,
  file_url    TEXT NOT NULL,
  file_size   BIGINT DEFAULT 0,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_course_materials_course ON public.course_materials(course_id);
CREATE INDEX IF NOT EXISTS idx_course_materials_lecturer ON public.course_materials(lecturer_id);

-- 2f. Results score auto-computation trigger
CREATE OR REPLACE FUNCTION public.compute_result_total_score()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.ca_score IS NOT NULL OR NEW.exam_score IS NOT NULL THEN
    NEW.score := COALESCE(NEW.ca_score, 0) + COALESCE(NEW.exam_score, 0);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS compute_results_score ON public.results;
CREATE TRIGGER compute_results_score
  BEFORE INSERT OR UPDATE ON public.results
  FOR EACH ROW
  EXECUTE FUNCTION public.compute_result_total_score();

-- Backfill any existing NULL scores cleanly
UPDATE public.results
SET score = COALESCE(ca_score, 0) + COALESCE(exam_score, 0)
WHERE score IS NULL AND (ca_score IS NOT NULL OR exam_score IS NOT NULL);

-- ── 3. Gateway & Paystack Secret Isolation ─────────────────
CREATE TABLE IF NOT EXISTS public.payment_gateway_secrets (
  gateway_id      UUID PRIMARY KEY REFERENCES public.payment_gateways(id) ON DELETE CASCADE,
  credentials     JSONB NOT NULL DEFAULT '{}'::JSONB,
  vault_secret_id UUID,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payment_gateway_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_gateway_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.payment_gateway_secrets TO service_role;

-- Migrate existing secret fields out of payment_gateways.credentials
INSERT INTO public.payment_gateway_secrets (gateway_id, credentials, updated_at)
SELECT
  pg.id,
  jsonb_strip_nulls(jsonb_build_object(
    'secret_key',     pg.credentials->>'secret_key',
    'webhook_secret', pg.credentials->>'webhook_secret',
    'encryption_key', pg.credentials->>'encryption_key',
    'api_key',        pg.credentials->>'api_key',
    'mac_key',        pg.credentials->>'mac_key'
  )),
  NOW()
FROM public.payment_gateways pg
WHERE pg.credentials IS NOT NULL
  AND (
    COALESCE(pg.credentials->>'secret_key', '') <> ''
    OR COALESCE(pg.credentials->>'webhook_secret', '') <> ''
    OR COALESCE(pg.credentials->>'encryption_key', '') <> ''
    OR COALESCE(pg.credentials->>'api_key', '') <> ''
    OR COALESCE(pg.credentials->>'mac_key', '') <> ''
  )
ON CONFLICT (gateway_id) DO UPDATE SET
  credentials = public.payment_gateway_secrets.credentials || EXCLUDED.credentials,
  updated_at  = NOW();

-- Migrate org_settings.paystack_secret_key if present, then scrub plaintext column
DO $$
DECLARE
  v_sec TEXT;
  v_pub TEXT;
  v_gw_id UUID;
BEGIN
  SELECT paystack_secret_key, paystack_public_key
  INTO v_sec, v_pub
  FROM public.org_settings
  LIMIT 1;

  IF COALESCE(v_sec, '') <> '' THEN
    INSERT INTO public.payment_gateways (gateway, is_enabled, is_default, test_mode, credentials)
    VALUES ('paystack', TRUE, TRUE, TRUE, jsonb_build_object('public_key', COALESCE(v_pub, '')))
    ON CONFLICT (gateway) DO UPDATE SET
      credentials = COALESCE(public.payment_gateways.credentials, '{}'::jsonb) ||
        CASE WHEN COALESCE(v_pub, '') <> '' THEN jsonb_build_object('public_key', v_pub) ELSE '{}'::jsonb END
    RETURNING id INTO v_gw_id;

    INSERT INTO public.payment_gateway_secrets (gateway_id, credentials, updated_at)
    VALUES (v_gw_id, jsonb_build_object('secret_key', v_sec), NOW())
    ON CONFLICT (gateway_id) DO UPDATE SET
      credentials = public.payment_gateway_secrets.credentials || EXCLUDED.credentials,
      updated_at  = NOW();

    UPDATE public.org_settings SET paystack_secret_key = NULL;
  END IF;
END $$;

-- Scrub secret keys from client-facing payment_gateways.credentials & mark configured flags
UPDATE public.payment_gateways
SET credentials = (
  COALESCE(credentials, '{}'::jsonb)
  - 'secret_key' - 'webhook_secret' - 'encryption_key' - 'api_key' - 'mac_key'
  || jsonb_build_object(
    'has_secret',
    EXISTS (
      SELECT 1 FROM public.payment_gateway_secrets s
      WHERE s.gateway_id = public.payment_gateways.id
        AND s.credentials <> '{}'::jsonb
    )
  )
)
WHERE credentials ?| ARRAY['secret_key','webhook_secret','encryption_key','api_key','mac_key'];

-- Non-secret projections for authenticated portals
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

CREATE OR REPLACE VIEW public.payment_gateways_public AS
  SELECT
    id,
    gateway,
    is_enabled,
    is_default,
    test_mode,
    (COALESCE(credentials, '{}'::jsonb) - 'secret_key' - 'webhook_secret' - 'encryption_key' - 'api_key' - 'mac_key') AS public_config,
    updated_at
  FROM public.payment_gateways;

ALTER VIEW public.payment_gateways_public SET (security_invoker = false);
REVOKE ALL ON public.payment_gateways_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payment_gateways_public TO authenticated, service_role;

-- Harden live student_profiles view (fix Security Advisor 0010_security_definer_view ERROR)
DO $$
BEGIN
  IF to_regclass('public.student_profiles') IS NOT NULL THEN
    ALTER VIEW public.student_profiles SET (security_invoker = true);
    REVOKE ALL ON public.student_profiles FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON public.student_profiles TO authenticated, service_role;
  END IF;
END $$;
GRANT SELECT ON public.payment_gateways_public TO authenticated, service_role;

-- Append-only, service-role-only verification ledger (AC payment requirement #9).
CREATE TABLE IF NOT EXISTS public.payment_verification_logs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id        UUID REFERENCES public.student_payments(id) ON DELETE SET NULL,
  reference         VARCHAR NOT NULL,
  gateway           VARCHAR(32) NOT NULL,
  gateway_status    VARCHAR,
  amount_minor      NUMERIC,
  currency_code     CHAR(3),
  caller_kind       VARCHAR NOT NULL CHECK (caller_kind IN ('jwt','webhook')),
  outcome           VARCHAR NOT NULL CHECK (outcome IN ('verified','rejected','already_verified')),
  detail            TEXT,
  verified_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_verification_logs_payment
  ON public.payment_verification_logs(payment_id);
ALTER TABLE public.payment_verification_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_verification_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.payment_verification_logs TO service_role;

-- ── 3b. RLS-safe identity helpers ──────────────────────────
-- Direct cross-table subqueries on `students` inside RLS expressions create
-- infinite recursion (students -> semester_registrations -> students, and
-- students -> lecturers -> students). These SECURITY DEFINER helpers run as
-- the table owner, bypass RLS, and expose only a boolean. They carry the
-- same Phase 0 invariants: restricted search_path, explicit auth check,
-- minimum EXECUTE grant, no PII projection.
CREATE OR REPLACE FUNCTION public.is_own_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND s.supabase_uid = auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.is_own_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_own_student(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_ward_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND s.parent_supabase_uid = auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.is_ward_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_ward_student(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lecturer_teaches_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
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
END $$;
REVOKE ALL ON FUNCTION public.lecturer_teaches_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lecturer_teaches_student(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_sees_lecturer(p_lecturer_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_lecturer_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.semester_registrations sr ON sr.student_id = s.id
    JOIN public.courses c ON c.id = sr.course_id
    WHERE s.supabase_uid = auth.uid()
      AND c.lecturer_id = p_lecturer_id
  );
END $$;
REVOKE ALL ON FUNCTION public.student_sees_lecturer(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_sees_lecturer(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_enrolled_in_course(p_course_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_course_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.semester_registrations sr ON sr.student_id = s.id
    WHERE s.supabase_uid = auth.uid()
      AND sr.course_id = p_course_id
      AND sr.status = 'registered'
  );
END $$;
REVOKE ALL ON FUNCTION public.student_enrolled_in_course(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_enrolled_in_course(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_super_admin()
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.supabase_uid = auth.uid() AND a.role = 'super_admin' AND a.is_active = TRUE
  );
END $$;
REVOKE ALL ON FUNCTION public.is_active_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_super_admin() TO authenticated, service_role;

-- ── 4. Least-Privilege Table Grants & RLS Policies (Non-Weakening) ────────
-- Close broad default anon/PUBLIC table grants across all public tenant tables
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', r.tablename);
    IF r.tablename IN ('faculties', 'departments', 'health') THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon, authenticated', r.tablename);
    ELSIF r.tablename IN ('payment_gateway_secrets', 'payment_verification_logs', 'schema_migrations') THEN
      NULL; -- strictly service_role only
    ELSIF r.tablename = 'student_payments' THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', r.tablename); -- writes exclusively via initiate_student_payment RPC / Edge
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', r.tablename);
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Ensure RLS is ON for all tenant tables including new course_materials
ALTER TABLE public.course_materials ENABLE ROW LEVEL SECURITY;

-- 4a. org_settings: ONLY active admins read/write raw org_settings table
DROP POLICY IF EXISTS auth_read_org_settings  ON public.org_settings;
DROP POLICY IF EXISTS admin_read_org_settings ON public.org_settings;
DROP POLICY IF EXISTS admin_write_org_settings ON public.org_settings;

CREATE POLICY admin_read_org_settings ON public.org_settings
  FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );

CREATE POLICY admin_write_org_settings ON public.org_settings
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );

-- 4b. payment_gateways: ONLY active admins (drop BOTH live and Phase 0 policy names)
DROP POLICY IF EXISTS admin_only_payment_gateways ON public.payment_gateways;
DROP POLICY IF EXISTS admin_manage_gateways       ON public.payment_gateways;
CREATE POLICY admin_manage_gateways ON public.payment_gateways
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );

-- 4c. admin_users: close privilege escalation (admins_can_insert) & block self role escalation
DROP POLICY IF EXISTS admins_read_self         ON public.admin_users;
DROP POLICY IF EXISTS admins_can_insert        ON public.admin_users;
DROP POLICY IF EXISTS admins_update_own        ON public.admin_users;
DROP POLICY IF EXISTS super_admin_read_admins  ON public.admin_users;
DROP POLICY IF EXISTS super_admin_insert_admins ON public.admin_users;

CREATE POLICY admins_read_self ON public.admin_users
  FOR SELECT
  USING ((supabase_uid = auth.uid() AND is_active = TRUE) OR public.is_active_super_admin());

CREATE POLICY super_admin_insert_admins ON public.admin_users
  FOR INSERT
  WITH CHECK (auth.role() = 'service_role' OR public.is_active_super_admin());

CREATE POLICY admins_update_own ON public.admin_users
  FOR UPDATE
  USING (supabase_uid = auth.uid() AND is_active = TRUE)
  WITH CHECK (supabase_uid = auth.uid());

CREATE OR REPLACE FUNCTION public.guard_admin_self_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    RETURN NEW;
  END IF;
  IF (NEW.role IS DISTINCT FROM OLD.role
      OR NEW.is_active IS DISTINCT FROM OLD.is_active
      OR NEW.supabase_uid IS DISTINCT FROM OLD.supabase_uid
      OR NEW.email IS DISTINCT FROM OLD.email)
     AND NOT public.is_active_super_admin() THEN
    RAISE EXCEPTION 'Unauthorized: cannot self-modify admin role, email, uid, or active flag'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_admin_self_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_admin_self_update() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_guard_admin_self_update ON public.admin_users;
CREATE TRIGGER trg_guard_admin_self_update
  BEFORE UPDATE ON public.admin_users
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_admin_self_update();

-- 4d. students: drop ALL live legacy policies (including lecturer_read_students & parent_read_wards!)
--     isolate Parent & Lecturer access, and add column-guarded self profile update for students.
DROP POLICY IF EXISTS student_read_own               ON public.students;
DROP POLICY IF EXISTS student_update_own_profile     ON public.students;
DROP POLICY IF EXISTS student_insert_self            ON public.students;
DROP POLICY IF EXISTS admin_all_students             ON public.students;
DROP POLICY IF EXISTS lecturer_read_students         ON public.students;
DROP POLICY IF EXISTS lecturer_read_enrolled_students ON public.students;
DROP POLICY IF EXISTS parent_read_wards              ON public.students;
DROP POLICY IF EXISTS parent_read_own_wards          ON public.students;

CREATE POLICY student_read_own ON public.students
  FOR SELECT
  USING (supabase_uid = auth.uid());

CREATE POLICY student_update_own_profile ON public.students
  FOR UPDATE
  USING (supabase_uid = auth.uid())
  WITH CHECK (supabase_uid = auth.uid());

CREATE POLICY admin_all_students ON public.students
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );

CREATE POLICY lecturer_read_enrolled_students ON public.students
  FOR SELECT
  USING (public.lecturer_teaches_student(students.id));

CREATE POLICY parent_read_own_wards ON public.students
  FOR SELECT
  USING (parent_supabase_uid = auth.uid());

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

DROP TRIGGER IF EXISTS trg_guard_student_self_update ON public.students;
CREATE TRIGGER trg_guard_student_self_update
  BEFORE UPDATE ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_student_self_update();

-- 4e. results: parent read published wards; lecturer own unlocked unpublished courses only
DROP POLICY IF EXISTS student_read_own_published_results    ON public.results;
DROP POLICY IF EXISTS parent_read_ward_results              ON public.results;
DROP POLICY IF EXISTS parent_read_own_ward_published_results ON public.results;
DROP POLICY IF EXISTS lecturer_manage_results              ON public.results;
DROP POLICY IF EXISTS admin_all_results                    ON public.results;

CREATE POLICY student_read_own_published_results ON public.results
  FOR SELECT
  USING (published = TRUE AND public.is_own_student(student_id));

CREATE POLICY parent_read_own_ward_published_results ON public.results
  FOR SELECT
  USING (published = TRUE AND public.is_ward_student(student_id));

CREATE POLICY lecturer_manage_results ON public.results
  FOR ALL
  USING (
    is_locked = FALSE
    AND published = FALSE
    AND EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = results.course_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  )
  WITH CHECK (
    is_locked = FALSE
    AND published = FALSE
    AND EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = results.course_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  );

CREATE POLICY admin_all_results ON public.results
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );

-- 4f. attendance_records & qr_codes: remove ALL legacy student direct INSERT & cross-course lecturer reads
DROP POLICY IF EXISTS admin_all_attendance                 ON public.attendance_records;
DROP POLICY IF EXISTS admin_read_attendance                ON public.attendance_records;
DROP POLICY IF EXISTS lecturer_read_all_attendance         ON public.attendance_records;
DROP POLICY IF EXISTS parent_read_ward_attendance          ON public.attendance_records;
DROP POLICY IF EXISTS parent_read_own_ward_attendance      ON public.attendance_records;
DROP POLICY IF EXISTS student_insert_own_attendance        ON public.attendance_records;
DROP POLICY IF EXISTS student_mark_attendance              ON public.attendance_records;
DROP POLICY IF EXISTS student_read_own_attendance          ON public.attendance_records;
DROP POLICY IF EXISTS lecturer_read_course_attendance      ON public.attendance_records;
DROP POLICY IF EXISTS lecturer_insert_course_attendance    ON public.attendance_records;
DROP POLICY IF EXISTS lecturer_update_course_attendance    ON public.attendance_records;

CREATE POLICY student_read_own_attendance ON public.attendance_records
  FOR SELECT
  USING (public.is_own_student(student_id));

CREATE POLICY parent_read_own_ward_attendance ON public.attendance_records
  FOR SELECT
  USING (public.is_ward_student(student_id));

CREATE POLICY admin_read_attendance ON public.attendance_records
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

CREATE POLICY lecturer_read_course_attendance ON public.attendance_records
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = attendance_records.course_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  );

CREATE POLICY lecturer_insert_course_attendance ON public.attendance_records
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = attendance_records.course_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  );

CREATE POLICY lecturer_update_course_attendance ON public.attendance_records
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = attendance_records.course_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = attendance_records.course_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS lecturer_manage_qr     ON public.qr_codes;
DROP POLICY IF EXISTS student_read_active_qr ON public.qr_codes;

CREATE POLICY lecturer_manage_qr ON public.qr_codes
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = qr_codes.course_id
        AND l.id = qr_codes.lecturer_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = qr_codes.course_id
        AND l.id = qr_codes.lecturer_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );

CREATE POLICY student_read_active_qr ON public.qr_codes
  FOR SELECT
  USING (auth.uid() IS NOT NULL AND is_active = TRUE AND expires_at > NOW());

-- 4g. student_payments: ZERO direct client INSERT/UPDATE/DELETE (anti-fabrication)
DROP POLICY IF EXISTS student_manage_own_payments    ON public.student_payments;
DROP POLICY IF EXISTS student_read_own_payments      ON public.student_payments;
DROP POLICY IF EXISTS parent_read_ward_payments      ON public.student_payments;
DROP POLICY IF EXISTS parent_read_own_ward_payments  ON public.student_payments;
DROP POLICY IF EXISTS admin_read_payments            ON public.student_payments;

CREATE POLICY student_read_own_payments ON public.student_payments
  FOR SELECT
  USING (public.is_own_student(student_id));

CREATE POLICY parent_read_own_ward_payments ON public.student_payments
  FOR SELECT
  USING (public.is_ward_student(student_id));

CREATE POLICY admin_read_payments ON public.student_payments
  FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- 4h. lecturers: drop live auth_read_active_lecturers PII leak, enforce scoped self/student/admin reads + guarded avatar update
DROP POLICY IF EXISTS auth_read_active_lecturers   ON public.lecturers;
DROP POLICY IF EXISTS lecturer_read_self           ON public.lecturers;
DROP POLICY IF EXISTS lecturer_update_own_profile  ON public.lecturers;
DROP POLICY IF EXISTS admin_write_lecturers        ON public.lecturers;

CREATE POLICY lecturer_read_self ON public.lecturers
  FOR SELECT
  USING (
    supabase_uid = auth.uid()
    OR public.student_sees_lecturer(lecturers.id)
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );

CREATE POLICY lecturer_update_own_profile ON public.lecturers
  FOR UPDATE
  USING (supabase_uid = auth.uid() AND is_active = TRUE)
  WITH CHECK (supabase_uid = auth.uid() AND is_active = TRUE);

CREATE POLICY admin_write_lecturers ON public.lecturers
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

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

DROP TRIGGER IF EXISTS trg_guard_lecturer_self_update ON public.lecturers;
CREATE TRIGGER trg_guard_lecturer_self_update
  BEFORE UPDATE ON public.lecturers
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_lecturer_self_update();

-- Break the semester_registrations <-> students RLS recursion cycle & enforce active lecturer check
DROP POLICY IF EXISTS student_manage_own_regs   ON public.semester_registrations;
DROP POLICY IF EXISTS lecturer_read_course_regs ON public.semester_registrations;
CREATE POLICY student_manage_own_regs ON public.semester_registrations
  FOR ALL
  USING (public.is_own_student(student_id))
  WITH CHECK (public.is_own_student(student_id));
CREATE POLICY lecturer_read_course_regs ON public.semester_registrations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = semester_registrations.course_id
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  );

-- 4i. Enforce is_active = TRUE across admin tables, scope course_edit_requests, courses lock & notifications
DROP POLICY IF EXISTS admin_all_regs                 ON public.semester_registrations;
DROP POLICY IF EXISTS auth_read_courses              ON public.courses;
DROP POLICY IF EXISTS lecturer_lock_own_course       ON public.courses;
DROP POLICY IF EXISTS admin_write_courses            ON public.courses;
DROP POLICY IF EXISTS public_read_faculties          ON public.faculties;
DROP POLICY IF EXISTS auth_read_faculties            ON public.faculties;
DROP POLICY IF EXISTS public_read_active_depts       ON public.departments;
DROP POLICY IF EXISTS admin_read_all_depts           ON public.departments;
DROP POLICY IF EXISTS auth_read_departments          ON public.departments;
DROP POLICY IF EXISTS auth_read_published_news       ON public.news;
DROP POLICY IF EXISTS auth_read_news                 ON public.news;
DROP POLICY IF EXISTS auth_read_published_announcements ON public.announcements;
DROP POLICY IF EXISTS auth_read_announcements        ON public.announcements;
DROP POLICY IF EXISTS auth_read_active_fees          ON public.fee_structure;
DROP POLICY IF EXISTS auth_read_fee_structure        ON public.fee_structure;
DROP POLICY IF EXISTS admin_write_faculties          ON public.faculties;
DROP POLICY IF EXISTS admin_write_depts              ON public.departments;
DROP POLICY IF EXISTS admin_write_fees               ON public.fee_structure;
DROP POLICY IF EXISTS admin_write_fee_types          ON public.fee_types;
DROP POLICY IF EXISTS admin_write_timetable          ON public.timetable;
DROP POLICY IF EXISTS admin_manage_timetable         ON public.timetable;
DROP POLICY IF EXISTS auth_read_timetable            ON public.timetable;
DROP POLICY IF EXISTS admin_manage_exam_timetable    ON public.exam_timetable;
DROP POLICY IF EXISTS admin_manage_academic_sessions ON public.academic_sessions;
DROP POLICY IF EXISTS admin_manage_semesters         ON public.semesters;
DROP POLICY IF EXISTS admin_manage_announcements     ON public.announcements;
DROP POLICY IF EXISTS admin_manage_course_departments ON public.course_departments;
DROP POLICY IF EXISTS admin_manage_grading_system    ON public.grading_system;
DROP POLICY IF EXISTS admin_all_news                 ON public.news;
DROP POLICY IF EXISTS admin_manage_elections         ON public.elections;
DROP POLICY IF EXISTS admin_manage_candidates        ON public.election_candidates;
DROP POLICY IF EXISTS student_nominate_self          ON public.election_candidates;
DROP POLICY IF EXISTS auth_read_election_candidates  ON public.election_candidates;
DROP POLICY IF EXISTS auth_read_candidates           ON public.election_candidates;
DROP POLICY IF EXISTS admin_manage_votes             ON public.election_votes;
DROP POLICY IF EXISTS admin_read_all_votes           ON public.election_votes;
DROP POLICY IF EXISTS student_cast_vote              ON public.election_votes;
DROP POLICY IF EXISTS student_read_own_vote          ON public.election_votes;
DROP POLICY IF EXISTS student_vote                   ON public.election_votes;
DROP POLICY IF EXISTS student_read_votes             ON public.election_votes;
DROP POLICY IF EXISTS admin_manage_clearance         ON public.clearance_items;
DROP POLICY IF EXISTS admin_manage_social_posts      ON public.social_posts;
DROP POLICY IF EXISTS admin_manage_post_comments     ON public.post_comments;
DROP POLICY IF EXISTS admin_manage_edit_requests     ON public.course_edit_requests;
DROP POLICY IF EXISTS lecturer_manage_edit_requests  ON public.course_edit_requests;
DROP POLICY IF EXISTS lecturer_manage_course_edit_requests ON public.course_edit_requests;
DROP POLICY IF EXISTS student_manage_own_edit_requests ON public.course_edit_requests;

CREATE POLICY admin_all_regs         ON public.semester_registrations FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_courses      ON public.courses FOR SELECT USING (auth.uid() IS NOT NULL AND (is_active = TRUE OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)));
CREATE POLICY admin_write_courses    ON public.courses FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY lecturer_lock_own_course ON public.courses
  FOR UPDATE
  USING (
    EXISTS (SELECT 1 FROM public.lecturers l WHERE l.id = courses.lecturer_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE)
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.lecturers l WHERE l.id = courses.lecturer_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE)
  );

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

DROP TRIGGER IF EXISTS trg_guard_course_lecturer_update ON public.courses;
CREATE TRIGGER trg_guard_course_lecturer_update
  BEFORE UPDATE ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_course_lecturer_update();

CREATE POLICY public_read_faculties     ON public.faculties             FOR SELECT TO anon, authenticated USING (TRUE);
CREATE POLICY admin_write_faculties     ON public.faculties             FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY public_read_active_depts  ON public.departments           FOR SELECT TO anon, authenticated USING (is_active = TRUE);
CREATE POLICY admin_read_all_depts      ON public.departments           FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_write_depts         ON public.departments           FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_fee_structure   ON public.fee_structure         FOR SELECT USING (auth.uid() IS NOT NULL AND (is_active = TRUE OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)));
CREATE POLICY admin_write_fees          ON public.fee_structure         FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_write_fee_types     ON public.fee_types             FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_timetable       ON public.timetable             FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY admin_write_timetable     ON public.timetable             FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_exam_timetable    ON public.exam_timetable    FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_academic_sessions ON public.academic_sessions FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_semesters         ON public.semesters         FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_announcements        ON public.announcements     FOR SELECT USING (auth.uid() IS NOT NULL AND (is_published = TRUE OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)));
CREATE POLICY admin_manage_announcements     ON public.announcements     FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_course_departments ON public.course_departments FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_grading_system    ON public.grading_system    FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_news                 ON public.news              FOR SELECT USING (auth.uid() IS NOT NULL AND (is_published = TRUE OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)));
CREATE POLICY admin_all_news                 ON public.news              FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_elections         ON public.elections         FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY auth_read_candidates           ON public.election_candidates FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY admin_manage_candidates        ON public.election_candidates FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_votes     ON public.election_votes         FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY student_cast_vote      ON public.election_votes         FOR INSERT WITH CHECK (public.is_own_student(voter_id));
CREATE POLICY student_read_own_vote  ON public.election_votes         FOR SELECT USING (public.is_own_student(voter_id));
CREATE POLICY admin_manage_clearance ON public.clearance_items        FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_social_posts ON public.social_posts        FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY admin_manage_post_comments ON public.post_comments      FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- Scoped course_edit_requests: student own; active admin all; active lecturer own course ONLY
CREATE POLICY admin_manage_edit_requests ON public.course_edit_requests
  FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));
CREATE POLICY student_manage_own_edit_requests ON public.course_edit_requests
  FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));
CREATE POLICY lecturer_manage_course_edit_requests ON public.course_edit_requests
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE (c.id = course_edit_requests.old_course_id OR c.id = course_edit_requests.new_course_id)
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE (c.id = course_edit_requests.old_course_id OR c.id = course_edit_requests.new_course_id)
        AND l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
    )
  );

-- course_materials RLS
DROP POLICY IF EXISTS admin_manage_materials    ON public.course_materials;
DROP POLICY IF EXISTS lecturer_manage_materials ON public.course_materials;
DROP POLICY IF EXISTS student_read_materials    ON public.course_materials;

CREATE POLICY admin_manage_materials ON public.course_materials
  FOR ALL USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

CREATE POLICY lecturer_manage_materials ON public.course_materials
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.lecturers l
      JOIN public.courses c ON c.lecturer_id = l.id
      WHERE l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
        AND l.id = course_materials.lecturer_id
        AND c.id = course_materials.course_id
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.lecturers l
      JOIN public.courses c ON c.lecturer_id = l.id
      WHERE l.supabase_uid = auth.uid()
        AND l.is_active = TRUE
        AND l.id = course_materials.lecturer_id
        AND c.id = course_materials.course_id
    )
  );

CREATE POLICY student_read_materials ON public.course_materials
  FOR SELECT
  USING (public.student_enrolled_in_course(course_materials.course_id));

-- Also break recursion in social/clearance/notifications/chat policies inherited from the
-- live tenant baseline & drop all legacy policy names so zero permissive OR-bypasses survive.
DROP POLICY IF EXISTS student_read_clearance        ON public.clearance_items;
DROP POLICY IF EXISTS student_read_own_clearance    ON public.clearance_items;
CREATE POLICY student_read_clearance ON public.clearance_items
  FOR SELECT USING (public.is_own_student(student_id));

DROP POLICY IF EXISTS student_write_post            ON public.social_posts;
DROP POLICY IF EXISTS student_insert_own_post       ON public.social_posts;
DROP POLICY IF EXISTS student_update_own_post       ON public.social_posts;
DROP POLICY IF EXISTS student_delete_own_post       ON public.social_posts;
CREATE POLICY student_write_post ON public.social_posts
  FOR INSERT WITH CHECK (public.is_own_student(student_id));
CREATE POLICY student_update_own_post ON public.social_posts
  FOR UPDATE USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));
CREATE POLICY student_delete_own_post ON public.social_posts
  FOR DELETE USING (public.is_own_student(student_id));

DROP POLICY IF EXISTS auth_manage_likes             ON public.post_likes;
DROP POLICY IF EXISTS student_manage_own_like       ON public.post_likes;
CREATE POLICY auth_manage_likes ON public.post_likes
  FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));

DROP POLICY IF EXISTS auth_manage_comments          ON public.post_comments;
DROP POLICY IF EXISTS student_insert_own_comment    ON public.post_comments;
DROP POLICY IF EXISTS student_delete_own_comment    ON public.post_comments;
CREATE POLICY auth_manage_comments ON public.post_comments
  FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));

-- Notifications: active admin manages all; user reads own/broadcast; student marks own is_read only
DROP POLICY IF EXISTS admin_manage_notifications              ON public.notifications;
DROP POLICY IF EXISTS auth_read_notifications                 ON public.notifications;
DROP POLICY IF EXISTS student_mark_own_notifications_read     ON public.notifications;

CREATE POLICY admin_manage_notifications ON public.notifications
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

CREATE POLICY auth_read_notifications ON public.notifications
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND (user_id IS NULL OR public.is_own_student(user_id) OR user_id = auth.uid())
  );

CREATE POLICY student_mark_own_notifications_read ON public.notifications
  FOR UPDATE
  USING (public.is_own_student(user_id) OR user_id = auth.uid())
  WITH CHECK (public.is_own_student(user_id) OR user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.guard_notification_read_only_update()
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
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.message IS DISTINCT FROM OLD.message
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.action_url IS DISTINCT FROM OLD.action_url
     OR NEW.attachment_url IS DISTINCT FROM OLD.attachment_url
     OR NEW.attachment_type IS DISTINCT FROM OLD.attachment_type THEN
    RAISE EXCEPTION 'Unauthorized: non-admin users may only toggle is_read on notifications'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_notification_read_only_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_notification_read_only_update() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_guard_notification_read_only_update ON public.notifications;
CREATE TRIGGER trg_guard_notification_read_only_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_notification_read_only_update();

-- Chat messages: strictly course group (enrolled student/lecturer) OR direct sender/receiver/admin
DROP POLICY IF EXISTS auth_read_own_chat_messages ON public.chat_messages;
DROP POLICY IF EXISTS auth_insert_own_chat_message ON public.chat_messages;
DROP POLICY IF EXISTS auth_update_own_chat_message ON public.chat_messages;
DROP POLICY IF EXISTS auth_read_chat ON public.chat_messages;
DROP POLICY IF EXISTS auth_send_chat ON public.chat_messages;

CREATE POLICY auth_read_own_chat_messages ON public.chat_messages
  FOR SELECT
  USING (
    public.is_own_student(sender_id)
    OR public.is_own_student(receiver_id)
    OR sender_id IN (SELECT id FROM public.lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
    OR receiver_id IN (SELECT id FROM public.lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
    OR (course_id IS NOT NULL AND public.student_enrolled_in_course(course_id))
    OR (course_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.courses c JOIN public.lecturers l ON l.id = c.lecturer_id
      WHERE c.id = chat_messages.course_id AND l.supabase_uid = auth.uid() AND l.is_active = TRUE
    ))
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );

CREATE POLICY auth_insert_own_chat_message ON public.chat_messages
  FOR INSERT
  WITH CHECK (
    (
      public.is_own_student(sender_id)
      AND (course_id IS NULL OR public.student_enrolled_in_course(course_id))
    )
    OR (
      sender_id IN (SELECT id FROM public.lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
      AND (
        course_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.id = chat_messages.course_id AND c.lecturer_id = chat_messages.sender_id
        )
      )
    )
  );

CREATE POLICY auth_update_own_chat_message ON public.chat_messages
  FOR UPDATE
  USING (
    public.is_own_student(receiver_id)
    OR receiver_id IN (SELECT id FROM public.lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
  )
  WITH CHECK (
    public.is_own_student(receiver_id)
    OR receiver_id IN (SELECT id FROM public.lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
  );

-- Restrict student calendar reads strictly to published events (drop legacy auth_read_academic_calendar!)
DROP POLICY IF EXISTS auth_read_academic_calendar     ON public.academic_calendar;
DROP POLICY IF EXISTS auth_read_calendar              ON public.academic_calendar;
DROP POLICY IF EXISTS admin_manage_academic_calendar  ON public.academic_calendar;
CREATE POLICY auth_read_calendar ON public.academic_calendar
  FOR SELECT
  USING (
    (auth.uid() IS NOT NULL AND is_published = TRUE)
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
  );
CREATE POLICY admin_manage_academic_calendar ON public.academic_calendar
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE));

-- Storage buckets & RLS hardening (add missing course-materials bucket; remove anonymous public write policies)
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('avatars',          'avatars',          TRUE, 5242880,  ARRAY['image/jpeg','image/png','image/webp','image/gif']),
      ('profile-photos',   'profile-photos',   TRUE, 5242880,  ARRAY['image/jpeg','image/png','image/webp']),
      ('announcements',    'announcements',    TRUE, 20971520, ARRAY['image/jpeg','image/png','image/webp','application/pdf']),
      ('id-photos',        'id-photos',        TRUE, 5242880,  ARRAY['image/jpeg','image/png','image/webp']),
      ('course-materials', 'course-materials', TRUE, 20971520, ARRAY['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','image/jpeg','image/png'])
    ON CONFLICT (id) DO NOTHING;

    DROP POLICY IF EXISTS "Authenticated upload announcements" ON storage.objects;
    DROP POLICY IF EXISTS "Authenticated update announcements" ON storage.objects;
    DROP POLICY IF EXISTS "Authenticated upload avatars"       ON storage.objects;
    DROP POLICY IF EXISTS "Authenticated update avatars"       ON storage.objects;
    DROP POLICY IF EXISTS "Authenticated upload id-photos"     ON storage.objects;
    DROP POLICY IF EXISTS "Authenticated update id-photos"     ON storage.objects;
    DROP POLICY IF EXISTS "Public read announcements"          ON storage.objects;
    DROP POLICY IF EXISTS "Public read avatars"                ON storage.objects;
    DROP POLICY IF EXISTS "Public read id-photos"              ON storage.objects;
    DROP POLICY IF EXISTS "auth_upload_avatars"                ON storage.objects;
    DROP POLICY IF EXISTS "auth_update_avatars"                ON storage.objects;
    DROP POLICY IF EXISTS "admin_manage_announcements_obj"     ON storage.objects;
    DROP POLICY IF EXISTS "admin_manage_id_photos_obj"         ON storage.objects;
    DROP POLICY IF EXISTS "lecturer_manage_course_materials"   ON storage.objects;
    DROP POLICY IF EXISTS "public_read_course_materials"       ON storage.objects;

    -- Public asset URL reads (for images/handout links already resolved via getPublicUrl)
    CREATE POLICY "Public read announcements"    ON storage.objects FOR SELECT TO public USING (bucket_id = 'announcements');
    CREATE POLICY "Public read avatars"          ON storage.objects FOR SELECT TO public USING (bucket_id = 'avatars');
    CREATE POLICY "Public read id-photos"        ON storage.objects FOR SELECT TO public USING (bucket_id = 'id-photos');
    CREATE POLICY "public_read_course_materials" ON storage.objects FOR SELECT TO public USING (bucket_id = 'course-materials');

    -- STRICTLY authenticated writes (ZERO anonymous storage writes/overwrites)
    CREATE POLICY "auth_upload_avatars" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id IN ('avatars', 'profile-photos'));

    CREATE POLICY "auth_update_avatars" ON storage.objects
      FOR UPDATE TO authenticated
      USING (bucket_id IN ('avatars', 'profile-photos'))
      WITH CHECK (bucket_id IN ('avatars', 'profile-photos'));

    CREATE POLICY "admin_manage_announcements_obj" ON storage.objects
      FOR ALL TO authenticated
      USING (
        bucket_id = 'announcements'
        AND EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
      )
      WITH CHECK (
        bucket_id = 'announcements'
        AND EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
      );

    CREATE POLICY "admin_manage_id_photos_obj" ON storage.objects
      FOR ALL TO authenticated
      USING (
        bucket_id = 'id-photos'
        AND EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
      )
      WITH CHECK (
        bucket_id = 'id-photos'
        AND EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
      );

    CREATE POLICY "lecturer_manage_course_materials" ON storage.objects
      FOR ALL TO authenticated
      USING (
        bucket_id = 'course-materials'
        AND (
          EXISTS (SELECT 1 FROM public.lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE)
          OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
        )
      )
      WITH CHECK (
        bucket_id = 'course-materials'
        AND (
          EXISTS (SELECT 1 FROM public.lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE)
          OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
        )
      );
  END IF;
END $$;

-- ── 5. Authoritative SECURITY DEFINER Functions ────────────

-- 5a. Drop legacy 6-column live lookup_student_by_matric(text) signature before replacing return type
DROP FUNCTION IF EXISTS public.lookup_student_by_matric(TEXT);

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
  WHERE upper(trim(s.matric_number)) = v_clean
    AND s.status <> 'rejected'
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_student_by_matric(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_student_by_matric(TEXT) TO anon, authenticated, service_role;

-- 5b. register_student(...) -> JSONB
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
  -- Authorize caller against real auth.users identity (handles email-confirmation pre-session signup)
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
    p_supabase_uid,
    v_matric,
    v_email,
    trim(p_first_name),
    trim(p_last_name),
    lower(trim(COALESCE(p_gender, 'other'))),
    trim(p_level),
    p_department_id,
    COALESCE(NULLIF(trim(p_current_session), ''), '2024/2025'),
    COALESCE(NULLIF(trim(p_current_session), ''), '2024/2025'),
    p_date_of_birth,
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    v_parent,
    'pending',   -- Always forced server-side
    FALSE
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object('success', TRUE, 'student_id', v_id, 'status', 'pending');
END;
$$;

REVOKE ALL ON FUNCTION public.register_student(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_student(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, TEXT, TEXT) TO anon, authenticated, service_role;

-- 5c. Canonical claim_institution_account(p_role TEXT)
CREATE OR REPLACE FUNCTION public.claim_institution_account(p_role TEXT)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_verified_email TEXT;
  v_confirmed_at  TIMESTAMPTZ;
  v_clean_role    TEXT := lower(trim(COALESCE(p_role, '')));
  v_claimed       INT  := 0;
  v_rec_id        UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF v_clean_role NOT IN ('admin', 'lecturer', 'parent', 'student') THEN
    RAISE EXCEPTION 'Invalid claim role: %', p_role USING ERRCODE = '22023';
  END IF;

  -- Require verified email directly from auth.users (never unverified client claim)
  SELECT u.email, u.email_confirmed_at
  INTO v_verified_email, v_confirmed_at
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_verified_email IS NULL OR v_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Email must be confirmed before claiming an institutional account'
      USING ERRCODE = '42501';
  END IF;

  v_verified_email := lower(trim(v_verified_email));

  IF v_clean_role = 'admin' THEN
    UPDATE public.admin_users
    SET supabase_uid = v_uid
    WHERE lower(trim(email)) = v_verified_email
      AND supabase_uid IS NULL
      AND is_active = TRUE
    RETURNING id INTO v_rec_id;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;

  ELSIF v_clean_role = 'lecturer' THEN
    UPDATE public.lecturers
    SET supabase_uid = v_uid, updated_at = NOW()
    WHERE lower(trim(email)) = v_verified_email
      AND supabase_uid IS NULL
      AND is_active = TRUE
    RETURNING id INTO v_rec_id;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;

  ELSIF v_clean_role = 'student' THEN
    UPDATE public.students
    SET supabase_uid = v_uid, email_verified = TRUE, updated_at = NOW()
    WHERE lower(trim(email)) = v_verified_email
      AND supabase_uid IS NULL
      AND status <> 'rejected'
    RETURNING id INTO v_rec_id;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;

  ELSIF v_clean_role = 'parent' THEN
    UPDATE public.students
    SET parent_supabase_uid = v_uid, updated_at = NOW()
    WHERE lower(trim(parent_email)) = v_verified_email
      AND parent_supabase_uid IS NULL
      AND status = 'active';
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
  END IF;

  IF v_claimed = 0 THEN
    RAISE EXCEPTION 'No unclaimed active % record found for verified email', v_clean_role
      USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'success',       TRUE,
    'role',          v_clean_role,
    'claimed_count', v_claimed,
    'record_id',     v_rec_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_institution_account(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_institution_account(TEXT) TO authenticated, service_role;

-- 5d. record_qr_attendance(...) -> JSONB
CREATE OR REPLACE FUNCTION public.record_qr_attendance(
  p_qr_id      UUID,
  p_course_id  UUID,
  p_class_date DATE,
  p_device_id  TEXT
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_student_id UUID;
  v_course_name TEXT;
  v_device_owner UUID;
  v_att_id     UUID;
  v_att_status VARCHAR;
  v_clean_dev  TEXT := NULLIF(trim(COALESCE(p_device_id, '')), '');
  v_qr         RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF v_clean_dev IS NULL THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'missing_device_id', 'message', 'Device identifier missing.');
  END IF;

  SELECT s.id INTO v_student_id
  FROM public.students s
  WHERE s.supabase_uid = v_uid AND s.status = 'active'
  LIMIT 1;

  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Active student profile not found for caller' USING ERRCODE = '42501';
  END IF;

  SELECT q.id, q.course_id, q.class_date, q.expires_at, q.is_active,
         c.course_code || ' — ' || c.course_name AS cname
  INTO v_qr
  FROM public.qr_codes q
  JOIN public.courses c ON c.id = q.course_id
  WHERE q.id = p_qr_id
  FOR UPDATE OF q;

  IF v_qr.id IS NULL OR v_qr.is_active = FALSE THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'qr_inactive', 'message', 'QR code not found or deactivated.');
  END IF;

  IF v_qr.course_id <> p_course_id OR v_qr.class_date <> p_class_date THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'qr_mismatch', 'message', 'QR code does not match this class session.');
  END IF;

  IF v_qr.expires_at IS NOT NULL AND v_qr.expires_at < NOW() THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'qr_expired', 'message', 'This QR code has expired.');
  END IF;

  v_course_name := v_qr.cname;

  -- Require course registration
  IF NOT EXISTS (
    SELECT 1 FROM public.semester_registrations sr
    WHERE sr.student_id = v_student_id
      AND sr.course_id  = p_course_id
      AND sr.status     = 'registered'
  ) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'not_registered', 'course_name', v_course_name, 'message', 'You are not registered for this course.');
  END IF;

  -- Device anti-proxy uniqueness check per course/date
  SELECT a.student_id INTO v_device_owner
  FROM public.attendance_records a
  WHERE a.device_id  = v_clean_dev
    AND a.course_id  = p_course_id
    AND a.class_date = p_class_date
  LIMIT 1;

  IF v_device_owner IS NOT NULL AND v_device_owner <> v_student_id THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'device_used', 'course_name', v_course_name, 'message', 'This device was already used by another student for this class today.');
  END IF;

  SELECT a.id, a.status INTO v_att_id, v_att_status
  FROM public.attendance_records a
  WHERE a.student_id = v_student_id
    AND a.course_id  = p_course_id
    AND a.class_date = p_class_date
  LIMIT 1;

  IF v_att_id IS NOT NULL THEN
    IF v_att_status = 'present' THEN
      RETURN jsonb_build_object('success', TRUE, 'already_marked', TRUE, 'course_name', v_course_name, 'message', 'Your attendance was already marked for this class today.');
    END IF;

    UPDATE public.attendance_records
    SET status = 'present', device_id = v_clean_dev, qr_code_id = p_qr_id
    WHERE id = v_att_id;
  ELSE
    INSERT INTO public.attendance_records (
      student_id, course_id, qr_code_id, class_date, status, device_id
    ) VALUES (
      v_student_id, p_course_id, p_qr_id, p_class_date, 'present', v_clean_dev
    );
  END IF;

  UPDATE public.qr_codes
  SET used_count = COALESCE(used_count, 0) + 1
  WHERE id = p_qr_id;

  RETURN jsonb_build_object('success', TRUE, 'already_marked', FALSE, 'course_name', v_course_name, 'message', 'Your attendance has been successfully recorded.');
END;
$$;

REVOKE ALL ON FUNCTION public.record_qr_attendance(UUID, UUID, DATE, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_qr_attendance(UUID, UUID, DATE, TEXT) TO authenticated, service_role;

-- 5e. initiate_student_payment(...) -> JSONB (server-priced anti-fabrication)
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
  v_uid   UUID := auth.uid();
  v_fee   RECORD;
  v_ref   TEXT;
  v_id    UUID;
  v_gw    TEXT := lower(trim(COALESCE(p_gateway, 'paystack')));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Caller must own p_student_id as student, parent, or active admin
  IF NOT (
    EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND (s.supabase_uid = v_uid OR s.parent_supabase_uid = v_uid))
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE)
  ) THEN
    RAISE EXCEPTION 'Unauthorized payment initiation for target student' USING ERRCODE = '42501';
  END IF;

  -- Fetch authoritative fee amount & metadata from database (never trust client price)
  SELECT f.id, f.fee_type_id, f.amount, f.session, f.semester
  INTO v_fee
  FROM public.fee_structure f
  WHERE f.id = p_fee_structure_id
    AND f.is_active = TRUE;

  IF v_fee.id IS NULL OR v_fee.amount IS NULL OR v_fee.amount <= 0 THEN
    RAISE EXCEPTION 'Active positive fee item not found' USING ERRCODE = 'P0002';
  END IF;

  v_ref := 'GMIS-' || UPPER(REPLACE(gen_random_uuid()::TEXT, '-', ''));

  INSERT INTO public.student_payments (
    student_id, fee_type_id, fee_structure_id, amount,
    reference, status, session, semester, gateway, currency_code
  ) VALUES (
    p_student_id,
    v_fee.fee_type_id,
    v_fee.id,
    v_fee.amount,
    v_ref,
    'pending',
    v_fee.session,
    v_fee.semester,
    v_gw,
    'NGN'
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'id',            v_id,
    'reference',     v_ref,
    'amount',        v_fee.amount,
    'currency_code', 'NGN',
    'gateway',       v_gw,
    'status',        'pending'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) TO authenticated, service_role;

-- 5f. save_payment_gateway_config(...) -> JSONB (isolates secrets into payment_gateway_secrets)
CREATE OR REPLACE FUNCTION public.save_payment_gateway_config(
  p_gateway            TEXT,
  p_is_enabled         BOOLEAN DEFAULT NULL,
  p_is_default         BOOLEAN DEFAULT NULL,
  p_test_mode          BOOLEAN DEFAULT TRUE,
  p_public_credentials JSONB DEFAULT '{}'::JSONB,
  p_secret_credentials JSONB DEFAULT '{}'::JSONB
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid      UUID := auth.uid();
  v_gw       TEXT := lower(trim(COALESCE(p_gateway, '')));
  v_gw_id    UUID;
  v_pub      JSONB;
  v_sec      JSONB;
  v_has_sec  BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'Only active institution admins may manage payment gateways' USING ERRCODE = '42501';
  END IF;

  v_pub := COALESCE(p_public_credentials, '{}'::JSONB)
    - 'secret_key' - 'webhook_secret' - 'encryption_key' - 'api_key' - 'mac_key';

  SELECT jsonb_object_agg(k, v) INTO v_sec
  FROM jsonb_each(COALESCE(p_secret_credentials, '{}'::JSONB)) AS kv(k, v)
  WHERE k IN ('secret_key', 'webhook_secret', 'encryption_key', 'api_key', 'mac_key')
    AND jsonb_typeof(v) = 'string'
    AND length(trim(v #>> '{}')) > 0;

  IF p_is_default IS TRUE THEN
    UPDATE public.payment_gateways SET is_default = FALSE WHERE gateway <> v_gw;
  END IF;

  INSERT INTO public.payment_gateways (gateway, is_enabled, is_default, test_mode, credentials)
  VALUES (
    v_gw,
    COALESCE(p_is_enabled, TRUE),
    COALESCE(p_is_default, FALSE),
    COALESCE(p_test_mode, TRUE),
    v_pub
  )
  ON CONFLICT (gateway) DO UPDATE SET
    is_enabled  = COALESCE(p_is_enabled, public.payment_gateways.is_enabled),
    is_default  = COALESCE(p_is_default, public.payment_gateways.is_default),
    test_mode   = COALESCE(p_test_mode,  public.payment_gateways.test_mode),
    credentials = COALESCE(public.payment_gateways.credentials, '{}'::JSONB) || v_pub,
    updated_at  = NOW()
  RETURNING id INTO v_gw_id;

  IF v_sec IS NOT NULL AND v_sec <> '{}'::JSONB THEN
    INSERT INTO public.payment_gateway_secrets (gateway_id, credentials, updated_at)
    VALUES (v_gw_id, v_sec, NOW())
    ON CONFLICT (gateway_id) DO UPDATE SET
      credentials = public.payment_gateway_secrets.credentials || EXCLUDED.credentials,
      updated_at  = NOW();
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payment_gateway_secrets s
    WHERE s.gateway_id = v_gw_id AND s.credentials <> '{}'::JSONB
  ) INTO v_has_sec;

  UPDATE public.payment_gateways
  SET credentials = COALESCE(credentials, '{}'::JSONB) || jsonb_build_object('has_secret', v_has_sec)
  WHERE id = v_gw_id;

  IF v_gw = 'paystack' AND COALESCE(v_pub->>'public_key', '') <> '' THEN
    UPDATE public.org_settings SET paystack_public_key = v_pub->>'public_key';
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'id', v_gw_id, 'has_secret', v_has_sec);
END;
$$;

REVOKE ALL ON FUNCTION public.save_payment_gateway_config(TEXT, BOOLEAN, BOOLEAN, BOOLEAN, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_payment_gateway_config(TEXT, BOOLEAN, BOOLEAN, BOOLEAN, JSONB, JSONB) TO authenticated, service_role;

-- 5g. Drop insecure legacy TEXT overload & recreate hardened calculate_gpa
DROP FUNCTION IF EXISTS public.calculate_gpa(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.calculate_gpa(UUID, VARCHAR, VARCHAR);

CREATE OR REPLACE FUNCTION public.calculate_gpa(
  p_student_id UUID,
  p_session    VARCHAR,
  p_semester   VARCHAR
)
  RETURNS NUMERIC
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid          UUID := auth.uid();
  v_total_points NUMERIC := 0;
  v_total_units  INT     := 0;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    IF v_uid IS NULL OR NOT (
      EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND (s.supabase_uid = v_uid OR s.parent_supabase_uid = v_uid))
      OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
      OR EXISTS (
        SELECT 1 FROM public.semester_registrations sr
        JOIN public.courses c ON c.id = sr.course_id
        JOIN public.lecturers l ON l.id = c.lecturer_id
        WHERE sr.student_id = p_student_id AND l.supabase_uid = v_uid AND l.is_active = TRUE
      )
    ) THEN
      RAISE EXCEPTION 'Unauthorized GPA calculation request' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT
    COALESCE(SUM(r.grade_point * c.credit_units), 0),
    COALESCE(SUM(c.credit_units), 0)
  INTO v_total_points, v_total_units
  FROM public.results r
  JOIN public.courses c ON r.course_id = c.id
  WHERE r.student_id = p_student_id
    AND r.session    = p_session
    AND r.semester   = p_semester
    AND r.published  = TRUE
    AND r.grade_point IS NOT NULL;

  IF v_total_units = 0 THEN RETURN 0; END IF;
  RETURN ROUND(v_total_points / v_total_units, 2);
END;
$$;

REVOKE ALL ON FUNCTION public.calculate_gpa(UUID, VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_gpa(UUID, VARCHAR, VARCHAR) TO authenticated, service_role;

INSERT INTO public.schema_migrations (version, description, checksum)
VALUES ('0001_tenant_phase0_security_and_parity', 'Phase 0 Tenant RLS isolation, payment hardening, secret isolation & SECURITY DEFINER RPCs', 'phase0-tenant-v2')
ON CONFLICT (version) DO UPDATE SET
  description = EXCLUDED.description,
  checksum    = EXCLUDED.checksum,
  applied_at  = NOW();

COMMIT;
