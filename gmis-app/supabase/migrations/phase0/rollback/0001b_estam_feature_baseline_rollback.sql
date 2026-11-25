-- ============================================================
-- ROLLBACK — 0001b_estam_feature_baseline.sql
-- Restores exact pre-migration boolean flags from backup snapshot.
-- ============================================================

BEGIN;

UPDATE public.org_feature_toggles t
SET is_enabled = b.is_enabled,
    toggled_at = b.toggled_at
FROM public._phase0_estam_toggle_backup_20261125 b
WHERE t.org_id = b.org_id
  AND t.feature_id = b.feature_id;

DELETE FROM public.platform_schema_migrations WHERE version = '0001b_estam_feature_baseline';

COMMIT;
