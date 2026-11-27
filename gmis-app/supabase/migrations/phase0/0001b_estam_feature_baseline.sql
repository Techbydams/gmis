-- ============================================================
-- GMIS — Phase 0 Companion Baseline for Live ESTAM Feature Toggles
-- File: 0001b_estam_feature_baseline.sql
-- Target Project: arbgvtpjcvfcckepdhef
-- Rollback: rollback/0001b_estam_feature_baseline_rollback.sql
--
-- AUDIT FINDING (2026-11-25):
--   Live read-only audit of org_feature_toggles for ESTAM
--   ('51c85f22-5d16-4012-99ff-169736efa361') showed 17 active
--   portal features set to FALSE because TenantContext previously
--   hardcoded features: []. Before enforcing AC-0.5 route/nav
--   gating in frontend builds, run this approved migration after
--   backing up arbgvtpjcvfcckepdhef so existing ESTAM tertiary
--   modules remain enabled unless intentionally toggled off.
-- ============================================================

BEGIN;

-- Snapshot prior state into service-role-only backup table for verified rollback
CREATE TABLE IF NOT EXISTS public._phase0_estam_toggle_backup_20261125 AS
SELECT org_id, feature_id, is_enabled, toggled_at
FROM public.org_feature_toggles
WHERE org_id = '51c85f22-5d16-4012-99ff-169736efa361';

ALTER TABLE public._phase0_estam_toggle_backup_20261125 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public._phase0_estam_toggle_backup_20261125 FROM PUBLIC, anon, authenticated;
GRANT ALL ON public._phase0_estam_toggle_backup_20261125 TO service_role;

-- Re-enable every ESTAM portal feature that was previously forced FALSE by
-- the hardcoded `features: []` TenantContext bug. The list mirrors the full
-- canonical FEATURE_KEYS registry (gmis-app/lib/features.ts); keys absent from
-- the live `features` table are simply ignored by the JOIN. Any toggles that
-- were genuinely enabled before are left unchanged, and the snapshot table
-- above plus the paired rollback restore the exact prior boolean values.
UPDATE public.org_feature_toggles t
SET is_enabled = TRUE,
    toggled_at = NOW()
FROM public.features f
WHERE t.feature_id = f.id
  AND t.org_id = '51c85f22-5d16-4012-99ff-169736efa361'
  AND f.key IN (
    -- student portal
    'results', 'timetable', 'essa_fee_payment', 'semester_reg',
    'gpa_calculator', 'clearance', 'chat_system', 'social_feed',
    'voting_system', 'academic_calendar', 'ai_assistant', 'attendance',
    'parent_portal',
    -- lecturer portal
    'lecturer_dashboard', 'course_management', 'student_view',
    'result_upload', 'handout_payment',
    -- admin portal
    'student_approvals', 'student_profiles', 'bulk_upload',
    'result_release', 'fee_structure', 'id_card_gen', 'paystack_config',
    'lecturer_mgmt', 'news_updates'
  );

INSERT INTO public.platform_schema_migrations (version, description, checksum)
VALUES ('0001b_estam_feature_baseline', 'Align ESTAM University live feature toggles prior to Phase 0 route gating', 'phase0-estam-v1')
ON CONFLICT (version) DO NOTHING;

COMMIT;
