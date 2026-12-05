# GMIS Phase 0 + Phase 1 Integrated PostgreSQL Staging Suite
# Isolated local/staging verification ONLY — NEVER targets production databases.
$ErrorActionPreference = 'Stop'

$bin = 'C:\Program Files\PostgreSQL\18\bin'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$hostArg = '127.0.0.1'
$port = 55432
$user = 'postgres'

function Invoke-Sql([string]$db, [string]$relPath, [string]$label) {
  $file = Join-Path $root $relPath
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  & "$bin\psql.exe" -h $hostArg -p $port -U $user -d $db -v ON_ERROR_STOP=1 -f $file
  $code = $LASTEXITCODE
  $ErrorActionPreference = $prevPref
  if ($code -ne 0) {
    throw "FAILED: $label ($relPath)"
  }
  Write-Host "PASS $label"
}

Write-Host '=== 1. RESET STAGING DATABASES ==='
$ErrorActionPreference = 'Continue'
& "$bin\dropdb.exe" -h $hostArg -p $port -U $user --if-exists gmis_tenant_stage | Out-Null
& "$bin\dropdb.exe" -h $hostArg -p $port -U $user --if-exists gmis_platform_stage | Out-Null
& "$bin\dropdb.exe" -h $hostArg -p $port -U $user --if-exists gmis_new_tenant_stage | Out-Null
& "$bin\dropdb.exe" -h $hostArg -p $port -U $user --if-exists gmis_platform_live_upgrade_stage | Out-Null
& "$bin\dropdb.exe" -h $hostArg -p $port -U $user --if-exists gmis_estam_live_upgrade_stage | Out-Null
$ErrorActionPreference = 'Stop'
& "$bin\createdb.exe" -h $hostArg -p $port -U $user gmis_tenant_stage
& "$bin\createdb.exe" -h $hostArg -p $port -U $user gmis_platform_stage
& "$bin\createdb.exe" -h $hostArg -p $port -U $user gmis_new_tenant_stage
& "$bin\createdb.exe" -h $hostArg -p $port -U $user gmis_platform_live_upgrade_stage
& "$bin\createdb.exe" -h $hostArg -p $port -U $user gmis_estam_live_upgrade_stage

$p0 = 'gmis-app/supabase/migrations/phase0'
$p1 = 'gmis-app/supabase/migrations/phase1'

Write-Host '=== 2. PLATFORM STAGING: PHASE 0 + PHASE 1 + ROLLBACK + REAPPLY ==='
Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/staging_harness.sql' 'Platform harness'
Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/platform_staging_tables.sql' 'Platform tables skeleton'
Invoke-Sql 'gmis_platform_stage' 'gmis-app/supabase/platform-security-fixes.sql' 'Platform security baseline'
Invoke-Sql 'gmis_platform_stage' "$p0/0001_platform_phase0_security.sql" 'Phase 0 platform migration'
Invoke-Sql 'gmis_platform_stage' "$p0/0001b_estam_feature_baseline.sql" 'Phase 0 ESTAM feature baseline'
Invoke-Sql 'gmis_platform_stage' "$p1/0002_platform_phase1_onboarding_and_provisioning.sql" 'Phase 1 platform migration'
Invoke-Sql 'gmis_platform_stage' "$p1/0002_platform_phase1_onboarding_and_provisioning.sql" 'Phase 1 platform idempotency'
Invoke-Sql 'gmis_platform_stage' "$p1/rollback/0002_platform_phase1_onboarding_and_provisioning_rollback.sql" 'Phase 1 platform rollback'
Invoke-Sql 'gmis_platform_stage' "$p1/0002_platform_phase1_onboarding_and_provisioning.sql" 'Phase 1 platform reapply after rollback'

Write-Host '=== 3. PLATFORM SECURITY & CONTRACT TESTS ==='
Invoke-Sql 'gmis_platform_stage' "$p0/tests/verify_phase0_security.sql" 'Phase 0 structural audit (Platform + Phase 1 RPCs)'
Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/platform_attack_tests.sql' 'Phase 0 platform attack tests'
Invoke-Sql 'gmis_platform_stage' "$p1/tests/verify_phase1_contracts.sql" 'Phase 1 contract & Vault/state-machine tests'

