/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback 0016 — removes the read-only group summary function.
-- No data is stored by 0016, so nothing is lost.
BEGIN;
DROP FUNCTION IF EXISTS public.get_tenant_summary();
COMMIT;
