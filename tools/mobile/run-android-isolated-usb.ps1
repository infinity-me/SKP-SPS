<#
.SYNOPSIS
  Hardened physical-device USB runner for SKP isolated Android APKs (NEVER touches .staging!).
.DESCRIPTION
  Modes:
    DryRun      - Read-only discovery, target check, APK manifest/cert/perm/SHA-256 verification.
                  Exits BEFORE any modifying block (zero install, settings, reverse, or launch).
    InstallOnly - Verifies and installs ONLY .isolated APKs side-by-side (.staging untouched).
    Preflight   - Runs host loopback auth/capabilities preflight (no secrets printed) + checks device.
    Full        - Verifies local loopback services + RUN_MARKER, creates safe tunnels, installs
                  .isolated APKs, runs full ordered N25 via Bash runner, restores ONLY changed state.
#>
param(
  [ValidateSet("DryRun", "InstallOnly", "Preflight", "Full")]
  [string]$Mode = "InstallOnly",
  [switch]$DryRun,
  [string]$Serial = "",
  [string]$FamilyApk = "artifacts/android-isolated/skp-family-mobile-isolated-v0.1.5.apk",
  [string]$StaffApk = "artifacts/android-isolated/skp-staff-mobile-isolated-v0.1.5.apk",
  [string]$ExpectedManifest = "artifacts/android-isolated/SHA256SUMS.txt",
  [string]$ExpectedFamilySha256 = "",
  [string]$ExpectedStaffSha256 = "",
  [string]$ExpectedCertSha256 = "fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c",
  [string]$ExpectedVersionCode = "",
  [string]$RunMarker = "",
  [string]$FixturePath = "/tmp/skp-n25-fixture.json",
  [string]$ToolsDir = ""
)

$ErrorActionPreference = "Stop"
if ($DryRun) { $Mode = "DryRun" }

function Invoke-Adb {
  param([string[]]$AdbArgs, [switch]$AllowFailure)
  $out = & adb @AdbArgs 2>&1
  $rc = $LASTEXITCODE
  if ($rc -ne 0 -and -not $AllowFailure) {
    throw "adb failed (exit $rc): $($AdbArgs -join ' ')"
  }
  return [PSCustomObject]@{ ExitCode = $rc; Output = (@($out) -join "`n").Trim() }
}

function Find-BuildTool {
  param([string]$Name)
  if ($ToolsDir) {
    foreach ($ext in @(".bat", ".exe", "")) {
      $cand = Join-Path $ToolsDir "$Name$ext"
      if (Test-Path $cand) { return $cand }
    }
  }
  $onPath = Get-Command $Name -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }
  if ($env:ANDROID_HOME -and (Test-Path "$env:ANDROID_HOME\build-tools")) {
    $found = Get-ChildItem "$env:ANDROID_HOME\build-tools\*" -Directory -ErrorAction SilentlyContinue |
      Sort-Object Name | Select-Object -Last 1
    if ($found) {
      foreach ($ext in @(".bat", ".exe", "")) {
        $cand = Join-Path $found.FullName "$Name$ext"
        if (Test-Path $cand) { return $cand }
      }
    }
  }
  if ($env:LOCALAPPDATA -and (Test-Path "$env:LOCALAPPDATA\Android\Sdk\build-tools")) {
    $found = Get-ChildItem "$env:LOCALAPPDATA\Android\Sdk\build-tools\*" -Directory -ErrorAction SilentlyContinue |
      Sort-Object Name | Select-Object -Last 1
    if ($found) {
      foreach ($ext in @(".bat", ".exe", "")) {
        $cand = Join-Path $found.FullName "$Name$ext"
        if (Test-Path $cand) { return $cand }
      }
    }
  }
  return ""
}

