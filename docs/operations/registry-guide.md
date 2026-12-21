# Canonical Student Registry Guide (Phase 2)

## Single Source of Truth

- **Canonical UI:** `/staff/registry` (`/staff/registry/new`, `/staff/registry/[id]`, `/staff/registry/guardians`, `/staff/registry/transitions`, `/staff/registry/imports`, `/staff/registry/reports`)
- **Compatibility Link:** `/admin/students` shows a banner linking directly to `/staff/registry` (legacy CRUD preserved read-only during parity testing — do NOT maintain two active write paths).
- **Canonical APIs:** `/api/v1/registry/{overview,students,students/[id],students/[id]/placement,students/[id]/guardians,students/[id]/documents,guardians,transitions,merges,imports,reports}` — every route enforces `Cache-Control: private, no-store`, CSRF same-origin on mutations, server-verified `getUser()`, active profile, school membership, capability check, and `aal2` MFA where required.

## Core Operator Rules

1. **No automatic Auth creation:** Enrolling or importing a pupil sets `students.profile_id = NULL` and issues zero passwords/invitations.
2. **Preserve string identifiers:** Keep leading zeroes on `admission_no`, `sr_no`, and `pin_code`.
3. **Never hard-delete pupils:** Use lifecycle transitions (`withdrawn`, `transferred`, `graduated`, `archived`, `re_entered`) requiring a reason and `aal2` MFA for exits/archival.
4. **Historical rosters:** Moving a section closes the old enrolment (`status='transferred'`, `effective_to`) and opens a new row linked by `source_enrolment_id`. Retrieve any prior date via `/staff/registry/reports` → `Class Roster (As-Of Date)`.
5. **Guardian access:** Shared phone, email, or surname NEVER grants access or merges siblings. Verification, scope restriction, and revocation require `guardians.verify` + `aal2` MFA and update `/api/v1/me/children` immediately.
6. **IT admin privacy:** `it_admin` does NOT hold `students.read` or `records.read_all` and receives `403` / `0` pupil rows at both API and RLS.
7. **Live import lockout:** `/api/v1/registry/imports` runs strict RFC 4180 zero-write dry runs only; live commits return `403 LIVE_IMPORT_DISABLED` on hosted staging/production.
8. **Private files:** Metadata lives in `public.student_documents`; bytes live strictly in private bucket `student-documents` under `<school_id>/<student_id>/<random_key>` with `60s` signed download URLs.

## Real Student Onboarding Decision (`P2-G`) — 2026-12-21

- **Owner decision:** **`P2-G` is deferred by the owner — real student onboarding will happen later through the admin panel.** Old Neon records are treated as test data and are **excluded** from any live migration plan. Do not read, copy, reconcile, or request Neon/VIDYAOne exports now.
- **Current panel capability (`/staff/registry/imports`):** Guided **preview-only** file check (blank template + clearly labelled sample CSV, max `5 MB` / `5,000` rows, `50`-row preview cap explicitly labelled, full-file disjoint outcome totals, masked contacts, privacy column stripping, zero writes, `403 LIVE_IMPORT_DISABLED` hard-enforced server-side).

## Tracked Future Release Specification: Owner-Operated Live Import

> **Status:** `PLANNED — NOT ENABLED` (tracked separately from engineering acceptance; a production deployment alone does **NOT** unlock live writes).

Before enabling live student imports inside `/staff/registry/imports`, implement and verify an authorised server-side import job supporting:

1. Verified school file upload stored privately with SHA-256 checksum and file-size/row validation.
2. Explicit confirmation of target school year, branch, and column mapping version before planning.
3. Full duplicate, conflict, and missing-column review queue resolved inside the office panel (zero silent defaults or merges).
4. Approval record tied cryptographically to the reviewed file digest and current target database version (any change invalidates approval and forces revalidation).
5. Verified backup snapshot and recovery point created prior to execution.
6. Resumable transactional batches with idempotency keys, retry safety, and zero duplicate records on repeated runs.
7. Clear final reconciliation summary (`total = created + matched + updated + unchanged + duplicate + conflict + rejected + excluded`) and permanent redacted audit trail.
8. Complete isolated rehearsal covering partial failure, resume, restore, and identical re-import with zero duplicate students and zero auto-created Auth/payment records.
9. End-to-end operator usability entirely inside the web panel — **zero SQL, terminal commands, or developer assistance required.**