Write-Host '=== 4. EXISTING TENANT (ESTAM EQUIVALENT) STAGING: PHASE 0 ==='
Invoke-Sql 'gmis_tenant_stage' 'scripts/phase0/staging_harness.sql' 'Tenant harness'
Invoke-Sql 'gmis_tenant_stage' 'gmis-app/supabase/tenant-setup.sql' 'Canonical tenant setup'
Invoke-Sql 'gmis_tenant_stage' "$p0/0001_tenant_phase0_security_and_parity.sql" 'Phase 0 tenant migration'
Invoke-Sql 'gmis_tenant_stage' "$p0/0001_tenant_phase0_security_and_parity.sql" 'Phase 0 tenant idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p0/rollback/0001_tenant_phase0_security_and_parity_rollback.sql" 'Phase 0 tenant rollback'
Invoke-Sql 'gmis_tenant_stage' "$p0/0001_tenant_phase0_security_and_parity.sql" 'Phase 0 tenant reapply'
Invoke-Sql 'gmis_tenant_stage' "$p0/tests/verify_phase0_security.sql" 'Phase 0 structural audit (ESTAM Tenant)'
Invoke-Sql 'gmis_tenant_stage' 'scripts/phase0/rls_attack_tests.sql' 'Phase 0 RLS attack suite (ESTAM Tenant)'

Write-Host '=== 5. NEWLY PROVISIONED TENANT PARITY TEST (CANONICAL WORKER SOURCE) ==='
Invoke-Sql 'gmis_new_tenant_stage' 'scripts/phase0/staging_harness.sql' 'New provisioned tenant harness'
Invoke-Sql 'gmis_new_tenant_stage' 'gmis-app/supabase/tenant-setup.sql' 'Worker Migration 0000: canonical tenant-setup.sql'
Invoke-Sql 'gmis_new_tenant_stage' "$p0/0001_tenant_phase0_security_and_parity.sql" 'Worker Migration 0001: 0001_tenant_phase0_security_and_parity.sql'
Invoke-Sql 'gmis_new_tenant_stage' "$p0/tests/verify_phase0_security.sql" 'New provisioned tenant structural security audit'
Invoke-Sql 'gmis_new_tenant_stage' 'scripts/phase0/rls_attack_tests.sql' 'New provisioned tenant full Phase 0 RLS attack suite'

Write-Host '=== 6. LIVE-PARITY PLATFORM UPGRADE STAGE (arbgvtpjcvfcckepdhef EQUIVALENT) ==='
Invoke-Sql 'gmis_platform_live_upgrade_stage' 'scripts/phase0/staging_harness.sql' 'Live-parity platform harness'
Invoke-Sql 'gmis_platform_live_upgrade_stage' 'scripts/integration/live_platform_fixture.sql' 'Live-parity platform pre-Phase 0 fixture'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p0/0001_platform_phase0_security.sql" 'Live-parity Phase 0 platform upgrade'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p0/0001_platform_phase0_security.sql" 'Live-parity Phase 0 platform idempotency'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p0/rollback/0001_platform_phase0_security_rollback.sql" 'Live-parity Phase 0 platform rollback'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p0/0001_platform_phase0_security.sql" 'Live-parity Phase 0 platform reapply'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p0/0001b_estam_feature_baseline.sql" 'Live-parity ESTAM feature baseline'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p1/0002_platform_phase1_onboarding_and_provisioning.sql" 'Live-parity Phase 1 upgrade'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p1/rollback/0002_platform_phase1_onboarding_and_provisioning_rollback.sql" 'Live-parity Phase 1 rollback'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p1/0002_platform_phase1_onboarding_and_provisioning.sql" 'Live-parity Phase 1 reapply'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p0/tests/verify_phase0_security.sql" 'Live-parity platform structural audit'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p1/tests/verify_phase1_contracts.sql" 'Live-parity platform Phase 1 contract audit'
Invoke-Sql 'gmis_platform_live_upgrade_stage' 'scripts/integration/verify_live_platform_upgrade.sql' 'Live-parity platform E2E & preservation audit'
Invoke-Sql 'gmis_platform_live_upgrade_stage' 'scripts/phase0/platform_attack_tests.sql' 'Live-parity platform attack suite'

