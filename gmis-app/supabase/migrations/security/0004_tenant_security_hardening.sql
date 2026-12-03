/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0004 — Tenant security hardening (2026-12-03 security audit)
-- Applies after 0001 (Phase 0) and 0003 (Phase 2). Idempotent.
--
--  A. DB-level rate limiting for anonymous / abuse-prone RPCs
--  B. Write privileges require an ACTIVE student (pending/suspended
--     accounts keep read access only)
--  C. Elections: votes only via cast_election_vote() with full
--     eligibility checks (no direct INSERT)
--  D. QR attendance: students can no longer list qr_codes; manual
--     codes resolve through resolve_attendance_code()
--  E. chat_messages: receivers may only flip is_read
--  F. Storage: avatar writes scoped to the caller's own file;
--     course-material writes scoped to the course's lecturer
-- ============================================================

BEGIN;

-- ── A. Rate limiting ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rpc_rate_limits (
  bucket       TEXT        NOT NULL,
  subject      TEXT        NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hits         INTEGER     NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, subject, window_start)
);
ALTER TABLE public.rpc_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rpc_rate_limits FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')          THEN REVOKE ALL ON public.rpc_rate_limits FROM anon;          END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON public.rpc_rate_limits FROM authenticated; END IF;
END $$;

-- Best-effort client IP from PostgREST request headers.
-- cf-connecting-ip is set by Supabase's edge (Cloudflare) and cannot be forged by the client.
CREATE OR REPLACE FUNCTION public.request_client_ip()
  RETURNS TEXT LANGUAGE plpgsql STABLE
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_headers JSON;
BEGIN
  BEGIN
    v_headers := NULLIF(current_setting('request.headers', TRUE), '')::JSON;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;
  IF v_headers IS NULL THEN RETURN 'unknown'; END IF;
  RETURN COALESCE(
    NULLIF(trim(v_headers ->> 'cf-connecting-ip'), ''),
    NULLIF(trim(split_part(COALESCE(v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
    NULLIF(trim(v_headers ->> 'x-real-ip'), ''),
    'unknown'
  );
END $$;
REVOKE ALL ON FUNCTION public.request_client_ip() FROM PUBLIC;

-- Fixed-window counter. Raises 'rate_limited' once p_max hits are exceeded in the window.
-- Callable only by SECURITY DEFINER functions owned by the migration role.
CREATE OR REPLACE FUNCTION public.enforce_rate_limit(
  p_bucket TEXT, p_subject TEXT, p_max INTEGER, p_window_seconds INTEGER
)
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_window TIMESTAMPTZ := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
  v_hits   INTEGER;
BEGIN
  INSERT INTO public.rpc_rate_limits AS r (bucket, subject, window_start, hits)
  VALUES (p_bucket, COALESCE(p_subject, 'unknown'), v_window, 1)
  ON CONFLICT (bucket, subject, window_start) DO UPDATE SET hits = r.hits + 1
  RETURNING hits INTO v_hits;

  -- Opportunistic cleanup of expired windows (~1% of calls)
  IF random() < 0.01 THEN
    DELETE FROM public.rpc_rate_limits WHERE window_start < now() - INTERVAL '1 day';
  END IF;

  IF v_hits > p_max THEN
    RAISE EXCEPTION 'rate_limited: too many requests, please wait and try again'
      USING ERRCODE = 'P0001', HINT = 'rate_limited';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.enforce_rate_limit(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_rate_limit(TEXT, TEXT, INTEGER, INTEGER) TO service_role;

-- Matric/admission lookup (anon, used by login) — 120 lookups / 10 min / IP.
-- Generous enough for a campus NAT, slow enough to stop directory harvesting.
CREATE OR REPLACE FUNCTION public.lookup_student_by_matric(p_matric TEXT)
  RETURNS TABLE(email TEXT)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_clean TEXT := upper(trim(COALESCE(p_matric, '')));
BEGIN
  PERFORM public.enforce_rate_limit('lookup_student_by_matric', public.request_client_ip(), 120, 600);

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

-- ── B. Active-student helper + write policies ──────────────
CREATE OR REPLACE FUNCTION public.is_own_active_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER STABLE
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = p_student_id AND s.supabase_uid = auth.uid() AND s.status = 'active'
  );
END $$;
REVOKE ALL ON FUNCTION public.is_own_active_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_own_active_student(UUID) TO authenticated, service_role;

-- semester_registrations: read own (any status); write only when active
DROP POLICY IF EXISTS student_manage_own_regs  ON public.semester_registrations;
DROP POLICY IF EXISTS student_read_own_regs    ON public.semester_registrations;
DROP POLICY IF EXISTS student_insert_own_regs  ON public.semester_registrations;
DROP POLICY IF EXISTS student_update_own_regs  ON public.semester_registrations;
DROP POLICY IF EXISTS student_delete_own_regs  ON public.semester_registrations;
CREATE POLICY student_read_own_regs   ON public.semester_registrations FOR SELECT USING (public.is_own_student(student_id));
CREATE POLICY student_insert_own_regs ON public.semester_registrations FOR INSERT WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_update_own_regs ON public.semester_registrations FOR UPDATE USING (public.is_own_active_student(student_id)) WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_delete_own_regs ON public.semester_registrations FOR DELETE USING (public.is_own_active_student(student_id));

-- course_edit_requests
DROP POLICY IF EXISTS student_manage_own_edit_requests ON public.course_edit_requests;
DROP POLICY IF EXISTS student_read_own_edit_requests   ON public.course_edit_requests;
DROP POLICY IF EXISTS student_insert_own_edit_requests ON public.course_edit_requests;
DROP POLICY IF EXISTS student_update_own_edit_requests ON public.course_edit_requests;
DROP POLICY IF EXISTS student_delete_own_edit_requests ON public.course_edit_requests;
CREATE POLICY student_read_own_edit_requests   ON public.course_edit_requests FOR SELECT USING (public.is_own_student(student_id));
CREATE POLICY student_insert_own_edit_requests ON public.course_edit_requests FOR INSERT WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_update_own_edit_requests ON public.course_edit_requests FOR UPDATE USING (public.is_own_active_student(student_id)) WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_delete_own_edit_requests ON public.course_edit_requests FOR DELETE USING (public.is_own_active_student(student_id));

-- social_posts
DROP POLICY IF EXISTS student_write_post      ON public.social_posts;
DROP POLICY IF EXISTS student_update_own_post ON public.social_posts;
DROP POLICY IF EXISTS student_delete_own_post ON public.social_posts;
CREATE POLICY student_write_post      ON public.social_posts FOR INSERT WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_update_own_post ON public.social_posts FOR UPDATE USING (public.is_own_active_student(student_id)) WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_delete_own_post ON public.social_posts FOR DELETE USING (public.is_own_student(student_id));

-- post_likes / post_comments: keep own-row reads, active-only writes
DROP POLICY IF EXISTS auth_manage_likes        ON public.post_likes;
DROP POLICY IF EXISTS student_read_own_likes   ON public.post_likes;
DROP POLICY IF EXISTS student_insert_own_like  ON public.post_likes;
DROP POLICY IF EXISTS student_delete_own_like  ON public.post_likes;
CREATE POLICY student_read_own_likes  ON public.post_likes FOR SELECT USING (public.is_own_student(student_id));
CREATE POLICY student_insert_own_like ON public.post_likes FOR INSERT WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_delete_own_like ON public.post_likes FOR DELETE USING (public.is_own_student(student_id));

DROP POLICY IF EXISTS auth_manage_comments        ON public.post_comments;
DROP POLICY IF EXISTS student_read_own_comments   ON public.post_comments;
DROP POLICY IF EXISTS student_insert_own_comment  ON public.post_comments;
DROP POLICY IF EXISTS student_update_own_comment  ON public.post_comments;
DROP POLICY IF EXISTS student_delete_own_comment  ON public.post_comments;
CREATE POLICY student_read_own_comments  ON public.post_comments FOR SELECT USING (public.is_own_student(student_id));
CREATE POLICY student_insert_own_comment ON public.post_comments FOR INSERT WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_update_own_comment ON public.post_comments FOR UPDATE USING (public.is_own_active_student(student_id)) WITH CHECK (public.is_own_active_student(student_id));
CREATE POLICY student_delete_own_comment ON public.post_comments FOR DELETE USING (public.is_own_student(student_id));

-- chat_messages insert: student senders must be active
DROP POLICY IF EXISTS auth_insert_own_chat_message ON public.chat_messages;
CREATE POLICY auth_insert_own_chat_message ON public.chat_messages
  FOR INSERT
  WITH CHECK (
    (
      public.is_own_active_student(sender_id)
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

-- ── C. Elections: RPC-only voting ──────────────────────────
DROP POLICY IF EXISTS student_cast_vote ON public.election_votes;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE INSERT, UPDATE, DELETE ON public.election_votes FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE INSERT, UPDATE, DELETE ON public.election_votes FROM anon;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.cast_election_vote(p_election_id UUID, p_candidate_id UUID)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid       UUID := auth.uid();
  v_student   RECORD;
  v_election  RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT s.id, s.department_id INTO v_student
  FROM public.students s
  WHERE s.supabase_uid = v_uid AND s.status = 'active'
  LIMIT 1;
  IF v_student.id IS NULL THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'not_eligible', 'message', 'Only active students can vote.');
  END IF;

  SELECT e.id, e.status, e.start_date, e.end_date, e.scope, e.department_id INTO v_election
  FROM public.elections e WHERE e.id = p_election_id;
  IF v_election.id IS NULL OR v_election.status <> 'active'
     OR now() < v_election.start_date OR now() > v_election.end_date THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'election_closed', 'message', 'This election is not open for voting.');
  END IF;

  IF v_election.scope = 'departmental'
     AND v_election.department_id IS NOT NULL
     AND v_student.department_id IS DISTINCT FROM v_election.department_id THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'not_eligible', 'message', 'You are not eligible to vote in this departmental election.');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.election_candidates c
    WHERE c.id = p_candidate_id AND c.election_id = p_election_id AND c.nomination_status = 'approved'
  ) THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'invalid_candidate', 'message', 'Candidate is not on this ballot.');
  END IF;

  BEGIN
    INSERT INTO public.election_votes (election_id, candidate_id, voter_id)
    VALUES (p_election_id, p_candidate_id, v_student.id);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'already_voted', 'message', 'You have already voted in this election.');
  END;

  RETURN jsonb_build_object('success', TRUE, 'message', 'Vote cast successfully.');
