# 12 · Department staff portals

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [03-SECURITY](03-SECURITY.md) · [07-SCHOOL-ERP](07-SCHOOL-ERP.md) · [10-TEACHER-APP](10-TEACHER-APP.md) · [11-MANAGEMENT](11-MANAGEMENT.md) · [13-FINANCE](13-FINANCE.md) · [19-TESTING](19-TESTING.md)

Implement /staff/{department} with scoped navigation, assigned queue, search, detail timeline, reports and escalation. A sidebar entry requires a working backend and persistence test. A missing service must never produce a success toast.

For payroll freeze the approved attendance window and pay components before calculating. Store gross, individual deductions, net, approval and release separately. Corrections after release use a supplementary run. For library lock a copy on issue and reject simultaneous loans. For stores reserve stock transactionally, release on cancellation and record returns separately. For transport limit trip roster to assigned staff and record manual pickup exceptions. For health separate emergency contact access from clinical notes. For certificates reissue with a new serial linked to the revoked record.

Provide restricted employee onboarding and offboarding checklists. Transfer open cases, remove temporary access, revoke devices and preserve historical attribution. Demonstrate independent roles with one end-to-end scenario per enabled department and denial of another department's confidential records.

## 12. Phase 7 • Operations and executive management

Use the same access, audit, attachment, workflow and notification primitives throughout. Release modules individually after named staff validate real tasks in staging.

| Workspace | Required end-to-end work |
|---|---|
| Front office and security | Enquiry, appointment, visitor verification, host approval, badge, restricted pickup verification, checkout, emergency register. |
| HR and payroll | Applicant review, appointment, employee record, documents, department, shifts, attendance, leave, substitution, salary components, draft payroll, review, lock, payslip, bank export, exit and access revocation. Require HR review of applicable rules. |
| Library | Catalogue, accession and barcode, issue, renewal, return, lost copy, reservation, overdue reminder, approved fine and stocktake. |
| Transport | Vehicle, driver, licence and renewal, stop, capacity, assignment, trip roster, boarding, drop, breakdown, maintenance and transport charges. Optional consented vehicle location only during trips, restricted route view, stale timestamp and manual fallback. |
| Inventory and purchasing | Requisition, budget check, quotes, approval, purchase order, goods receipt, stock ledger, issue, transfer, repair, disposal, vendor invoice and low-stock alert. |
| Hostel if applicable | Room capacity, allocation, warden roster, attendance, leave, gate out/in, incident and charge reconciliation. |
| Health and counselling | Separate restricted records, emergency contact, authorised incident alerts, follow-up and access log. Keep counselling notes outside general analytics. |
| Certificates | Template and serial, request, eligibility, approval, PDF, reissue and revoke. Minimal public verification using an opaque code. |
| Clubs and alumni | Registration, permission, event attendance, achievements, consented publication, alumni contact preferences. |
| Complaints | Confidential intake, restricted routing, acknowledgement, due date, escalation, resolution, appeal and feedback. |
