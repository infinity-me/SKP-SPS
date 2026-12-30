# SKP School OS 2.0 — Phase 8 Acceptance Worksheets (HR & Transport)

> These are the **two departments observed enabled** (`hr_enabled = true`, `transport_enabled = true`) on hosted staging `pbabwsihoffmlujgykdp` during the Phase 8 read-only baseline check (2026-12-29).
> **Leave Reviewer, Date, Observed Result, and Decision blank until completed by the responsible school staff member.** Automated synthetic tests never substitute for human acceptance.
> **How to run without touching hosted records:** Reviewers may exercise HR-1..HR-5 and TR-1..TR-6 inside an isolated synthetic test environment (`supabase start` + local app seeded via `node tools/mobile/seed-isolated-n25.mjs` with `RUN_MARKER`), keeping hosted `pbabwsihoffmlujgykdp` clean (`students=0`).

## 1. HR & Staffing (`hr_enabled = true`, `/staff/hr`)

| Step | Role | Action | Expected Outcome | Observed Result | Reviewer | Date | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| HR-1 | HR Officer (MFA) | Review one synthetic/real approved applicant and convert to employee twice | Exactly one employee record created (`idempotent: true` on second click) | | | | |
| HR-2 | HR Officer (MFA) | Upload a private personnel document metadata record | Document not accessible publicly or to unrelated roles | | | | |
| HR-3 | HR Officer (MFA) | Preview exit checklist for a dual-role employee who is also a parent/guardian | Guardian membership appears under **Preserve**, employment role under **Revoke** | | | | |
| HR-4 | HR Officer (MFA) | Complete exit and sign in as the exited person | Staff access removed; legitimate guardian child access preserved | | | | |
| HR-5 | Unauthorised staff | Open `/staff/hr` without `hr.read` | Access denied (`403`) | | | | |

**Rollback:** Toggle `hr_enabled` OFF in `/staff/departments` (`settings.manage` + MFA) if needed; never delete historical `employees` or `audit_events` rows.

---

## 2. Transport (`transport_enabled = true`, `transport_location_enabled = false`, `/staff/transport`)

| Step | Role | Action | Expected Outcome | Observed Result | Reviewer | Date | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TR-1 | Transport Manager | Add vehicle, stop, and route with capacity `1` | Saved without SQL; visible after reload | | | | |
| TR-2 | Transport Manager | Attempt to assign two students to the last remaining seat | Exactly one assignment wins; second rejected | | | | |
| TR-3 | Transport Manager / Driver | Open trip, board student, attempt early closure | Early closure blocked (`409`) while rider remains boarded | | | | |
| TR-4 | Transport Manager / Driver | Record verified drop and close trip | Trip closes cleanly; duplicate drop causes no error | | | | |
| TR-5 | Transport Manager / Family | Verify vehicle live GPS/location ping remains disabled | Location ping denied (`403`); manual status shown to guardian | | | | |
| TR-6 | Unauthorised staff | Open `/staff/transport` without transport role | Access denied (`403`) | | | | |

**Rollback:** Close active trips first, then toggle `transport_enabled` OFF in `/staff/departments`; keep `transport_location_enabled = false` strictly OFF until explicitly approved.