END $$;
REVOKE ALL ON FUNCTION public.cast_election_vote(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cast_election_vote(UUID, UUID) TO authenticated, service_role;

-- ── D. QR attendance codes ─────────────────────────────────
DROP POLICY IF EXISTS student_read_active_qr ON public.qr_codes;

-- Resolve a lecturer-displayed short code (first 6 hex chars of the QR id) to the
-- scan payload. Only for active students registered on that course; 20 tries / 10 min.
CREATE OR REPLACE FUNCTION public.resolve_attendance_code(p_code TEXT)
  RETURNS TABLE(qr_id UUID, course_id UUID, class_date DATE)
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_student UUID;
  v_code    TEXT := lower(regexp_replace(COALESCE(p_code, ''), '[^0-9A-Fa-f]', '', 'g'));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  PERFORM public.enforce_rate_limit('resolve_attendance_code', v_uid::TEXT, 20, 600);

  IF length(v_code) <> 6 THEN RETURN; END IF;

  SELECT s.id INTO v_student FROM public.students s
  WHERE s.supabase_uid = v_uid AND s.status = 'active' LIMIT 1;
  IF v_student IS NULL THEN RETURN; END IF;

  RETURN QUERY
  SELECT q.id, q.course_id, q.class_date
  FROM public.qr_codes q
  WHERE q.is_active = TRUE
    AND q.expires_at > now()
    AND left(replace(q.id::TEXT, '-', ''), 6) = v_code
    AND EXISTS (
      SELECT 1 FROM public.semester_registrations sr
      WHERE sr.student_id = v_student AND sr.course_id = q.course_id AND sr.status = 'registered'
    )
  ORDER BY q.created_at DESC
  LIMIT 1;
END $$;
REVOKE ALL ON FUNCTION public.resolve_attendance_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_attendance_code(TEXT) TO authenticated, service_role;

-- ── E. chat_messages: receivers may only toggle is_read ────
CREATE OR REPLACE FUNCTION public.guard_chat_message_update()
  RETURNS TRIGGER LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE) THEN
    RETURN NEW;
  END IF;
  IF NEW.sender_id   IS DISTINCT FROM OLD.sender_id
     OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id
     OR NEW.course_id   IS DISTINCT FROM OLD.course_id
     OR NEW.message     IS DISTINCT FROM OLD.message
     OR NEW.created_at  IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Only the read status of a chat message can be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_chat_message_update ON public.chat_messages;
