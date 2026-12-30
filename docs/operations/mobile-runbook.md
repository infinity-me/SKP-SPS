# SKP School OS 2.0 — Phase 8 Mobile Runbook & Staging Rollout Checklist

**Last Updated:** 2026-12-30 · **Branch:** `phase8/family-staff-mobile` (`acd7e19`, mobile native `b2d53e8` / `52681681119`; hosted `000028` live, Worker `a6799908-f39c-4ddb-9fdc-79c079224287`)

> **Phase 8.1 Update (`v0.1.1` / `versionCode 2`):** GitHub repository public **Variables** (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — zero secrets) are configured and validated by `tools/mobile/validate-target.mjs` before every export/build. Both `v0.1.1` APKs passed `aapt2` blocked-permission checks (`SYSTEM_ALERT_WINDOW`, `READ/WRITE_EXTERNAL_STORAGE`, location, contacts, media all absent), matched existing signing cert SHA-256 `fac61745...`, and upgraded **in-place** on the physical `iQOO I2011` (`860ms` / `653ms` cold, `0` crash bytes, live bot reply, no missing-auth banner). Both `v0.1.1` iOS Simulator zips cold-started cleanly on `macos-latest` (no Metro). Hosted `pbabwsihoffmlujgykdp` now runs `000028` (`40` entries, `207/207` RLS ON) and `skp-school-os-staging` runs `a6799908` (`200/200` checks). **Known `v0.1.2` item:** live mid-Activity `font_scale` resize still clips on RN `0.81.5` Fabric until restart (remove `fontScale` from `configChanges` or remount root on `fontScale`).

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

## 5. Minimal Hosted Staging Rollout Checklist (**APPLIED 2026-12-30 — Staging Only**)

1. CI green: `52689291340` (`4/4`), `52689291468` (`32/32`), `52681681119` (`3/3`).
2. Hosted `pbabwsihoffmlujgykdp` migrated to `000028` (`40` entries, `207/207` RLS ON, `hr_enabled=true`, `transport_enabled=true`, 11 dept flags OFF, `students=0`, `auth_users=1`).
3. `packages/database-types/src/index.ts` regenerated (`488,857` bytes, `TYPES_TSC_EXIT=0`).
4. Worker `skp-school-os-staging` deployed to **`a6799908-f39c-4ddb-9fdc-79c079224287`** (`SUPABASE_SECRET_KEY` `secret_text` intact, `domains: []`, `200/200` checks PASS; rollback `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb`).
5. `ENABLE_LIVE_FINANCE`, `ENABLE_EXTERNAL_DELIVERY`, SMTP, WhatsApp, push, bulk imports, `hostel_enabled`, `transport_location_enabled`, and `skpsps.in` DNS remain strictly unchanged.

## 6. Deep-Link Templates (Unactivated)

- Android App Links template: [`mobile-deep-link-templates/assetlinks.staging.template.json`](mobile-deep-link-templates/assetlinks.staging.template.json)
- iOS Universal Links template: [`mobile-deep-link-templates/apple-app-site-association.staging.template.json`](mobile-deep-link-templates/apple-app-site-association.staging.template.json)
- Never place Bearer/refresh tokens in deep-link URLs. Verified domain routing stays inactive until organisation-owned signing certificates and approved domains are configured.

## 7. Release Boundaries & Privacy Inventory (Pending Phase 9+)

- **Permissions requested:** `INTERNET` only at install time; camera and notifications deferred until explicit user action (manual barcode fallback always available). Background location, contacts, and broad media permissions are explicitly blocked in `app.config.ts`.
- **Disabled until approved:** Paid EAS/cloud builds, Play Console / Apple Developer signing & publication, push credentials (`pushDeliveryEnabled: false`), live bank/UPI destinations, external SMTP/WhatsApp, vehicle live location, and real pupil imports.
- **Data stored on device:** Hardware Keychain/Keystore stores only minimal session tokens (wiped on sign-out) and short-lived encrypted attendance drafts (`expiresAtIso` 12h; purged on logout). No salary PDFs, clinical notes, counselling notes, or broad rosters are persisted.
