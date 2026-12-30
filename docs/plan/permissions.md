# Permissions & Capability Matrix

Every protected operation resolves: **(1) verified Auth identity → (2) active `school_id` + `branch_id` membership → (3) role capability → (4) record-level relationship (`student_id`, `guardian_student_links`, `teaching_assignment`) → (5) record lifecycle state**.

Never trust `user_metadata`, `localStorage`, query strings, or hidden UI navigation for authorization.

## Target Capabilities

| Capability | Visitor | Student | Guardian | Teacher / Sub | Admissions | Cashier / Accounts | Principal / Mgmt | CMS Editor | IT / Operator |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `cms.read_published` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `cms.draft_edit` / `cms.publish` | — | — | — | — | — | — | Review | Yes | — |
| `admission.submit_own` | Yes | — | — | — | — | — | — | — | — |
| `admission.review` | — | — | — | — | Yes | — | View | — | — |
| `records.read_self` | — | Yes | — | Own HR | Own HR | Own HR | Own HR | Own HR | Own HR |
| `records.read_linked_child` | — | — | Scoped grant | — | — | — | — | — | — |
| `records.read_assigned` | — | — | — | Assigned class/date | — | — | Aggregate | — | — |
| `records.write_registry` | — | — | — | Request only | Enrol approved | — | — | — | — |
| `attendance.finalise` | — | — | — | Assigned class | — | — | Correct w/ reason | — | — |
| `marks.submit` / `marks.publish` | — | — | — | Submit assigned | — | — | Publish (controller) | — | — |
| `finance.plan.manage` | — | — | — | — | — | Draft | Approve | — | — |
| `finance.claim.submit` | App session | Only if granted | Financial grant | — | — | — | — | — | — |
| `finance.claim.review` | — | — | — | — | — | Yes (no self-approve) | Escalation | — | — |
| `finance.destination.change` | — | — | — | — | — | Propose | **Distinct approver** | — | — |
| `finance.refund.post` | — | — | — | — | — | Record bank debit | Approve | — | — |
| `bot.content.edit` / `approve` | — | — | — | — | — | — | Approve | Edit | — |
| `permissions.grant` | — | — | — | — | — | — | Delegated | — | Lifecycle only |
| `health.notes.read` / `counselling.read` | — | — | Emergency only | — | — | — | **Explicit need + reason + expiry** | — | — |

## Separation of Duties Rules

1. **Payment Destination Maker-Checker:** `created_by != approved_by` across **all** roles of the same person (enforced in DB constraint/transaction).
2. **Payment Claim Review:** A user cannot verify/approve a claim they submitted.
3. **Refunds:** Approval and actual bank-debit confirmation are distinct steps.
4. **No Broad Admin Override for Sensitive Notes:** Health and counselling notes sit in dedicated restricted tables outside general analytics.
5. **Guardian Scopes Are Independent:** Academic access ≠ financial access ≠ consent/decision-maker access. Expired or revoked links immediately fail policy checks.

## Phase 7 RBAC Expansion (`000025`/`000026` + delta — `24` Roles / `117` Permissions / `303` Grants)

- **+2 new roles:** `storekeeper` (stock movements, stationery orders, asset custody — zero purchase approval) and `procurement_officer` (requisitions, POs, goods receipt matching — zero self-approval).
- **+45 new granular permissions (`72 → 117`), +120 grants (`183 → 303`), `46` AAL2-gated permissions, `0` admin creep** (verified live on hosted `pbabwsihoffmlujgykdp` via `admin_creep=0`).
- **Strict isolation (zero admin/principal/HR/teacher override):**
  - `health_visits`: direct-DB RLS `health_visits_select_nurse_only` (`health.notes.read` + `has_aal2()`). Emergency contacts stay in separate `student_emergency_contacts` (`health.emergency.read`).
  - `counselling_cases`: direct-DB RLS `counselling_cases_select_counsellor_only` (`counselling.read` + `owner_profile_id = current_profile_id()` + `has_aal2()`).
  - `payroll_run_items`: direct-DB RLS `payroll_items_select_self_or_finance` (released own slip OR `payroll.{review,approve,release}` + `has_aal2()`).
