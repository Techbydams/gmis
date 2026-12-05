/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0015 — Platform: multi-school groups (Phase 7)
-- Database: PLATFORM (master, arbgvtpjcvfcckepdhef). Idempotent, additive.
-- Applies after 0013 (uses is_platform_admin_mfa, platform_admin_id_mfa,
-- current_aal).
--
--  * institution_groups: a district office, school chain or proprietor.
--  * institution_group_members: a school belongs to at most one group.
--    Joining is a platform-admin decision; nothing changes inside the
--    school's own database.
--  * group_admins: platform Auth users who may see their group's
--    dashboard. They are NOT platform admins and NOT school admins.
--  * group_summary_snapshots: the latest aggregate per member school,
--    written only by the group-portal Edge Function (service role).
--    Counts and totals only; no names or identifiers.
--  * Reads need an aal2 session (TOTP), like the console: the dashboard
--    shows fee totals across schools.
--  * Writes go through MFA-gated platform-admin RPCs that write
--    audit_logs rows. Group admins have no write path.
-- ============================================================

BEGIN;

-- ── 1. Tables ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.institution_groups (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name             VARCHAR(160) NOT NULL CHECK (length(btrim(name)) >= 2),
  slug             VARCHAR(48)  NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  country_code     CHAR(2),
  default_language VARCHAR(8)   NOT NULL DEFAULT 'en',
  is_active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by       UUID,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.institution_group_members (
  group_id  UUID        NOT NULL REFERENCES public.institution_groups(id) ON DELETE CASCADE,
  org_id    UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  role      VARCHAR(12) NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'flagship')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, org_id),
  CONSTRAINT institution_group_members_one_group UNIQUE (org_id)
);

CREATE TABLE IF NOT EXISTS public.group_admins (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID         NOT NULL REFERENCES public.institution_groups(id) ON DELETE CASCADE,
  supabase_uid UUID         NOT NULL,
  email        VARCHAR(254) NOT NULL,
  full_name    VARCHAR(160),
  role         VARCHAR(16)  NOT NULL DEFAULT 'analyst' CHECK (role IN ('owner', 'analyst', 'academic_lead')),
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by   UUID,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  last_login   TIMESTAMPTZ,
  CONSTRAINT group_admins_one_per_group UNIQUE (group_id, supabase_uid)
);
CREATE INDEX IF NOT EXISTS group_admins_uid_idx ON public.group_admins (supabase_uid) WHERE is_active;

CREATE TABLE IF NOT EXISTS public.group_summary_snapshots (
  group_id    UUID        NOT NULL REFERENCES public.institution_groups(id) ON DELETE CASCADE,
  org_id      UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  status      VARCHAR(12) NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'unavailable')),
  metrics     JSONB       NOT NULL DEFAULT '{}'::JSONB,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, org_id)
);

-- ── 2. Helpers ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_group_admin(p_group_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.group_admins a
    JOIN public.institution_groups g ON g.id = a.group_id
    WHERE a.group_id = p_group_id AND a.supabase_uid = auth.uid()
      AND a.is_active AND g.is_active
  );
$$;

-- Group data needs the authenticator step, like the console.
CREATE OR REPLACE FUNCTION public.is_group_admin_mfa(p_group_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT public.is_group_admin(p_group_id) AND public.current_aal() = 'aal2';
$$;

-- Service-only: the Edge Function links an existing Auth account by e-mail.
CREATE OR REPLACE FUNCTION public.auth_user_id_by_email(p_email TEXT)
  RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT u.id FROM auth.users u WHERE lower(u.email) = lower(btrim(p_email)) LIMIT 1;
$$;

-- ── 3. RLS: read-only for group admins (aal2) and platform admins ──
ALTER TABLE public.institution_groups        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_admins              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_summary_snapshots   ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS institution_groups_read ON public.institution_groups;
CREATE POLICY institution_groups_read ON public.institution_groups
  FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR public.is_group_admin_mfa(id));

DROP POLICY IF EXISTS institution_group_members_read ON public.institution_group_members;
CREATE POLICY institution_group_members_read ON public.institution_group_members
  FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR public.is_group_admin_mfa(group_id));

-- A signed-in user may always see their own rows (the login screen needs
-- this before the authenticator step); colleagues only after aal2.
DROP POLICY IF EXISTS group_admins_read ON public.group_admins;
CREATE POLICY group_admins_read ON public.group_admins
  FOR SELECT TO authenticated
  USING (supabase_uid = auth.uid() OR public.is_platform_admin() OR public.is_group_admin_mfa(group_id));

