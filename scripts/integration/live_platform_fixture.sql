-- ============================================================
-- GMIS Local PG18 Fixture — Live Platform Parity (arbgvtpjcvfcckepdhef)
-- Staging ONLY. Reproduces exact pre-Phase-0 live Platform schema,
-- broad privileges, duplicate storage policies, rls_auto_enable(),
-- security_invoker=true org_public view, unlinked damstech@gmis.app,
-- existing admin@damstechnologies.com, and ESTAM 13/17 toggle baseline.
-- ============================================================
\set ON_ERROR_STOP on

-- Confirmed & unconfirmed auth.users mirroring live platform auth
INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at) VALUES
  ('4daa5d99-6477-4ca2-add6-06ada8482c36', 'damstech@gmis.app', NOW(), '{"full_name":"GMIS Super Admin"}'::jsonb, NOW() - INTERVAL '30 days'),
  ('af2ef6bd-8fc6-4a5c-8638-f25ebbd9a6d5', 'admin@estam.edu.ng', NOW(), '{"full_name":"ESTAM Admin"}'::jsonb, NOW() - INTERVAL '25 days'),
  ('99999999-aaaa-4000-8000-000000000001', 'unconfirmed.admin@gmis.app', NULL, '{}'::jsonb, NOW() - INTERVAL '1 day'),
  ('22222222-2222-4222-8222-222222222222', 'nonadmin@example.edu', NOW(), '{}'::jsonb, NOW() - INTERVAL '10 days')
ON CONFLICT (id) DO NOTHING;

-- Exact live Platform public tables (pre-Phase 0: NO role col on platform_admins,
-- NO vault_service_key_id on organizations, NO platform_schema_migrations)
CREATE TABLE public.organizations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR NOT NULL,
  slug VARCHAR NOT NULL UNIQUE,
  email VARCHAR NOT NULL,
  phone VARCHAR,
  address TEXT,
  state VARCHAR,
  country VARCHAR DEFAULT 'Nigeria',
  website VARCHAR,
  logo_url VARCHAR,
  type VARCHAR,
  year_founded INT,
  supabase_project_id VARCHAR,
  supabase_url VARCHAR,
  supabase_anon_key TEXT,
  supabase_service_key TEXT,
  status VARCHAR DEFAULT 'pending',
  rejection_reason TEXT,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  lock_reason VARCHAR,
  plan_id UUID,
  subscription_start TIMESTAMPTZ,
  subscription_end TIMESTAMPTZ,
  payment_status VARCHAR DEFAULT 'unpaid',
  trial_ends_at TIMESTAMPTZ,
  last_payment_at TIMESTAMPTZ,
  admin_name VARCHAR,
  admin_email VARCHAR,
  admin_phone VARCHAR,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE public.platform_admins (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR NOT NULL UNIQUE,
  full_name VARCHAR NOT NULL,
  password_hash VARCHAR NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  supabase_uid UUID UNIQUE
);

CREATE TABLE public.features (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  key VARCHAR NOT NULL UNIQUE,
  label VARCHAR NOT NULL,
  description TEXT,
  category VARCHAR,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE public.org_feature_toggles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  feature_id UUID NOT NULL REFERENCES public.features(id) ON DELETE CASCADE,
  is_enabled BOOLEAN DEFAULT TRUE,
  toggled_by UUID,
  toggled_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (org_id, feature_id)
);

CREATE TABLE public.organization_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_type VARCHAR NOT NULL,
  file_url VARCHAR NOT NULL,
  file_name VARCHAR,
  verified BOOLEAN DEFAULT FALSE,
  notes TEXT,
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  admin_id UUID REFERENCES public.platform_admins(id),
  org_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  action VARCHAR NOT NULL,
  details JSONB,
  ip_address INET,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR NOT NULL,
  slug VARCHAR NOT NULL UNIQUE,
  billing_cycle VARCHAR NOT NULL,
  price_ngn NUMERIC NOT NULL,
  max_students INT DEFAULT 500,
  max_lecturers INT DEFAULT 50,
  description TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE public.org_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES public.subscription_plans(id),
  amount_ngn NUMERIC NOT NULL,
  reference VARCHAR NOT NULL,
  status VARCHAR DEFAULT 'pending',
  billing_period_start TIMESTAMPTZ,
  billing_period_end TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Pre-Phase 0 view (wrong security_invoker=true on live)
CREATE OR REPLACE VIEW public.org_public AS
  SELECT id, name, slug, logo_url, supabase_url, supabase_anon_key, status, type, state, country
  FROM public.organizations
  WHERE status::text = 'approved'::text;
ALTER VIEW public.org_public SET (security_invoker = true);

