# SKP School OS 2.0 — Phase 7 Department Portals, Management & Staff Acceptance Guide

Last updated: 2026-12-29 · Branch: `phase7/acceptance-closeout` (from `phase7/staff-portals-management` `5d5dde0`)

> [!IMPORTANT]
> **Department modules default to OFF (`enabled = false`) for families and public visitors until confirmed by the school owner.**
> Read-only hosted check on `pbabwsihoffmlujgykdp` (2026-12-29) recorded **`hr_enabled = true`** and **`transport_enabled = true`** (pre-existing owner-configured state, preserved untouched); all other **11 department flags** — including **`hostel_enabled`** and **`transport_location_enabled`** — remain **strictly OFF**.
> Authorised staff inspect setup inside `/staff/{department}` and toggle activation inside `/staff/departments` (`settings.manage` + MFA) via atomic `p7_toggle_department_flag` (live obligation + version check).
> - **Payroll bank disbursement**, **live finance**, **external email**, **WhatsApp**, **push**, and **bulk student import** remain **strictly disabled**.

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

## 2. Carry-Forward Resolutions (`C1`–`C5`) & Closeout Hardening (`R1`–`R6`, Migration `000027`)

- **C1 (Legacy Credential Removal):** `backend/create-admin.js` removed (never executed or echoed). Legacy docs updated to point to `tools/bootstrap/provision-first-admin.mjs` + `admin-provisioning.md`. Regression check added in `frontend/tests/p7-c1-security.test.mjs`. Both SVGs preserved.
- **C2 (Worker-Compatible SMTP Transport):** `frontend/src/server/comms/smtp-adapter.ts` implements `sendOverSmtpSocket` matching `cloudflare:sockets` (`EHLO`, `STARTTLS`, `AUTH LOGIN`, `MAIL FROM`, `RCPT TO`, `DATA` w/ RFC 5321 dot-stuffing, `QUIT`, `4xx`/`5xx`, post-DATA-dot timeout → `unconfirmed_outcome`). Stays strictly fail-closed while `ENABLE_EXTERNAL_DELIVERY !== 'true'`. Tested against loopback TCP sink (`node:net` on `127.0.0.1:0`).
- **C3 (Outbox Transport Factory):** `frontend/src/server/comms/transport-factory.ts` + `whatsapp-sender.ts` wired into `POST /api/v1/internal/outbox/process`. Uses server-side contact resolution (hash strictly for suppression/consent matching), official Meta template mapping, and zero public test switches.
- **C4 (Signed-In Browser E2E):** Extended `tests/browser/signed-in-e2e.mjs` with `/management`, principal denial on `/staff/health`, `/staff/departments`, and `/verify-certificate` unknown-code check.
- **C5 (Policy-Aware Register Coverage):** Upgraded `/api/v1/management/academics` to full paginated reads (`fetchAllPaged`), holiday/cancellation exclusion, multi-period session counting, and explicit `unavailable` vs `measured_zero` vs `ok` states.
- **R1 (Admissions Offers):** Fixed stale `admission_offers` / `created_at` references in `staff/admissions/route.ts` and `admissions/status/route.ts` to `application_offers` / `offered_at` using shared `selectCurrentApplicationOffer()`. Regression-locked by `frontend/tests/p7-closeout-r1-r6.test.mjs`.
- **R2 (Authoritative Balance Ledger):** Unified management/family invoice balances via `computeAuthoritativeInvoiceLedger()` (per-invoice concession, net allocations, applied credits, posted reversals; unapplied credits & pending claims separate; historical cutoff without timestamps returns `unavailable`). Management CSV export (`?export=summary_csv`) is formula-safe and Devanagari-safe; `writeAuditEvent()` uses `public.p7_write_audit_event()`.
- **R3 (Employee Exit Safety):** `classifyExitMemberships()` + `p7_complete_staff_exit_atomic()` revoke only employment-linked memberships matching `(school_id, branch_id)`, preserving independent guardian/other-branch/other-school memberships and routing ambiguous rows to HR review.
- **R4 (Family Department Scopes):** `evaluateFamilyModuleAccess()` enforces default-DENY per explicit scope (`library`, `transport`, `certificates`, `activities`, `health_summary`); multiple children return `requiresChildSelection: true` (zero fallback to sibling `[0]`); `students_select_scoped` (§9 in `000027`) lets module-scoped guardians resolve their linked child row without exposing out-of-scope records.
- **R5 (Approvals & Real A4 QR PDF):** Removed `allowSelfDemo` bypass permanently. `p7_decide_approval_atomic()` enforces SoD, optimistic `version`, and active policy (or unexpired `delegations` inheriting grantor policy — fail-closed `NO_APPROVAL_POLICY`). `GET /api/v1/staff/certificates/[id]/pdf` streams pure-JS `pdf-lib` + vector `QRCode.create()` A4 PDF (`no-store`) with reprint/revoke/reissue support.
- **R6 (Flag Wind-Down & Store Stock Ledger):** `p7_toggle_department_flag()` rechecks open obligations and `version` atomically. `/api/v1/staff/store` replaced `settings.manage` and direct `stockQty` patch (`DIRECT_STOCK_EDIT_REMOVED`) with `store.manage`/`inventory.move`/`inventory.adjust` backed by `p7_store_product_adjust_stock` & `p7_store_order_{reserve,fulfil,cancel}_v2`.

