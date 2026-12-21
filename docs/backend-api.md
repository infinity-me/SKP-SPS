# Backend API Reference

The backend lives in [`backend/`](../backend) and runs on **Express 5.2.1** (default port `5000`). It exposes **113 active REST endpoints**: **104** defined directly in [`server.js`](../backend/server.js) and **9** across 4 mounted routers.

## Conventions & Middleware

- **Base URL:** `http://localhost:5000/api` (override via `PORT` in backend `.env`).
- **Authentication:** `Authorization: Bearer <jwt>` **or** raw `Authorization: <jwt>`. Tokens expire after `7d` and encode `{ userId, role }`.
- **RBAC Guard (`requireRole`):** Returns `401` if unauthenticated, `403` if `req.user.role` is not allowed.
- **Body Limits:** `50mb` for both JSON and URL-encoded bodies (needed for base64 image payloads).
- **Static Files:** `GET /uploads/*` serves legacy files from `backend/uploads/`.
- **Error Responses:** Mix of `{ success: false, message }` and `{ error }`. Uncaught DB connectivity failures return `503` with `{ error: "...", code: "DB_UNAVAILABLE" }`.
- **CORS:** Default `cors()` allows all origins.

### Auth Legend

- **Public** — No JWT required
- **Auth** — Valid JWT required (any role)
- **Admin/Teacher** — Valid JWT with role `admin` or `teacher`
- **Admin** — Valid JWT with role `admin`

---

## 1. Authentication & Profile

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Login with `{ email, password, role? }`. Rejects if `role` mismatches or account has no password (Google-only). Returns `{ success, token, user }`. |
| `POST` | `/api/auth/google` | Public | Verify Google `{ idToken, role? }` via `google-auth-library`. Links existing email or creates `guest` user. **Demo fallback** if `GOOGLE_CLIENT_ID` is unset. |
| `GET` | `/api/auth/google` | Public | Starts Passport Google OAuth 2.0 redirect flow (optional `?role=` stored in base64 `state`). |
| `GET` | `/api/auth/google/callback` | Public | OAuth callback; redirects to `${FRONTEND_URL}/login?token=<jwt>&role=<user.role>`. |
| `POST` | `/api/auth/register-guest` | Public | Registers a `guest` account `{ name, email, password? }`. If email exists as `guest`, issues a JWT directly; if non-guest, returns `400`. |
| `GET` | `/api/auth/verify-id` | Public | Checks whether `?role=student\|teacher&id=<admissionNo\|staffId>` exists; returns `{ success, exists, email }`. |
| `GET` | `/api/auth/me` | Auth | Returns logged-in `user` with `studentProfile` (incl. `fees` sorted by `dueDate desc`) and `teacherProfile`. |
| `PUT` | `/api/auth/profile` | Auth | Updates `{ name, phone, profilePic, achievements }` for logged-in user and linked student/teacher profile. |
| `POST` | `/api/auth/upload-avatar` | Auth | Multipart field `avatar` (max 5 MB, `jpeg\|jpg\|png\|webp`). Stores base64 Data URI in `User.profilePic`. |

