# Known Issues, Technical Audit & Roadmap

This document is an honest, source-verified audit of bugs, security gaps, schema mismatches, incomplete UI pages, and configuration inconsistencies found across the repository. Addressing items in **Priority 1** and **Priority 2** is strongly recommended before treating the platform as hardened for production.

---

## Priority 1 — Functional Bugs (Verified in Source)

| # | Area | File | Issue |
| :---: | :--- | :--- | :--- |
| 1 | **Student Results API** | [`backend/server.js`](../backend/server.js) (`GET /api/results/my`) | Queries `where: { userId: req.user.id }`, but JWT tokens are signed with `{ userId, role }` — so `req.user.id` is `undefined`, breaking `/student/results`. |
| 2 | **Bulk CSV Import** | [`backend/server.js`](../backend/server.js) (`POST /api/import/students`) | Passes `parentPhone`, `gender`, `category`, and `religion` to `prisma.student.create()`, but none of these fields exist on the `Student` Prisma model (`schema.prisma` has `phone` only). |
| 3 | **CSV Import Phone Precedence** | [`backend/server.js`](../backend/server.js) (line ~2173) | `mobile \|\| cols.parentMobile ? row[cols.parentMobile]?.trim() : ''` ignores `mobile` when `cols.parentMobile` is missing. |
| 4 | **Import Page Double `/api`** | [`student-fee-app/app/dashboard/import/page.tsx`](../student-fee-app/app/dashboard/import/page.tsx) | Uses `${API}/api/import/students` & `${API}/api/import/template` while `NEXT_PUBLIC_API_URL` already ends in `/api`, producing `/api/api/...`. |
| 5 | **Exams & Printables Field Mismatch** | [`student-fee-app/app/dashboard/exams/page.tsx`](../student-fee-app/app/dashboard/exams/page.tsx), [`printables/page.tsx`](../student-fee-app/app/dashboard/printables/page.tsx) | Frontend sends/reads `marksObtained`, `totalMarks`, `passingMarks`, `examDate`; backend `Result` model and routes use `marks` and `total` only. |
| 6 | **Student Dashboard Fee Lookup** | [`frontend/src/app/student/page.tsx`](../frontend/src/app/student/page.tsx) | Calls `feeService.getForStudent(userData.id)` passing `User.id`, whereas `GET /api/fees?studentId=` expects `Student.id`. |
| 7 | **VIDYAOne Export Path** | [`export-vidyaone-students.ps1`](../export-vidyaone-students.ps1) | Uses `$env:DESKTOP`, which is undefined by default on Windows. Replace with `[Environment]::GetFolderPath('Desktop')`. |
| 8 | **Broken Dashboard Quick Link** | [`frontend/src/app/dashboard/page.tsx`](../frontend/src/app/dashboard/page.tsx) | Links to `/admin/finance`, which does not exist (actual route is `/admin/fees`). |
| 9 | **Missing Signup Image** | [`frontend/src/app/signup/page.tsx`](../frontend/src/app/signup/page.tsx) | References `/images/school-img2.jpeg`, which is absent from `frontend/public/images/` (campus photos `school img1.jpeg` and `school img2.jpeg` sit in repo root). |
| 10 | **CMS `cta` Block Unrendered** | [`frontend/src/app/admin/pages/page.tsx`](../frontend/src/app/admin/pages/page.tsx) vs [`[slug]/page.tsx`](../frontend/src/app/%28public%29/%5Bslug%5D/page.tsx) | Page builder exposes a `cta` block template, but `[slug]/page.tsx` only maps `hero`, `features`, and `content` (and `notFound()` is commented out). |
| 11 | **Error Handler Ordering** | [`backend/server.js`](../backend/server.js) | `POST /api/import/students` and `GET /api/import/template` are declared after the global Express error-handling middleware (`app.use((err, req, res, next) => ...)`). |
| 12 | **Duplicate CSS Key** | [`student-fee-app/app/dashboard/settings/page.tsx`](../student-fee-app/app/dashboard/settings/page.tsx) | Inline style object defines `border` twice on the settings nav button (line 38). |

---

## Priority 2 — Security & Authorization Gaps

