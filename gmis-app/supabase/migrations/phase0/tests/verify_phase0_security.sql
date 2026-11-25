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

-- 4. Migration versions recorded (schema_migrations exists on tenant DB;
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