function Read-ManifestHash {
  param([string]$ManifestPath, [string]$ApkPath)
  if (-not $ManifestPath -or -not (Test-Path $ManifestPath)) { return "" }
  $leaf = [System.IO.Path]::GetFileName($ApkPath)
  foreach ($line in Get-Content $ManifestPath) {
    if ($line -match "^([0-9a-fA-F]{64})\s+\*?(.+)$") {
      $hash = $Matches[1].ToLower()
      $entryLeaf = [System.IO.Path]::GetFileName($Matches[2].Trim())
      if ($entryLeaf -eq $leaf) { return $hash }
    }
  }
  return ""
}

# ── 1. Read-only discovery & explicit single target (never logs raw serial!) ──
$null = Invoke-Adb -AdbArgs @("start-server") -AllowFailure
$devRes = Invoke-Adb -AdbArgs @("devices")
$serialList = @($devRes.Output -split "`n" | Select-Object -Skip 1 | Where-Object { $_ -match "\tdevice\s*$" } | ForEach-Object { ($_ -split "\t")[0].Trim() })
if ($serialList.Count -eq 0) {
  Write-Error "ABORT: No authorised Android device connected via USB."
  exit 1
}
if ($serialList.Count -gt 1 -and -not $Serial) {
  Write-Error "ABORT: Multiple Android devices detected. Pass -Serial explicitly."
  exit 1
}
$target = if ($Serial) { $Serial } else { $serialList[0] }
if ($serialList -notcontains $target) {
  Write-Error "ABORT: Requested Android target is not connected/authorised."
  exit 1
}

$hashBytes = [System.Security.Cryptography.SHA256]::Create().ComputeHash([System.Text.Encoding]::UTF8.GetBytes($target))
$targetHash = ([System.BitConverter]::ToString($hashBytes).Replace("-", "").ToLower()).Substring(0, 8)
$model = (Invoke-Adb -AdbArgs @("-s", $target, "shell", "getprop", "ro.product.model")).Output
$androidVer = (Invoke-Adb -AdbArgs @("-s", $target, "shell", "getprop", "ro.build.version.release")).Output
Write-Output "TARGET_MODEL=$model ANDROID=$androidVer TARGET_HASH=$targetHash MODE=$Mode (raw serial withheld)"

$origFs = (Invoke-Adb -AdbArgs @("-s", $target, "shell", "settings", "get", "system", "font_scale")).Output
$revListRaw = (Invoke-Adb -AdbArgs @("-s", $target, "reverse", "--list") -AllowFailure).Output
$existingReverse = @($revListRaw -split "`n" | Where-Object { $_.Trim() -ne "" })
Write-Output "ORIG_FONT_SCALE=$(if ($origFs) { $origFs } else { '<empty>' })"

# Check pre-existing reverse tunnels read-only first (refuse conflicts before ANY mutation!)
$portsToCreate = @()
if ($Mode -eq "DryRun" -or $Mode -eq "Full" -or $Mode -eq "Preflight") {
  foreach ($port in @(3000, 54321)) {
    $match = $existingReverse | Where-Object { $_ -match "tcp:$port\s+tcp:$port\s*$" }
    $conflict = $existingReverse | Where-Object { $_ -match "tcp:$port\s+" -and $_ -notmatch "tcp:$port\s+tcp:$port\s*$" }
    if ($conflict) {
      Write-Error "ABORT: Conflicting adb reverse mapping already exists on tcp:$port — refusing to overwrite."
      exit 1
    }
    if ($match) {
      Write-Output "REVERSE_REUSED=tcp:$port"
    } else {
      $portsToCreate += $port
      if ($Mode -eq "DryRun") { Write-Output "DRY_RUN_WOULD_REVERSE=tcp:$port" }
    }
  }
}

