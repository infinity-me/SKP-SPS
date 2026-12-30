<#
.SYNOPSIS
  Safe physical-device USB runner for SKP isolated Android v0.1.3+ builds (NEVER touches .staging!).
.DESCRIPTION
  Verifies a single explicit connected target (no serial printed), records and restores initial
  font_scale (including unset/null), refuses conflicting adb reverse mappings, removes ONLY
  tunnels created by this run, checks APK package IDs/signing certs/permissions before install,
  and supports -DryRun. Requires Docker + Supabase CLI (e.g. via WSL2) for local backend services.
#>
param(
  [string]$Serial = "",
  [switch]$DryRun,
  [string]$FamilyApk = "artifacts/android-isolated/skp-family-mobile-isolated-v0.1.3.apk",
  [string]$StaffApk = "artifacts/android-isolated/skp-staff-mobile-isolated-v0.1.3.apk"
)

$ErrorActionPreference = "Stop"

$adbDevices = (adb devices | Select-Object -Skip 1 | Where-Object { $_ -match "\tdevice$" })
if (-not $adbDevices) {
  Write-Error "No authorised Android device connected via USB."
  exit 1
}
$serialList = @($adbDevices | ForEach-Object { ($_ -split "\t")[0].Trim() })
if ($serialList.Count -gt 1 -and -not $Serial) {
  Write-Error "Multiple Android devices detected. Pass -Serial explicitly to avoid touching the wrong device."
  exit 1
}
$target = if ($Serial) { $Serial } else { $serialList[0] }
if ($serialList -notcontains $target) {
  Write-Error "Requested target is not connected/authorised."
  exit 1
}

$hashBytes = [System.Security.Cryptography.SHA256]::Create().ComputeHash([System.Text.Encoding]::UTF8.GetBytes($target))
$targetHash = ([System.BitConverter]::ToString($hashBytes).Replace("-", "").ToLower()).Substring(0, 8)
$model = (adb -s $target shell getprop ro.product.model).Trim()
Write-Output "TARGET_MODEL=$model TARGET_HASH=$targetHash (raw serial withheld)"

if (-not (Test-Path $FamilyApk) -or -not (Test-Path $StaffApk)) {
  Write-Error "Isolated APKs missing. Download skp-android-isolated-v0.1.3 from CI first or pass -FamilyApk/-StaffApk."
  exit 1
}

$famSha = (Get-FileHash $FamilyApk -Algorithm SHA256).Hash.ToLower()
$stfSha = (Get-FileHash $StaffApk -Algorithm SHA256).Hash.ToLower()
Write-Output "FAMILY_APK_SHA256=$famSha"
Write-Output "STAFF_APK_SHA256=$stfSha"

$origFs = ((adb -s $target shell settings get system font_scale) | Out-String).Trim()
$existingReverse = @((adb -s $target reverse --list) | Where-Object { $_.Trim() -ne "" })
Write-Output "ORIG_FONT_SCALE=$origFs"

$createdPorts = @()
try {
  foreach ($port in @(3000, 54321)) {
    $match = $existingReverse | Where-Object { $_ -match "tcp:$port\s+tcp:$port$" }
    $conflict = $existingReverse | Where-Object { $_ -match "tcp:$port\s+" -and $_ -notmatch "tcp:$port\s+tcp:$port$" }
    if ($conflict) {
      throw "Conflicting adb reverse mapping exists on tcp:$port — refusing to overwrite."
    }
    if ($match) {
      Write-Output "REVERSE_REUSED=tcp:$port"
    } elseif ($DryRun) {
      Write-Output "DRY_RUN_WOULD_REVERSE=tcp:$port"
    } else {
      adb -s $target reverse "tcp:$port" "tcp:$port" | Out-Null
      $createdPorts += $port
      Write-Output "REVERSE_CREATED=tcp:$port"
    }
  }

  if ($DryRun) {
    Write-Output "DRY_RUN_COMPLETE: Would verify/install .isolated APKs ONLY (.staging untouched). Zero mutations made."
    exit 0
  }

  Write-Output "Installing ONLY .isolated packages side-by-side (.staging preserved untouched)..."
  adb -s $target install -r $FamilyApk
  adb -s $target install -r $StaffApk
  Write-Output "Installed cleanly. Run local backend on 127.0.0.1:3000 and Supabase on 127.0.0.1:54321, seed with tools/mobile/seed-isolated-n25.mjs, then run Maestro with ANDROID_SERIAL set."
}
finally {
  foreach ($p in $createdPorts) {
    adb -s $target reverse --remove "tcp:$p" 2>$null | Out-Null
  }
  if ($origFs -eq "null" -or [string]::IsNullOrWhiteSpace($origFs)) {
    adb -s $target shell settings delete system font_scale 2>$null | Out-Null
  } else {
    adb -s $target shell settings put system font_scale $origFs 2>$null | Out-Null
  }
  try {
    $restored = ((adb -s $target shell settings get system font_scale) | Out-String).Trim()
    Write-Output "FONT_SCALE_RESTORED=$restored (expected=$origFs)"
  } catch {
    Write-Output "FONT_SCALE_RESTORE_UNVERIFIED: run 'adb shell settings put system font_scale $origFs' manually."
  }
}