## 2. Public Aggregate & Showcase Endpoints

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/public/teachers` | Public | Lists teachers (`id`, `name`, `designation`, `qualification`, `profilePic`). |
| `GET` | `/api/public/toppers` | Public | Legacy student-based toppers (`Student.isTopper = true`). |
| `GET` | `/api/board-toppers` | Public | Dedicated `BoardTopper` list ordered by `year desc`, `percentage desc`. |
| `GET` | `/api/public/rules` | Public | Returns `Circular` rows where `category = 'Rules'`. |
| `GET` | `/api/public/stats` | Public | Returns `{ students, teachers }` counts. |
| `GET` | `/api/public/notices` | Public | Latest 5 `Circular` rows excluding `category = 'Rules'`. |
| `GET` | `/api/public/events/upcoming` | Public | Next 3 upcoming `CalendarEvent` rows (`date >= now`). |
| `GET` | `/api/public/photos/recent` | Public | Latest 6 `Photo` rows. |
| `GET` | `/api/health` | Public | Runs `SELECT 1`; returns `200 { status: 'ok', db: 'connected' }` or `503`. |
| `GET` | `/api/init` | Public | Seeds default admin (`admin@school.com`) **only** when `User` table is empty. |

## 3. Students & Teachers

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/students` | Auth\* | Lists all students with linked `user`. |
| `POST` | `/api/students` | Admin | Creates `User` (`student_<admissionNo>@skpschool.com`, default pwd hashed) + `Student` profile. |
| `PUT` | `/api/students/:id` | Admin | Updates `Student` profile and optionally linked `User.name`/`phone`. |
| `DELETE` | `/api/students/:id` | Admin | Transactional cascade delete: `Result` → `Attendance` → `Fee` → `Student` → `User`. |
| `GET` | `/api/teachers` | Auth\* | Lists all teachers with linked `user`. |
| `POST` | `/api/teachers` | Admin | Creates `User` (`email` or `teacher_<staffId>@skpschool.com`) + `Teacher` profile. Accepts `name` or `firstName`/`lastName`. |
| `PUT` | `/api/teachers/:id` | Admin | Updates `Teacher` and linked `User` (`name`, `phone`, `email`). |
| `DELETE` | `/api/teachers/:id` | Admin | Transactional delete of `Teacher` and linked `User`. |

## 4. Board Toppers (Admin)

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/board-toppers` | Admin/Teacher | Lists all `BoardTopper` entries. |
| `POST` | `/api/admin/board-toppers` | Admin | Requires `name`, `boardClass`, `year`, `percentage`; optional `rank`, `marks`, `photo`. |
| `PUT` | `/api/admin/board-toppers/:id` | Admin | Updates a `BoardTopper`. |
| `DELETE` | `/api/admin/board-toppers/:id` | Admin | Deletes a `BoardTopper`. |

## 5. Fees & Fee Structure

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/fees` | Auth\* | Lists fees (optional `?studentId=`) with nested `student.user`, sorted by `dueDate desc`. |
| `POST` | `/api/fees` | Admin | Creates a `Fee` row from request body. |
| `PUT` | `/api/fees/:id` | Admin | Updates a `Fee` row. |
| `DELETE` | `/api/fees/:id` | Admin | Deletes a `Fee` row. |
| `GET` | `/api/fee-structure` | Public | Lists class-wise `FeeStructure` items ordered by `className asc`. |
| `POST` | `/api/fee-structure` | Admin | Creates `{ className, feeType, amount, description }`. |
| `PUT` | `/api/fee-structure/:id` | Admin | Updates a `FeeStructure` item. |
| `DELETE` | `/api/fee-structure/:id` | Admin | Deletes a `FeeStructure` item. |
| `GET` | `/api/fees/lookup/:admissionNo` | Public | Looks up student + `pending` fees by `admissionNo` for public payment portal. |
| `POST` | `/api/fees/pay/:id` | Public\* | **Mock payment** — marks fee `status = 'paid'` without payment gateway verification. |
| `POST` | `/api/fees/generate` | Admin | Bulk creates monthly `pending` fees for all students matching `FeeStructure.className`, skipping duplicate `${feeType} (${month} ${year})`. Due date = 10th of next month. |

