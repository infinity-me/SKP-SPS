# Main Web Portal (`frontend/`)

The [`frontend/`](../frontend) application is the official public website (`skpsps.in`) and multi-role management portal for SKP Sainik Public School.

## Tech Stack

- **Framework:** Next.js **16.2.2** (App Router), React **19.2.3**, TypeScript **5**
- **Styling:** Tailwind CSS **v4**, `tw-animate-css`, Radix UI (`radix-ui`), `shadcn` (config in `components.json`), `clsx`, `tailwind-merge`
- **Motion & Icons:** Framer Motion **12.38**, Lucide React **0.563**
- **Charts & Dates:** Recharts **3.7**, Chart.js **4.5** (`react-chartjs-2`), `dayjs`
- **Data & Validation:** Axios **1.13**, Zod **4.3**
- **Installed (not fully wired):** `next-auth` (`5.0.0-beta.30` — `signOut()` called in sidebars), `razorpay` (`2.9.6` — public payment portal currently uses mock backend endpoint), `prisma`/`@prisma/client` (`5.22.0` — active Prisma schema lives in `backend/` on Prisma `6.19.3`)
- **Image Allowlist (`next.config.ts`):** `www.gstatic.com`, `images.unsplash.com`, `**.onrender.com`

## Route Map (44 `page.tsx` Files)

### 1. Public Website — `src/app/(public)/` (16 Pages)

Wrapped by [`src/app/(public)/layout.tsx`](../frontend/src/app/%28public%29/layout.tsx), which provides:
- `SiteSettingsProvider` (fetches `/api/system-settings` with local fallback defaults)
- `HomePopup` (loads `/api/settings/popup`)
- Fixed header containing `Navbar` and `NoticeBar`
- `PublicFooter` (school info, Google Maps link, quick links, YouTube / Facebook / WhatsApp channels; note affiliation number `2131950` is hardcoded)
- Floating `ChatWidget`

| Route | Purpose |
| :--- | :--- |
| `/` | Homepage (hero, highlights, live notices, events, gallery previews, etc.) |
| `/about` | About the school |
| `/principal` | Principal's desk / message |
| `/rules` | Rules & regulations (from `Circular` where `category = 'Rules'`) |
| `/toppers` | Hall of Fame / board exam toppers (`/api/board-toppers`) |
| `/admission` | Multi-step online admission form (`POST /api/admission`) + live status/seat info |
| `/fees` | Public class-wise fee structure (`/api/fee-structure`) |
| `/pay-fees` | 3-step public fee checkout (`search` → `review` → `success`) using `/api/fees/lookup/:admissionNo` and mock `POST /api/fees/pay/:id` |
| `/notices` | Active notices |
| `/circulars` | School circulars |
| `/calendar` | Academic calendar & holidays |
| `/gallery` | Filterable photo gallery with dynamic categories |
| `/store` | Stationery & uniform store catalog + order placement |
| `/contact` | Contact details & location |
| `/profile` | Logged-in user profile, avatar upload, and fee history |
| `/[slug]` | Dynamic CMS page renderer (`HeroBlock`, `FeaturesBlock`, `ContentBlock`) |

> **CMS Caveat:** The admin page builder defines 4 block templates (`hero`, `features`, `content`, `cta`), but `[slug]/page.tsx` only maps `hero`, `features`, and `content` (and `notFound()` is commented out).

### 2. Admin Control Center — `src/app/admin/` (20 Pages)

Wrapped by [`src/app/admin/layout.tsx`](../frontend/src/app/admin/layout.tsx) + [`AdminSidebar.tsx`](../frontend/src/components/AdminSidebar.tsx) (19 sidebar links + `/admin/teachers/applications`).

| Sidebar Group | Route | Purpose |
| :--- | :--- | :--- |
| General | `/admin` | Overview KPIs (live counts for students, admissions, teacher apps; `Active Teachers` hardcoded `"86"` and chart data static) |
| General | `/admin/analytics` | Analytics dashboard |
| Management | `/admin/students` | Student CRUD + avatar/topper flags |
| Management | `/admin/teachers` | Teacher directory CRUD |
| Management | `/admin/teachers/applications` | Review incoming faculty job applications |
| Management | `/admin/results` | Single & bulk exam result entry (`marks`/`total`/`term` — matches Prisma schema) |
| Management | `/admin/toppers` | Dedicated `BoardTopper` CRUD |
| Management | `/admin/fees` | Fee records, class fee structures, and bulk monthly fee generation |
| Management | `/admin/admissions` | Admission applications workflow + open/closed toggle & seat limits |
| Content CMS | `/admin/content` | Key-value `SiteContent` editor (`homepage`, `about`, `contact`) |
| Content CMS | `/admin/calendar` | Calendar event CRUD |
| Content CMS | `/admin/circulars` | Circular & rules CRUD |
| Content CMS | `/admin/notices` | Ticker notice CRUD & active toggle |
| Content CMS | `/admin/gallery` | Gallery photo management |
| Content CMS | `/admin/gallery/categories` | Photo category tab CRUD |
| Content CMS | `/admin/store` | Stationery items & orders management |
| Content CMS | `/admin/pages` | Visual block-based CMS page builder |
| System | `/admin/settings` | General profile, notifications, security flags, branding live preview, and **hardcoded** `SYSTEM_LOGS` tab |
| System | `/admin/popup` | Homepage promotional popup configurator |
| Chatbot | `/admin/bot-rules` | Two-tab chatbot admin: keyword override rules + AI personality & school facts |

