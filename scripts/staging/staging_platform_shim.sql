-- GMIS staging only: lets ONE Supabase project act as both "platform" and "tenant"
-- for UI testing. Never run on production projects.
-- Provides what the app reads from the platform DB: org_public + get_tenant_features().
\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE IF NOT EXISTS public.org_public (
  id                UUID PRIMARY KEY,
  name              TEXT NOT NULL,
  slug              TEXT NOT NULL UNIQUE,
  type              TEXT,
  logo_url          TEXT,
  status            TEXT NOT NULL DEFAULT 'approved',
  supabase_url      TEXT NOT NULL,
  supabase_anon_key TEXT NOT NULL
);
ALTER TABLE public.org_public ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staging_read_org_public ON public.org_public;
CREATE POLICY staging_read_org_public ON public.org_public FOR SELECT TO anon, authenticated USING (status = 'approved');
GRANT SELECT ON public.org_public TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_tenant_features(p_org_id UUID)
  RETURNS TABLE(feature_key TEXT, is_enabled BOOLEAN) LANGUAGE sql STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT k, TRUE FROM unnest(ARRAY['results','timetable','essa_fee_payment','semester_reg','gpa_calculator','clearance',
    'chat_system','social_feed','voting_system','academic_calendar','ai_assistant','attendance','parent_portal',
    'admin_dashboard','student_profiles','bulk_upload','student_approvals','course_management','result_release',
    'id_card_gen','paystack_config','fee_structure','lecturer_mgmt','news_updates','lecturer_dashboard',
    'result_upload','student_view','handout_payment']) AS k;
$$;
GRANT EXECUTE ON FUNCTION public.get_tenant_features(UUID) TO anon, authenticated;
COMMIT;
