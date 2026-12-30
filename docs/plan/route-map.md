# Route Map — Existing Inventory vs. SKP School OS 2.0

Reconciled against baseline commit `67681a9e7587f637471e8567d893f751a06cc721`.

## Summary Counts (Reconciled)

| Surface | Documented Earlier | Verified Actual | Drift / Notes |
| :--- | :---: | :---: | :--- |
| Backend active REST routes | 113 | **113** | 104 direct in `backend/server.js` + 9 in 4 mounted routers (`chat.js`: 1, `botRule.js`: 4, `chatbotSettings.js`: 2, `systemSettings.js`: 2) |
| Backend unmounted legacy routes | 2 | **2** | `backend/routes/student.js` (`GET /`, `POST /`) |
| `frontend/` App Router `page.tsx` | 44 | **44** | 16 `(public)` + 20 `admin` + 1 `teacher` + 3 `student` + 4 standalone |
| `student-fee-app/` App Router `page.tsx` | 20 | **20** | 1 `/` redirect + 1 `/login` + 18 `/dashboard/**` (incl. 2 fee redirects) |
| Unimplemented sidebar links in `frontend/` | 12 | **12** | 6 under `/teacher/*` + 6 under `/student/*` |

## Web Route Consolidation Map (Target `apps/web/`)

| Current Origin & Path | Current Status | Target v2 Route | Notes / Disposition |
| :--- | :--- | :--- | :--- |
| `frontend`: `/`, `/about`, `/principal`, `/rules`, `/toppers`, `/admission`, `/fees`, `/calendar`, `/notices`, `/circulars`, `/gallery`, `/store`, `/contact`, `/apply-teacher` | Live | Same public URLs under `(public)/` | Preserve URLs & SEO; add `/academics`, `/facilities`, `/disclosures`, `/policies`, `/alumni`, `/visit` in P3 |
| `frontend`: `/[slug]` | Live (partial) | `/[slug]` | Render `hero`, `features`, `content`, `cta`; return real `404` on missing/unpublished; reserve system slugs |
| `frontend`: `/pay-fees` | Mock checkout | `/pay-fees` → sign-in entry | **P0:** Disable mock payment & public personal lookup; redirect to protected payer flow in P4 |
| `frontend`: `/profile` | Live | `(protected)/profile` | Require authentication |
| `frontend`: `/login`, `/signup` | Live (Google OAuth active) | `(auth)/login`, `(auth)/activate`, `(auth)/recover` | Disable public staff/student signup; keep guest enquiries account-free |
| `frontend`: `/dashboard` | Legacy (broken `/admin/finance` link) | Role-based redirect | Redirect by verified server role (`/student`, `/parent`, `/teacher`, `/staff`, `/management`, `/cms`) |
| `frontend`: `/admin/content`, `/admin/pages`, `/admin/popup` | Live | `/cms/pages`, `/cms/campaigns` | Add draft/preview/publish/versioning |
| `frontend`: `/admin/gallery`, `/admin/gallery/categories`, `/admin/toppers` | Live | `/cms/media`, `/cms/achievements` | Consented media only |
| `frontend`: `/admin/notices`, `/admin/calendar`, `/admin/circulars` | Live | `/cms/publications` | Versioned with expiry dates |
| `frontend`: `/admin/bot-rules` | Retired redirect | `/cms/assistant` | Redirects to canonical `/cms/assistant` deterministic assistant editor (`bot.draft`/`bot.approve` + MFA, zero external AI) |
| *(new Phase 6)* | Live staging | `/staff/communications` | Unified 8-tab desk (Inbox, Write notice, Awaiting approval, Office requests, Manual delivery, Failed messages, Templates, Delivery settings) |
| *(new Phase 6)* | Live staging | `/api/v1/{bot/handoffs,cms/assistant,me/inbox,communications,webhooks/whatsapp,internal/outbox/process}` | Scoped inbox, consented handoffs, editorial API, broadcast/template desk, fail-closed `503` WhatsApp webhook & scheduler |
| `frontend`: `/admin/students`, `/admin/teachers`, `/admin/teachers/applications` | Live | `/staff/registry`, `/staff/hr` | Scoped departments |
| `frontend`: `/admin/admissions`, `/admin/fees`, `/admin/results`, `/admin/store` | Live | `/staff/admissions`, `/staff/finance`, `/staff/exams`, `/staff/store` | Preserve actions; migrate fees to manual bank verification |
| `frontend`: `/admin/analytics`, `/admin` | Mixed static/live | `/management` | Exceptions & deadlines, reconciled metrics only |
| `frontend`: `/admin/settings` | Live (logs tab static) | `/settings` | Separate tabs + real append-only audit log |
| `frontend`: `/teacher` | Static charts + alert | `/teacher` | Real assignments & unfinished registers |
| `frontend`: `/teacher/{attendance,students,schedule,results,analytics,notice}` | Missing (6 dead links) | `/teacher/*` | Built in P5 (hide unimplemented links in P0) |
| `frontend`: `/student`, `/student/results`, `/student/stationery` | Partial / bugs | `/student/*` | Shared contract with `apps/family-mobile` |
| `frontend`: `/student/{attendance,homework,fees,receipts,profile,notices}` | Missing (6 dead links) | `/student/*` | Built in P5 (hide unimplemented links in P0) |
| `student-fee-app`: `/`, `/login` | Live | Merged into `(auth)/login` | Origin-specific redirect at cutover |
| `student-fee-app`: `/dashboard`, `/dashboard/analytics` | Live | `/staff`, `/management` | Real DB aggregates only |
| `student-fee-app`: `/dashboard/students`, `/dashboard/staff`, `/dashboard/admissions` | Live | `/staff/registry`, `/staff/hr`, `/staff/admissions` | Single student record |
| `student-fee-app`: `/dashboard/fees`, `/dashboard/fees/dues`, `/dashboard/fees/structure` | Live (2 redirects) | `/staff/finance` tabs | Manual verification ledger |
| `student-fee-app`: `/dashboard/attendance` | Live (looped POST) | `/teacher/attendance`, `/staff/attendance` | Bulk draft → finalise → corrected revision |
| `student-fee-app`: `/dashboard/exams`, `/dashboard/printables` | Field mismatch | `/staff/exams`, `/staff/reports` | Align on `marks`/`total`/`term` in P0; versioned snapshots in P5 |
| `student-fee-app`: `/dashboard/import` | Broken TS + `/api/api` URL | `/staff/registry/import` | Staging dry-run before writes |
| `student-fee-app`: `/dashboard/notices`, `/dashboard/calendar` | Live | `/cms/publications` | Unified CMS |
| `student-fee-app`: `/dashboard/transport`, `/dashboard/inventory` | UI-only mock | `/staff/transport`, `/staff/inventory` | Built in P7 (clearly marked prototype until backed by DB) |
| `student-fee-app`: `/dashboard/certificates` | UI-only mockup | `/staff/certificates` | Built in P7 (no fake PDF download) |
| `student-fee-app`: `/dashboard/settings` | UI-only mockup (TS error) | `/settings` | Wire to single settings service |

