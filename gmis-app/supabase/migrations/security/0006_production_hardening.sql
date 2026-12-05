-- GMIS production hardening follow-up.
-- This migration keeps fresh tenant provisioning aligned with the security
-- baseline and closes the post-auth student signup orphan path.

CREATE OR REPLACE FUNCTION public.cleanup_unlinked_student_signup(
  p_supabase_uid UUID,
  p_email TEXT
)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_deleted BOOLEAN := FALSE;
BEGIN
  IF p_supabase_uid IS NULL OR lower(trim(COALESCE(p_email, ''))) = '' THEN
    RETURN FALSE;
  END IF;

  IF auth.uid() IS NOT NULL AND auth.uid() <> p_supabase_uid THEN
    RAISE EXCEPTION 'Unauthorized cleanup request' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.students WHERE supabase_uid = p_supabase_uid) THEN
    RETURN FALSE;
  END IF;

  DELETE FROM auth.users
  WHERE id = p_supabase_uid
    AND lower(email) = lower(trim(p_email))
    AND created_at > NOW() - INTERVAL '10 minutes';
  v_deleted := FOUND;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_unlinked_student_signup(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_unlinked_student_signup(UUID, TEXT) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS student_cast_vote ON public.election_votes;
DO $$
BEGIN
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
  v_uid UUID := auth.uid();
  v_student RECORD;
  v_election RECORD;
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