Write-Host '=== 7. LIVE-PARITY ESTAM TENANT UPGRADE STAGE (lwcwfofplegdgdsvwbus EQUIVALENT) ==='
Invoke-Sql 'gmis_estam_live_upgrade_stage' 'scripts/phase0/staging_harness.sql' 'Live-parity ESTAM harness'
Invoke-Sql 'gmis_estam_live_upgrade_stage' 'scripts/integration/live_estam_fixture.sql' 'Live-parity ESTAM pre-Phase 0 fixture'
Invoke-Sql 'gmis_estam_live_upgrade_stage' "$p0/0001_tenant_phase0_security_and_parity.sql" 'Live-parity ESTAM Phase 0 upgrade'
Invoke-Sql 'gmis_estam_live_upgrade_stage' "$p0/0001_tenant_phase0_security_and_parity.sql" 'Live-parity ESTAM Phase 0 idempotency'
Invoke-Sql 'gmis_estam_live_upgrade_stage' "$p0/rollback/0001_tenant_phase0_security_and_parity_rollback.sql" 'Live-parity ESTAM Phase 0 rollback'
Invoke-Sql 'gmis_estam_live_upgrade_stage' "$p0/0001_tenant_phase0_security_and_parity.sql" 'Live-parity ESTAM Phase 0 reapply'
Invoke-Sql 'gmis_estam_live_upgrade_stage' "$p0/tests/verify_phase0_security.sql" 'Live-parity ESTAM structural security audit'
Invoke-Sql 'gmis_estam_live_upgrade_stage' 'scripts/integration/verify_live_estam_upgrade.sql' 'Live-parity ESTAM preservation, Paystack & workflow audit'
Invoke-Sql 'gmis_estam_live_upgrade_stage' 'scripts/phase0/rls_attack_tests.sql' 'Live-parity ESTAM full Phase 0 RLS attack suite'

Write-Host '=== 8. PHASE 2 + 0004 TENANT SECURITY HARDENING (ROLLBACK / REAPPLY / REGRESSION) ==='
$p2  = 'gmis-app/supabase/migrations/phase2'
$sec = 'gmis-app/supabase/migrations/security'
Invoke-Sql 'gmis_tenant_stage' "$p2/0003_tenant_phase2_global_academic_structure.sql" 'Phase 2 tenant migration'
Invoke-Sql 'gmis_tenant_stage' "$sec/0004_tenant_security_hardening.sql" '0004 tenant hardening'
Invoke-Sql 'gmis_tenant_stage' "$sec/0004_tenant_security_hardening.sql" '0004 tenant hardening idempotency'
Invoke-Sql 'gmis_tenant_stage' "$sec/tests/verify_0004_security.sql" '0004 tenant hardening attack tests'
Invoke-Sql 'gmis_tenant_stage' 'scripts/phase0/rls_attack_tests.sql' 'Phase 0 RLS attack suite after 0004'
Invoke-Sql 'gmis_tenant_stage' "$sec/rollback/0004_tenant_security_hardening_rollback.sql" '0004 tenant rollback'
Invoke-Sql 'gmis_tenant_stage' "$sec/0004_tenant_security_hardening.sql" '0004 tenant reapply'

