# SKP School OS 2.0 — Phase 8 Mobile Runbook & Staging Rollout Checklist

**Last Updated:** 2026-12-30 · **Branch:** `phase8/family-staff-mobile` (code SHA `ba64e9b1fca4da9c67ac1bdec37ef0771a17f9e4`, mobile CI `52583153568` on `773035c`, Android 16 emulator tested on `52577976686` / `9d6dc20`)

> **Windows build note:** Local `gradlew assembleRelease` on Windows can fail inside `createBundleReleaseJsAndAssets` (`Unable to resolve module ./index.js` when workspace root contains spaces). Use the Linux CI workflow [`.github/workflows/mobile-native.yml`](../../.github/workflows/mobile-native.yml) (`52583153568` succeeded `3/3`, uploading ~63 MB APKs + ~34 MB iOS Simulator zips after moving `-derivedDataPath` to `$RUNNER_TEMP/dd-$APP`).
> **Public build-time variables:** Set optional GitHub repository **Variables** (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — public values only, never secrets) before rebuilding APKs intended for live staging sign-in. Current CI APKs omit them intentionally and show `"App authentication settings are missing for this build."` until configured.
> **Android 16 cold-start verified:** Both APKs installed side-by-side on `skp_test_api36` (`sdk_gphone64_x86_64`, API 36, `1080x2400 @ 420dpi`, zero Metro), cold-started (`4,365ms` Family / `6,275ms` Staff, `0` crash bytes), rendered crisp Devanagari after tapping `हिन्दी`, restarted cleanly (`4,050ms`), and uninstalled cleanly. Full matrix & SHA-256 checksums: [`phase8-device-acceptance-matrix.md`](phase8-device-acceptance-matrix.md).

## 1. Products & Provisional Staging Identifiers

| Product | Workspace Path | Android `applicationId` | iOS `bundleIdentifier` | Scheme | Version |
| --- | --- | --- | --- | --- | --- |
| **SKP Family (Staging)** (student + guardian in ONE binary) | `apps/family-mobile` | `in.skpsps.family.staging` | `in.skpsps.family.staging` | `skpfamily://` | `0.1.0` (`versionCode: 1`) |
| **SKP Staff (Staging)** (teachers, management, field) | `apps/staff-mobile` | `in.skpsps.staff.staging` | `in.skpsps.staff.staging` | `skpstaff://` | `0.1.0` (`versionCode: 1`) |

> **Workspace isolation:** Root `package.json` workspaces include **only** `apps/*`, `packages/mobile-core`, and `packages/design` (React `19.1.0`, Expo SDK `54.0.38`, React Native `0.81.5`). `frontend/` (React `19.3.1`, Next.js `16.2.2`, `vinext`), `backend/`, and `student-fee-app/` remain standalone with separate lockfiles to eliminate duplicate React or web build regressions.

## 2. Build-Time Public Configuration (Zero Secrets)

Both staging apps read **public** build-time settings only:
- `EXPO_PUBLIC_APP_ENV` (`staging` or `production`)
- `EXPO_PUBLIC_API_BASE_URL` (staging default: `https://skp-school-os-staging.mauryaman2005.workers.dev`)
- `EXPO_PUBLIC_SUPABASE_URL` (public project URL; blank by default if omitted)
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (public anon/publishable key only — **never** `SUPABASE_SECRET_KEY` or `service_role`)

No arbitrary endpoint switcher, fixture credentials, hidden login tools, or debugging toggles ship inside staging binaries.

## 3. Local Android APK Build & Emulator Installation

**Prerequisites (verified on Windows build host):**
- Node.js `v24.22.3`, npm `11.12.1`
- JDK 21 (`C:\Program Files\Android\Android Studio\jbr`)
- Android SDK (`C:\Users\maury\AppData\Local\Android\Sdk`, platforms `android-35`/`36`, build-tools `35`/`36`)
- AVD emulator (`Pixel_7`) + `adb`