## P1.6 Administrator Workspace Endpoints & Pages (`frontend/`)

### Complete `/admin/*` Reachable Link Inventory (2026-12-21)

Everyday sidebar navigation shows **one** unified office workspace (**Home**, **Students**, **School setup**, **Staff access**, **Activity**, **Settings**) with **zero** duplicate student links and **zero** legacy-service links. All existing bookmarks remain in the codebase:

| Route | Status | Data Source | Everyday Sidebar |
| :--- | :--- | :--- | :---: |
| `/admin` | **Working (Redesigned Home)** | `/api/v1/admin/overview`, `/api/v1/registry/overview`, `/api/v1/admin/audit?limit=5` (independent loading/error per section) | Yes (`Home`) |
| `/admin/setup` | **Working (Redesigned Checklist)** | `/api/v1/admin/overview` (separate required denominator vs full 12-item readiness) | Yes (`School setup`) |
| `/admin/institution` | **Working (Redesigned School Profile)** | `/api/v1/admin/institution` (separate save draft vs confirmed publish) | Yes (`School setup`) |
| `/admin/academics` | **Working (Redesigned School year & classes)** | `/api/v1/admin/{academic-years,classes,subjects}` (4 tabs, auto-suggested codes, confirm active year change) | Yes (`School setup`) |
| `/admin/roles` | **Working (Redesigned Staff access)** | `/api/v1/admin/roles` (22 plain-language role cards, grouped actions, read-only) | Yes (`Staff access`) |
| `/admin/audit` | **Working (Redesigned Activity)** | `/api/v1/admin/audit` (IST timestamps, allowlisted redacted details, paged) | Yes (`Activity`) |
| `/admin/settings` | **Working (Redesigned Settings)** | `/api/v1/admin/settings-flags` (server locks enforced, single editing location + shortcuts) | Yes (`Settings`) |
| `/admin/students` | **Compatibility Redirect (Server-Gated)** | Server checks Auth + registry permissions, redirects authorised users to `/staff/registry`; zero legacy fetches/controls mount | No (single `Students` link → `/staff/registry`) |
| `/staff/registry` (`new`, `[id]`, `guardians`, `transitions`, `imports`, `reports`) | **Working (Redesigned in unified shell)** | `/api/v1/registry/*` | Yes (`Students`) |
| `/admin/admissions`, `/admin/analytics`, `/admin/bot-rules`, `/admin/calendar`, `/admin/circulars`, `/admin/content`, `/admin/fees`, `/admin/gallery`, `/admin/gallery/categories`, `/admin/notices`, `/admin/pages`, `/admin/popup`, `/admin/results`, `/admin/store`, `/admin/teachers`, `/admin/teachers/applications`, `/admin/toppers` | **Older Service Dependent (Deferred to Phase 3–7)** | Legacy `@/lib/api` (old Express backend) | Hidden from everyday office nav until migrated |

