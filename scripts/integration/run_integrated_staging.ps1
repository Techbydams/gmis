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

Write-Host '=== ALL PHASE 0 + PHASE 1 STAGING & LIVE-PARITY UPGRADE CHECKS PASSED ==='
