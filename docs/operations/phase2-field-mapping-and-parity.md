# Phase 2 Legacy Parity Matrix & Field-Level Lineage Map

> **Scope:** Read-only inventory comparing legacy `frontend/`, `student-fee-app/`, `backend/server.js` (Prisma/Neon), and `export-vidyaone-students.ps1` against the canonical SKP School OS 2.0 Registry (`/staff/registry` + `/api/v1/registry/*` + Supabase migrations `000001`–`000015`). Legacy apps remain untouched during parity verification.

## 1. Legacy Route & Workflow Parity Matrix

| Legacy Route / Entry | Actor | Legacy Op | Legacy Data Source | Canonical Replacement | Parity Test / Status | Retirement Condition |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `frontend /admin/students` | Admin | List/add/edit/hard-delete students + base64 photo | Express `/api/students` (Neon `User`+`Student`) | `/staff/registry` (compat banner link from `/admin/students`) + `/api/v1/registry/students` | `R01`, `R02`, `R03`, `R04` (`IMPLEMENTED`) | P9 sign-off |
| `student-fee-app /dashboard/students` | Admin | Duplicate CRUD directory + default `Hindu`/`General` + hard delete | Express `/api/students` | `/staff/registry` + `/staff/registry/[id]` | `R01`, `R04`, `R05`, `R06` (`IMPLEMENTED`) | P9 parity sign-off |
| `student-fee-app /dashboard/import` | Admin | Dry-run & live CSV upload creating `User` accounts | Express `POST /api/import/students` | `/staff/registry/imports` (dry-run only; live locked `403` on staging!) + `tools/migration/run-migration.mjs` (isolated rehearsal only) | `R10`, `R11`, `R12`, `R13`, `R18` (`IMPLEMENTED`) | P9 migration cutover |
| `export-vidyaone-students.ps1` | Operator | LocalDB SQL export (19 cols incl. caste/religion/Aadhaar) | `VIDYACOMM` + `VIDYA_SESS_*` | Hardened `export-vidyaone-students.ps1` (ReadOnly intent, active-session count guard, join-multiplication check, excludes sensitive cols by default) | Parser tested via fixtures; LocalDB live run `NOT RUN` (no LocalDB on dev host) | Operator executes on VIDYAOne PC |
| `backend GET /api/students` | Admin/Teacher | Unpaginated dump of all students | Neon Prisma | `GET/POST /api/v1/registry/students` (paginated, assigned-teacher RLS scoped, IT admin denied) | `R08`, `R16` (`IMPLEMENTED`) | P9 cutover |
| `backend POST /api/students` | Admin | Creates fake `student_<adm>@skpschool.com` `User` | Neon Prisma | `POST /api/v1/registry/students` (**zero Auth account created!**) | `R01`, `R07` (`IMPLEMENTED`) | P9 cutover |
| `backend DELETE /api/students/:id` | Admin | Hard-deletes student, results & attendance! | Neon Prisma | `PATCH /api/v1/registry/students/[id]` lifecycle (`withdrawn`, `transferred`, `graduated`, `archived`) — **zero hard DELETE grants!** | `R06` (`IMPLEMENTED`) | P9 cutover |
| `backend GET /api/import/template` | Admin | CSV template download | Static string | `/api/v1/registry/imports` template download (formula-safe, excludes sensitive cols) | `R10` (`IMPLEMENTED`) | P9 cutover |
| `backend POST /api/auth/upload-avatar` | User | Local disk `/uploads` (ephemeral, public) | Express multer | `POST /api/v1/registry/students/[id]/documents` + private `student-documents` Storage bucket (60s signed URL after fresh auth) | `R08`, `R13`, `R15` (`IMPLEMENTED`) | P9 storage migration |
| (Missing in legacy) | Registrar | Midyear section change & historical as-of roster | None | `/staff/registry/[id]` + `POST /api/v1/registry/students/[id]/placement` + `registry_get_roster_as_of()` | `R05` (`IMPLEMENTED`) | Canonical v2 capability |
| (Missing in legacy) | Registrar | Session transition (promote/retain/withdraw/re-enter) | None | `/staff/registry/transitions` + `POST /api/v1/registry/transitions` | `R06`, `R09` (`IMPLEMENTED`) | Canonical v2 capability |
| (Missing in legacy) | Registrar | Guardian verification, scoping & revocation | None | `/staff/registry/guardians` + `/api/v1/registry/students/[id]/guardians` + `/api/v1/me/children` | `R07`, `R08`, `R17` (`IMPLEMENTED`) | Canonical v2 capability |
| (Missing in legacy) | Registrar | Duplicate student merge review (maker-checker) | None | `POST /api/v1/registry/merges` + `registry_approve_student_merge()` | `R09`, `R11` (`IMPLEMENTED`) | Canonical v2 capability |
| (Missing in legacy) | Registrar | Printable A4 registers & formula-safe CSV exports | `printables` mock | `/staff/registry/reports` + `GET /api/v1/registry/reports` | `R03`, `R15`, `R16` (`IMPLEMENTED`) | Canonical v2 capability |

