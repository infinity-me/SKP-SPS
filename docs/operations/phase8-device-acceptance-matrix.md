# SKP School OS 2.0 — Phase 8 Mobile Artifact Table, `N01`–`N26` Matrix & `D15`–`D34` Evidence

**Isolated `v0.1.2` Final Green Code SHA:** `219d50d0299ed5befa0543505479d8f39de85e36` · **Branch:** `phase8/family-staff-mobile`
**Hosted Staging (UNCHANGED from Phase 8.1 — Zero Hosted Mutations):** Supabase `pbabwsihoffmlujgykdp` (`40` migration entries through `000028`, `207/207` RLS ON, `hr_enabled=true`, `transport_enabled=true`, 11 dept flags OFF, `students=0`, `auth_users=1`) · Cloudflare Worker `skp-school-os-staging` Version **`a6799908-f39c-4ddb-9fdc-79c079224287`** (`200/200` checks, rollback `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb`, `SUPABASE_SECRET_KEY` `secret_text` intact, `domains: []`). Migration **`000029`** is **ISOLATED CI ONLY**. **STOPPED BEFORE PHASE 9.**

## 1. CI Verification Summary (`219d50d` — All 3 Workflows Same SHA)

| Workflow | Run | Commit | Result | Key Evidence |
| --- | --- | --- | --- | --- |
| `SKP School OS 2.0 CI` | [`52741117466`](https://github.com/infinity-me/SKP-SPS/actions/runs/52741117466) | `219d50d` | **`SUCCESS`** (`4/4` jobs) | Domain/bot/contracts/target-guard unit tests, `tsc --noEmit`, `build:vinext`, `next build`, `backend-p0-containment`, `student-fee-app-build` |
| `Isolated Supabase Integration Tests` | [`52741117667`](https://github.com/infinity-me/SKP-SPS/actions/runs/52741117667) | `219d50d` | **`SUCCESS`** (`111/111` E2E + `22/22` browser, `0` fail, `0` skip) | `000001..000029` replay, `000017→000029` upgrade, `471`-row bootstrap, SQL RLS (`phase8_2_homework_and_d15.sql`), `24/24` Auth, `18/18` P2, `8/8` P3, `9/9` P4, `7/7` P5, `7/7` P6, `13/13` P7, `6/6` P8, `9/9` P8.1 (`basePaise=65000`, `scaledPaise=175450`, `D19` QR `jsQR` match `d06b2717-7203-4eaa-8065-2c07e2daaa78`), **`10/10` P8.2 (`runMarker=ci-52741117667-1`)**, `6/6` browser, `12/12` P7 closeout browser, `4/4` C4/D30 browser (`86%→80%`, both PDFs kept, revoke `403`) |
| `Mobile Native` (Android-only per owner) | [`52741117496`](https://github.com/infinity-me/SKP-SPS/actions/runs/52741117496) | `219d50d` | **`SUCCESS`** (`mobile-verify` + `android-isolated-apks-and-n25` `PASS`; `ios-simulator-builds` `SKIPPED`) | `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `aapt2` blocked-perm gate PASS, `configChanges` has NO `fontScale`, `usesCleartextTraffic="true"` isolated only, API 34 boot `26.76s`, `PREFLIGHT_OK` `auth=200/caps=200` (teacher, guardian `children=2`, pupilA), **`MAESTRO_N25_STAFF=PASS`**, **`MAESTRO_N25_FAMILY=PASS`**, **`FONT_SCALE_RESTORED=1.0`** |

*(Historical reference: `v0.1.2` unsigned iOS Simulator build + standalone cold-start launch passed on `52719824926` / `52704009939` before owner requested Android-only focus. Hosted `.staging` `v0.1.1` builds remain at `52681681119` / `b2d53e8`.)*

## 2. Deliverable Artifact Table (`v0.1.2` Isolated Build `3` — `219d50d` + Preserved `.staging` `v0.1.1`)

| Deliverable | Package / Bundle ID | Version | Target Env | Signing Cert / Runtime Evidence | Artifact / CI | Size (bytes) | SHA-256 |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| **SKP Family — Android (Isolated)** | `in.skpsps.family.isolated` (`skpfamilyiso://`) | `0.1.2` (`versionCode: 3`) | Isolated loopback (`127.0.0.1`, `RUN_MARKER`) | Cert `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`; `usesCleartextTraffic="true"`, `configChanges=0x000007b0`, zero blocked perms; **`MAESTRO_N25_FAMILY=PASS`** on API 34; installed side-by-side on `iQOO I2011` (`1,196ms` cold, `0` crash bytes, `COLD 1.3` crisp, `LIVE 1.3/1.5` clips!) | CI [`52741117496`](https://github.com/infinity-me/SKP-SPS/actions/runs/52741117496) | `68,518,089` | `1f8b6b58774943cff8db74d951e7c4851b5351042a2fe1bb229448f195b5821e` |
| **SKP Staff — Android (Isolated)** | `in.skpsps.staff.isolated` (`skpstaffiso://`) | `0.1.2` (`versionCode: 3`) | Isolated loopback (`127.0.0.1`, `RUN_MARKER`) | Same cert, `usesCleartextTraffic="true"`, `configChanges=0x000007b0`, zero blocked perms; **`MAESTRO_N25_STAFF=PASS`** on API 34; installed side-by-side on `iQOO I2011` (`750ms` cold, `0` crash bytes, `LIVE 1.3/1.5` clips!) | CI [`52741117496`](https://github.com/infinity-me/SKP-SPS/actions/runs/52741117496) | `68,524,601` | `4ae8539d9c36f9a4e348be78affee3155ad216392463e7f22d97e78191e07f7a` |
| **SKP Family — Android (Staging, UNTOUCHED)** | `in.skpsps.family.staging` (`skpfamily://`) | `0.1.1` (`versionCode: 2`) | Staging (`a6799908` / `pbabwsihoffmlujgykdp`) | Preserved on `iQOO I2011` (`firstInstallTime=2026-12-30 00:21:12`, verified untouched before unplug) | CI [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) | `68,504,353` | `5a820f3272cc759927cc4fbb415aadffda91ac810cde30a93b8344a2ac46039d` |
| **SKP Staff — Android (Staging, UNTOUCHED)** | `in.skpsps.staff.staging` (`skpstaff://`) | `0.1.1` (`versionCode: 2`) | Staging (`a6799908` / `pbabwsihoffmlujgykdp`) | Preserved on `iQOO I2011` (`firstInstallTime=2026-12-30 00:21:19`, verified untouched before unplug) | CI [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) | `68,503,225` | `8ef023138ed05ee635a11e0e461ef36de2f36508a6e8e9cee130a3428b8bffc6` |
| **iOS Simulator (Isolated, historical `52704009939`)** | `in.skpsps.{family,staff}.isolated` | `0.1.2` (`build 3`) | Simulator-only | Cold-start boot verified earlier; **signed-in `N25` NOT RUN** (deferred per owner Android-only focus; no Docker/local Supabase on `macos-latest`) | CI [`52704009939`](https://github.com/infinity-me/SKP-SPS/actions/runs/52704009939) | `17,346,133` / `17,349,548` | `46326d66...eda8c5` / `6c4ff7d0...c9438a` |

## 3. Observed `P82-01..P82-10` Isolated Numbers (`52741117667`, `runMarker=ci-52741117667-1`)

- `P82-01` (`477ms`): `North → South` (`northRev: 1`, `southRev: 5`, `storageFiles: 2`), Hindi equal-len, file-only, changed attachment, legacy `v0.1.1` `mobhw-*` returning `409 IDEMPOTENCY_KEY_CONFLICT`, concurrent double-tap `[200, 201]`.
- `P82-02` (`291ms`): Teacher homework scoping, unreleased note hidden from pupil/guardian, guardian/unrelated/expired-teacher `403`.
- `P82-03` (`305ms`): **`D15` concurrent PO approval race `raceStatuses: [200, 409]`** (`BUDGET_EXCEEDED`), `openAfterRec: 500000` (`₹5,000`), `availAfterRec: 3800000` (`₹38,000`), `availAfterRelease: 4300000` (`₹43,000`).
- `P82-04` (`494ms`): `D16` asset custody transfer → issue → repair → return → retire & stock reconcile (`10 - 3 = 7`, silent edit `403`).
- `P82-05` (`323ms`): `D20` club cap `1`, waitlist `409`, photo consent withdrawal updates public projection.
- `P82-06` (`368ms`): `D22` complaint excludes implicated handler, internal note hidden from family, independent appeal `403/200`.
- `P82-07` (`183ms`): `D28` single pupil (open loan + pending cert + active transport + unpaid invoice `₹450`) transfer + separate pupil double promote.
- `P82-08` (`282ms`): Ledger boundaries `403` (sibling/removed/expired/other-school) + **`1,106` invoices returned with zero loss/dup in `101ms`**.
- `P82-09` (`136ms`): `D19` failed PDF storage recovery (`409 → 422 mismatch → 200 retry → 409 PDF_ALREADY_READY`).
- `P82-10` (`135ms`): Attendance `v2` durable finalise replay (`1` alert) + `ROSTER_CHANGED` `409`.
- `P81-01`: `basePaise: 65000` (`₹650`), `scaledPaise: 175450`, `invoicesTotal: 1106`.
- `p8-c4-term-e2e.mjs`: `4/4 PASS` (`86% → 80%`, both PDF revisions retained, revoke `403`).

## 4. `N01`–`N26` Matrix (Separate Columns per Surface)

| ID | Summary | Android Emu (`API 34`) | Physical `iQOO I2011` (`Android 13`) | iOS Sim | API / DB | Browser | Notes / Honest Scope |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :--- |
| N01 | Clean workspace, IDs, zero secrets, target guard | `PASS` | `PASS` | `PASS` *(boot)* | `PASS` | `PASS` | `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `aapt2` PASS, `validate-target.mjs` `8/8` |
| N02 | Side-by-side install, cold start without Metro | `PASS` | `PASS` (`1196ms`/`750ms`) | `PASS` *(boot)* | N/A | N/A | `0` crash bytes, `.staging` `v0.1.1` untouched |
| N03 | ONE Family binary serves guardian + pupil | `PASS` *(Maestro)* | `NOT RUN` *(no local Docker)* | `NOT RUN` | `PASS` | `PASS` | Guardian → sign out → Pupil A in `in.skpsps.family.isolated` (`52741117496`) |
| N04 | Login, MFA, refresh, revocation, suspension | `PASS` *(login/logout)* | `NOT RUN` | `NOT RUN` | `PASS` (`24/24`) | `PASS` | Native `NativeMfaCard` UI shipped; TOTP AAL2 tested in Auth E2E (`52741117667`) |
| N05 | Guardian multi-child scopes, sibling B isolation | `PASS` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `₹650` on A, `Unavailable / Restricted` on B (`52741117496`); inverse chips fixed in `7273f8b` |
| N06 | Logout + shared-device switch clears caches | `PASS` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `homeworkQueue`/`finaliseOpStore` cleared on `signOut` |
| N07 | Attendance drill-down & published progress | `PASS` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | Staff finalise absent → Family shows **`0.00% (0/1)`** live |
| N08 | Homework publish, `North → South`, review/release | `PASS` *(publish→view)* | `NOT RUN` | `NOT RUN` | `PASS` (`P82-01/02`) | `PASS` | Staff published `Compass N25` → Family saw it; full `North → South` + Hindi + legacy `409` proved in `P82-01/02` |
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
| N23 | EN/HI, Devanagari, live font scaling | **`FAIL` (LIVE `1.3/1.5` clips; `COLD 1.3` `PASS`)** | **`FAIL` (LIVE `1.3/1.5` clips; `COLD 1.3` `PASS`)** | `PARTIAL` *(safe area)* | N/A | `PASS` | **Upstream RN `0.81.5` Fabric live-`fontScale` bug reproduced on BOTH Android 13 & stock API 34** even with `fontScale` removed from `configChanges` (`0x000007b0`). Tracked for `v0.1.3`. TalkBack/VoiceOver manual check `NOT RUN`. |
| N24 | Side-by-side install, prior-client compatibility | `PASS` | `PASS` *(cert match + side-by-side)* | `NOT RUN` | `PASS` (`v0.1.1` `409`) | N/A | `.staging` `v0.1.1` preserved untouched on `iQOO` |
| N25 | Cross-app school-day exercise | **`PASS` *(Staff→DB→Family)*** | `NOT RUN` *(no local Docker)* | `NOT RUN` *(deferred)* | `PASS` (`P82-01..10`) | `PASS` (`22/22`) | Full `North→South` revision submission tested via API (`P82-01`); Staff publish + attendance finalise → Family `₹650` / sibling restriction / `Compass N25` / `0.00% (0/1)` proved via Maestro (`52741117496`) |
| N26 | CI, checksums, screenshots, switches & docs | `PASS` | `PASS` | `SKIPPED` *(per owner)* | `PASS` | `PASS` | All 3 workflows green on `219d50d`; human worksheets kept blank |

## 5. Open Items & Separate Verdicts

1. **Android Signed-In Acceptance (Isolated Emulator):** **`PASS` for `N25` core cross-app school-day loop** (`52741117496`), with **`FAIL` / `OPEN` on `N23` live mid-Activity `font_scale` `1.0 → 1.3 / 1.5`** (cold `1.3x` crisp). TalkBack and native `North → South` text-submission Maestro step remain `NOT RUN` (API-tested in `P82-01`).
2. **iOS Simulator Signed-In Acceptance:** **`DEFERRED` / `NOT RUN`** per owner Android-only focus (2026-12-30); earlier unsigned cold-start boot screenshots retained for reference (`52704009939`). Physical iPhone signing `PENDING` (no Apple Developer account).
3. **Physical-Device Findings (`iQOO I2011`, Android 13):** Side-by-side `.isolated` `v0.1.2` installed cleanly (`1,196ms`/`750ms`, `0` crash, `.staging` `v0.1.1` preserved untouched); `COLD 1.3` **crisp**; **`LIVE 1.0 → 1.3 / 1.5` STILL CLIPS** (`PID` / `ActivityRecord` stayed alive, RN `0.81.5` Fabric cache). Phone was unplugged after verification.
4. **Department Sign-Offs:** **`PENDING HUMAN REVIEW`** — [`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md) remains intentionally **blank**.
5. **Readiness to Propose a Later Staging Update:** **Ready for backend/web migration `000029` + homework/PO/ledger hardening proposal**, but **HOLD promoting `v0.1.2` mobile APK to `.staging` until `v0.1.3` resolves the RN `0.81.5` Fabric live `font_scale` clipping** (unless owner accepts `COLD`-only large-text support temporarily). **Do NOT deploy without explicit owner approval. Stop before Phase 9.**