Write-Host '=== 8b. 0006 PHASE 2 COMPLETION (TENANT) ==='
Invoke-Sql 'gmis_tenant_stage' "$p2/0006_tenant_phase2_completion.sql" '0006 phase 2 completion'
Invoke-Sql 'gmis_tenant_stage' "$p2/0006_tenant_phase2_completion.sql" '0006 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p2/tests/verify_0006_phase2_completion.sql" '0006 verification'
Invoke-Sql 'gmis_tenant_stage' "$p2/rollback/0006_tenant_phase2_completion_rollback.sql" '0006 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p2/0006_tenant_phase2_completion.sql" '0006 reapply'

Write-Host '=== 8c. 0007 GRADING ENGINE (TENANT) ==='
$p3 = 'gmis-app/supabase/migrations/phase3'
Invoke-Sql 'gmis_tenant_stage' "$p3/0007_tenant_grading_engine.sql" '0007 grading engine'
Invoke-Sql 'gmis_tenant_stage' "$p3/0007_tenant_grading_engine.sql" '0007 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p3/tests/verify_0007_grading_engine.sql" '0007 verification (AC-3.1/3.2, locking, access)'
Invoke-Sql 'gmis_tenant_stage' "$p3/rollback/0007_tenant_grading_engine_rollback.sql" '0007 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p3/0007_tenant_grading_engine.sql" '0007 reapply'

Write-Host '=== 8d. 0008 REPORT CARDS & PROGRESSION (TENANT) ==='
Invoke-Sql 'gmis_tenant_stage' "$p3/0008_tenant_report_cards_progression.sql" '0008 report cards & progression'
Invoke-Sql 'gmis_tenant_stage' "$p3/0008_tenant_report_cards_progression.sql" '0008 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p3/tests/verify_0008_report_cards_progression.sql" '0008 verification (AC-3.3/3.4)'
Invoke-Sql 'gmis_tenant_stage' "$p3/rollback/0008_tenant_report_cards_progression_rollback.sql" '0008 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p3/0008_tenant_report_cards_progression.sql" '0008 reapply'

Write-Host '=== 8e. 0009 K-12 OPERATIONS (TENANT) ==='
$p4 = 'gmis-app/supabase/migrations/phase4'
Invoke-Sql 'gmis_tenant_stage' "$p4/0009_tenant_k12_operations.sql" '0009 K-12 operations'
Invoke-Sql 'gmis_tenant_stage' "$p4/0009_tenant_k12_operations.sql" '0009 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p4/tests/verify_0009_k12_operations.sql" '0009 verification (AC-4.1..4.4)'
Invoke-Sql 'gmis_tenant_stage' "$p4/rollback/0009_tenant_k12_operations_rollback.sql" '0009 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p4/0009_tenant_k12_operations.sql" '0009 reapply'

Write-Host '=== 8f. 0010 GUARDIANS & SAFETY (TENANT) ==='
$p5 = 'gmis-app/supabase/migrations/phase5'
Invoke-Sql 'gmis_tenant_stage' "$p5/0010_tenant_guardians_safety.sql" '0010 guardians & safety'
Invoke-Sql 'gmis_tenant_stage' "$p5/0010_tenant_guardians_safety.sql" '0010 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p5/tests/verify_0010_guardians_safety.sql" '0010 verification (AC-5.1..5.3)'
Invoke-Sql 'gmis_tenant_stage' "$p5/rollback/0010_tenant_guardians_safety_rollback.sql" '0010 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p5/0010_tenant_guardians_safety.sql" '0010 reapply'

Write-Host '=== 8g. 0011 DAILY ATTENDANCE & BIOMETRIC (TENANT) ==='
$p6 = 'gmis-app/supabase/migrations/phase6'
Invoke-Sql 'gmis_tenant_stage' "$p6/0011_tenant_daily_attendance_biometric.sql" '0011 daily attendance & biometric'
Invoke-Sql 'gmis_tenant_stage' "$p6/0011_tenant_daily_attendance_biometric.sql" '0011 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p6/tests/verify_0011_daily_attendance_biometric.sql" '0011 verification (AC-6.1/6.2)'
Invoke-Sql 'gmis_tenant_stage' "$p6/rollback/0011_tenant_daily_attendance_biometric_rollback.sql" '0011 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p6/0011_tenant_daily_attendance_biometric.sql" '0011 reapply'

