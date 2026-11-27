-- ============================================================
-- GMIS — Phase 0 Security & Schema Parity Migration (Platform Master DB)
-- File: 0001_platform_phase0_security.sql
-- Target Project: arbgvtpjcvfcckepdhef
-- Rollback: rollback/0001_platform_phase0_security_rollback.sql
--
-- Non-weakening security remediations:
--   1. platform_schema_migrations version tracking
--   2. organizations.vault_service_key_id + safe Vault migration
--   3. Revoke direct table SELECT on organizations from anon/authenticated;
--      add explicit active platform_admins SELECT policy; serve safe
--      public fields through org_public view
--   4. Tighten audit_logs INSERT (active platform_admins / service_role only)
--      & reconcile organization_documents pre-auth upload constraints
--   5. Hardened SECURITY DEFINER RPCs: check_slug_available,
--      get_tenant_features, provision_org_features
-- ============================================================

BEGIN;

-- ── 1. Migration Version Tracking ──────────────────────────
CREATE TABLE IF NOT EXISTS public.platform_schema_migrations (
  version     VARCHAR PRIMARY KEY,
  description TEXT NOT NULL,
  checksum    VARCHAR NOT NULL,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── 2. Service Role Privilege Assurance & Least-Privilege Revokes ──
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Close broad default anon/PUBLIC table grants across all platform tables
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

-- Reconcile platform_admins role column & dynamic non-arbitrary Auth UID mapping
ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS role VARCHAR(32) NOT NULL DEFAULT 'super_admin',
  ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ;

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

  -- 1. Link any existing unlinked platform_admins row matching a confirmed auth user by email
  UPDATE public.platform_admins p
  SET supabase_uid = u.id
  FROM auth.users u
  WHERE p.supabase_uid IS NULL
    AND lower(trim(p.email)) = lower(trim(u.email))
    AND u.email_confirmed_at IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.platform_admins p2 WHERE p2.supabase_uid = u.id
    );

  -- 2. Dynamically link confirmed GMIS Platform Super Administrator (damstech@gmis.app) if present in auth.users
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
END $$;

-- Harden Supabase helper trigger if installed on project
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO service_role';
  END IF;
END $$;

-- ── 3. Organizations: Vault Reference & Column Safety ──────
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS vault_service_key_id UUID;

-- Encrypt any plaintext supabase_service_key into Supabase Vault if available
DO $$
DECLARE
  v_has_vault BOOLEAN := FALSE;
  r           RECORD;
  v_secret_id UUID;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'vault' AND p.proname = 'create_secret'
  ) INTO v_has_vault;

  IF v_has_vault THEN
    FOR r IN
      SELECT id, slug, supabase_service_key
      FROM public.organizations
      WHERE supabase_service_key IS NOT NULL
        AND length(trim(supabase_service_key)) > 0
        AND vault_service_key_id IS NULL
    LOOP
      EXECUTE 'SELECT vault.create_secret($1, $2, $3)'
        INTO v_secret_id
        USING r.supabase_service_key, 'gmis_tenant_service_key_' || r.slug, 'Migrated Phase 0 service_role key for ' || r.slug;

      UPDATE public.organizations
      SET vault_service_key_id = v_secret_id,
          supabase_service_key = NULL
      WHERE id = r.id;
    END LOOP;

    -- Scrub any leftover plaintext keys when vault_service_key_id is already populated (e.g., reapply after rollback)
    UPDATE public.organizations
    SET supabase_service_key = NULL
    WHERE vault_service_key_id IS NOT NULL
      AND supabase_service_key IS NOT NULL;
  END IF;
END $$;

-- ── 4. Safe Public View & Revoke Raw Table Select ──────────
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

-- Close live anon/authenticated SELECT leak on organizations table
REVOKE SELECT ON public.organizations FROM anon, authenticated;

