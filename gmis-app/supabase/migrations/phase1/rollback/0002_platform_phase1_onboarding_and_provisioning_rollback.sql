-- ============================================================
-- GMIS Phase 1 Platform Master DB Rollback
-- Target DB: Platform Master DB (arbgvtpjcvfcckepdhef)
-- Reverts 0002_platform_phase1_onboarding_and_provisioning.sql cleanly
-- without touching Phase 0 baseline security objects.
--
-- GMIS · A product of DAMS Technologies · gmis.app
-- ============================================================

BEGIN;

-- Restore Phase 0 org_public projection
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

GRANT SELECT ON public.org_public TO anon, authenticated;

-- Drop Phase 1 RPCs & Triggers
DROP FUNCTION IF EXISTS public.review_institution_application(UUID, TEXT, TEXT, TEXT[]);
DROP FUNCTION IF EXISTS public.submit_institution_application(JSONB);
DROP TRIGGER  IF EXISTS t_enforce_application_status_transition ON public.institution_applications;
DROP FUNCTION IF EXISTS public.enforce_application_status_transition();

-- Remove Phase 1 columns on existing tables
ALTER TABLE public.organization_documents
  DROP CONSTRAINT IF EXISTS org_docs_parent_ref_check,
  DROP COLUMN IF EXISTS application_id,
  DROP COLUMN IF EXISTS verified,
  DROP COLUMN IF EXISTS verified_by,
  DROP COLUMN IF EXISTS verified_at,
  DROP COLUMN IF EXISTS notes;

ALTER TABLE public.features
  DROP COLUMN IF EXISTS applicable_sectors,
  DROP COLUMN IF EXISTS is_entitlement_gated,
  DROP COLUMN IF EXISTS default_enabled,
  DROP COLUMN IF EXISTS sort_order;

ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_hosting_mode_check,
  DROP CONSTRAINT IF EXISTS organizations_currency_minor_units_check,
  DROP COLUMN IF EXISTS category_id,
  DROP COLUMN IF EXISTS enabled_stages,
  DROP COLUMN IF EXISTS country_code,
  DROP COLUMN IF EXISTS currency_code,
  DROP COLUMN IF EXISTS currency_minor_units,
  DROP COLUMN IF EXISTS locale,
  DROP COLUMN IF EXISTS timezone,
  DROP COLUMN IF EXISTS default_language,
  DROP COLUMN IF EXISTS date_format,
  DROP COLUMN IF EXISTS supabase_project_id,
  DROP COLUMN IF EXISTS vault_db_pass_id,
  DROP COLUMN IF EXISTS hosting_mode,
  DROP COLUMN IF EXISTS schema_version,
  DROP COLUMN IF EXISTS last_health_check_at,
  DROP COLUMN IF EXISTS last_health_status;

-- Drop Phase 1 tables in reverse topological order
DROP TABLE IF EXISTS public.tenant_health_checks;
DROP TABLE IF EXISTS public.provisioning_logs;
DROP TABLE IF EXISTS public.provisioning_jobs;
DROP TABLE IF EXISTS public.application_reviews;
DROP TABLE IF EXISTS public.institution_applications;

ALTER TABLE public.institution_categories
  DROP CONSTRAINT IF EXISTS fk_cat_default_template;

DROP TABLE IF EXISTS public.academic_structure_templates;
DROP TABLE IF EXISTS public.institution_categories;

DELETE FROM public.platform_schema_migrations
WHERE version = '0002_platform_phase1_onboarding_and_provisioning';

COMMIT;
