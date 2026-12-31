<#
.SYNOPSIS
  Loopback-only isolated school review launcher (`HR-1..HR-5`, `TR-1..TR-6`, & Login IDs clerk review).
  Refuses hosted Supabase URLs, remote origins, or missing local prerequisites.
  NEVER prints passwords, MFA codes, or service-role secrets to stdout!
#>
param(
  [ValidateSet("Preflight", "Start", "Cleanup")]
  [string]$Mode = "Preflight",
  [string]$RunMarker = "rev_$(Get-Date -UFormat %Y%m%d%H%M)",
  [string]$PrivateOutFile = "artifacts/review-local/skp-review-credentials.json"
)

$ErrorActionPreference = "Stop"

# Safety: reject any ambient hosted Supabase target!
foreach ($envName in @("LOCAL_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL")) {
  $val = [Environment]::GetEnvironmentVariable($envName)
  if ($val -and $val -notmatch '^https?://(127\.0\.0\.1|localhost)(:\d+)?$') {
    throw "SAFETY_ABORT: $envName points to non-loopback host! Refusing to run isolated review launcher."
  }
}

$requiredTools = @("docker", "supabase", "psql", "node", "npm")
$missing = @()
foreach ($t in $requiredTools) {
  if (-not (Get-Command $t -ErrorAction SilentlyContinue)) {
    $missing += $t
  }
}

Write-Host "=== SKP School OS 2.0 — Isolated School Review Launcher (Mode=$Mode) ==="
Write-Host ("Tool check: " + (($requiredTools | ForEach-Object { "$_=" + ($(if ($missing -contains $_) { "MISSING" } else { "OK" })) }) -join " "))

if ($Mode -eq "Preflight") {
  if ($missing.Count -gt 0) {
    Write-Host "PREFLIGHT_BLOCKED: Missing local tools -> $($missing -join ', ')"
    Write-Host "Install Docker Desktop, Supabase CLI, and PostgreSQL client tools locally to host the reviewer session on 127.0.0.1:3000."
    Write-Host "Without those tools, the identical fixture & HR/TR prerequisite checks run inside isolated GitHub Actions (supabase-integration.yml)."
    exit 2
  }
  Write-Host "PREFLIGHT_OK: All local isolated review prerequisites are installed."
  exit 0
}

if ($Mode -eq "Cleanup") {
  if (Test-Path "artifacts/review-local") {
    Remove-Item -Recurse -Force "artifacts/review-local"
    Write-Host "CLEANUP: Removed gitignored artifacts/review-local/"
  }
  if (-not ($missing -contains "supabase")) {
    supabase stop --no-backup
    Write-Host "CLEANUP: Stopped disposable local Supabase stack."
  } else {
    Write-Host "CLEANUP_SKIPPED: supabase CLI not installed on this host."
  }
  exit 0
}

# Mode = Start
if ($missing.Count -gt 0) {
  throw "ABORT: Cannot start isolated review environment — missing: $($missing -join ', ')"
}

$outParent = Split-Path -Parent $PrivateOutFile
if ($outParent) { New-Item -ItemType Directory -Force $outParent | Out-Null }

Write-Host "1/4 Starting local disposable Supabase stack..."
supabase start -x studio,imgproxy,vector,logflare
supabase db reset --no-seed

$envLines = @(supabase status -o env)
$map = @{}
foreach ($l in $envLines) {
  if ($l -match '^([A-Z_]+)="?([^"]*)"?$') { $map[$Matches[1]] = $Matches[2] }
}
$env:LOCAL_SUPABASE_URL = $map["API_URL"]
$env:LOCAL_SUPABASE_ANON_KEY = $map["ANON_KEY"]
$env:LOCAL_SUPABASE_SERVICE_ROLE_KEY = $map["SERVICE_ROLE_KEY"]
$env:LOCAL_DB_URL = $map["DB_URL"]
$env:RUN_MARKER = $RunMarker

Write-Host "2/4 Bootstrapping SKP institution config & seeding tagged reviewer fixture..."
node tools/bootstrap/institution-bootstrap.mjs --target=local --apply
node tools/review/seed-school-review.mjs --out="$PrivateOutFile"

Write-Host "3/4 Credentials saved PRIVATELY (gitignored) to: $PrivateOutFile"
Write-Host "    NEVER paste that file into chat, tickets, email, or Git."
Write-Host "4/4 Start loopback web app in another shell with:"
Write-Host '    cd frontend && $env:NEXT_PUBLIC_APP_ORIGIN="http://127.0.0.1:3000"; $env:ENABLE_EXTERNAL_DELIVERY="false"; $env:ENABLE_LIVE_FINANCE="false"; npx next dev -H 127.0.0.1 -p 3000'
Write-Host "When reviewers finish, wipe everything cleanly with:"
Write-Host "    .\tools\review\run-school-review.ps1 -Mode Cleanup"
