-- ============================================================
-- GMIS — Phase 0 Structural Security Verification Script
-- Run against Staging / Clone DB after executing:
--   0001_platform_phase0_security.sql
--   0001b_estam_feature_baseline.sql  (platform only)
--   0001_tenant_phase0_security_and_parity.sql  (tenant only)
--
-- Checks:
--   1. AC-0.6(b): Every SECURITY DEFINER function in public sets a
--      restricted search_path and revokes EXECUTE from PUBLIC (OID 0).
--   2. AC-0.7(d): Secret tables are not readable by anon/authenticated.
--   3. Schema completeness (migrations, ledger, safe projection views).
--
-- NOTE: structural checks only. Behavioural RLS attack tests are in
--       tests/rls_attack_tests.sql and MUST also be executed.
-- ============================================================

-- 1. Full SECURITY DEFINER audit report.
-- PUBLIC is role OID 0; aclexplode() is the correct way to inspect an ACL
-- (has_function_privilege('public', ...) is invalid because PUBLIC is not a
-- real role and raises "role public does not exist").
SELECT
  p.proname                                   AS function_name,
  pg_get_function_identity_arguments(p.oid)   AS args,
  p.prosecdef                                 AS is_security_definer,
  p.proconfig                                 AS function_config,
  EXISTS (
    SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
    WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  )                                           AS public_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef = TRUE
ORDER BY p.proname;

-- Hard assertion: zero unsafe SECURITY DEFINER functions.
DO $$
DECLARE
  v_bad INT;
BEGIN
  SELECT COUNT(*) INTO v_bad
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef = TRUE
    AND (
      EXISTS (
        SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
        WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
      )
      OR NOT EXISTS (
        SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg LIKE 'search_path=%public%pg_catalog%'
           OR cfg IN ('search_path=pg_catalog', 'search_path="pg_catalog"')
      )
    );

  IF v_bad > 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER audit FAILED: % unsafe function(s)', v_bad;
  END IF;
  RAISE NOTICE 'SECURITY DEFINER audit PASS';
END $$;

-- 2. Required Phase 0 objects exist.
SELECT table_name, table_type
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'schema_migrations', 'platform_schema_migrations', 'course_materials',
    'payment_gateway_secrets', 'payment_verification_logs',
    'org_settings_public', 'payment_gateways_public'
  )
ORDER BY table_name;

-- 3. Secret tables must have no anon/authenticated table privileges.
SELECT relname,
       has_table_privilege('anon', c.oid, 'SELECT')         AS anon_select,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_select,
       has_table_privilege('service_role', c.oid, 'SELECT') AS svc_select
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('payment_gateway_secrets', 'payment_verification_logs');

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('payment_gateway_secrets', 'payment_verification_logs')
      AND (
        has_table_privilege('anon', c.oid, 'SELECT')
        OR has_table_privilege('authenticated', c.oid, 'SELECT')
      )
  ) THEN
    RAISE EXCEPTION 'Secret isolation FAILED: client role can read a secret table';
  END IF;
  RAISE NOTICE 'Secret table privilege audit PASS';
END $$;

-- 4. Least-privilege table & view security audit (anon writes, view invokers, overloads, helpers).
DO $$
DECLARE
  v_bad INT;
  v_cnt INT;
