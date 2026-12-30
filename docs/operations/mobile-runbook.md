# SKP School OS 2.0 — Phase 8 Mobile Runbook & Staging Rollout Checklist

**Last Updated:** 2026-12-30 · **Branch:** `phase8/family-staff-mobile` (`v0.1.2` isolated candidate **`219d50d`**; **hosted staging UNCHANGED** on `acd7e19` / `000028` / Worker `a6799908-f39c-4ddb-9fdc-79c079224287` / `.staging` `v0.1.1`)

> **Phase 8 `v0.1.2` Isolated Signed-In Android Testing (`219d50d`):**
> - Isolated binaries (`in.skpsps.family.isolated` / `skpfamilyiso://`, `in.skpsps.staff.isolated` / `skpstaffiso://`, `version: 0.1.2`, `versionCode: 3`, `buildNumber: "3"`) are configured via `tools/mobile/withSkpAndroidConfig.js` (removes `fontScale` from `MainActivity` `configChanges`; sets `android:usesCleartextTraffic="true"` strictly when `EXPO_PUBLIC_APP_ENV=isolated`, `"false"` otherwise) and validated fail-closed by `tools/mobile/validate-target.mjs` (loopback-only, rejects hosted/mixed/`sb_publishable_`/secret keys, enforces `EXPO_PUBLIC_RUN_MARKER`).
> - Zero staging URL fallbacks exist in `apps/*/src/config.ts` (Hermes `.hbc` verified `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`).
> - Android CI (`52741117496`, `tools/mobile/run-ci-n25-android.sh` + `tools/mobile/seed-isolated-n25.mjs`) booted API 34 in `26.76s`, ran zero-secret host preflight (`auth=200 caps=200` for teacher/guardian/pupilA), and passed **`MAESTRO_N25_STAFF=PASS`** + **`MAESTRO_N25_FAMILY=PASS`** + **`FONT_SCALE_RESTORED=1.0`**!
> - **Legacy `v0.1.1` compatibility & rollback:** Older `v0.1.1` `mobhw-<8hex>-<len>` homework submission keys hit `409 IDEMPOTENCY_KEY_CONFLICT` safely if content changes instead of returning a stale `North` replay (verified in `P82-01`). Rollback reference for hosted staging stays `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb` (Worker) and `.staging` `v0.1.1` APKs (`52681681119`).
> - **Open `v0.1.3` item:** Live mid-Activity `font_scale` `1.0→1.3/1.5` STILL clips text on RN `0.81.5` Fabric across **both** physical `iQOO I2011` (Android 13 / FuntouchOS 13) and stock Android 14 (API 34), even with `fontScale` removed from `configChanges` (`0x000007b0`). Cold launch at `1.3x` is crisp on both. Fix requires RN upgrade / native Fabric fontScale patch (never cap accessibility scaling or force restart).
> - **iOS deferred by owner (2026-12-30):** `ios-simulator-builds` in `.github/workflows/mobile-native.yml` is now gated behind `workflow_dispatch` input `include_ios=true` so push CI focuses strictly on Android.

### Reproducible Local USB-Reverse Command (Optional Physical `iQOO` Signed-In Test w/ Local Docker)

```bash
# Requires Docker + Supabase CLI (Linux/macOS/WSL2) — NEVER point at hosted pbabwsihoffmlujgykdp!
supabase start -x studio,imgproxy,vector,logflare && supabase db reset --no-seed
node tools/bootstrap/institution-bootstrap.mjs --emit-sql > /tmp/skp-bootstrap.sql
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f /tmp/skp-bootstrap.sql
# Build/start local Next.js on 127.0.0.1:3000, seed with tools/mobile/seed-isolated-n25.mjs, then:
adb reverse tcp:3000 tcp:3000 && adb reverse tcp:54321 tcp:54321
bash tools/mobile/run-ci-n25-android.sh  # installs .isolated ONLY, restores font_scale=1.0 & removes reverse on EXIT
```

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
