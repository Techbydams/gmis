-- Representative master-database tables required by the Phase 0 platform
-- migration. Column lists are derived from the canonical
-- platform-security-fixes.sql policies and the application queries.
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR NOT NULL,
  slug VARCHAR NOT NULL UNIQUE,
  email VARCHAR,
  phone VARCHAR,
  address TEXT,
  website VARCHAR,
  year_founded VARCHAR,
  logo_url TEXT,
  supabase_url TEXT,
  supabase_anon_key TEXT,
  supabase_service_key TEXT,
  vault_service_key_id UUID,
  status VARCHAR NOT NULL DEFAULT 'pending',
  rejection_reason TEXT,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  type VARCHAR,
  state VARCHAR,
  country VARCHAR,
  plan_id UUID,
  subscription_start TIMESTAMPTZ,
  payment_status VARCHAR,
  subscription_end TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  last_payment_at TIMESTAMPTZ,
  admin_name VARCHAR,
  admin_email VARCHAR,
  admin_phone VARCHAR,
  locked_at TIMESTAMPTZ,
  lock_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.platform_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_uid UUID UNIQUE,
  email TEXT,
  full_name TEXT,
  role VARCHAR DEFAULT 'admin',
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.features (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key VARCHAR NOT NULL UNIQUE,
  name VARCHAR,
  label VARCHAR,
  category VARCHAR DEFAULT 'student',
  is_active BOOLEAN DEFAULT TRUE,
  sort_order INT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.org_feature_toggles (
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  feature_id UUID NOT NULL REFERENCES public.features(id) ON DELETE CASCADE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  toggled_by UUID,
  toggled_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (org_id, feature_id)
);

CREATE TABLE IF NOT EXISTS public.organization_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_type VARCHAR NOT NULL DEFAULT 'supporting',
  file_url TEXT NOT NULL,
  file_name VARCHAR NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_uid UUID,
  admin_id UUID REFERENCES public.platform_admins(id),
  org_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  action VARCHAR,
  detail TEXT,
  details TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR,
  is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.org_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  amount NUMERIC,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Vault stand-in used only to exercise the migration's secret path.
CREATE SCHEMA IF NOT EXISTS vault;
CREATE TABLE IF NOT EXISTS vault.secrets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  secret TEXT,
  description TEXT
);
CREATE OR REPLACE VIEW vault.decrypted_secrets AS
  SELECT id, name, description, secret AS decrypted_secret FROM vault.secrets;
CREATE OR REPLACE FUNCTION vault.create_secret(p_secret TEXT, p_name TEXT DEFAULT NULL, p_description TEXT DEFAULT NULL)
  RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_id UUID;
BEGIN
  INSERT INTO vault.secrets(name, secret, description)
  VALUES (p_name, p_secret, p_description) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
GRANT USAGE ON SCHEMA vault TO service_role;
GRANT ALL ON vault.secrets TO service_role;
GRANT SELECT ON vault.decrypted_secrets TO service_role;
GRANT EXECUTE ON FUNCTION vault.create_secret(TEXT, TEXT, TEXT) TO service_role;
