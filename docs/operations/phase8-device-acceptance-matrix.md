# SKP School OS 2.0 — Phase 8 Mobile Artifact Table, `N01`–`N26` Matrix & Backend Proposal Evidence

**Isolated `v0.1.4` Final Green Code SHA:** **`23ef94dae2bd4eee903f7dfc865a33141c08cafc`** · **Branch:** `phase8/family-staff-mobile`
**Hosted Staging (UNCHANGED — Zero Hosted Mutations):** Supabase `pbabwsihoffmlujgykdp` (`40` migration entries through `000028`, `207/207` RLS ON, `hr_enabled=true`, `transport_enabled=true`, 11 dept flags OFF, `students=0`, `auth_users=1`) · Cloudflare Worker `skp-school-os-staging` Version **`a6799908-f39c-4ddb-9fdc-79c079224287`** (`acd7e19`, `200/200` checks, rollback `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb`, `SUPABASE_SECRET_KEY` `secret_text` intact, `domains: []`). Migration **`000029`** (`sha256=daa6025bd954e87b2aeb0347e26e1baa34100da53dc00da05b95a66c44d8d638`) is **ISOLATED CI ONLY** — unapplied proposal in [`phase8-backend-staging-proposal.md`](phase8-backend-staging-proposal.md). **STOPPED BEFORE HOSTED ROLLOUT & PHASE 9.**

## 1. CI Verification Summary (`23ef94d` — All 3 Workflows Same SHA)

