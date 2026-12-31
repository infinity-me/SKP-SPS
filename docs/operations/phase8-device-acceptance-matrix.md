# SKP School OS 2.0 — Phase 8 Mobile Artifact Table, `N01`–`N26` Matrix & Rollout Evidence

**Approved Backend SHA (Dry-Ran Locally, NOT Deployed):** **`3dd42ac37cb6d5da51dede242d697cbcda54d327`** · **Latest Isolated Mobile (`v0.1.6`, `versionCode: 7`):** `49452c2` / `df7ca18` (+ Maestro scroll fix) · **Branch:** `phase8/family-staff-mobile`
**Hosted Staging (UNTOUCHED — `000029` / `c925617`):** Supabase `pbabwsihoffmlujgykdp` (**Free plan — backup gate open**, `41` entries, `207/207` RLS ON, `students=0`, `storage_objects=0`, `auth_users=1`, `verified_mfa_factors=1`, `hr_enabled=true`, `transport_enabled=true`, 14 flags OFF) · Worker `f8670956-cfe4-478b-82d4-f865aee31567` (`SUPABASE_SECRET_KEY` `secret_text`, `domains: []`, owner AAL2 `server-status 5/5` `PASS`). **STOPPED AT SECTION 4 BACKUP/RECOVERY GATE BEFORE HOSTED `000030`, WORKER `3dd42ac`, `.staging` APKS, & PHASE 9.**

## 0. Physical `iQOO I2011` (`ANDROID=13`, `TARGET_HASH=8e13c698`) Verification — 2026-12-31

| Build | Installed (`vc`) | Cold Starts (No Metro) | Interactive / Visual Results | Crash Log | `font_scale` Restore | `.staging` `v0.1.1` |
| --- | --- | --- | --- | :---: | --- | :---: |
| **`v0.1.5` (`3dd42ac` / `52816198256`)** | `vc=6` (`f06f68b6...deed` / `8e8c7af2...37de`) | Family: **`687 / 806 / 735 ms`** · Staff: **`623 / 646 / 540 ms`** (`@1.0/@1.3/@1.5`) | Live `1.0→1.3→1.5→1.0` & cold `1.3`/`1.5` clean; Hindi Devanagari crisp; FuntouchOS 13 placeholders visible; Student **`000123`** + keyboard + scroll verified; Guardian Email form verified; Staff hyphen/leading-zero **`TH-0042`** confirmed (`adb input text` dropped 1 rapid keystroke) | `0` | **`font_scale=1.0` (`present=true`)** | **UNTOUCHED (`vc=2`)** |
| **`v0.1.6` (`49452c2` / `52927961377`)** | **`vc=7` (`1debca84...717` / `2e12ec74...862`)** | Family: **`1017 ms`** · Staff: **`663 ms`** (`@1.0`) | **`Today` tab descender clipping FIXED** (visually verified on `staff-live-15.png` & `staff-cold-15.png` @ `1.5x` with `MFA: aal2` kept); `family-sign-out-all` added | `0` | **`font_scale=1.0` (`present=true`)** | **UNTOUCHED (`vc=2`)** |

*(Note: Accidental notification-shade capture from initial `v0.1.5` tap test was deleted immediately and excluded from artifacts.)*

## 1. CI Verification Summary (`3dd42ac` Backend + `49452c2`/`df7ca18` Mobile `v0.1.6`)

