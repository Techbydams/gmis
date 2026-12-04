-- ============================================================
-- 0013 — Platform: institution subscriptions & portal access
-- Database: PLATFORM (master, arbgvtpjcvfcckepdhef). Idempotent, additive.
-- Applies after 0001, 0002, 0005.
--
-- 1. Rate limiting on the platform DB (rpc_rate_limits, request_client_ip,
--    enforce_rate_limit) + limits on anonymous onboarding RPCs.
-- 2. Platform-admin helpers: is_platform_admin(), is_platform_admin_mfa()
--    (the latter requires an aal2 session, i.e. a verified TOTP factor).
-- 3. Currency-aware plans (subscription_plans.currency_code / price_minor /
--    plan_key / provider plan codes). price_ngn is kept for old clients.
-- 4. organizations.access_override: NULL = automatic (payment decides),
--    'open' = always open (master decision), 'locked' = locked (master decision).
--    Every org that is already approved is grandfathered to 'open' so no live
--    school (ESTAM) changes behaviour when this ships.
-- 5. org_subscriptions (+ server-only org_billing_secrets) and billing_events
--    (webhook log, idempotent).
-- 6. org_portal_access(org) → 'open' | 'restricted'. org_public gains
--    portal_access + plan limits. The view never says WHY a portal is
--    restricted: students must not learn about billing.
-- 7. Admin RPCs (MFA required): set_org_access, set_org_plan,
--    record_manual_subscription. Each writes its own audit row server-side.
-- 8. institution_applications.notified_at for the signup alert e-mail.
-- ============================================================

BEGIN;