BEGIN
  -- 4a. anon must NEVER have UPDATE, DELETE, or TRUNCATE on any table or view in public,
  --     and neither anon nor authenticated may hold DML on public views.
  -- Query pg_class by OID (c.oid) to prevent planner pushdown resolving non-public names.
  SELECT COUNT(*) INTO v_bad
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND (
      (
        c.relkind IN ('r', 'p', 'v')
        AND (
          has_table_privilege('anon', c.oid, 'UPDATE')
          OR has_table_privilege('anon', c.oid, 'DELETE')
          OR has_table_privilege('anon', c.oid, 'TRUNCATE')
        )
      )
      OR (
        c.relkind = 'v'
        AND (
          has_table_privilege('anon', c.oid, 'INSERT')
          OR has_table_privilege('authenticated', c.oid, 'INSERT')
          OR has_table_privilege('authenticated', c.oid, 'UPDATE')
          OR has_table_privilege('authenticated', c.oid, 'DELETE')
          OR has_table_privilege('authenticated', c.oid, 'TRUNCATE')
        )
      )
    );
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'Least-privilege audit FAILED: client holds unexpected DML on % table/view(s)', v_bad;
  END IF;

  -- 4b. No non-invoker view in public except the 3 intentional non-secret projection views.
  SELECT COUNT(*) INTO v_bad
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'v'
    AND c.relname NOT IN ('org_public', 'org_settings_public', 'payment_gateways_public')
    AND NOT ('security_invoker=true' = ANY(COALESCE(c.reloptions, ARRAY[]::text[])));
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER view audit FAILED: % view(s) missing security_invoker=true', v_bad;
  END IF;

  -- 4c. If student_profiles exists (live ESTAM), verify anon cannot SELECT it & security_invoker=true.
  IF to_regclass('public.student_profiles') IS NOT NULL THEN
    IF has_table_privilege('anon', 'public.student_profiles', 'SELECT') THEN
      RAISE EXCEPTION 'student_profiles audit FAILED: anon can SELECT student_profiles';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'student_profiles'
        AND 'security_invoker=true' = ANY(COALESCE(c.reloptions, ARRAY[]::text[]))
    ) THEN
      RAISE EXCEPTION 'student_profiles audit FAILED: security_invoker=true not set';
    END IF;
  END IF;

  -- 4d. If public.rls_auto_enable() exists, it must NOT be executable by PUBLIC, anon, or authenticated.
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM aclexplode(COALESCE((SELECT proacl FROM pg_proc WHERE oid = to_regprocedure('public.rls_auto_enable()')), acldefault('f', (SELECT proowner FROM pg_proc WHERE oid = to_regprocedure('public.rls_auto_enable()'))))) a
      WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) OR has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE')
       OR has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE') THEN
      RAISE EXCEPTION 'rls_auto_enable() audit FAILED: client/PUBLIC retains EXECUTE';
    END IF;
  END IF;

  -- 4e. Platform DB specific invariants
  IF to_regclass('public.organizations') IS NOT NULL THEN
    IF has_table_privilege('anon', 'public.organizations', 'SELECT')
       OR has_table_privilege('anon', 'public.platform_admins', 'SELECT')
       OR has_table_privilege('anon', 'public.audit_logs', 'SELECT')
       OR has_table_privilege('anon', 'public.organization_documents', 'SELECT') THEN
      RAISE EXCEPTION 'Platform anon SELECT audit FAILED: anon holds direct SELECT on sensitive platform table';
    END IF;
    IF to_regprocedure('public.provision_org_features(uuid)') IS NOT NULL
       AND has_function_privilege('anon', 'public.provision_org_features(uuid)', 'EXECUTE') THEN
      RAISE EXCEPTION 'Platform RPC audit FAILED: anon retains EXECUTE on provision_org_features';
    END IF;
  END IF;

  -- 4f. Tenant DB specific invariants
  IF to_regclass('public.students') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p')
        AND has_table_privilege('anon', c.oid, 'INSERT')
    ) THEN
      RAISE EXCEPTION 'Tenant anon INSERT audit FAILED: anon has INSERT grant on tenant table';
    END IF;

    IF has_table_privilege('anon', 'public.students', 'SELECT')
       OR has_table_privilege('anon', 'public.lecturers', 'SELECT')
       OR has_table_privilege('anon', 'public.admin_users', 'SELECT')
       OR has_table_privilege('anon', 'public.results', 'SELECT')
       OR has_table_privilege('anon', 'public.student_payments', 'SELECT')
       OR has_table_privilege('anon', 'public.payment_gateways', 'SELECT')
       OR has_table_privilege('anon', 'public.org_settings', 'SELECT') THEN
      RAISE EXCEPTION 'Tenant anon SELECT audit FAILED: anon holds direct SELECT on protected tenant table';
    END IF;

    -- Zero duplicate/ambiguous calculate_gpa overloads & single-col lookup_student_by_matric
    SELECT COUNT(*) INTO v_cnt
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'calculate_gpa';
    IF v_cnt <> 1 THEN
      RAISE EXCEPTION 'calculate_gpa overload audit FAILED: expected 1 function, found %', v_cnt;
    END IF;
    IF pg_get_function_result(to_regprocedure('public.lookup_student_by_matric(text)')) <> 'TABLE(email text)' THEN
      RAISE EXCEPTION 'lookup_student_by_matric return type audit FAILED: %',
        pg_get_function_result(to_regprocedure('public.lookup_student_by_matric(text)'));
    END IF;

    -- Zero legacy permissive policies may remain in public schema
    SELECT COUNT(*) INTO v_bad
    FROM pg_policies
    WHERE schemaname = 'public'
      AND policyname IN (
        'lecturer_read_students', 'parent_read_wards', 'admin_only_payment_gateways',
        'admin_all_attendance', 'lecturer_read_all_attendance', 'parent_read_ward_attendance',
        'student_insert_own_attendance', 'parent_read_ward_payments', 'parent_read_ward_results',
        'auth_read_active_lecturers', 'auth_read_academic_calendar', 'lecturer_manage_edit_requests',
        'admins_can_insert', 'student_manage_own_payments', 'auth_read_chat', 'auth_send_chat',
        'student_read_votes', 'student_nominate_self', 'auth_read_published_news',
        'auth_read_published_announcements', 'auth_read_active_fees', 'auth_read_election_candidates'
      );
    IF v_bad > 0 THEN
      RAISE EXCEPTION 'Legacy policy cleanup FAILED: % permissive legacy policies still exist', v_bad;
    END IF;
  END IF;

  -- 4g. Storage bucket write hygiene if storage.objects exists
  IF to_regclass('storage.objects') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_bad
    FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname IN (
        'allow_public_uploads 1so7pxr_0', 'allow_uploads', 'allow_reads',
        'Authenticated upload announcements', 'Authenticated update announcements',
        'Authenticated upload avatars', 'Authenticated update avatars',
        'Authenticated upload id-photos', 'Authenticated update id-photos'
      );
    IF v_bad > 0 THEN
      RAISE EXCEPTION 'Storage policy cleanup FAILED: % legacy permissive storage policies still exist', v_bad;
    END IF;
  END IF;

  RAISE NOTICE 'Least-privilege, view, overload, legacy-policy & storage audit PASS';
END $$;

-- 5. Migration versions recorded (schema_migrations exists on tenant DB;
--    platform_schema_migrations exists on the master DB).
DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    RAISE NOTICE 'Tenant migration versions: %',
      (SELECT COALESCE(string_agg(version, ', '), 'none') FROM public.schema_migrations);
  END IF;
  IF to_regclass('public.platform_schema_migrations') IS NOT NULL THEN
    RAISE NOTICE 'Platform migration versions: %',
      (SELECT COALESCE(string_agg(version, ', '), 'none') FROM public.platform_schema_migrations);
  END IF;
END $$;
