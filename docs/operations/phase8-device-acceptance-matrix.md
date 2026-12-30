# SKP School OS 2.0 — Phase 8 Mobile Artifact Table, `N01`–`N26` Matrix & `D15`–`D34` Evidence

**Isolated `v0.1.3` Final Green Code SHA:** `87a7336da20d3bba42a2185697f3312a52bf7e92` · **Branch:** `phase8/family-staff-mobile`
**Hosted Staging (UNCHANGED from Phase 8.1 — Zero Hosted Mutations):** Supabase `pbabwsihoffmlujgykdp` (`40` migration entries through `000028`, `207/207` RLS ON, `hr_enabled=true`, `transport_enabled=true`, 11 dept flags OFF, `students=0`, `auth_users=1`) · Cloudflare Worker `skp-school-os-staging` Version **`a6799908-f39c-4ddb-9fdc-79c079224287`** (`200/200` checks, rollback `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb`, `SUPABASE_SECRET_KEY` `secret_text` intact, `domains: []`). Migration **`000029`** is **ISOLATED CI ONLY**. **STOPPED BEFORE HOSTED ROLLOUT & PHASE 9.**

## 1. CI Verification Summary (`87a7336` — All 3 Workflows Same SHA)

| Workflow | Run | Commit | Result | Key Evidence |
| --- | --- | --- | --- | --- |
| `SKP School OS 2.0 CI` | [`52753433929`](https://github.com/infinity-me/SKP-SPS/actions/runs/52753433929) | `87a7336` | **`SUCCESS`** (`4/4` jobs) | Domain/bot/contracts/target-guard unit tests, `tsc --noEmit`, `build:vinext`, `next build`, `backend-p0-containment`, `student-fee-app-build` |
| `Isolated Supabase Integration Tests` | [`52753433808`](https://github.com/infinity-me/SKP-SPS/actions/runs/52753433808) | `87a7336` | **`SUCCESS`** (`117/117` E2E + browser, `0` fail, `0` skip) | `000001..000029` replay, `000017→000029` upgrade, `471`-row bootstrap, SQL RLS, `24/24` Auth, `18/18` P2, `8/8` P3, `9/9` P4, `7/7` P5, `7/7` P6, `13/13` P7, `6/6` P8, `9/9` P8.1, `10/10` P8.2, **`6/6` P8.3 (`runMarker=ci-52753433808-1`)**, `6/6` browser, `12/12` P7 closeout browser, `4/4` C4/D30 browser |
| `Mobile Native` (Android-only per owner) | [`52753433806`](https://github.com/infinity-me/SKP-SPS/actions/runs/52753433806) | `87a7336` | **`SUCCESS`** (`mobile-verify` + `android-isolated-apks-and-n25` `PASS`; `ios-simulator-builds` `SKIPPED`) | `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `aapt2` blocked-perm gate PASS, Paper `configChanges` keeps `fontScale`, `usesCleartextTraffic="true"` isolated only, `PREFLIGHT_OK` `auth=200/caps=200`, **`MAESTRO_N25_{STAFF_1,FAMILY_1,STAFF_2,FAMILY_2}=PASS`**, all 4 `DB_STAGE` checks PASS, **`FONT_SCALE_RESTORED=null (expected=null)`** |

*(Historical reference: `v0.1.2` `219d50d` runs `52741117466`/`52741117667`/`52741117496` hold the Fabric live `font_scale` failing controls `family-live-fs-15.png` / `staff-live-fs-15.png`; `52704009939` holds unsigned iOS Simulator cold-start boot before Android-only focus. Hosted `.staging` `v0.1.1` builds remain at `52681681119` / `b2d53e8`.)*

## 2. Deliverable Artifact Table (`v0.1.3` Paper Build `4` — `87a7336` + Preserved `.staging` `v0.1.1`)

| Deliverable | Package / Bundle ID | Version | Target Env | Signing Cert / Runtime Evidence | Artifact / CI | Size (bytes) | SHA-256 |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| **SKP Family — Android (Isolated, Paper)** | `in.skpsps.family.isolated` (`skpfamilyiso://`) | `0.1.3` (`versionCode: 4`) | Isolated loopback (`127.0.0.1`, `RUN_MARKER`) | Cert `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`; `usesCleartextTraffic="true"`, `fontScale` in `configChanges`, zero blocked perms; **`FAMILY_1=PASS` + `FAMILY_2=PASS`** on API 34; physical `iQOO I2011` updated in-place (`COLD_10=918ms`, `COLD_13=489ms`, `0` crash, `COLD 1.3` crisp, `LIVE 1.3/1.5` no clip / stays `1.0x`, placeholder hint blank on FuntouchOS 13) | CI [`52753433806`](https://github.com/infinity-me/SKP-SPS/actions/runs/52753433806) | `62,605,046` | `21e844fc2fb6f1dd6bb0b3d6d2395f0dd774a4e59d1175403470413ca8164edf` |
| **SKP Staff — Android (Isolated, Paper)** | `in.skpsps.staff.isolated` (`skpstaffiso://`) | `0.1.3` (`versionCode: 4`) | Isolated loopback (`127.0.0.1`, `RUN_MARKER`) | Same cert, `usesCleartextTraffic="true"`, `fontScale` in `configChanges`, zero blocked perms; **`STAFF_1=PASS` (real TOTP `aal2`) + `STAFF_2=PASS`** on API 34; physical `iQOO I2011` updated in-place (`COLD_10=1102ms`, `COLD_13=459ms`, `0` crash, `COLD 1.3` crisp, `LIVE 1.3/1.5` no clip / stays `1.0x`, placeholder hint blank on FuntouchOS 13) | CI [`52753433806`](https://github.com/infinity-me/SKP-SPS/actions/runs/52753433806) | `62,612,694` | `8efdd981b09bdee0b7fab564e34e7473b8c4c763bb6df917ee23f49d06c9942c` |
| **SKP Family — Android (Staging, UNTOUCHED)** | `in.skpsps.family.staging` (`skpfamily://`) | `0.1.1` (`versionCode: 2`) | Staging (`a6799908` / `pbabwsihoffmlujgykdp`) | Verified untouched on `iQOO I2011` before & after `v0.1.3` (`firstInstallTime=2026-12-30 00:21:12`, `lastUpdateTime=11:34:54`) | CI [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) | `68,504,353` | `5a820f3272cc759927cc4fbb415aadffda91ac810cde30a93b8344a2ac46039d` |
| **SKP Staff — Android (Staging, UNTOUCHED)** | `in.skpsps.staff.staging` (`skpstaff://`) | `0.1.1` (`versionCode: 2`) | Staging (`a6799908` / `pbabwsihoffmlujgykdp`) | Verified untouched on `iQOO I2011` before & after `v0.1.3` (`firstInstallTime=2026-12-30 00:21:19`, `lastUpdateTime=11:35:03`) | CI [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) | `68,503,225` | `8ef023138ed05ee635a11e0e461ef36de2f36508a6e8e9cee130a3428b8bffc6` |
| **iOS Simulator (Isolated, historical `52704009939`)** | `in.skpsps.{family,staff}.isolated` | `0.1.2` (`build 3`) | Simulator-only | Cold-start boot verified earlier; **signed-in `N25` NOT RUN** (deferred per owner Android-only focus) | CI [`52704009939`](https://github.com/infinity-me/SKP-SPS/actions/runs/52704009939) | `17,346,133` / `17,349,548` | `46326d66...eda8c5` / `6c4ff7d0...c9438a` |

## 3. Observed `v0.1.3` `P83-01..P83-06` & Ordered `DB_STAGE` Results (`87a7336`)

- **`phase8-3-v013-e2e.mjs` (`52753433808`, `runMarker=ci-52753433808-1`, `6/6 PASS`):**
  - `P83-01` (`360ms`): Unpublished homework feedback never leaks via `GET`, normal replay, or concurrent `23505` replay + `409 FEEDBACK_ALREADY_RELEASED` preserves published feedback.
  - `P83-02` (`107ms`): Clean `Rev 1 (North) → Rev 2 (South)`, `totalRows: 2` (double-tap creates zero `Rev 3`). *(Note: revoked guardian `403` is tested in `P83-06` rather than `P83-02`.)*
  - `P83-03` (`150ms`): Real 68-byte PNG upload/download SHA-256 parity (`shaMatched: true`) + unrelated teacher/sibling `403`.
  - `P83-04` (`125ms`): `D20` `withdraw_photo_consent` updates club membership **and** `/api/v1/me/departments` family projection (`publicity_consent: false`).
  - `P83-05` (`170ms`): `D31` Library `000xxx` leading-zero save/reload + Front Office `create_visitor` save/reload + wrong-role `403`.
  - `P83-06` (`43ms`): Revoked guardian link immediately denies `/api/v1/learning` and `/api/v1/me/departments` (`403`).
- **Ordered Full-Day `N25` `DB_STAGE` (`52753433806`, API 34):**
  - `after_staff_1`: `finalised=1 v=3 alerts=1 externalSent=0 hwCount=1` (after real in-app TOTP `aal1→aal2`).
  - `after_family_1`: `count=1 rev=1 body=North` (after guardian `₹650`, absence alert, Sibling B restricted + `Compass N25` hidden).
  - `after_staff_2`: `status=returned released=true feedback=Check cardinal direction` (private draft note saved first & hidden from family).
  - `after_family_2`: `count=2 r1=North r2=South` (`Save Private Note` hidden after release; `Rev 1` kept in history).
  - `staff-cold-13.png` confirms `MFA: aal2` persisted across cold restart.
- **Prior Regression Suites (`52753433808`):** `24/24` Auth, `18/18` P2, `8/8` P3, `9/9` P4, `7/7` P5, `7/7` P6, `13/13` P7, `6/6` P8, `9/9` P8.1, `10/10` P8.2 (`P82-10` covers attendance `v2` replay & `1` alert; `P8-00.3` covers `ROSTER_CHANGED` `409` — neither substitutes for device force-stop recovery!).

## 4. `N01`–`N26` Matrix (Separate Columns per Surface)

| ID | Summary | Android Emu (`API 34`) | Physical `iQOO I2011` (`Android 13`) | iOS Sim | API / DB | Browser | Notes / Honest Scope |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :--- |
| N01 | Clean workspace, IDs, zero secrets, target guard | `PASS` | `PASS` | `PASS` *(boot)* | `PASS` | `PASS` | `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `aapt2` PASS, `validate-target.mjs` `8/8` |
| N02 | Side-by-side install, cold start without Metro | `PASS` | `PASS` (`1196ms`/`750ms`) | `PASS` *(boot)* | N/A | N/A | `0` crash bytes, `.staging` `v0.1.1` untouched |
| N03 | ONE Family binary serves guardian + pupil | `PASS` *(Maestro)* | `NOT RUN` *(no local Docker)* | `NOT RUN` | `PASS` | `PASS` | Guardian → sign out → Pupil A in `in.skpsps.family.isolated` (`52741117496`) |
| N04 | Login, MFA, refresh, revocation, suspension | `PASS` *(real TOTP `aal2`)* | `NOT RUN` | `NOT RUN` | `PASS` (`24/24`) | `PASS` | `staff-1a/1b` upgraded `aal1 → aal2` in `MoreTab` (`NativeMfaCard`); persisted across `staff-cold-13.png` |
| N05 | Guardian multi-child scopes, sibling B isolation | `PASS` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `₹650` on A, `Unavailable / Restricted` + `Compass N25` hidden on B (`52753433806`) |
| N06 | Logout + shared-device switch clears caches | `PASS` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `homeworkQueue`/`finaliseOpStore` cleared on `signOut` |
| N07 | Attendance drill-down & published progress | `PASS` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | Staff finalise absent (`v=3`, `alerts=1`, `externalSent=0`) → Family `0.00% (0/1)` + absence alert |
| N08 | Homework publish, `North → South`, review/release | **`PASS` *(full 7-step)*** | `NOT RUN` | `NOT RUN` | `PASS` (`P83-01/02/03`) | `PASS` | Full Maestro `North` (`Rev 1`) → private note hidden → return/release → `South` (`Rev 2`, `Rev 1` kept); `68 B` PNG SHA-256 parity API-tested (`P83-03`); native file picker `NOT RUN` |
| N09 | Quiz cap, delayed solutions, EN/HI switch | `NOT RUN` *(quiz UI)* | `PASS` *(EN↔HI `v0.1.1`)* | `NOT RUN` | `PASS` | `PASS` | Quiz API verified in P5 `7/7` |
| N10 | Revised report `86% → 80%`, both PDFs kept | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` (`4/4`) | `p8-c4-term-e2e.mjs` `4/4` |
| N11 | Exact `₹650` parity & `1,106` invoices | `PASS` *(`₹650` shown)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-01/P82-08`) | `PASS` | `1,106` rows in `101ms`; live finance strictly OFF |
| N12 | Leave, consent expiry, PTM race | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` (`P5` `7/7`) | `PASS` | Concurrent PTM booking lock |
| N13 | Scoped inbox, preferences, bot help | `NOT RUN` *(signed-in)* | `PASS` *(bot `v0.1.1`)* | `NOT RUN` | `PASS` (`P81-02`) | `PASS` | Live bot reply on `iQOO` `v0.1.1` |
| N14 | Library, transport, certs (`certificates` scope + QR) | `PASS` *(pills visible)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-07/P82-09`) | `PASS` | `jsQR` decode + failed PDF recovery |
| N15 | Teacher scoping & exams GET isolation | `PASS` *(Class A)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-04/P82-02`) | `PASS` | Unassigned/expired denied `403` |
| N16 | Recoverable offline attendance draft + online finalise | `PASS` *(v2 draft+final)* | `NOT RUN` | `NOT RUN` | `PASS` (`P82-10`) | `PASS` | Unmarked pupil refusal screenshot verified (`fail-staff.png` on `52736503106`) |
| N17 | Concurrent edits, transferred pupil, stale roster | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` (`P8-00.3/P82-10`) | `PASS` | `ROSTER_CHANGED` `409` |
| N18 | Own payslip & post-exit guardian rights | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` (`P81-05`) | `PASS` | Self-only slips + exit preservation |
| N19 | Manager totals, SoD, delegation expiry | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` (`P7` `13/13`) | `PASS` | Live finance OFF |
| N20 | Assigned trip & gate tasks; GPS disabled | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` (`P7` `13/13`) | `PASS` | `transport_location_enabled=false` |
| N21 | Library leading-zero manual barcode lookup | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` (`P81-05`) | `PASS` | `000901` preserved |
| N22 | Device opt-in toggle, revoke note, disabled push | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` (`P81-06`) | N/A | `pushDeliveryEnabled: false` |
| N23 | EN/HI, Devanagari, live font scaling | **`PARTIAL` (`COLD 1.3` `PASS`; clipping gone, no live RN rescale; placeholder clip)** | **`PARTIAL` (`v0.1.3` Paper: `COLD 1.3` `PASS`, `LIVE 1.3/1.5` no clip / stays `1.0x`, blank placeholder hints on FuntouchOS 13)** | `PARTIAL` *(safe area)* | N/A | `PASS` | Paper `v0.1.3` eliminated `v0.1.2` Fabric clipping on **both** API 34 & `iQOO I2011` (`Android 13`), kept `Check cardinal direction|` cursor focus live, **but** mounted RN text stayed `1.0x` until cold restart. Also caught: missing explicit `placeholderTextColor={SKP_COLORS.muted}` (blank hints on FuntouchOS 13), `LoginScreen` native `EditText` placeholder clipping on API 34, and `family-cold-13.png` missing `insets.bottom` padding. TalkBack manual check `NOT RUN`. |
| N24 | Side-by-side install, prior-client compatibility | `PASS` | **`PASS` (`v0.1.2→v0.1.3` `-r` in-place, `.staging` `v0.1.1` untouched)** | `NOT RUN` | `PASS` (`v0.1.1` `409`) | N/A | Verified exact `firstInstallTime`/`lastUpdateTime` before & after on `iQOO I2011` (`FONT_SCALE_RESTORED=1.0`, `AFTER_REVERSE=` empty) |
| N25 | Cross-app school-day exercise | **`PASS` *(full 4-flow)*** | `NOT RUN` *(no local Docker on host)* | `NOT RUN` *(deferred)* | `PASS` (`P82/P83`) | `PASS` (`22/22`) | Full ordered `STAFF_1 → FAMILY_1 → STAFF_2 → FAMILY_2` + all 4 `DB_STAGE` checks (`52753433806`) |
| N26 | CI, checksums, screenshots, switches & docs | `PASS` | **`PASS` (`v0.1.3` Paper screenshots + `0` crash)** | `SKIPPED` *(per owner)* | `PASS` | `PASS` | All 3 workflows green on `87a7336`; human worksheets kept blank |

## 5. Open Items & Separate Verdicts (STOP Before Hosted Rollout & Phase 9)

1. **Android Emulator Acceptance (`v0.1.3`, `87a7336`):** **`PASS` for full 7-step ordered `N25` + `aal2` MFA + `Rev 1→2` + `DB_STAGE` + cleanup (`52753433806`)**; **`PARTIAL` on `N23` live mid-Activity `font_scale`** (RN clipping eliminated & cursor preserved, **but** mounted RN text stays `1.0x` until cold restart; native `EditText` placeholder wraps/clips; `family-cold-13.png` needs `insets.bottom` padding). TalkBack, native file-picker upload, force-stop attendance draft recovery, and `N09–N22` native screens remain `NOT RUN` (`P83-01..06` cover backend contracts separately).
2. **Physical Phone Acceptance (`iQOO I2011`, Android 13 / FuntouchOS 13):** **`PASS` for `v0.1.3` side-by-side in-place update (`0.1.2→0.1.3`), cold starts (`918ms`/`489ms` Family, `1102ms`/`459ms` Staff), `0` crash, `.staging` `v0.1.1` preserved untouched, `FONT_SCALE_RESTORED=1.0`, and `COLD 1.3` rendering**; **`PARTIAL` on `N23`** (clipping gone, mounted RN text stays `1.0x` until cold restart, **and missing `placeholderTextColor` leaves input hints invisible on FuntouchOS 13**). Signed-in `N25` on phone stays `NOT RUN` (no local Docker/Supabase on Windows host).
3. **Backend + Migration `000029` Staging Proposal (Separate from APK):** **READY TO PROPOSE** (`117/117` E2E + `6/6` `P83` + `22/22` browser + `4/4` `ci.yml` GREEN on `87a7336`; unpublished feedback leak fixed; `FEEDBACK_ALREADY_RELEASED` `409` active). **HOLD execution** until owner explicitly approves applying `000029` to `pbabwsihoffmlujgykdp` and deploying Worker.
4. **Future Staging APK (`.staging` `v0.1.3`):** **HOLD** until (a) `placeholderTextColor={SKP_COLORS.muted}`, `LoginScreen` placeholder height, and `insets.bottom` padding polish lands, and (b) owner decides whether cold-start `font_scale` (no live in-process RN rescale on Paper) is acceptable until a future RN `0.82+/0.83+` upgrade with Fabric `#57124`.
5. **Department Sign-Offs:** **`PENDING HUMAN REVIEW`** — [`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md) remains intentionally **blank**. **STOP before Phase 9.**