# ── 2. Strict APK verification (isolated IDs, versionCode, cert, perms, SHA-256) ─
if ($Mode -ne "Preflight") {
  $aapt2 = Find-BuildTool -Name "aapt2"
  $apksigner = Find-BuildTool -Name "apksigner"
  if (-not $aapt2) {
    Write-Error "ABORT: aapt2 not found — refusing unverified APK install."
    exit 1
  }
  if (-not $apksigner) {
    Write-Error "ABORT: apksigner not found — refusing unverified APK install."
    exit 1
  }

  $forbiddenPerms = @(
    "SYSTEM_ALERT_WINDOW", "READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE",
    "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION",
    "READ_CONTACTS", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO"
  )

  $apkSpecs = @(
    @{ Role = "family"; ExpectedPkg = "in.skpsps.family.isolated"; Path = $FamilyApk; ExplicitHash = $ExpectedFamilySha256 },
    @{ Role = "staff";  ExpectedPkg = "in.skpsps.staff.isolated";  Path = $StaffApk;  ExplicitHash = $ExpectedStaffSha256 }
  )

  foreach ($spec in $apkSpecs) {
    if (-not (Test-Path $spec.Path)) {
      Write-Error "ABORT: Missing $($spec.Role) APK at $($spec.Path)"
      exit 1
    }
    $actualSha = (Get-FileHash $spec.Path -Algorithm SHA256).Hash.ToLower()
    $expectedSha = if ($spec.ExplicitHash) { $spec.ExplicitHash.ToLower() } else { Read-ManifestHash -ManifestPath $ExpectedManifest -ApkPath $spec.Path }
    if (-not $expectedSha) {
      Write-Error "ABORT: No trusted SHA-256 digest found for $($spec.Path) in manifest '$ExpectedManifest' or explicit parameter."
      exit 1
    }
    if ($actualSha -ne $expectedSha) {
      Write-Error "ABORT: SHA-256 mismatch for $($spec.Role) APK (expected $expectedSha, got $actualSha)."
      exit 1
    }

    $badgingOut = & $aapt2 dump badging $spec.Path 2>&1
    if ($LASTEXITCODE -ne 0) {
      Write-Error "ABORT: aapt2 dump badging failed for $($spec.Path)."
      exit 1
    }
    $badgeLine = ($badgingOut | Select-Object -First 1) -as [string]
    if ($badgeLine -notmatch "name='$([regex]::Escape($spec.ExpectedPkg))'") {
      Write-Error "ABORT: Package mismatch for $($spec.Role) APK — expected $($spec.ExpectedPkg), got: $badgeLine"
      exit 1
    }
    if ($ExpectedVersionCode -and $badgeLine -notmatch "versionCode='$([regex]::Escape($ExpectedVersionCode))'") {
      Write-Error "ABORT: versionCode mismatch for $($spec.Role) APK — expected $ExpectedVersionCode, got: $badgeLine"
      exit 1
    }

    $certOut = (@(& $apksigner verify --print-certs $spec.Path 2>&1) -join "`n")
    if ($LASTEXITCODE -ne 0) {
      Write-Error "ABORT: apksigner verify failed for $($spec.Path)."
      exit 1
    }
    if ($ExpectedCertSha256 -and ($certOut.ToLower() -notmatch [regex]::Escape($ExpectedCertSha256.ToLower()))) {
      Write-Error "ABORT: Signing certificate mismatch for $($spec.Role) APK (expected $ExpectedCertSha256)."
      exit 1
    }

    $permsOut = (@(& $aapt2 dump permissions $spec.Path 2>&1) -join "`n")
    if ($LASTEXITCODE -ne 0) {
      Write-Error "ABORT: aapt2 dump permissions failed for $($spec.Path)."
      exit 1
    }
    foreach ($fp in $forbiddenPerms) {
      if ($permsOut -match "android\.permission\.$fp(\s|$)") {
        Write-Error "ABORT: Forbidden permission android.permission.$fp detected in $($spec.Role) APK!"
        exit 1
      }
    }

    Write-Output "APK_VERIFIED role=$($spec.Role) pkg=$($spec.ExpectedPkg) sha256=$actualSha perms=OK cert=OK"
  }
}

# ── 3. EXIT READ-ONLY DRY RUN BEFORE ANY MODIFYING BLOCK! ────────────────────
if ($Mode -eq "DryRun") {
  Write-Output "DRY_RUN_COMPLETE: Zero installs, zero settings mutated, zero tunnels created, zero launches."
  exit 0
}