Write-Host '=== 8h. 0012 MULTI-GATEWAY BILLING (TENANT) ==='
Invoke-Sql 'gmis_tenant_stage' "$p6/0012_tenant_multi_gateway_billing.sql" '0012 multi-gateway billing'
Invoke-Sql 'gmis_tenant_stage' "$p6/0012_tenant_multi_gateway_billing.sql" '0012 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p6/tests/verify_0012_multi_gateway_billing.sql" '0012 verification (AC-6.3)'
Invoke-Sql 'gmis_tenant_stage' "$p6/rollback/0012_tenant_multi_gateway_billing_rollback.sql" '0012 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p6/0012_tenant_multi_gateway_billing.sql" '0012 reapply'

Write-Host '=== 8i. 0014 REGISTRATION OPERATIONS (TENANT) ==='
$p8 = 'gmis-app/supabase/migrations/phase8'
Invoke-Sql 'gmis_tenant_stage' "$p8/0014_tenant_registration_operations.sql" '0014 registration operations'
Invoke-Sql 'gmis_tenant_stage' "$p8/0014_tenant_registration_operations.sql" '0014 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p8/tests/verify_0014_registration_operations.sql" '0014 verification (windows, rules, approvals, ledger)'
Invoke-Sql 'gmis_tenant_stage' "$p8/rollback/0014_tenant_registration_operations_rollback.sql" '0014 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p8/0014_tenant_registration_operations.sql" '0014 reapply'

Write-Host '=== 8j. 0016 GROUP SUMMARY (TENANT) ==='
$p7 = 'gmis-app/supabase/migrations/phase7'
Invoke-Sql 'gmis_tenant_stage' "$p7/0016_tenant_group_summary.sql" '0016 group summary'
Invoke-Sql 'gmis_tenant_stage' "$p7/0016_tenant_group_summary.sql" '0016 idempotency'
Invoke-Sql 'gmis_tenant_stage' "$p7/tests/verify_0016_tenant_group_summary.sql" '0016 verification (service-only, counts, no personal data)'
Invoke-Sql 'gmis_tenant_stage' "$p7/rollback/0016_tenant_group_summary_rollback.sql" '0016 rollback'
Invoke-Sql 'gmis_tenant_stage' "$p7/0016_tenant_group_summary.sql" '0016 reapply'

Write-Host '=== 8k. 0017 AUTHENTICATED SIGNUP CLEANUP (TENANT) ==='
Invoke-Sql 'gmis_tenant_stage' "$sec/0017_tenant_signup_cleanup.sql" '0017 signup cleanup'
Invoke-Sql 'gmis_tenant_stage' "$sec/tests/verify_0017_tenant_signup_cleanup.sql" '0017 verification (anonymous and identity isolation)'
Invoke-Sql 'gmis_tenant_stage' "$sec/rollback/0017_tenant_signup_cleanup_rollback.sql" '0017 rollback'
Invoke-Sql 'gmis_tenant_stage' "$sec/0017_tenant_signup_cleanup.sql" '0017 reapply'

Write-Host '=== 9. 0005 PLATFORM SECURITY HARDENING ==='
Invoke-Sql 'gmis_platform_stage' "$sec/0005_platform_security_hardening.sql" '0005 platform hardening'
Invoke-Sql 'gmis_platform_stage' "$sec/0005_platform_security_hardening.sql" '0005 platform hardening idempotency'
Invoke-Sql 'gmis_platform_stage' "$sec/tests/verify_0005_security.sql" '0005 platform hardening tests'
Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/platform_attack_tests.sql' 'Platform attack suite after 0005'
Invoke-Sql 'gmis_platform_stage' "$sec/rollback/0005_platform_security_hardening_rollback.sql" '0005 platform rollback'
Invoke-Sql 'gmis_platform_stage' "$sec/0005_platform_security_hardening.sql" '0005 platform reapply'