| Route | Auth / MFA / CSRF | Purpose / Status |
| :--- | :--- | :--- |
| `GET /api/v1/admin/overview` | `settings.manage` \| `reports.management` + **`aal2`** | Real 12-step setup checklist + live row counts (`Cache-Control: private, no-store`) |
| `GET / PATCH /api/v1/admin/institution` | `settings.manage` + **`aal2`** + CSRF on `PATCH` | View/edit `school_settings_public` (`draft` vs `published` kept distinct) + branches |
| `GET / POST / PATCH /api/v1/admin/academic-years` | `settings.manage` + **`aal2`** + CSRF on write | List, create, and activate academic sessions |
| `GET / POST /api/v1/admin/classes` | `settings.manage` + **`aal2`** + CSRF on write | List/create classes (`kind: "class"`) and sections (`kind: "section"`) |
| `GET / POST /api/v1/admin/subjects` | `settings.manage` + **`aal2`** + CSRF on write | List and create subjects |
| `GET /api/v1/admin/roles` | `roles.assign` \| `audit.read` \| `settings.manage` + **`aal2`** | Effective roles/permissions from DB + MFA & SoD rules |
| `GET /api/v1/admin/audit` | `audit.read` + **`aal2`** | Append-only redacted rows via `public.get_admin_audit_events()` |
| `GET / PATCH /api/v1/admin/settings-flags` | `settings.manage` + **`aal2`** + CSRF on write | Feature flags & notification defaults (external delivery locked in staging) |

## Phase 2 Canonical Student Registry Endpoints & Pages (`frontend/`, branch `phase2/registry-migration`)

## Phase 3 Public Website, CMS, Admissions & Office Routes (`frontend/`, branch `phase3/website-cms-admissions`)

| Surface | Paths | Auth / Status |
| :--- | :--- | :--- |
| Public Website (200 verified) | `/`, `/about`, `/principal`, `/academics`, `/facilities`, `/faculty`, `/school-life`, `/clubs`, `/scholarships`, `/admission`, `/prospectus`, `/visit`, `/fees`, `/pay-fees`, `/notices`, `/circulars`, `/calendar`, `/rules`, `/gallery`, `/achievements`, `/toppers`, `/disclosures`, `/policies`, `/faq`, `/contact`, `/alumni`, `/careers`, `/store`, `/sitemap.xml`, `/robots.txt`, `/[slug]` (404 on missing/unpublished/reserved) | Public, `noindex` on staging |
| Redirects (verified live) | `/apply-teacher` → `307 /careers`; `/images/logo.png` → `308 /brand/logo.svg?v=3`; `/images/school-img3.jpeg` → `308 /images/campus-hero-1280.webp`; `/images/about-bg.jpg` → `308 /images/campus-vertical-768.webp`; `/images/bot-icon.png` → `308 /images/bot-icon-256.webp` | Shared via `frontend/legacy-redirects.mjs` |
| CMS Editor (`OfficeShell`) | `/cms/pages`, `/cms/campaigns`, `/cms/publications`, `/cms/media`, `/cms/achievements` | Auth + `cms.edit` / `cms.publish` (`307 /login` anon) |
| Admissions & Operations (`OfficeShell`) | `/staff/admissions`, `/staff/operations` | Auth + `admission.review` / `hr.read` / `settings.manage` (`307 /login` anon) |
| Phase 3 Public APIs | `GET /api/v1/public/{home,pages/[slug],publications,directory}`, `POST /api/v1/public/submissions`, `GET /api/v1/admissions/intakes`, `POST /api/v1/admissions/{applications,status,documents}` | Public w/ CSRF/Zod/hashed token guards |
| Phase 3 Staff / Store APIs | `/api/v1/cms/{overview,pages,manage}`, `/api/v1/staff/{admissions,operations}`, `/api/v1/store/orders` | `401 private, no-store` when anon |

