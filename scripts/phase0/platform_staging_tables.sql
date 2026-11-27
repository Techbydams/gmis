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
  year_founded INT,
  logo_url TEXT,
  supabase_project_id VARCHAR,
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
  payment_status VARCHAR DEFAULT 'unpaid',
  subscription_end TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  last_payment_at TIMESTAMPTZ,
  admin_name VARCHAR,
  admin_email VARCHAR,
  admin_phone VARCHAR,
  locked_at TIMESTAMPTZ,
  lock_reason VARCHAR,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.platform_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_uid UUID UNIQUE,
  email VARCHAR NOT NULL UNIQUE,
  full_name VARCHAR NOT NULL DEFAULT 'Platform Admin',
  password_hash VARCHAR NOT NULL DEFAULT 'bcrypt-managed-in-auth',
  role VARCHAR DEFAULT 'super_admin',
  is_active BOOLEAN DEFAULT TRUE,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.features (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key VARCHAR NOT NULL UNIQUE,
  name VARCHAR,
  label VARCHAR NOT NULL DEFAULT '',
  description TEXT,
  category VARCHAR DEFAULT 'student',
  is_active BOOLEAN DEFAULT TRUE,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.org_feature_toggles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  feature_id UUID NOT NULL REFERENCES public.features(id) ON DELETE CASCADE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  toggled_by UUID,
  toggled_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (org_id, feature_id)
);

CREATE TABLE IF NOT EXISTS public.organization_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_type VARCHAR NOT NULL DEFAULT 'supporting',
  file_url VARCHAR NOT NULL,
  file_name VARCHAR,
  verified BOOLEAN DEFAULT FALSE,
  notes TEXT,
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES public.platform_admins(id),
  org_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  action VARCHAR NOT NULL,
  details JSONB,
  ip_address INET,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR NOT NULL,
  slug VARCHAR NOT NULL DEFAULT 'plan',
  billing_cycle VARCHAR NOT NULL DEFAULT 'monthly',
  price_ngn NUMERIC NOT NULL DEFAULT 0,
  max_students INT DEFAULT 500,
  max_lecturers INT DEFAULT 50,
  description TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.org_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES public.subscription_plans(id),
  amount_ngn NUMERIC NOT NULL DEFAULT 0,
  reference VARCHAR NOT NULL DEFAULT '',
  status VARCHAR DEFAULT 'pending',
  billing_period_start TIMESTAMPTZ,
  billing_period_end TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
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
