-- ============================================================
-- GMIS — Platform DB Security Fixes (Synchronized Phase 0 Baseline)
-- Project: arbgvtpjcvfcckepdhef (gmis master)
--
-- Canonical idempotent setup/hardening script aligned with:
--   migrations/phase0/0001_platform_phase0_security.sql
-- Safe to re-run — all policies & RPCs are replaced atomically.
--
-- GMIS · A product of DAMS Technologies · gmis.app
-- ============================================================

-- ── Migrations tracking & service_role privileges ──────────
CREATE TABLE IF NOT EXISTS public.platform_schema_migrations (
  version     VARCHAR PRIMARY KEY,
  description TEXT NOT NULL,
  checksum    VARCHAR NOT NULL,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS role VARCHAR(32) NOT NULL DEFAULT 'super_admin',
  ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ;

REVOKE ALL ON public.organizations, public.platform_admins, public.organization_documents,
              public.audit_logs, public.org_feature_toggles, public.org_payments,
              public.features, public.subscription_plans, public.platform_schema_migrations
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.features, public.subscription_plans TO anon, authenticated;
GRANT SELECT ON public.org_feature_toggles TO anon, authenticated;
GRANT INSERT, UPDATE ON public.org_feature_toggles TO authenticated;
GRANT SELECT, UPDATE ON public.platform_admins TO authenticated;
GRANT SELECT, UPDATE ON public.organization_documents TO authenticated;
GRANT INSERT ON public.organization_documents TO anon, authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;
GRANT SELECT, INSERT ON public.org_payments TO authenticated;

DO $$
DECLARE
  v_damstech_uid UUID;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'platform_admins' AND column_name = 'password_hash'
  ) THEN
    EXECUTE 'ALTER TABLE public.platform_admins ALTER COLUMN password_hash DROP NOT NULL';
  END IF;

  UPDATE public.platform_admins p
  SET supabase_uid = u.id
  FROM auth.users u
  WHERE p.supabase_uid IS NULL
    AND lower(trim(p.email)) = lower(trim(u.email))
    AND u.email_confirmed_at IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.platform_admins p2 WHERE p2.supabase_uid = u.id
    );

  SELECT u.id INTO v_damstech_uid
  FROM auth.users u
  WHERE lower(trim(u.email)) = 'damstech@gmis.app'
    AND u.email_confirmed_at IS NOT NULL
  ORDER BY u.created_at ASC
  LIMIT 1;

  IF v_damstech_uid IS NOT NULL THEN
    INSERT INTO public.platform_admins (supabase_uid, email, full_name, role, is_active)
    VALUES (v_damstech_uid, 'damstech@gmis.app', 'GMIS Super Admin', 'super_admin', TRUE)
    ON CONFLICT (email) DO UPDATE SET
      supabase_uid = COALESCE(public.platform_admins.supabase_uid, EXCLUDED.supabase_uid),
      role         = 'super_admin',
      is_active    = TRUE;
  END IF;

  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO service_role';
  END IF;
END $$;

ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS vault_service_key_id UUID;

-- ============================================================
-- FIX 1 — Enable RLS on all platform tables
-- ============================================================

ALTER TABLE public.organizations          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_feature_toggles    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.features               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_payments           ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- FIX 2 — Drop all existing policies before recreating
-- ============================================================

DROP POLICY IF EXISTS public_read_approved_orgs     ON public.organizations;
DROP POLICY IF EXISTS platform_admin_read_orgs      ON public.organizations;
DROP POLICY IF EXISTS allow_org_registration        ON public.organizations;
DROP POLICY IF EXISTS allow_org_update              ON public.organizations;
DROP POLICY IF EXISTS allow_org_insert              ON public.organizations;

DROP POLICY IF EXISTS public_read_feature_toggles   ON public.org_feature_toggles;
DROP POLICY IF EXISTS allow_toggle_update           ON public.org_feature_toggles;
DROP POLICY IF EXISTS allow_toggle_upsert           ON public.org_feature_toggles;

