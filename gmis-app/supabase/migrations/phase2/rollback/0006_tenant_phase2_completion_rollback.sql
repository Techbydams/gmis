/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback for 0006_tenant_phase2_completion.sql. Idempotent.
-- Note: is_active_admin()/current_lecturer_id() are kept if later migrations
-- (0007+) still depend on them; roll those back first.
BEGIN;
DROP FUNCTION IF EXISTS public.assign_student_enrollment(UUID, UUID, UUID, UUID, UUID, UUID, TEXT, TEXT);
DROP VIEW IF EXISTS public.section_enrollment_counts;
ALTER TABLE public.class_sections  DROP CONSTRAINT IF EXISTS class_sections_next_not_self;
ALTER TABLE public.academic_levels DROP CONSTRAINT IF EXISTS academic_levels_next_not_self;
ALTER TABLE public.class_sections  DROP COLUMN IF EXISTS next_class_section_id;
ALTER TABLE public.academic_levels DROP COLUMN IF EXISTS next_level_id;
DROP FUNCTION IF EXISTS public.current_lecturer_id();
DROP FUNCTION IF EXISTS public.is_active_admin();
COMMIT;
