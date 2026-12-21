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
