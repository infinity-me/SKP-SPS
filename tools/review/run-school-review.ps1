<#
.SYNOPSIS
  Hardened loopback-only Windows School Review Launcher (`HR-1..HR-5`, `TR-1..TR-6`, & Login IDs clerk review).
.DESCRIPTION
  Fixes every mismatch found in the prior draft:
    - Verifies Docker ENGINE (`docker info`), NOT just `docker` on PATH.
    - Uses a uniquely named disposable Supabase project & non-OneDrive temp workspace (`%LOCALAPPDATA%\SKP-School-Review\<RunMarker>`).
    - NEVER stops, resets, or modifies an existing developer Supabase stack or hosted project.
    - Checks TCP port conflicts before starting any service.
    - Runs `node tools/bootstrap/institution-bootstrap.mjs --emit-sql` (valid UTF-8 SQL, no BOM) + `psql -v ON_ERROR_STOP=1`
      and verifies schools=1, roles=24, permissions=117, role_permissions=303, feature_flags=19 before seeding.
    - Starts the child loopback web process with explicit local env overrides (zero hosted `frontend/.env.local` bleed;
      disables live finance, external delivery, SMTP, WhatsApp, push, GPS, and imports).
    - Stores private credentials under a user-ACL-locked directory outside OneDrive/Git; stores only a nonsecret `ownership.json`.
    - Cleanup requires matching `-RunMarker` and removes ONLY this run's owned web PID, disposable stack, and temp workspace.
    - NEVER prints passwords, TOTP secrets, or service-role keys.
