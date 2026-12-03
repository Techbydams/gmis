/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback for 0007_tenant_grading_engine.sql. Idempotent.
-- results keep their legacy columns (ca_score, exam_score, score, grade, grade_point, remark),
-- so ESTAM-style screens keep working after rollback. grade_point stays NUMERIC(6,2) (widening is harmless).
BEGIN;
-- tables first: their RLS policies depend on the helper functions
DROP TABLE IF EXISTS public.assessment_scores;
DROP FUNCTION IF EXISTS public.seed_grading_preset(JSONB);
DROP FUNCTION IF EXISTS public.set_enable_rankings(BOOLEAN);
DROP FUNCTION IF EXISTS public.get_grading_config();
DROP FUNCTION IF EXISTS public.get_student_standing(UUID, UUID);
DROP FUNCTION IF EXISTS public.recompute_results(UUID, UUID);
DROP FUNCTION IF EXISTS public.submit_assessment_scores(UUID, UUID, JSONB, BOOLEAN);
DROP FUNCTION IF EXISTS public._rollup_result(UUID, UUID, UUID, UUID, BOOLEAN);
DROP FUNCTION IF EXISTS public.grade_for_score(UUID, NUMERIC);
DROP FUNCTION IF EXISTS public.resolve_blueprint(UUID);
DROP FUNCTION IF EXISTS public.resolve_grading_scale(UUID);
DROP FUNCTION IF EXISTS public.ensure_default_grading();
DROP FUNCTION IF EXISTS public.lecturer_can_grade(UUID, UUID);

ALTER TABLE public.org_settings     DROP COLUMN IF EXISTS enable_rankings;
ALTER TABLE public.grading_system   DROP COLUMN IF EXISTS scale_id;
ALTER TABLE public.results
  DROP COLUMN IF EXISTS teacher_remark,
  DROP COLUMN IF EXISTS grade_remark,
  DROP COLUMN IF EXISTS max_possible,
  DROP COLUMN IF EXISTS assessment_breakdown,
  DROP COLUMN IF EXISTS blueprint_id,
  DROP COLUMN IF EXISTS grading_scale_id,
  DROP COLUMN IF EXISTS class_section_id,
  DROP COLUMN IF EXISTS period_id;
ALTER TABLE public.courses
  DROP COLUMN IF EXISTS assessment_blueprint_id,
  DROP COLUMN IF EXISTS grading_scale_id;
ALTER TABLE public.education_stages
  DROP COLUMN IF EXISTS default_blueprint_id,
  DROP COLUMN IF EXISTS default_grading_scale_id;

DROP TABLE IF EXISTS public.assessment_components;
DROP TABLE IF EXISTS public.assessment_blueprints;
DROP TABLE IF EXISTS public.award_classes;
DROP TABLE IF EXISTS public.grading_scale_bands;
DROP TABLE IF EXISTS public.grading_scales;
DROP FUNCTION IF EXISTS public.blueprint_weight_total(UUID);
COMMIT;