DROP POLICY IF EXISTS allow_doc_select              ON public.organization_documents;
DROP POLICY IF EXISTS allow_doc_insert              ON public.organization_documents;
DROP POLICY IF EXISTS allow_doc_upload              ON public.organization_documents;
DROP POLICY IF EXISTS anon_insert_org_docs          ON public.organization_documents;
DROP POLICY IF EXISTS service_all_org_docs_t        ON public.organization_documents;

DROP POLICY IF EXISTS allow_audit_insert            ON public.audit_logs;
DROP POLICY IF EXISTS admin_read_audit              ON public.audit_logs;

DROP POLICY IF EXISTS public_read_plans             ON public.subscription_plans;
DROP POLICY IF EXISTS public_read_features          ON public.features;
DROP POLICY IF EXISTS admin_read_org_payments       ON public.org_payments;
DROP POLICY IF EXISTS admin_insert_org_payments     ON public.org_payments;
DROP POLICY IF EXISTS admin_read_self               ON public.platform_admins;
DROP POLICY IF EXISTS admin_update_own_login        ON public.platform_admins;

-- ============================================================
-- FIX 3 — organizations policies & safe org_public view
-- ============================================================

CREATE OR REPLACE VIEW public.org_public AS
  SELECT
    id,
    name,
    slug,
    logo_url,
    supabase_url,
    supabase_anon_key,
    status,
    type,
    state,
    country
  FROM public.organizations
  WHERE status = 'approved';

ALTER VIEW public.org_public SET (security_invoker = false);
REVOKE ALL ON public.org_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_public TO anon, authenticated, service_role;

-- Prevent anon/authenticated REST probing on organizations table directly
REVOKE SELECT ON public.organizations FROM anon, authenticated;

-- Only active platform_admins can read organizations rows via RLS
CREATE POLICY platform_admin_read_orgs ON public.organizations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

CREATE POLICY allow_org_registration ON public.organizations
  FOR INSERT
  WITH CHECK (
    status               = 'pending'
    AND supabase_url         IS NULL
    AND supabase_anon_key    IS NULL
    AND supabase_service_key IS NULL
    AND vault_service_key_id IS NULL
  );

CREATE POLICY allow_org_update ON public.organizations
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

GRANT SELECT, UPDATE ON public.organizations TO authenticated;
GRANT INSERT ON public.organizations TO anon, authenticated;

-- ============================================================
-- FIX 4 — org_feature_toggles policies
-- ============================================================

CREATE POLICY public_read_feature_toggles ON public.org_feature_toggles
  FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = org_id AND o.status = 'approved')
    OR EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE)
  );

CREATE POLICY allow_toggle_update ON public.org_feature_toggles
  FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE))
  WITH CHECK (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));

CREATE POLICY allow_toggle_upsert ON public.org_feature_toggles
  FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));

-- ============================================================
-- FIX 5 — organization_documents, audit_logs, plans, features, payments
-- ============================================================

CREATE POLICY allow_doc_select ON public.organization_documents
  FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));

CREATE POLICY anon_insert_org_docs ON public.organization_documents
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    length(trim(file_url)) > 0
    AND length(trim(file_name)) > 0
    AND file_url LIKE '%/org-documents/%'
    AND EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = org_id AND o.status = 'pending')
  );

CREATE POLICY allow_doc_upload ON public.organization_documents
  FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));

CREATE POLICY allow_audit_insert ON public.audit_logs
  FOR INSERT
  WITH CHECK (
    auth.role() = 'service_role'
    OR EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE)
  );

CREATE POLICY admin_read_audit ON public.audit_logs
  FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));

CREATE POLICY public_read_plans ON public.subscription_plans
  FOR SELECT USING (is_active = TRUE);

CREATE POLICY public_read_features ON public.features
  FOR SELECT USING (TRUE);

