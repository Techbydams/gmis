# GMIS — apply pending migrations to a LIVE project (RUNBOOK: backup first).
#   .\scripts\production\apply_live_migrations.ps1 -Target estam -Only 0010   (only the pending file)
#   .\scripts\production\apply_live_migrations.ps1 -Target estam      (all tenant files 0003, 0006-0010)
#   .\scripts\production\apply_live_migrations.ps1 -Target platform -Only 0015   (0005, 0013, 0015, 0018)
# 1. Dry run: every file in ONE transaction that is rolled back (nothing changes).
# 2. You type APPLY.  3. Each file is applied in order (each is its own transaction).
# Reads GMIS_<TARGET>_DB_URL (Session pooler string) from scripts/.env.ops.local (gitignored); asks if missing.
param([Parameter(Mandatory)][ValidateSet('estam', 'platform')][string]$Target, [string[]]$Only)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$m = Join-Path $root 'gmis-app/supabase/migrations'
$plan = @{
  estam    = @{ ref = 'lwcwfofplegdgdsvwbus'; files = @(
      "$m/phase2/0003_tenant_phase2_global_academic_structure.sql",
      "$m/phase2/0006_tenant_phase2_completion.sql",
      "$m/phase3/0007_tenant_grading_engine.sql",
      "$m/phase3/0008_tenant_report_cards_progression.sql",
      "$m/phase4/0009_tenant_k12_operations.sql",
      "$m/phase5/0010_tenant_guardians_safety.sql",
      "$m/phase6/0011_tenant_daily_attendance_biometric.sql",
      "$m/phase6/0012_tenant_multi_gateway_billing.sql",
      "$m/phase8/0014_tenant_registration_operations.sql",
      "$m/phase7/0016_tenant_group_summary.sql",
      "$m/security/0017_tenant_signup_cleanup.sql") }
  platform = @{ ref = 'arbgvtpjcvfcckepdhef'; files = @(
      "$m/security/0005_platform_security_hardening.sql",
      "$m/phase6/0013_platform_subscriptions_access.sql",
      "$m/phase7/0015_platform_institution_groups.sql",
      "$m/phase9/0018_platform_manual_connect.sql") }
}[$Target]
if ($Only) {
  $plan.files = @($plan.files | Where-Object { $leaf = Split-Path -Leaf $_; @($Only | Where-Object { $leaf.StartsWith($_) }).Count -gt 0 })
  if ($plan.files.Count -eq 0) { throw "No migration matches -Only $($Only -join ',')" }
}
Write-Host "Files: $(($plan.files | ForEach-Object { Split-Path -Leaf $_ }) -join ', ')"

$psql = 'psql'
if (-not (Get-Command psql -ErrorAction SilentlyContinue)) { $psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe' }
. (Join-Path $root 'scripts/lib/GmisOps.ps1')
$db = Get-GmisOpsValue "GMIS_$($Target.ToUpper())_DB_URL" "$Target Session pooler connection string"
if ($db -notmatch $plan.ref) { throw "Refusing: connection string is not project $($plan.ref) ($Target)." }

# --- 1. dry run ---------------------------------------------------------------
$tmp = Join-Path $env:TEMP "gmis_dryrun_$Target.sql"
$body = @('\set ON_ERROR_STOP on', 'BEGIN;')
foreach ($f in $plan.files) {
  $body += "-- >>> $(Split-Path -Leaf $f)"
  $body += (Get-Content -Raw $f) -replace '(?m)^(BEGIN|COMMIT);\s*$', '-- ($1 removed for dry run)'
}
$body += 'ROLLBACK;'
Set-Content -Encoding utf8 $tmp ($body -join "`n")
Write-Host "Dry run ($($plan.files.Count) file(s), rolled back)..."
& $psql $db -q -v ON_ERROR_STOP=1 -f $tmp | Out-Null
$code = $LASTEXITCODE
Remove-Item $tmp -ErrorAction SilentlyContinue
if ($code -ne 0) { throw 'DRY RUN FAILED - nothing was changed. Send the error above to Claude.' }
Write-Host 'Dry run OK (nothing changed).' -ForegroundColor Green

# --- 2. confirm ---------------------------------------------------------------
if ((Read-Host 'Type APPLY to apply for real') -cne 'APPLY') { Write-Host 'Stopped. Nothing applied.'; exit 0 }

# --- 3. apply -----------------------------------------------------------------
foreach ($f in $plan.files) {
  & $psql $db -q -v ON_ERROR_STOP=1 -f $f | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "FAILED at $(Split-Path -Leaf $f). Earlier files are applied; this one rolled back. Send the error to Claude." }
  Write-Host "Applied $(Split-Path -Leaf $f)" -ForegroundColor Green
}
Write-Host "Done. Tell Claude so it can verify $Target."