| Route | Auth / MFA / CSRF | Purpose / Status |
| :--- | :--- | :--- |
| `GET /api/v1/registry/overview` | `students.read` \| `records.read_all` \| `records.write_registry` \| `guardians.verify` | Active session/branch context, scoped counts, academic refs, capabilities (`private, no-store`) |
| `GET / POST /api/v1/registry/students` | Read above / `records.write_registry` \| `students.create` + CSRF | Paginated RLS-scoped directory (`X-Registry-Search` keeps PII off URL logs); enrol WITHOUT Auth + `Idempotency-Key` |
| `GET / PATCH /api/v1/registry/students/[id]` | Scoped read / write (+ **`aal2`** for exits/archival) + CSRF | Full record w/ field-level redaction, optimistic `version` lock, lifecycle transitions, append-only timeline |
| `POST /api/v1/registry/students/[id]/placement` | `records.write_registry` + CSRF | Midyear section/roll change preserving prior roster & same-day transfer support |
| `GET /api/v1/registry/guardians` | `guardians.verify` \| `records.write_registry` | Global guardian verification queue & active/revoked link history |
| `GET / POST / PATCH /api/v1/registry/students/[id]/guardians` | `guardians.verify` \| `records.write_registry` (+ **`aal2`** on verify/restrict/revoke) | Add unverified candidate; verify/restrict/revoke link (updates `/api/v1/me/children` immediately) |
| `GET / POST /api/v1/registry/students/[id]/documents` | Scoped read / `records.write_registry` + **`aal2`** | Private `student-documents` metadata + `60s` signed download URL (zero public pupil URLs) |
| `POST /api/v1/registry/transitions` | `records.write_registry` (+ **`aal2`** on `dry_run: false`) | Dry-run preview & idempotent promote/retain/transfer/graduate/withdraw batch |
| `GET / POST / PATCH /api/v1/registry/merges` | `records.write_registry` + **`aal2`** + maker-checker | Propose & independently approve duplicate merge (blocks financial merges w/ invoices) |
| `GET / POST /api/v1/registry/imports` | `records.write_registry` + CSRF | Template download + RFC 4180 zero-write dry run (8 labels); live writes locked `403 LIVE_IMPORT_DISABLED` |
| `GET /api/v1/registry/reports` | Scoped read (`students.export` + **`aal2`** for CSV) | `admission_register`, `class_roster` (`asOf`), `withdrawals`, `missing_documents`, `migration_exceptions`; formula-safe CSV |
| `/staff/registry` (`new`, `[id]`, `guardians`, `transitions`, `imports`, `reports`) | Protected SSR prefix `/staff` (`private, no-store`) | Canonical bilingual-ready operational UI (compat banner links from `/admin/students`) |
| `/admin/setup` | Protected SSR + `aal2` API | Live 12-step Institution Setup Checklist UI |
| `/admin/institution` | Protected SSR + `aal2` API | Institution profile (`draft`/`published`), branches & feature flags UI |
| `/admin/academics` | Protected SSR + `aal2` API | Academic sessions, classes, sections & subjects management UI |
| `/admin/roles` | Protected SSR + `aal2` API | Effective 22-role × 53-permission matrix & SoD UI |
| `/admin/audit` | Protected SSR + `aal2` API | Append-only IST audit history table |

## Phase P1.4 & P1.5 Implemented Web Routes & API Endpoints (`frontend/`, Cloudflare Workers + Supabase)