```powershell
# 1. Install mobile workspace deps & run checks
npm ci
npm run test:mobile-core
npm run typecheck:mobile

# 2. Build standalone release APKs (bundles Hermes JS offline — runs WITHOUT Metro!)
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:EXPO_PUBLIC_APP_ENV = "staging"
$env:EXPO_PUBLIC_API_BASE_URL = "https://skp-school-os-staging.mauryaman2005.workers.dev"

cd apps\family-mobile
npx expo prebuild --platform android --clean --no-install
cd android && .\gradlew.bat assembleRelease --no-daemon

cd ..\..\..\apps\staff-mobile
npx expo prebuild --platform android --clean --no-install
cd android && .\gradlew.bat assembleRelease --no-daemon

# 3. Install side-by-side on Pixel_7 emulator or USB-debugging Android phone
adb install -r apps\family-mobile\android\app\build\outputs\apk\release\app-release.apk
adb install -r apps\staff-mobile\android\app\build\outputs\apk\release\app-release.apk

# 4. Safe removal
adb uninstall in.skpsps.family.staging
adb uninstall in.skpsps.staff.staging
```

## 4. iOS Simulator Build (macOS / GitHub Actions `macos-latest`)

Local Windows hosts cannot run Xcode or compile iOS binaries. The reproducible `ios-simulator-builds` job in [`.github/workflows/mobile-native.yml`](../../.github/workflows/mobile-native.yml) runs `expo prebuild --platform ios`, `pod install`, and `xcodebuild -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO`, uploading zipped `.app` bundles (`skp-family-mobile-staging-sim-v0.1.0.zip`, `skp-staff-mobile-staging-sim-v0.1.0.zip`). Simulator builds do **not** install on physical iPhones; physical-device signing and TestFlight remain pending owner Apple Developer enrolment.

## 5. Minimal Hosted Staging Rollout Checklist (NOT Applied Yet — Pending Owner Approval)

Before installed mobile apps can sign in with Bearer tokens and use versioned `v2` attendance on hosted `skp-school-os-staging`:
1. Confirm both GitHub workflows (`SKP School OS 2.0 CI`, `Isolated Supabase Integration Tests`) and `Mobile Native` are **green** on the release SHA.
2. Verify read-only hosted baseline (`pbabwsihoffmlujgykdp`: `38` migrations, `205/205` RLS ON, `hr_enabled=true`, `transport_enabled=true`, other 11 dept flags OFF).
3. Apply forward migration [`20261231000028_phase8_mobile_contracts.sql`](../../supabase/migrations/20261231000028_phase8_mobile_contracts.sql) (strictly additive: `attendance_operations`, `academics_roster_revision`, `academics_save_attendance_draft_v2`, `academics_finalise_attendance_v2`, `mobile_push_devices`) and regenerate `packages/database-types/src/index.ts`.
4. Deploy updated `frontend/` Worker to `skp-school-os-staging` (no `--force`; preserve `SUPABASE_SECRET_KEY`).
5. Keep `ENABLE_LIVE_FINANCE`, `ENABLE_EXTERNAL_DELIVERY`, SMTP, WhatsApp, push, bulk imports, `hostel_enabled`, `transport_location_enabled`, and `skpsps.in` DNS strictly unchanged.

## 6. Deep-Link Templates (Unactivated)

- Android App Links template: [`mobile-deep-link-templates/assetlinks.staging.template.json`](mobile-deep-link-templates/assetlinks.staging.template.json)
- iOS Universal Links template: [`mobile-deep-link-templates/apple-app-site-association.staging.template.json`](mobile-deep-link-templates/apple-app-site-association.staging.template.json)
- Never place Bearer/refresh tokens in deep-link URLs. Verified domain routing stays inactive until organisation-owned signing certificates and approved domains are configured.

## 7. Release Boundaries & Privacy Inventory (Pending Phase 9+)

- **Permissions requested:** `INTERNET` only at install time; camera and notifications deferred until explicit user action (manual barcode fallback always available). Background location, contacts, and broad media permissions are explicitly blocked in `app.config.ts`.
- **Disabled until approved:** Paid EAS/cloud builds, Play Console / Apple Developer signing & publication, push credentials (`pushDeliveryEnabled: false`), live bank/UPI destinations, external SMTP/WhatsApp, vehicle live location, and real pupil imports.
- **Data stored on device:** Hardware Keychain/Keystore stores only minimal session tokens (wiped on sign-out) and short-lived encrypted attendance drafts (`expiresAtIso` 12h; purged on logout). No salary PDFs, clinical notes, counselling notes, or broad rosters are persisted.
