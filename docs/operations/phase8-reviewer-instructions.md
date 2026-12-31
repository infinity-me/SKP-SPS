# SKP School OS 2.0 — Human Reviewer Instructions (HR, Transport, Physical N25 & TalkBack)

Use these instructions alongside [`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md) (kept blank and unsigned until completed by the responsible school staff member).

> **Current Status:** See [`docs/plan/status.md`](../plan/status.md) (single source of truth). This guide classifies every workflow by **where it runs** — you do **not** need to install Docker, Supabase CLI, PostgreSQL, or Maestro on the owner's laptop for automated testing.

## 0. Cloud-First Workflow Classification & Exact Dependencies

| Workflow | Class | Runs On | Exact Dependencies | Tested Alternative (No Laptop Install) |
| :--- | :---: | :--- | :--- | :--- |
| Unit, contract, build & static checks | **Automated** | GitHub Actions (`ci.yml`) | Node 24, npm | Already runs in cloud CI on push |
| Auth/RLS, `T15-PS` backup/restore, `HR-1..5`/`TR-1..6` UI, public preview | **Automated** | GitHub Actions (`supabase-integration.yml`) | Docker, Supabase CLI `3.7.0`, PG17 client, Playwright (runner-provided) | Already runs in cloud CI on push |
| Android APK build & Maestro emulator suites (`N08–N25`) | **Automated** | GitHub Actions (`mobile-native.yml`) | Android SDK, API 34 emulator, Maestro CLI (runner-provided) | Already runs in cloud CI on push |
| TalkBack audio on **login screens** (`Family` & `Staff`) | **Human** | Installed `iQOO I2011` (`v0.1.11` / `v0.1.10`) | None (already installed) | Run directly on phone now (§5) |
| Signed `HR-1..HR-5` / `TR-1..TR-6` acceptance | **Human** | Trusted operator workstation OR approved private interactive session | Loopback stack (§1) **only on the operator host** | Start from `artifacts/review-packet` orientation; see §1b for costed ephemeral review option |
| Physical signed-in `N25` (`iQOO I2011`) | **Human** | Single later USB session on compatible host | Loopback stack + Git Bash + ADB + Maestro (or manual taps without Maestro) | Keep automated emulator evidence separate |
| Actual hosted `pbabwsihoffmlujgykdp` export + independent restore | **Owner-Controlled** | Private encrypted workstation (NEVER GitHub Actions) | PG17 `psql`/`pg_dump`/`pg_restore`, `gpg`, separate empty PG17 + Storage target | Or enable Supabase Pro managed backups (still back up Storage bytes separately) |

## 1. Optional Operator Workstation Setup (`tools/review/run-school-review.ps1`)

*(Optional — only needed on the trusted machine that hosts a live interactive HR/Transport session. Never required on the owner's laptop for automated CI.)*

**Windows Host Prerequisite Check (verified 2026-12-31):** `pwsh=7.6.11`, `node=v24.22.3`, `npm=11.12.1`, `java=25.0.1 LTS`, `scoop=v0.6.0 (main bucket only)`, `gpg=OK`, `openssl=OK`, `adb=OK`; **`docker=MISSING`, `supabase=MISSING`, `psql=MISSING`, `pg_dump=MISSING`, `pg_restore=MISSING`, `maestro=MISSING`**. Unit/negative tests (`tools/review/tests/run-school-review.test.mjs`) verify non-loopback refusal, repo/OneDrive refusal, Docker engine-not-running detection, busy port conflict, ownership-manifest cleanup safety, idempotent cleanup, mid-start rollback, and failed bootstrap/missing-role rollback.

**Verified Windows install IDs (read-only `winget show` checked 2026-12-31; NOT installed automatically):**
```powershell
winget install --id Docker.DockerDesktop -e         # verified: 4.103.0 (launch once & confirm `docker info`)
winget install --id PostgreSQL.PostgreSQL.17 -e     # verified: 17.12-4 (ensure PG17 bin/ is on PATH)
winget install --id Supabase.CLI -e                 # verified: 3.8.0 (or add Scoop bucket: scoop bucket add supabase https://github.com/supabase/scoop-bucket.git && scoop install supabase)
```
*(Open a fresh PowerShell 7 window after installing so updated `PATH` entries load.)*

**Startup sequence (run from repo root; stops on any error; keeps session alive for reviewers):**
```powershell
$m = "rev_" + (Get-Date -Format "yyyyMMdd_HHmmss")
.\tools\review\run-school-review.ps1 -Mode Preflight -RunMarker $m
if ($LASTEXITCODE -ne 0) { throw "Review Preflight failed. Stop here and check the reported issue." }
.\tools\review\run-school-review.ps1 -Mode Start -RunMarker $m
if ($LASTEXITCODE -ne 0) { throw "Review Start failed. Stop here and check the reported issue." }
.\tools\review\run-school-review.ps1 -Mode Status -RunMarker $m
if ($LASTEXITCODE -ne 0) { throw "Review Status failed. Stop here and check the reported issue." }
```

**Separate cleanup command (run ONLY AFTER reviewers finish — never part of startup):**
```powershell
.\tools\review\run-school-review.ps1 -Mode Cleanup -RunMarker "<exact-marker-from-start>"
```

## 1b. Interactive Review Session Model & Costed Ephemeral Option

- **Who starts / owns it:** Designated operator runs `run-school-review.ps1 -Mode Start -RunMarker rev_YYYYMMDD_HHMMSS` on a trusted workstation outside OneDrive/Git, gives each HR/Transport reviewer a **separate browser context** with synthetic credentials from the private `0600`/ACL-locked file (never chat), verifies `Status` shows loopback URL + run marker + `hr_enabled=true`/`transport_enabled=true`/`transport_location_enabled=false`, and runs `-Mode Cleanup -RunMarker <marker>` immediately after reviewers sign [`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md). Never expose a GitHub Actions runner, never point the launcher at `skp-school-os-staging`, and never seed reviewer accounts into `pbabwsihoffmlujgykdp`.
- **Costed optional proposal (NOT created — only if no operator workstation exists):** Provision one short-lived, IP-allowlisted cloud VM (e.g., 4 vCPU / 8–16 GB RAM Ubuntu with Docker Engine + Supabase CLI + PG17 + Caddy/SSH port-forward — typical cloud rate roughly **\$0.05–\$0.12/hr**, **<\$2** for a 1-day review window, **\$0** after deletion), run purely synthetic fixtures with `ENABLE_LIVE_FINANCE=false` and `ENABLE_EXTERNAL_DELIVERY=false`, require SSH-tunnel or Cloudflare Access SSO, and **destroy the VM + disk snapshot** the same day after saving the signed worksheet.