---

## 3. Concise Staff Walkthroughs (Role · Screen · Action · Expected Result · Rollback)

| Department | Staff Role | Screen | Key Action | Expected Result | Rollback |
| --- | --- | --- | --- | --- | --- |
| Front Office & Gate | Receptionist / Guard | `/staff/front-office` | Register walk-in, approve host, assign badge, check out, view evacuation list | Unique active badge; evacuation count matches checked-in visitors | Toggle `front_office_enabled` OFF after checking out visitors |
| HR & Exit | HR Officer | `/staff/hr` | Hire from `job_applications`, add employee doc, preview & complete exit | Idempotent employee creation; dual-role guardian membership preserved | Re-assign employment membership via authorised HR grant (keep audit history) |
| Payroll | HR + Accountant + Director | `/staff/payroll` (+ `/teacher/self`) | Configure policy, create draft, review, approve, release slips, export CSV | Self-release refused; CSV marked `TEST-ONLY`; `bank_settled=false` | Keep payroll draft/unreleased; issue supplementary correction, never delete slip |
| Library | Librarian | `/staff/library` | Add title & leading-zero barcode copy, issue, reserve, return, stocktake | Concurrent double-issue allows 1 winner; hold honored; barcode zeros kept | Mark adjustment movement; never delete `library_loans` history |
| Transport | Transport Manager / Driver | `/staff/transport` | Configure vehicle/stop/route, assign seat, run trip, board/drop/close | Over-capacity refused; unresolved rider blocks close; location stays OFF | Toggle `transport_enabled` OFF after closing active trips |
| Inventory & Purchasing | Storekeeper / Procurement / Accounts | `/staff/inventory` | Add location/supplier/item, log movement, requisition → PO → partial GR → match invoice | Over-receipt blocked; balances match ledger; no direct `stockQty` edit | Record reversal movement or PO cancellation; never edit ledger rows |
| Hostel (optional) | Warden | `/staff/hostel` | Keep OFF unless school operates hostel; test beds/allocations/roll only when ON | Denied (`403`) & silent while OFF; last-bed race allows 1 winner when ON | Toggle `hostel_enabled` OFF after checking out active allocations |
| Health & Counselling | Nurse / Counsellor | `/staff/health`, `/staff/counselling` | Record private visit/case; publish minimal shared summary only | Admin, principal & cross-role receive `403`; access logged without note text | Correct via addendum; never delete `restricted_access_logs` |
| Certificates | Receptionist + Principal | `/staff/certificates` + `/verify-certificate` | Request, independently approve, open A4 PDF, verify QR, revoke & reissue | Self-approval `403`; public page shows status only; revoked shows immediately | Revoke & reissue linked replacement; retain original immutable PDF |
| Clubs & Alumni | Principal / Coordinator / CMS | `/staff/activities` | Create club, enrol to capacity (waitlist), toggle photo consent, review alumni | Waitlist engages; withdrawn consent clears flag; pending alumni reviewed | Unpublish/withdraw without deleting historical attendance |
| Complaints | Principal | `/staff/complaints` | File concern excluding implicated staff, post internal vs family reply, resolve/appeal | Implicated/unauthorized role `403`; appeal needs independent reviewer | Reassign handler with recorded reason; preserve history |
| Management | Principal / Director | `/management` | Filter branch/session/date, inspect `Unavailable` vs `0.00%`, decide approval, export CSV | Authoritative R2 dues, delegation-aware SoD, formula-safe Devanagari CSV | Toggle affected department flag OFF or roll back Worker version |

---

## 4. Incident & Rollback Procedure

1. If a department workflow regresses, toggle only that module's flag OFF in `/staff/departments` after reviewing active open obligations (open library loans, active bus trips, active hostel stays).
2. Never truncate or delete append-only ledgers (`stock_movements`, `asset_custody_events`, `transport_trip_events`, `restricted_access_logs`, `hostel_roll_calls`).
3. Roll back the Cloudflare staging Worker to the previous compatible Version ID recorded in [staging-deployment.md](staging-deployment.md).

---

## 5. Department Staff Acceptance Sheets (Leave Sign-Off Blank Until Completed by Staff)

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
