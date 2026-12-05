/* GMIS 0017 — authenticated signup cleanup only. */
BEGIN;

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
  IF auth.uid() IS NULL OR auth.uid() <> p_supabase_uid THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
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

REVOKE ALL ON FUNCTION public.cleanup_unlinked_student_signup(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_unlinked_student_signup(UUID, TEXT) TO authenticated, service_role;

COMMIT;