| Route | Auth / CSRF | Purpose / Status |
| :--- | :--- | :--- |
| `POST /api/v1/auth/login` | Public + **CSRF Origin** | Server-managed HttpOnly sign-in via `createServerClient`, resolves server identity/MFA, rejects suspended accounts (`403` + sign-out), `Cache-Control: private, no-store` |
| `POST /api/v1/auth/logout` | Cookie + **CSRF Origin** | Server-side `signOut({ scope: "local" \| "global" })` supporting lost-device all-session revocation |
| `POST /api/v1/auth/forgot-password` | Public + **CSRF Origin** | Anti-enumeration `resetPasswordForEmail` + offline office recovery note |
| `POST /api/v1/auth/update-password` | Cookie + **CSRF Origin** | Authenticated password update / activation (min 12 chars; zero token exposure to JS) |
| `GET /api/v1/auth/mfa` | Required (`401`/`403`) | Returns current AAL (`aal1`/`aal2`) and verified TOTP factors |
| `POST /api/v1/auth/mfa/enroll` | Required + **CSRF Origin** | Starts TOTP MFA enrollment and returns QR URI / setup key |
| `POST /api/v1/auth/mfa/verify` | Required + **CSRF Origin** | Challenges & verifies 6-digit TOTP code, upgrading HttpOnly cookie to `aal2` |
| `GET /api/v1/health` | Public | Live Supabase reachability probe (`public.school_settings_public` HEAD), `hosting: "cloudflare-workers"`, `deliveryMode` |
| `GET /api/v1/me` | Required (`401`/`403`) | Server-verified Supabase user, profile, active memberships, MFA (`aal1`/`aal2`) status, safe dashboard redirect |
| `GET /api/v1/me/permissions` | Required (`401`/`403`) | School/branch-scoped permission codes derived strictly from DB `memberships` → `role_permissions` → `permissions` |
| `GET /api/v1/me/children` | Required (`401`/`403`) | Verified, date-active, non-revoked `guardian_student_links` with explicit `scopes` (zero phone/email auto-linking) |
| `GET /api/v1/public/school` | Public | Published `school_settings_public` row or owner-confirmed Manihari/Salempur/Deoria/UP/274509 identity (`null` for unconfirmed fields) |
| `GET /api/v1/public/notices` | Public | Paginated published, non-expired `public.notices` (`locale`, `category`, `limit`, `cursor`) |
| `GET /api/v1/public/calendar` | Public | Filtered published `public.calendar_events` (`from`, `to`, `type`, `locale`, `limit`) |
| `POST /api/v1/bot/respond` | Public | Deterministic `packages/school-bot` connected to live Supabase public projections (`calendarEvents: null` when unavailable/empty — T14 safe) |
| `POST /api/v1/payment-claims/validate` | Public dry-check | Phase 4 contract validator rejecting forged authority fields (`verified`, `status`, `receiptNo`, `schoolId`, `studentId`) |
| `GET /auth/callback` | PKCE callback | Exchanges `?code=` with Supabase Auth; validates safe relative `next` path (blocks open redirects) |
| `/login` | Public | BFF `/api/v1/auth/login` sign-in (zero `createBrowserClient`, Google OAuth & public role selector removed) |
| `/signup` | Public | Invitation-only notice (public role-based self-registration disabled) |
| `/auth/forgot-password` | Public | BFF `/api/v1/auth/forgot-password` recovery page |
| `/auth/activate` | Invite/recovery session | BFF `/api/v1/auth/update-password` activation (min 12 chars) + MFA/dashboard handoff |
| `/auth/mfa` | Authenticated | BFF `/api/v1/auth/mfa*` TOTP enrollment & verification (`aal1` → `aal2`) |
| `/dashboard` | Protected (SSR) | Server-verified role redirect hub + `DashboardSessionActions` (Change Password, MFA, Sign Out, Revoke All Devices) + guardian children view |
| `src/proxy.ts` | Edge/Workers | Session cookie refresh + protected route redirect + `Cache-Control: private, no-store, max-age=0` |

## Backend API Endpoints Disposition (P0 Containment → Target `/api/v1`)

| Legacy Endpoint(s) | P0 Action | Target `/api/v1` Replacement |
| :--- | :--- | :--- |
| `POST /api/fees/pay/:id` | **Disabled (`410`)** — no mock settlement | `POST /api/v1/payment-instructions`, `POST /api/v1/payment-claims`, `POST /api/v1/finance/claims/:id/decision` |
| `GET /api/fees/lookup/:admissionNo` | **Require `auth` + `admin`/`teacher` or owner** | `GET /api/v1/me/invoices` |
| `GET /api/init` | **Disabled unless `ALLOW_LOCAL_INIT=true` + env creds** | Supabase invitation & onboarding flow |
| `POST /api/auth/google` (no `GOOGLE_CLIENT_ID`) | **Fail closed (`503`)** — remove demo fallback | Supabase Auth email/ID + recovery (Google retired after proof) |
| `GET /api/students`, `/api/teachers`, `/api/teacher-application` | **Require `admin`/`teacher` (or `admin` for apps)** | Scoped `/api/v1/staff/*` & `/api/v1/me/children/*` |
| `GET /api/fees` | **Require `admin`/`teacher` or own `studentProfile.id`** | `/api/v1/me/invoices` & `/api/v1/finance/invoices` |
| `GET /api/results/my` | **Fix `req.user.userId`** | `/api/v1/me/student/reports` |
| `POST /api/chat` | **Replace Groq with deterministic local bot; drop personal context leakage** | `POST /api/v1/bot/respond` |
| `POST /api/import/students` | **Move above error handler; support `dryRun`; fix schema mismatch & ternary** | Staged `/api/v1/migration/batches` |
| `POST /api/students`, `POST /api/teachers` | **No hardcoded default passwords; strip `password` from responses** | Invitation-based onboarding |
| `backend/routes/student.js` | **Quarantined (unmounted)** | Remove after Express retirement |
| `GET /api/health` | Keep (no sensitive details) | `GET /api/v1/health` |

