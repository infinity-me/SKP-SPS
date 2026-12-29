# SKP School OS 2.0 — Phase 7 Department Portals, Management & Staff Acceptance Guide

Last updated: 2026-12-29 · Branch: `phase7/staff-portals-management`

> [!IMPORTANT]
> **All Phase 7 department modules default to OFF (`enabled = false`) for families and public visitors.**
> Authorised staff can inspect setup inside `/staff/{department}` and toggle activation inside `/staff/departments` (`settings.manage` + MFA) **only after** the school owner confirms the service operates at SKP Sainik Public School.
> - **Hostel (`hostel_enabled`)** and **optional trip-only vehicle location (`transport_location_enabled`)** stay **strictly OFF** and silent in public pages and Family menus.
> - **Payroll bank disbursement**, **live finance**, **external email**, **WhatsApp**, and **bulk student import** remain **strictly disabled**.

---

## 1. Department Routes, Permissions & Activation Flags

| Department | Canonical Route | Activation Flag | Primary Roles | MFA Required |
| --- | --- | --- | --- | --- |
| Executive Management | `/management` | Always active (scoped) | `principal`, `director`, `academic_coordinator`, `accountant` | Yes (AAL2) |
| Module Controls | `/staff/departments` | Always active | `admin`, `it_admin` | Toggle: Yes |
| Front Office & Gate | `/staff/front-office` (`/staff/security` redirects) | `front_office_enabled` | `receptionist`, `guard`, `principal` (hold resolution) | Hold resolve: Yes |
| HR & Staffing | `/staff/hr` | `hr_enabled` | `hr`, `principal`, `academic_coordinator` (leave) | Writes: Yes |
| Payroll & Payslips | `/staff/payroll` (+ `/teacher/self` own slips) | `payroll_enabled` | `hr` (prepare), `accountant` (review/release), `director` (approve) | Yes (zero admin/principal/teacher bulk access) |
| Library | `/staff/library` | `library_enabled` | `librarian` | No |
| Transport | `/staff/transport` | `transport_enabled` (+ `transport_location_enabled`) | `transport_manager`, `driver` (assigned only) | Location flag: Yes |
| Inventory, Purchasing & Assets | `/staff/inventory` (`/staff/purchasing` redirects) | `inventory_enabled` | `storekeeper`, `procurement_officer`, `accountant`, `principal`, `director` | Adjustments/PO approve: Yes |
| Optional Hostel | `/staff/hostel` | `hostel_enabled` (strictly OFF) | `warden` | Allocate: Yes |
| Restricted Health Desk | `/staff/health` | `health_enabled` | `nurse` (only; emergency contacts separate) | Yes (zero admin/principal override) |
| Restricted Counselling Desk | `/staff/counselling` | `counselling_enabled` | `counsellor` (owner only) | Yes (zero admin/principal/nurse override) |
| Certificates & QR Check | `/staff/certificates` (+ public `/verify-certificate`) | `certificates_enabled` | `receptionist` (draft), `principal`/`director` (approve/revoke) | Approve/Revoke: Yes |
| Clubs, Events & Alumni | `/staff/activities` | `activities_enabled` | `teacher`, `academic_coordinator`, `cms_editor`, `cms_publisher`, `admin` | No |
| Complaints & Escalation | `/staff/complaints` | `complaints_enabled` | `principal` (implicated staff excluded) | Yes |

---

## 2. Carry-Forward Resolutions (`C1`–`C5`)