| Workflow | Run | Commit | Result | Key Evidence |
| --- | --- | --- | --- | --- |
| `SKP School OS 2.0 CI` | [`52771931255`](https://github.com/infinity-me/SKP-SPS/actions/runs/52771931255) | `23ef94d` | **`SUCCESS`** (`4/4` jobs) | Domain/bot/contracts/target-guard + **`runner-safety.test.mjs` (Bash + PowerShell)**, `tsc --noEmit`, `build:vinext`, `next build`, `backend-p0-containment`, `student-fee-app-build` |
| `Isolated Supabase Integration Tests` | [`52771931382`](https://github.com/infinity-me/SKP-SPS/actions/runs/52771931382) | `23ef94d` | **`SUCCESS`** (`0` fail, `0` skip) | `000001..000029` replay, `000017→000029` upgrade, `471`-row bootstrap, SQL RLS, **`146/146` unit/contract/migration tests**, **`6/6` `P83`**, all prior E2E (`117/117` total) & `22/22` Playwright browser suites |
| `Mobile Native` (Android-only per owner) | [`52771931279`](https://github.com/infinity-me/SKP-SPS/actions/runs/52771931279) | `23ef94d` | **`SUCCESS`** (`mobile-verify` + `android-isolated-apks-and-n25` `PASS`; `ios-simulator-builds` `SKIPPED`) | `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, manifest/cert/perm/SHA-256 gates PASS, **`fontScale` removed on Paper** (`removeFontScale: true`), `usesCleartextTraffic="true"` isolated only, **ALL 8 ordered `MAESTRO_N25_*` stages `PASS` + all 6 `DB_STAGE` checks `PASS` + live `1.0→1.3→1.5→1.0` genuinely resized w/ zero clipping + `FONT_SCALE_RESTORED=null (expected=null)`** |

## 2. Deliverable Artifact Table (`v0.1.4` Candidate + Version-Labeled Historical Builds)

| Deliverable | Package / Bundle ID | Version | Target Env | Signing Cert / Runtime Evidence | CI | Size (bytes) | SHA-256 |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| **SKP Family — Android (Isolated, Paper+recreate)** | `in.skpsps.family.isolated` (`skpfamilyiso://`) | **`0.1.4` (`versionCode: 5`)** | Isolated loopback (`127.0.0.1`, `RUN_MARKER`) | Cert `fac61745...b9c`; `fontScale` removed, `SkpTextInput` high-contrast hints, `insets.bottom`, `SecureStore` mode/child persistence; **`FAMILY_1` + `2A_HIDDEN` + `FAMILY_2` + `FAMILY_3_GUARDIAN` `PASS`**, live `1.3`/`1.5` byte-exact to `cold-13`/`cold-15` (`212,865`/`220,277` B); physical `iQOO I2011` `NOT RUN` (unplugged) | [`52771931279`](https://github.com/infinity-me/SKP-SPS/actions/runs/52771931279) | `62,606,342` | `75df5397de4dd1a3d7dd4e5e724e6ceff9db450edf31911d031c14b2190daba3` |
| **SKP Staff — Android (Isolated, Paper+recreate)** | `in.skpsps.staff.isolated` (`skpstaffiso://`) | **`0.1.4` (`versionCode: 5`)** | Isolated loopback (`127.0.0.1`, `RUN_MARKER`) | Same cert & config; **`STAFF_1` (real TOTP `aal2`) + `STAFF_2A_PRIVATE` + `STAFF_2B_RELEASE` + `STAFF_3_FINAL` `PASS`**, live `1.3`/`1.5` scaled cleanly w/ `MFA: aal2` kept, `return-10` byte-exact to `baseline-10` (`119,636` B); physical `iQOO I2011` `NOT RUN` (unplugged) | [`52771931279`](https://github.com/infinity-me/SKP-SPS/actions/runs/52771931279) | `62,612,914` | `5a40859de623aa4e84e6b31f9dfabb9d747dbcfa47edf07734a1c1c15fefcb41` |
| *Historical `v0.1.3` Paper (fontScale kept)* | `in.skpsps.{family,staff}.isolated` | `0.1.3` (`versionCode: 4`) | Isolated | Physical `iQOO I2011`: **`COLD_10=918ms`/`1102ms`, `COLD_13=489ms`/`459ms`**, `0` crash, `.staging` untouched, no clip / stayed `1.0x` live, blank hints on FuntouchOS 13 | [`52753433806`](https://github.com/infinity-me/SKP-SPS/actions/runs/52753433806) | `62,605,046` / `62,612,694` | `21e844fc...edf` / `8efdd981...42c` |
| *Historical `v0.1.2` Fabric (failing live control)* | `in.skpsps.{family,staff}.isolated` | `0.1.2` (`versionCode: 3`) | Isolated | Physical `iQOO I2011`: **`1,196ms`/`750ms` cold**, `LIVE 1.3/1.5` brutally clipped (RN `#52895`) | [`52741117496`](https://github.com/infinity-me/SKP-SPS/actions/runs/52741117496) | `68,518,089` / `68,524,601` | `1f8b6b58...21e` / `4ae8539d...f7a` |
| **SKP Family — Android (Staging, UNTOUCHED)** | `in.skpsps.family.staging` (`skpfamily://`) | `0.1.1` (`versionCode: 2`) | Staging (`a6799908` / `pbabwsihoffmlujgykdp`) | Preserved on `iQOO I2011` (`firstInstallTime=2026-12-30 00:21:12`, `lastUpdateTime=11:34:54`) | [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) | `68,504,353` | `5a820f3272cc759927cc4fbb415aadffda91ac810cde30a93b8344a2ac46039d` |
| **SKP Staff — Android (Staging, UNTOUCHED)** | `in.skpsps.staff.staging` (`skpstaff://`) | `0.1.1` (`versionCode: 2`) | Staging (`a6799908` / `pbabwsihoffmlujgykdp`) | Preserved on `iQOO I2011` (`firstInstallTime=2026-12-30 00:21:19`, `lastUpdateTime=11:35:03`) | [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) | `68,503,225` | `8ef023138ed05ee635a11e0e461ef36de2f36508a6e8e9cee130a3428b8bffc6` |
| *iOS Simulator (Deferred)* | `in.skpsps.{family,staff}.isolated` | `0.1.2` (`build 3`) | Simulator-only | Unsigned cold-start boot only; signed-in `N25` `NOT RUN` (deferred by owner) | [`52704009939`](https://github.com/infinity-me/SKP-SPS/actions/runs/52704009939) | `17,346,133` / `17,349,548` | `46326d66...eda8c5` / `6c4ff7d0...c9438a` |

## 3. Observed `v0.1.4` Extended School-Day `DB_STAGE` Proof (`52771931279`, API 34)

Every query checked `res.error === null` BEFORE counting rows:
1. `MAESTRO_N25_STAFF_1=PASS` → `DB_STAGE after_staff_1`: `finalised=1 v=3 alerts=1 sibBAlerts=0 externalSent=0 hwCount=1` (real in-app TOTP `aal1→aal2`).
2. `MAESTRO_N25_FAMILY_1=PASS` → `DB_STAGE after_family_1`: `count=1 rev=1 body=North` (guardian `₹650` + alert on A; Sibling B `Unavailable / Restricted` + B Inbox empty of absence alert + `Compass N25` hidden).
3. `MAESTRO_N25_STAFF_2A_PRIVATE=PASS` → `DB_STAGE after_staff_2_private`: `released=false hasNote=true`.
4. `MAESTRO_N25_FAMILY_2A_HIDDEN=PASS` → Pupil refresh confirmed `"Feedback pending teacher release."` and private note **hidden**.
5. `MAESTRO_N25_STAFF_2B_RELEASE=PASS` → `DB_STAGE after_staff_2_release`: `status=returned released=true feedback=Check cardinal direction`.
6. `MAESTRO_N25_FAMILY_2=PASS` → `DB_STAGE after_family_2`: `count=2 r1=North r2=South`.
7. `MAESTRO_N25_STAFF_3_FINAL=PASS` → `DB_STAGE after_staff_3_final`: `count=2 r2Status=reviewed r2Released=true r2Feedback=Correct final answer`.
8. `MAESTRO_N25_FAMILY_3_GUARDIAN=PASS` → Guardian signed back into **same** Family APK, confirmed `"Correct final answer"` on A & absent on B.
9. `ORIG_FONT_SCALE=null` → **`FONT_SCALE_RESTORED=null (expected=null)`**.

*(Separate web/API proof in `52771931382`: `6/6` `P83`, `146/146` unit/contract/migration, `117/117` E2E, `22/22` Playwright browser suites; `P83-01` unpublished feedback leak fix + `409 FEEDBACK_ALREADY_RELEASED`, `P83-02` `Rev 1→2 totalRows=2`, `P83-03` 68-byte PNG SHA-256 parity, `P83-04` `D20` family projection update, `P83-05` `D31` Library `000xxx` + Front Office visitor + wrong-role `403`, `P83-06` revoked guardian `403`.)*

## 4. `N01`–`N26` Acceptance Register (Separate Columns per Surface)

| ID | Summary | Android Emu (`v0.1.4`, API 34) | Physical `iQOO I2011` (Version-Labeled) | iOS Sim | API / DB (`52771931382`) | Browser (`22/22`) | Honest Scope / Remaining Gap |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :--- |
| N01 | Clean workspace, IDs, zero secrets, target & runner guards | `PASS` | `PASS` (`v0.1.3`) | `PASS` *(boot)* | `PASS` | `PASS` | `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `runner-safety.test.mjs` `2/2` |
| N02 | Side-by-side install, cold start w/o Metro | `PASS` | `PASS` (`v0.1.2`: `1196/750ms`; `v0.1.3`: `918/1102ms` @1.0, `489/459ms` @1.3; `v0.1.4`: `NOT RUN`) | `PASS` *(boot)* | N/A | N/A | `v0.1.4` unplugged; `.staging` `v0.1.1` preserved |
| N03 | ONE Family binary serves guardian + pupil | `PASS` | `NOT RUN` *(no local Docker)* | `NOT RUN` | `PASS` | `PASS` | Guardian → Pupil A → Guardian in same `in.skpsps.family.isolated` |
| N04 | Login, MFA, refresh, revocation, suspension | `PASS` *(real TOTP `aal2`)* | `NOT RUN` | `NOT RUN` | `PASS` (`24/24`) | `PASS` | `aal2` persisted across `font_scale` Activity recreate + cold restart |
| N05 | Guardian multi-child scopes, sibling B isolation (incl. B Inbox) | `PASS` | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `₹650` + alert + final comment on A; restricted + empty B Inbox + hidden homework on B |
| N06 | Logout + shared-device switch clears caches | `PASS` | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `homeworkQueue`, `finaliseOpStore`, UI mode/child keys cleared on `signOut` |
| N07 | Attendance drill-down & published progress | `PASS` | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `finalised=1 v=3 alerts=1 sibBAlerts=0 externalSent=0` → `0.00% (0/1)` |
| N08 | Homework `North → private hidden → return → South → final → guardian` | **`PASS` *(8-stage)*** | `NOT RUN` | `NOT RUN` | `PASS` (`P83-01/02/03`) | `PASS` | Android file picker & interrupted mid-upload fault test remain `NOT RUN` (`P83-03` covers PNG SHA-256 via API) |
| N09 | Quiz cap, delayed solutions, EN/HI switch | `NOT RUN` *(quiz UI)* | `PASS` *(EN↔HI `v0.1.1`)* | `NOT RUN` | `PASS` (`P5`) | `PASS` | Native quiz runner UI deferred; API verified in `P5` `7/7` |
| N10 | Revised report `86% → 80%`, both PDFs kept | `NOT RUN` *(native PDF)* | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` (`4/4`) | `p8-c4-term-e2e.mjs` `4/4` browser PDF + revoke `403` |
| N11 | Exact `₹650` parity, proof retry & `1,106` invoices | `PARTIAL` *(`₹650` shown)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-01/P82-08`) | `PASS` | Native manual claim upload UI disabled while live finance OFF |
| N12 | Leave, consent expiry, PTM race | `NOT RUN` | `NOT RUN` | `NOT RUN` | `PASS` (`P5`) | `PASS` | Backend lock verified; native form UI not exercised in Maestro |
| N13 | Scoped inbox, preferences, bot help | `PASS` *(scoped Inbox + alert)* | `PASS` *(bot `v0.1.1`)* | `NOT RUN` | `PASS` (`P81-02`) | `PASS` | B Inbox verified empty of A's alert; public help screen tested visually |
| N14 | Library, transport, certs (`certificates` scope + QR) | `PARTIAL` *(badges visible)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-07/P82-09`) | `PASS` | `jsQR` + failed PDF recovery API-tested |
| N15 | Teacher scoping & exams GET isolation | `PASS` *(Class A)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-04/P82-02`) | `PASS` | Unassigned/expired teacher denied `403` |
| N16 | Recoverable offline attendance draft + online finalise | `PARTIAL` *(v2 draft+final)* | `NOT RUN` | `NOT RUN` | `PASS` (`P82-10`) | `PASS` | Device force-stop draft resume test in Maestro remains `NOT RUN` |
| N17 | Concurrent edits, transferred pupil, stale roster | `NOT RUN` *(device)* | `NOT RUN` | `NOT RUN` | `PASS` (`P8-00.3/P82-10`) | `PASS` | `ROSTER_CHANGED` `409` API-verified; device conflict UI not exercised in Maestro |
| N18 | Own payslip & post-exit guardian rights | `NOT RUN` *(native UI)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-05`) | `PASS` | Self-only slips + exit rights verified in `P81-05` |
| N19 | Manager totals, SoD, delegation expiry | `NOT RUN` *(native UI)* | `NOT RUN` | `NOT RUN` | `PASS` (`P7` `13/13`) | `PASS` | Management summary card built; `D15`/`D26` API-verified |
| N20 | Assigned trip & gate tasks; GPS disabled | `NOT RUN` *(native UI)* | `NOT RUN` | `NOT RUN` | `PASS` (`P7` `13/13`) | `PASS` | `transport_location_enabled=false` |
| N21 | Library leading-zero manual barcode lookup | `NOT RUN` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-05/P83-05`) | `PASS` | Manual `SkpTextInput` built in `WorkTab.tsx`; `000xxx` API-verified |
| N22 | Device opt-in toggle, revoke note, disabled push | `NOT RUN` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-06`) | N/A | `pushDeliveryEnabled: false` |
| N23 | EN/HI, Devanagari, live font scaling, hints & safe areas | **`PASS` *(live `1.0→1.3→1.5→1.0` + hints + insets; TalkBack `NOT RUN`)*** | `PARTIAL` *(`v0.1.3` tested; `v0.1.4` `NOT RUN` unplugged)* | `PARTIAL` | N/A | `PASS` | **`v0.1.4` Paper+recreate genuinely resizes live w/ zero clipping & keeps `MFA: aal2`**, `return-10` byte-exact (`119,636 B`), minor 1px `"Today"` descender brush @`1.5x` noted. TalkBack & `iQOO` `v0.1.4` check remain `NOT RUN`. |
| N24 | Side-by-side install, prior-client compatibility | `PASS` | `PASS` *(`v0.1.2→v0.1.3` `-r`, `.staging` untouched)* | `NOT RUN` | `PASS` (`v0.1.1` `409`) | N/A | `v0.1.4` uses same V2 cert `fac61745...b9c` |
| N25 | Full cross-app school-day exercise | **`PASS` *(all 8 Maestro + 6 DB stages)*** | `NOT RUN` *(no local Docker)* | `NOT RUN` *(deferred)* | `PASS` (`P82/P83`) | `PASS` (`22/22`) | **Note:** final revocation step runs in `P83-06` API; web reload runs in `22/22` browser suites (separate fixtures from Maestro DB) |
| N26 | CI, checksums, screenshots, switches & docs | `PASS` | `PASS` *(`v0.1.3`; `v0.1.4` unplugged)* | `SKIPPED` *(per owner)* | `PASS` | `PASS` | All 3 workflows green on `23ef94d`; human sheet kept blank |

## 5. Separate Release Decisions (STOP Before Hosted Rollout & Phase 9)

1. **Android Isolated Test Build (`v0.1.4`, `23ef94d`, API 34):** **`PASS` for `N01–N08`, `N13`, `N15`, `N24`, `N25` (8-stage + 6 `DB_STAGE`), live `1.0→1.3→1.5→1.0` scaling, readable hints, and device restoration.** Remaining non-blocking test gaps: TalkBack manual pass, native file picker / interrupted upload fault injection, force-stop offline attendance draft resume in Maestro, and native Maestro coverage for `N09`, `N10`, `N12`, `N17–N22` (currently API/browser verified).
2. **Physical Phone (`iQOO I2011`, Android 13 / FuntouchOS 13):** **`NOT RUN` for `v0.1.4`** (device unplugged; `v0.1.3` passed side-by-side update & `0` crash with `.staging` `v0.1.1` preserved untouched, exposing the missing `placeholderTextColor` bug now fixed in `v0.1.4`). Run `.\tools\mobile\run-android-isolated-usb.ps1 -Mode DryRun -ExpectedVersionCode 5` then `-Mode InstallOnly` once plugged back in.
3. **Backend + Migration `000029` Staging Proposal ([`phase8-backend-staging-proposal.md`](phase8-backend-staging-proposal.md)):** **`APPROVE FOR STAGING APPLICATION` (UNAPPLIED — awaiting owner confirmation of backup check + live preflight).** Independent of mobile APK polish.
4. **Future Staging APK (`.staging` `v0.1.4`):** **HOLD** until `v0.1.4` is visually checked on physical `iQOO I2011` (`SkpTextInput` hints on FuntouchOS 13 + live `1.3`/`1.5` resize) and owner approves deploying the backend proposal first.
5. **iOS:** **`DEFERRED`** per owner decision. **Human Department Sign-Offs:** **`PENDING HUMAN REVIEW`** ([`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md) kept blank). **STOP before Phase 9.**
