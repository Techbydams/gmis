/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback for 0008_tenant_report_cards_progression.sql. Idempotent.
-- Note: enrollments/student placements created by commit_promotions are kept (they are real data).
BEGIN;
DROP TABLE IF EXISTS public.report_card_items;
DROP TABLE IF EXISTS public.report_cards;
DROP TABLE IF EXISTS public.student_progression_logs;
DROP TABLE IF EXISTS public.student_progression_rules;
DROP FUNCTION IF EXISTS public.guard_progression_log_immutable();
DROP FUNCTION IF EXISTS public.commit_promotions(UUID, UUID, JSONB);
DROP FUNCTION IF EXISTS public.preview_promotions(UUID, UUID, UUID);
DROP FUNCTION IF EXISTS public._session_performance(UUID, UUID);
DROP FUNCTION IF EXISTS public.publish_report_cards(UUID, UUID, BOOLEAN);
DROP FUNCTION IF EXISTS public.update_report_card(UUID, TEXT, TEXT, JSONB, DATE);
DROP FUNCTION IF EXISTS public.generate_report_cards(UUID, UUID);
DROP FUNCTION IF EXISTS public.section_roster(UUID);
DROP FUNCTION IF EXISTS public.is_class_teacher_of(UUID);
COMMIT;