- **SoD constraints in Postgres & APIs:** `payroll_runs` (`prepared_by <> reviewed_by`, `prepared_by <> released_by`), `purchase_requisitions` (`approved_by <> requested_by`), `purchase_orders` (`approved_by <> created_by`), `approval_requests` (`decided_by <> requester_profile_id`), `finance_charge_intents` (`approved_by <> proposed_by`). All **15 Phase 7 RPCs** (7 from `000026` + 8 from `000027`) are locked strictly to `service_role` (`p7_rpc_bad=0`, `p7_closeout_rpc_bad=0`).
- **Phase 7 Closeout Hardening (`000027` — R3, R4, R5, R6):**
  - **R3 (Employee Exit):** `classifyExitMemberships` & `p7_complete_staff_exit_atomic` revoke strictly employment-linked memberships matching `(school_id, branch_id)`, preserving independent same-school guardian access and other-branch/other-school roles; ambiguous rows route to HR review instead of broad revocation.
  - **R4 (Family Module Scopes):** `evaluateFamilyModuleAccess` is strictly default-DENY per explicit scope (`library`, `transport`, `certificates`, `activities`, `health_summary` — general `academic` no longer implies department access). Multiple linked children return `requiresChildSelection: true` with zero silent fallback to sibling `[0]`. `students_select_scoped` (§9) allows module-scoped guardians to resolve the linked child row without exposing out-of-scope module rows.
  - **R5 (Approval & Certificate Integrity):** `allowSelfDemo` bypass permanently removed from runtime code; `p7_decide_approval_atomic` checks active `approval_policies` (or unexpired `delegations` inheriting grantor's active policy — fail-closed `NO_APPROVAL_POLICY`), actor SoD, and optimistic `version`.
  - **R6 (Store Rights):** `/api/v1/staff/store` replaced `settings.manage` and direct `stockQty` patch (`DIRECT_STOCK_EDIT_REMOVED`) with `store.manage` / `inventory.move` / `inventory.adjust` backed by `p7_store_product_adjust_stock` & `p7_store_order_{reserve,fulfil,cancel}_v2` (`storekeeper` authorized, `admin` denied `403`).
- **Phase 8 Mobile Contract Hardening (`P8-00.1..P8-00.4`):**
  - **Dual Transport Guard:** Pure `Authorization: Bearer <jwt>` skips cookie CSRF checks and verifies JWT + MFA AAL level via `supabase.auth.getUser(jwt)` and `mfa.getAuthenticatorAssuranceLevel(jwt)`. Mixed Cookie + Bearer fails closed (`400 AMBIGUOUS_CREDENTIALS`); malformed tokens fail closed (`401 INVALID_BEARER_TOKEN`).
  - **Strict Certificate Scope:** `GET /api/v1/staff/certificates/[id]/pdf` removed `|| academic` fallback — guardians must hold the explicit `"certificates"` grant and `certificates_enabled` must be active.
  - **Canonical Role Contract:** `packages/contracts/src/mobile.js` covers all `24` authoritative DB role codes (legacy 4-role `contracts/index.js` isolated untouched).
  - **Phase 8 `v0.1.2`–`v0.1.3` Isolated Scoping & Ledger Boundaries (`219d50d` → `87a7336`):** `/api/v1/learning` enforces `isTeacherAuthorizedForSectionDate` + `getTeacherAllowedPairs` on `GET ?scope=teacher`, submission downloads, lesson plans, assignment create/state, reviews, and quizzes; denies guardians/unrelated/expired teachers (`403`). `v0.1.3` splits `toFamilySubmissionDto` (strips unreleased `score`/`feedback` across `GET`, insert, normal replay & concurrent `23505` replay) from `toTeacherSubmissionDto`, and blocks private drafts from overwriting published comments (`409 FEEDBACK_ALREADY_RELEASED`). `/api/v1/me/invoices` verifies `school_id`/`debtor_id` on every `ledgerDb` read (fail-closed `403`). `p8_{approve_po_atomic,match_po_invoice_atomic,release_po_commitment}` are `service_role`-only (`p8_approve_po_atomic` enforces `SELF_APPROVAL_PROHIBITED`).

## Phase 6 RBAC Expansion (`000024` — `22` Roles / `72` Permissions / `183` Grants)

- Added 7 granular capabilities: `bot.draft`, `bot.approve` (MFA), `comms.author`, `comms.approve` (MFA), `comms.delivery.read`, `comms.preferences.manage` (MFA), `handoffs.manage`.
- Strict maker-checker: `admin` has **zero** `bot.approve`, `comms.approve`, `marks.publish`, `results.publish`, `results.correct`, `reports.reissue`, or `cases.family.handle` grants. Self-approval refused in both API and Postgres constraints even for dual-role users (`cms_editor` + `cms_publisher`).
- `inbox_messages` access re-checks live student/guardian scope (`academic`/`finance`/`ptm`) across list, unread badge, detail, read, mark-all-read, and direct DB RLS (`inbox_select_self_scoped`).

## Phase P1.4 & P1.5 Auth, MFA & RBAC Architecture (`packages/domain/src/permissions.js` + `frontend/src/lib/auth/`)

- **Consistent session architecture (P1.5 fix):** **100% Server-Managed HttpOnly BFF**. `frontend/src/lib/supabase/client.ts` was removed so the browser never calls `createBrowserClient()` or touches auth cookies. Every auth mutation goes through `/api/v1/auth/*` with `credentials: "same-origin"`, CSRF `Origin`/`Referer` enforcement (`403 CSRF_ORIGIN_DENIED`), `HttpOnly; SameSite=Lax; Secure` (HTTPS-detected via `isRequestHttps()`), and `Cache-Control: private, no-store, max-age=0`.
- **Single server resolver:** `resolveServerIdentity()` verifies `supabase.auth.getUser()` (never `getSession()` alone, never `user_metadata` or `localStorage`), checks `public.profiles.status = 'active'` (`403 ACCOUNT_SUSPENDED` otherwise), filters active `public.memberships` by `[valid_from, valid_to]` in `Asia/Kolkata`, and loads `roles` → `role_permissions` → `permissions`.
- **DB-level MFA (AAL2) & scopes (`000009`):** `app_private.has_aal2()` enforces `MFA_AAL2_REQUIRED` for `authenticated` callers in `app_private.post_verified_payment_claim()`. `public.teaching_assignments` + `app_private.is_assigned_teacher()` encode class/section/subject & substitute scope. `public.delegations` models expiry-bounded temporary grants (`grantor <> delegate`).
- **Staff MFA foundation:** `SENSITIVE_MFA_ROLES` (`admin`, `it_admin`, `principal`, `director`, `accountant`, `cashier`, `admissions`, `hr`, `academic_coordinator`, `cms_publisher`) require TOTP MFA (`aal2`) via `/auth/mfa`. **21 privileged permissions** (`MFA_REQUIRED_PERMISSIONS`) require `aal2`.
- **Guardian links:** `resolveAuthorizedChildren()` returns only `guardians.verification_status = 'verified'` + non-revoked + date-active `guardian_student_links` rows matching `school_id` with explicit `scopes`.
- **Profile immutability trigger:** `trg_guard_profile_self_update` rejects ordinary `authenticated` updates to `auth_user_id`, `status`, or `login_id`.
- **Dependency cleanup (P1.5 & P1.6):** `next-auth`, `@auth/core`, `razorpay`, `@prisma/client`, `prisma` **removed** from `frontend/package.json`; unused `next-auth@^4.24.13` **removed** from root `package.json` (`36` packages removed, `0` vulnerabilities). `backend/` retains `passport-google-oauth20`/`google-auth-library` until Express retires (zero `generative-ai`/`razorpay` imports remain in `backend/`).
- **Effective Postgres 17 Database Privileges (verified post-`000012`):** `excess_grants = 0` (zero `TRUNCATE`/`TRIGGER`/`REFERENCES` left on `anon`/`authenticated`); `anon_select_tables = 8` (published projections only); `anon_write_tables = 0`; `auth_delete_tables = 0`. Sensitive admin config writes require `app_private.is_sensitive_action_allowed(school_id, 'settings.manage')` (`has_capability` + `has_aal2()` + `session_not_revoked()`).
- **Global logout JWT mitigation (P1.6):** `POST /api/v1/auth/logout?scope=global` calls `public.revoke_my_other_sessions()`, stamping `profiles.sessions_invalidated_at` so stale JWT access tokens fail `session_not_revoked()` immediately for sensitive operations even before 1h JWT expiry.
- **Proxy-header trust guard (P1.6):** `frontend/src/lib/security/https.ts` (`isRequestHttps()`) never allows untrusted `X-Forwarded-Proto: http` to downgrade `Secure` auth cookies on HTTPS or non-loopback production hosts.
- **Phase 3 CMS, Admissions, HR & Store Scoping (`000016` — 2026-12-22):**
  - Public `anon` `SELECT` is restricted strictly to published/open/consented projections (`cms_media_assets`, `cms_campaigns`, `publications`, `achievements`, `faculty_profiles`, `admission_intakes`, `visit_slots`, `job_vacancies`, `store_products`); **`anon_write = 0`**, **`auth_delete = 0`**, and `seat_quotas` has **no** `anon` grant.
  - `application_access_tokens` stores SHA-256 hashes only and has **zero** `anon`/`authenticated` policies (`service_role` only).
  - Atomic seat holds (`offer_application_seat`, `release_application_hold`), enrolment conversion (`convert_application_to_student` — blocks unpaid payable apps with `PAYMENT_VERIFICATION_PENDING`), campus visit locking (`book_visit_slot`), and store stock reservations (`reserve_store_order`, `cancel_store_order`) are `service_role`-only `SECURITY DEFINER` RPCs invoked solely by permission-checked server API routes with CSRF checks.
  - `job_applications` stay restricted to `hr.read` / `hr.manage`; `enquiries`, `visit_bookings`, `application_*` stay restricted to `admission.review`; `store_orders` stay restricted to owning `profile_id` or `settings.manage`.
- **Phase 4 Finance & Manual Verification Security Model (`000018` — 2026-12-28):**
  - All 29 finance tables have RLS ON, **`0` `anon` privileges**, and **`0` `authenticated` INSERT/UPDATE/DELETE/TRUNCATE grants** (direct reads scoped by `has_capability`, student self, or active verified `finance`-scoped guardian link; writes occur solely through guarded RPCs/routes).
  - All **8 `public.finance_*` RPCs** (`finance_post_verified_claim`, `finance_record_counter_cash`, `finance_approve_reversal`, `finance_advance_refund`, `finance_close_or_reopen_period`, `finance_decide_destination`, `finance_clear_or_bounce_cheque`, `finance_apply_unapplied_credit`) are `SECURITY DEFINER`, `search_path = ''`, granted to **`authenticated` ONLY** (revoked from `PUBLIC`, `anon`, and `service_role`), and verify `current_profile_id()`, `session_not_revoked()`, `has_aal2()`, capability, period open, and maker-checker SoD directly inside Postgres.
  - `accountant`/`cashier` default post-login redirect targets `/staff/finance`. Staging keeps `ENABLE_LIVE_FINANCE` **OFF** (`POST /api/v1/payment-instructions` & `POST /api/v1/payment-claims` return `403`).
  - Refunds enforce **3 distinct people** (`requested_by`, `approved_by`, `debit_confirmed_by`). Payment destinations and reversals enforce `created_by <> approved_by` across all roles.

### Complete Effective Role × Permission Matrix (22 Roles, 65 Permissions, 156 Grants — Post-`000022`)

> **Phase 5 Additions (`000022` — +12 permissions, +22 grants, zero auto-grant to `admin`):** `academics.timetable.manage`, `academics.substitute.manage`, `learning.manage`, `learning.submit`, `family.leave.request`, `family.leave.review`, `family.consent.respond`, `family.ptm.manage`, `family.ptm.book`, `cases.family.submit`, `cases.family.handle`, `reports.reissue`. Assigned strictly to `academic_coordinator` (+6), `principal` (+6 incl. `cases.family.handle`), `teacher` (+3), `student` (+3), and `guardian` (+4). Verified `admin_creep=0` on hosted `pbabwsihoffmlujgykdp` and `22/65/156` (`257` bootstrap rows) in CI.
>
> **Post-Login Redirects Updated:** `guardian` → `/parent`, `academic_coordinator` → `/staff/exams`, `principal`/`director` → `/management`. `quiz_questions` is staff-only (`learning.manage`) so students cannot read answer keys via PostgREST. `family_cases` & `family_case_messages` restrict confidential grievances strictly to opener, assigned handler, or `cases.family.handle`.

Source of truth: [`packages/domain/src/permissions.js`](../../packages/domain/src/permissions.js) (enforced in `frontend/tests/p15-security-and-rbac.test.mjs`). Below is the Phase 1–4 base table (134 grants) plus the 22 Phase 5 grants noted above:

| Role Code | Count | Granted Permission Codes |
| :--- | :---: | :--- |
| `admin` | 22 | `students.read`, `students.create`, `students.update`, `students.archive`, `students.export`, `records.read_all`, `records.write_registry`, `guardians.verify`, `attendance.read`, `attendance.correct`, `fees.read`, `results.read`, `admission.review`, `cms.edit`, `cms.review`, `cms.publish`, `settings.manage`, `roles.assign`, `permissions.grant`, `audit.read`, `reports.management`, `hr.read` |
| `it_admin` | 4 | `settings.manage`, `roles.assign`, `permissions.grant`, `audit.read` *(zero routine student/finance access)* |
| `principal` | 20 | `students.read`, `records.read_all`, `attendance.read`, `attendance.correct`, `fees.read`, `fees.refund`, `fees.reverse`, `finance.destination.approve`, `results.read`, `results.review`, `results.publish`, `results.correct`, `marks.publish`, `admission.review`, `admission.decide`, `cms.review`, `cms.publish`, `audit.read`, `reports.management`, `hr.read` |
| `director` | 13 | `students.read`, `records.read_all`, `attendance.read`, `fees.read`, `fees.refund`, `fees.reverse`, `finance.destination.approve`, `results.read`, `admission.review`, `admission.decide`, `audit.read`, `reports.management`, `hr.read` |
| `accountant` | 13 | `students.read`, `fees.read`, `fees.generate`, `fees.collect`, `fees.verify`, `fees.refund`, `fees.reverse`, `fees.close_period`, `finance.plan.manage`, `finance.claim.review`, `finance.destination.change`, `audit.read`, `reports.management` *(cannot self-approve destination!)* |
| `cashier` | 5 | `students.read`, `fees.read`, `fees.collect`, `fees.verify`, `finance.claim.review` |
| `receptionist` | 3 | `students.read`, `admission.review`, `security.gate` |
| `admissions` | 7 | `students.read`, `students.create`, `guardians.verify`, `admission.review`, `admission.decide`, `admission.enrol`, `records.write_registry` |
| `academic_coordinator` | 10 | `students.read`, `records.read_all`, `attendance.read`, `attendance.correct`, `results.read`, `results.review`, `results.publish`, `results.correct`, `marks.publish`, `reports.management` |
| `teacher` | 6 | `students.read`, `attendance.read`, `attendance.mark`, `attendance.finalise`, `results.read`, `results.enter` *(scoped by `teaching_assignments`)* |
| `student` | 3 | `students.read_own`, `attendance.read`, `results.read` |
| `guardian` | 4 | `students.read_linked`, `attendance.read`, `results.read`, `fees.read` *(scoped by verified active `guardian_student_links`)* |
| `hr` | 4 | `hr.read`, `hr.manage`, `audit.read`, `reports.management` |
| `librarian` | 2 | `students.read`, `library.manage` |
| `transport_manager` | 3 | `students.read`, `transport.manage`, `transport.read_assigned` |
| `nurse` | 3 | `students.read`, `health.notes.read`, `health.notes.write` *(no admin/principal override)* |
| `counsellor` | 3 | `students.read`, `counselling.read`, `counselling.write` *(no admin/principal override)* |
| `warden` | 3 | `students.read`, `hostel.manage`, `attendance.read` |
| `driver` | 1 | `transport.read_assigned` |
| `guard` | 1 | `security.gate` |
| `cms_editor` | 1 | `cms.edit` |
| `cms_publisher` | 3 | `cms.edit`, `cms.review`, `cms.publish` |

*(Exact base sum = `22+4+20+13+13+5+3+7+10+6+3+4+4+2+3+3+3+3+1+1+1+3 = 134`, plus `+22` Phase 5 grants = **`156`** total.)*

## P0 Containment Applied to Legacy Express Backend

| Endpoint | Before P0 | After P0 |
| :--- | :--- | :--- |
| `POST /api/fees/pay/:id` | Public, marks fee `paid` | Disabled (`410 MANUAL_VERIFICATION_REQUIRED`) |
| `GET /api/fees/lookup/:admissionNo` | Public PII + dues lookup | `auth` + `admin`/`teacher` or owning student only |
| `GET /api/students` | Any authenticated role (`guest` included!) | `admin` or `teacher` |
| `GET /api/teachers` | Any authenticated role (`guest` included!) | `admin` or `teacher` |
| `GET /api/fees` | Any authenticated role could read any `?studentId=` | `admin`/`teacher` or student reading strictly their own `studentProfile.id` |
| `GET /api/teacher-application` | Any authenticated role | `admin` only |
| `GET /api/init` | Public bootstrap with hardcoded password | Disabled unless `ALLOW_LOCAL_INIT=true` + env credentials |
| `POST /api/auth/google` (no client ID) | Mock guest JWT issued | Fail closed (`503`) |
| `User` serialization | Returned bcrypt `password` hash | Explicit safe projection omits `password` |
| `POST /api/chat` | Sent personal DB data to Groq | Deterministic local engine; zero external inference; no private data in public chat |

## Phase 4 Corrections (`000019`) RPC & Endpoint Authorization

| RPC / Endpoint | Required Assurance & Capability | Separation of Duties / Notes |
| :--- | :--- | :--- |
| `GET /api/v1/receipts/[id]` | Auth user (linked/finance) or valid `x-skp-app-ref`+`x-skp-app-token` | Rejects anonymous callers with uniform `403 private, no-store` **before** initializing admin client |
| `POST /api/v1/payment-instructions/[id]/reveal-bank` | Auth/applicant scope + `ENABLE_LIVE_FINANCE=true` + CSRF | Versioned AES-256-GCM decrypt only; `no-store`, `Pragma: no-cache`, `X-Robots-Tag: noindex, nofollow`, redacted audit |
| `public.finance_close_period_v2` / `finance_reopen_period_v2` | `aal2` + `fees.close_period` | Legacy `finance_close_or_reopen_period` revoked from all roles; DB ignores caller-supplied totals |
| `public.finance_approve_opening_balance` | `aal2` + (`fees.close_period` OR `finance.destination.approve`) | `created_by <> approved_by` enforced at DB level |
| `public.finance_verify_cash_deposit` | `aal2` + `fees.verify` | `deposited_by <> verified_by`; custody transfer only (`Dr BANK_CLEARING / Cr CASH_ON_HAND`) |
| `public.finance_decide_fee_plan` | `aal2` + maker/checker capabilities | `draft → in_review → approved/returned`; `created_by <> reviewed_by` |
| `public.finance_record_vendor_payment` | `aal2` + (`fees.verify` OR `fees.close_period`) | Requires `approved` voucher and open period |
| `public.finance_issue_single_invoice` / `finance_apply_invoice_adjustment` | `aal2` + `fees.generate` (or `fees.refund` for adj) | Unique `occurrence_key`; over-adjustment blocked unless `credit_note` |
