/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback for 0005_platform_security_hardening.sql (restores the Phase 0 policy). Idempotent.
BEGIN;
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "public_read_org_docs" ON storage.objects;
    CREATE POLICY "public_read_org_docs" ON storage.objects
      FOR SELECT TO public
      USING (bucket_id = 'org-documents');
  END IF;
END $$;
COMMIT;