| Workflow | Run | Commit | Result | Key Evidence |
| --- | --- | --- | --- | --- |
| `SKP School OS 2.0 CI` | [`52816198276`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198276) | `3dd42ac` | **`SUCCESS`** (`4/4` jobs) | `backend-p0-containment`, `frontend-build`, `student-fee-app-build`, `domain-and-bot-tests` (**`126/126` pass, `0` fail, `0` skip**) |
| `Isolated Supabase Integration Tests` | [`52816198319`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198319) | `3dd42ac` | **`SUCCESS`** (`2/2` jobs) | Clean `000001..000030` replay, `000017→000030` upgrade, `471`-row bootstrap, T15 RLS (`login_identifiers` + `session_auth_entries`) + Storage SHA-256 (`8f986866...8615`), **`GENERATED_TYPES_000030_VERIFIED_9_OF_9` (`425,048` B)**, **`COMMITTED_TYPES_000030_EXACT_MATCH=true`**, `24/24` Auth, `18/18` P2, `8/8` P3, `9/9` P4, `7/7` P5, `7/7` P6, `13/13` P7, `6/6` P8, `9/9` P8.1, `10/10` P8.2, `6/6` P8.3, **`10/10` P8.4 School-ID** (incl. 5-route multi-role/refresh/MFA `aal2` + atomic recovery `expired=401, race=[200,401], reuse=401, oldSession=401, entryRevoke=direct_provider/0 roles, oldPw=401, newPw=200`), `22/22` Playwright (`6+12+4`), **`148/148` unit/contract (`0` fail, `0` skip)**, `191/191` & `193/193` preview, historical **`6/6` `000029` rollback rehearsal** (`COMMITTED_TYPES_EXACT_MATCH=false` expected because committed types are `000030`) |
| `Mobile Native` | [`52816198256`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198256) | `3dd42ac` | **`SUCCESS`** (`mobile-verify` + `android-isolated-apks-and-n25` `PASS`; `ios-simulator-builds` & `android-staging-apks` `SKIPPED`) | `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `10/10` `mobile-core`, `10/10` `runner-safety`, manifest/V2 cert `fac61745...b9c`/perm/SHA-256 gates PASS, **`fontScale` removed on Paper**, `usesCleartextTraffic="true"` isolated only, **ALL 8 ordered `MAESTRO_N25_*` stages `PASS` + all 6 `DB_STAGE` checks `PASS`**. Honest emulator note: `ORIG_FONT_SCALE=null` → `FONT_SCALE_RESTORE_UNVERIFIED: expected=null got=1.0` |

## 2. Deliverable Artifact Table (`v0.1.5` Isolated Candidate + Historical Builds)

| Deliverable | Package / Bundle ID | Version | Target Env | Signing Cert / Runtime Evidence | CI | Size (bytes) | SHA-256 |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| **SKP Family — Android (Isolated, School-ID + `N08–N14`)** | `in.skpsps.family.isolated` (`skpfamilyiso://`) | **`0.1.5` (`versionCode: 6`)** | Isolated loopback (`127.0.0.1`, `RUN_MARKER`) | Cert `fac61745...b9c`; Family entry choice (Student Reg No vs Guardian Email, no email fallback), `expo-document-picker` + `expo-sharing`, `N08/N09/N10/N12/N14` UI, `tabBarLabelStyle` descender clearance; **`FAMILY_1` + `2A_HIDDEN` + `FAMILY_2` + `FAMILY_3_GUARDIAN` `PASS`**, live `1.3`/`1.5` byte-exact to `cold-13`/`cold-15` (`236,280`/`248,837` B); physical `iQOO I2011` `NOT RUN` (unplugged) | [`52816198256`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198256) | `62,677,282` | `f06f68b685acda03c8bb683325f77fd9d22c28921e43815661b46003e2e3deed` |
| **SKP Staff — Android (Isolated, School-ID + `N20/N22`)** | `in.skpsps.staff.isolated` (`skpstaffiso://`) | **`0.1.5` (`versionCode: 6`)** | Isolated loopback (`127.0.0.1`, `RUN_MARKER`) | Same cert; opens directly on Teacher ID login (no email fallback, MFA `aal2` preserved), `N20` trips GPS-off/early-close `409` + `N22` devices/push opt-in; **`STAFF_1` (TOTP `aal2`) + `STAFF_2A_PRIVATE` + `STAFF_2B_RELEASE` + `STAFF_3_FINAL` `PASS`**, live `1.3`/`1.5` byte-exact to `cold-13`/`cold-15` (`144,695`/`160,139` B), `return-10` byte-exact to `baseline-10` (`117,482` B); physical `iQOO I2011` `NOT RUN` (unplugged) | [`52816198256`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198256) | `62,626,570` | `8e8c7af2dda7e14e72c2e7b052ef49927f4b625f03acbeaff6372de6a59237de` |
| *Historical `v0.1.4` Paper+recreate (`23ef94d`)* | `in.skpsps.{family,staff}.isolated` | `0.1.4` (`versionCode: 5`) | Isolated | Kept locally in `artifacts/ci-52771931279/`; `8/8` `MAESTRO_N25_*` + `FONT_SCALE_RESTORED=null` | [`52771931279`](https://github.com/infinity-me/SKP-SPS/actions/runs/52771931279) | `62,606,342` / `62,612,914` | `75df5397...daba3` / `5a40859d...fcb41` |
| *Historical `v0.1.3` Paper (fontScale kept)* | `in.skpsps.{family,staff}.isolated` | `0.1.3` (`versionCode: 4`) | Isolated | Physical `iQOO I2011`: **`COLD_10=918ms`/`1102ms`, `COLD_13=489ms`/`459ms`**, `0` crash, `.staging` untouched | [`52753433806`](https://github.com/infinity-me/SKP-SPS/actions/runs/52753433806) | `62,605,046` / `62,612,694` | `21e844fc...edf` / `8efdd981...42c` |
| *Historical `v0.1.2` Fabric (failing live control)* | `in.skpsps.{family,staff}.isolated` | `0.1.2` (`versionCode: 3`) | Isolated | Physical `iQOO I2011`: `1,196ms`/`750ms` cold, `LIVE 1.3/1.5` brutally clipped (RN `#52895`) | [`52741117496`](https://github.com/infinity-me/SKP-SPS/actions/runs/52741117496) | `68,518,089` / `68,524,601` | `1f8b6b58...21e` / `4ae8539d...f7a` |
| **SKP Family — Android (Staging, HELD & UNTOUCHED)** | `in.skpsps.family.staging` (`skpfamily://`) | `0.1.1` (`versionCode: 2`) | Staging (`f8670956` / `pbabwsihoffmlujgykdp`) | Preserved on `iQOO I2011`; **HELD** until `000030` proposal is deployed | [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) | `68,504,353` | `5a820f3272cc759927cc4fbb415aadffda91ac810cde30a93b8344a2ac46039d` |
| **SKP Staff — Android (Staging, HELD & UNTOUCHED)** | `in.skpsps.staff.staging` (`skpstaff://`) | `0.1.1` (`versionCode: 2`) | Staging (`f8670956` / `pbabwsihoffmlujgykdp`) | Preserved on `iQOO I2011`; **HELD** until `000030` proposal is deployed | [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) | `68,503,225` | `8ef023138ed05ee635a11e0e461ef36de2f36508a6e8e9cee130a3428b8bffc6` |
| *iOS Simulator (Deferred)* | `in.skpsps.{family,staff}.isolated` | `0.1.2` (`build 3`) | Simulator-only | Unsigned cold-start boot only; deferred by owner | [`52704009939`](https://github.com/infinity-me/SKP-SPS/actions/runs/52704009939) | `17,346,133` / `17,349,548` | `46326d66...eda8c5` / `6c4ff7d0...c9438a` |

## 3. Observed `v0.1.5` Extended School-Day `DB_STAGE` Proof (`52816198256`, API 34)

Preflight (`zero secrets/tokens printed`): `teacher: auth=200 entry=teacher_id caps=200 role=teacher mfa=aal1`, `guardian: auth=200 entry=guardian_email caps=200 role=guardian mfa=aal1`, `pupilA: auth=200 entry=student_id caps=200 role=student mfa=aal1`.

1. `MAESTRO_N25_STAFF_1=PASS` → `DB_STAGE after_staff_1`: `finalised=1 v=3 alerts=1 sibBAlerts=0 externalSent=0 hwCount=1` (TOTP `aal1→aal2`).
2. `MAESTRO_N25_FAMILY_1=PASS` → `DB_STAGE after_family_1`: `count=1 rev=1 body=North` (Guardian email → Student Reg No in SAME binary!).
3. `MAESTRO_N25_STAFF_2A_PRIVATE=PASS` → `DB_STAGE after_staff_2_private`: `released=false hasNote=true`.
4. `MAESTRO_N25_FAMILY_2A_HIDDEN=PASS` → private draft note hidden.
5. `MAESTRO_N25_STAFF_2B_RELEASE=PASS` → `DB_STAGE after_staff_2_release`: `status=returned released=true feedback=Check cardinal direction`.
6. `MAESTRO_N25_FAMILY_2=PASS` → `DB_STAGE after_family_2`: `count=2 r1=North r2=South`.
7. `MAESTRO_N25_STAFF_3_FINAL=PASS` → `DB_STAGE after_staff_3_final`: `count=2 r2Status=reviewed r2Released=true r2Feedback=Correct final answer`.
8. `MAESTRO_N25_FAMILY_3_GUARDIAN=PASS` → Guardian signed back into same Family APK (`Compass N25` hidden on B, final answer visible on A).
9. `ORIG_FONT_SCALE=null` → **`FONT_SCALE_RESTORE_UNVERIFIED: expected=null got=1.0`** (honest API 34 emulator behavior: deleting `font_scale` reads back default `1.0`).

## 4. `N01`–`N26` Acceptance Register (Separate Columns per Surface)

| ID | Summary | Android Emu (`v0.1.5`, API 34) | Physical `iQOO I2011` | iOS Sim | API / DB (`52816198319`) | Browser (`22/22`) | Honest Scope / Remaining Gap |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :--- |
| N01 | Clean workspace, IDs, zero secrets, target & runner guards | `PASS` | `PASS` (`v0.1.3`) | `PASS` *(boot)* | `PASS` | `PASS` | `MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `CLIENT_ASSET_SECRET_AND_LOCALHOST5000_HITS=0` (`207` files), `runner-safety` `10/10` |
| N02 | Side-by-side install, cold start w/o Metro | `PASS` | `PASS` (`v0.1.3`; `v0.1.5` `NOT RUN`) | `PASS` *(boot)* | N/A | N/A | `v0.1.5` unplugged; `.staging` `v0.1.1` HELD |
| N03 | ONE Family binary serves guardian (email) + pupil (Reg No) | **`PASS`** | `NOT RUN` | `NOT RUN` | `PASS` (`10/10` P8.4) | `PASS` | Entry-mode isolation enforced across all 5 routes |
| N04 | Login, MFA, refresh, recovery, revocation, suspension | **`PASS`** *(TOTP `aal2`)* | `NOT RUN` | `NOT RUN` | **`PASS`** (`24/24` + `10/10` P8.4) | `PASS` | Atomic recovery (`[200, 401]`, reuse `401`, expired `401`, old session `401`, entry revoke, old pw `401`, new pw `200`) |
| N05 | Guardian multi-child scopes, sibling B isolation | **`PASS`** | `NOT RUN` | `NOT RUN` | **`PASS`** *(5 routes + refresh + MFA)* | `PASS` | `me/children`, `me/invoices`, `payment-instructions`, `receipts/[id]`, `staff/certificates/[id]/pdf` |
| N06 | Logout + shared-device switch clears caches & pending files | **`PASS`** | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `deletePendingAttachmentFile` + SecureStore wipe on sign-out |
| N07 | Attendance drill-down & published progress | `PASS` | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` | `finalised=1 v=3 alerts=1 sibBAlerts=0 externalSent=0` |
| N08 | Homework + real attachment picker/replace/remove/retry | **`PASS` *(text 8-stage)*** | `NOT RUN` | `NOT RUN` | `PASS` (`P83-01/02/03`) | `PASS` | `expo-document-picker` UI built; OS file-picker & mid-upload fault injection in Maestro remain `NOT RUN` |
| N09 | Quiz cap, delayed solutions, EN/HI switch | `PARTIAL` *(UI built, Maestro `NOT RUN`)* | `PASS` *(EN↔HI `v0.1.1`)* | `NOT RUN` | `PASS` (`P5`) | `PASS` | `FamilyQuizSection.tsx` implemented; Maestro UI test pending |
| N10 | Revised report `86% → 80%`, private PDF viewer | `PARTIAL` *(UI built, Maestro `NOT RUN`)* | `NOT RUN` | `NOT RUN` | `PASS` | `PASS` (`4/4`) | `FamilyReportsSection.tsx` + `expo-sharing` built; Maestro UI test pending |
| N11 | Exact `₹650` parity, proof retry & `1,106` invoices | `PARTIAL` *(`₹650` shown)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-01/P82-08`) | `PASS` | Manual claim upload disabled while live finance OFF |
| N12 | Leave, consent expiry, PTM race | `PARTIAL` *(UI built, Maestro `NOT RUN`)* | `NOT RUN` | `NOT RUN` | `PASS` (`P5`) | `PASS` | `FamilyRequestsSection.tsx` built; Maestro UI test pending |
| N13 | Scoped inbox, preferences, bot help | `PASS` | `PASS` *(bot `v0.1.1`)* | `NOT RUN` | `PASS` (`P81-02`) | `PASS` | B Inbox empty of A's alert |
| N14 | Library, transport, clubs, certs (`certificates` scope + QR) | `PARTIAL` *(UI built, Maestro `NOT RUN`)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-07/P82-09`) | `PASS` | `Tabs.tsx` `N14` UI implemented; Maestro UI test pending |
| N15 | Teacher scoping & exams GET isolation | `PASS` *(Class A)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-04/P82-02`) | `PASS` | Teacher ID auth (`mfaRequired=false`), accountant (`mfaRequired=true`) |
| N16 | Recoverable offline attendance draft + online finalise | `PARTIAL` *(v2 draft+final)* | `NOT RUN` | `NOT RUN` | `PASS` (`P82-10`) | `PASS` | Force-stop draft resume test in Maestro remains `NOT RUN` |
| N17 | Concurrent edits, transferred pupil, stale roster | `NOT RUN` *(device)* | `NOT RUN` | `NOT RUN` | `PASS` (`P8-00.3/P82-10`) | `PASS` | `ROSTER_CHANGED` `409` API-verified |
| N18 | Own payslip & post-exit guardian rights | `NOT RUN` *(native UI)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-05`) | `PASS` | Self-only slips + exit rights API-verified |
| N19 | Manager totals, SoD, delegation expiry | `NOT RUN` *(native UI)* | `NOT RUN` | `NOT RUN` | `PASS` (`P7` `13/13`) | `PASS` | `D15`/`D26` API-verified |
| N20 | Assigned trip & gate tasks; GPS disabled; early-close `409` | `PARTIAL` *(UI built, Maestro `NOT RUN`)* | `NOT RUN` | `NOT RUN` | `PASS` (`P7` `13/13`) | `PASS` | Staff `Tabs.tsx` `N20` implemented; `transport_location_enabled=false` |
| N21 | Library leading-zero manual barcode lookup | `NOT RUN` *(Maestro)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-05/P83-05`) | `PASS` | `000xxx` API-verified |
| N22 | Device opt-in toggle, revoke note, disabled push | `PARTIAL` *(UI built, Maestro `NOT RUN`)* | `NOT RUN` | `NOT RUN` | `PASS` (`P81-06`) | N/A | Staff `Tabs.tsx` `N22` implemented; `pushDeliveryEnabled: false` |
| N23 | EN/HI, Devanagari, live font scaling, hints & safe areas | **`PASS`** *(byte-exact live `1.3`/`1.5` + `return-10`; TalkBack `NOT RUN`; emulator `got=1.0`)* | `PARTIAL` *(`v0.1.3` tested; `v0.1.5` unplugged)* | `PARTIAL` | N/A | `PASS` | `tabBarLabelStyle: { lineHeight: 16, paddingBottom: 2 }` added; TalkBack listening pass remains `NOT RUN` |
| N24 | Side-by-side install, prior-client compatibility | `PASS` | `PASS` *(`v0.1.2→v0.1.3`, `.staging` untouched)* | `NOT RUN` | `PASS` (`v0.1.1` `409`) | N/A | Same V2 cert `fac61745...b9c` |
| N25 | Full cross-app school-day exercise | **`PASS`** *(all 8 Maestro + 6 DB stages)* | `NOT RUN` *(no local Docker)* | `NOT RUN` *(deferred)* | `PASS` (`P82/P83/P84`) | `PASS` (`22/22`) | Separate fixtures from browser/API suites |
| N26 | CI, checksums, screenshots, switches & docs | `PASS` | `PASS` *(`v0.1.3`; `v0.1.5` unplugged)* | `SKIPPED` *(per owner)* | `PASS` | `PASS` | All 3 workflows green on `3dd42ac`; human sheet kept blank |

## 5. Separate Release Decisions (STOP Before Hosted `000030` & Phase 9)

1. **Android Isolated Engineering (`v0.1.5`, `3dd42ac`, API 34):** **`PASS`** (`8/8` `MAESTRO_N25_*` + `6/6` `DB_STAGE` + byte-exact live `1.3`/`1.5` + `10/10` P8.4 School-ID + `0` secret/`localhost:5000` hits). Remaining non-blocking gaps: native OS file-picker / interrupted-upload fault injection, TalkBack listening pass, force-stop attendance draft resume, and Maestro UI tests for `N09/N10/N12/N14/N17–N22`.
2. **Physical Phone (`iQOO I2011`, Android 13 / FuntouchOS 13):** **`NOT RUN` for `v0.1.5`** (device unplugged). Run `.\tools\mobile\run-android-isolated-usb.ps1 -Mode DryRun -ExpectedVersionCode 6 -ApkDir "artifacts\ci-52816198256"` then `-Mode InstallOnly` when plugged in.
3. **Staging APK Promotion (`.staging` `v0.1.5`):** **`HOLD`** — live Worker `f8670956` (`c925617` / `000029`) lacks `POST /api/v1/auth/school-id-login`. Approve and apply [`phase8-000030-staging-proposal.md`](phase8-000030-staging-proposal.md) AND pass physical `iQOO` isolated `v0.1.5` checks first.
4. **Human Department Sign-Offs:** **`PENDING HUMAN REVIEW`** ([`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md) kept blank).
5. **Hosted Project Recovery (Free Plan):** **`OPEN GAP`** — `pbabwsihoffmlujgykdp` has no managed daily backups or PITR ([`free-plan-backup-and-recovery.md`](free-plan-backup-and-recovery.md)).
6. **iOS:** **`DEFERRED`** per owner decision. **Overall Phase 8 Closure:** **`NOT CLOSED`** pending hosted `000030` decision, physical `iQOO` `v0.1.5` checks, backup posture, and human HR/Transport sign-offs. **STOP before Phase 9.**
