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

# Enforce strict target validator (zero smoke-only bypass!)
node tools/mobile/validate-target.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$repoRoot = (Get-Location).Path
$outDir = Join-Path $repoRoot "artifacts\android"
New-Item -ItemType Directory -Force $outDir | Out-Null

# 2. Export Hermes bundles & scan for secrets or loopback leaks before native build
foreach ($app in @("family-mobile", "staff-mobile")) {
  npm run export:android --workspace="skp-$app"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
node -e "const fs=require('fs'),path=require('path'); const bad=[/SUPABASE_SECRET/i,/service_role/i,/sb_secret_/,/GROQ_API_KEY/i,/GEMINI_API_KEY/i,/GOOGLE_CLIENT_SECRET/i,/NEXTAUTH_SECRET/i,/127\.0\.0\.1:3000/,/10\.0\.2\.2:3000/,/localhost:5000/]; let hits=0; for(const root of ['apps/family-mobile/dist-android','apps/staff-mobile/dist-android']){const walk=(d)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name); if(e.isDirectory()) walk(p); else if(/\.(hbc|js|json)$/.test(e.name)){const c=fs.readFileSync(p,'latin1'); for(const r of bad){if(r.test(c)){console.log('HIT',r,p); hits++;}}}}}; walk(root);} console.log('MOBILE_STAGING_BUNDLE_SECRET_HITS='+hits); if(hits>0) process.exit(1);"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. Prebuild, enforce manifest security & permission allowlist, assemble v0.1.5 staging APKs
$forbiddenPerms = @("SYSTEM_ALERT_WINDOW","READ_EXTERNAL_STORAGE","WRITE_EXTERNAL_STORAGE","ACCESS_FINE_LOCATION","ACCESS_COARSE_LOCATION","ACCESS_BACKGROUND_LOCATION","READ_CONTACTS","READ_MEDIA_IMAGES","READ_MEDIA_VIDEO")
$aapt2 = (Get-ChildItem "$env:ANDROID_HOME\build-tools\*\aapt2.exe" -ErrorAction SilentlyContinue | Sort-Object FullName | Select-Object -Last 1).FullName

foreach ($app in @("family-mobile", "staff-mobile")) {
  Write-Host "=== Prebuilding and assembling $app (staging release v0.1.5 APK) ==="
  $appDir = Join-Path $repoRoot "apps\$app"
  Push-Location $appDir
  npx expo prebuild --platform android --clean --no-install
  if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
  $manifest = Join-Path $appDir "android\app\src\main\AndroidManifest.xml"
  if (Select-String -Path $manifest -Pattern 'usesCleartextTraffic="true"' -Quiet) {
    Pop-Location; throw "SECURITY_ABORT: cleartext traffic must be disabled on staging in $manifest"
  }
  Push-Location (Join-Path $appDir "android")
  .\gradlew.bat assembleRelease --no-daemon
  if ($LASTEXITCODE -ne 0) { Pop-Location; Pop-Location; exit $LASTEXITCODE }
  $apkSrc = Join-Path $appDir "android\app\build\outputs\apk\release\app-release.apk"
  $apkDst = Join-Path $outDir "skp-$app-staging-v0.1.5.apk"
  Copy-Item -Force $apkSrc $apkDst
  Pop-Location
  Pop-Location
  if ($aapt2) {
    $perms = (@(& $aapt2 dump permissions $apkDst 2>&1) -join "`n")
    foreach ($fp in $forbiddenPerms) {
      if ($perms -match "android\.permission\.$fp(\s|$)") { throw "SECURITY_ABORT: Forbidden permission $fp in $apkDst" }
    }
  }
}

Write-Host "=== Staging APK Artifacts & SHA-256 ==="
Get-ChildItem "$outDir\*v0.1.5.apk" | Select-Object Name, Length | Format-Table -AutoSize
$sums = Get-FileHash "$outDir\*v0.1.5.apk" -Algorithm SHA256
$sums | ForEach-Object { "$($_.Hash.ToLower())  $([System.IO.Path]::GetFileName($_.Path))" } | Set-Content (Join-Path $outDir "SHA256SUMS.txt")
Get-Content (Join-Path $outDir "SHA256SUMS.txt")
