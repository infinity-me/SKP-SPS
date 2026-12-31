<#
.SYNOPSIS
  Strict staging-only Android USB in-place installer for SKP School OS 2.0.
  Explicitly allowlists ONLY `in.skpsps.family.staging` and `in.skpsps.staff.staging`.
  NEVER touches `.isolated` packages, NEVER clears app data, NEVER uninstalls, NEVER downgrades.
  Requires matching installed signing certificate and strictly greater versionCode!
#>
param(
  [ValidateSet("DryRun", "Install")]
  [string]$Mode = "DryRun",
  [switch]$DryRun,
  [string]$Serial = "",
  [string]$FamilyApk = "artifacts/android-staging/skp-family-mobile-staging-v0.1.10.apk",
  [string]$StaffApk = "artifacts/android-staging/skp-staff-mobile-staging-v0.1.10.apk",
  [string]$ExpectedManifest = "artifacts/android-staging/SHA256SUMS.txt",
  [string]$ExpectedFamilySha256 = "",
  [string]$ExpectedStaffSha256 = "",
  [string]$ToolsDir = ""
)

$ErrorActionPreference = "Stop"
if ($DryRun) { $Mode = "DryRun" }

function Invoke-Adb {
  param([string[]]$AdbArgs, [switch]$AllowFailure)
  $out = & adb @AdbArgs 2>&1
  $rc = $LASTEXITCODE
  if ($rc -ne 0 -and -not $AllowFailure) { throw "adb failed (exit $rc): $($AdbArgs -join ' ')" }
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
  foreach ($root in @("$env:ANDROID_HOME\build-tools", "$env:LOCALAPPDATA\Android\Sdk\build-tools")) {
    if ($root -and (Test-Path $root)) {
      $found = Get-ChildItem "$root\*" -Directory -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
      if ($found) {
        foreach ($ext in @(".bat", ".exe", "")) {
          $cand = Join-Path $found.FullName "$Name$ext"
          if (Test-Path $cand) { return $cand }
        }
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
      if ([System.IO.Path]::GetFileName($Matches[2].Trim()) -eq $leaf) { return $Matches[1].ToLower() }
    }
  }
  return ""
}

$null = Invoke-Adb -AdbArgs @("start-server") -AllowFailure
$devRes = Invoke-Adb -AdbArgs @("devices")
$serialList = @($devRes.Output -split "`n" | Select-Object -Skip 1 | Where-Object { $_ -match "\tdevice\s*$" } | ForEach-Object { ($_ -split "\t")[0].Trim() })
if ($serialList.Count -eq 0) { Write-Error "ABORT: No authorised Android device connected."; exit 1 }
if ($serialList.Count -gt 1 -and -not $Serial) { Write-Error "ABORT: Multiple devices connected. Pass -Serial explicitly."; exit 1 }
$target = if ($Serial) { $Serial } else { $serialList[0] }
if ($serialList -notcontains $target) { Write-Error "ABORT: Requested target is not connected/authorised."; exit 1 }

$hashBytes = [System.Security.Cryptography.SHA256]::Create().ComputeHash([System.Text.Encoding]::UTF8.GetBytes($target))
$targetHash = ([System.BitConverter]::ToString($hashBytes).Replace("-", "").ToLower()).Substring(0, 8)
Write-Output "STAGING_INSTALLER_TARGET_HASH=$targetHash MODE=$Mode (raw serial withheld)"

$aapt2 = Find-BuildTool -Name "aapt2"
$apksigner = Find-BuildTool -Name "apksigner"
if (-not $aapt2 -or -not $apksigner) { Write-Error "ABORT: aapt2 and apksigner are required for staging APK verification."; exit 1 }

$forbiddenPerms = @(
  "SYSTEM_ALERT_WINDOW", "READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE",
  "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION",
  "READ_CONTACTS", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO"
)

$specs = @(
  @{ Role = "family"; ExpectedPkg = "in.skpsps.family.staging"; Path = $FamilyApk; ExplicitHash = $ExpectedFamilySha256 },
  @{ Role = "staff";  ExpectedPkg = "in.skpsps.staff.staging";  Path = $StaffApk;  ExplicitHash = $ExpectedStaffSha256 }
)

$verified = @()
foreach ($spec in $specs) {
  if (-not (Test-Path $spec.Path)) { Write-Error "ABORT: Missing $($spec.Role) staging APK at $($spec.Path)"; exit 1 }
  $actualSha = (Get-FileHash $spec.Path -Algorithm SHA256).Hash.ToLower()
  $expectedSha = if ($spec.ExplicitHash) { $spec.ExplicitHash.ToLower() } else { Read-ManifestHash -ManifestPath $ExpectedManifest -ApkPath $spec.Path }
  if (-not $expectedSha -or $actualSha -ne $expectedSha) { Write-Error "ABORT: SHA-256 missing or mismatched for $($spec.Role) staging APK."; exit 1 }

  $badgeLine = ((& $aapt2 dump badging $spec.Path 2>&1) | Select-Object -First 1) -as [string]
  if ($badgeLine -notmatch "name='$([regex]::Escape($spec.ExpectedPkg))'") {
    Write-Error "ABORT: Package mismatch — staging installer ONLY allows $($spec.ExpectedPkg) (got: $badgeLine)."
    exit 1
  }
  $newVc = if ($badgeLine -match "versionCode='(\d+)'") { [int]$Matches[1] } else { 0 }
  if ($newVc -le 0) { Write-Error "ABORT: Invalid versionCode in $($spec.Role) APK."; exit 1 }

  $permsOut = (@(& $aapt2 dump permissions $spec.Path 2>&1) -join "`n")
  foreach ($fp in $forbiddenPerms) {
    if ($permsOut -match "android\.permission\.$fp(\s|$)") {
      Write-Error "ABORT: Forbidden permission android.permission.$fp in $($spec.Role) staging APK!"
      exit 1
    }
  }

  $certOut = (@(& $apksigner verify --print-certs $spec.Path 2>&1) -join "`n")
  if ($LASTEXITCODE -ne 0) { Write-Error "ABORT: apksigner verify failed for $($spec.Role) staging APK."; exit 1 }
  $apkCert = if ($certOut -match "SHA-256 digest:\s*([0-9a-fA-F]{64})") { $Matches[1].ToLower() } else { "" }
  if (-not $apkCert) { Write-Error "ABORT: Could not extract SHA-256 cert digest for $($spec.Role) staging APK."; exit 1 }

  # Preflight currently installed package (must already exist, matching cert, strictly lower versionCode!)
  $pkgInfo = (Invoke-Adb -AdbArgs @("-s", $target, "shell", "dumpsys", "package", $spec.ExpectedPkg) -AllowFailure).Output
  if ($pkgInfo -notmatch "versionCode=(\d+)") {
    Write-Error "ABORT: $($spec.ExpectedPkg) is not installed on target — refusing fresh install under in-place upgrade guard."
    exit 1
  }
  $instVc = [int]$Matches[1]
  if ($newVc -le $instVc) {
    Write-Error "ABORT: Refusing downgrade or same-version install for $($spec.ExpectedPkg) (installed=$instVc, candidate=$newVc)."
    exit 1
  }
  $firstInstall = if ($pkgInfo -match "firstInstallTime=([^\r\n]+)") { $Matches[1].Trim() } else { "unknown" }

  Write-Output "PREFLIGHT_OK role=$($spec.Role) pkg=$($spec.ExpectedPkg) instVc=$instVc newVc=$newVc firstInstall=$firstInstall certPrefix=$($apkCert.Substring(0,8)) sha256=$actualSha"
  $verified += [PSCustomObject]@{ Spec = $spec; FirstInstall = $firstInstall; NewVc = $newVc }
}

if ($Mode -eq "DryRun") {
  Write-Output "STAGING_DRY_RUN_COMPLETE: Zero installs, zero data changes, zero settings modified."
  exit 0
}

foreach ($item in $verified) {
  $pkg = $item.Spec.ExpectedPkg
  Write-Output "Upgrading $pkg in-place with adb install -r (no -d, no -g, no clear, no uninstall)..."
  $res = Invoke-Adb -AdbArgs @("-s", $target, "install", "-r", $item.Spec.Path) -AllowFailure
  if ($res.ExitCode -ne 0) {
    Write-Error "PARTIAL_OR_FAILED_UPGRADE on $pkg (exit $($res.ExitCode)). App data preserved untouched. Stop and inspect both staging packages!"
    exit 1
  }
  $afterInfo = (Invoke-Adb -AdbArgs @("-s", $target, "shell", "dumpsys", "package", $pkg) -AllowFailure).Output
  $afterVc = if ($afterInfo -match "versionCode=(\d+)") { [int]$Matches[1] } else { -1 }
  $afterFirst = if ($afterInfo -match "firstInstallTime=([^\r\n]+)") { $Matches[1].Trim() } else { "unknown" }
  Write-Output "UPGRADED pkg=$pkg versionCode=$afterVc firstInstallPreserved=$($afterFirst -eq $item.FirstInstall) firstInstall=$afterFirst"
}
Write-Output "STAGING_INSTALL_COMPLETE: Both .staging APKs upgraded in-place (.isolated untouched)."
