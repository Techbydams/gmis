/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0010 — Phase 5: multi-guardian portal, safety profiles, age-safe rules
-- Applies after 0009. Idempotent and additive.
--
--  * guardians + student_guardians (M:N, 5 permission flags, primary /
--    emergency / pickup) + single-use hashed verification tokens.
--  * Legacy students.parent_supabase_uid keeps working (full permissions)
--    and is backfilled as a verified primary guardian link.
--  * Ward access helpers become permission-aware:
--      is_ward_student(id)             → academics
--      is_ward_student_with(id, perm)  → academics|attendance|fees|payments|messages
--    Every function that checked parent_supabase_uid directly is rewritten
--    to go through these helpers.
--  * student_safety_profiles: medical/allergy/emergency data, readable only by
--    active admins, the homeroom teacher, and verified primary/emergency guardians.
--  * guardian_teacher_messages (rate limited).
--  * Learners in early_childhood / child stages cannot read or write the social
--    feed or elections (RESTRICTIVE RLS + insert triggers for definer RPCs).
-- ============================================================

BEGIN;

-- ── Tables ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.guardians (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_uid UUID UNIQUE,
  full_name    VARCHAR(160) NOT NULL,
  email        VARCHAR(255),
  phone        VARCHAR(40),
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS guardians_email_uq ON public.guardians (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.student_guardians (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id           UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  guardian_id          UUID NOT NULL REFERENCES public.guardians(id) ON DELETE CASCADE,
  relationship         VARCHAR(40) NOT NULL DEFAULT 'guardian',
  is_primary           BOOLEAN NOT NULL DEFAULT FALSE,
  is_emergency_contact BOOLEAN NOT NULL DEFAULT FALSE,
  pickup_authorized    BOOLEAN NOT NULL DEFAULT FALSE,
  can_view_academics   BOOLEAN NOT NULL DEFAULT TRUE,
  can_view_attendance  BOOLEAN NOT NULL DEFAULT TRUE,
  can_view_fees        BOOLEAN NOT NULL DEFAULT TRUE,
  can_make_payments    BOOLEAN NOT NULL DEFAULT FALSE,
  can_message_teachers BOOLEAN NOT NULL DEFAULT TRUE,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  verified_at          TIMESTAMPTZ,
  created_by           UUID,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, guardian_id)
);
CREATE INDEX IF NOT EXISTS student_guardians_guardian_idx ON public.student_guardians (guardian_id);

CREATE TABLE IF NOT EXISTS public.guardian_verification_tokens (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_guardian_id UUID NOT NULL REFERENCES public.student_guardians(id) ON DELETE CASCADE,
  token_hash          CHAR(64) NOT NULL UNIQUE,
  expires_at          TIMESTAMPTZ NOT NULL,
  consumed_at         TIMESTAMPTZ,
  consumed_by         UUID,
  created_by          UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.student_safety_profiles (
  student_id         UUID PRIMARY KEY REFERENCES public.students(id) ON DELETE CASCADE,
  medical_notes      TEXT,
  allergies          TEXT,
  blood_group        VARCHAR(8),
  emergency_contacts JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by         UUID,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT safety_contacts_is_array CHECK (jsonb_typeof(emergency_contacts) = 'array')
);

CREATE TABLE IF NOT EXISTS public.guardian_teacher_messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE CASCADE,
  lecturer_id UUID NOT NULL REFERENCES public.lecturers(id) ON DELETE CASCADE,
  sender_role VARCHAR(10) NOT NULL CHECK (sender_role IN ('guardian', 'teacher')),
  body        TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS gtm_thread_idx ON public.guardian_teacher_messages (student_id, guardian_id, lecturer_id, created_at);

-- ── Helpers ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.current_guardian_id()
  RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT g.id FROM public.guardians g WHERE g.supabase_uid = auth.uid() AND g.is_active LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.current_guardian_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_guardian_id() TO authenticated, service_role;

-- perm: academics | attendance | fees | payments | messages | any
CREATE OR REPLACE FUNCTION public.is_ward_student_with(p_student_id UUID, p_perm TEXT)
  RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_student_id IS NULL THEN RETURN FALSE; END IF;
  IF EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND s.parent_supabase_uid = auth.uid()) THEN
    RETURN TRUE;  -- legacy single-parent link keeps full access
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.student_guardians sg
    JOIN public.guardians g ON g.id = sg.guardian_id
    WHERE sg.student_id = p_student_id AND g.supabase_uid = auth.uid()
      AND g.is_active AND sg.is_active AND sg.verified_at IS NOT NULL
      AND CASE p_perm
            WHEN 'academics'  THEN sg.can_view_academics
            WHEN 'attendance' THEN sg.can_view_attendance
            WHEN 'fees'       THEN sg.can_view_fees
            WHEN 'payments'   THEN sg.can_make_payments
            WHEN 'messages'   THEN sg.can_message_teachers
            WHEN 'any'        THEN TRUE
            ELSE FALSE
          END
  );
