-- GMIS 0017 negative privilege and identity checks.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.cleanup_unlinked_student_signup(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION '0017 FAILED: anon can execute signup cleanup';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.cleanup_unlinked_student_signup(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION '0017 FAILED: authenticated cannot execute signup cleanup';
  END IF;
  RAISE NOTICE '0017 PASS privilege grants are restricted';
END $$;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.cleanup_unlinked_student_signup('00000000-0000-0000-0000-000000000002', 'nobody@example.test');
    RAISE EXCEPTION '0017 FAILED: mismatched authenticated identity was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE '0017 PASS mismatched identity rejected';
  END;
END $$;
ROLLBACK;
