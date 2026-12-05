# GMIS — ops settings loader (dot-source it: . "$PSScriptRoot\..\lib\GmisOps.ps1")
# Reads scripts/.env.ops.local (gitignored; copy scripts/.env.ops.example).
# Values are returned to the calling script only: never printed, never put
# in the process environment, so child processes and logs don't see them.
# A missing or empty value falls back to a prompt, as before.

$script:GmisOpsFile = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.ops.local'

function Read-GmisOpsFile {
  $map = @{}
  if (-not (Test-Path $script:GmisOpsFile)) { return $map }
  foreach ($line in Get-Content -Encoding UTF8 $script:GmisOpsFile) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $i = $t.IndexOf('=')
    if ($i -lt 1) { continue }
    $k = $t.Substring(0, $i).Trim()
    $v = $t.Substring($i + 1).Trim()
    if ($v.Length -ge 2 -and (($v[0] -eq '"' -and $v[-1] -eq '"') -or ($v[0] -eq "'" -and $v[-1] -eq "'"))) { $v = $v.Substring(1, $v.Length - 2) }
    $map[$k] = $v
  }
  return $map
}

function Get-GmisOpsValue([string]$Name, [string]$Prompt) {
  $map = Read-GmisOpsFile
  if ($map.ContainsKey($Name) -and $map[$Name]) {
    Write-Host "Using $Name from scripts/.env.ops.local"
    return $map[$Name]
  }
  return (Read-Host "$Prompt (or set $Name in scripts/.env.ops.local)")
}
