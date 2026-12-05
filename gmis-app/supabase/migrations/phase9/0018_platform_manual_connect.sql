/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0018 — Platform: manual "connect your database" provisioning
-- Database: PLATFORM (master). Idempotent, additive. Needs 0002, 0013.
--
--  * school_connections: the school's own Supabase credentials (URL, ref,
--    anon key, service-role key, pooler connection string). SERVER-ONLY:
--    RLS on, no policies, every privilege revoked from PUBLIC/anon/
--    authenticated. Only the service role (worker, Edge Functions) reads it.
--  * set_school_connection / clear_school_connection / get_school_connection
--    _status: platform admin at aal2, audited, never return a secret.
--  * record_school_connection_test: service role only (the test Edge
--    Function stores the pass/fail summary, never a secret).
--  * provisioning_workers: ordered worker endpoints for the dispatcher
--    (priority, enabled, optional per-endpoint signing secret). Server-only
--    table; admin RPCs never return the secret.
--  * claim_provisioning_job: lease so two workers never run one job.
--  * credentials_* columns on provisioning_jobs (status only, no password).
-- ============================================================

BEGIN;

-- ── 1. Server-only credentials table ─────────────────────────
CREATE TABLE IF NOT EXISTS public.school_connections (
  application_id   UUID         PRIMARY KEY REFERENCES public.institution_applications(id) ON DELETE CASCADE,
  supabase_url     VARCHAR(200) NOT NULL,
  project_ref      VARCHAR(40)  NOT NULL,
  anon_key         TEXT         NOT NULL,
  service_role_key TEXT         NOT NULL,
  db_url           TEXT         NOT NULL,
  last_test_at     TIMESTAMPTZ,
  last_test_ok     BOOLEAN,
  last_test_summary JSONB,
  created_by       UUID,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT school_connections_url_chk CHECK (supabase_url ~ '^https://[a-z0-9]{10,40}\.supabase\.co$'),
  CONSTRAINT school_connections_ref_chk CHECK (project_ref ~ '^[a-z0-9]{10,40}$'),
  CONSTRAINT school_connections_db_chk  CHECK (db_url ~* '^postgres(ql)?://')
);

ALTER TABLE public.school_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.school_connections FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')          THEN REVOKE ALL ON public.school_connections FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON public.school_connections FROM authenticated; END IF;
END $$;
GRANT ALL ON public.school_connections TO service_role;

-- ── 2. Worker endpoints (dispatcher failover list) ───────────
CREATE TABLE IF NOT EXISTS public.provisioning_workers (
  id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  label          VARCHAR(80)  NOT NULL CHECK (length(btrim(label)) >= 2),
  url            VARCHAR(300) NOT NULL CHECK (url ~* '^https://'),
  priority       INT          NOT NULL DEFAULT 100,
  enabled        BOOLEAN      NOT NULL DEFAULT TRUE,
  signing_secret TEXT,
  created_by     UUID,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT provisioning_workers_url_unique UNIQUE (url)
);
ALTER TABLE public.provisioning_workers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provisioning_workers FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')          THEN REVOKE ALL ON public.provisioning_workers FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON public.provisioning_workers FROM authenticated; END IF;
END $$;
GRANT ALL ON public.provisioning_workers TO service_role;

-- ── 3. Job lease + credentials-email status (no secrets) ─────
ALTER TABLE public.provisioning_jobs
  ADD COLUMN IF NOT EXISTS claimed_by             VARCHAR(120),
  ADD COLUMN IF NOT EXISTS claimed_at             TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS credentials_sent_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS credentials_status     VARCHAR(16),
  ADD COLUMN IF NOT EXISTS credentials_error      TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'provisioning_jobs_credentials_status_chk') THEN
    ALTER TABLE public.provisioning_jobs
      ADD CONSTRAINT provisioning_jobs_credentials_status_chk
      CHECK (credentials_status IS NULL OR credentials_status IN ('sent', 'failed'));
  END IF;
END $$;