#>
param(
  [ValidateSet("Preflight", "Start", "Status", "Cleanup")]
  [string]$Mode = "Preflight",
  [string]$RunMarker = "",
  [string]$BaseDir = "",
  [int]$WebPort = 3000,
  [int]$ApiPort = 54321,
  [int]$DbPort = 54322,
  [int]$StudioPort = 54323,
  [int]$InbucketPort = 54324,
  [switch]$NoStartWeb,
  [switch]$SkipAdbCheck
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-SafeLine {
  param([string]$Message)
  [Console]::Out.WriteLine($Message)
}

function Assert-LoopbackUrl {
  param([string]$Name, [string]$Value)
  if (-not $Value) { return }
  if ($Value -notmatch '^https?://(127\.0\.0\.1|localhost)(:\d+)?(/.*)?$' -and $Value -notmatch '^postgres(ql)?://[^@]+@(127\.0\.0\.1|localhost)(:\d+)?/') {
    throw "SAFETY_ABORT: $Name points to a non-loopback target! Refusing isolated review operation."
  }
  if ($Value -match 'supabase\.co|pbabwsihoffmlujgykdp|skpsps\.in') {
    throw "SAFETY_ABORT: $Name references a hosted domain/project! Refusing isolated review operation."
  }
}

function Assert-SafeWorkspaceDir {
  param([string]$DirPath)
  $full = [System.IO.Path]::GetFullPath($DirPath)
  $repoFull = [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
  if ($full.StartsWith($repoFull, [System.StringComparison]::OrdinalIgnoreCase) -or $full.TrimEnd('\', '/') -eq $repoFull.TrimEnd('\', '/')) {
    throw "SAFETY_ABORT: Workspace directory must be OUTSIDE the Git repository ($full)."
  }
  if ($env:OneDrive -and $full.StartsWith([System.IO.Path]::GetFullPath($env:OneDrive).TrimEnd('\', '/') + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "SAFETY_ABORT: Workspace directory must be OUTSIDE OneDrive ($full)."
  }
  if ($full -match '\\OneDrive\\|/OneDrive/') {
    throw "SAFETY_ABORT: Workspace directory must NOT reside inside a synced OneDrive folder ($full)."
  }
  return $full
}

function Test-PortFree {
  param([int]$Port)
  $listener = $null
  try {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
    $listener.Start()
    return $true
  } catch {
    return $false
  } finally {
    if ($listener) { $listener.Stop() }
  }
}

function Lock-DirectoryToCurrentUser {
  param([string]$DirPath)
  if ($IsWindows -or $env:OS -eq "Windows_NT") {
    $user = if ($env:USERDOMAIN) { "$($env:USERDOMAIN)\$($env:USERNAME)" } else { $env:USERNAME }
    if ($user) {
      & icacls $DirPath /inheritance:r /grant:r "${user}:(OI)(CI)F" 2>&1 | Out-Null
    }
  } else {
    & chmod 700 $DirPath 2>&1 | Out-Null
  }
}

function Get-ToolStatus {
  $result = [ordered]@{}
  $result["pwsh7"] = [PSCustomObject]@{ Ok = ($PSVersionTable.PSVersion.Major -ge 7); Version = $PSVersionTable.PSVersion.ToString(); Path = "builtin"; Note = "" }
  foreach ($tool in @("node", "npm", "docker", "supabase", "psql", "pg_dump", "pg_restore", "adb", "maestro")) {
    $cmd = Get-Command $tool -ErrorAction SilentlyContinue
    if (-not $cmd) {
      $result[$tool] = [PSCustomObject]@{ Ok = $false; Version = ""; Path = ""; Note = "MISSING" }
      continue
    }
    $ver = ""
    $note = ""
    $ok = $true
    try {
      if ($tool -eq "docker") {
        $dInfo = & $cmd.Source info --format '{{.ServerVersion}}' 2>&1
        if ($LASTEXITCODE -ne 0) {
          $ok = $false
          $note = "ENGINE_NOT_RUNNING"
        } else {
          $ver = (@($dInfo) -join " ").Trim()
        }
      } elseif ($tool -eq "psql" -or $tool -eq "pg_dump" -or $tool -eq "pg_restore") {
        $vOut = & $cmd.Source --version 2>&1
        $ver = (@($vOut) -join " ").Trim()
        if ($ver -notmatch '\b17(\.|\b)') {
          $note = "EXPECTED_PG17"
        }
      } elseif ($tool -eq "adb") {
        $vOut = & $cmd.Source version 2>&1 | Select-Object -First 1
        $ver = [string]$vOut
      } else {
        $vOut = & $cmd.Source --version 2>&1 | Select-Object -First 1
        $ver = [string]$vOut
      }
    } catch {
      $ok = $false
      $note = "CHECK_FAILED"
    }
    $result[$tool] = [PSCustomObject]@{ Ok = $ok; Version = $ver; Path = $cmd.Source; Note = $note }
  }
  return $result
}

function Invoke-CheckedNative {
  param([string]$FilePath, [string[]]$Arguments, [string]$Label, [string]$WorkDir = "")
  $prevDir = Get-Location
  try {
    if ($WorkDir) { Set-Location $WorkDir }
    & $FilePath @Arguments
    $rc = $LASTEXITCODE
    if ($rc -ne 0) {
      throw "STEP_FAILED: $Label exited with code $rc."
    }
  } finally {
    Set-Location $prevDir
  }
}

function Write-TempSupabaseConfig {
  param([string]$TargetWorkDir, [string]$ProjectId)
  $sbDir = Join-Path $TargetWorkDir "supabase"
  New-Item -ItemType Directory -Force (Join-Path $sbDir "migrations") | Out-Null
  $srcConfig = Join-Path $RepoRoot "supabase\config.toml"
  $rawCfg = [System.IO.File]::ReadAllText($srcConfig)
  # Rewrite project_id and ports so this review stack never collides with another developer's Supabase stack!
  $rawCfg = [regex]::Replace($rawCfg, '(?m)^project_id\s*=\s*"[^"]*"', "project_id = `"$ProjectId`"")
  $rawCfg = [regex]::Replace($rawCfg, '(?ms)(\[api\]\s*(?:[^\[]*?))port\s*=\s*\d+', "`${1}port = $ApiPort")
  $rawCfg = [regex]::Replace($rawCfg, '(?ms)(\[db\]\s*(?:[^\[]*?))port\s*=\s*\d+', "`${1}port = $DbPort")
  $rawCfg = [regex]::Replace($rawCfg, '(?ms)(\[studio\]\s*(?:[^\[]*?))port\s*=\s*\d+', "`${1}port = $StudioPort")
  $rawCfg = [regex]::Replace($rawCfg, '(?ms)(\[inbucket\]\s*(?:[^\[]*?))port\s*=\s*\d+', "`${1}port = $InbucketPort")
  [System.IO.File]::WriteAllText((Join-Path $sbDir "config.toml"), $rawCfg, $Utf8NoBom)
  Copy-Item -Path (Join-Path $RepoRoot "supabase\migrations\*.sql") -Destination (Join-Path $sbDir "migrations") -Force
}

function Remove-OwnedRun {
  param([string]$RunDir, [string]$ExpectedMarker)
  if (-not (Test-Path $RunDir)) {
    Write-SafeLine "CLEANUP_ALREADY_DONE: No directory found for RunMarker=$ExpectedMarker"
    return
  }
  $manifestPath = Join-Path $RunDir "ownership.json"
  if (-not (Test-Path $manifestPath)) {
    throw "CLEANUP_REFUSED: Missing ownership.json in '$RunDir' — refusing to delete unknown directory."
  }
  $manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
  if ($manifest.runMarker -ne $ExpectedMarker) {
    throw "CLEANUP_REFUSED: Marker mismatch (expected='$ExpectedMarker' actual='$($manifest.runMarker)')."
  }
  if ($manifest.apiUrl) { Assert-LoopbackUrl -Name "manifest.apiUrl" -Value ([string]$manifest.apiUrl) }
  if ($manifest.webPid -and [int]$manifest.webPid -gt 0) {
    $proc = Get-Process -Id ([int]$manifest.webPid) -ErrorAction SilentlyContinue
    if ($proc) {
      # Verify PID + recorded start time + command line match before terminating!
      $startMatch = $true
      if ($manifest.webStartTimeUtc) {
        try {
          $actualStart = $proc.StartTime.ToUniversalTime()
          $expectedStart = [DateTime]::Parse([string]$manifest.webStartTimeUtc).ToUniversalTime()
          if ([Math]::Abs(($actualStart - $expectedStart).TotalSeconds) -gt 5) { $startMatch = $false }
        } catch { $startMatch = $false }
      }
      $cmdMatch = $true
      if ($IsWindows -or $env:OS -eq "Windows_NT") {
        $cim = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$manifest.webPid)" -ErrorAction SilentlyContinue
        $cmdMatch = ($cim -and $cim.CommandLine -match [regex]::Escape([string]$manifest.webPort))
      }
      if ($startMatch -and $cmdMatch) {
        Stop-Process -Id ([int]$manifest.webPid) -Force -ErrorAction Stop
        Start-Sleep -Milliseconds 300
        if (-not (Test-PortFree -Port ([int]$manifest.webPort))) {
          throw "CLEANUP_FAILED: Web port $($manifest.webPort) remained occupied after stopping PID $($manifest.webPid); ownership.json preserved."
        }
        Write-SafeLine "CLEANUP_WEB_STOPPED pid=$($manifest.webPid) portReleased=$($manifest.webPort)"
      } else {
        Write-SafeLine "CLEANUP_WEB_SKIPPED: PID $($manifest.webPid) identity/start-time no longer matches review web server."
      }
    }
  }
  if (Test-Path (Join-Path $RunDir "supabase\config.toml")) {
    $sbCmd = Get-Command supabase -ErrorAction SilentlyContinue
    if ($sbCmd) {
      try {
        & $sbCmd.Source stop --no-backup --workdir $RunDir 2>&1 | Out-Null
        Write-SafeLine "CLEANUP_STACK_STOPPED projectId=$($manifest.projectId)"
      } catch {
        Write-SafeLine "CLEANUP_STACK_WARN: supabase stop reported non-fatal error for $($manifest.projectId)"
      }
    }
  }
  Remove-Item -Recurse -Force $RunDir
  Write-SafeLine "CLEANUP_COMPLETE: runMarker=$ExpectedMarker removed=$RunDir"
}

# ── 1. Reject non-loopback ambient overrides BEFORE doing anything ────────────
foreach ($envName in @("LOCAL_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "LOCAL_DB_URL")) {
  Assert-LoopbackUrl -Name $envName -Value ([Environment]::GetEnvironmentVariable($envName))
}

if (-not $RunMarker) {
  if ($Mode -eq "Cleanup" -or $Mode -eq "Status") {
    throw "ABORT: -RunMarker is required for Mode=$Mode (refusing global cleanup or ambiguous status)."
  }
  $RunMarker = "rev_" + (Get-Date).ToUniversalTime().ToString("yyyyMMddHHmmss")
}
if ($RunMarker -notmatch '^[a-zA-Z0-9][a-zA-Z0-9_-]{3,48}$') {
  throw "ABORT: Invalid -RunMarker '$RunMarker' (use 4-49 alphanumeric, underscore, or hyphen characters)."
}

$defaultRoot = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "SKP-School-Review" } else { Join-Path ([System.IO.Path]::GetTempPath()) "SKP-School-Review" }
$RootDir = Assert-SafeWorkspaceDir -DirPath $(if ($BaseDir) { $BaseDir } else { $defaultRoot })
$RunDir = Assert-SafeWorkspaceDir -DirPath (Join-Path $RootDir $RunMarker)
$ProjectId = "skp-rev-" + ($RunMarker.ToLower() -replace '[^a-z0-9]', '-')
if ($ProjectId.Length -gt 48) { $ProjectId = $ProjectId.Substring(0, 48).TrimEnd('-') }

$tools = Get-ToolStatus
Write-SafeLine "=== SKP School OS 2.0 — Isolated School Review Launcher (Mode=$Mode RunMarker=$RunMarker) ==="
foreach ($k in $tools.Keys) {
  $t = $tools[$k]
  $tag = if ($t.Ok) { if ($t.Note) { "OK($($t.Note))" } else { "OK" } } else { if ($t.Note) { $t.Note } else { "MISSING" } }
  Write-SafeLine ("TOOL {0,-11} status={1} version={2}" -f $k, $tag, $(if ($t.Version) { $t.Version } else { "-" }))
}

$requiredForStart = @("pwsh7", "node", "npm", "docker", "supabase", "psql")
$blockers = @($requiredForStart | Where-Object { -not $tools[$_].Ok })
$portsToCheck = @($WebPort, $ApiPort, $DbPort, $StudioPort, $InbucketPort)

if ($Mode -eq "Preflight") {
  Write-SafeLine "SAFE_BASE_DIR=$RootDir"
  foreach ($p in $portsToCheck) {
    $free = Test-PortFree -Port $p
    Write-SafeLine "PORT $p free=$($free.ToString().ToLower())"
    if (-not $free) { $blockers += "port:$p" }
  }
  if (-not $SkipAdbCheck -and $tools["adb"].Ok) {
    $adbDevs = @(& $tools["adb"].Path devices 2>&1 | Select-Object -Skip 1 | Where-Object { $_ -match "\tdevice\s*$" })
    Write-SafeLine "ADB_CONNECTED_DEVICES=$($adbDevs.Count) (raw serials withheld)"
  }
  if ($blockers.Count -gt 0) {
    Write-SafeLine "PREFLIGHT_BLOCKED: $($blockers -join ', ')"
    Write-SafeLine "Install missing Windows prerequisites (Docker Desktop w/ running engine, Supabase CLI, PostgreSQL 17 client tools) before running -Mode Start."
    exit 2
  }
  Write-SafeLine "PREFLIGHT_OK: All required local isolated review prerequisites and ports are ready."
  exit 0
}

if ($Mode -eq "Status") {
  $manifestPath = Join-Path $RunDir "ownership.json"
  if (-not (Test-Path $manifestPath)) {
    Write-SafeLine "STATUS_MISSING: No active review run found for RunMarker=$RunMarker"
    exit 1
  }
  $m = Get-Content $manifestPath -Raw | ConvertFrom-Json
  Write-SafeLine "STATUS runMarker=$($m.runMarker) projectId=$($m.projectId) apiUrl=$($m.apiUrl) webUrl=http://127.0.0.1:$($m.webPort) webPid=$($m.webPid) createdAtUtc=$($m.createdAtUtc)"
  exit 0
}

if ($Mode -eq "Cleanup") {
  Remove-OwnedRun -RunDir $RunDir -ExpectedMarker $RunMarker
  exit 0
}

# ── Mode = Start (fails closed on any blocker, conflict, or bootstrap error) ──
if ($blockers.Count -gt 0) {
  Write-SafeLine "START_BLOCKED: $($blockers -join ', ')"
  exit 2
}
foreach ($p in $portsToCheck) {
  if (-not (Test-PortFree -Port $p)) {
    throw "PORT_CONFLICT: Loopback port $p is already in use! Pass alternate ports or stop the conflicting local process."
  }
}
if (Test-Path $RunDir) {
  throw "COLLISION_ABORT: Run directory '$RunDir' already exists. Choose a new -RunMarker or run -Mode Cleanup -RunMarker $RunMarker."
}

New-Item -ItemType Directory -Force $RunDir | Out-Null
Lock-DirectoryToCurrentUser -DirPath $RunDir
$ManifestPath = Join-Path $RunDir "ownership.json"
$CredsPath = Join-Path $RunDir "skp-review-credentials.json"
$BootSqlPath = Join-Path $RunDir "skp-bootstrap.sql"
$WebOutLog = Join-Path $RunDir "web-stdout.log"
$WebErrLog = Join-Path $RunDir "web-stderr.log"

$manifestObj = [ordered]@{
  runMarker = $RunMarker
  projectId = $ProjectId
  workDir = $RunDir
  apiUrl = "http://127.0.0.1:$ApiPort"
  dbHost = "127.0.0.1"
  dbPort = $DbPort
  webPort = $WebPort
  webPid = 0
  webStartTimeUtc = ""
  createdAtUtc = (Get-Date).ToUniversalTime().ToString("o")
}
[System.IO.File]::WriteAllText($ManifestPath, ($manifestObj | ConvertTo-Json), $Utf8NoBom)

$startedCleanly = $false
try {
  Write-SafeLine "1/5 Preparing unique disposable Supabase project '$ProjectId' outside OneDrive..."
  Write-TempSupabaseConfig -TargetWorkDir $RunDir -ProjectId $ProjectId

  Invoke-CheckedNative -FilePath $tools["supabase"].Path -Arguments @("start", "--workdir", $RunDir, "-x", "studio,imgproxy,vector,logflare") -Label "supabase start"
  Invoke-CheckedNative -FilePath $tools["supabase"].Path -Arguments @("db", "reset", "--workdir", $RunDir, "--no-seed") -Label "supabase db reset"

  $envLines = @(& $tools["supabase"].Path status --workdir $RunDir -o env 2>&1)
  if ($LASTEXITCODE -ne 0) { throw "STEP_FAILED: supabase status exited with code $LASTEXITCODE." }
  $map = @{}
  foreach ($line in $envLines) {
    if ($line -match '^([A-Z_]+)="?([^"]*)"?$') { $map[$Matches[1]] = $Matches[2] }
  }
  $localApi = [string]$map["API_URL"]
  $localAnon = [string]$map["ANON_KEY"]
  $localSr = [string]$map["SERVICE_ROLE_KEY"]
  $localDb = [string]$map["DB_URL"]
  if (-not $localApi -or -not $localAnon -or -not $localSr -or -not $localDb) {
    throw "STEP_FAILED: Incomplete local Supabase status env (missing API/ANON/SERVICE_ROLE/DB_URL)."
  }
  Assert-LoopbackUrl -Name "localApi" -Value $localApi
  Assert-LoopbackUrl -Name "localDb" -Value $localDb

  Write-SafeLine "2/5 Generating UTF-8 institution bootstrap SQL (--emit-sql) and applying with ON_ERROR_STOP=1..."
  $bootSql = & $tools["node"].Path (Join-Path $RepoRoot "tools\bootstrap\institution-bootstrap.mjs") "--emit-sql"
  if ($LASTEXITCODE -ne 0 -or -not $bootSql) { throw "STEP_FAILED: institution-bootstrap.mjs --emit-sql failed." }
  [System.IO.File]::WriteAllText($BootSqlPath, (($bootSql -join "`n") + "`n"), $Utf8NoBom)
  Invoke-CheckedNative -FilePath $tools["psql"].Path -Arguments @($localDb, "--no-password", "-v", "ON_ERROR_STOP=1", "-f", $BootSqlPath) -Label "psql bootstrap"

  $checkSql = "SELECT (SELECT count(*) FROM public.schools)||','||(SELECT count(*) FROM public.roles)||','||(SELECT count(*) FROM public.permissions)||','||(SELECT count(*) FROM public.role_permissions)||','||(SELECT count(*) FROM public.feature_flags);"
  $countsOut = (& $tools["psql"].Path $localDb "--no-password" "-t" "-A" "-v" "ON_ERROR_STOP=1" "-c" $checkSql 2>&1)
  if ($LASTEXITCODE -ne 0) { throw "STEP_FAILED: Bootstrap count verification query failed." }
  $countsStr = (@($countsOut) -join "").Trim()
  if ($countsStr -ne "1,24,117,303,19") {
    throw "BOOTSTRAP_MISMATCH: Expected 1,24,117,303,19 (schools,roles,perms,grants,flags), got '$countsStr'."
  }
  Write-SafeLine "BOOTSTRAP_VERIFIED counts=$countsStr"

  Write-SafeLine "3/5 Seeding isolated synthetic reviewer fixture (zero secrets printed)..."
  $env:LOCAL_SUPABASE_URL = $localApi
  $env:LOCAL_SUPABASE_ANON_KEY = $localAnon
  $env:LOCAL_SUPABASE_SERVICE_ROLE_KEY = $localSr
  $env:LOCAL_DB_URL = $localDb
  $env:RUN_MARKER = $RunMarker
  Invoke-CheckedNative -FilePath $tools["node"].Path -Arguments @((Join-Path $RepoRoot "tools\review\seed-school-review.mjs"), "--out=$CredsPath") -Label "seed-school-review"

  if (-not $NoStartWeb) {
    Write-SafeLine "4/5 Starting loopback Next.js review server on http://127.0.0.1:$WebPort (direct node.exe + next bin, log files, explicit local env)..."
    $nextBin = Join-Path $RepoRoot "frontend\node_modules\next\dist\bin\next"
    if (-not (Test-Path $nextBin)) {
      throw "STEP_FAILED: Next.js CLI binary not found at '$nextBin'. Run 'npm ci' inside frontend/ first."
    }
    # Start-Process with file redirection avoids Windows npm.cmd/.ps1 shim bugs AND stdout/stderr pipe deadlocks!
    $prevEnv = @{}
    $overrideEnv = @{
      "NEXT_PUBLIC_SUPABASE_URL" = $localApi
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" = $localAnon
      "SUPABASE_SECRET_KEY" = $localSr
      "NEXT_PUBLIC_APP_ORIGIN" = "http://127.0.0.1:$WebPort"
      "ENABLE_EXTERNAL_DELIVERY" = "false"
      "ENABLE_LIVE_FINANCE" = "false"
      "SKP_REVIEW_RUN_MARKER" = $RunMarker
      "NEXT_PUBLIC_API_URL" = ""
      "NEXTAUTH_URL" = ""
      "NEXTAUTH_SECRET" = ""
      "GOOGLE_CLIENT_ID" = ""
      "GOOGLE_CLIENT_SECRET" = ""
      "FINANCE_VAULT_KEY" = ""
      "GROQ_API_KEY" = ""
      "GMAIL_USER" = ""
      "GMAIL_APP_PASSWORD" = ""
    }
    foreach ($ek in $overrideEnv.Keys) {
      $prevEnv[$ek] = [Environment]::GetEnvironmentVariable($ek)
      [Environment]::SetEnvironmentVariable($ek, $overrideEnv[$ek])
    }
    try {
      $webProc = Start-Process -FilePath $tools["node"].Path `
        -ArgumentList @($nextBin, "dev", "-H", "127.0.0.1", "-p", [string]$WebPort) `
        -WorkingDirectory (Join-Path $RepoRoot "frontend") `
        -RedirectStandardOutput $WebOutLog `
        -RedirectStandardError $WebErrLog `
        -PassThru -NoNewWindow
    } finally {
      foreach ($ek in $prevEnv.Keys) {
        [Environment]::SetEnvironmentVariable($ek, $prevEnv[$ek])
      }
    }
    $manifestObj.webPid = $webProc.Id
    $manifestObj.webStartTimeUtc = $webProc.StartTime.ToUniversalTime().ToString("o")
    [System.IO.File]::WriteAllText($ManifestPath, ($manifestObj | ConvertTo-Json), $Utf8NoBom)

    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
      Start-Sleep -Seconds 1
      if ($webProc.HasExited) { throw "STEP_FAILED: Review web server exited early (code $($webProc.ExitCode)). See $WebErrLog" }
      try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$WebPort/api/v1/health" -TimeoutSec 2
        if ($resp.status -eq "ok" -and $resp.supabaseReachable -eq $true -and $resp.deliveryMode -eq "disabled") {
          $ready = $true
          break
        }
      } catch { }
    }
    if (-not $ready) { throw "STEP_FAILED: Review web server did not reach healthy state on http://127.0.0.1:$WebPort." }

    # Prove browser/API server and local disposable DB match the EXACT run-specific seeded fixture!
    $credsObj = Get-Content $CredsPath -Raw | ConvertFrom-Json
    $shortTag = $RunMarker.Substring([Math]::Max(0, $RunMarker.Length - 4)).ToUpper()
    $markerVerifySql = "SELECT count(*) FROM public.job_applications WHERE reference_code = 'APP-REV-$shortTag';"
    $markerCount = (@(& $tools["psql"].Path $localDb "--no-password" "-t" "-A" "-v" "ON_ERROR_STOP=1" "-c" $markerVerifySql 2>&1) -join "").Trim()
    if ($markerCount -ne "1" -or $credsObj.runMarker -ne $RunMarker) {
      throw "FIXTURE_VERIFY_FAILED: Expected run-specific fixture APP-REV-$shortTag count=1, got '$markerCount'."
    }
    $pubCheck = Invoke-RestMethod -Uri "http://127.0.0.1:$WebPort/api/v1/public/school" -TimeoutSec 5
    if (-not $pubCheck.success) {
      throw "FIXTURE_VERIFY_FAILED: Local web server /api/v1/public/school failed."
    }
    Write-SafeLine "5/5 Review stack READY -> http://127.0.0.1:$WebPort (marker=$RunMarker fixture=APP-REV-$shortTag api=$localApi deliveryMode=disabled liveFinance=false)"
  } else {
    Write-SafeLine "4/5 -NoStartWeb specified (stack + bootstrap + fixture ready at api=$localApi)."
  }

  $startedCleanly = $true
  Write-SafeLine "PRIVATE_CREDS_FILE=$CredsPath (ACL locked to current user; NEVER share or commit)"
  Write-SafeLine "CLEANUP_CMD=.\tools\review\run-school-review.ps1 -Mode Cleanup -RunMarker $RunMarker"
} finally {
  if (-not $startedCleanly) {
    Write-SafeLine "ROLLING_BACK_FAILED_START runMarker=$RunMarker"
    try { Remove-OwnedRun -RunDir $RunDir -ExpectedMarker $RunMarker } catch { Write-SafeLine "ROLLBACK_WARN: $($_.Exception.Message)" }
  }
}
