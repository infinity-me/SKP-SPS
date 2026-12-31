$ErrorActionPreference = "Stop"

# 1. Configure JDK 21 + Android SDK + public-only staging environment (zero secrets printed or bundled!)
if (-not $env:JAVA_HOME -and (Test-Path "C:\Program Files\Android\Android Studio\jbr")) {
  $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
  $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
}
if (-not $env:ANDROID_HOME) {
  $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
}
$env:EXPO_PUBLIC_APP_ENV = "staging"
if (-not $env:EXPO_PUBLIC_API_BASE_URL) {
  $env:EXPO_PUBLIC_API_BASE_URL = "https://skp-school-os-staging.mauryaman2005.workers.dev"
}
if (Test-Path "frontend\.env.local") {
  Get-Content "frontend\.env.local" | ForEach-Object {
    if (-not $env:EXPO_PUBLIC_SUPABASE_URL -and $_ -match '^NEXT_PUBLIC_SUPABASE_URL=(.+)$') {
      $env:EXPO_PUBLIC_SUPABASE_URL = $matches[1].Trim()
    }
    if (-not $env:EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY -and $_ -match '^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=(.+)$') {
      $env:EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $matches[1].Trim()
    }
  }
}

# Require mandatory SDK verification tools BEFORE building (fail closed — never skip audit!)
$aapt2Obj = Get-ChildItem "$env:ANDROID_HOME\build-tools\*\aapt2.exe" -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
$apksignerObj = Get-ChildItem "$env:ANDROID_HOME\build-tools\*\apksigner.bat" -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
if (-not $aapt2Obj -or -not (Test-Path $aapt2Obj.FullName)) {
  throw "ABORT: aapt2.exe not found under $env:ANDROID_HOME\build-tools — refusing unverified staging build."
}
if (-not $apksignerObj -or -not (Test-Path $apksignerObj.FullName)) {
  throw "ABORT: apksigner.bat not found under $env:ANDROID_HOME\build-tools — refusing unverified staging build."
}
$aapt2 = $aapt2Obj.FullName
$apksigner = $apksignerObj.FullName

# Enforce strict target validator (zero smoke-only bypass!)
node tools/mobile/validate-target.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$repoRoot = (Get-Location).Path
$sourceSha = (& git rev-parse HEAD 2>$null).Trim()
$outDir = Join-Path $repoRoot "artifacts\android-staging"
if (Test-Path $outDir) { Remove-Item -Recurse -Force $outDir }
New-Item -ItemType Directory -Force $outDir | Out-Null

