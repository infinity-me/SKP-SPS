# SKP School OS 2.0 — Human Reviewer Instructions (HR, Transport, Physical N25 & TalkBack)

Use these instructions alongside [`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md) (kept blank and unsigned until completed by the responsible school staff member).

## 1. Local Isolated Review Launcher (`tools/review/run-school-review.ps1`)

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
- **Never** reinstall or clear `.staging` data during isolated tests, and **never** enter real admin email credentials into a school-ID app.

## 5. Short TalkBack Audio Listening Script (Human Listener Required)

Enable **Settings → Accessibility → TalkBack** on `iQOO I2011` and step through by swiping right:

| Screen | Focus Order & Expected Spoken Announcement | Human Confirmed? |
| --- | --- | :---: |
| **Family Login** | School logo / title → `STAGING BUILD` → `हिन्दी` toggle button → `Student Sign In (Registration Number)` button → `Parent / Guardian Sign In (Email)` button → `Public School Help` edit box → `Ask help desk` button | `[ ]` |
| **Staff Login** | School title → `हिन्दी` toggle → `Teacher ID` edit box (hint `e.g. TCH-0042 / EMP007`) → `Password` edit box (obscured) → `Sign in` button | `[ ]` |
| **Family Report PDF Preview** | Modal title → PDF byte/page info (`Page 1 of N`) → `Report card page 1 of N` image description → `Previous`/`Next Page` (if multi-page) → `Close & Wipe Temporary PDF` button | `[ ]` |
| **Staff Work Tab (Offline Draft)** | `Protected Local Draft Summary` counts → `Attendance Register` → `Save draft` / `Finalise online only` → inline notice announced immediately after tap → `Local Draft Queue` `Resume` / `Retry Sync` / `Discard` | `[ ]` |

Record observed spoken mismatches, date, and listener name directly on your review notes. Automated tree inspection never substitutes for listening to TalkBack audio.
