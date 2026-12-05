/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- Rollback 0015 — Platform multi-school groups
-- Drops groups, memberships, group-admin links and snapshots.
-- Schools themselves are untouched. The Auth accounts created for group
-- admins stay in auth.users (remove them in the Supabase dashboard if
-- they are no longer wanted); without group_admins rows they can see
-- nothing.
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS public.touch_group_admin_login();
DROP FUNCTION IF EXISTS public.set_group_admin(UUID, TEXT, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS public.set_group_member(UUID, UUID, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.upsert_institution_group(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.get_group_members(UUID);

DROP TABLE IF EXISTS public.group_summary_snapshots;
DROP TABLE IF EXISTS public.group_admins;
DROP TABLE IF EXISTS public.institution_group_members;
DROP TABLE IF EXISTS public.institution_groups;

DROP FUNCTION IF EXISTS public.auth_user_id_by_email(TEXT);
DROP FUNCTION IF EXISTS public.is_group_admin_mfa(UUID);
DROP FUNCTION IF EXISTS public.is_group_admin(UUID);

DELETE FROM public.platform_schema_migrations WHERE version = '0015_platform_institution_groups';

COMMIT;