CREATE TRIGGER trg_guard_chat_message_update
  BEFORE UPDATE ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_chat_message_update();

-- ── F. Storage ownership ───────────────────────────────────
-- Avatar paths used by the app: profiles/{admins|lecturers|students}/{slug}/{record_id}.jpg
CREATE OR REPLACE FUNCTION public.can_write_avatar_object(p_name TEXT)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER STABLE
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid   UUID   := auth.uid();
  v_parts TEXT[] := string_to_array(COALESCE(p_name, ''), '/');
  v_id    TEXT;
BEGIN
  IF v_uid IS NULL THEN RETURN FALSE; END IF;
  -- Active institution admins may manage any avatar (moderation / bulk photo upload)
  IF EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE) THEN
    RETURN TRUE;
  END IF;
  IF array_length(v_parts, 1) IS DISTINCT FROM 4 OR v_parts[1] <> 'profiles' THEN RETURN FALSE; END IF;
  v_id := split_part(v_parts[4], '.', 1);
  RETURN CASE v_parts[2]
    WHEN 'lecturers' THEN EXISTS (SELECT 1 FROM public.lecturers l WHERE l.id::TEXT = v_id AND l.supabase_uid = v_uid AND l.is_active = TRUE)
    WHEN 'students'  THEN EXISTS (SELECT 1 FROM public.students  s WHERE s.id::TEXT = v_id AND s.supabase_uid = v_uid)
    ELSE FALSE
  END;
