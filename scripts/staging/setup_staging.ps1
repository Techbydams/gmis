# GMIS — set up (or refresh) the persistent STAGING Supabase project.
# Safe to re-run: migrations are idempotent and the demo data never overwrites.
# Never point this at the live platform or ESTAM projects.
#
# Needs (from Supabase dashboard of the STAGING project):
#   - Connect → "Session pooler" connection string (includes the DB password; read from scripts/.env.ops.local or asked)
#   - Project URL and the anon / publishable key (public values)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$envFile = Join-Path $root 'gmis-app\.env.staging.local'
$forbidden = @('arbgvtpjcvfcckepdhef', 'lwcwfofplegdgdsvwbus')

. (Join-Path $root 'scripts/lib/GmisOps.ps1')
$dbUri = Get-GmisOpsValue 'GMIS_STAGING_DB_URL' 'Session pooler connection string (postgresql://postgres.<ref>:<password>@...pooler.supabase.com:5432/postgres)'
$url   = Get-GmisOpsValue 'GMIS_STAGING_URL' 'Project URL (https://<ref>.supabase.co)'
$anon  = Get-GmisOpsValue 'GMIS_STAGING_ANON_KEY' 'Anon / publishable key'
foreach ($ref in $forbidden) { if ($dbUri -match $ref -or $url -match $ref) { throw "Refusing: $ref is a LIVE project." } }

# Reuse the demo password if this was run before; otherwise generate one.
$pw = $null
if (Test-Path $envFile) { $pw = (Get-Content $envFile | Where-Object { $_ -like 'STAGING_TEST_PASSWORD=*' }) -replace '^STAGING_TEST_PASSWORD=', '' }
if (-not $pw) {
  $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  $pw = 'Gmis-' + (-join (1..12 | ForEach-Object { $chars[(Get-Random -Maximum $chars.Length)] })) + '7'
}

$psql = 'psql'
if (-not (Get-Command psql -ErrorAction SilentlyContinue)) { $psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe' }
$m = 'gmis-app/supabase/migrations'
$steps = @(
  @('gmis-app/supabase/tenant-setup.sql', 'tenant baseline'),
  @("$m/phase0/0001_tenant_phase0_security_and_parity.sql", '0001'),
  @("$m/phase2/0003_tenant_phase2_global_academic_structure.sql", '0003'),
  @("$m/security/0004_tenant_security_hardening.sql", '0004'),
  @("$m/phase2/0006_tenant_phase2_completion.sql", '0006'),
  @("$m/phase3/0007_tenant_grading_engine.sql", '0007'),
  @("$m/phase3/0008_tenant_report_cards_progression.sql", '0008'),
  @("$m/phase4/0009_tenant_k12_operations.sql", '0009'),
  @("$m/phase5/0010_tenant_guardians_safety.sql", '0010'),
  @("$m/phase6/0011_tenant_daily_attendance_biometric.sql", '0011'),
  @("$m/phase6/0012_tenant_multi_gateway_billing.sql", '0012'),
  @("$m/phase8/0014_tenant_registration_operations.sql", '0014'),
  @("$m/phase7/0016_tenant_group_summary.sql", '0016'),
  @('scripts/staging/staging_platform_shim.sql', 'platform stand-in')
)
$hasBaseline = ((& $psql $dbUri -tAc "select to_regclass('public.students') is not null") -join '').Trim() -eq 't'
foreach ($s in $steps) {
  # The original baseline is not re-runnable once later migrations reshape it.
  if ($hasBaseline -and $s[1] -in @('tenant baseline', '0001')) { Write-Host "SKIP $($s[1]) (already installed)"; continue }
  & $psql $dbUri -v ON_ERROR_STOP=1 -q -f (Join-Path $root $s[0]) | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "FAILED at $($s[1])" }
  Write-Host "OK  $($s[1])"
}
& $psql $dbUri -v ON_ERROR_STOP=1 -q -v "pw=$pw" -v "url=$url" -v "anon=$anon" -f (Join-Path $root 'scripts/staging/staging_seed.sql')
if ($LASTEXITCODE -ne 0) { throw 'FAILED at demo seed' }

@(
  '# GMIS staging (gitignored). Used by scripts/staging/run_app_staging.ps1',
  "EXPO_PUBLIC_SUPABASE_URL=$url",
  "EXPO_PUBLIC_SUPABASE_ANON_KEY=$anon",
  "STAGING_TEST_PASSWORD=$pw"
) | Set-Content -Encoding utf8 $envFile

Write-Host ''
Write-Host 'Staging ready. School: "GMIS Demo Academy" (slug: demo)'
Write-Host "Demo accounts (password saved in gmis-app\.env.staging.local):"
Write-Host '  admin@demo.gmis.test · teacher.a@demo.gmis.test · teacher.b@demo.gmis.test'
Write-Host '  pupil1..pupil5@demo.gmis.test (pupil1 has parent@demo.gmis.test)'
Write-Host 'Run the app against staging:  .\scripts\staging\run_app_staging.ps1'