> **Auth note:** `AdminLayout` does not perform an explicit client-side role redirect — access protection relies on backend JWT/RBAC responses (where `401` redirects to `/login` via `src/lib/api.ts`).

### 3. Teacher Portal — `src/app/teacher/` (1 Page Implemented)

- `/teacher` — Uses `TeacherSidebar.tsx`. Fetches `studentService.getAll()`, though attendance/grade charts use static sample arrays and `"Mark Attendance"` is a simulated `alert()`. Header in `teacher/layout.tsx` displays hardcoded `"Dr. S.K. Singh / Class 10-A Mentor"`.
- **Sidebar links without corresponding pages yet:** `/teacher/attendance`, `/teacher/students`, `/teacher/schedule`, `/teacher/results`, `/teacher/analytics`, `/teacher/notice`.

### 4. Student Portal — `src/app/student/` (3 Pages Implemented)

- `/student` — Uses `StudentSidebar.tsx`. Calls `feeService.getForStudent(userData.id)` *(bug: passes `User.id` instead of `Student.id`)* and `circularService.getAll()`. Greeting (`"Welcome back, Abhishek"`), attendance (`94%`), rank (`12th`), and homework list are hardcoded placeholders.
- `/student/results` — Calls `resultService.getMy()`, renders term tabs, grade breakdown, and browser print button (`window.print()`). *(Currently affected by backend `req.user.id` vs `req.user.userId` bug in `GET /api/results/my`.)*
- `/student/stationery` — Student view of stationery store.
- **Sidebar links without corresponding pages yet:** `/student/attendance`, `/student/homework`, `/student/fees`, `/student/receipts`, `/student/profile`, `/student/notices`.

### 5. Standalone Routes (4 Pages)

| Route | Purpose |
| :--- | :--- |
| `/login` | Role selector (`student`, `teacher`, `guest`, or `admin` via `?role=admin`), credentials form, Google OAuth redirect, and OAuth `?token=&role=` callback handler |
| `/signup` | Guest signup (`POST /api/auth/register-guest`) + Google signup *(references `/images/school-img2.jpeg`, which is missing from `frontend/public/images/`)* |
| `/apply-teacher` | Public teacher recruitment application form (`POST /api/teacher-application`) |
| `/dashboard` | Legacy/guest landing page (guest welcome cards + admin quick links; links to nonexistent `/admin/finance` instead of `/admin/fees`) |

## Key Shared Components & Context

- **`src/lib/api.ts`** — Central Axios instance targeting `NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'`, attaching raw `localStorage.getItem('token')` to `Authorization`. Exports 27 service objects (`authService`, `publicDataService`, `boardTopperService`, `studentService`, `teacherService`, `attendanceService`, `resultService`, `feeService`, `feeStructureService`, `circularService`, `admissionService`, `photoService`, `stationeryService`, `orderService`, `calendarService`, `analyticsService`, `teacherApplicationService`, `noticeService`, `pageService`, `popupService`, `chatService`, `botRuleService`, `chatbotSettingsService`, `systemSettingsService`, `admissionSettingsService`, `siteContentService`, `galleryCategoryService`).
- **`src/context/SiteSettingsContext.tsx`** — Fetches `/api/system-settings` on mount with safe defaults (note: defaults say Deoria, while backend `SystemSetting` defaults say Kannauj).
- **`src/components/ChatWidget.tsx`** — Floating assistant widget wired to `POST /api/chat`.
- **`src/components/HomePopup.tsx`** — Fetches `/api/settings/popup` and displays promotional modal.
- **`src/components/NoticeBar.tsx` / `NoticeTicker.tsx`** — Live scrolling notice ticker.
- **`src/components/blocks/`** — `HeroBlock.tsx`, `FeaturesBlock.tsx`, `ContentBlock.tsx`.
- **Sidebars:** `AdminSidebar.tsx`, `TeacherSidebar.tsx`, `StudentSidebar.tsx` — Note all three call NextAuth `signOut({ callbackUrl: "https://skpsps.in", redirect: true })` on logout (hardcoded production URL).