DROP POLICY IF EXISTS group_summary_snapshots_read ON public.group_summary_snapshots;
CREATE POLICY group_summary_snapshots_read ON public.group_summary_snapshots
  FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR public.is_group_admin_mfa(group_id));

REVOKE ALL ON public.institution_groups, public.institution_group_members,
              public.group_admins, public.group_summary_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.institution_groups, public.institution_group_members,
                public.group_admins, public.group_summary_snapshots TO authenticated;
GRANT ALL ON public.institution_groups, public.institution_group_members,
             public.group_admins, public.group_summary_snapshots TO service_role;

-- Members' names for the group dashboard. org_public only lists approved
-- schools, so this returns approved members only.
CREATE OR REPLACE FUNCTION public.get_group_members(p_group_id UUID)
  RETURNS TABLE (org_id UUID, name TEXT, slug TEXT, role TEXT, country_code TEXT,
                 currency_code TEXT, logo_url TEXT, joined_at TIMESTAMPTZ)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NOT (public.is_platform_admin() OR public.is_group_admin_mfa(p_group_id)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT o.id, o.name::TEXT, o.slug::TEXT, m.role::TEXT, o.country_code::TEXT,
           o.currency_code::TEXT, o.logo_url::TEXT, m.joined_at
    FROM public.institution_group_members m
    JOIN public.organizations o ON o.id = m.org_id
    WHERE m.group_id = p_group_id
    ORDER BY (m.role = 'flagship') DESC, o.name;
END $$;

-- ── 4. Platform-admin RPCs (aal2 required, audited) ─────────
CREATE OR REPLACE FUNCTION public.upsert_institution_group(
  p_id UUID, p_name TEXT, p_slug TEXT, p_country_code TEXT DEFAULT NULL,
  p_default_language TEXT DEFAULT 'en', p_is_active BOOLEAN DEFAULT TRUE)
  RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_admin UUID := public.platform_admin_id_mfa(); v_id UUID;
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF p_default_language NOT IN ('en', 'fr') THEN RAISE EXCEPTION 'invalid_language'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.institution_groups (name, slug, country_code, default_language, is_active, created_by)
    VALUES (btrim(p_name), lower(btrim(p_slug)), upper(NULLIF(btrim(p_country_code), '')), p_default_language,
            COALESCE(p_is_active, TRUE), v_admin)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.institution_groups
    SET name = btrim(p_name), slug = lower(btrim(p_slug)),
        country_code = upper(NULLIF(btrim(p_country_code), '')),
        default_language = p_default_language, is_active = COALESCE(p_is_active, is_active), updated_at = NOW()
    WHERE id = p_id
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'group_not_found'; END IF;
  END IF;
  INSERT INTO public.audit_logs (admin_id, action, details)
  VALUES (v_admin, CASE WHEN p_id IS NULL THEN 'GROUP_CREATED' ELSE 'GROUP_UPDATED' END,
          jsonb_build_object('group_id', v_id, 'slug', lower(btrim(p_slug)), 'active', p_is_active));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.set_group_member(
  p_group_id UUID, p_org_id UUID, p_role TEXT DEFAULT 'member', p_remove BOOLEAN DEFAULT FALSE)
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_admin UUID := public.platform_admin_id_mfa(); v_other UUID;
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.institution_groups WHERE id = p_group_id) THEN
    RAISE EXCEPTION 'group_not_found';
  END IF;
  IF p_remove THEN
    DELETE FROM public.institution_group_members WHERE group_id = p_group_id AND org_id = p_org_id;
    DELETE FROM public.group_summary_snapshots   WHERE group_id = p_group_id AND org_id = p_org_id;
    INSERT INTO public.audit_logs (admin_id, org_id, action, details)
    VALUES (v_admin, p_org_id, 'GROUP_MEMBER_REMOVED', jsonb_build_object('group_id', p_group_id));
    RETURN;
  END IF;
  IF p_role NOT IN ('member', 'flagship') THEN RAISE EXCEPTION 'invalid_role'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = p_org_id AND status = 'approved') THEN
    RAISE EXCEPTION 'school_not_found';
  END IF;
  SELECT group_id INTO v_other FROM public.institution_group_members WHERE org_id = p_org_id;
  IF v_other IS NOT NULL AND v_other <> p_group_id THEN RAISE EXCEPTION 'school_in_other_group'; END IF;
  INSERT INTO public.institution_group_members (group_id, org_id, role)
  VALUES (p_group_id, p_org_id, p_role)
  ON CONFLICT (group_id, org_id) DO UPDATE SET role = EXCLUDED.role;
  INSERT INTO public.audit_logs (admin_id, org_id, action, details)
  VALUES (v_admin, p_org_id, 'GROUP_MEMBER_SET', jsonb_build_object('group_id', p_group_id, 'role', p_role));
