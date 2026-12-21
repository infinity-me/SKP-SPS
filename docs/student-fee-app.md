# SKP School Suite (`student-fee-app/`)

[`student-fee-app/`](../student-fee-app) is a **second, standalone Next.js application** ("SKP School Suite") built as a dedicated back-office dashboard for school administrators and staff. It shares the **same `backend/` API and PostgreSQL database** as `frontend/`.

## Tech Stack

- **Framework:** Next.js **16.2.6** (Turbopack root configured in `next.config.ts`), React **19.2.4**, TypeScript **5**
- **Styling:** Custom CSS (`app/globals.css`, `app/page.module.css`) — no Tailwind CSS
- **Data & UI:** Axios **1.16**, Lucide React **1.16**, Recharts **3.8**, `date-fns` **4.2**, `react-hot-toast` **2.6**
- **Default Local Port Convention:** Expected on **`http://localhost:3001`** (referenced by `export-vidyaone-students.ps1` and `backend/create-admin.js`).

## Auth & Session Handling

- **`app/page.tsx`** immediately redirects `/` → `/login`.
- **`app/login/page.tsx`** authenticates via `POST /api/auth/login` (without sending a `role` restriction).
- **`lib/api.ts`** stores credentials in **`suite_token`** and **`suite_user`** in `localStorage` (separate from `frontend/`'s `token` and `user`), sends `Authorization: Bearer <suite_token>`, and redirects to `/login` on HTTP `401`.
- **`app/dashboard/layout.tsx`** checks `authService.isLoggedIn()` on mount and redirects unauthenticated visitors to `/login`.

## Complete Route & Integration Status Matrix (20 Routes)

> Being transparent about which modules persist to PostgreSQL vs. which are UI-only prototypes saves hours of confusion during onboarding and handoffs.

| Route | Lines | Status | Backend Integration Details |
| :--- | :---: | :--- | :--- |
| `/` | 5 | Live | Redirects to `/login` |
| `/login` | 100 | Live | `authService.login` → `POST /api/auth/login` |
| `/dashboard` | 260 | Live | `studentService`, `feeService`, `admissionService`, `analyticsService` |
| `/dashboard/analytics` | 197 | Live | `studentService`, `feeService`, `resultService`, `teacherService` |
| `/dashboard/students` | 346 | Live | `studentService` (full CRUD) |
| `/dashboard/staff` | 181 | Live | `teacherService` (full CRUD) |
| `/dashboard/admissions` | 248 | Live | `admissionService` (list, status update, delete) |
| `/dashboard/fees` | 627 | Live | `feeService`, `feeStructureService`, `studentService` (tabs: `collect`, `structure`, `records`) |
| `/dashboard/fees/dues` | 3 | Redirect | Redirects to `/dashboard/fees` |
| `/dashboard/fees/structure` | 3 | Redirect | Redirects to `/dashboard/fees` |
| `/dashboard/attendance` | 245 | Live (with quirks) | Loops `POST /api/attendance` instead of `/api/attendance/bulk`; includes `'leave'` status (schema comment lists `present/absent/late`) |
| `/dashboard/exams` | 383 | **Schema mismatch** | Sends `marksObtained`, `totalMarks`, `passingMarks`, `examDate`; backend expects `marks`, `total` |
| `/dashboard/notices` | 177 | Live | `noticeService`, `circularService` |
| `/dashboard/calendar` | 178 | Live | `calendarService` |
| `/dashboard/printables` | 689 | Live (with quirks) | Uses `studentService`, `feeService`, `resultService` + `@media print` A4 styles. Hardcoded Indore `SCHOOL` header; reads `marksObtained`/`totalMarks`/`passingMarks` |
| `/dashboard/import` | 313 | **URL bug** | Calls `${API}/api/import/students` and `${API}/api/import/template` where `NEXT_PUBLIC_API_URL` already ends in `/api` → `/api/api/...` |
| `/dashboard/transport` | 103 | **UI-only mock** | Client-side `SAMPLE_ROUTES` state; no backend endpoints exist |
| `/dashboard/inventory` | 158 | **UI-only mock** | Client-side `SAMPLE` state; no backend endpoints exist |
| `/dashboard/certificates` | 95 | **UI-only mockup** | Form UI only; includes explicit banner noting backend PDF generation is not implemented |
| `/dashboard/settings` | 281 | **UI-only mockup** | Shows saved toast only; not wired to `/api/system-settings`. Contains hardcoded placeholder school info (`Indore`, `Dr. Ravi Kumar`) and duplicate CSS `border` key |

## Notable Modules

### Printable Documents Engine (`app/dashboard/printables/page.tsx`)
Renders browser-printable A4 documents (marksheets, receipts, due notices, class sheets) using injected `@media print` CSS that hides everything outside `#print-area` and pins `#print-area` to the top-left of an A4 portrait page (`margin: 12mm 15mm`). No server-side PDF generator is required.

### CSV Import Wizard (`app/dashboard/import/page.tsx`)
Three-step flow:
1. Instructions for exporting via `export-vidyaone-students.ps1`, VIDYAOne built-in export, or downloadable CSV template.
2. Drag-and-drop / browse `.csv` upload with instant 5-row client-side preview (naive comma split for preview only; backend uses `csv-parse/sync`).
3. Upload via `FormData` to `/api/import/students` and display `imported`, `skipped`, and up to 20 sample `errors`.

*(Note: Fix the `/api/api/...` URL concatenation and backend `Student` schema field mismatches before running production imports — see [Known Issues & Roadmap](known-issues-and-roadmap.md).)*

### Shared Helpers (`lib/utils.ts`)
Exports:
- `useAuth()` hook, `cn()`, `formatCurrency()` (`INR`), `formatDate()` (`en-IN`), `getInitials()`, `grade(marks, total)` (`A+`–`F` with colors)
- Constant lists: `CLASSES` (`Nursery`–`Class XII`), `SECTIONS` (`A`–`E`), `MONTHS` (`April`–`March`), `TERMS`, `SUBJECTS`, `FEE_TYPES`, `RELIGIONS`, `CATEGORIES`.

### Note on `AGENTS.md` / `CLAUDE.md`
[`student-fee-app/AGENTS.md`](../student-fee-app/AGENTS.md) reminds AI coding agents that **Next.js 16** has breaking changes compared to older versions and instructs checking `node_modules/next/dist/docs/` before modifying Next.js APIs.
