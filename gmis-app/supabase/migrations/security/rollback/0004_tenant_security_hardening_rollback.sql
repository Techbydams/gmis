/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback for 0004_tenant_security_hardening.sql
-- Restores the Phase 0 (0001) / Phase 2 (0003) definitions exactly. Idempotent.

BEGIN;

-- D. QR read policy
DROP FUNCTION IF EXISTS public.resolve_attendance_code(TEXT);
DROP POLICY IF EXISTS student_read_active_qr ON public.qr_codes;
CREATE POLICY student_read_active_qr ON public.qr_codes
  FOR SELECT
  USING (auth.uid() IS NOT NULL AND is_active = TRUE AND expires_at > NOW());

-- C. Elections
DROP FUNCTION IF EXISTS public.cast_election_vote(UUID, UUID);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT INSERT ON public.election_votes TO authenticated;
  END IF;
END $$;
DROP POLICY IF EXISTS student_cast_vote ON public.election_votes;
CREATE POLICY student_cast_vote ON public.election_votes FOR INSERT WITH CHECK (public.is_own_student(voter_id));

-- E. chat guard
DROP TRIGGER IF EXISTS trg_guard_chat_message_update ON public.chat_messages;
DROP FUNCTION IF EXISTS public.guard_chat_message_update();

-- B. write policies back to Phase 0
DROP POLICY IF EXISTS student_read_own_regs   ON public.semester_registrations;
DROP POLICY IF EXISTS student_insert_own_regs ON public.semester_registrations;
DROP POLICY IF EXISTS student_update_own_regs ON public.semester_registrations;
DROP POLICY IF EXISTS student_delete_own_regs ON public.semester_registrations;
DROP POLICY IF EXISTS student_manage_own_regs ON public.semester_registrations;
CREATE POLICY student_manage_own_regs ON public.semester_registrations
  FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));

DROP POLICY IF EXISTS student_read_own_edit_requests   ON public.course_edit_requests;
DROP POLICY IF EXISTS student_insert_own_edit_requests ON public.course_edit_requests;
DROP POLICY IF EXISTS student_update_own_edit_requests ON public.course_edit_requests;
DROP POLICY IF EXISTS student_delete_own_edit_requests ON public.course_edit_requests;
DROP POLICY IF EXISTS student_manage_own_edit_requests ON public.course_edit_requests;
CREATE POLICY student_manage_own_edit_requests ON public.course_edit_requests
  FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));

DROP POLICY IF EXISTS student_write_post      ON public.social_posts;
DROP POLICY IF EXISTS student_update_own_post ON public.social_posts;
DROP POLICY IF EXISTS student_delete_own_post ON public.social_posts;
CREATE POLICY student_write_post ON public.social_posts
  FOR INSERT WITH CHECK (public.is_own_student(student_id));
CREATE POLICY student_update_own_post ON public.social_posts
  FOR UPDATE USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));
CREATE POLICY student_delete_own_post ON public.social_posts
  FOR DELETE USING (public.is_own_student(student_id));

DROP POLICY IF EXISTS student_read_own_likes  ON public.post_likes;
DROP POLICY IF EXISTS student_insert_own_like ON public.post_likes;
DROP POLICY IF EXISTS student_delete_own_like ON public.post_likes;
DROP POLICY IF EXISTS auth_manage_likes       ON public.post_likes;
CREATE POLICY auth_manage_likes ON public.post_likes
  FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));

DROP POLICY IF EXISTS student_read_own_comments  ON public.post_comments;
DROP POLICY IF EXISTS student_insert_own_comment ON public.post_comments;
DROP POLICY IF EXISTS student_update_own_comment ON public.post_comments;
DROP POLICY IF EXISTS student_delete_own_comment ON public.post_comments;
DROP POLICY IF EXISTS auth_manage_comments       ON public.post_comments;
CREATE POLICY auth_manage_comments ON public.post_comments
  FOR ALL USING (public.is_own_student(student_id)) WITH CHECK (public.is_own_student(student_id));

DROP POLICY IF EXISTS auth_insert_own_chat_message ON public.chat_messages;
CREATE POLICY auth_insert_own_chat_message ON public.chat_messages
  FOR INSERT
  WITH CHECK (
    (
      public.is_own_student(sender_id)
      AND (course_id IS NULL OR public.student_enrolled_in_course(course_id))
    )
    OR (
      sender_id IN (SELECT id FROM public.lecturers WHERE supabase_uid = auth.uid() AND is_active = TRUE)
      AND (
        course_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.id = chat_messages.course_id AND c.lecturer_id = chat_messages.sender_id
        )
      )
    )
  );

-- F. Storage policies back to Phase 0
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "auth_upload_avatars"              ON storage.objects;
    DROP POLICY IF EXISTS "auth_update_avatars"              ON storage.objects;
    DROP POLICY IF EXISTS "auth_delete_own_avatars"          ON storage.objects;
    DROP POLICY IF EXISTS "lecturer_manage_course_materials" ON storage.objects;

    CREATE POLICY "auth_upload_avatars" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id IN ('avatars', 'profile-photos'));
    CREATE POLICY "auth_update_avatars" ON storage.objects
      FOR UPDATE TO authenticated
      USING (bucket_id IN ('avatars', 'profile-photos'))
      WITH CHECK (bucket_id IN ('avatars', 'profile-photos'));
    CREATE POLICY "lecturer_manage_course_materials" ON storage.objects
      FOR ALL TO authenticated
      USING (
        bucket_id = 'course-materials'
        AND (
          EXISTS (SELECT 1 FROM public.lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE)
          OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
        )
      )
      WITH CHECK (
        bucket_id = 'course-materials'
        AND (
          EXISTS (SELECT 1 FROM public.lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE)
          OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
        )
      );
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.can_write_avatar_object(TEXT);
DROP FUNCTION IF EXISTS public.can_write_course_material_object(TEXT);
DROP FUNCTION IF EXISTS public.is_own_active_student(UUID);

-- A. lookup without rate limit (Phase 2 definition), then drop limiter
CREATE OR REPLACE FUNCTION public.lookup_student_by_matric(p_matric TEXT)
  RETURNS TABLE(email TEXT)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_clean TEXT := upper(trim(COALESCE(p_matric, '')));
BEGIN
  IF length(v_clean) < 3 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT s.email::TEXT
  FROM public.students s
  WHERE (
      upper(trim(COALESCE(s.matric_number, ''))) = v_clean
      OR upper(trim(COALESCE(s.admission_number, ''))) = v_clean
    )
    AND s.status <> 'rejected'
  LIMIT 1;
END;
$$;
REVOKE ALL ON FUNCTION public.lookup_student_by_matric(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_student_by_matric(TEXT) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.enforce_rate_limit(TEXT, TEXT, INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public.request_client_ip();
DROP TABLE IF EXISTS public.rpc_rate_limits;

COMMIT;