-- ── 4. Platform-admin RPCs (aal2, audited, never return secrets) ──
CREATE OR REPLACE FUNCTION public.set_school_connection(
  p_application_id UUID, p_supabase_url TEXT, p_project_ref TEXT,
  p_anon_key TEXT, p_service_role_key TEXT, p_db_url TEXT)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_admin UUID := public.platform_admin_id_mfa();
  v_status TEXT;
  v_url TEXT := lower(regexp_replace(btrim(COALESCE(p_supabase_url, '')), '/+$', ''));
  v_ref TEXT := lower(btrim(COALESCE(p_project_ref, '')));
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT status INTO v_status FROM public.institution_applications WHERE id = p_application_id;
  IF v_status IS NULL THEN RAISE EXCEPTION 'application_not_found'; END IF;
  IF v_status NOT IN ('approved', 'provision_failed') THEN
    RAISE EXCEPTION 'application_not_ready';
  END IF;
  IF v_url !~ '^https://[a-z0-9]{10,40}\.supabase\.co$' THEN RAISE EXCEPTION 'invalid_url'; END IF;
  IF v_ref !~ '^[a-z0-9]{10,40}$' OR v_url <> 'https://' || v_ref || '.supabase.co' THEN
    RAISE EXCEPTION 'project_ref_mismatch';
  END IF;
  IF length(btrim(COALESCE(p_anon_key, ''))) < 20 OR length(btrim(COALESCE(p_service_role_key, ''))) < 20 THEN
    RAISE EXCEPTION 'invalid_key';
  END IF;
  IF p_anon_key ~ '\s' OR p_service_role_key ~ '\s' THEN RAISE EXCEPTION 'invalid_key'; END IF;
  IF btrim(COALESCE(p_anon_key, '')) = btrim(COALESCE(p_service_role_key, '')) THEN RAISE EXCEPTION 'invalid_key'; END IF;
  IF btrim(COALESCE(p_db_url, '')) !~* '^postgres(ql)?://[^@]+@[^/]+/.+' THEN RAISE EXCEPTION 'invalid_db_url'; END IF;

  INSERT INTO public.school_connections
    (application_id, supabase_url, project_ref, anon_key, service_role_key, db_url, created_by)
  VALUES (p_application_id, v_url, v_ref, btrim(p_anon_key), btrim(p_service_role_key), btrim(p_db_url), v_admin)
  ON CONFLICT (application_id) DO UPDATE SET
    supabase_url = EXCLUDED.supabase_url, project_ref = EXCLUDED.project_ref,
    anon_key = EXCLUDED.anon_key, service_role_key = EXCLUDED.service_role_key,
    db_url = EXCLUDED.db_url, last_test_at = NULL, last_test_ok = NULL, last_test_summary = NULL,
    updated_at = NOW();

  -- Public values only; secrets stay in school_connections.
  UPDATE public.institution_applications
  SET hosting_mode = 'byo_verified', byo_supabase_url = v_url, byo_supabase_anon_key = btrim(p_anon_key)
  WHERE id = p_application_id;

  INSERT INTO public.audit_logs (admin_id, action, details)
  VALUES (v_admin, 'SCHOOL_CONNECTION_SAVED',
          jsonb_build_object('application_id', p_application_id, 'project_ref', v_ref));
  RETURN TRUE;
END $$;