# 2. Export Hermes bundles & scan for secrets or loopback leaks before native build
foreach ($app in @("family-mobile", "staff-mobile")) {
  npm run export:android --workspace="skp-$app"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
node -e "const fs=require('fs'),path=require('path'); const bad=[/SUPABASE_SECRET/i,/service_role/i,/sb_secret_/,/GROQ_API_KEY/i,/GEMINI_API_KEY/i,/GOOGLE_CLIENT_SECRET/i,/NEXTAUTH_SECRET/i,/127\.0\.0\.1:3000/,/10\.0\.2\.2:3000/,/localhost:5000/]; let hits=0; for(const root of ['apps/family-mobile/dist-android','apps/staff-mobile/dist-android']){const walk=(d)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name); if(e.isDirectory()) walk(p); else if(/\.(hbc|js|json)$/.test(e.name)){const c=fs.readFileSync(p,'latin1'); for(const r of bad){if(r.test(c)){console.log('HIT',r,p); hits++;}}}}}; walk(root);} console.log('MOBILE_STAGING_BUNDLE_SECRET_HITS='+hits); if(hits>0) process.exit(1);"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. Prebuild, enforce manifest security & permission allowlist, assemble v0.1.10 (versionCode 11) staging APKs
$forbiddenPerms = @("SYSTEM_ALERT_WINDOW","READ_EXTERNAL_STORAGE","WRITE_EXTERNAL_STORAGE","ACCESS_FINE_LOCATION","ACCESS_COARSE_LOCATION","ACCESS_BACKGROUND_LOCATION","READ_CONTACTS","READ_MEDIA_IMAGES","READ_MEDIA_VIDEO")
$expectedVersion = "0.1.10"
$expectedVc = "11"
$provenance = @()

foreach ($app in @("family-mobile", "staff-mobile")) {
  $expectedPkg = if ($app -eq "family-mobile") { "in.skpsps.family.staging" } else { "in.skpsps.staff.staging" }
  Write-Host "=== Prebuilding and assembling $app (staging release v$expectedVersion / vc $expectedVc APK) ==="
  $appDir = Join-Path $repoRoot "apps\$app"
  Push-Location $appDir
  npx expo prebuild --platform android --clean --no-install
  if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
  $manifest = Join-Path $appDir "android\app\src\main\AndroidManifest.xml"
  if (-not (Test-Path $manifest)) { Pop-Location; throw "SECURITY_ABORT: Missing generated manifest at $manifest" }
  if (Select-String -Path $manifest -Pattern 'usesCleartextTraffic="true"' -Quiet) {
    Pop-Location; throw "SECURITY_ABORT: cleartext traffic must be disabled on staging in $manifest"
  }
  # On Windows monorepos (incl. paths with spaces), RN BundleHermesCTask shortens --entry-file to
  # `index.js` relative to apps/$app while ExpoMetroConfig sets unstable_serverRoot to the workspace root.
  # Pass the workspace-relative entry explicitly via extraPackagerArgs (arg keeps the last --entry-file).
  $appGradle = Join-Path $appDir "android\app\build.gradle"
  if (-not (Test-Path $appGradle)) { Pop-Location; throw "ABORT: Missing generated build.gradle at $appGradle" }
  $gradleRaw = Get-Content -Raw $appGradle
  if ($gradleRaw -notmatch '// extraPackagerArgs = \[\]') {
    Pop-Location; throw "ABORT: Expected '// extraPackagerArgs = []' placeholder not found in $appGradle"
  }
  Set-Content -NoNewline -Path $appGradle -Value $gradleRaw.Replace('// extraPackagerArgs = []', "extraPackagerArgs = [`"--entry-file`", `"apps/$app/index.js`"]")
  Push-Location (Join-Path $appDir "android")
  .\gradlew.bat assembleRelease --no-daemon
  if ($LASTEXITCODE -ne 0) { Pop-Location; Pop-Location; exit $LASTEXITCODE }
  $apkSrc = Join-Path $appDir "android\app\build\outputs\apk\release\app-release.apk"
  $apkDst = Join-Path $outDir "skp-$app-staging-v$expectedVersion.apk"
  if (-not (Test-Path $apkSrc)) { Pop-Location; Pop-Location; throw "ABORT: Gradle did not produce $apkSrc" }
  Copy-Item -Force $apkSrc $apkDst
  Pop-Location
  Pop-Location

  # Mandatory final APK audit (fail closed on missing output, bad exit code, wrong pkg/vc, bad cert, forbidden perm!)
  $badging = @(& $aapt2 dump badging $apkDst 2>&1)
  if ($LASTEXITCODE -ne 0 -or $badging.Count -eq 0) {
    throw "ABORT: aapt2 dump badging failed or returned empty output for $apkDst"
  }
  $badgeLine = $badging[0] -as [string]
  if ($badgeLine -notmatch "name='$([regex]::Escape($expectedPkg))'" -or $badgeLine -notmatch "versionCode='$expectedVc'") {
    throw "SECURITY_ABORT: Final APK package/versionCode mismatch for $apkDst (got: $badgeLine)"
  }

  $permsOut = (@(& $aapt2 dump permissions $apkDst 2>&1) -join "`n")
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($permsOut)) {
    throw "ABORT: aapt2 dump permissions failed or returned empty output for $apkDst"
  }
  foreach ($fp in $forbiddenPerms) {
    if ($permsOut -match "android\.permission\.$fp(\s|$)") {
      throw "SECURITY_ABORT: Forbidden permission $fp in $apkDst"
    }
  }

  $certOut = (@(& $apksigner verify --print-certs $apkDst 2>&1) -join "`n")
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($certOut)) {
    throw "ABORT: apksigner verify failed or returned empty output for $apkDst"
  }
  $certSha = if ($certOut -match "SHA-256 digest:\s*([0-9a-fA-F]{64})") { $Matches[1].ToLower() } else { throw "ABORT: Missing cert SHA-256 digest for $apkDst" }

  $fileInfo = Get-Item $apkDst
  $sha256 = (Get-FileHash $apkDst -Algorithm SHA256).Hash.ToLower()
  $provenance += [ordered]@{
    file = $fileInfo.Name
    package = $expectedPkg
    version = $expectedVersion
    versionCode = [int]$expectedVc
    sizeBytes = $fileInfo.Length
    sha256 = $sha256
    certSha256 = $certSha
    environment = "staging"
    apiBaseUrl = $env:EXPO_PUBLIC_API_BASE_URL
    sourceSha = $sourceSha
    builtAtUtc = (Get-Date).ToUniversalTime().ToString("o")
  }
}

Write-Host "=== Staging APK Artifacts, SHA-256 & Provenance ==="
Get-ChildItem "$outDir\*v$expectedVersion.apk" | Select-Object Name, Length | Format-Table -AutoSize
$provenance | ForEach-Object { "$($_.sha256)  $($_.file)" } | Set-Content (Join-Path $outDir "SHA256SUMS.txt")
$provenance | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $outDir "PROVENANCE.json")
Get-Content (Join-Path $outDir "SHA256SUMS.txt")
