# SKP School OS 2.0 — Phase 8 Mobile Runbook & Staging Rollout Checklist

**Last Updated:** 2026-12-30 · **Branch:** `phase8/family-staff-mobile` (`v0.1.3` isolated candidate **`87a7336`**; **hosted staging UNCHANGED** on `acd7e19` / `000028` / Worker `a6799908-f39c-4ddb-9fdc-79c079224287` / `.staging` `v0.1.1`)

> **Phase 8 `v0.1.3` Isolated Full N25 Android Verification (`87a7336`):**
> - Isolated binaries (`in.skpsps.family.isolated` / `skpfamilyiso://`, `in.skpsps.staff.isolated` / `skpstaffiso://`, `version: 0.1.3`, `versionCode: 4`, `buildNumber: "4"`, **`newArchEnabled: false` Paper**) are configured via `tools/mobile/withSkpAndroidConfig.js` (keeps `fontScale` in `MainActivity` `configChanges` on Paper by default; sets `android:usesCleartextTraffic="true"` strictly when `EXPO_PUBLIC_APP_ENV=isolated`, `"false"` otherwise) and validated fail-closed by `tools/mobile/validate-target.mjs` (`8/8` contract/target unit tests).
> - Zero staging URL fallbacks exist in `apps/*/src/config.ts` (`MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `62,605,046` B Family / `62,612,694` B Staff, cert `fac61745...b9c`).
> - Full 7-step ordered Android CI (`52753433806`, `tools/mobile/run-ci-n25-android.sh` + `maestro-n25-full-{staff-1a,staff-1b,family-1,staff-2,family-2}.yaml`) passed **`STAFF_1=PASS`**, **`FAMILY_1=PASS`**, **`STAFF_2=PASS`**, **`FAMILY_2=PASS`** with all 4 `DB_STAGE` assertions (`finalised=1 v=3 alerts=1 externalSent=0 hwCount=1` → `rev=1 North` → `returned released=true` → `count=2 r1=North r2=South`), real in-app TOTP MFA (`aal1 → aal2`, persisted across `staff-cold-13.png`!), and `ORIG_FONT_SCALE=null` → **`FONT_SCALE_RESTORED=null (expected=null)`**.
> - **Hardened runner safety (`5/5` mock tests `ALL_5_RUNNER_SAFETY_CASES_PASS`):** explicit single target (never prints raw serials, logs `TARGET_MODEL` + 8-char hash), `--dry-run`, refuses ambiguous multi-device & conflicting `adb reverse` ports, reuses pre-existing matching tunnels, removes only tunnels created by the run, restores initial `font_scale` (including `null`/unset via `settings delete`), verifies `.isolated` package IDs via `aapt2 dump badging` (`sed -n '1p'` avoids `SIGPIPE` `141`), never touches `.staging`, never captures MFA code-entry screens.
> - **Paper live `font_scale` visual verdict (`PARTIAL`):** vs `v0.1.2` Fabric (`family-live-fs-15.png` / `staff-live-fs-15.png`), Paper **eliminated** RN button/title/badge clipping and preserved `Check cardinal direction|` cursor focus live across `1.0→1.3→1.5→1.0`. However, mounted RN text stayed at `1.0x` until cold start (`cold-13` scaled crisply on both apps), the native Android `EditText` placeholder `"Ask about school address, timings, admissions..."` in `LoginScreen.tsx` wrapped/clipped inside `minHeight: 44`, and `family-cold-13.png` needs bottom `insets.bottom` padding above the 3-button nav bar.
> - **iOS deferred by owner (2026-12-30):** `ios-simulator-builds` stays gated behind manual `workflow_dispatch` `include_ios=true`.

### Reproducible Windows USB Command (`tools/mobile/run-android-isolated-usb.ps1`)

Download `skp-android-isolated-v0.1.3` from CI (`52753433806`) into `artifacts/android-isolated/` first. Requires Docker + Supabase CLI (e.g. via WSL2) for local backend services — **NEVER point at hosted `pbabwsihoffmlujgykdp`!**

```powershell
# 1. Dry-run safety check (zero installs, zero settings mutated, zero tunnels created)
.\tools\mobile\run-android-isolated-usb.ps1 -DryRun

# 2. Install .isolated APKs side-by-side ONLY (.staging v0.1.1 untouched!) & create safe tunnels
.\tools\mobile\run-android-isolated-usb.ps1
# If multiple devices are attached, pass -Serial <device> explicitly (never printed in logs).
```

For full automated Maestro N25 execution from Git Bash / WSL2 (after local Supabase + Next.js on `127.0.0.1:54321` / `127.0.0.1:3000` + `seed-isolated-n25.mjs --out=/tmp/skp-n25-fixture.json`):

```bash
bash tools/mobile/run-ci-n25-android.sh --dry-run
bash tools/mobile/run-ci-n25-android.sh  # restores original font_scale (incl. unset/null) & removes only created tunnels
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