-- ── 5. Organizations RLS Policies ──────────────────────────
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS public_read_approved_orgs     ON public.organizations;
DROP POLICY IF EXISTS platform_admin_read_orgs      ON public.organizations;
DROP POLICY IF EXISTS allow_org_registration        ON public.organizations;
DROP POLICY IF EXISTS allow_org_update              ON public.organizations;
DROP POLICY IF EXISTS allow_org_insert              ON public.organizations;

-- Only active platform admins can read all organizations (including pending/locked/rejected)
CREATE POLICY platform_admin_read_orgs ON public.organizations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid()
        AND p.is_active    = TRUE
    )
  );

-- Pre-auth self-registration: forced pending, zero keys allowed
CREATE POLICY allow_org_registration ON public.organizations
  FOR INSERT
  WITH CHECK (
    status               = 'pending'
    AND supabase_url         IS NULL
    AND supabase_anon_key    IS NULL
    AND supabase_service_key IS NULL
    AND vault_service_key_id IS NULL
  );

-- Platform admins can update org review status / lock state
CREATE POLICY allow_org_update ON public.organizations
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid()
        AND p.is_active    = TRUE
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid()
        AND p.is_active    = TRUE
    )
  );

-- Restore table SELECT exclusively for active platform_admins (RLS still filters) and service_role
GRANT SELECT, UPDATE ON public.organizations TO authenticated;
GRANT INSERT ON public.organizations TO anon, authenticated;

-- ── 6. Reconcile organization_documents & audit_logs RLS ───
ALTER TABLE public.organization_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS allow_doc_select        ON public.organization_documents;
DROP POLICY IF EXISTS allow_doc_insert        ON public.organization_documents;
DROP POLICY IF EXISTS allow_doc_upload        ON public.organization_documents;
DROP POLICY IF EXISTS anon_insert_org_docs    ON public.organization_documents;
DROP POLICY IF EXISTS service_all_org_docs_t  ON public.organization_documents;

CREATE POLICY allow_doc_select ON public.organization_documents
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

-- Pre-auth registration doc linking: strictly bound to a pending org and valid bucket URL
CREATE POLICY anon_insert_org_docs ON public.organization_documents
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    length(trim(file_url)) > 0
    AND length(trim(file_name)) > 0
    AND file_url LIKE '%/org-documents/%'
    AND EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = org_id AND o.status = 'pending'
    )
  );

CREATE POLICY allow_doc_upload ON public.organization_documents
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS allow_audit_insert ON public.audit_logs;
DROP POLICY IF EXISTS admin_read_audit   ON public.audit_logs;

CREATE POLICY allow_audit_insert ON public.audit_logs
  FOR INSERT
  WITH CHECK (
    auth.role() = 'service_role'
    OR EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid()
        AND p.is_active    = TRUE
    )
  );

CREATE POLICY admin_read_audit ON public.audit_logs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

-- ── 7. Feature Toggles RLS Tightening ──────────────────────
ALTER TABLE public.org_feature_toggles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_read_feature_toggles ON public.org_feature_toggles;
DROP POLICY IF EXISTS allow_toggle_update         ON public.org_feature_toggles;
DROP POLICY IF EXISTS allow_toggle_upsert         ON public.org_feature_toggles;

CREATE POLICY public_read_feature_toggles ON public.org_feature_toggles
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = org_id AND o.status = 'approved'
    )
    OR EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

CREATE POLICY allow_toggle_update ON public.org_feature_toggles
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

CREATE POLICY allow_toggle_upsert ON public.org_feature_toggles
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

-- ── 8. Hardened SECURITY DEFINER RPCs ──────────────────────