-- Pre-Phase 0 functions (incl. Supabase rls_auto_enable SECURITY DEFINER executable by PUBLIC)
CREATE OR REPLACE FUNCTION public.update_updated_at()
  RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END $$;

CREATE OR REPLACE FUNCTION public.provision_org_features(p_org_id UUID)
  RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.org_feature_toggles (org_id, feature_id, is_enabled)
  SELECT p_org_id, f.id, TRUE FROM public.features f
  ON CONFLICT (org_id, feature_id) DO NOTHING;
END $$;
GRANT EXECUTE ON FUNCTION public.provision_org_features(UUID) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.on_org_approved()
  RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'approved' AND COALESCE(OLD.status, '') <> 'approved' THEN
    PERFORM public.provision_org_features(NEW.id);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.auto_lock_overdue_orgs()
  RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN NULL; END $$;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
  RETURNS event_trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN NULL; END $$;
GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO PUBLIC, anon, authenticated;

-- Vault stand-in schema for encrypt migration tests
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
  INSERT INTO vault.secrets(name, secret, description) VALUES (p_name, p_secret, p_description) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
GRANT USAGE ON SCHEMA vault TO service_role;
GRANT ALL ON vault.secrets TO service_role;
GRANT SELECT ON vault.decrypted_secrets TO service_role;
GRANT EXECUTE ON FUNCTION vault.create_secret(TEXT, TEXT, TEXT) TO service_role;

-- Broad live grants & permissive pre-Phase 0 RLS policies
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_feature_toggles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY public_read_approved_orgs ON public.organizations FOR SELECT USING (status::text = 'approved'::text);
CREATE POLICY allow_org_registration ON public.organizations FOR INSERT WITH CHECK (status::text = 'pending'::text AND supabase_url IS NULL AND supabase_service_key IS NULL);
CREATE POLICY allow_org_update ON public.organizations FOR UPDATE USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));
CREATE POLICY admin_read_self ON public.platform_admins FOR SELECT USING (supabase_uid = auth.uid());
CREATE POLICY public_read_features ON public.features FOR SELECT USING (TRUE);
CREATE POLICY public_read_plans ON public.subscription_plans FOR SELECT USING (is_active = TRUE);
CREATE POLICY public_read_feature_toggles ON public.org_feature_toggles FOR SELECT USING (org_id IN (SELECT id FROM public.organizations WHERE status::text = 'approved'::text));
CREATE POLICY allow_toggle_update ON public.org_feature_toggles FOR UPDATE USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));
CREATE POLICY allow_toggle_upsert ON public.org_feature_toggles FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));
CREATE POLICY allow_doc_select ON public.organization_documents FOR SELECT USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));
CREATE POLICY allow_doc_insert ON public.organization_documents FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY anon_insert_org_docs ON public.organization_documents FOR INSERT TO anon WITH CHECK (TRUE);
CREATE POLICY service_all_org_docs_t ON public.organization_documents FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY allow_audit_insert ON public.audit_logs FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY admin_read_audit ON public.audit_logs FOR SELECT USING (EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.supabase_uid = auth.uid() AND p.is_active = TRUE));

-- Live storage.buckets & duplicate permissive storage.objects policies
INSERT INTO storage.buckets (id, name, public) VALUES ('org-documents', 'org-documents', TRUE) ON CONFLICT (id) DO NOTHING;
CREATE POLICY "allow_public_uploads 1so7pxr_0" ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'org-documents');
CREATE POLICY "allow_uploads" ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'org-documents');
CREATE POLICY "allow_reads" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'org-documents');
CREATE POLICY "anon_upload_org_docs" ON storage.objects FOR INSERT TO anon WITH CHECK (bucket_id = 'org-documents');
CREATE POLICY "public_read_org_docs" ON storage.objects FOR SELECT TO public USING (bucket_id = 'org-documents');
CREATE POLICY "service_all_org_docs" ON storage.objects FOR ALL TO service_role USING (bucket_id = 'org-documents') WITH CHECK (bucket_id = 'org-documents');

-- Seed live parity data (1 legacy admin row, 1 approved ESTAM org, 1 pending org, 30 features, 10 plans, 3 docs)
INSERT INTO public.platform_admins (id, email, full_name, password_hash, is_active, supabase_uid) VALUES
  ('621dc312-43ee-402a-9ff0-c7d70f115c0c', 'admin@damstechnologies.com', 'DAMS Technologies', 'legacy-bcrypt-placeholder', TRUE, NULL);

