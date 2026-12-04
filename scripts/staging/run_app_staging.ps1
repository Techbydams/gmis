# Start the web app against the STAGING project (values from gmis-app\.env.staging.local).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$envFile = Join-Path $root 'gmis-app\.env.staging.local'
if (-not (Test-Path $envFile)) { throw 'Run scripts\staging\setup_staging.ps1 first.' }
Get-Content $envFile | Where-Object { $_ -match '^EXPO_PUBLIC_[A-Z_]+=' } | ForEach-Object {
  $k, $v = $_ -split '=', 2; Set-Item -Path "Env:$k" -Value $v
}
Set-Location (Join-Path $root 'gmis-app')
npx expo start --web --port 8082 --clear