-- ── 1. Rate limiting ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rpc_rate_limits (
  bucket       TEXT        NOT NULL,
  subject      TEXT        NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hits         INTEGER     NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, subject, window_start)
);
ALTER TABLE public.rpc_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rpc_rate_limits FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')          THEN REVOKE ALL ON public.rpc_rate_limits FROM anon;          END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON public.rpc_rate_limits FROM authenticated; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.request_client_ip()
  RETURNS TEXT LANGUAGE plpgsql STABLE
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_headers JSON;
BEGIN
  BEGIN
    v_headers := NULLIF(current_setting('request.headers', TRUE), '')::JSON;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;
  IF v_headers IS NULL THEN RETURN 'unknown'; END IF;
  RETURN COALESCE(
    NULLIF(trim(v_headers ->> 'cf-connecting-ip'), ''),
    NULLIF(trim(split_part(COALESCE(v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
    NULLIF(trim(v_headers ->> 'x-real-ip'), ''),
    'unknown'
  );
END $$;
REVOKE ALL ON FUNCTION public.request_client_ip() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.enforce_rate_limit(
  p_bucket TEXT, p_subject TEXT, p_max INTEGER, p_window_seconds INTEGER
)
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_window TIMESTAMPTZ := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
  v_hits   INTEGER;
BEGIN
  INSERT INTO public.rpc_rate_limits AS r (bucket, subject, window_start, hits)
  VALUES (p_bucket, COALESCE(p_subject, 'unknown'), v_window, 1)
  ON CONFLICT (bucket, subject, window_start) DO UPDATE SET hits = r.hits + 1
  RETURNING hits INTO v_hits;

  IF random() < 0.01 THEN
    DELETE FROM public.rpc_rate_limits WHERE window_start < now() - INTERVAL '1 day';
  END IF;

  IF v_hits > p_max THEN
    RAISE EXCEPTION 'rate_limited: too many requests, please wait and try again'
      USING ERRCODE = 'P0001', HINT = 'rate_limited';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.enforce_rate_limit(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')          THEN REVOKE ALL ON FUNCTION public.enforce_rate_limit(TEXT, TEXT, INTEGER, INTEGER) FROM anon;          END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON FUNCTION public.enforce_rate_limit(TEXT, TEXT, INTEGER, INTEGER) FROM authenticated; END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.enforce_rate_limit(TEXT, TEXT, INTEGER, INTEGER) TO service_role;

-- Applications: 5 per hour per IP. Runs inside submit_institution_application
-- (SECURITY DEFINER), so it cannot be skipped by calling the RPC directly.
CREATE OR REPLACE FUNCTION public.limit_application_submissions()
  RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    PERFORM public.enforce_rate_limit('submit_institution_application', public.request_client_ip(), 5, 3600);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.limit_application_submissions() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_limit_application_submissions ON public.institution_applications;
CREATE TRIGGER trg_limit_application_submissions
  BEFORE INSERT ON public.institution_applications
  FOR EACH ROW EXECUTE FUNCTION public.limit_application_submissions();

CREATE OR REPLACE FUNCTION public.check_slug_available(p_slug TEXT)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_slug TEXT;
BEGIN
  -- 60 checks per 10 minutes per IP: typing-speed friendly, stops enumeration.
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    PERFORM public.enforce_rate_limit('check_slug_available', public.request_client_ip(), 60, 600);
  END IF;
  IF p_slug IS NULL THEN
    RETURN FALSE;
  END IF;

  v_slug := lower(trim(p_slug));
  IF v_slug !~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$' THEN
    RETURN FALSE;
  END IF;

  -- Reserved platform subdomains
  IF v_slug = ANY (ARRAY['www','api','admin','platform','console','billing','app','gmis','support','docs','status','mail']) THEN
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

-- ── 2. Platform-admin helpers ──────────────────────────────
CREATE OR REPLACE FUNCTION public.is_platform_admin()
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.platform_admins p
    WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
  );
$$;
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, service_role;

-- aal2 = the session passed a TOTP challenge (Supabase Auth MFA).
CREATE OR REPLACE FUNCTION public.current_aal()
  RETURNS TEXT LANGUAGE sql STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', TRUE), '')::JSONB ->> 'aal', '');
$$;
REVOKE ALL ON FUNCTION public.current_aal() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_aal() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_platform_admin_mfa()
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT public.is_platform_admin() AND public.current_aal() = 'aal2';
$$;
REVOKE ALL ON FUNCTION public.is_platform_admin_mfa() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin_mfa() TO authenticated, service_role;

-- ── 3. Currency-aware plans ────────────────────────────────
ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS plan_key            TEXT,
  ADD COLUMN IF NOT EXISTS currency_code       CHAR(3)  NOT NULL DEFAULT 'NGN',
  ADD COLUMN IF NOT EXISTS currency_minor_units SMALLINT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS price_minor         BIGINT,
  ADD COLUMN IF NOT EXISTS provider_plan_codes JSONB    NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS sort_order          INTEGER  NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE public.subscription_plans
SET price_minor = round(COALESCE(price_ngn, 0) * 100)::BIGINT
WHERE price_minor IS NULL;

UPDATE public.subscription_plans
SET plan_key = lower(split_part(COALESCE(NULLIF(slug, 'plan'), name), '-', 1))
WHERE plan_key IS NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_plans_cycle_chk') THEN
    ALTER TABLE public.subscription_plans
      ADD CONSTRAINT subscription_plans_cycle_chk
      CHECK (billing_cycle IN ('monthly', 'quarterly', 'biannual', 'yearly')) NOT VALID;
  END IF;
END $$;

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_read_active_plans  ON public.subscription_plans;
DROP POLICY IF EXISTS admin_read_all_plans      ON public.subscription_plans;
DROP POLICY IF EXISTS admin_manage_plans        ON public.subscription_plans;
CREATE POLICY public_read_active_plans ON public.subscription_plans
  FOR SELECT USING (is_active = TRUE);
CREATE POLICY admin_read_all_plans ON public.subscription_plans
  FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE POLICY admin_manage_plans ON public.subscription_plans
  FOR ALL TO authenticated
  USING (public.is_platform_admin_mfa())
  WITH CHECK (public.is_platform_admin_mfa());
GRANT SELECT ON public.subscription_plans TO anon, authenticated;
GRANT INSERT, UPDATE ON public.subscription_plans TO authenticated;

-- ── 4. Access override on organizations ────────────────────
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS access_override      TEXT,
  ADD COLUMN IF NOT EXISTS access_reason        TEXT,
  ADD COLUMN IF NOT EXISTS access_changed_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS access_changed_by    UUID REFERENCES public.platform_admins(id),
  ADD COLUMN IF NOT EXISTS billing_grace_days   INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS billing_email        TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organizations_access_override_chk') THEN
    ALTER TABLE public.organizations
      ADD CONSTRAINT organizations_access_override_chk
      CHECK (access_override IS NULL OR access_override IN ('open', 'locked'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organizations_grace_chk') THEN
    ALTER TABLE public.organizations
      ADD CONSTRAINT organizations_grace_chk CHECK (billing_grace_days BETWEEN 0 AND 60);
  END IF;
END $$;

-- Grandfather every school that is already live: nothing changes for them
-- until a platform admin switches the school to automatic billing.
UPDATE public.organizations
SET access_override   = 'open',
    access_reason     = 'Grandfathered when subscription billing shipped (0013)',
    access_changed_at = NOW()
WHERE status = 'approved' AND access_override IS NULL;

-- Access columns are written only through the RPCs below.
REVOKE UPDATE ON public.organizations FROM authenticated;
GRANT UPDATE (
  name, email, phone, address, website, logo_url, type, state, country,
  status, rejection_reason, approved_by, approved_at, locked_at, lock_reason,
  last_health_check_at, last_health_status, updated_at
) ON public.organizations TO authenticated;

-- ── 5. Subscriptions, server-only secrets, billing events ──
CREATE TABLE IF NOT EXISTS public.org_subscriptions (
  org_id                      UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id                     UUID REFERENCES public.subscription_plans(id),
  status                      TEXT NOT NULL DEFAULT 'none',
  billing_cycle               TEXT,
  currency_code               CHAR(3),
  amount_minor                BIGINT,
  provider                    TEXT NOT NULL DEFAULT 'paystack',
  provider_customer_code      TEXT,
  provider_subscription_code  TEXT,
  current_period_end          TIMESTAMPTZ,
  last_payment_at             TIMESTAMPTZ,
  last_reference              TEXT,
  last_failure_at             TIMESTAMPTZ,
  source                      TEXT NOT NULL DEFAULT 'provider',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT org_subscriptions_status_chk
    CHECK (status IN ('none', 'active', 'attention', 'non_renewing', 'cancelled', 'past_due')),
  CONSTRAINT org_subscriptions_source_chk CHECK (source IN ('provider', 'manual'))
);
CREATE INDEX IF NOT EXISTS idx_org_subscriptions_sub_code ON public.org_subscriptions(provider_subscription_code);
CREATE INDEX IF NOT EXISTS idx_org_subscriptions_cust_code ON public.org_subscriptions(provider_customer_code);

-- Paystack's email_token lets the holder cancel a subscription: service role only.
CREATE TABLE IF NOT EXISTS public.org_billing_secrets (
  org_id               UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  provider_email_token TEXT,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.billing_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider    TEXT NOT NULL DEFAULT 'paystack',
  event_key   TEXT NOT NULL,
  event       TEXT NOT NULL,
  org_id      UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  reference   TEXT,
  amount_minor BIGINT,
  currency_code CHAR(3),
  outcome     TEXT NOT NULL DEFAULT 'processed',
  detail      TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, event_key)
);
CREATE INDEX IF NOT EXISTS idx_billing_events_org ON public.billing_events(org_id, received_at DESC);

ALTER TABLE public.org_subscriptions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_billing_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_events      ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.org_subscriptions, public.org_billing_secrets, public.billing_events FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.org_subscriptions, public.org_billing_secrets, public.billing_events FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.org_subscriptions, public.org_billing_secrets, public.billing_events FROM authenticated;
  END IF;
END $$;
GRANT SELECT ON public.org_subscriptions, public.billing_events TO authenticated;
GRANT ALL ON public.org_subscriptions, public.org_billing_secrets, public.billing_events TO service_role;

DROP POLICY IF EXISTS admin_read_subscriptions ON public.org_subscriptions;
CREATE POLICY admin_read_subscriptions ON public.org_subscriptions
  FOR SELECT TO authenticated USING (public.is_platform_admin());
DROP POLICY IF EXISTS admin_read_billing_events ON public.billing_events;
CREATE POLICY admin_read_billing_events ON public.billing_events
  FOR SELECT TO authenticated USING (public.is_platform_admin());
-- org_billing_secrets: no policy at all → only service_role (bypasses RLS).

-- ── 6. Effective portal access ─────────────────────────────
CREATE OR REPLACE FUNCTION public.org_portal_access(p_org_id UUID)
  RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_sub public.org_subscriptions%ROWTYPE;
BEGIN
  SELECT * INTO v_org FROM public.organizations WHERE id = p_org_id;
  IF NOT FOUND OR v_org.status <> 'approved' THEN RETURN 'restricted'; END IF;
  IF v_org.access_override = 'locked' THEN RETURN 'restricted'; END IF;
  IF v_org.access_override = 'open'   THEN RETURN 'open'; END IF;

  SELECT * INTO v_sub FROM public.org_subscriptions WHERE org_id = p_org_id;
  IF FOUND
     AND v_sub.status IN ('active', 'attention', 'non_renewing', 'past_due', 'cancelled')
     AND v_sub.current_period_end IS NOT NULL
     AND v_sub.current_period_end + make_interval(days => v_org.billing_grace_days) >= NOW() THEN
    RETURN 'open';
  END IF;
  RETURN 'restricted';
END $$;
REVOKE ALL ON FUNCTION public.org_portal_access(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.org_portal_access(UUID) TO anon, authenticated, service_role;

-- Column order id..date_format must be preserved; new columns are appended.
CREATE OR REPLACE VIEW public.org_public AS
  SELECT
    o.id,
    o.name,
    o.slug,
    o.logo_url,
    o.supabase_url,
    o.supabase_anon_key,
    o.status,
    o.type,
    o.state,
    o.country,
    o.category_id,
    o.enabled_stages,
    o.country_code,
    o.currency_code,
    o.currency_minor_units,
    o.locale,
    o.timezone,
    o.default_language,
    o.date_format,
    public.org_portal_access(o.id) AS portal_access,
    p.max_students                 AS plan_max_students,
    p.max_lecturers                AS plan_max_staff
  FROM public.organizations o
  LEFT JOIN public.org_subscriptions s ON s.org_id = o.id
  LEFT JOIN public.subscription_plans p ON p.id = COALESCE(s.plan_id, o.plan_id)
  WHERE o.status = 'approved';

ALTER VIEW public.org_public SET (security_invoker = false);
REVOKE ALL ON public.org_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_public TO anon, authenticated, service_role;

-- ── 7. Admin RPCs (MFA required, audited server-side) ──────
CREATE OR REPLACE FUNCTION public.platform_admin_id_mfa()
  RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT public.is_platform_admin_mfa() THEN
    RAISE EXCEPTION 'mfa_required: an active platform admin with a verified authenticator is required'
      USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_id FROM public.platform_admins WHERE supabase_uid = auth.uid() AND is_active = TRUE LIMIT 1;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.platform_admin_id_mfa() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.platform_admin_id_mfa() TO authenticated;

-- p_mode: 'auto' (payment decides) | 'open' | 'locked'
CREATE OR REPLACE FUNCTION public.set_org_access(p_org_id UUID, p_mode TEXT, p_reason TEXT DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_admin  UUID := public.platform_admin_id_mfa();
  v_mode   TEXT := lower(trim(COALESCE(p_mode, '')));
  v_before TEXT;
  v_slug   TEXT;
BEGIN
  IF v_mode NOT IN ('auto', 'open', 'locked') THEN
    RAISE EXCEPTION 'Unsupported access mode: %', p_mode USING ERRCODE = '22023';
  END IF;
  IF v_mode = 'locked' AND NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A reason is required to lock a school' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(access_override, 'auto'), slug INTO v_before, v_slug
  FROM public.organizations WHERE id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization not found' USING ERRCODE = 'P0002'; END IF;

  UPDATE public.organizations SET
    access_override   = CASE WHEN v_mode = 'auto' THEN NULL ELSE v_mode END,
    access_reason     = NULLIF(trim(COALESCE(p_reason, '')), ''),
    access_changed_at = NOW(),
    access_changed_by = v_admin,
    locked_at         = CASE WHEN v_mode = 'locked' THEN NOW() ELSE NULL END,
    lock_reason       = CASE WHEN v_mode = 'locked' THEN NULLIF(trim(p_reason), '') ELSE NULL END
  WHERE id = p_org_id;

  INSERT INTO public.audit_logs (admin_id, org_id, action, details)
  VALUES (v_admin, p_org_id, 'ORG_ACCESS_' || upper(v_mode),
          jsonb_build_object('slug', v_slug, 'from', v_before, 'to', v_mode, 'reason', p_reason));

  RETURN jsonb_build_object('org_id', p_org_id, 'mode', v_mode, 'portal_access', public.org_portal_access(p_org_id));
END $$;
REVOKE ALL ON FUNCTION public.set_org_access(UUID, TEXT, TEXT) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.set_org_access(UUID, TEXT, TEXT) FROM anon;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.set_org_access(UUID, TEXT, TEXT) TO authenticated;

-- Assign (or change) the plan a school is on. Billing details are untouched.
CREATE OR REPLACE FUNCTION public.set_org_plan(p_org_id UUID, p_plan_id UUID, p_grace_days INTEGER DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_admin UUID := public.platform_admin_id_mfa();
BEGIN
  IF p_plan_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.subscription_plans WHERE id = p_plan_id) THEN
    RAISE EXCEPTION 'Plan not found' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.organizations
  SET plan_id = p_plan_id,
      billing_grace_days = COALESCE(p_grace_days, billing_grace_days)
  WHERE id = p_org_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization not found' USING ERRCODE = 'P0002'; END IF;

  INSERT INTO public.org_subscriptions (org_id, plan_id) VALUES (p_org_id, p_plan_id)
  ON CONFLICT (org_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, updated_at = NOW();

  INSERT INTO public.audit_logs (admin_id, org_id, action, details)
  VALUES (v_admin, p_org_id, 'ORG_PLAN_SET', jsonb_build_object('plan_id', p_plan_id, 'grace_days', p_grace_days));
  RETURN jsonb_build_object('org_id', p_org_id, 'plan_id', p_plan_id);
END $$;
REVOKE ALL ON FUNCTION public.set_org_plan(UUID, UUID, INTEGER) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.set_org_plan(UUID, UUID, INTEGER) FROM anon;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.set_org_plan(UUID, UUID, INTEGER) TO authenticated;

-- Offline payment (bank transfer, invoice): extend paid-up-to by N cycles.
CREATE OR REPLACE FUNCTION public.record_manual_subscription(
  p_org_id UUID, p_plan_id UUID, p_cycles INTEGER, p_reference TEXT, p_amount_minor BIGINT DEFAULT NULL
)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_admin  UUID := public.platform_admin_id_mfa();
  v_plan   public.subscription_plans%ROWTYPE;
  v_from   TIMESTAMPTZ;
  v_step   INTERVAL;
  v_end    TIMESTAMPTZ;
BEGIN
  IF p_cycles IS NULL OR p_cycles < 1 OR p_cycles > 24 THEN
    RAISE EXCEPTION 'Cycles must be between 1 and 24' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(trim(COALESCE(p_reference, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A payment reference is required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_plan FROM public.subscription_plans WHERE id = p_plan_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plan not found' USING ERRCODE = 'P0002'; END IF;

  v_step := CASE v_plan.billing_cycle
    WHEN 'monthly'   THEN INTERVAL '1 month'
    WHEN 'quarterly' THEN INTERVAL '3 months'
    WHEN 'biannual'  THEN INTERVAL '6 months'
    ELSE INTERVAL '1 year' END;

  SELECT GREATEST(COALESCE(current_period_end, NOW()), NOW()) INTO v_from
  FROM public.org_subscriptions WHERE org_id = p_org_id;
  v_from := COALESCE(v_from, NOW());
  v_end  := v_from + (v_step * p_cycles);

  INSERT INTO public.org_subscriptions (
    org_id, plan_id, status, billing_cycle, currency_code, amount_minor,
    current_period_end, last_payment_at, last_reference, source, updated_at
  ) VALUES (
    p_org_id, p_plan_id, 'active', v_plan.billing_cycle, v_plan.currency_code,
    COALESCE(p_amount_minor, v_plan.price_minor * p_cycles), v_end, NOW(), trim(p_reference), 'manual', NOW()
  )
  ON CONFLICT (org_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id, status = 'active', billing_cycle = EXCLUDED.billing_cycle,
    currency_code = EXCLUDED.currency_code, amount_minor = EXCLUDED.amount_minor,
    current_period_end = EXCLUDED.current_period_end, last_payment_at = NOW(),
    last_reference = EXCLUDED.last_reference, source = 'manual', updated_at = NOW();

  UPDATE public.organizations
  SET plan_id = p_plan_id, payment_status = 'paid', last_payment_at = NOW(), subscription_end = v_end,
      subscription_start = COALESCE(subscription_start, NOW())
  WHERE id = p_org_id;

  INSERT INTO public.billing_events (provider, event_key, event, org_id, reference, amount_minor, currency_code, detail)
  VALUES ('manual', 'manual:' || p_org_id || ':' || trim(p_reference), 'manual.payment', p_org_id, trim(p_reference),
          COALESCE(p_amount_minor, v_plan.price_minor * p_cycles), v_plan.currency_code,
          'Recorded by platform admin for ' || p_cycles || ' cycle(s)');

  INSERT INTO public.audit_logs (admin_id, org_id, action, details)
  VALUES (v_admin, p_org_id, 'ORG_MANUAL_PAYMENT',
          jsonb_build_object('plan_id', p_plan_id, 'cycles', p_cycles, 'reference', p_reference, 'paid_until', v_end));

  RETURN jsonb_build_object('org_id', p_org_id, 'paid_until', v_end, 'portal_access', public.org_portal_access(p_org_id));
END $$;
REVOKE ALL ON FUNCTION public.record_manual_subscription(UUID, UUID, INTEGER, TEXT, BIGINT) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.record_manual_subscription(UUID, UUID, INTEGER, TEXT, BIGINT) FROM anon;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.record_manual_subscription(UUID, UUID, INTEGER, TEXT, BIGINT) TO authenticated;

-- Default privileges on Supabase also grant anon EXECUTE on new functions.
-- None of these are for anonymous callers.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.platform_admin_id_mfa()            FROM anon;
    REVOKE ALL ON FUNCTION public.is_platform_admin()                FROM anon;
    REVOKE ALL ON FUNCTION public.is_platform_admin_mfa()            FROM anon;
    REVOKE ALL ON FUNCTION public.current_aal()                      FROM anon;
    REVOKE ALL ON FUNCTION public.limit_application_submissions()    FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.limit_application_submissions()    FROM authenticated;
  END IF;
END $$;

-- ── 8. Signup alert bookkeeping ────────────────────────────
ALTER TABLE public.institution_applications
  ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;

INSERT INTO public.platform_schema_migrations (version, description, checksum)
VALUES ('0013_platform_subscriptions_access', 'Subscriptions, payment-driven portal access, admin access overrides, plan limits, onboarding rate limits', '0013-v1')
ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description, checksum = EXCLUDED.checksum, applied_at = NOW();

COMMIT;
