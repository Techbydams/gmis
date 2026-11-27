-- ============================================================
-- GMIS Phase 1 Platform Master DB Migration
-- Version: 0002_platform_phase1_onboarding_and_provisioning
-- Target DB: Platform Master DB (arbgvtpjcvfcckepdhef)
--
-- Prerequisites (Phase 0 by OpenCode):
--   - platform_admins (with is_active BOOLEAN, supabase_uid UUID)
--   - organizations, organization_documents, features, org_feature_toggles,
--     audit_logs, org_public
--   - vault_service_key_id on organizations (created defensively if absent)
--
-- Idempotent & Transactional. All SECURITY DEFINER RPCs pin
-- SET search_path = public, pg_catalog and revoke PUBLIC EXECUTE.
--
-- GMIS · A product of DAMS Technologies · gmis.app
-- ============================================================

BEGIN;

-- ── 0. Extensions & Schema Version Registry ─────────────────
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'supabase_vault') THEN
    CREATE EXTENSION IF NOT EXISTS supabase_vault;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'supabase_vault extension creation skipped (insufficient_privilege)';
END $$;

CREATE TABLE IF NOT EXISTS public.platform_schema_migrations (
  version     VARCHAR(128) PRIMARY KEY,
  description TEXT         NOT NULL,
  checksum    VARCHAR(128) NOT NULL,
  applied_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ── 1. Root Catalog Tables (Topological Wave 1) ─────────────
-- Note: default_template_id FK added AFTER academic_structure_templates exists.
CREATE TABLE IF NOT EXISTS public.institution_categories (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key                  VARCHAR(64)  NOT NULL UNIQUE,
  label                VARCHAR(120) NOT NULL,
  description          TEXT,
  supports_multi_stage BOOLEAN      NOT NULL DEFAULT FALSE,
  default_stages       TEXT[]       NOT NULL DEFAULT ARRAY['undergraduate']::TEXT[],
  default_template_id  UUID,
  required_doc_types   JSONB        NOT NULL DEFAULT '[]'::jsonb,
  is_active            BOOLEAN      NOT NULL DEFAULT TRUE,
  sort_order           INT          NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.academic_structure_templates (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key                  VARCHAR(64)  NOT NULL UNIQUE,
  name                 VARCHAR(160) NOT NULL,
  description          TEXT,
  country_code         CHAR(2)      NOT NULL DEFAULT 'NG',
  default_currency     CHAR(3)      NOT NULL DEFAULT 'NGN',
  currency_minor_units SMALLINT     NOT NULL DEFAULT 2 CHECK (currency_minor_units BETWEEN 0 AND 4),
  default_locale       VARCHAR(16)  NOT NULL DEFAULT 'en-NG',
  default_timezone     VARCHAR(64)  NOT NULL DEFAULT 'Africa/Lagos',
  default_language     VARCHAR(16)  NOT NULL DEFAULT 'en',
  date_format          VARCHAR(24)  NOT NULL DEFAULT 'DD/MM/YYYY',
  stages_seed          JSONB        NOT NULL DEFAULT '[]'::jsonb,
  levels_seed          JSONB        NOT NULL DEFAULT '[]'::jsonb,
  divisions_seed       JSONB        NOT NULL DEFAULT '[]'::jsonb,
  periods_seed         JSONB        NOT NULL DEFAULT '[]'::jsonb,
  grading_seed         JSONB        NOT NULL DEFAULT '[]'::jsonb,
  blueprints_seed      JSONB        NOT NULL DEFAULT '[]'::jsonb,
  terminology_seed     JSONB        NOT NULL DEFAULT '{}'::jsonb,
  default_features     TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_active            BOOLEAN      NOT NULL DEFAULT TRUE,
  sort_order           INT          NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ── 2. Deferred Circular FK ─────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_cat_default_template'
  ) THEN
    ALTER TABLE public.institution_categories
      ADD CONSTRAINT fk_cat_default_template
      FOREIGN KEY (default_template_id)
      REFERENCES public.academic_structure_templates(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- ── 3. Extend Existing Core Platform Tables ─────────────────
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS category_id           UUID REFERENCES public.institution_categories(id),
  ADD COLUMN IF NOT EXISTS enabled_stages        TEXT[]       NOT NULL DEFAULT ARRAY['undergraduate']::TEXT[],
  ADD COLUMN IF NOT EXISTS country_code          CHAR(2)      NOT NULL DEFAULT 'NG',
  ADD COLUMN IF NOT EXISTS currency_code         CHAR(3)      NOT NULL DEFAULT 'NGN',
  ADD COLUMN IF NOT EXISTS currency_minor_units  SMALLINT     NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS locale                VARCHAR(16)  NOT NULL DEFAULT 'en-NG',
  ADD COLUMN IF NOT EXISTS timezone              VARCHAR(64)  NOT NULL DEFAULT 'Africa/Lagos',
  ADD COLUMN IF NOT EXISTS default_language      VARCHAR(16)  NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS date_format           VARCHAR(24)  NOT NULL DEFAULT 'DD/MM/YYYY',
  ADD COLUMN IF NOT EXISTS supabase_project_id   VARCHAR(64),
  ADD COLUMN IF NOT EXISTS vault_service_key_id  UUID,
  ADD COLUMN IF NOT EXISTS vault_db_pass_id      UUID,
  ADD COLUMN IF NOT EXISTS hosting_mode          VARCHAR(32)  NOT NULL DEFAULT 'managed_create',
  ADD COLUMN IF NOT EXISTS schema_version        VARCHAR(32)  NOT NULL DEFAULT '1.0.0',
  ADD COLUMN IF NOT EXISTS last_health_check_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_health_status    VARCHAR(32)  NOT NULL DEFAULT 'unknown';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'organizations_hosting_mode_check'
  ) THEN
    ALTER TABLE public.organizations
      ADD CONSTRAINT organizations_hosting_mode_check
      CHECK (hosting_mode IN ('managed_create', 'byo_verified'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'organizations_currency_minor_units_check'
  ) THEN
    ALTER TABLE public.organizations
      ADD CONSTRAINT organizations_currency_minor_units_check
      CHECK (currency_minor_units BETWEEN 0 AND 4);
  END IF;
END $$;

-- Extend features catalog for multi-sector awareness
ALTER TABLE public.features
  ADD COLUMN IF NOT EXISTS applicable_sectors   TEXT[]  NOT NULL DEFAULT ARRAY['all']::TEXT[],
  ADD COLUMN IF NOT EXISTS is_entitlement_gated BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS default_enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sort_order           INT     NOT NULL DEFAULT 0;

-- ── 4. Institution Applications (11-State Lifecycle) ──────────
CREATE TABLE IF NOT EXISTS public.institution_applications (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                   UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  name                     VARCHAR(200) NOT NULL,
  proposed_slug            VARCHAR(48)  NOT NULL,
  category_id              UUID         NOT NULL REFERENCES public.institution_categories(id),
  selected_stages          TEXT[]       NOT NULL,
  template_id              UUID         REFERENCES public.academic_structure_templates(id) ON DELETE SET NULL,
  hosting_mode             VARCHAR(32)  NOT NULL DEFAULT 'managed_create',
  country_code             CHAR(2)      NOT NULL DEFAULT 'NG',
  country                  VARCHAR(120) NOT NULL,
  region_state             VARCHAR(120),
  currency_code            CHAR(3)      NOT NULL DEFAULT 'NGN',
  currency_minor_units     SMALLINT     NOT NULL DEFAULT 2,
  locale                   VARCHAR(16)  NOT NULL DEFAULT 'en-NG',
  timezone                 VARCHAR(64)  NOT NULL DEFAULT 'Africa/Lagos',
  default_language         VARCHAR(16)  NOT NULL DEFAULT 'en',
  date_format              VARCHAR(24)  NOT NULL DEFAULT 'DD/MM/YYYY',
  address                  TEXT,
  phone                    VARCHAR(40),
  website                  VARCHAR(255),
  admin_name               VARCHAR(160) NOT NULL,
  admin_email              VARCHAR(255) NOT NULL,
  admin_phone              VARCHAR(40),
  byo_supabase_url         VARCHAR(500),
  byo_supabase_anon_key    TEXT,
  byo_vault_service_key_id UUID,
  byo_vault_db_pass_id     UUID,
  status                   VARCHAR(32)  NOT NULL DEFAULT 'submitted',
  info_request_message     TEXT,
  rejection_reason         TEXT,
  reviewed_by              UUID REFERENCES public.platform_admins(id),
  reviewed_at              TIMESTAMPTZ,
  submitted_at             TIMESTAMPTZ  DEFAULT NOW(),
  created_at               TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT institution_applications_slug_format_check
    CHECK (proposed_slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  CONSTRAINT institution_applications_stages_nonempty
    CHECK (cardinality(selected_stages) >= 1),
  CONSTRAINT institution_applications_hosting_mode_check
    CHECK (hosting_mode IN ('managed_create', 'byo_verified')),
  CONSTRAINT institution_applications_minor_units_check
    CHECK (currency_minor_units BETWEEN 0 AND 4),
  CONSTRAINT institution_applications_status_check
    CHECK (status IN (
      'draft',
      'submitted',
      'under_review',
      'info_required',
      'approved',
      'rejected',
      'provisioning',
      'provision_failed',
      'provisioned',
      'active',
      'suspended'
    ))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_institution_applications_active_slug
  ON public.institution_applications (lower(proposed_slug))
  WHERE status NOT IN ('rejected', 'draft');

CREATE INDEX IF NOT EXISTS idx_institution_applications_status_created
  ON public.institution_applications (status, created_at DESC);

-- State transition validator matching GMIS_DATABASE_EVOLUTION.md §2.2
CREATE OR REPLACE FUNCTION public.enforce_application_status_transition()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_allowed BOOLEAN := FALSE;
BEGIN
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;

  CASE OLD.status
    WHEN 'draft' THEN
      v_allowed := NEW.status IN ('submitted', 'rejected');
    WHEN 'submitted' THEN
      v_allowed := NEW.status IN ('under_review', 'info_required', 'approved', 'rejected');
    WHEN 'under_review' THEN
      v_allowed := NEW.status IN ('info_required', 'approved', 'rejected');
    WHEN 'info_required' THEN
      v_allowed := NEW.status IN ('submitted', 'under_review', 'rejected');
    WHEN 'approved' THEN
      v_allowed := NEW.status IN ('provisioning', 'rejected', 'info_required');
    WHEN 'provisioning' THEN
      v_allowed := NEW.status IN ('provisioned', 'provision_failed', 'active');
    WHEN 'provision_failed' THEN
      v_allowed := NEW.status IN ('provisioning', 'rejected');
    WHEN 'provisioned' THEN
      v_allowed := NEW.status IN ('active', 'suspended');
    WHEN 'active' THEN
      v_allowed := NEW.status IN ('suspended');
    WHEN 'suspended' THEN
      v_allowed := NEW.status IN ('active', 'rejected');
    ELSE
      v_allowed := FALSE;
  END CASE;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid institution_applications status transition: % -> %', OLD.status, NEW.status
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS t_enforce_application_status_transition ON public.institution_applications;
CREATE TRIGGER t_enforce_application_status_transition
  BEFORE UPDATE OF status ON public.institution_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_application_status_transition();

-- ── 5. Extend organization_documents (Global Doc Keys & App Link) ─
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.organization_documents'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%document_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.organization_documents DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.organization_documents
  ALTER COLUMN org_id DROP NOT NULL;

ALTER TABLE public.organization_documents
  ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES public.institution_applications(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS verified       BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS verified_by    UUID REFERENCES public.platform_admins(id),
  ADD COLUMN IF NOT EXISTS verified_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS notes          TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'org_docs_parent_ref_check'
  ) THEN
    ALTER TABLE public.organization_documents
      ADD CONSTRAINT org_docs_parent_ref_check
      CHECK (org_id IS NOT NULL OR application_id IS NOT NULL);
  END IF;
END $$;

-- ── 6. Dependent Children & Telemetry (Waves 5-6) ───────────
CREATE TABLE IF NOT EXISTS public.application_reviews (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID        NOT NULL REFERENCES public.institution_applications(id) ON DELETE CASCADE,
  actor_uid      UUID,
  actor_admin_id UUID        REFERENCES public.platform_admins(id),
  from_status    VARCHAR(32),
  to_status      VARCHAR(32) NOT NULL,
  notes          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_application_reviews_app_created
  ON public.application_reviews (application_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.provisioning_jobs (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id       UUID         NOT NULL UNIQUE REFERENCES public.institution_applications(id) ON DELETE CASCADE,
  org_id               UUID         REFERENCES public.organizations(id) ON DELETE SET NULL,
  idempotency_key      VARCHAR(128) NOT NULL UNIQUE,
  hosting_mode         VARCHAR(32)  NOT NULL DEFAULT 'managed_create' CHECK (hosting_mode IN ('managed_create','byo_verified')),
  status               VARCHAR(32)  NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','waiting_project_ready','completed','failed')),
  current_step         VARCHAR(64),
  completed_steps      TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
  supabase_project_ref VARCHAR(64),
  external_request_id  VARCHAR(128),
  attempt_count        INT          NOT NULL DEFAULT 0,
  heartbeat_at         TIMESTAMPTZ,
  error_message        TEXT,
  triggered_by         UUID         REFERENCES public.platform_admins(id),
  started_at           TIMESTAMPTZ,
  completed_at         TIMESTAMPTZ,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.provisioning_logs (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id     UUID        NOT NULL REFERENCES public.provisioning_jobs(id) ON DELETE CASCADE,
  step_name  VARCHAR(64) NOT NULL,
  level      VARCHAR(16) NOT NULL DEFAULT 'info' CHECK (level IN ('debug','info','warn','error')),
  message    TEXT        NOT NULL,
  metadata   JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_provisioning_logs_job_created
  ON public.provisioning_logs (job_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.tenant_health_checks (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  checked_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status         VARCHAR(24) NOT NULL CHECK (status IN ('healthy','degraded','unreachable','unknown')),
  latency_ms     INT,
  schema_version VARCHAR(32),
  error          TEXT
);

CREATE INDEX IF NOT EXISTS idx_tenant_health_checks_org_time
  ON public.tenant_health_checks (org_id, checked_at DESC);

-- Updated_at triggers on new mutable tables
DROP TRIGGER IF EXISTS t_institution_categories_updated ON public.institution_categories;
CREATE TRIGGER t_institution_categories_updated
  BEFORE UPDATE ON public.institution_categories
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

DROP TRIGGER IF EXISTS t_academic_structure_templates_updated ON public.academic_structure_templates;
CREATE TRIGGER t_academic_structure_templates_updated
  BEFORE UPDATE ON public.academic_structure_templates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

DROP TRIGGER IF EXISTS t_institution_applications_updated ON public.institution_applications;
CREATE TRIGGER t_institution_applications_updated
  BEFORE UPDATE ON public.institution_applications
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

DROP TRIGGER IF EXISTS t_provisioning_jobs_updated ON public.provisioning_jobs;
CREATE TRIGGER t_provisioning_jobs_updated
  BEFORE UPDATE ON public.provisioning_jobs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ── 7. Safe Public View org_public ──────────────────────────
-- PostgreSQL CREATE OR REPLACE VIEW requires preserving existing column
-- order (id..country) and strictly appending new columns at the end.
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
    country,
    category_id,
    enabled_stages,
    country_code,
    currency_code,
    currency_minor_units,
    locale,
    timezone,
    default_language,
    date_format
  FROM public.organizations
  WHERE status = 'approved';

ALTER VIEW public.org_public SET (security_invoker = false);
REVOKE ALL ON public.org_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_public TO anon, authenticated, service_role;

-- ── 8. Row Level Security on All Phase 1 Tables ─────────────
ALTER TABLE public.institution_categories      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_structure_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_applications    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_reviews         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provisioning_jobs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provisioning_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_health_checks        ENABLE ROW LEVEL SECURITY;

-- Catalog tables: active rows readable by everyone; admins manage all
DROP POLICY IF EXISTS public_read_active_categories   ON public.institution_categories;
DROP POLICY IF EXISTS admin_manage_categories         ON public.institution_categories;
CREATE POLICY public_read_active_categories ON public.institution_categories
  FOR SELECT TO anon, authenticated USING (is_active = TRUE);
CREATE POLICY admin_manage_categories ON public.institution_categories
  FOR ALL TO authenticated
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

DROP POLICY IF EXISTS public_read_active_templates    ON public.academic_structure_templates;
DROP POLICY IF EXISTS admin_manage_templates          ON public.academic_structure_templates;
CREATE POLICY public_read_active_templates ON public.academic_structure_templates
  FOR SELECT TO anon, authenticated USING (is_active = TRUE);
CREATE POLICY admin_manage_templates ON public.academic_structure_templates
  FOR ALL TO authenticated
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

-- Applications: ZERO direct client INSERT/SELECT/UPDATE by anon or tenant users;
-- pre-auth onboarding MUST enter via submit_institution_application() RPC.
-- Active platform_admins can inspect & review; service_role manages provisioning state.
DROP POLICY IF EXISTS admin_manage_applications       ON public.institution_applications;
CREATE POLICY admin_manage_applications ON public.institution_applications
  FOR ALL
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

DROP POLICY IF EXISTS admin_manage_application_reviews ON public.application_reviews;
CREATE POLICY admin_manage_application_reviews ON public.application_reviews
  FOR ALL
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

-- Provisioning jobs, logs & health checks: admin SELECT only (worker writes with service_role)
DROP POLICY IF EXISTS admin_read_provisioning_jobs    ON public.provisioning_jobs;
CREATE POLICY admin_read_provisioning_jobs ON public.provisioning_jobs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS admin_read_provisioning_logs    ON public.provisioning_logs;
CREATE POLICY admin_read_provisioning_logs ON public.provisioning_logs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS admin_read_tenant_health_checks ON public.tenant_health_checks;
CREATE POLICY admin_read_tenant_health_checks ON public.tenant_health_checks
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_admins p
      WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE
    )
  );

-- ── 9. Hardened SECURITY DEFINER RPCs ───────────────────────

-- 9.1 check_slug_available(p_slug TEXT)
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

-- 9.2 submit_institution_application(p_payload JSONB)
CREATE OR REPLACE FUNCTION public.submit_institution_application(p_payload JSONB)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_name          TEXT;
  v_slug          TEXT;
  v_category_id   UUID;
  v_template_id   UUID;
  v_stages        TEXT[];
  v_country_code  CHAR(2);
  v_country       TEXT;
  v_region        TEXT;
  v_currency      CHAR(3);
  v_minor_units   SMALLINT;
  v_locale        TEXT;
  v_timezone      TEXT;
  v_language      TEXT;
  v_date_format   TEXT;
  v_address       TEXT;
  v_phone         TEXT;
  v_website       TEXT;
  v_admin_name    TEXT;
  v_admin_email   TEXT;
  v_admin_phone   TEXT;
  v_hosting_mode  TEXT;
  v_byo_url       TEXT;
  v_byo_anon      TEXT;
  v_app_id        UUID;
  v_doc           JSONB;
  v_doc_type      TEXT;
  v_doc_url       TEXT;
  v_doc_name      TEXT;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid application payload' USING ERRCODE = '22023';
  END IF;

  v_name        := NULLIF(trim(p_payload->>'name'), '');
  v_slug        := lower(COALESCE(NULLIF(trim(p_payload->>'proposed_slug'), ''), ''));
  v_country     := NULLIF(trim(p_payload->>'country'), '');
  v_country_code := upper(COALESCE(NULLIF(trim(p_payload->>'country_code'), ''), 'NG'))::CHAR(2);
  v_region      := NULLIF(trim(p_payload->>'region_state'), '');
  v_currency    := upper(COALESCE(NULLIF(trim(p_payload->>'currency_code'), ''), 'NGN'))::CHAR(3);
  v_minor_units := COALESCE((p_payload->>'currency_minor_units')::SMALLINT, 2);
  v_locale      := COALESCE(NULLIF(trim(p_payload->>'locale'), ''), 'en-NG');
  v_timezone    := COALESCE(NULLIF(trim(p_payload->>'timezone'), ''), 'Africa/Lagos');
  v_language    := COALESCE(NULLIF(trim(p_payload->>'default_language'), ''), 'en');
  v_date_format := COALESCE(NULLIF(trim(p_payload->>'date_format'), ''), 'DD/MM/YYYY');
  v_address     := NULLIF(trim(p_payload->>'address'), '');
  v_phone       := NULLIF(trim(p_payload->>'phone'), '');
  v_website     := NULLIF(trim(p_payload->>'website'), '');
  v_admin_name  := NULLIF(trim(p_payload->>'admin_name'), '');
  v_admin_email := lower(COALESCE(NULLIF(trim(p_payload->>'admin_email'), ''), ''));
  v_admin_phone := NULLIF(trim(p_payload->>'admin_phone'), '');
  v_hosting_mode := COALESCE(NULLIF(trim(p_payload->>'hosting_mode'), ''), 'managed_create');
  v_byo_url     := NULLIF(trim(p_payload->>'byo_supabase_url'), '');
  v_byo_anon    := NULLIF(trim(p_payload->>'byo_supabase_anon_key'), '');

  IF v_name IS NULL OR v_admin_name IS NULL OR v_admin_email = '' OR v_country IS NULL THEN
    RAISE EXCEPTION 'Missing required institution or administrator fields' USING ERRCODE = '22023';
  END IF;

  IF v_admin_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid administrator email format' USING ERRCODE = '22023';
  END IF;

  IF NOT public.check_slug_available(v_slug) THEN
    RAISE EXCEPTION 'Proposed portal slug is unavailable or invalid: %', v_slug USING ERRCODE = '23505';
  END IF;

  IF v_hosting_mode NOT IN ('managed_create', 'byo_verified') THEN
    RAISE EXCEPTION 'Unsupported hosting_mode: %', v_hosting_mode USING ERRCODE = '22023';
  END IF;

  IF v_hosting_mode = 'byo_verified' AND (v_byo_url IS NULL OR v_byo_url !~ '^https://') THEN
    RAISE EXCEPTION 'BYO Supabase URL must start with https://' USING ERRCODE = '22023';
  END IF;

  IF (p_payload ? 'category_id') AND NULLIF(p_payload->>'category_id', '') IS NOT NULL THEN
    v_category_id := (p_payload->>'category_id')::UUID;
  ELSE
    SELECT id INTO v_category_id
    FROM public.institution_categories
    WHERE key = COALESCE(NULLIF(trim(p_payload->>'category_key'), ''), 'university')
      AND is_active = TRUE
    LIMIT 1;
  END IF;

  IF v_category_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.institution_categories WHERE id = v_category_id AND is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'Invalid or inactive institution category' USING ERRCODE = '22023';
  END IF;

  IF (p_payload ? 'template_id') AND NULLIF(p_payload->>'template_id', '') IS NOT NULL THEN
    v_template_id := (p_payload->>'template_id')::UUID;
    IF NOT EXISTS (
      SELECT 1 FROM public.academic_structure_templates WHERE id = v_template_id AND is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'Invalid or inactive academic structure template' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT lower(trim(x))
    FROM jsonb_array_elements_text(COALESCE(p_payload->'selected_stages', '[]'::jsonb)) AS x
    WHERE trim(x) <> ''
  ) INTO v_stages;

  IF v_stages IS NULL OR cardinality(v_stages) = 0 THEN
    SELECT default_stages INTO v_stages
    FROM public.institution_categories
    WHERE id = v_category_id;
  END IF;

  IF v_stages IS NULL OR cardinality(v_stages) = 0 THEN
    RAISE EXCEPTION 'At least one educational stage must be selected' USING ERRCODE = '22023';
  END IF;

  -- Insert application forcing status = 'submitted' (caller status/org_id/reviewed_by ignored)
  INSERT INTO public.institution_applications (
    name, proposed_slug, category_id, selected_stages, template_id, hosting_mode,
    country_code, country, region_state, currency_code, currency_minor_units,
    locale, timezone, default_language, date_format, address, phone, website,
    admin_name, admin_email, admin_phone, byo_supabase_url, byo_supabase_anon_key,
    status, submitted_at
  ) VALUES (
    v_name, v_slug, v_category_id, v_stages, v_template_id, v_hosting_mode,
    v_country_code, v_country, v_region, v_currency, v_minor_units,
    v_locale, v_timezone, v_language, v_date_format, v_address, v_phone, v_website,
    v_admin_name, v_admin_email, v_admin_phone, v_byo_url, v_byo_anon,
    'submitted', NOW()
  )
  RETURNING id INTO v_app_id;

  -- Link validated uploaded documents scoped strictly to org-documents/
  IF jsonb_typeof(p_payload->'documents') = 'array' THEN
    FOR v_doc IN SELECT * FROM jsonb_array_elements(p_payload->'documents') LOOP
      v_doc_type := lower(COALESCE(NULLIF(trim(v_doc->>'document_type'), ''), 'supporting_doc'));
      v_doc_url  := COALESCE(NULLIF(trim(v_doc->>'file_url'), ''), '');
      v_doc_name := COALESCE(NULLIF(trim(v_doc->>'file_name'), ''), 'document');

      IF v_doc_url <> '' THEN
        IF v_doc_url NOT LIKE '%/org-documents/%' THEN
          RAISE EXCEPTION 'Document URL must reference the org-documents storage bucket' USING ERRCODE = '22023';
        END IF;

        INSERT INTO public.organization_documents (
          org_id, application_id, document_type, file_url, file_name
        ) VALUES (
          NULL, v_app_id, v_doc_type, v_doc_url, v_doc_name
        );
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.application_reviews (
    application_id, from_status, to_status, notes
  ) VALUES (
    v_app_id, NULL, 'submitted', 'Application submitted via global onboarding portal'
  );

  RETURN jsonb_build_object(
    'application_id', v_app_id,
    'proposed_slug', v_slug,
    'status', 'submitted'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_institution_application(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_institution_application(JSONB) TO anon, authenticated, service_role;

-- 9.3 review_institution_application(p_application_id, p_action, p_notes, p_selected_stages)
CREATE OR REPLACE FUNCTION public.review_institution_application(
  p_application_id  UUID,
  p_action          TEXT,
  p_notes           TEXT DEFAULT NULL,
  p_selected_stages TEXT[] DEFAULT NULL
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_admin_id    UUID;
  v_app         public.institution_applications%ROWTYPE;
  v_next_status VARCHAR(32);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT p.id INTO v_admin_id
  FROM public.platform_admins p
  WHERE p.supabase_uid = auth.uid()
    AND p.is_active = TRUE
  LIMIT 1;

  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Active platform administrator privileges required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_app
  FROM public.institution_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002';
  END IF;

  CASE lower(trim(p_action))
    WHEN 'start_review' THEN v_next_status := 'under_review';
    WHEN 'request_info' THEN
      IF NULLIF(trim(COALESCE(p_notes, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Information request message is required' USING ERRCODE = '22023';
      END IF;
      v_next_status := 'info_required';
    WHEN 'approve' THEN
      -- IMPORTANT: Approve transitions ONLY to 'approved'.
      -- It NEVER allocates or creates a Supabase project automatically.
      v_next_status := 'approved';
    WHEN 'reject' THEN
      IF NULLIF(trim(COALESCE(p_notes, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Rejection reason is required' USING ERRCODE = '22023';
      END IF;
      v_next_status := 'rejected';
    WHEN 'suspend' THEN v_next_status := 'suspended';
    WHEN 'reactivate' THEN v_next_status := 'active';
    ELSE
      RAISE EXCEPTION 'Unsupported review action: %', p_action USING ERRCODE = '22023';
  END CASE;

  UPDATE public.institution_applications
  SET
    status               = v_next_status,
    selected_stages      = COALESCE(p_selected_stages, selected_stages),
    info_request_message = CASE WHEN v_next_status = 'info_required' THEN trim(p_notes) ELSE info_request_message END,
    rejection_reason     = CASE WHEN v_next_status = 'rejected' THEN trim(p_notes) ELSE rejection_reason END,
    reviewed_by          = v_admin_id,
    reviewed_at          = NOW()
  WHERE id = p_application_id;

  IF v_app.org_id IS NOT NULL AND v_next_status IN ('suspended', 'active', 'rejected') THEN
    UPDATE public.organizations
    SET status = CASE
      WHEN v_next_status = 'suspended' THEN 'locked'
      WHEN v_next_status = 'active'    THEN 'approved'
      WHEN v_next_status = 'rejected'  THEN 'rejected'
      ELSE status
    END
    WHERE id = v_app.org_id;
  END IF;

  INSERT INTO public.application_reviews (
    application_id, actor_uid, actor_admin_id, from_status, to_status, notes
  ) VALUES (
    p_application_id, auth.uid(), v_admin_id, v_app.status, v_next_status, NULLIF(trim(COALESCE(p_notes, '')), '')
  );

  INSERT INTO public.audit_logs (
    admin_id, org_id, action, details
  ) VALUES (
    v_admin_id,
    v_app.org_id,
    'APPLICATION_' || upper(v_next_status),
    jsonb_build_object(
      'application_id', p_application_id,
      'proposed_slug',  v_app.proposed_slug,
      'from_status',    v_app.status,
      'to_status',      v_next_status,
      'notes',          NULLIF(trim(COALESCE(p_notes, '')), '')
    )
  );

  RETURN jsonb_build_object(
    'application_id', p_application_id,
    'from_status',    v_app.status,
    'status',         v_next_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.review_institution_application(UUID, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_institution_application(UUID, TEXT, TEXT, TEXT[]) TO authenticated, service_role;

-- 9.4 Server-only Vault helper RPCs (Worker & verify-payment use service_role only)
CREATE OR REPLACE FUNCTION public.create_vault_secret(
  p_name        TEXT,
  p_secret      TEXT,
  p_description TEXT DEFAULT ''
)
  RETURNS UUID
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF NOT (
    COALESCE(auth.role(), '') = 'service_role'
    OR (
      session_user = 'postgres'
      AND COALESCE(auth.role(), '') = ''
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Vault secret creation requires service_role' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(trim(COALESCE(p_secret, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Secret value cannot be empty' USING ERRCODE = '22023';
  END IF;

  -- Supabase Vault signature: vault.create_secret(new_secret, new_name, new_description)
  SELECT vault.create_secret(p_secret, NULLIF(trim(COALESCE(p_name, '')), ''), COALESCE(p_description, ''))
  INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_vault_secret(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_vault_secret(TEXT, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.read_vault_secret(p_secret_id UUID)
  RETURNS TEXT
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_secret TEXT;
BEGIN
  IF NOT (
    COALESCE(auth.role(), '') = 'service_role'
    OR (
      session_user = 'postgres'
      AND COALESCE(auth.role(), '') = ''
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Vault secret decryption requires service_role' USING ERRCODE = '42501';
  END IF;

  IF p_secret_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE id = p_secret_id
  LIMIT 1;

  RETURN v_secret;
END;
$$;

REVOKE ALL ON FUNCTION public.read_vault_secret(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_vault_secret(UUID) TO service_role;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Enforce least-privilege table grants on all Phase 1 tables & helpers
REVOKE ALL ON public.institution_categories, public.academic_structure_templates,
              public.institution_applications, public.application_reviews,
              public.provisioning_jobs, public.provisioning_logs,
              public.tenant_health_checks
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.institution_categories, public.academic_structure_templates TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.institution_categories, public.academic_structure_templates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.institution_applications, public.application_reviews TO authenticated;
GRANT SELECT ON public.provisioning_jobs, public.provisioning_logs, public.tenant_health_checks TO authenticated;

-- Non-secret metadata backfill for ESTAM project reference
UPDATE public.organizations
SET supabase_project_id = 'lwcwfofplegdgdsvwbus'
WHERE supabase_project_id IS NULL
  AND supabase_url LIKE '%lwcwfofplegdgdsvwbus%';

DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO service_role';
  END IF;
END $$;

-- ── 10. Pre-Seed Global Academic Structure Templates ─────────
INSERT INTO public.academic_structure_templates (
  key, name, description, country_code, default_currency, currency_minor_units,
  default_locale, default_timezone, default_language, date_format,
  stages_seed, levels_seed, divisions_seed, periods_seed, grading_seed,
  blueprints_seed, terminology_seed, default_features, sort_order
) VALUES
(
  'ng-university',
  'Nigerian University (NUC 5.0)',
  'NUC-aligned Faculties, Departments, 100-500 Level courses, Two Semesters, 5.0 GPA scale.',
  'NG', 'NGN', 2, 'en-NG', 'Africa/Lagos', 'en', 'DD/MM/YYYY',
  '[{"key":"undergraduate","label":"Undergraduate","age_tier":"adult"}]'::jsonb,
  '["100","200","300","400","500"]'::jsonb,
  '[{"level":"faculty","name":"General Studies"}]'::jsonb,
  '[{"name":"First Semester","type":"semester","order":1},{"name":"Second Semester","type":"semester","order":2}]'::jsonb,
  '[{"grade":"A","min":70,"max":100,"gp":5.0,"remark":"Excellent"},{"grade":"B","min":60,"max":69,"gp":4.0,"remark":"Good"},{"grade":"C","min":50,"max":59,"gp":3.0,"remark":"Average"},{"grade":"D","min":45,"max":49,"gp":2.0,"remark":"Below Average"},{"grade":"E","min":40,"max":44,"gp":1.0,"remark":"Pass"},{"grade":"F","min":0,"max":39,"gp":0.0,"remark":"Fail"}]'::jsonb,
  '[{"name":"Continuous Assessment + Exam","components":[{"key":"ca","weight":30},{"key":"exam","weight":70}]}]'::jsonb,
  '{"learner":"Student","educator":"Lecturer","unit":"Course","division":"Faculty","subdivision":"Department","period":"Semester"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','gpa_calculator','clearance','chat_system','social_feed','voting_system','academic_calendar','ai_assistant','attendance','parent_portal','lecturer_dashboard','course_management','student_view','result_upload','handout_payment','student_approvals','student_profiles','bulk_upload','result_release','fee_structure','id_card_gen','paystack_config','lecturer_mgmt','news_updates'],
  1
),
(
  'ng-polytechnic',
  'Nigerian Polytechnic (NBTE 4.0)',
  'NBTE National Diploma & Higher National Diploma structure with Schools & 4.0 GPA.',
  'NG', 'NGN', 2, 'en-NG', 'Africa/Lagos', 'en', 'DD/MM/YYYY',
  '[{"key":"nd","label":"National Diploma (ND)","age_tier":"adult"},{"key":"hnd","label":"Higher National Diploma (HND)","age_tier":"adult"}]'::jsonb,
  '["ND1","ND2","HND1","HND2"]'::jsonb,
  '[{"level":"school","name":"School of Applied Sciences"}]'::jsonb,
  '[{"name":"First Semester","type":"semester","order":1},{"name":"Second Semester","type":"semester","order":2}]'::jsonb,
  '[{"grade":"A","min":75,"max":100,"gp":4.0,"remark":"Distinction"},{"grade":"AB","min":70,"max":74,"gp":3.5,"remark":"Upper Credit"},{"grade":"B","min":65,"max":69,"gp":3.25,"remark":"Credit"},{"grade":"BC","min":60,"max":64,"gp":3.0,"remark":"Lower Credit"},{"grade":"C","min":55,"max":59,"gp":2.75,"remark":"Merit"},{"grade":"CD","min":50,"max":54,"gp":2.5,"remark":"Pass"},{"grade":"D","min":40,"max":49,"gp":2.0,"remark":"Weak Pass"},{"grade":"F","min":0,"max":39,"gp":0.0,"remark":"Fail"}]'::jsonb,
  '[{"name":"Practical + CA + Exam","components":[{"key":"ca","weight":40},{"key":"exam","weight":60}]}]'::jsonb,
  '{"learner":"Student","educator":"Lecturer","unit":"Course","division":"School","subdivision":"Department","period":"Semester"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','gpa_calculator','clearance','academic_calendar','attendance','lecturer_dashboard','course_management','student_view','result_upload','student_approvals','student_profiles','bulk_upload','result_release','fee_structure','id_card_gen','paystack_config','lecturer_mgmt','news_updates'],
  2
),
(
  'ng-coe',
  'Nigerian College of Education (NCCE 5.0)',
  'NCCE Nigeria Certificate in Education (NCE I-III) with Teaching Practice.',
  'NG', 'NGN', 2, 'en-NG', 'Africa/Lagos', 'en', 'DD/MM/YYYY',
  '[{"key":"nce","label":"Nigeria Certificate in Education","age_tier":"adult"}]'::jsonb,
  '["NCE1","NCE2","NCE3"]'::jsonb,
  '[{"level":"school","name":"School of Education"}]'::jsonb,
  '[{"name":"First Semester","type":"semester","order":1},{"name":"Second Semester","type":"semester","order":2}]'::jsonb,
  '[{"grade":"A","min":70,"max":100,"gp":5.0,"remark":"Distinction"},{"grade":"B","min":60,"max":69,"gp":4.0,"remark":"Credit"},{"grade":"C","min":50,"max":59,"gp":3.0,"remark":"Merit"},{"grade":"D","min":45,"max":49,"gp":2.0,"remark":"Pass"},{"grade":"E","min":40,"max":44,"gp":1.0,"remark":"Low Pass"},{"grade":"F","min":0,"max":39,"gp":0.0,"remark":"Fail"}]'::jsonb,
  '[{"name":"CA + Exam","components":[{"key":"ca","weight":40},{"key":"exam","weight":60}]}]'::jsonb,
  '{"learner":"Student","educator":"Lecturer","unit":"Course","division":"School","subdivision":"Department","period":"Semester"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','gpa_calculator','clearance','academic_calendar','attendance','lecturer_dashboard','course_management','student_view','result_upload','student_approvals','student_profiles','result_release','fee_structure','paystack_config','lecturer_mgmt','news_updates'],
  3
),
(
  'ng-k12-multilevel',
  'Combined Nursery, Primary & Secondary (WAEC/UBE)',
  'Unified K-12 multi-stage school supporting Nursery, Primary, Junior & Senior Secondary under one tenant.',
  'NG', 'NGN', 2, 'en-NG', 'Africa/Lagos', 'en', 'DD/MM/YYYY',
  '[{"key":"nursery","label":"Nursery / Early Years","age_tier":"early_childhood"},{"key":"primary","label":"Primary School","age_tier":"child"},{"key":"junior_secondary","label":"Junior Secondary (JSS)","age_tier":"teen"},{"key":"senior_secondary","label":"Senior Secondary (SSS)","age_tier":"teen"}]'::jsonb,
  '["KG 1","KG 2","Primary 1","Primary 2","Primary 3","Primary 4","Primary 5","Primary 6","JSS 1","JSS 2","JSS 3","SS 1","SS 2","SS 3"]'::jsonb,
  '[{"level":"section","name":"Early Years Section"},{"level":"section","name":"Primary Section"},{"level":"section","name":"Junior Secondary"},{"level":"section","name":"Senior Secondary"}]'::jsonb,
  '[{"name":"First Term","type":"term","order":1},{"name":"Second Term","type":"term","order":2},{"name":"Third Term","type":"term","order":3}]'::jsonb,
  '[{"grade":"A1","min":75,"max":100,"gp":5.0,"remark":"Excellent"},{"grade":"B2","min":70,"max":74,"gp":4.5,"remark":"Very Good"},{"grade":"B3","min":65,"max":69,"gp":4.0,"remark":"Good"},{"grade":"C4","min":60,"max":64,"gp":3.5,"remark":"Credit"},{"grade":"C5","min":55,"max":59,"gp":3.0,"remark":"Credit"},{"grade":"C6","min":50,"max":54,"gp":2.5,"remark":"Credit"},{"grade":"D7","min":45,"max":49,"gp":2.0,"remark":"Pass"},{"grade":"E8","min":40,"max":44,"gp":1.0,"remark":"Pass"},{"grade":"F9","min":0,"max":39,"gp":0.0,"remark":"Fail"}]'::jsonb,
  '[{"name":"School Term Assessment","components":[{"key":"homework","weight":10},{"key":"test1","weight":15},{"key":"midterm","weight":15},{"key":"exam","weight":60}]}]'::jsonb,
  '{"learner":"Pupil / Student","educator":"Class Teacher","unit":"Subject","division":"School Section","subdivision":"Class Arm","period":"Term"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','academic_calendar','attendance','parent_portal','lecturer_dashboard','course_management','student_view','result_upload','student_approvals','student_profiles','bulk_upload','result_release','fee_structure','id_card_gen','paystack_config','lecturer_mgmt','news_updates'],
  4
),
(
  'bj-francophone-k12',
  'École Primaire & Secondaire Francophone (Benin)',
  'Francophone trimester blueprint using West African CFA Franc (XOF, 0 decimals) and 20-point scale.',
  'BJ', 'XOF', 0, 'fr-BJ', 'Africa/Porto-Novo', 'fr', 'DD/MM/YYYY',
  '[{"key":"maternelle","label":"Maternelle","age_tier":"early_childhood"},{"key":"primaire","label":"Primaire (CI–CM2)","age_tier":"child"},{"key":"college","label":"Collège (6e–3e)","age_tier":"teen"},{"key":"lycee","label":"Lycée (2nde–Tle)","age_tier":"teen"}]'::jsonb,
  '["CI","CP","CE1","CE2","CM1","CM2","6ème","5ème","4ème","3ème","2nde","1ère","Terminale"]'::jsonb,
  '[{"level":"cycle","name":"Cycle Primaire"},{"level":"cycle","name":"Premier Cycle"},{"level":"cycle","name":"Second Cycle"}]'::jsonb,
  '[{"name":"1er Trimestre","type":"trimester","order":1},{"name":"2ème Trimestre","type":"trimester","order":2},{"name":"3ème Trimestre","type":"trimester","order":3}]'::jsonb,
  '[{"grade":"Très Bien","min":80,"max":100,"gp":5.0,"remark":"Félicitations"},{"grade":"Bien","min":70,"max":79,"gp":4.0,"remark":"Encouragements"},{"grade":"Assez Bien","min":60,"max":69,"gp":3.0,"remark":"Satisfaisant"},{"grade":"Passable","min":50,"max":59,"gp":2.0,"remark":"Passable"},{"grade":"Insuffisant","min":0,"max":49,"gp":0.0,"remark":"Insuffisant"}]'::jsonb,
  '[{"name":"Devoirs & Composition (/20)","components":[{"key":"devoir1","weight":25},{"key":"devoir2","weight":25},{"key":"composition","weight":50}]}]'::jsonb,
  '{"learner":"Élève","educator":"Enseignant","unit":"Matière","division":"Cycle","subdivision":"Classe","period":"Trimestre"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','academic_calendar','attendance','parent_portal','lecturer_dashboard','course_management','student_view','result_upload','student_approvals','student_profiles','bulk_upload','result_release','fee_structure','id_card_gen','lecturer_mgmt','news_updates'],
  5
),
(
  'uk-national',
  'UK National Curriculum (EYFS–KS5)',
  'British EYFS, Primary Key Stages 1-2, Secondary Key Stages 3-4 (GCSE), and Sixth Form.',
  'GB', 'GBP', 2, 'en-GB', 'Europe/London', 'en', 'DD/MM/YYYY',
  '[{"key":"eyfs","label":"Early Years (EYFS)","age_tier":"early_childhood"},{"key":"primary","label":"Primary (KS1–KS2)","age_tier":"child"},{"key":"secondary","label":"Secondary (KS3–KS4)","age_tier":"teen"},{"key":"sixth_form","label":"Sixth Form (KS5)","age_tier":"teen"}]'::jsonb,
  '["Reception","Year 1","Year 2","Year 3","Year 4","Year 5","Year 6","Year 7","Year 8","Year 9","Year 10","Year 11","Year 12","Year 13"]'::jsonb,
  '[{"level":"department","name":"Lower School"},{"level":"department","name":"Upper School"}]'::jsonb,
  '[{"name":"Autumn Term","type":"term","order":1},{"name":"Spring Term","type":"term","order":2},{"name":"Summer Term","type":"term","order":3}]'::jsonb,
  '[{"grade":"9","min":90,"max":100,"gp":5.0,"remark":"Exceptional"},{"grade":"8","min":80,"max":89,"gp":4.5,"remark":"Distinction"},{"grade":"7","min":70,"max":79,"gp":4.0,"remark":"High Merit"},{"grade":"6","min":60,"max":69,"gp":3.0,"remark":"Merit"},{"grade":"5","min":50,"max":59,"gp":2.0,"remark":"Strong Pass"},{"grade":"4","min":40,"max":49,"gp":1.0,"remark":"Standard Pass"},{"grade":"U","min":0,"max":39,"gp":0.0,"remark":"Ungraded"}]'::jsonb,
  '[{"name":"Formative & Summative","components":[{"key":"coursework","weight":30},{"key":"exam","weight":70}]}]'::jsonb,
  '{"learner":"Pupil","educator":"Teacher","unit":"Subject","division":"Key Stage","subdivision":"Form Group","period":"Term"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','academic_calendar','attendance','parent_portal','lecturer_dashboard','course_management','student_view','result_upload','student_approvals','student_profiles','bulk_upload','result_release','fee_structure','id_card_gen','lecturer_mgmt','news_updates'],
  6
),
(
  'us-k12',
  'US K-12 Elementary, Middle & High School',
  'American Pre-K through Grade 12 with 4.0 unweighted GPA and Fall/Spring semesters.',
  'US', 'USD', 2, 'en-US', 'America/New_York', 'en', 'MM/DD/YYYY',
  '[{"key":"prek","label":"Pre-Kindergarten","age_tier":"early_childhood"},{"key":"elementary","label":"Elementary (K–5)","age_tier":"child"},{"key":"middle","label":"Middle School (6–8)","age_tier":"teen"},{"key":"high","label":"High School (9–12)","age_tier":"teen"}]'::jsonb,
  '["Pre-K","Kindergarten","Grade 1","Grade 2","Grade 3","Grade 4","Grade 5","Grade 6","Grade 7","Grade 8","Grade 9","Grade 10","Grade 11","Grade 12"]'::jsonb,
  '[{"level":"division","name":"Elementary Division"},{"level":"division","name":"Middle & High Division"}]'::jsonb,
  '[{"name":"Fall Semester","type":"semester","order":1},{"name":"Spring Semester","type":"semester","order":2}]'::jsonb,
  '[{"grade":"A","min":90,"max":100,"gp":4.0,"remark":"Honor Roll"},{"grade":"B","min":80,"max":89,"gp":3.0,"remark":"Above Average"},{"grade":"C","min":70,"max":79,"gp":2.0,"remark":"Satisfactory"},{"grade":"D","min":60,"max":69,"gp":1.0,"remark":"Minimum Pass"},{"grade":"F","min":0,"max":59,"gp":0.0,"remark":"Fail"}]'::jsonb,
  '[{"name":"US Standard Term Grading","components":[{"key":"homework","weight":20},{"key":"quizzes","weight":30},{"key":"final_exam","weight":50}]}]'::jsonb,
  '{"learner":"Student","educator":"Teacher","unit":"Class","division":"Division","subdivision":"Homeroom","period":"Semester"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','academic_calendar','attendance','parent_portal','lecturer_dashboard','course_management','student_view','result_upload','student_approvals','student_profiles','bulk_upload','result_release','fee_structure','id_card_gen','lecturer_mgmt','news_updates'],
  7
),
(
  'vocational-institute',
  'Technical & Vocational Training Institute',
  'Competency-based vocational certification cohorts with practical assessments.',
  'NG', 'NGN', 2, 'en-NG', 'Africa/Lagos', 'en', 'DD/MM/YYYY',
  '[{"key":"vocational","label":"Vocational & Trade Certification","age_tier":"adult"}]'::jsonb,
  '["Cohort 1","Cohort 2","Advanced"]'::jsonb,
  '[{"level":"faculty","name":"Trades & Technology"}]'::jsonb,
  '[{"name":"Cohort Cycle 1","type":"module_cycle","order":1},{"name":"Cohort Cycle 2","type":"module_cycle","order":2}]'::jsonb,
  '[{"grade":"DIST","min":80,"max":100,"gp":5.0,"remark":"Distinction"},{"grade":"COMP","min":60,"max":79,"gp":3.5,"remark":"Competent"},{"grade":"PASS","min":50,"max":59,"gp":2.0,"remark":"Pass"},{"grade":"NYC","min":0,"max":49,"gp":0.0,"remark":"Not Yet Competent"}]'::jsonb,
  '[{"name":"Practical Competency","components":[{"key":"workshop","weight":70},{"key":"theory","weight":30}]}]'::jsonb,
  '{"learner":"Trainee","educator":"Instructor","unit":"Module","division":"Trade School","subdivision":"Workshop Cohort","period":"Cycle"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','attendance','lecturer_dashboard','course_management','student_view','result_upload','student_approvals','student_profiles','result_release','fee_structure','id_card_gen','paystack_config','lecturer_mgmt','news_updates'],
  8
),
(
  'global-university',
  'International University (4.0 GPA)',
  'Global undergraduate & graduate university structure using USD / 4.0 scale.',
  'US', 'USD', 2, 'en-US', 'UTC', 'en', 'YYYY-MM-DD',
  '[{"key":"undergraduate","label":"Undergraduate","age_tier":"adult"},{"key":"postgraduate","label":"Postgraduate","age_tier":"adult"}]'::jsonb,
  '["Year 1","Year 2","Year 3","Year 4","Masters","Doctorate"]'::jsonb,
  '[{"level":"faculty","name":"College of Arts & Sciences"}]'::jsonb,
  '[{"name":"Fall Semester","type":"semester","order":1},{"name":"Spring Semester","type":"semester","order":2}]'::jsonb,
  '[{"grade":"A","min":90,"max":100,"gp":4.0,"remark":"Excellent"},{"grade":"B","min":80,"max":89,"gp":3.0,"remark":"Good"},{"grade":"C","min":70,"max":79,"gp":2.0,"remark":"Satisfactory"},{"grade":"D","min":60,"max":69,"gp":1.0,"remark":"Pass"},{"grade":"F","min":0,"max":59,"gp":0.0,"remark":"Fail"}]'::jsonb,
  '[{"name":"Semester Evaluation","components":[{"key":"coursework","weight":40},{"key":"exam","weight":60}]}]'::jsonb,
  '{"learner":"Student","educator":"Professor","unit":"Course","division":"College","subdivision":"Department","period":"Semester"}'::jsonb,
  ARRAY['results','timetable','essa_fee_payment','semester_reg','gpa_calculator','clearance','chat_system','social_feed','voting_system','academic_calendar','ai_assistant','attendance','parent_portal','lecturer_dashboard','course_management','student_view','result_upload','handout_payment','student_approvals','student_profiles','bulk_upload','result_release','fee_structure','id_card_gen','lecturer_mgmt','news_updates'],
  9
)
ON CONFLICT (key) DO UPDATE SET
  name                 = EXCLUDED.name,
  description          = EXCLUDED.description,
  country_code         = EXCLUDED.country_code,
  default_currency     = EXCLUDED.default_currency,
  currency_minor_units = EXCLUDED.currency_minor_units,
  default_locale       = EXCLUDED.default_locale,
  default_timezone     = EXCLUDED.default_timezone,
  default_language     = EXCLUDED.default_language,
  date_format          = EXCLUDED.date_format,
  stages_seed          = EXCLUDED.stages_seed,
  levels_seed          = EXCLUDED.levels_seed,
  divisions_seed       = EXCLUDED.divisions_seed,
  periods_seed         = EXCLUDED.periods_seed,
  grading_seed         = EXCLUDED.grading_seed,
  blueprints_seed      = EXCLUDED.blueprints_seed,
  terminology_seed     = EXCLUDED.terminology_seed,
  default_features     = EXCLUDED.default_features,
  sort_order           = EXCLUDED.sort_order;

-- ── 11. Pre-Seed Institution Categories ─────────────────────
WITH t AS (SELECT id, key FROM public.academic_structure_templates)
INSERT INTO public.institution_categories (
  key, label, description, supports_multi_stage, default_stages,
  default_template_id, required_doc_types, sort_order
)
SELECT
  c.key, c.label, c.description, c.supports_multi_stage, c.default_stages,
  (SELECT id FROM t WHERE t.key = c.template_key LIMIT 1),
  c.required_doc_types, c.sort_order
FROM (
  VALUES
    ('combined_k12', 'Combined School (Nursery / Primary / Secondary)', 'Multi-stage school operating any combination of Nursery, Primary, Junior & Senior Secondary under one tenant.', TRUE,  ARRAY['nursery','primary','junior_secondary','senior_secondary']::TEXT[], 'ng-k12-multilevel', '[{"key":"registration_cert","label":"Government Registration / Business Certificate","required":true},{"key":"ministry_approval","label":"Ministry of Education Approval Letter","required":true},{"key":"letterhead","label":"Official School Letterhead","required":true}]'::jsonb, 1),
    ('nursery',      'Nursery / Early Childhood School',              'Early years crèche, playgroup, and kindergarten center.', FALSE, ARRAY['nursery']::TEXT[], 'ng-k12-multilevel', '[{"key":"registration_cert","label":"Government Registration Certificate","required":true},{"key":"letterhead","label":"Official School Letterhead","required":true}]'::jsonb, 2),
    ('primary',      'Primary / Elementary School',                   'Grades 1–6 primary institution.', FALSE, ARRAY['primary']::TEXT[], 'ng-k12-multilevel', '[{"key":"registration_cert","label":"Government Registration Certificate","required":true},{"key":"ministry_approval","label":"Education Board Approval","required":false},{"key":"letterhead","label":"Official School Letterhead","required":true}]'::jsonb, 3),
    ('junior_secondary', 'Junior Secondary / Middle School',          'JSS 1–3 / Middle School.', FALSE, ARRAY['junior_secondary']::TEXT[], 'ng-k12-multilevel', '[{"key":"registration_cert","label":"Registration Certificate","required":true},{"key":"ministry_approval","label":"Ministry Approval","required":true},{"key":"letterhead","label":"Official Letterhead","required":true}]'::jsonb, 4),
    ('senior_secondary', 'Senior Secondary / High School',            'SSS 1–3 / High School preparing learners for external examinations.', FALSE, ARRAY['senior_secondary']::TEXT[], 'ng-k12-multilevel', '[{"key":"registration_cert","label":"Registration Certificate","required":true},{"key":"ministry_approval","label":"Ministry Approval / Exam Centre Accreditation","required":true},{"key":"letterhead","label":"Official Letterhead","required":true}]'::jsonb, 5),
    ('university',   'University',                                    'Degree-awarding tertiary university (Undergraduate & Postgraduate).', TRUE, ARRAY['undergraduate','postgraduate']::TEXT[], 'ng-university', '[{"key":"registration_cert","label":"Corporate / Charter Certificate","required":true},{"key":"regulatory_accreditation","label":"National University Commission / Charter Licence","required":true},{"key":"letterhead","label":"Official University Letterhead","required":true}]'::jsonb, 6),
    ('polytechnic',  'Polytechnic',                                   'Technical tertiary institution awarding ND / HND qualifications.', TRUE, ARRAY['nd','hnd']::TEXT[], 'ng-polytechnic', '[{"key":"registration_cert","label":"Registration Certificate","required":true},{"key":"regulatory_accreditation","label":"NBTE / Polytechnic Accreditation","required":true},{"key":"letterhead","label":"Official Letterhead","required":true}]'::jsonb, 7),
    ('college_of_education', 'College of Education',                  'Teacher education tertiary institution.', FALSE, ARRAY['nce']::TEXT[], 'ng-coe', '[{"key":"registration_cert","label":"Registration Certificate","required":true},{"key":"regulatory_accreditation","label":"NCCE / Teacher Education Licence","required":true},{"key":"letterhead","label":"Official Letterhead","required":true}]'::jsonb, 8),
    ('vocational',   'Vocational / Technical Institute',              'Skill acquisition, trade school, and competency training centre.', FALSE, ARRAY['vocational']::TEXT[], 'vocational-institute', '[{"key":"registration_cert","label":"Business / Trade Registration","required":true},{"key":"letterhead","label":"Official Letterhead","required":true}]'::jsonb, 9),
    ('professional', 'Professional Training Academy',                 'Executive & professional certification institute.', FALSE, ARRAY['professional']::TEXT[], 'vocational-institute', '[{"key":"registration_cert","label":"Corporate Registration","required":true},{"key":"letterhead","label":"Official Letterhead","required":true}]'::jsonb, 10),
    ('other',        'Other Educational Institution',                 'Custom educational entity configured with custom stages.', TRUE, ARRAY['custom']::TEXT[], 'global-university', '[{"key":"registration_cert","label":"Registration Certificate","required":true},{"key":"letterhead","label":"Official Letterhead","required":true}]'::jsonb, 11)
) AS c(key, label, description, supports_multi_stage, default_stages, template_key, required_doc_types, sort_order)
ON CONFLICT (key) DO UPDATE SET
  label                = EXCLUDED.label,
  description          = EXCLUDED.description,
  supports_multi_stage = EXCLUDED.supports_multi_stage,
  default_stages       = EXCLUDED.default_stages,
  default_template_id  = EXCLUDED.default_template_id,
  required_doc_types   = EXCLUDED.required_doc_types,
  sort_order           = EXCLUDED.sort_order;

-- ── 12. Record Schema Migration ─────────────────────────────
INSERT INTO public.platform_schema_migrations (version, description, checksum)
VALUES (
  '0002_platform_phase1_onboarding_and_provisioning',
  'Global multi-level institution categories, templates, 11-state applications, provisioning jobs/logs, tenant health checks, and hardened RPCs',
  'phase1-v2.1-aligned'
)
ON CONFLICT (version) DO UPDATE SET
  description = EXCLUDED.description,
  checksum    = EXCLUDED.checksum,
  applied_at  = NOW();

COMMIT;
