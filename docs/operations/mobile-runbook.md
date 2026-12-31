# SKP School OS 2.0 — Phase 8 Mobile Runbook & Staging Rollout Checklist

**Last Updated:** 2026-12-31 (**`v0.1.11` / `vc=12` isolated CI candidate `9fb7906` / `32d54c6` triple-green — NOT installed on phone**; `iQOO I2011` preserved with all 4 apps at **`v0.1.10` / `vc=11`**; live hosted staging **`000030` (`20261231092958`) / `3dd42ac` / Worker `7498ed98-aee7-4b37-a6af-403504e50114`**; owner private checks **`4/4 PASS`**)

> **Phase 8 `v0.1.11` Isolated CI Candidate (`versionCode: 12`, `buildNumber: "12"` — NOT installed on `iQOO I2011`):**
> - Triple-green CI: [`52979605419`](https://github.com/infinity-me/SKP-SPS/actions/runs/52979605419) (`32d54c6`, `4/4`), [`52979605409`](https://github.com/infinity-me/SKP-SPS/actions/runs/52979605409) (`32d54c6`, `2/2` incl. `T15_OBJECT_ACL_KEPT=331`, `EFFECTIVE_GRANTS_AUDIT_PASS`, `11/11` P8.4, `6/6` Gate C + Review E2E, `26/26` Playwright), [`52978380051`](https://github.com/infinity-me/SKP-SPS/actions/runs/52978380051) (`9fb7906`, **`14/14` Maestro + `7/7` `DB_STAGE` `PASS`**; `android-staging-apks` & `ios-simulator-builds` `SKIPPED`).
> - Adds zero-dependency Expo config plugin `tools/mobile/withSkpPdfRenderer.js` (`android.graphics.pdf.PdfRenderer` API 24+, Paper, canonical `cacheDir/skp-private-pdfs/` lock, PNG `dataUri`, external sharing disabled by default, wiped on close/unmount/logout/switch) and clears stale `· OFFLINE` header after verified reconnect sync in `WorkTab.tsx` (verified `MFA: aal2` restored).
> - Family isolated SHA-256: `f018ec3e0740df5f10238dcbc65b086f07299639cf1d90bded24a0acd39bf8e9` · Staff isolated SHA-256: `93863c98f765effa40a546c47b034025a964a3ea669877f776cc8d5e32b87f1c` · V2 cert `fac61745...3b9c` · `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`. **Do NOT install onto `iQOO I2011` without separate owner approval (all 4 `v0.1.10` packages stay preserved).**

> **Phase 8 `v0.1.10` Final Verified Release Candidate (`versionCode: 11`, `buildNumber: "11"`):**
> - Triple-green CI on `2728cdb`: [`52959455550`](https://github.com/infinity-me/SKP-SPS/actions/runs/52959455550) (`4/4`), [`52959455560`](https://github.com/infinity-me/SKP-SPS/actions/runs/52959455560) (`2/2`, `11/11` P8.4 incl. `PGRST201` regression), [`52959455586`](https://github.com/infinity-me/SKP-SPS/actions/runs/52959455586) (**`14/14` Maestro + `7/7` `DB_STAGE` `PASS`**; `android-staging-apks` & `ios-simulator-builds` `SKIPPED`).
> - Fixed `PGRST201` ambiguous FK in `/api/v1/admin/login-identifiers` (`profiles!memberships_profile_id_fkey!inner(...)`), sorted pending offline drafts first in `WorkTab.tsx`, rendered inline viewport-local feedback notices beside actions in `HomeworkSection.tsx` & `WorkTab.tsx`, fixed `maestro-n25-extended-staff-depts.yaml` `.*Push delivery is disabled.*` regex, and patched Windows monorepo `extraPackagerArgs` entry-file in `tools/mobile/build-android-staging.ps1`.
> - Local signed staging APKs built & audited (`artifacts/android-staging/`, `MOBILE_STAGING_BUNDLE_SECRET_HITS=0`, V2 cert `fac61745...3b9c`, `PROVENANCE.json` + `SHA256SUMS.txt`). Ready to install in-place via `install-android-staging-usb.ps1 -Mode DryRun` → `-Mode Install` when `iQOO I2011` is reconnected.

> **Phase 8 `v0.1.8` Release Candidate (`versionCode: 9`, `buildNumber: "9"`):**
> - Extracted `packages/mobile-core/src/offline-caps.ts` (`appEnv`/`apiBaseUrl`/`12h` expiry binding, `mfaSatisfied: false` offline, `summarizeAttendanceMarks`).
> - `WorkTab.tsx` now displays an explicit offline banner and `Protected Local Draft Summary` (`testID="staff-draft-summary"`) showing exact counts & saved pupil choices **while offline before reconnecting** (names wiped automatically with draft/logout).
> - `FamilyReportsSection.tsx` adds `%PDF-` header validation, `25 MiB` cap, private `skp-private-pdfs/` cache purge (startup/close/logout/child-switch), and in-app accessible report preview modal alongside separate local viewer/share action (applied to certificate PDFs too).
> - Fixed Maestro exact-match regex bug caught in `52938977953` / `52941797644` (`.*Route N20 Manihari.*`, `.*Manihari Stop.*`) and asserted `.*Absent: 1.*` offline inside `maestro-n25-extended-staff-n16-recover.yaml`.
> - Hardened `tools/mobile/build-android-staging.ps1` to fail closed if `aapt2.exe` or `apksigner.bat` are missing/failing, audit final APKs, and emit `PROVENANCE.json` into a clean `artifacts/android-staging/` directory; added `tools/mobile/tests/version-consistency.test.mjs`.

> **Phase 8 `v0.1.7` Isolated Candidate (`versionCode: 8`, `buildNumber: "8"`, Refresh-Preserve + Offline Force-Stop Relaunch + Genuine `N16`):**
> - Fixed `AcademicsTab.tsx` unmount during same-user/same-child background refresh (`hasLearningRef` + `lastCtxKeyRef` + `key={quiz-${currentCtxKey}}`), keeping `FamilyQuizSection` confirmation banner & scroll position intact while still clearing strictly on account/mode/child switch.
> - Fixed `StaffContext.tsx` offline force-stop relaunch: persists strictly non-secret UI metadata (`skp_stf_cached_caps_v1`, `mfaSatisfied: false`, `mfaLevel: null`) in `SecureStore` so launching offline after OS kill keeps `Local Draft Queue` reachable (`· OFFLINE` header indicator); wiped strictly on `401`/`403` or `signOut()`.
> - Replaced the restart-only Staff extended flow with 5 split flows (`n16-open.yaml` online draft open → `adb reverse --remove tcp:3000` → `n16-save.yaml` offline `UNSENT` → `n16-recover.yaml` force-stop offline relaunch + resume → restore `tcp:3000` → `n16-sync.yaml` retry + finalise + `DB_STAGE after_n16_sync` → `depts.yaml` `N22`/`N20`/`N21`).
> - Updated local staging scripts (`build-android-staging.ps1`, `install-android-staging-usb.ps1`) to `v0.1.7`; **do NOT run until owner confirms fresh Admin Email + MFA login on `7498ed98`**.

> **Phase 8 `v0.1.6` Isolated Candidate (`versionCode: 7`, `buildNumber: "7"`, Tab-Bar Clearance + `font_scale` Key-Presence Fix):**
> - Fixed Staff **`Today`** tab descender clipping at `1.5x` via `useSafeAreaInsets()` + `tabBarStyle: { minHeight: 58 + Math.max(insets.bottom, 6), height: "auto", paddingTop: 6, paddingBottom: Math.max(insets.bottom, 8) }` and `lineHeight: 18` (visually verified on `artifacts/ci-52927961377/screenshots/staff-live-15.png` & `staff-cold-15.png`).
> - Added missing `family-sign-out-all` (`signOut("global")`) button in Family `MoreTab`.
> - Fixed `font_scale` restoration in **both** `run-android-isolated-usb.ps1` and `run-ci-n25-android.sh` to distinguish **absent** key vs explicit **`1.0`** via `settings list system`, and **never** write literal `"null"`. Verified on API 34 (`ORIG_FONT_SCALE_PRESENT=false` → `FONT_SCALE_RESTORED_UNSET=true (effective=null)`) and physical `iQOO I2011` (`ORIG_FONT_SCALE_PRESENT=true VALUE=1.0` → `font_scale=1.0`).
> - `run-android-isolated-usb.ps1` now auto-resolves newest `artifacts/android-isolated/` or `artifacts/ci-*` APKs when explicit `-FamilyApk`/`-StaffApk`/`-ExpectedManifest` are omitted (`-ApkDir` is NOT supported).
> - Note: `.github/workflows/mobile-native.yml` does **not** exist on `main` (`HTTP 404`), so `workflow_dispatch` is unavailable until merged; future authorized staging builds use `tools/mobile/build-android-staging.ps1` + `tools/mobile/install-android-staging-usb.ps1`.

> **Phase 8 `v0.1.5` Isolated Candidate (`3dd42ac`, `versionCode: 6`, `buildNumber: "6"`, School-ID Auth + Native Flows):**
> - Builds cleanly on `expo-document-picker@14.0.8` + `expo-sharing@14.0.8` (`N08` file picker/replace/remove/retry/zero-blob SecureStore, `N09` quiz, `N10` report PDF, `N12` leave/consent/PTM, `N14` library/transport/clubs/cert PDF, `N20` trips GPS-off/early-close `409`, `N22` devices/push opt-in), Family entry choice (Student Reg No vs Guardian Email) + Staff direct Teacher ID login, and `tabBarLabelStyle: { lineHeight: 16, paddingBottom: 2 }` (`"Today"` descender clearance).
> - Verified in CI [`52816198256`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198256) (`8/8` `MAESTRO_N25_*` + `6/6` `DB_STAGE` + `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0` + V2 cert `fac61745...b9c` + zero forbidden perms). Minor honest API 34 emulator note: `ORIG_FONT_SCALE=null` → `FONT_SCALE_RESTORE_UNVERIFIED: expected=null got=1.0` after deleting `font_scale`.
> - **`.staging` APK installation HOLD:** Live Worker `f8670956` (`c925617` / `000029`) does **not** expose `POST /api/v1/auth/school-id-login` yet. Keep `in.skpsps.*.staging` `v0.1.1` untouched until [`phase8-000030-staging-proposal.md`](phase8-000030-staging-proposal.md) is approved & deployed AND `v0.1.5` isolated passes physical `iQOO I2011` checks.
> - **Physical Windows USB installer (`tools/mobile/install-android-staging-usb.ps1`):** Strict `.staging`-only allowlist installer (refuses `.isolated`, refuses downgrades, checks cert digest & SHA-256) — prepared for post-rollout use only.

> **Historical Phase 8 `v0.1.4` Isolated Candidate (`23ef94d`, `versionCode: 5`, Paper + Activity Recreate):**
> - Isolated binaries (`in.skpsps.family.isolated` / `skpfamilyiso://`, `in.skpsps.staff.isolated` / `skpstaffiso://`, `version: 0.1.4`, `versionCode: 5`, `buildNumber: "5"`, **`newArchEnabled: false` Paper + `removeFontScale: true`**) genuinely enlarge ALL mounted RN text **live `1.0 → 1.3 → 1.5 → 1.0`** without clipping or session/role/MFA loss on stock API 34 (`52771931279`), add shared **`SkpTextInput`** (`placeholderTextColor={SKP_COLORS.muted}`, multiline Help expanding cleanly), and apply `insets.bottom` clearance on both `LoginScreen.tsx` screens.
> - **Hardened runners (`runner-safety.test.mjs` `2/2` PASS on Windows & Ubuntu CI `52771931255`):**
>   - `DryRun` exits **BEFORE** any modifying `try`/`finally` block (zero installs, settings writes/deletes, tunnels, or launches).
>   - Verifies `.isolated` package IDs, `versionCode`, `aapt2` blocked permissions (`NONE`), `apksigner` V2 cert digest (`fac61745...b9c`), and `SHA256SUMS.txt` digest before installing (fails closed if tools or manifest are missing!).
>   - Change-tracked single-run cleanup restores `font_scale` (incl. `null`/unset) **only** when changed, removes **only** tunnels created by the run, and verifies restored state (`FONT_SCALE_RESTORED` vs `FONT_SCALE_RESTORE_UNVERIFIED`).
> - **Windows host prerequisites checked (read-only 2026-12-30):** `docker` **`NOT_INSTALLED`**, `supabase` **`NOT_INSTALLED`**, `psql` **`NOT_INSTALLED`**, `maestro` **`NOT_INSTALLED`** (`wsl.exe` present). Signed-in `N25` runs in isolated GitHub Actions (`52771931279`); local phone-only checks use `-Mode DryRun` / `-Mode InstallOnly`. **NEVER point isolated apps at hosted `pbabwsihoffmlujgykdp`.**
> - **Backend staging proposal (unapplied):** [`phase8-backend-staging-proposal.md`](phase8-backend-staging-proposal.md) (`000029` SHA-256 `daa6025bd954e87b2aeb0347e26e1baa34100da53dc00da05b95a66c44d8d638`).
> - **iOS deferred by owner (2026-12-30):** `ios-simulator-builds` stays gated behind manual `workflow_dispatch` `include_ios=true`.

### Reproducible Windows USB Commands (`tools/mobile/run-android-isolated-usb.ps1`)

Download `skp-android-isolated-v0.1.6` (or `v0.1.5` from `52816198256`) into `artifacts/android-isolated/` (or `artifacts/ci-<run_id>/`), including `SHA256SUMS.txt`. *(Note: `-ApkDir` is **not** a parameter of `run-android-isolated-usb.ps1`; omit paths to auto-resolve the newest verified folder, or pass `-FamilyApk`, `-StaffApk`, and `-ExpectedManifest` explicitly!)*

```powershell
# 1. Read-only verification (exits BEFORE any modifying block — zero device mutations)
#    Explicit paths (recommended when testing a pinned CI run):
.\tools\mobile\run-android-isolated-usb.ps1 -Mode DryRun `
  -FamilyApk "artifacts/ci-52816198256/skp-family-mobile-isolated-v0.1.5.apk" `
  -StaffApk "artifacts/ci-52816198256/skp-staff-mobile-isolated-v0.1.5.apk" `
  -ExpectedManifest "artifacts/ci-52816198256/SHA256SUMS.txt" `
  -ExpectedVersionCode 6

#    Or auto-resolve newest artifacts/android-isolated/ or artifacts/ci-* bundle:
.\tools\mobile\run-android-isolated-usb.ps1 -Mode DryRun -ExpectedVersionCode 7

# 2. Install .isolated APKs side-by-side ONLY (.staging v0.1.1 untouched!)
.\tools\mobile\run-android-isolated-usb.ps1 -Mode InstallOnly -ExpectedVersionCode 7

# 3. Full signed-in N25 (requires Docker + Supabase CLI + local Next.js on 127.0.0.1:3000/54321 + fixture)
.\tools\mobile\run-android-isolated-usb.ps1 -Mode Full -ExpectedVersionCode 7 -RunMarker "local_n25_run1"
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
