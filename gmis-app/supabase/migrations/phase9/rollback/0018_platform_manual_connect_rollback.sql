/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback 0018 — drops the stored school credentials and worker list.
-- Schools already provisioned are untouched. Re-enter credentials after a
-- re-apply.
BEGIN;

DROP FUNCTION IF EXISTS public.release_provisioning_job(UUID);
DROP FUNCTION IF EXISTS public.claim_provisioning_job(UUID, TEXT, INT);
DROP FUNCTION IF EXISTS public.list_provisioning_workers();
DROP FUNCTION IF EXISTS public.delete_provisioning_worker(UUID);
DROP FUNCTION IF EXISTS public.upsert_provisioning_worker(UUID, TEXT, TEXT, INT, BOOLEAN, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.record_school_connection_test(UUID, BOOLEAN, JSONB);
DROP FUNCTION IF EXISTS public.get_school_connection_status(UUID);
DROP FUNCTION IF EXISTS public.clear_school_connection(UUID);
DROP FUNCTION IF EXISTS public.set_school_connection(UUID, TEXT, TEXT, TEXT, TEXT, TEXT);

DROP TABLE IF EXISTS public.provisioning_workers;
DROP TABLE IF EXISTS public.school_connections;

ALTER TABLE public.provisioning_jobs DROP CONSTRAINT IF EXISTS provisioning_jobs_credentials_status_chk;
ALTER TABLE public.provisioning_jobs
  DROP COLUMN IF EXISTS credentials_error,
  DROP COLUMN IF EXISTS credentials_status,
  DROP COLUMN IF EXISTS credentials_sent_at,
  DROP COLUMN IF EXISTS claimed_at,
  DROP COLUMN IF EXISTS claimed_by;

DELETE FROM public.platform_schema_migrations WHERE version = '0018_platform_manual_connect';

COMMIT;