## Phase 4 Finance & Manual Payment Verification Routes (`frontend/`, branch `phase4/finance-manual-verification`)

| Route | Auth / MFA / Flag | Purpose / Status |
| :--- | :--- | :--- |
| `/pay-fees` | Public (safe gateway) | Gates on `ENABLE_LIVE_FINANCE === "true"`; shows honest pause banner & zero live QR/bank details on staging, zero anon student lookup |
| `/staff/finance` | Protected SSR (`accountant`/`cashier` default home) | Verify payments, bank statement CSV, cash/cheques/corrections, reports & printable A4 trial-day sheet |
| `/admin/fees` | Protected SSR + `aal2` API | Fee plans, billing batch preview/issue, invoice adjustments (legacy axios page replaced) |
| `/admin/settings/finance/destinations` | Protected SSR + `aal2` API | Masked bank/UPI destinations, local QR preview, maker-checker approve/return/disable |
| `/student/fees` | Protected SSR | Shared Family/Student dues (`Due now` / `Awaiting verification` / `Confirmed paid` / `Credit available`), child switcher, QR, UTR, A4 receipt |
| `GET /api/v1/me/invoices` | Auth (`403` on unlinked `?studentId=`) | Student self or verified `finance`-scoped guardian invoices & separate buckets |
| `POST /api/v1/payment-instructions` | Auth/applicant + `ENABLE_LIVE_FINANCE` (`403` off) | Expiring payment instruction, local-generated UPI QR, honest `bankTransferAvailable` flag |
| `POST /api/v1/payment-instructions/[id]/reveal-bank` | Auth/applicant + `ENABLE_LIVE_FINANCE` + CSRF | Versioned AES-256-GCM bank-account reveal (`no-store`, `Pragma: no-cache`, `X-Robots-Tag: noindex, nofollow`, redacted audit; `403` anon/CSRF on staging) |
| `POST / PATCH /api/v1/payment-claims` | Auth/applicant + `ENABLE_LIVE_FINANCE` (`403` off) | Submit, clarify, or withdraw UTR payment claim |
| `POST / GET /api/v1/payment-claims/proof` | Auth/applicant + `fees.verify` | Private proof upload & `60s` signed download URL |
| `GET /api/v1/receipts/[id]` | Auth or `x-skp-app-ref`+`x-skp-app-token` | Uniform **`403 private, no-store`** for anonymous callers **before** admin client init; immutable A4 receipt via `ReceiptPrintView.tsx` w/ frozen `schoolSnapshot` |
| `POST /api/v1/admissions/finance` | Verified applicant token | Admission-fee invoice provisioner + `withdraw_claim` / `clarify_claim` + `bankTransferAvailable` |
| `GET / POST /api/v1/finance/destinations` | `fees.read` / `finance.destination.change` + `aal2` | List masked destinations & propose versioned destination |
| `POST /api/v1/finance/destinations/[id]/approve` | `finance.destination.approve` + `aal2` + SoD | Approve / return / emergency disable via `finance_decide_destination` |
| `GET / POST /api/v1/finance/plans` | `fees.read` / `fees.generate` + `aal2` | `draft→in_review→approved/returned` plans (`finance_decide_fee_plan`), shared `isFeeHeadEligibleForPeriod` preview/issue, atomic `finance_issue_single_invoice` + `billing_batch_items`, transactional `finance_apply_invoice_adjustment` |
| `GET / POST /api/v1/finance/statement-batches` | `fees.verify` / `fees.collect` + `aal2` | Bank statement CSV import & deduplication |
| `GET /api/v1/finance/bank-credits` | `fees.verify` / `fees.collect` | Matchable bank credits & exception queue |
| `GET /api/v1/finance/claims` | `fees.verify` / `finance.claim.review` | Manual verification queue |
| `POST /api/v1/finance/claims/[id]/decision` | `fees.verify` + `aal2` + SoD | Atomic `finance_post_verified_claim` posting / clarification / rejection |
| `GET / POST /api/v1/finance/operations` | `fees.*` / `reports.management` + `aal2` on writes | Authoritative `finance_period_summary`, `finance_close_period_v2` / `finance_reopen_period_v2`, `opening_balances` maker-checker, `cash_bank_deposits`, `finance_record_vendor_payment`, cheques, credits, refunds, vouchers, budgets, ageing/variance, paginated full `journal_lines` CSV (`?export=journal_csv`) |
| `POST /api/v1/finance/payments/[id]/reversals` | `fees.reverse` + `aal2` + SoD | Propose & independently approve invoice-scoped `reversal_allocations` |

