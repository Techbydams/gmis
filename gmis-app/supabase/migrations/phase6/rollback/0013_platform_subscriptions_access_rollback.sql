-- ============================================================
-- Rollback 0013 — Platform subscriptions & portal access
-- Restores org_public to its 0002 shape and drops the 0013 objects.
-- Billing history (org_subscriptions, billing_events) is DROPPED: export
-- it first if any real payments have been recorded.
-- New columns on organizations / subscription_plans / institution_applications
-- are left in place (harmless, and dropping them would lose data).
-- ============================================================

BEGIN;

-- CREATE OR REPLACE cannot drop trailing columns, so recreate the view.

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'org_public' AND column_name = 'portal_access') THEN
    DROP VIEW public.org_public;
    CREATE VIEW public.org_public AS
      SELECT id, name, slug, logo_url, supabase_url, supabase_anon_key, status, type, state, country,
             category_id, enabled_stages, country_code, currency_code, currency_minor_units,
             locale, timezone, default_language, date_format
      FROM public.organizations
      WHERE status = 'approved';
  END IF;
END $$;
ALTER VIEW public.org_public SET (security_invoker = false);
REVOKE ALL ON public.org_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_public TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.record_manual_subscription(UUID, UUID, INTEGER, TEXT, BIGINT);
DROP FUNCTION IF EXISTS public.set_org_plan(UUID, UUID, INTEGER);
DROP FUNCTION IF EXISTS public.set_org_access(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.platform_admin_id_mfa();
DROP FUNCTION IF EXISTS public.org_portal_access(UUID);

DROP TABLE IF EXISTS public.billing_events;
DROP TABLE IF EXISTS public.org_billing_secrets;
DROP TABLE IF EXISTS public.org_subscriptions;

-- Restore table-wide UPDATE for platform admins (RLS still gates it).
GRANT UPDATE ON public.organizations TO authenticated;

DROP POLICY IF EXISTS admin_manage_plans   ON public.subscription_plans;
DROP POLICY IF EXISTS admin_read_all_plans ON public.subscription_plans;
DROP POLICY IF EXISTS public_read_active_plans ON public.subscription_plans;
REVOKE INSERT, UPDATE ON public.subscription_plans FROM authenticated;
-- Keep RLS on, with the read-everything behaviour the grants gave before 0013.
CREATE POLICY public_read_active_plans ON public.subscription_plans FOR SELECT USING (TRUE);

DROP TRIGGER IF EXISTS trg_limit_application_submissions ON public.institution_applications;
DROP FUNCTION IF EXISTS public.limit_application_submissions();

-- check_slug_available back to its 0002 body (no rate limit).
CREATE OR REPLACE FUNCTION public.check_slug_available(p_slug TEXT)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_slug TEXT;
BEGIN
  IF p_slug IS NULL THEN
    RETURN FALSE;
  END IF;

  v_slug := lower(trim(p_slug));
  IF v_slug !~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$' THEN
    RETURN FALSE;
  END IF;

  -- Reserved platform subdomains
  IF v_slug = ANY (ARRAY['www','api','admin','platform','app','gmis','support','docs','status','mail']) THEN
    RETURN FALSE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.organizations o
    WHERE lower(o.slug) = v_slug
      AND o.status <> 'rejected'
  ) THEN
    RETURN FALSE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.institution_applications a
    WHERE lower(a.proposed_slug) = v_slug
      AND a.status NOT IN ('rejected', 'draft')
  ) THEN
    RETURN FALSE;
  END IF;

  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.check_slug_available(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_slug_available(TEXT) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.is_platform_admin_mfa();
DROP FUNCTION IF EXISTS public.current_aal();
DROP FUNCTION IF EXISTS public.is_platform_admin();
DROP FUNCTION IF EXISTS public.enforce_rate_limit(TEXT, TEXT, INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public.request_client_ip();
DROP TABLE IF EXISTS public.rpc_rate_limits;

DELETE FROM public.platform_schema_migrations WHERE version = '0013_platform_subscriptions_access';

COMMIT;
