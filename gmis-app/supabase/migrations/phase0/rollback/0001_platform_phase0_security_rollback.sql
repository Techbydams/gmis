-- ============================================================
-- ROLLBACK — 0001_platform_phase0_security.sql
--
-- Data preservation:
--   The forward migration moved plaintext supabase_service_key values into
--   Vault and NULLed the column. This rollback copies them BACK from Vault
--   before touching policies, so no tenant credential is lost. The Vault
--   secret and _phase0 snapshot objects are intentionally retained.
--
-- NOTE: this restores the pre-Phase-0 (less restrictive) policy state and
--       must never be used in production without immediately applying a
--       compensating control. Prefer restore-from-verified-backup.
-- ============================================================

BEGIN;

-- 1. Restore plaintext credentials from Vault (no credential loss).
DO $$
DECLARE r RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'vault' AND p.proname = 'create_secret'
  ) THEN
    FOR r IN
      SELECT o.id, o.vault_service_key_id
      FROM public.organizations o
      WHERE o.vault_service_key_id IS NOT NULL
        AND COALESCE(o.supabase_service_key, '') = ''
    LOOP
      UPDATE public.organizations o
      SET supabase_service_key = d.decrypted_secret
      FROM vault.decrypted_secrets d
      WHERE o.id = r.id AND d.id = r.vault_service_key_id;
    END LOOP;
  END IF;
END $$;

-- 2. Restore pre-Phase-0 provision_org_features (no auth guard).
CREATE OR REPLACE FUNCTION public.provision_org_features(p_org_id UUID)
  RETURNS VOID
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  INSERT INTO public.org_feature_toggles (org_id, feature_id, is_enabled)
  SELECT p_org_id, id, TRUE
  FROM public.features
  ON CONFLICT (org_id, feature_id) DO NOTHING;
END;
$$;

-- check_slug_available and get_tenant_features existed before Phase 0 with
-- the same hardened definitions; they are intentionally NOT dropped here.

-- 3. Restore pre-Phase-0 organizations & platform_admins access model.
DROP TRIGGER  IF EXISTS trg_guard_platform_admin_self_update ON public.platform_admins;
DROP FUNCTION IF EXISTS public.guard_platform_admin_self_update();
DROP POLICY   IF EXISTS admin_update_own_login               ON public.platform_admins;

DROP POLICY IF EXISTS platform_admin_read_orgs ON public.organizations;
DROP POLICY IF EXISTS allow_org_registration   ON public.organizations;
DROP POLICY IF EXISTS allow_org_update         ON public.organizations;

CREATE POLICY public_read_approved_orgs ON public.organizations
  FOR SELECT USING (status = 'approved');

CREATE POLICY allow_org_registration ON public.organizations
  FOR INSERT WITH CHECK (
    status = 'pending'
    AND supabase_url IS NULL
    AND supabase_anon_key IS NULL
    AND supabase_service_key IS NULL
  );

CREATE POLICY allow_org_update ON public.organizations
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE)
  );

-- The forward migration REVOKEd this grant; RLS alone cannot expose rows
-- without it, so it must be restored for the pre-Phase-0 policy to work.
GRANT SELECT, UPDATE ON public.organizations TO anon, authenticated;

-- 4. Restore pre-Phase-0 document & audit policies.
DROP POLICY IF EXISTS anon_insert_org_docs ON public.organization_documents;
CREATE POLICY allow_doc_insert ON public.organization_documents
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS allow_audit_insert ON public.audit_logs;
CREATE POLICY allow_audit_insert ON public.audit_logs
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

-- 5. Remove the migration version marker only.
DELETE FROM public.platform_schema_migrations WHERE version = '0001_platform_phase0_security';

COMMIT;