## 2. HR Reviewer (`hr_enabled = true`, `/staff/hr`)

1. Sign in with the synthetic `hrOfficer` account and MFA code. Confirm `/staff/hr` loads with zero errors.
2. Convert the approved synthetic applicant (`hrApplicantId`) **twice** — confirm **exactly one** employee record is created.
3. Inspect the sample private personnel document metadata record (`employeeDocId`) — verify the ordinary `teacher` account cannot open it.
4. Preview the exit checklist for the dual-role employee + parent/guardian (`dualEmployeeId`) — confirm **Employment role = Revoke** and **Guardian link = Preserve**.
5. Complete the exit and verify staff access ends while legitimate guardian child access remains active.
6. Sign in as `ordinaryTeacher` and visit `/staff/hr` — confirm access is denied (`403`).

## 3. Transport Reviewer (`transport_enabled = true`, `transport_location_enabled = false`, `/staff/transport`)

1. Sign in as `transportMgr`. Verify the vehicle, stop, and capacity-`1` route persist after reload.
2. Attempt to assign **both** eligible students (`00R...1` and `00R...2`) to the capacity-`1` route concurrently — confirm **exactly one** succeeds (`201`) and the second is rejected (`409`).
3. Sign in as `driver` (GPS OFF). Open the active trip, mark the assigned student **Boarded**, and attempt **Close Trip** early — confirm closure is blocked (`409`).
4. Mark **Dropped** twice (duplicate drop causes no error), then close the trip (`200`).
5. Confirm **live GPS/location tracking remains OFF** (`403` on location ping; manual boarding/drop status only shown to family).
6. Sign in as `ordinaryTeacher` and visit `/staff/transport` — confirm access is denied (`403`).