## Phase 5 Academics, Teacher, Exam, Management & ONE Family Routes (`frontend/`, branch `phase5/academics-teacher-family`)

| Surface | Route | Auth / Notes |
| :--- | :--- | :--- |
| Teacher Portal (9 routes) | `/teacher`, `/teacher/{schedule,students,attendance,learning,results,analytics,notice,self}` | Protected SSR (`307 /login` anon); live `teaching_assignments` & published substitutions |
| ONE Combined Family Portal | `/student`, `/parent`, `/student/results` | Shared `FamilyPortal.tsx` (5 tabs, EN/HI toggle, sibling switcher w/ `AbortController` + request token + cache purge; separate student & guardian identities/permissions); `/student/results` serves real frozen snapshots & PDF downloads |
| Exam Coordinator & Principal | `/staff/exams`, `/management` | Role-gated (`academic_coordinator→/staff/exams`, `principal`/`director→/management`); AAL2-gated exam publish/reissue & management summaries |
| Admin Academic Setup | `/admin/academics` | Mounts `AcademicSetupPanel.tsx` (terms, policies, rooms, period grid, subject offerings) |
| Phase 5 APIs (13 routes) | `/api/v1/{academics/setup,timetables,me/timetable,attendance/sessions,learning,exams,me/reports,reports/[id],reports/[id]/pdf,family,me/student/overview,me/children/[id]/overview,management/academics}` | All return `401 private, no-store` anon; `/reports/[id]/pdf` streams pure-JS `pdf-lib` + `NotoSansDevanagari-Regular.ttf` A4 PDF |

## Phase 7 Department Portals, Management & Activation Controls (`frontend/`, branches `phase7/staff-portals-management` & `phase7/acceptance-closeout`)

| Surface | Route | Flag / Auth / Notes |
| :--- | :--- | :--- |
| Executive Management | `/management` | Always active (scoped); `reports.management`/`approvals.decide` + AAL2; full paginated queries (`fetchAllPaged`), authoritative per-invoice R2 balance ledger (`computeAuthoritativeInvoiceLedger`), delegation-aware approval queue, safe CSV export (`?export=summary_csv`), honest `Unavailable`/`0.00%`/`Not recorded` states |
| Module Activation Controls | `/staff/departments` | Always active; `settings.manage` + AAL2 via atomic `p7_toggle_department_flag` (checks open obligations + optimistic `version` lock + wind-down state) |
| Department Workspaces (12 canonical + 2 redirects) | `/staff/{front-office,hr,payroll,library,transport,inventory,hostel,health,counselling,certificates,activities,complaints}` (`/staff/security` → `/staff/front-office`, `/staff/purchasing` → `/staff/inventory`) | Protected SSR (`307 /login` anon); full operational forms with human-name dropdowns (zero raw UUID inputs); hosted staging preserves owner's existing `hr_enabled` & `transport_enabled` choices while keeping the remaining 11 department flags OFF (`hostel_enabled=false`, `transport_location_enabled=false`); `OfficeShell` strict capability nav |
| Staff Self-Service Payslips | `/teacher/self` | Own released payslips only (`payroll.read_self`, `slip_released=true`) |
| Minimal Public Certificate Verifier | `/verify-certificate` | Public; opaque-code SHA-256 lookup showing status/type/issuedOn/revokedOn ONLY (zero name/DOB/phone/ID/PDF leak) |
| Phase 7 Closeout APIs (18 routes) | `/api/v1/staff/{flags,front-office,hr,payroll,library,transport,inventory,hostel,health,counselling,certificates,activities,complaints}`, **`GET /api/v1/staff/certificates/[id]/pdf`**, `/api/v1/staff/store` (R6 ledger-only; `DIRECT_STOCK_EDIT_REMOVED`), `/api/v1/management/academics` (incl. `?export=summary_csv`), `/api/v1/me/departments` (`requiresChildSelection` + explicit module scopes, zero raw storage keys), `/api/v1/public/verify-certificate` | Private APIs return `401 private, no-store` anon; `/api/v1/staff/certificates/[id]/pdf` streams pure-JS `pdf-lib` + vector `QRCode.create()` A4 PDF (`no-store`); legacy `staff/admissions` & `admissions/status` fixed to `application_offers` / `offered_at` (R1) |