Write-Host '=== 9b. 0013 PLATFORM SUBSCRIPTIONS & PORTAL ACCESS ==='
Invoke-Sql 'gmis_platform_stage' "$p6/0013_platform_subscriptions_access.sql" '0013 platform subscriptions'
Invoke-Sql 'gmis_platform_stage' "$p6/0013_platform_subscriptions_access.sql" '0013 idempotency'
Invoke-Sql 'gmis_platform_stage' "$p6/tests/verify_0013_platform_subscriptions_access.sql" '0013 verification (access, MFA, billing isolation, rate limits)'
Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/platform_attack_tests.sql' 'Platform attack suite after 0013'
Invoke-Sql 'gmis_platform_stage' "$p1/tests/verify_phase1_contracts.sql" 'Phase 1 contracts after 0013'
Invoke-Sql 'gmis_platform_stage' "$p6/rollback/0013_platform_subscriptions_access_rollback.sql" '0013 rollback'
Invoke-Sql 'gmis_platform_stage' "$p6/0013_platform_subscriptions_access.sql" '0013 reapply'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$sec/0005_platform_security_hardening.sql" 'Live-parity 0005 before 0013'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p6/0013_platform_subscriptions_access.sql" 'Live-parity 0013 upgrade'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p6/tests/verify_0013_platform_subscriptions_access.sql" 'Live-parity 0013 verification (existing schools stay open)'

Write-Host '=== 9c. 0015 PLATFORM MULTI-SCHOOL GROUPS ==='
Invoke-Sql 'gmis_platform_stage' "$p7/0015_platform_institution_groups.sql" '0015 institution groups'
Invoke-Sql 'gmis_platform_stage' "$p7/0015_platform_institution_groups.sql" '0015 idempotency'
Invoke-Sql 'gmis_platform_stage' "$p7/tests/verify_0015_platform_institution_groups.sql" '0015 verification (group isolation, aal2, read-only group admins)'
Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/platform_attack_tests.sql' 'Platform attack suite after 0015'
Invoke-Sql 'gmis_platform_stage' "$p6/tests/verify_0013_platform_subscriptions_access.sql" '0013 verification after 0015'
Invoke-Sql 'gmis_platform_stage' "$p7/rollback/0015_platform_institution_groups_rollback.sql" '0015 rollback'
Invoke-Sql 'gmis_platform_stage' "$p7/0015_platform_institution_groups.sql" '0015 reapply'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p7/0015_platform_institution_groups.sql" 'Live-parity 0015 upgrade'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p7/tests/verify_0015_platform_institution_groups.sql" 'Live-parity 0015 verification'

Write-Host '=== 9d. 0018 PLATFORM MANUAL CONNECT ==='
$p9 = 'gmis-app/supabase/migrations/phase9'
Invoke-Sql 'gmis_platform_stage' "$p9/0018_platform_manual_connect.sql" '0018 manual connect'
Invoke-Sql 'gmis_platform_stage' "$p9/0018_platform_manual_connect.sql" '0018 idempotency'
Invoke-Sql 'gmis_platform_stage' "$p9/tests/verify_0018_platform_manual_connect.sql" '0018 verification (server-only credentials, aal2, lease)'
Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/platform_attack_tests.sql' 'Platform attack suite after 0018'
Invoke-Sql 'gmis_platform_stage' "$p9/rollback/0018_platform_manual_connect_rollback.sql" '0018 rollback'
Invoke-Sql 'gmis_platform_stage' "$p9/0018_platform_manual_connect.sql" '0018 reapply'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p9/0018_platform_manual_connect.sql" 'Live-parity 0018 upgrade'
Invoke-Sql 'gmis_platform_live_upgrade_stage' "$p9/tests/verify_0018_platform_manual_connect.sql" 'Live-parity 0018 verification'

Write-Host '=== ALL PHASE 0 + 1 + 2 + SECURITY HARDENING STAGING & LIVE-PARITY CHECKS PASSED ==='
