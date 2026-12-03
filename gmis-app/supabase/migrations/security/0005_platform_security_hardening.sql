/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0005 — Platform security hardening (2026-12-03 security audit)
-- Applies after 0001 (Phase 0) and 0002 (Phase 1). Idempotent.
--
-- org-documents: anonymous callers could LIST every applicant's
-- registration documents through the storage API. Remove the public
-- SELECT policy; only active platform admins may list/read through the
-- API (the existing platform_admin_manage_org_docs policy). Uploads stay
-- INSERT-only for applicants (the app no longer uses upsert).
-- ============================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "public_read_org_docs" ON storage.objects;
  END IF;
END $$;

COMMIT;