## Phase 8 Shared Mobile Contracts & Native Routes (`phase8/family-staff-mobile`)

| Surface | Route / Package | Auth / Notes |
| :--- | :--- | :--- |
| Capabilities Endpoint | `GET /api/v1/mobile/capabilities` | Cookie or pure `Bearer` JWT (`400 AMBIGUOUS_CREDENTIALS` on mixed); returns contract `2026.12.1`, authoritative 24-role permissions, live flags, school identity, `pushDeliveryEnabled: false` |
| Devices & Push Opt-In | `GET / POST / DELETE /api/v1/me/devices` | Cookie or pure `Bearer`; SHA-256 hashed device keys; zero real push sends |
| Canonical Child Selection (`P8-00.1`) | `/api/v1/me/departments`, `/api/v1/me/invoices` | Canonical `studentId` (`childId` alias); duplicates/conflicts rejected `422`; multi-child returns `requiresChildSelection: true` (zero fallback to sibling `[0]`) |
| Strict Certificate PDF (`P8-00.2`) | `GET /api/v1/staff/certificates/[id]/pdf` | Exact `"certificates"` scope only (removed `academic` fallback); Devanagari font loaded; `retry_pdf` blocks overwriting `ready` PDFs (`409`) |
| Versioned Attendance (`P8-00.3`) | `GET / POST /api/v1/attendance/sessions` | Returns `rosterRevision`; `save_draft` & `finalise` require `expectedVersion`, `expectedRosterRevision`, `operationId` via `v2` atomic RPCs (`409` on conflict) |
| Native Apps (Expo SDK 54) | `apps/family-mobile` (`in.skpsps.family.staging` `v0.1.1`), `apps/staff-mobile` (`in.skpsps.staff.staging` `v0.1.1`) | Pure Bearer transport, Keychain/Keystore session, in-app `NativeMfaCard`, `ScopedSubjectCache`, recoverable `AttendanceDraftQueue` (`validation_failed` vs `unsent`), `signOut("local"\|"global")`, `validate-target.mjs` build guard |
| Phase 8.1 API Repairs (`a6799908`) | `/api/v1/me/invoices` (`ledgerDb` post-auth read), `/api/v1/me/{student,children/[id]}/overview` (`computeStudentFeeSummary`), `/api/v1/me/inbox` (`?scope=staff`, `accountUnreadCount`, post-filter `unreadCount`, camelCase), `/api/v1/mobile/capabilities` (`?schoolId=&roleCode=`), `/api/v1/exams` (teacher `allowedPaperIds` pre-limit + `exam_date`/`id`), `/api/v1/staff/library?lookupBarcode=`, `/api/v1/me/devices` (`PATCH pushOptIn`, `DELETE` note) | Fixes guardian reversal omission (`₹650` exact parity across all 3 routes) & `57014` timeout on `1,005+` rows, silent `papers.created_at` error, and cross-role permission union |
| Phase 8 `v0.1.2`–`v0.1.3` Isolated Hardening (`219d50d` → `87a7336`, **NOT deployed to staging**) | `/api/v1/learning` (SHA-256 `payloadHash`/`fileSha256` idempotency + `409 IDEMPOTENCY_KEY_CONFLICT`, teacher scoping on GET/POST/download, `teachingOptions`; `v0.1.3`: split `toFamilySubmissionDto` vs `toTeacherSubmissionDto` hiding unreleased `score`/`feedback` on GET, insert, replay & `23505` replay + `409 FEEDBACK_ALREADY_RELEASED`), `/api/v1/staff/inventory` (`p8_approve_po_atomic`, `p8_match_po_invoice_atomic`, `p8_release_po_commitment`), `/api/v1/me/invoices` (post-read `school_id`/`debtor_id` fail-closed `403` boundary assertions) | Isolated CI only (`000029`); hosted `skp-school-os-staging` remains on `a6799908` / `000028` until owner approves a later staging release |
