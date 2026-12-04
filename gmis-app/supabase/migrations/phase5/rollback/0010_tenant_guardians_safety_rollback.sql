-- GMIS 0010 rollback — restores pre-Phase-5 parent access (students.parent_supabase_uid only).
-- Guardian, safety-profile and message data is DROPPED: export it first if it matters.
BEGIN;

-- Undo the helper rewrite in legacy functions.
DO $$
DECLARE r RECORD; d TEXT;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname NOT IN ('is_ward_student', 'is_ward_student_with')
      AND p.prosrc LIKE '%public.is_ward_student%(s.id%'
  LOOP
    d := pg_get_functiondef(r.fn);
    d := replace(d, 'public.is_ward_student_with(s.id, ''payments'')', 's.parent_supabase_uid = v_uid');
    IF r.proname = 'calculate_gpa' THEN
      d := replace(d, 'public.is_ward_student(s.id)', 's.parent_supabase_uid = v_uid');
    ELSE
      d := replace(d, 'public.is_ward_student(s.id)', 's.parent_supabase_uid = auth.uid()');
    END IF;
    EXECUTE d;
  END LOOP;
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['social_posts', 'post_likes', 'post_comments', 'elections', 'election_candidates', 'election_votes'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS age_safe_block_minors ON public.%I', t);
      EXECUTE format('DROP TRIGGER IF EXISTS block_minor_participation ON public.%I', t);
    END IF;
  END LOOP;
END $$;

DROP POLICY IF EXISTS guardian_read_ward_students ON public.students;
DROP POLICY IF EXISTS parent_read_own_ward_attendance ON public.attendance_records;
CREATE POLICY parent_read_own_ward_attendance ON public.attendance_records FOR SELECT TO authenticated
  USING (public.is_ward_student(student_id));
DROP POLICY IF EXISTS parent_read_own_ward_payments ON public.student_payments;
CREATE POLICY parent_read_own_ward_payments ON public.student_payments FOR SELECT TO authenticated
  USING (public.is_ward_student(student_id));

-- Original Phase 0 definition.
CREATE OR REPLACE FUNCTION public.is_ward_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND s.parent_supabase_uid = auth.uid());
END $$;

DROP POLICY IF EXISTS guardians_read ON public.guardians;
DROP TABLE IF EXISTS public.guardian_teacher_messages;
DROP TABLE IF EXISTS public.student_safety_profiles;
DROP TABLE IF EXISTS public.guardian_verification_tokens;
DROP TABLE IF EXISTS public.student_guardians;
DROP TABLE IF EXISTS public.guardians;

DROP FUNCTION IF EXISTS public.mark_guardian_thread_read(UUID, UUID, UUID);
DROP FUNCTION IF EXISTS public.get_my_wards();
DROP FUNCTION IF EXISTS public.claim_guardian_with_token(TEXT);
DROP FUNCTION IF EXISTS public.create_guardian_link(UUID, TEXT, TEXT, TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public.block_minor_participation();
DROP FUNCTION IF EXISTS public.gtm_rate_limit();
DROP FUNCTION IF EXISTS public.student_is_minor(UUID);
DROP FUNCTION IF EXISTS public.caller_is_minor_student();
DROP FUNCTION IF EXISTS public.can_read_safety_profile(UUID);
DROP FUNCTION IF EXISTS public.teacher_linked_to_student(UUID, UUID);
DROP FUNCTION IF EXISTS public.is_ward_student_with(UUID, TEXT);
DROP FUNCTION IF EXISTS public.current_guardian_id();

COMMIT;