## 2. Field-Level Lineage Map (VIDYAOne · Legacy Neon/Prisma · Supabase)

| Source System & Field | Type | Transformation / Rule | Target Table.Column | Owner / Precedence | Conflict / Loss Rule |
| :--- | :--- | :--- | :--- | :--- | :--- |
| VIDYAOne `St_RegNo` / `AdmissionNo` | string | Trim, preserve leading zeroes; compare upper/no-space | `students.admission_no` + `source_crosswalks(source_id)` | **VIDYAOne** (verify vs Neon) | Missing → `REJECT`; collision → `CONFLICT` (review queue, never derive from phone!) |
| VIDYAOne `St_SrNo` / `SrNo` | string | Trim, preserve leading zeroes separately | `students.sr_no` | VIDYAOne | Never overwrite `admission_no` |
| VIDYAOne `St_Name` / Neon `User.name` | Unicode text | NFC normalize, keep Hindi & long names intact | `students.full_name` | Review if differing | Contradictory spellings → `CONFLICT` (never auto-pick newer file!) |
| VIDYAOne `St_DOB` / Neon `Student.dob` | date | Strict `YYYY-MM-DD`; ambiguous `DD/MM/YYYY` quarantined | `students.dob` (`date`) | Review if differing | Invalid/ambiguous → `REJECT` |
| VIDYAOne `St_Sex` / `Gender` | text | Map `M/Boy→male`, `F/Girl→female`, `O→other`; blank→`NULL` | `students.gender` | VIDYAOne | Unknown value → `NULL` + warning (never default!) |
| VIDYAOne `St_Fname`, `St_Mname` / Neon `parentName` | text | Create **unverified** candidate rows only | `guardians.full_name` (`verification_status='unverified'`) | Office verification required | Shared name/phone NEVER grants login or links siblings |
| VIDYAOne `St_Mobile`, `ParentMobile`, `St_Email` / Neon `phone` | text | Normalize 10-digit IN mobile; prefer `Mobile` fallback `ParentMobile`; keep masked in previews | `students.contacts_json` + `guardians.{phone,email}_candidate` | Candidate only | Shared/invalid flagged; NEVER creates Auth account |
| VIDYAOne `St_Address`, `City`, `State`, `Pincode` | text | Student address only; postal code kept as string | `students.address_json` | VIDYAOne / Neon | **No fallback to school address!** |
| VIDYAOne `Cl_Name`, `Se_Name` / Neon `class`, `section` | text | Explicit alias map (`I..XII`, `1..12`, `Nursery/LKG/UKG`, multi-char sections) | `enrolments.{class_id,section_id}` | Session-specific (`academic_year_id`) | Blank/unknown class or section → `REJECT` (**never default to Class I / A!**) |
| VIDYAOne `St_RegDate` / `AdmissionDate` | date | Separate from placement `effective_from` | `students.admission_date` (`date`) | VIDYAOne | Invalid → `REJECT` |
| VIDYAOne `St_Caste`, `St_Religion`, `St_Aadhar` | sensitive | **EXCLUDED by default** at extraction & CSV parse boundary | *Not stored* | Privacy policy default | Logged only in `excludedHeaders` count (`EXCLUDED`), never raw value |
| Neon `User.id`, `Student.userId` | int | Stored ONLY as crosswalk `source_id` | `source_crosswalks` (`neon_export`, `student`) | Crosswalk lineage | `User.id !== Student.id`; **never reused as UUID PK or Auth link** |
| Neon `User.password`, `googleId`, tokens | secret | **EXCLUDED permanently** | *Never migrated* | Security policy | Stripped immediately at extraction adapter |
| Neon `Student.photo` (base64 / URL) | text/bytes | Validate MIME/size/SHA-256, stage to private bucket | `student_documents` + `student-documents` bucket | Reconciled separately | Corrupt/invalid quarantined; no permanent public pupil URLs |
| Neon `Fee.{amount,type,status,dueDate}` | float/text | **Staged as unverified reconciliation evidence only!** | `migration_staging_rows` (never `payments`/`receipts`) | Accounting books authoritative | Legacy mock payment could mark `paid` — **never mints receipts!** |
| Neon `Attendance`, `Result.{marks,total,term}` | int/text | Preserved w/ source session & denominator (`missing`/`absent`/`exempt`/`0` distinct) | Staged evidence in P2 (P5 writes live academics) | Cross-check counts | Missing history reported as unavailable, never coerced to `0` |
| Legacy absent records (withdrawn / past sessions) | gap | VIDYAOne active extract omits withdrawals & prior years | Documented coverage gap | Separate authorized export needed | Absent row NEVER hard-deletes existing student |

## 3. Auth Decoupling Verification (D1)

- `public.students.profile_id` is **nullable** (`000002`), and `public.guardians.profile_id` is **nullable** (`000002`).
- Zero foreign key coupling requires an `auth.users` row to enrol, transfer, promote, withdraw, or archive a pupil.
- Identity keys remain completely distinct: `auth.users.id` · `profiles.id` · `students.id` · `students.admission_no` · `students.sr_no` · `enrolments.id` · `guardians.id` · `source_crosswalks.source_id`.