## 6. Attendance & Exam Results

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/attendance` | Admin/Teacher | Filter by `?studentId=` and/or `?date=YYYY-MM-DD`. |
| `POST` | `/api/attendance` | Admin/Teacher | Requires `{ studentId, date, status }` (optional `period`). |
| `POST` | `/api/attendance/bulk` | Admin/Teacher | Accepts `{ records: [{ studentId, date, status, period? }] }`; uses `createMany({ skipDuplicates: true })`. |
| `PUT` | `/api/attendance/:id` | Admin/Teacher | Updates `{ status, period }`. |
| `DELETE` | `/api/attendance/:id` | Admin/Teacher | Deletes an attendance record. |
| `GET` | `/api/results/my` | Auth | Returns logged-in student's own results. *(Bug: queries `req.user.id` instead of `req.user.userId`!)* |
| `GET` | `/api/results` | Admin/Teacher | Filter by `?studentId=` and/or `?term=`. |
| `POST` | `/api/results` | Admin/Teacher | Requires `{ studentId, subject, marks, total, term }`. |
| `PUT` | `/api/results/:id` | Admin/Teacher | Updates `{ subject, marks, total, term }`. |
| `DELETE` | `/api/results/:id` | Admin/Teacher | Deletes a result row. |

## 7. Admissions & Teacher Applications

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/admission` | Public | Submits admission inquiry (requires `firstName`, `lastName`, `phone`, `email`, `classApplied`). Fires `sendAdmissionAlert()`. |
| `GET` | `/api/admission` | Admin | Lists applications (optional `?status=`), returns `{ success, data, total }`. |
| `PUT` | `/api/admission/:id` | Admin | Updates `{ status, adminNotes }`. |
| `DELETE` | `/api/admission/:id` | Admin | Deletes application. |
| `GET` | `/api/admissions/settings` | Public | Returns singleton `AdmissionSetting` (auto-creates defaults). |
| `PUT` | `/api/admissions/settings` | Admin | Upserts `{ isOpen, bannerText, lastDateText, seats }`. |
| `PATCH` | `/api/admissions/settings/toggle` | Admin | Flips `isOpen` boolean. |
| `POST` | `/api/teacher-application` | Public | Submits teacher job application. Fires `sendTeacherApplicationAlert()`. |
| `GET` | `/api/teacher-application` | Auth\* | Lists all teacher applications newest first. |
| `PUT` | `/api/teacher-application/:id` | Admin | Updates `{ status }`. |

## 8. Communications & Calendar

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/circulars` | Public | Lists all circulars. |
| `POST` | `/api/circulars` | Admin | Creates a circular. |
| `PUT` | `/api/circulars/:id` | Admin | Updates a circular. |
| `DELETE` | `/api/circulars/:id` | Admin | Deletes a circular. |
| `GET` | `/api/notices` | Public | Lists active notices (`isActive = true`). |
| `GET` | `/api/notices/all` | Admin | Lists all notices (active + inactive). |
| `POST` | `/api/notices` | Admin | Creates a notice. |
| `PUT` | `/api/notices/:id` | Admin | Updates/toggles a notice. |
| `DELETE` | `/api/notices/:id` | Admin | Deletes a notice. |
| `GET` | `/api/calendar` | Public | Lists calendar events ordered by `date asc`. |
| `POST` | `/api/calendar` | Admin | Creates a calendar event (converts `date` to `Date`). |
| `PUT` | `/api/calendar/:id` | Admin | Updates a calendar event. |
| `DELETE` | `/api/calendar/:id` | Admin | Deletes a calendar event. |

## 9. Gallery, Store & Orders

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/photos` | Public | Lists all gallery photos. |
| `POST` | `/api/photos` | Admin | Creates a gallery photo entry. |
| `DELETE` | `/api/photos/:id` | Admin | Deletes a photo. |
| `GET` | `/api/gallery/categories` | Public | Lists categories (auto-seeds 6 defaults if empty). |
| `POST` | `/api/gallery/categories` | Admin | Creates category with auto-generated slug & next order. Returns `400` on duplicate (`P2002`). |
| `PUT` | `/api/gallery/categories/:id` | Admin | Renames/reorders category. |
| `DELETE` | `/api/gallery/categories/:id` | Admin | Protects `all` slug; moves existing photos in deleted category to `'Uncategorized'`. |
| `GET` | `/api/stationery` | Public | Lists store items. |
| `POST` | `/api/stationery` | Admin | Creates store item. |
| `PUT` | `/api/stationery/:id` | Admin | Updates store item. |
| `DELETE` | `/api/stationery/:id` | Admin | Deletes store item. |
| `GET` | `/api/orders` | Admin | Lists all store orders. |
| `POST` | `/api/orders` | Public | Places a new order (`status: "pending"`). |
| `PUT` | `/api/orders/:id` | Admin | Updates order status/fields. |