CREATE OR REPLACE FUNCTION public.clear_school_connection(p_application_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_admin UUID := public.platform_admin_id_mfa(); v_n INT;
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.school_connections WHERE application_id = p_application_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 THEN
    INSERT INTO public.audit_logs (admin_id, action, details)
    VALUES (v_admin, 'SCHOOL_CONNECTION_CLEARED', jsonb_build_object('application_id', p_application_id));
  END IF;
  RETURN v_n > 0;
END $$;

CREATE OR REPLACE FUNCTION public.get_school_connection_status(p_application_id UUID)
  RETURNS TABLE (has_connection BOOLEAN, supabase_url TEXT, project_ref TEXT, db_host TEXT,
                 last_test_at TIMESTAMPTZ, last_test_ok BOOLEAN, last_test_summary JSONB, updated_at TIMESTAMPTZ)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF public.platform_admin_id_mfa() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT TRUE, c.supabase_url::TEXT, c.project_ref::TEXT,
           substring(c.db_url FROM '@([^/:?]+)')::TEXT,
           c.last_test_at, c.last_test_ok, c.last_test_summary, c.updated_at
    FROM public.school_connections c WHERE c.application_id = p_application_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TIMESTAMPTZ, NULL::BOOLEAN, NULL::JSONB, NULL::TIMESTAMPTZ;
  END IF;
END $$;

-- Service role only: the test Edge Function stores a pass/fail summary.
CREATE OR REPLACE FUNCTION public.record_school_connection_test(
  p_application_id UUID, p_ok BOOLEAN, p_summary JSONB)
  RETURNS VOID LANGUAGE sql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  UPDATE public.school_connections
  SET last_test_at = NOW(), last_test_ok = p_ok, last_test_summary = p_summary, updated_at = NOW()
  WHERE application_id = p_application_id;
$$;

-- Worker endpoint management (aal2, audited). The secret is write-only.
CREATE OR REPLACE FUNCTION public.upsert_provisioning_worker(
  p_id UUID, p_label TEXT, p_url TEXT, p_priority INT DEFAULT 100,
  p_enabled BOOLEAN DEFAULT TRUE, p_signing_secret TEXT DEFAULT NULL, p_clear_secret BOOLEAN DEFAULT FALSE)
  RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_admin UUID := public.platform_admin_id_mfa(); v_id UUID;
        v_secret TEXT := NULLIF(btrim(COALESCE(p_signing_secret, '')), '');
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF v_secret IS NOT NULL AND length(v_secret) < 24 THEN RAISE EXCEPTION 'weak_signing_secret'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.provisioning_workers (label, url, priority, enabled, signing_secret, created_by)
    VALUES (btrim(p_label), regexp_replace(btrim(p_url), '/+$', ''), COALESCE(p_priority, 100),
            COALESCE(p_enabled, TRUE), v_secret, v_admin)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.provisioning_workers
    SET label = btrim(p_label), url = regexp_replace(btrim(p_url), '/+$', ''),
        priority = COALESCE(p_priority, priority), enabled = COALESCE(p_enabled, enabled),
        signing_secret = CASE WHEN p_clear_secret THEN NULL ELSE COALESCE(v_secret, signing_secret) END,
        updated_at = NOW()
    WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'worker_not_found'; END IF;
  END IF;
  INSERT INTO public.audit_logs (admin_id, action, details)
  VALUES (v_admin, CASE WHEN p_id IS NULL THEN 'PROVISIONING_WORKER_ADDED' ELSE 'PROVISIONING_WORKER_UPDATED' END,
          jsonb_build_object('worker_id', v_id, 'priority', p_priority, 'enabled', p_enabled));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_provisioning_worker(p_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_admin UUID := public.platform_admin_id_mfa(); v_n INT;
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.provisioning_workers WHERE id = p_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 THEN
    INSERT INTO public.audit_logs (admin_id, action, details)
    VALUES (v_admin, 'PROVISIONING_WORKER_REMOVED', jsonb_build_object('worker_id', p_id));
  END IF;
  RETURN v_n > 0;
END $$;

CREATE OR REPLACE FUNCTION public.list_provisioning_workers()
  RETURNS TABLE (id UUID, label TEXT, url TEXT, priority INT, enabled BOOLEAN, has_signing_secret BOOLEAN)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF public.platform_admin_id_mfa() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT w.id, w.label::TEXT, w.url::TEXT, w.priority, w.enabled, (w.signing_secret IS NOT NULL)
    FROM public.provisioning_workers w ORDER BY w.priority, w.created_at;
END $$;

-- ── 5. Job lease (service role only) ─────────────────────────
-- Returns TRUE when the caller now holds the job. A second worker (failover
-- after a timeout that actually reached the first one) gets FALSE and exits.
-- The dispatcher clears claimed_by when it queues or requeues a job.
CREATE OR REPLACE FUNCTION public.claim_provisioning_job(
  p_job_id UUID, p_worker TEXT, p_lease_seconds INT DEFAULT 300)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_n INT;
BEGIN
  UPDATE public.provisioning_jobs
  SET claimed_by = left(COALESCE(p_worker, 'worker'), 120), claimed_at = NOW(), heartbeat_at = NOW()
  WHERE id = p_job_id
    AND status <> 'completed'
    AND (claimed_by IS NULL
         OR claimed_at < NOW() - make_interval(secs => GREATEST(COALESCE(p_lease_seconds, 300), 30)));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n = 1;
END $$;

CREATE OR REPLACE FUNCTION public.release_provisioning_job(p_job_id UUID)
  RETURNS VOID LANGUAGE sql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  UPDATE public.provisioning_jobs SET claimed_by = NULL, claimed_at = NULL WHERE id = p_job_id;
$$;

-- ── 6. Function privileges ───────────────────────────────────
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname IN
             ('set_school_connection','clear_school_connection','get_school_connection_status',
              'record_school_connection_test','upsert_provisioning_worker','delete_provisioning_worker',
              'list_provisioning_workers','claim_provisioning_job','release_provisioning_job')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.sig);
    END IF;
    IF r.proname IN ('record_school_connection_test','claim_provisioning_job','release_provisioning_job') THEN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.sig);
      END IF;
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
    END IF;
  END LOOP;
END $$;

INSERT INTO public.platform_schema_migrations (version, description, checksum)
VALUES ('0018_platform_manual_connect', 'Manual connect-your-database provisioning: server-only school credentials, worker endpoint list, job lease, audited aal2 RPCs', '0018-v1')
ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description, checksum = EXCLUDED.checksum, applied_at = NOW();

COMMIT;