INSERT INTO public.organizations (
  id, name, slug, email, country, type, status, supabase_project_id, supabase_url, supabase_anon_key, supabase_service_key, admin_name, admin_email
) VALUES
  ('51c85f22-5d16-4012-99ff-169736efa361', 'ESTAM University', 'estam', 'info@estam.edu.ng', 'Nigeria', 'university', 'approved', NULL, 'https://lwcwfofplegdgdsvwbus.supabase.co', 'fixture-estam-anon-key', NULL, 'ESTAM Admin', 'admin@estam.edu.ng'),
  ('eeeeeeee-0000-4000-8000-000000000099', 'Pending Test Institute', 'pending-live-fixture', 'pending@test.edu', 'Nigeria', 'polytechnic', 'pending', NULL, NULL, NULL, 'fixture-dummy-svc-key-not-secret', 'Pending Admin', 'pending@test.edu');

INSERT INTO public.features (id, key, label, category) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'results', 'Results', 'student'),
  (uuid_generate_v4(), 'timetable', 'Timetable', 'student'), (uuid_generate_v4(), 'essa_fee_payment', 'Fees', 'student'),
  (uuid_generate_v4(), 'semester_reg', 'Semester Reg', 'student'), (uuid_generate_v4(), 'gpa_calculator', 'GPA', 'student'), (uuid_generate_v4(), 'clearance', 'Clearance', 'student'),
  (uuid_generate_v4(), 'chat_system', 'Chat', 'student'), (uuid_generate_v4(), 'social_feed', 'Social', 'student'), (uuid_generate_v4(), 'voting_system', 'Voting', 'student'),
  (uuid_generate_v4(), 'academic_calendar', 'Calendar', 'student'), (uuid_generate_v4(), 'ai_assistant', 'AI', 'student'), (uuid_generate_v4(), 'attendance', 'Attendance', 'student'),
  (uuid_generate_v4(), 'parent_portal', 'Parent Portal', 'student'), (uuid_generate_v4(), 'anon_suggestions', 'Suggestions', 'student'), (uuid_generate_v4(), 'media_blog', 'Blog', 'student'),
  (uuid_generate_v4(), 'lecturer_dashboard', 'Lecturer Dash', 'lecturer'), (uuid_generate_v4(), 'course_management', 'Courses', 'lecturer'), (uuid_generate_v4(), 'student_view', 'Students View', 'lecturer'),
  (uuid_generate_v4(), 'result_upload', 'Result Upload', 'lecturer'), (uuid_generate_v4(), 'handout_payment', 'Handouts', 'lecturer'),
  (uuid_generate_v4(), 'student_approvals', 'Approvals', 'admin'), (uuid_generate_v4(), 'student_profiles', 'Profiles', 'admin'), (uuid_generate_v4(), 'bulk_upload', 'Bulk Upload', 'admin'),
  (uuid_generate_v4(), 'result_release', 'Release', 'admin'), (uuid_generate_v4(), 'fee_structure', 'Fee Structure', 'admin'), (uuid_generate_v4(), 'id_card_gen', 'ID Cards', 'admin'),
  (uuid_generate_v4(), 'paystack_config', 'Gateway', 'admin'), (uuid_generate_v4(), 'lecturer_mgmt', 'Lecturers', 'admin'), (uuid_generate_v4(), 'news_updates', 'News', 'admin'),
  (uuid_generate_v4(), 'admin_dashboard', 'Admin Dash', 'admin');

-- ESTAM exact 13 TRUE / 17 FALSE baseline
INSERT INTO public.org_feature_toggles (org_id, feature_id, is_enabled)
SELECT
  '51c85f22-5d16-4012-99ff-169736efa361'::uuid,
  f.id,
  f.key IN (
    'admin_dashboard','bulk_upload','course_management','handout_payment','id_card_gen',
    'lecturer_dashboard','lecturer_mgmt','paystack_config','result_release','result_upload',
    'student_approvals','student_profiles','student_view'
  )
FROM public.features f;

INSERT INTO public.organization_documents (org_id, document_type, file_url, file_name) VALUES
  ('51c85f22-5d16-4012-99ff-169736efa361', 'cac', 'https://storage.local/org-documents/estam/cac.pdf', 'cac.pdf'),
  ('51c85f22-5d16-4012-99ff-169736efa361', 'nuc', 'https://storage.local/org-documents/estam/nuc.pdf', 'nuc.pdf'),
  ('51c85f22-5d16-4012-99ff-169736efa361', 'letterhead', 'https://storage.local/org-documents/estam/letterhead.pdf', 'letterhead.pdf');

INSERT INTO public.subscription_plans (name, slug, billing_cycle, price_ngn)
SELECT 'Plan ' || i, 'plan-' || i, CASE WHEN i % 2 = 0 THEN 'annual' ELSE 'monthly' END, i * 10000
FROM generate_series(1, 10) AS s(i);