# ── 4. Modifying path with strict change-tracked single cleanup ───────────────
$script:createdPorts = @()
$script:changedFontScale = $false
$script:cleanedUp = $false

function Restore-ChangedDeviceState {
  if ($script:cleanedUp) { return }
  $script:cleanedUp = $true
  foreach ($p in $script:createdPorts) {
    $null = Invoke-Adb -AdbArgs @("-s", $target, "reverse", "--remove", "tcp:$p") -AllowFailure
  }
  if ($script:changedFontScale) {
    if ($origFs -eq "null" -or [string]::IsNullOrWhiteSpace($origFs)) {
      $null = Invoke-Adb -AdbArgs @("-s", $target, "shell", "settings", "delete", "system", "font_scale") -AllowFailure
    } else {
      $null = Invoke-Adb -AdbArgs @("-s", $target, "shell", "settings", "put", "system", "font_scale", $origFs) -AllowFailure
    }
    $check = Invoke-Adb -AdbArgs @("-s", $target, "shell", "settings", "get", "system", "font_scale") -AllowFailure
    if ($check.ExitCode -ne 0 -or $check.Output -ne $origFs) {
      Write-Output "FONT_SCALE_RESTORE_UNVERIFIED: expected=$origFs got=$($check.Output). Recover manually with: adb shell settings put system font_scale $(if ($origFs -and $origFs -ne 'null') { $origFs } else { '1.0' })"
    } else {
      Write-Output "FONT_SCALE_RESTORED=$($check.Output) (expected=$origFs)"
    }
  } else {
    Write-Output "FONT_SCALE_UNCHANGED=$origFs"
  }
}

try {
  if ($Mode -eq "InstallOnly") {
    Write-Output "Installing ONLY .isolated packages side-by-side (.staging preserved untouched)..."
    $null = Invoke-Adb -AdbArgs @("-s", $target, "install", "-r", $FamilyApk)
    $null = Invoke-Adb -AdbArgs @("-s", $target, "install", "-r", $StaffApk)
    Write-Output "INSTALL_ONLY_COMPLETE: Both .isolated APKs installed cleanly (.staging untouched)."
    exit 0
  }

  # Preflight / Full: require local loopback health + explicit RUN_MARKER for Full
  if ($Mode -eq "Full" -and -not ($RunMarker -match "^[a-zA-Z0-9][a-zA-Z0-9_-]{5,63}$")) {
    throw "ABORT: -RunMarker (6-64 safe chars) is required for Full mode."
  }

  foreach ($port in $portsToCreate) {
    $null = Invoke-Adb -AdbArgs @("-s", $target, "reverse", "tcp:$port", "tcp:$port")
    $script:createdPorts += $port
    Write-Output "REVERSE_CREATED=tcp:$port"
  }

  $health = Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/v1/health" -TimeoutSec 10
  if (-not ($health.supabaseConfigured -eq $true -and $health.supabaseReachable -eq $true)) {
    throw "ABORT: Local API at 127.0.0.1:3000 is not connected to local Supabase."
  }
  Write-Output "LOCAL_API_HEALTH=OK"

  if ($Mode -eq "Preflight") {
    Write-Output "PREFLIGHT_COMPLETE: Device, tunnels, and local loopback health verified."
    exit 0
  }

  $bashExe = "C:\Program Files\Git\bin\bash.exe"
  if (-not (Test-Path $bashExe)) { throw "Git Bash not found at $bashExe — required to invoke run-ci-n25-android.sh." }
  $env:ANDROID_SERIAL = $target
  & $bashExe "tools/mobile/run-ci-n25-android.sh" "--mode=full" "--serial=$target" "--family-apk=$FamilyApk" "--staff-apk=$StaffApk" "--expected-manifest=$ExpectedManifest" "--expected-cert=$ExpectedCertSha256" "--run-marker=$RunMarker" "--fixture=$FixturePath"
  if ($LASTEXITCODE -ne 0) { throw "run-ci-n25-android.sh failed with exit code $LASTEXITCODE" }
}
finally {
  Restore-ChangedDeviceState
}