## 4. Physical-Device Isolated `N25` Session Guide (`iQOO I2011`)

- **Preserve unrelated tunnels & settings:** Record `adb reverse --list` and `adb shell settings list system | findstr font_scale` before starting.
- **Prerequisites:** Docker Desktop, Supabase CLI, `psql`, Maestro CLI, and local Next.js on `127.0.0.1:3000`.
- **Safe USB routing (loopback only — never expose laptop port publicly):**
  1. `.\tools\mobile\run-android-isolated-usb.ps1 -Mode DryRun` (verifies APK cert, permissions, SHA-256).
  2. Use `-Mode Full` only with a disposable local Supabase stack and unique `RUN_MARKER`.
  3. On completion/failure, the runner removes **only** tunnels it created and restores `font_scale` only if changed.
- **Important (`-Mode Full` check):** `tools/mobile/run-android-isolated-usb.ps1 -Mode Full` passes through to `run-ci-n25-android.sh`, which now supports **`--reuse-installed`** (skips reinstalling when the installed `versionCode` matches `-ExpectedVersionCode`) and **`--skip-install`**; without those flags, `run-ci-n25-android.sh` runs `adb install -r` again. **Do not** run `-Mode Full` casually on the owner's phone — keep physical signed-in verification to a single separately authorized session using matching `seed-isolated-n25.mjs` fixtures (not the HR fixture).
- **Manual checks without Maestro:** After verifying loopback `127.0.0.1:3000` + `127.0.0.1:54321` on a compatible host with `adb reverse`, staff can manually step through login, `ACTION_OPEN_DOCUMENT` picker, 2-page Hindi report navigation/close, and TalkBack listening without installing Maestro.
- **Never** reinstall or clear `.staging` data during isolated tests, and **never** enter real admin email credentials into a school-ID app.

## 5. Short TalkBack Audio Listening Script (Human Listener Required)

Enable **Settings → Accessibility → TalkBack** on `iQOO I2011` and step through by swiping right:

| Screen | Focus Order & Expected Spoken Announcement | Human Confirmed? |
| --- | --- | :---: |
| **Family Login** | School logo / title → `ISOLATED BUILD` (or `STAGING BUILD`) → `हिन्दी` toggle button → `Student Sign In (Registration Number)` button → `Parent / Guardian Sign In (Email)` button → `Public School Help` edit box → `Ask help desk` button | `[ ]` |
| **Staff Login** | School title → `हिन्दी` toggle → `Teacher ID` edit box (hint `e.g. TCH-0042 / EMP007`) → `Password` edit box (obscured) → `Sign in` button | `[ ]` |
| **Family Report PDF Preview** | Modal title → PDF byte/page info (`Page 1 of N`) → `Report card page 1 of N` image description → `Previous`/`Next Page` (if multi-page) → `Close & Wipe Temporary PDF` button | `[ ]` |
| **Staff Work Tab (Offline Draft)** | `Protected Local Draft Summary` counts → `Attendance Register` → `Save draft` / `Finalise online only` → inline notice announced immediately after tap → `Local Draft Queue` `Resume` / `Retry Sync` / `Discard` | `[ ]` |

Record observed spoken mismatches, date, and listener name directly on your review notes. Automated tree inspection never substitutes for listening to TalkBack audio.