END $$;

CREATE OR REPLACE FUNCTION public.set_group_admin(
  p_admin_id UUID, p_role TEXT DEFAULT NULL, p_is_active BOOLEAN DEFAULT NULL, p_remove BOOLEAN DEFAULT FALSE)
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_admin UUID := public.platform_admin_id_mfa(); v_group UUID;
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT group_id INTO v_group FROM public.group_admins WHERE id = p_admin_id;
  IF v_group IS NULL THEN RAISE EXCEPTION 'group_admin_not_found'; END IF;
  IF p_role IS NOT NULL AND p_role NOT IN ('owner', 'analyst', 'academic_lead') THEN RAISE EXCEPTION 'invalid_role'; END IF;
  IF p_remove THEN
    DELETE FROM public.group_admins WHERE id = p_admin_id;
  ELSE
    UPDATE public.group_admins
    SET role = COALESCE(p_role, role), is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_admin_id;
  END IF;
  INSERT INTO public.audit_logs (admin_id, action, details)
  VALUES (v_admin, CASE WHEN p_remove THEN 'GROUP_ADMIN_REMOVED' ELSE 'GROUP_ADMIN_UPDATED' END,
          jsonb_build_object('group_id', v_group, 'group_admin_id', p_admin_id, 'role', p_role, 'active', p_is_active));
END $$;

-- Group admin records their own sign-in time (nothing else is writable).
CREATE OR REPLACE FUNCTION public.touch_group_admin_login()
  RETURNS VOID LANGUAGE sql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  UPDATE public.group_admins SET last_login = NOW()
  WHERE supabase_uid = auth.uid() AND is_active;
$$;

-- ── 5. Function privileges ─────────────────────────────────
REVOKE ALL ON FUNCTION public.is_group_admin(UUID)                                     FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_group_admin_mfa(UUID)                                 FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_id_by_email(TEXT)                              FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_group_members(UUID)                                  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_institution_group(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_group_member(UUID, UUID, TEXT, BOOLEAN)              FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_group_admin(UUID, TEXT, BOOLEAN, BOOLEAN)            FROM PUBLIC;
REVOKE ALL ON FUNCTION public.touch_group_admin_login()                                FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.is_group_admin(UUID)                                     FROM anon;
    REVOKE ALL ON FUNCTION public.is_group_admin_mfa(UUID)                                 FROM anon;
    REVOKE ALL ON FUNCTION public.auth_user_id_by_email(TEXT)                              FROM anon;
    REVOKE ALL ON FUNCTION public.get_group_members(UUID)                                  FROM anon;
    REVOKE ALL ON FUNCTION public.upsert_institution_group(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM anon;
    REVOKE ALL ON FUNCTION public.set_group_member(UUID, UUID, TEXT, BOOLEAN)              FROM anon;
    REVOKE ALL ON FUNCTION public.set_group_admin(UUID, TEXT, BOOLEAN, BOOLEAN)            FROM anon;
    REVOKE ALL ON FUNCTION public.touch_group_admin_login()                                FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.auth_user_id_by_email(TEXT) FROM authenticated;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.is_group_admin(UUID)                                     TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_group_admin_mfa(UUID)                                 TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.auth_user_id_by_email(TEXT)                              TO service_role;
GRANT EXECUTE ON FUNCTION public.get_group_members(UUID)                                  TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_institution_group(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_group_member(UUID, UUID, TEXT, BOOLEAN)              TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_group_admin(UUID, TEXT, BOOLEAN, BOOLEAN)            TO authenticated;
GRANT EXECUTE ON FUNCTION public.touch_group_admin_login()                                TO authenticated;

INSERT INTO public.platform_schema_migrations (version, description, checksum)
VALUES ('0015_platform_institution_groups', 'Multi-school groups: groups, members, group admins (aal2), summary snapshots, audited admin RPCs', '0015-v1')
ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description, checksum = EXCLUDED.checksum, applied_at = NOW();

COMMIT;