## 10. CMS, Popup, Analytics & System Settings

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/pages` | Public | Lists CMS pages ordered by `lastModified desc`. |
| `GET` | `/api/pages/:id` | Public | Gets page by numeric ID (`404` if missing). |
| `GET` | `/api/pages/slug/:slug` | Public | Gets page by URL slug (`404` if missing). |
| `POST` | `/api/pages` | Admin | Creates CMS page. |
| `PUT` | `/api/pages/:id` | Admin | Updates CMS page (`title`, `slug`, `status`, `blocks`). |
| `DELETE` | `/api/pages/:id` | Admin | Deletes CMS page. |
| `GET` | `/api/site-content` | Public | Returns `{ success, data, map }` (auto-seeds 12 default keys if empty). |
| `GET` | `/api/site-content/:section` | Public | Filters by `section` (`homepage`/`about`/`contact`). |
| `PUT` | `/api/site-content/:key` | Admin | Upserts a single content key `{ value, section? }`. |
| `PATCH` | `/api/site-content` | Admin | Bulk upserts `{ key: value, ... }`. |
| `GET` | `/api/settings/popup` | Public | Returns singleton `PopupSetting` (auto-creates if missing). |
| `PUT` | `/api/settings/popup` | Admin | Upserts `{ isActive, title, subtitle, buttonText, buttonLink, images }`. |
| `GET` | `/api/system-settings` | Public | Returns singleton `SystemSetting` (or in-memory defaults). (`routes/systemSettings.js`) |
| `PUT` | `/api/system-settings` | Admin | Upserts full `SystemSetting` configuration. (`routes/systemSettings.js`) |
| `GET` | `/api/analytics` | Admin | Returns `{ studentCount, teacherCount, totalRevenue, pendingFees, recentAdmissions }`. |

## 11. Hybrid AI Chatbot (`routes/chat.js`, `botRule.js`, `chatbotSettings.js`)

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/chat` | Optional Auth | Accepts `{ message, history }`. Uses JWT if provided to include personal student/teacher context. Returns `{ success, reply }`. |
| `GET` | `/api/bot-rules` | Public | Lists all `BotRule` entries newest first. |
| `POST` | `/api/bot-rules` | Admin | Creates `{ trigger, response, category, language }`. |
| `PUT` | `/api/bot-rules/:id` | Admin | Updates rule including `isActive` toggle. |
| `DELETE` | `/api/bot-rules/:id` | Admin | Deletes rule. |
| `GET` | `/api/chatbot-settings` | Public | Returns singleton `ChatbotSetting` (or in-memory defaults). |
| `PUT` | `/api/chatbot-settings` | Admin | Upserts school facts, `botPersonality`, and `customSystemNote`. |

## 12. Bulk CSV Import

| Method | Path | Auth | Description / Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/import/students` | Admin | Multipart field `file` (max 10 MB CSV). Parses via `csv-parse/sync`, strips UTF-8 BOM, resolves aliases via `COL_MAP`, normalizes classes via `mapClass`, skips duplicate `admissionNo`, creates user + student. *(Note: currently passes fields not present on `Student` schema — see [VIDYAOne Migration](vidyaone-migration.md) & [Known Issues](known-issues-and-roadmap.md).)* |
| `GET` | `/api/import/template` | Auth | Downloads `student_import_template.csv` with sample rows. |

## 13. Unmounted Legacy Router

[`backend/routes/student.js`](../backend/routes/student.js) defines `POST /` and `GET /` using the standalone [`backend/middleware/auth.js`](../backend/middleware/auth.js), **but is never mounted in `server.js`**. All active student traffic uses the inline routes in `server.js`.

\* *Marked endpoints lack strict `requireRole('admin')` or authentication checks — see [Known Issues & Roadmap](known-issues-and-roadmap.md#security--authorization-gaps).*