END $$;
REVOKE ALL ON FUNCTION public.is_ward_student_with(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_ward_student_with(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_ward_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  RETURN public.is_ward_student_with(p_student_id, 'academics');
END $$;
REVOKE ALL ON FUNCTION public.is_ward_student(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_ward_student(UUID) TO authenticated, service_role;

-- Does this teacher teach this learner (course, homeroom or class allocation)?
CREATE OR REPLACE FUNCTION public.teacher_linked_to_student(p_lecturer_id UUID, p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
      SELECT 1 FROM public.semester_registrations sr JOIN public.courses c ON c.id = sr.course_id
      WHERE sr.student_id = p_student_id AND c.lecturer_id = p_lecturer_id)
    OR EXISTS (
      SELECT 1 FROM public.students s JOIN public.class_sections cs ON cs.id = s.class_section_id
      WHERE s.id = p_student_id AND cs.homeroom_teacher_id = p_lecturer_id)
    OR EXISTS (
      SELECT 1 FROM public.students s JOIN public.teaching_allocations ta ON ta.class_section_id = s.class_section_id
      WHERE s.id = p_student_id AND ta.lecturer_id = p_lecturer_id AND ta.is_active);
$$;
REVOKE ALL ON FUNCTION public.teacher_linked_to_student(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teacher_linked_to_student(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_read_safety_profile(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_active_admin()
    OR EXISTS (SELECT 1 FROM public.students s JOIN public.class_sections cs ON cs.id = s.class_section_id
               JOIN public.lecturers l ON l.id = cs.homeroom_teacher_id
               WHERE s.id = p_student_id AND l.supabase_uid = auth.uid() AND l.is_active)
    OR EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND s.parent_supabase_uid = auth.uid())
    OR EXISTS (SELECT 1 FROM public.student_guardians sg JOIN public.guardians g ON g.id = sg.guardian_id
               WHERE sg.student_id = p_student_id AND g.supabase_uid = auth.uid() AND g.is_active
                 AND sg.is_active AND sg.verified_at IS NOT NULL
                 AND (sg.is_primary OR sg.is_emergency_contact))
  );
$$;
REVOKE ALL ON FUNCTION public.can_read_safety_profile(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_safety_profile(UUID) TO authenticated, service_role;

-- Signed-in learner whose stage is early_childhood or child.
CREATE OR REPLACE FUNCTION public.caller_is_minor_student()
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students s JOIN public.education_stages es ON es.id = s.stage_id
    WHERE s.supabase_uid = auth.uid() AND es.age_tier IN ('early_childhood', 'child'));
$$;
REVOKE ALL ON FUNCTION public.caller_is_minor_student() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.caller_is_minor_student() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_is_minor(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students s JOIN public.education_stages es ON es.id = s.stage_id
    WHERE s.id = p_student_id AND es.age_tier IN ('early_childhood', 'child'));
$$;
REVOKE ALL ON FUNCTION public.student_is_minor(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_is_minor(UUID) TO service_role;

-- ── Route every legacy parent check through the helpers ─────
DO $$
DECLARE r RECORD; d TEXT;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname NOT IN ('is_ward_student', 'is_ward_student_with', 'can_read_safety_profile', 'get_my_wards')
      AND (p.prosrc LIKE '%s.parent_supabase_uid = auth.uid()%' OR p.prosrc LIKE '%s.parent_supabase_uid = v_uid%')
  LOOP
    d := pg_get_functiondef(r.fn);
    IF r.proname = 'initiate_student_payment' THEN
      d := replace(d, 's.parent_supabase_uid = v_uid', 'public.is_ward_student_with(s.id, ''payments'')');
    ELSE
      d := replace(d, 's.parent_supabase_uid = v_uid', 'public.is_ward_student(s.id)');
    END IF;
    d := replace(d, 's.parent_supabase_uid = auth.uid()', 'public.is_ward_student(s.id)');
    EXECUTE d;
  END LOOP;
END $$;

-- ── Backfill legacy parents as verified primary guardians ────
INSERT INTO public.guardians (supabase_uid, full_name, email)
SELECT DISTINCT ON (s.parent_supabase_uid) s.parent_supabase_uid, 'Parent / Guardian', NULLIF(lower(trim(s.parent_email)), '')
FROM public.students s
WHERE s.parent_supabase_uid IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.guardians g WHERE g.supabase_uid = s.parent_supabase_uid)
  AND NOT EXISTS (SELECT 1 FROM public.guardians g WHERE s.parent_email IS NOT NULL AND lower(g.email) = lower(trim(s.parent_email)))
ORDER BY s.parent_supabase_uid, s.created_at;

INSERT INTO public.student_guardians (student_id, guardian_id, relationship, is_primary, is_emergency_contact,
                                      can_make_payments, verified_at)
SELECT s.id, g.id, 'parent', TRUE, TRUE, TRUE, NOW()
FROM public.students s JOIN public.guardians g ON g.supabase_uid = s.parent_supabase_uid
WHERE s.parent_supabase_uid IS NOT NULL
ON CONFLICT (student_id, guardian_id) DO NOTHING;

-- ── RLS ──────────────────────────────────────────────────────
ALTER TABLE public.guardians                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_guardians            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_safety_profiles      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_teacher_messages    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.guardians, public.student_guardians, public.guardian_verification_tokens,
              public.student_safety_profiles, public.guardian_teacher_messages FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.guardians, public.student_guardians, public.student_safety_profiles TO authenticated;
GRANT SELECT ON public.guardian_verification_tokens TO authenticated;
GRANT SELECT, INSERT ON public.guardian_teacher_messages TO authenticated;

DROP POLICY IF EXISTS guardians_read ON public.guardians;
CREATE POLICY guardians_read ON public.guardians FOR SELECT TO authenticated USING (
  public.is_active_admin() OR supabase_uid = auth.uid()
  OR EXISTS (SELECT 1 FROM public.student_guardians sg
             WHERE sg.guardian_id = guardians.id AND sg.is_active
               AND public.teacher_linked_to_student(public.current_lecturer_id(), sg.student_id)));
DROP POLICY IF EXISTS guardians_admin_write ON public.guardians;
CREATE POLICY guardians_admin_write ON public.guardians FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS student_guardians_read ON public.student_guardians;
CREATE POLICY student_guardians_read ON public.student_guardians FOR SELECT TO authenticated USING (
  public.is_active_admin() OR guardian_id = public.current_guardian_id()
  OR (is_active AND public.teacher_linked_to_student(public.current_lecturer_id(), student_id)));
DROP POLICY IF EXISTS student_guardians_admin_write ON public.student_guardians;
CREATE POLICY student_guardians_admin_write ON public.student_guardians FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS guardian_tokens_admin_read ON public.guardian_verification_tokens;
CREATE POLICY guardian_tokens_admin_read ON public.guardian_verification_tokens FOR SELECT TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS safety_profiles_read ON public.student_safety_profiles;
CREATE POLICY safety_profiles_read ON public.student_safety_profiles FOR SELECT TO authenticated
  USING (public.can_read_safety_profile(student_id));
DROP POLICY IF EXISTS safety_profiles_admin_write ON public.student_safety_profiles;
CREATE POLICY safety_profiles_admin_write ON public.student_safety_profiles FOR ALL TO authenticated
  USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS gtm_read ON public.guardian_teacher_messages;
CREATE POLICY gtm_read ON public.guardian_teacher_messages FOR SELECT TO authenticated USING (
  public.is_active_admin()
  OR (guardian_id = public.current_guardian_id() AND public.is_ward_student_with(student_id, 'messages'))
  OR lecturer_id = public.current_lecturer_id());
DROP POLICY IF EXISTS gtm_guardian_send ON public.guardian_teacher_messages;
CREATE POLICY gtm_guardian_send ON public.guardian_teacher_messages FOR INSERT TO authenticated WITH CHECK (
  sender_role = 'guardian' AND read_at IS NULL
  AND guardian_id = public.current_guardian_id()
  AND public.is_ward_student_with(student_id, 'messages')
  AND public.teacher_linked_to_student(lecturer_id, student_id));
DROP POLICY IF EXISTS gtm_teacher_send ON public.guardian_teacher_messages;
CREATE POLICY gtm_teacher_send ON public.guardian_teacher_messages FOR INSERT TO authenticated WITH CHECK (
  sender_role = 'teacher' AND read_at IS NULL
  AND lecturer_id = public.current_lecturer_id()
  AND public.teacher_linked_to_student(lecturer_id, student_id)
  AND EXISTS (SELECT 1 FROM public.student_guardians sg
              WHERE sg.student_id = guardian_teacher_messages.student_id
                AND sg.guardian_id = guardian_teacher_messages.guardian_id
                AND sg.is_active AND sg.verified_at IS NOT NULL AND sg.can_message_teachers));

CREATE OR REPLACE FUNCTION public.gtm_rate_limit()
  RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    PERFORM public.enforce_rate_limit('guardian_teacher_message', auth.uid()::TEXT, 40, 3600);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.gtm_rate_limit() FROM PUBLIC;
DROP TRIGGER IF EXISTS gtm_rate_limit ON public.guardian_teacher_messages;
CREATE TRIGGER gtm_rate_limit BEFORE INSERT ON public.guardian_teacher_messages
  FOR EACH ROW EXECUTE FUNCTION public.gtm_rate_limit();

-- Guardians read their wards' student rows; permission-aware attendance & fees.
DROP POLICY IF EXISTS guardian_read_ward_students ON public.students;
CREATE POLICY guardian_read_ward_students ON public.students FOR SELECT TO authenticated
  USING (public.is_ward_student_with(id, 'any'));

DROP POLICY IF EXISTS parent_read_own_ward_attendance ON public.attendance_records;
CREATE POLICY parent_read_own_ward_attendance ON public.attendance_records FOR SELECT TO authenticated
  USING (public.is_ward_student_with(student_id, 'attendance'));
DROP POLICY IF EXISTS parent_read_own_ward_payments ON public.student_payments;
CREATE POLICY parent_read_own_ward_payments ON public.student_payments FOR SELECT TO authenticated
  USING (public.is_ward_student_with(student_id, 'fees'));

-- ── Age-safe social feed & elections ─────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['social_posts', 'post_likes', 'post_comments', 'elections', 'election_candidates', 'election_votes'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS age_safe_block_minors ON public.%I', t);
      EXECUTE format('CREATE POLICY age_safe_block_minors ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
                      USING (NOT public.caller_is_minor_student()) WITH CHECK (NOT public.caller_is_minor_student())', t);
    END IF;
  END LOOP;
END $$;

-- Definer RPCs bypass RLS, so block minors at insert time too.
CREATE OR REPLACE FUNCTION public.block_minor_participation()
  RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_student UUID := COALESCE(to_jsonb(NEW)->>'voter_id', to_jsonb(NEW)->>'student_id')::UUID;
BEGIN
  IF public.student_is_minor(v_student) THEN
    RAISE EXCEPTION 'age_restricted: not available for this learner' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.block_minor_participation() FROM PUBLIC;
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['social_posts', 'post_comments', 'election_votes'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS block_minor_participation ON public.%I', t);
      EXECUTE format('CREATE TRIGGER block_minor_participation BEFORE INSERT ON public.%I
                      FOR EACH ROW EXECUTE FUNCTION public.block_minor_participation()', t);
    END IF;
  END LOOP;
END $$;

-- ── RPCs ─────────────────────────────────────────────────────
-- Admin: link a guardian to a learner and issue a single-use code (shown once).
CREATE OR REPLACE FUNCTION public.create_guardian_link(
  p_student_id UUID, p_full_name TEXT, p_email TEXT DEFAULT NULL, p_phone TEXT DEFAULT NULL,
  p_relationship TEXT DEFAULT 'guardian', p_flags JSONB DEFAULT '{}'::jsonb
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_email TEXT := NULLIF(lower(trim(COALESCE(p_email, ''))), '');
  v_gid UUID; v_link UUID; v_token TEXT;
BEGIN
  IF NOT public.is_active_admin() THEN RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501'; END IF;
  IF NULLIF(trim(COALESCE(p_full_name, '')), '') IS NULL THEN RAISE EXCEPTION 'Guardian name is required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id) THEN RAISE EXCEPTION 'Learner not found'; END IF;

  IF v_email IS NOT NULL THEN SELECT id INTO v_gid FROM public.guardians WHERE lower(email) = v_email; END IF;
  IF v_gid IS NULL THEN
    INSERT INTO public.guardians (full_name, email, phone)
    VALUES (trim(p_full_name), v_email, NULLIF(trim(COALESCE(p_phone, '')), '')) RETURNING id INTO v_gid;
  END IF;

  INSERT INTO public.student_guardians AS sg (student_id, guardian_id, relationship, is_primary, is_emergency_contact,
    pickup_authorized, can_view_academics, can_view_attendance, can_view_fees, can_make_payments, can_message_teachers, created_by)
  VALUES (p_student_id, v_gid, COALESCE(NULLIF(trim(p_relationship), ''), 'guardian'),
    COALESCE((p_flags->>'is_primary')::BOOLEAN, FALSE), COALESCE((p_flags->>'is_emergency_contact')::BOOLEAN, FALSE),
    COALESCE((p_flags->>'pickup_authorized')::BOOLEAN, FALSE), COALESCE((p_flags->>'can_view_academics')::BOOLEAN, TRUE),
    COALESCE((p_flags->>'can_view_attendance')::BOOLEAN, TRUE), COALESCE((p_flags->>'can_view_fees')::BOOLEAN, TRUE),
    COALESCE((p_flags->>'can_make_payments')::BOOLEAN, FALSE), COALESCE((p_flags->>'can_message_teachers')::BOOLEAN, TRUE),
    auth.uid())
  ON CONFLICT (student_id, guardian_id) DO UPDATE SET is_active = TRUE, updated_at = NOW()
  RETURNING sg.id INTO v_link;

  v_token := upper(substr(replace(gen_random_uuid()::TEXT, '-', '') || replace(gen_random_uuid()::TEXT, '-', ''), 1, 24));
  UPDATE public.guardian_verification_tokens SET expires_at = NOW()
   WHERE student_guardian_id = v_link AND consumed_at IS NULL AND expires_at > NOW();
  INSERT INTO public.guardian_verification_tokens (student_guardian_id, token_hash, expires_at, created_by)
  VALUES (v_link, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), NOW() + INTERVAL '14 days', auth.uid());

  RETURN jsonb_build_object('link_id', v_link, 'guardian_id', v_gid, 'code', v_token,
                            'expires_at', NOW() + INTERVAL '14 days');
END $$;
REVOKE ALL ON FUNCTION public.create_guardian_link(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_guardian_link(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

-- Signed-in guardian (confirmed email) redeems a code.
CREATE OR REPLACE FUNCTION public.claim_guardian_with_token(p_token TEXT)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_confirmed TIMESTAMPTZ;
  v_tok RECORD; v_link RECORD; v_existing UUID; v_name TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  PERFORM public.enforce_rate_limit('claim_guardian', v_uid::TEXT, 10, 3600);
  SELECT u.email_confirmed_at INTO v_confirmed FROM auth.users u WHERE u.id = v_uid;
  IF v_confirmed IS NULL THEN RAISE EXCEPTION 'Confirm your email address first' USING ERRCODE = '42501'; END IF;

  SELECT t.* INTO v_tok FROM public.guardian_verification_tokens t
   WHERE t.token_hash = encode(sha256(convert_to(upper(trim(COALESCE(p_token, ''))), 'UTF8')), 'hex')
     AND t.consumed_at IS NULL AND t.expires_at > NOW()
   FOR UPDATE;
  IF v_tok.id IS NULL THEN RAISE EXCEPTION 'invalid_or_expired_code' USING ERRCODE = 'P0002'; END IF;

  SELECT sg.*, g.supabase_uid AS g_uid INTO v_link FROM public.student_guardians sg
    JOIN public.guardians g ON g.id = sg.guardian_id WHERE sg.id = v_tok.student_guardian_id FOR UPDATE OF sg;

  IF v_link.g_uid IS NOT NULL AND v_link.g_uid <> v_uid THEN
    RAISE EXCEPTION 'This code belongs to another account' USING ERRCODE = '42501';
  END IF;
  IF v_link.g_uid IS NULL THEN
    SELECT id INTO v_existing FROM public.guardians WHERE supabase_uid = v_uid;
    IF v_existing IS NULL THEN
      UPDATE public.guardians SET supabase_uid = v_uid, updated_at = NOW() WHERE id = v_link.guardian_id;
    ELSIF NOT EXISTS (SELECT 1 FROM public.student_guardians WHERE student_id = v_link.student_id AND guardian_id = v_existing) THEN
      UPDATE public.student_guardians SET guardian_id = v_existing, updated_at = NOW() WHERE id = v_link.id;
    ELSE
      UPDATE public.student_guardians SET is_active = FALSE, updated_at = NOW() WHERE id = v_link.id;
      UPDATE public.student_guardians SET is_active = TRUE, verified_at = COALESCE(verified_at, NOW()), updated_at = NOW()
       WHERE student_id = v_link.student_id AND guardian_id = v_existing;
    END IF;
  END IF;

  UPDATE public.student_guardians SET verified_at = COALESCE(verified_at, NOW()), updated_at = NOW()
   WHERE id = v_link.id AND is_active;
  UPDATE public.guardian_verification_tokens SET consumed_at = NOW(), consumed_by = v_uid WHERE id = v_tok.id;

  SELECT trim(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) INTO v_name FROM public.students WHERE id = v_link.student_id;
  RETURN jsonb_build_object('student_id', v_link.student_id, 'student_name', v_name);
END $$;
REVOKE ALL ON FUNCTION public.claim_guardian_with_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_guardian_with_token(TEXT) TO authenticated;

-- Wards of the signed-in guardian (new links + legacy parent link), with permissions.
CREATE OR REPLACE FUNCTION public.get_my_wards()
  RETURNS TABLE (
    student_id UUID, first_name TEXT, last_name TEXT, matric_number TEXT, level TEXT, status TEXT,
    relationship TEXT, is_primary BOOLEAN, age_tier TEXT,
    can_view_academics BOOLEAN, can_view_attendance BOOLEAN, can_view_fees BOOLEAN,
    can_make_payments BOOLEAN, can_message_teachers BOOLEAN)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH links AS (
    SELECT sg.student_id, sg.relationship, sg.is_primary, sg.can_view_academics, sg.can_view_attendance,
           sg.can_view_fees, sg.can_make_payments, sg.can_message_teachers
    FROM public.student_guardians sg JOIN public.guardians g ON g.id = sg.guardian_id
    WHERE g.supabase_uid = auth.uid() AND g.is_active AND sg.is_active AND sg.verified_at IS NOT NULL
    UNION ALL
    SELECT s.id, 'parent', TRUE, TRUE, TRUE, TRUE, TRUE, TRUE
    FROM public.students s
    WHERE s.parent_supabase_uid = auth.uid()
      AND NOT EXISTS (SELECT 1 FROM public.student_guardians sg JOIN public.guardians g ON g.id = sg.guardian_id
                      WHERE sg.student_id = s.id AND g.supabase_uid = auth.uid() AND sg.is_active AND sg.verified_at IS NOT NULL)
  )
  SELECT s.id, s.first_name::TEXT, s.last_name::TEXT, s.matric_number::TEXT, s.level::TEXT, s.status::TEXT,
         l.relationship::TEXT, l.is_primary, COALESCE(es.age_tier, 'adult')::TEXT,
         l.can_view_academics, l.can_view_attendance, l.can_view_fees, l.can_make_payments, l.can_message_teachers
  FROM links l JOIN public.students s ON s.id = l.student_id
  LEFT JOIN public.education_stages es ON es.id = s.stage_id
  WHERE auth.uid() IS NOT NULL
  ORDER BY s.first_name, s.last_name;
$$;
REVOKE ALL ON FUNCTION public.get_my_wards() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_wards() TO authenticated;

-- Recipient marks a thread as read.
CREATE OR REPLACE FUNCTION public.mark_guardian_thread_read(p_student_id UUID, p_guardian_id UUID, p_lecturer_id UUID)
  RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE v_n INTEGER := 0;
BEGIN
  IF p_guardian_id = public.current_guardian_id() THEN
    UPDATE public.guardian_teacher_messages SET read_at = NOW()
     WHERE student_id = p_student_id AND guardian_id = p_guardian_id AND lecturer_id = p_lecturer_id
       AND sender_role = 'teacher' AND read_at IS NULL;
    GET DIAGNOSTICS v_n = ROW_COUNT;
  ELSIF p_lecturer_id = public.current_lecturer_id() THEN
    UPDATE public.guardian_teacher_messages SET read_at = NOW()
     WHERE student_id = p_student_id AND guardian_id = p_guardian_id AND lecturer_id = p_lecturer_id
       AND sender_role = 'guardian' AND read_at IS NULL;
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.mark_guardian_thread_read(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_guardian_thread_read(UUID, UUID, UUID) TO authenticated;

COMMIT;
