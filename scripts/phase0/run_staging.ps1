# GMIS Phase 0 — isolated PostgreSQL staging run (no production DB touched).
# Requires PostgreSQL binaries on PATH or in Program Files.
$ErrorActionPreference = 'Stop'
$bin = 'C:\Program Files\PostgreSQL\18\bin'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$hostArg = '127.0.0.1'
$port = 55432
$user = 'postgres'

function Invoke-Sql([string]$db, [string]$relPath, [string]$label) {
  $file = Join-Path $root $relPath
  & "$bin\psql.exe" -h $hostArg -p $port -U $user -d $db -v ON_ERROR_STOP=1 -q -f $file | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "FAILED: $label" }
  Write-Output "PASS $label"
}

Write-Output 'RESET staging databases'
& "$bin\dropdb.exe" -h $hostArg -p $port -U $user --if-exists gmis_tenant_stage | Out-Null
& "$bin\dropdb.exe" -h $hostArg -p $port -U $user --if-exists gmis_platform_stage | Out-Null
& "$bin\createdb.exe" -h $hostArg -p $port -U $user gmis_tenant_stage
& "$bin\createdb.exe" -h $hostArg -p $port -U $user gmis_platform_stage

$m = 'gmis-app/supabase/migrations/phase0'
Invoke-Sql 'gmis_tenant_stage' 'scripts/phase0/staging_harness.sql' 'tenant harness'
Invoke-Sql 'gmis_tenant_stage' 'gmis-app/supabase/tenant-setup.sql' 'tenant canonical baseline'
Invoke-Sql 'gmis_tenant_stage' "$m/rollback/0001_tenant_phase0_security_and_parity_rollback.sql" 'tenant rollback from baseline'
Invoke-Sql 'gmis_tenant_stage' "$m/0001_tenant_phase0_security_and_parity.sql" 'tenant migration'
Invoke-Sql 'gmis_tenant_stage' "$m/0001_tenant_phase0_security_and_parity.sql" 'tenant migration idempotency'
Invoke-Sql 'gmis_tenant_stage' "$m/rollback/0001_tenant_phase0_security_and_parity_rollback.sql" 'tenant rollback after migration'
Invoke-Sql 'gmis_tenant_stage' "$m/0001_tenant_phase0_security_and_parity.sql" 'tenant reapply after rollback'

Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/staging_harness.sql' 'platform harness'
Invoke-Sql 'gmis_platform_stage' 'scripts/phase0/platform_staging_tables.sql' 'platform tables'
Invoke-Sql 'gmis_platform_stage' 'gmis-app/supabase/platform-security-fixes.sql' 'platform canonical baseline'
Invoke-Sql 'gmis_platform_stage' "$m/rollback/0001_platform_phase0_security_rollback.sql" 'platform rollback from baseline'
Invoke-Sql 'gmis_platform_stage' "$m/0001_platform_phase0_security.sql" 'platform migration'
Invoke-Sql 'gmis_platform_stage' "$m/0001b_estam_feature_baseline.sql" 'ESTAM feature baseline'
Invoke-Sql 'gmis_platform_stage' "$m/0001_platform_phase0_security.sql" 'platform migration idempotency'
Invoke-Sql 'gmis_platform_stage' "$m/0001b_estam_feature_baseline.sql" 'ESTAM baseline idempotency'
Invoke-Sql 'gmis_platform_stage' "$m/rollback/0001b_estam_feature_baseline_rollback.sql" 'ESTAM baseline rollback'
Invoke-Sql 'gmis_platform_stage' "$m/rollback/0001_platform_phase0_security_rollback.sql" 'platform rollback after migration'
Invoke-Sql 'gmis_platform_stage' "$m/0001_platform_phase0_security.sql" 'platform reapply after rollback'
Invoke-Sql 'gmis_platform_stage' "$m/0001b_estam_feature_baseline.sql" 'ESTAM baseline reapply'

Write-Output 'RUN TESTS'
& "$bin\psql.exe" -h $hostArg -p $port -U $user -d gmis_tenant_stage -v ON_ERROR_STOP=1 -f (Join-Path $root "$m/tests/verify_phase0_security.sql") | Out-Null
& "$bin\psql.exe" -h $hostArg -p $port -U $user -d gmis_tenant_stage -v ON_ERROR_STOP=1 -f (Join-Path $root 'scripts/phase0/rls_attack_tests.sql') | Out-Null
& "$bin\psql.exe" -h $hostArg -p $port -U $user -d gmis_platform_stage -v ON_ERROR_STOP=1 -f (Join-Path $root "$m/tests/verify_phase0_security.sql") | Out-Null
& "$bin\psql.exe" -h $hostArg -p $port -U $user -d gmis_platform_stage -v ON_ERROR_STOP=1 -f (Join-Path $root 'scripts/phase0/platform_attack_tests.sql') | Out-Null
Write-Output 'ALL PHASE 0 STAGING CHECKS PASSED'
