$ErrorActionPreference = "Stop"

# 1. Secret scan exported Hermes bundles before native build
node -e "const fs=require('fs'),path=require('path'); const bad=[/SUPABASE_SECRET/i,/service_role/i,/sb_secret_/,/GROQ_API_KEY/i,/GEMINI_API_KEY/i,/GOOGLE_CLIENT_SECRET/i,/NEXTAUTH_SECRET/i]; let hits=0; for(const root of ['apps/family-mobile/dist-android','apps/staff-mobile/dist-android']){const walk=(d)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name); if(e.isDirectory()) walk(p); else if(/\.(hbc|js|json)$/.test(e.name)){const c=fs.readFileSync(p,'latin1'); for(const r of bad){if(r.test(c)){console.log('HIT',r,p); hits++;}}}}}; walk(root);} console.log('MOBILE_BUNDLE_SECRET_HITS='+hits); if(hits>0) process.exit(1);"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 2. Configure JDK 21 + Android SDK + public-only staging environment (zero secrets printed or bundled!)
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

$repoRoot = (Get-Location).Path
$outDir = Join-Path $repoRoot "artifacts\android"
New-Item -ItemType Directory -Force $outDir | Out-Null

foreach ($app in @("family-mobile", "staff-mobile")) {
  Write-Host "=== Prebuilding and assembling $app (staging release APK, internal test key) ==="
  $appDir = Join-Path $repoRoot "apps\$app"
  Push-Location $appDir
  npx expo prebuild --platform android --clean --no-install
  if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
  Push-Location (Join-Path $appDir "android")
  .\gradlew.bat assembleRelease --no-daemon
  if ($LASTEXITCODE -ne 0) { Pop-Location; Pop-Location; exit $LASTEXITCODE }
  $apkSrc = Join-Path $appDir "android\app\build\outputs\apk\release\app-release.apk"
  $apkDst = Join-Path $outDir "skp-$app-staging-v0.1.0.apk"
  Copy-Item -Force $apkSrc $apkDst
  Pop-Location
  Pop-Location
}

Write-Host "=== APK Artifacts & SHA-256 ==="
Get-ChildItem "$outDir\*.apk" | Select-Object Name, Length | Format-Table -AutoSize
$sums = Get-FileHash "$outDir\*.apk" -Algorithm SHA256
$sums | ForEach-Object { "$($_.Hash.ToLower())  $([System.IO.Path]::GetFileName($_.Path))" } | Set-Content (Join-Path $outDir "SHA256SUMS.txt")
Get-Content (Join-Path $outDir "SHA256SUMS.txt")