-- 8a. check_slug_available(p_slug TEXT)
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
    WHERE lower(o.slug) = v_clean
      AND o.status <> 'rejected'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_slug_available(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_slug_available(TEXT) TO anon, authenticated, service_role;

-- 8b. get_tenant_features(p_org_id UUID)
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

  -- Only return entitlements for approved institutions
  IF NOT EXISTS (
    SELECT 1 FROM public.organizations o
    WHERE o.id = p_org_id AND o.status = 'approved'
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT f.key::TEXT AS feature_key, COALESCE(t.is_enabled, TRUE) AS is_enabled
  FROM public.features f
  LEFT JOIN public.org_feature_toggles t
    ON t.feature_id = f.id AND t.org_id = p_org_id
  ORDER BY f.key;
END;
$$;

REVOKE ALL ON FUNCTION public.get_tenant_features(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_tenant_features(UUID) TO anon, authenticated, service_role;

-- 8c. Harden provision_org_features(p_org_id UUID)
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

-- Hardened platform_admins self-read + safe last_login update guard (platform/login.tsx)
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS admin_read_self         ON public.platform_admins;
DROP POLICY IF EXISTS admin_update_own_login  ON public.platform_admins;

CREATE POLICY admin_read_self ON public.platform_admins
  FOR SELECT
  USING (supabase_uid = auth.uid() AND is_active = TRUE);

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

-- Platform Storage hardening (org-documents: append-only pre-auth INSERT, zero anon overwrite/delete; org-logos limits)
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('org-documents', 'org-documents', TRUE, 5242880, ARRAY['application/pdf','image/jpeg','image/jpg','image/png']),
      ('org-logos',     'org-logos',     TRUE, 5242880, ARRAY['image/png','image/jpeg','image/jpg','image/webp','image/svg+xml'])
    ON CONFLICT (id) DO UPDATE SET
      file_size_limit    = COALESCE(storage.buckets.file_size_limit, EXCLUDED.file_size_limit),
      allowed_mime_types = COALESCE(storage.buckets.allowed_mime_types, EXCLUDED.allowed_mime_types);

    DROP POLICY IF EXISTS "allow_public_uploads 1so7pxr_0" ON storage.objects;
    DROP POLICY IF EXISTS "allow_uploads"                  ON storage.objects;
    DROP POLICY IF EXISTS "allow_reads"                    ON storage.objects;
    DROP POLICY IF EXISTS "anon_upload_org_docs"           ON storage.objects;
    DROP POLICY IF EXISTS "public_read_org_docs"           ON storage.objects;
    DROP POLICY IF EXISTS "service_all_org_docs"           ON storage.objects;
    DROP POLICY IF EXISTS "platform_admin_manage_org_docs" ON storage.objects;
    DROP POLICY IF EXISTS "platform_public_read_org_logos" ON storage.objects;
    DROP POLICY IF EXISTS "platform_admin_manage_org_logos" ON storage.objects;

    -- Pre-auth registration uploads allowed on INSERT only (no UPDATE/DELETE by anon/authenticated)
    CREATE POLICY "anon_upload_org_docs" ON storage.objects
      FOR INSERT TO anon, authenticated
      WITH CHECK (bucket_id = 'org-documents');

    CREATE POLICY "public_read_org_docs" ON storage.objects
      FOR SELECT TO public
      USING (bucket_id = 'org-documents');

    CREATE POLICY "platform_admin_manage_org_docs" ON storage.objects
      FOR ALL TO authenticated
      USING (
        bucket_id = 'org-documents'
        AND EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE)
      )
      WITH CHECK (
        bucket_id = 'org-documents'
        AND EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE)
      );

    CREATE POLICY "platform_public_read_org_logos" ON storage.objects
      FOR SELECT TO public
      USING (bucket_id = 'org-logos');

    CREATE POLICY "platform_admin_manage_org_logos" ON storage.objects
      FOR ALL TO authenticated
      USING (
        bucket_id = 'org-logos'
        AND EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE)
      )
      WITH CHECK (
        bucket_id = 'org-logos'
        AND EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE)
      );
  END IF;
END $$;

INSERT INTO public.platform_schema_migrations (version, description, checksum)
VALUES ('0001_platform_phase0_security', 'Phase 0 Platform RLS, Vault, audit_logs & SECURITY DEFINER RPC hardening', 'phase0-v2')
ON CONFLICT (version) DO UPDATE SET
  description = EXCLUDED.description,
  checksum    = EXCLUDED.checksum,
  applied_at  = NOW();

COMMIT;