END $$;
REVOKE ALL ON FUNCTION public.can_write_avatar_object(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_write_avatar_object(TEXT) TO authenticated, service_role;

-- Handout path: handouts/{slug}/{course_id}/{file}
CREATE OR REPLACE FUNCTION public.can_write_course_material_object(p_name TEXT)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER STABLE
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid   UUID   := auth.uid();
  v_parts TEXT[] := string_to_array(COALESCE(p_name, ''), '/');
BEGIN
  IF v_uid IS NULL THEN RETURN FALSE; END IF;
  IF EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE) THEN
    RETURN TRUE;
  END IF;
  IF COALESCE(array_length(v_parts, 1), 0) < 4 OR v_parts[1] <> 'handouts' THEN RETURN FALSE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.courses c
    JOIN public.lecturers l ON l.id = c.lecturer_id
    WHERE c.id::TEXT = v_parts[3] AND l.supabase_uid = v_uid AND l.is_active = TRUE
  );
END $$;
REVOKE ALL ON FUNCTION public.can_write_course_material_object(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_write_course_material_object(TEXT) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "auth_upload_avatars"              ON storage.objects;
    DROP POLICY IF EXISTS "auth_update_avatars"              ON storage.objects;
    DROP POLICY IF EXISTS "auth_delete_own_avatars"          ON storage.objects;
    DROP POLICY IF EXISTS "lecturer_manage_course_materials" ON storage.objects;

    CREATE POLICY "auth_upload_avatars" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id IN ('avatars', 'profile-photos') AND public.can_write_avatar_object(name));

    CREATE POLICY "auth_update_avatars" ON storage.objects
      FOR UPDATE TO authenticated
      USING      (bucket_id IN ('avatars', 'profile-photos') AND public.can_write_avatar_object(name))
      WITH CHECK (bucket_id IN ('avatars', 'profile-photos') AND public.can_write_avatar_object(name));

    CREATE POLICY "auth_delete_own_avatars" ON storage.objects
      FOR DELETE TO authenticated
      USING (bucket_id IN ('avatars', 'profile-photos') AND public.can_write_avatar_object(name));

    -- Handout path: handouts/{slug}/{course_id}/{file}
    CREATE POLICY "lecturer_manage_course_materials" ON storage.objects
      FOR ALL TO authenticated
      USING      (bucket_id = 'course-materials' AND public.can_write_course_material_object(name))
      WITH CHECK (bucket_id = 'course-materials' AND public.can_write_course_material_object(name));
  END IF;
END $$;

COMMIT;