- **C1 (Legacy Credential Removal):** `backend/create-admin.js` removed (never executed or echoed). Legacy docs updated to point to `tools/bootstrap/provision-first-admin.mjs` + `admin-provisioning.md`. Regression check added in `frontend/tests/p7-c1-security.test.mjs`. Both SVGs preserved.
- **C2 (Worker-Compatible SMTP Transport):** `frontend/src/server/comms/smtp-adapter.ts` implements `sendOverSmtpSocket` matching `cloudflare:sockets` (`EHLO`, `STARTTLS`, `AUTH LOGIN`, `MAIL FROM`, `RCPT TO`, `DATA` w/ RFC 5321 dot-stuffing, `QUIT`, `4xx`/`5xx`, post-DATA-dot timeout → `unconfirmed_outcome`). Stays strictly fail-closed while `ENABLE_EXTERNAL_DELIVERY !== 'true'`. Tested against loopback TCP sink (`node:net` on `127.0.0.1:0`).
- **C3 (Outbox Transport Factory):** `frontend/src/server/comms/transport-factory.ts` + `whatsapp-sender.ts` wired into `POST /api/v1/internal/outbox/process`. Uses server-side contact resolution (hash strictly for suppression/consent matching), official Meta template mapping, and zero public test switches.
- **C4 (Signed-In Browser E2E):** Extended `tests/browser/signed-in-e2e.mjs` with `/management`, principal denial on `/staff/health`, `/staff/departments`, and `/verify-certificate` unknown-code check.
- **C5 (Policy-Aware Register Coverage):** Upgraded `/api/v1/management/academics` to full paginated reads (`fetchAllPaged`), holiday/cancellation exclusion, multi-period session counting, and explicit `unavailable` vs `measured_zero` vs `ok` states.

---

## 3. Incident & Rollback Procedure

1. If a department workflow regresses, toggle only that module's flag OFF in `/staff/departments` after reviewing active open obligations (open library loans, active bus trips, active hostel stays).
2. Never truncate or delete append-only ledgers (`stock_movements`, `asset_custody_events`, `transport_trip_events`, `restricted_access_logs`, `hostel_roll_calls`).
3. Roll back the Cloudflare staging Worker to the previous compatible Version ID recorded in [staging-deployment.md](staging-deployment.md).

---

## 4. Department Staff Acceptance Sheets (Leave Sign-Off Blank Until Completed by Staff)

| Department | Staff Role | Verification Task | Expected Outcome | Observed Result | Reviewer | Date | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Front office & gate | Receptionist / Guard | Register walk-in, approve host, issue unique badge, checkout, print evacuation list | Duplicate active badge refused; evacuation list matches on-site count | | | | |
| HR & attendance | HR Officer | Add employee, approve leave, review exit checklist counts | Leave syncs to attendance; exit lists open obligations | | | | |
| Payroll | HR + Accountant + Director | Prepare draft run, review, approve, release slips, download test CSV | Self-release refused; CSV clearly marked `TEST-ONLY`; `bank_settled = false` | | | | |
| Library | Librarian | Add leading-zero barcode, issue to reader, attempt duplicate issue, return | Leading zeros kept; second issue rejected; return honors waiting hold | | | | |
| Transport | Transport Manager / Driver | Assign seat up to capacity, record boarding & drop, attempt early close | Over-capacity rejected; unresolved rider blocks close | | | | |
| Inventory & purchasing | Storekeeper + Procurement + Accounts | Receive partial PO, attempt over-receipt, log movement | Over-receipt blocked; balances match ledger | | | | |
| Hostel (optional) | Warden | Confirm OFF by default; test only if school operates hostel | Hidden & denied (`403`) while inactive | | | | |
| Health & counselling | Nurse / Counsellor | Save private visit/case; verify admin & principal denied | Cross-role `403`; access logged without note text | | | | |
| Certificates | Receptionist + Principal | Request, approve & issue, verify public QR code, revoke | Public page shows status only (no name/DOB/ID); revoked updates immediately | | | | |
| Clubs & alumni | Coordinator / CMS | Enrol up to capacity, withdraw photo consent, review alumni | Waitlist engages; withdrawn photo consent clears flag | | | | |
| Complaints | Principal | Route away from implicated staff, post internal vs family reply | Implicated staff excluded; appeal requires separate reviewer | | | | |
| Management | Principal / Director | Filter date/branch/session, review missing registers, decide approval | Zero denominator shows `Unavailable`; self-approval refused | | | | |