| # | Area | Details |
| :---: | :--- | :--- |
| 1 | **Public Mock Payment Endpoint** | `POST /api/fees/pay/:id` has **no authentication** and marks any fee ID as `'paid'` without Razorpay/payment-gateway signature verification. |
| 2 | **Missing Role Checks on Read Routes** | `GET /api/students`, `GET /api/teachers`, `GET /api/fees`, and `GET /api/teacher-application` require `auth` only (no `requireRole('admin', 'teacher')`), allowing any authenticated `guest` or `student` to read all records. |
| 3 | **Unauthenticated Seed Endpoint** | `GET /api/init` is publicly reachable (only active when `User` table is empty). Disable or restrict in production. |
| 4 | **Hardcoded Bootstrap Credentials** | `backend/create-admin.js` was removed in Phase 7 C1. Remaining legacy scripts (`backend/scripts/addAdmin.js`, `GET /api/init`) are retired for School OS 2.0; provision admins only via [`tools/bootstrap/provision-first-admin.mjs`](../tools/bootstrap/provision-first-admin.mjs) and [`docs/operations/admin-provisioning.md`](operations/admin-provisioning.md). |
| 5 | **Sensitive Fields Returned in Auth/List Payloads** | `POST /api/auth/login`, `GET /api/auth/me`, and `include: { user: true }` queries return the full Prisma `User` object, including the hashed `password` field. Add explicit `select` / omit `password`. |
| 6 | **Fallback Secrets & Demo OAuth** | `express-session` falls back to `'fallback-secret'` if `JWT_SECRET` is missing; `POST /api/auth/google` returns a mock `guest_demo@gmail.com` user if `GOOGLE_CLIENT_ID` is unset. Fail fast in production instead. |
| 7 | **Permissive CORS** | `app.use(cors())` allows all origins. Restrict to `skpsps.in` and local dev origins in production. |
| 8 | **Unenforced `SystemSetting` Security Toggles** | `twoFactorAuth`, `ipWhitelisting`, `allowedIPs`, `sessionTimeout`, and notification toggles persist to PostgreSQL in `/admin/settings`, but backend auth/mailer middleware does not read or enforce them (JWT expiry is hardcoded to `7d`). |
| 9 | **Hardcoded Logout Redirect** | `AdminSidebar`, `TeacherSidebar`, and `StudentSidebar` call `signOut({ callbackUrl: "https://skpsps.in", redirect: true })`, breaking local dev sign-out flows. |
| 10 | **No Client-Side Guard on `AdminLayout`** | `frontend/src/app/admin/layout.tsx` renders the shell without checking token/role before API requests fire. |
| 11 | **Duplicated Inline Auth Middleware** | `auth()` is copy-pasted across `server.js`, `botRule.js`, `chatbotSettings.js`, and `systemSettings.js`, while `backend/middleware/auth.js` differs (doesn't strip `Bearer `). Consolidate into one shared middleware module. |

---

## Priority 3 — Incomplete / Placeholder UI Modules

- **`frontend/` Unimplemented Sidebar Routes:**
  - **Teacher Portal (`/teacher/*`):** 6 sidebar links lack pages (`attendance`, `students`, `schedule`, `results`, `analytics`, `notice`). `/teacher` itself shows static charts, a hardcoded header (`Dr. S.K. Singh`), and a simulated `alert()`.
  - **Student Portal (`/student/*`):** 6 sidebar links lack pages (`attendance`, `homework`, `fees`, `receipts`, `profile`, `notices`). `/student` shows hardcoded greeting (`Abhishek`), attendance, rank, and homework.
  - **Admin Overview (`/admin`):** `Active Teachers` is hardcoded to `"86"` and chart data is static.
  - **Admin Settings Logs Tab (`/admin/settings`):** Renders static `SYSTEM_LOGS`.
- **`student-fee-app/` UI-Only Prototypes:**
  - `/dashboard/transport` — client-side `SAMPLE_ROUTES` state (no backend model/API).
  - `/dashboard/inventory` — client-side `SAMPLE` state (no backend model/API; separate from `Stationery`).
  - `/dashboard/certificates` — form only, no PDF/print output wired.
  - `/dashboard/settings` — local toast only, not connected to `/api/system-settings`.
  - `/dashboard/attendance` — loops individual `POST /api/attendance` instead of `POST /api/attendance/bulk`, and sends `'leave'` status (schema comment says `present/absent/late`).

---

## Priority 4 — Data & Repository Inconsistencies

- **School Location / Details Discrepancy Across Defaults:**
  - Official branding / certificate / README: **Manihari, Salempur, Deoria, U.P. – 274509**
  - `schema.prisma` (`SystemSetting`, `ChatbotSetting`), `routes/chat.js`, `routes/chatbotSettings.js`, `routes/systemSettings.js`: **Manihari, Kannauj, Uttar Pradesh**
  - `server.js` (`DEFAULT_CONTENT`): **Village Manihari, Deoria, Uttar Pradesh – 274001**
  - `student-fee-app` (`printables`, `settings`, `/api/import/template`): **Indore (M.P.)** placeholder details and placeholder phone/affiliation numbers
- **Principal Name Discrepancy:** `Mrs. Shobha Sharma` in `SystemSetting` / `ChatbotSetting` vs `Dr. Rajendra Prasad Maurya` in `DEFAULT_CONTENT` vs `Dr. Ravi Kumar` in `student-fee-app/settings`.
- **Prisma Version Skew:** `backend/` uses Prisma `6.19.3`; `frontend/` lists Prisma `5.22.0` in `package.json`.
- **Schema vs. Migrations Drift:** 24 models exist in `schema.prisma`, while only 6 SQL migration folders exist in `prisma/migrations/`.
- **Legacy / Unused Code:** `backend/routes/student.js` (unmounted), `backend/data/*.json`, `database_schema.sql`, `backend/test-gemini-*.js` (leftover Gemini scripts), `frontend/build_log.txt`, and root `package.json` (`next-auth` v4).
- **Large Monolithic `server.js`:** 2,216 lines combining auth, CRUD, CMS, analytics, settings, and CSV import.
- **No Automated Tests:** `backend/package.json` `"test"` script exits with code `1`; only manual diagnostic scripts (`test-*.js`, `scratch/testGroq.js`) exist.
- **CLI Scripts Missing Neon Adapter:** Legacy `scripts/addAdmin.js` and `scratch/seedBotRules.js` instantiate raw `new PrismaClient()` instead of importing `backend/db.js` (`backend/create-admin.js` removed in Phase 7 C1).

---

## Suggested Remediation Roadmap

1. **Immediate Fixes (Blockers):**
   - Change `req.user.id` → `req.user.userId` in `GET /api/results/my`.
   - Align `POST /api/import/students` fields with `Student` Prisma model (or add `gender`, `category`, `religion` via schema update), fix the `mobile` ternary bug, and strip trailing `/api` in `student-fee-app/app/dashboard/import/page.tsx`.
   - Align `student-fee-app/app/dashboard/exams` and `printables` with `marks`/`total` fields (and `frontend/src/app/student/page.tsx` with `studentProfile.id`).
   - Fix `$env:DESKTOP` in `export-vidyaone-students.ps1`.
   - Move `/api/import/*` routes above the global error handler in `backend/server.js`.
2. **Security Hardening:**
   - Integrate real Razorpay order creation + HMAC signature verification (replacing mock `/api/fees/pay/:id` and protecting with auth).
   - Add `requireRole` to `GET /api/students`, `/api/teachers`, `/api/fees`, `/api/teacher-application`.
   - Omit `password` from all serialized `User` responses via Prisma `select`.
   - Consolidate `auth` middleware into `backend/middleware/auth.js` (supporting both `Bearer` and raw tokens) and lock down CORS + fallback secrets.
3. **Unify Brand Defaults & Feature Completeness:**
   - Replace Kannauj / Indore placeholders across `schema.prisma`, `server.js`, `routes/*.js`, and `student-fee-app` with the verified school address, phone, principal name, and CBSE affiliation number via `SystemSetting`.
   - Wire `student-fee-app` `settings` to `/api/system-settings`, and add Prisma models/APIs for `Transport` and `Inventory` (or remove stub sidebar links until ready).
   - Build missing `/teacher/*` and `/student/*` pages and add the `cta` block renderer to `frontend/src/app/(public)/[slug]/page.tsx`.
4. **Maintainability & Testing:**
   - Split `backend/server.js` into modular route files (`routes/auth.js`, `routes/students.js`, `routes/fees.js`, `routes/cms.js`, `routes/import.js`, etc.).
   - Baseline Prisma migrations to match all 24 models and update bootstrap scripts to reuse `backend/db.js`.
   - Add automated integration tests for auth/RBAC, fee generation, and CSV import.