CREATE POLICY admin_read_org_payments ON public.org_payments
  FOR SELECT USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));

CREATE POLICY admin_insert_org_payments ON public.org_payments
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));

CREATE POLICY admin_read_self ON public.platform_admins
  FOR SELECT USING (supabase_uid = auth.uid() AND is_active = TRUE);

CREATE POLICY admin_update_own_login ON public.platform_admins
  FOR UPDATE
  USING (supabase_uid = auth.uid() AND is_active = TRUE)
  WITH CHECK (supabase_uid = auth.uid() AND is_active = TRUE);

CREATE OR REPLACE FUNCTION public.guard_platform_admin_self_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (current_user = 'postgres' AND COALESCE(auth.role(), '') = '') THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.supabase_uid IS DISTINCT FROM OLD.supabase_uid
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'Unauthorized: platform admins may only update profile metadata or last_login'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_platform_admin_self_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_platform_admin_self_update() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_guard_platform_admin_self_update ON public.platform_admins;
CREATE TRIGGER trg_guard_platform_admin_self_update
  BEFORE UPDATE ON public.platform_admins
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_platform_admin_self_update();

-- ============================================================
-- FIX 6 — Hardened Functions & SECURITY DEFINER RPCs
-- ============================================================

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

CREATE OR REPLACE FUNCTION public.check_slug_available(p_slug TEXT)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_clean TEXT := lower(trim(COALESCE(p_slug, '')));
BEGIN
  IF v_clean !~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$' THEN
    RETURN FALSE;
  END IF;
  IF v_clean IN ('www', 'api', 'admin', 'platform', 'app', 'mail', 'support', 'gmis') THEN
    RETURN FALSE;
  END IF;
  RETURN NOT EXISTS (
    SELECT 1 FROM public.organizations o
    WHERE lower(o.slug) = v_clean AND o.status <> 'rejected'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_slug_available(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_slug_available(TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_tenant_features(p_org_id UUID)
  RETURNS TABLE(feature_key TEXT, is_enabled BOOLEAN)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF p_org_id IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = p_org_id AND o.status = 'approved') THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT f.key::TEXT AS feature_key, COALESCE(t.is_enabled, TRUE) AS is_enabled
  FROM public.features f
  LEFT JOIN public.org_feature_toggles t ON t.feature_id = f.id AND t.org_id = p_org_id
  ORDER BY f.key;
END;
$$;

REVOKE ALL ON FUNCTION public.get_tenant_features(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_tenant_features(UUID) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.provision_org_features(p_org_id UUID)
  RETURNS VOID
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() = 0
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT EXISTS (
       SELECT 1 FROM public.platform_admins p
       WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
     ) THEN
    RAISE EXCEPTION 'Unauthorized: only active platform admins or approved triggers may provision features'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.org_feature_toggles (org_id, feature_id, is_enabled)
  SELECT p_org_id, f.id, TRUE
  FROM public.features f
  ON CONFLICT (org_id, feature_id) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.provision_org_features(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_org_features(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.on_org_approved()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status != 'approved' THEN
    PERFORM public.provision_org_features(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_lock_overdue_orgs()
  RETURNS VOID
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  UPDATE public.organizations
  SET status = 'locked', locked_at = NOW(), lock_reason = 'Subscription payment overdue', payment_status = 'overdue'
  WHERE status = 'approved' AND payment_status = 'paid' AND subscription_end < NOW();

  UPDATE public.organizations
  SET status = 'locked', locked_at = NOW(), lock_reason = 'Free trial expired', payment_status = 'overdue'
  WHERE status = 'approved' AND payment_status = 'trial' AND trial_ends_at < NOW();
END;
$$;

INSERT INTO public.platform_schema_migrations (version, description, checksum)
VALUES ('0001_platform_phase0_security', 'Phase 0 Platform RLS, Vault, audit_logs & SECURITY DEFINER RPC hardening', 'phase0-v1')
ON CONFLICT (version) DO NOTHING;
