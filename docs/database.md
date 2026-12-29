# Database & Schema Guide

The active database schema is defined in [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma) and targets **PostgreSQL** (deployed on **Neon Serverless Postgres**).

## Connection & Driver Configuration

[`backend/db.js`](../backend/db.js) uses Prisma's driver adapters preview feature (`previewFeatures = ["driverAdapters"]`) with `@prisma/adapter-neon` and `ws`:

- `neonConfig.webSocketConstructor = ws`
- `neonConfig.useSecureWebSocket = true`
- `new PrismaNeon({ connectionString: process.env.DATABASE_URL })`
- Logs `['error', 'warn']` in development, `['error']` otherwise.
- Runs an async `SELECT 1` warm-up check on module load.

The Prisma datasource declares both:
- `url = env("DATABASE_URL")` (pooled / runtime connection)
- `directUrl = env("DIRECT_URL")` (direct connection for migrations)

> **Warning:** Legacy Prisma bootstrap scripts (`backend/scripts/addAdmin.js`, `backend/scratch/seedBotRules.js`) are retired for SKP School OS 2.0 (`backend/create-admin.js` was removed in Phase 7 C1). Provision administrators explicitly via [`tools/bootstrap/provision-first-admin.mjs`](../tools/bootstrap/provision-first-admin.mjs) per [`docs/operations/admin-provisioning.md`](operations/admin-provisioning.md).

## Entity-Relationship Diagram (Core Academic Models)

```mermaid
erDiagram
    User ||--o| Student : "studentProfile"
    User ||--o| Teacher : "teacherProfile"
    Student ||--o{ Fee : "fees"
    Student ||--o{ Attendance : "attendance"
    Student ||--o{ Result : "results"

    User {
        int id PK
        string name
        string email UK
        string phone UK "nullable"
        string password "nullable (Google users)"
        string role "admin|teacher|student|guest"
        string googleId UK "nullable"
        string profilePic "nullable (URL or base64)"
        boolean isVerified
        string schoolId UK "nullable"
        datetime createdAt
    }

    Student {
        int id PK
        int userId FK, UK
        string admissionNo UK
        string class
        string section
        int rollNo "nullable"
        datetime dob "nullable"
        string address "nullable"
        string parentName "nullable"
        string phone "nullable"
        string photo "nullable (Text)"
        json achievements "nullable"
        boolean isTopper
        string topperYear "nullable"
        string topperPercent "nullable"
        string topperRank "nullable"
        string topperMarks "nullable"
        string topperClass "nullable"
    }

    Teacher {
        int id PK
        int userId FK, UK
        string staffId UK
        string designation
        string qualification
        string subject "nullable"
        string experience "nullable"
        string photo "nullable (Text)"
        json achievements "nullable"
    }

    Fee {
        int id PK
        int studentId FK
        float amount
        string type
        string status "paid|pending|partial"
        datetime dueDate
    }

    Attendance {
        int id PK
        int studentId FK
        datetime date
        string status "present|absent|late"
        int period "nullable"
    }

    Result {
        int id PK
        int studentId FK
        string subject
        int marks
        int total
        string term
    }
```

The remaining 18 models are standalone tables (no foreign-key relations in Prisma) covering fee templates, communications, admissions, gallery, store, calendar, CMS, AI chatbot, toppers, and singleton configuration records.

## Complete Model Reference (24 Models)

### Core Identity & Academics

| Model | Purpose | Key Fields & Constraints |
| :--- | :--- | :--- |
| **`User`** | Shared auth account for all roles | `email` (unique), `phone` (unique, optional), `googleId` (unique, optional), `schoolId` (unique, optional), `password` (optional), `role`, `profilePic`, `isVerified`, `createdAt` |
| **`Student`** | Student academic profile (1:1 with `User`) | `userId` (unique FK), `admissionNo` (unique), `class`, `section`, `rollNo`, `dob`, `address`, `parentName`, `phone`, `photo` (`@db.Text`), `achievements` (`Json`), legacy topper fields (`isTopper`, `topperYear`, `topperPercent`, `topperRank`, `topperMarks`, `topperClass`) |
| **`Teacher`** | Faculty profile (1:1 with `User`) | `userId` (unique FK), `staffId` (unique), `designation`, `qualification`, `subject`, `experience`, `photo` (`@db.Text`), `achievements` (`Json`) |
| **`Fee`** | Individual student fee line items | `studentId` (FK), `amount` (`Float`), `type` (e.g., `"Monthly Tuition (April 2026)"`), `status` (`paid`/`pending`/`partial`), `dueDate` |
| **`FeeStructure`** | Class-wise fee templates for bulk generation | `className`, `feeType`, `amount` (`Float`), `description`, `createdAt`, `updatedAt` |
| **`Attendance`** | Daily/period attendance rows | `studentId` (FK), `date`, `status` (`present`/`absent`/`late`), `period` (optional `Int`) |
| **`Result`** | Subject-wise exam marks | `studentId` (FK), `subject`, `marks` (`Int`), `total` (`Int`), `term` |

### Admissions, Recruitment & Recognition

| Model | Purpose | Key Fields & Constraints |
| :--- | :--- | :--- |
| **`Admission`** | Public student admission inquiries | Student fields (`firstName`, `lastName`, `dob`, `gender`, `classApplied`), Parent fields (`fatherName`, `motherName`, `occupation`, `annualIncome`), Contact (`phone`, `email`, `address`), History (`previousSchool`, `lastClass`, `reasonLeaving`, `achievements`), `status` (`pending`/`called`/`accepted`/`rejected`), `adminNotes`, timestamps |
| **`TeacherApplication`** | Public faculty job applications | `fullName`, `email`, `phone`, `subject`, `qualification`, `experience`, `resumeUrl`, `status` (`pending`/`reviewed`/`shortlisted`/`rejected`), `createdAt` |
| **`BoardTopper`** | Dedicated board exam toppers showcase | `name`, `boardClass`, `year`, `rank`, `marks`, `percentage`, `photo` (`@db.Text`), timestamps |

### Communications, Calendar & E-Commerce

| Model | Purpose | Key Fields & Constraints |
| :--- | :--- | :--- |
| **`Circular`** | Formal circulars & school rules (`category: 'Rules'`) | `title`, `category`, `date`, `description` |
| **`Notice`** | Ticker/announcement bar notices | `message`, `type` (`info`/`warning`/`success`/`urgent`), `isActive`, `createdAt` |
| **`CalendarEvent`** | School calendar events & holidays | `title`, `date`, `type` (`holiday`/`exam`/`event`/`academic`), `description`, `createdAt` |
| **`Photo`** | Gallery images | `url`, `caption`, `category`, `createdAt` |
| **`PhotoCategory`** | Managed gallery filter tabs | `name` (unique), `slug` (unique), `order` (`Int`), `createdAt` |
| **`Stationery`** | School store catalog items | `name`, `description`, `price` (`Float`), `stock` (`Int`), `category`, `imageUrl`, `createdAt` |
| **`Order`** | Store orders | `customerName`, `email`, `phone`, `items` (`Json`), `total` (`Float`), `status` (`pending`/`completed`/`cancelled`), `createdAt` |

### CMS, AI Chatbot & Singleton Configuration

| Model | Purpose | Key Fields & Constraints |
| :--- | :--- | :--- |
| **`Page`** | Dynamic block-based CMS pages | `title`, `slug` (unique), `status` (`Draft`/`Published`), `blocks` (`Json`), `lastModified`, `createdAt` |
| **`SiteContent`** | Key-value editable site copy | `key` (unique), `label`, `value` (`@db.Text`), `section` (`homepage`/`about`/`contact`), `updatedAt` |
| **`PopupSetting`** | Singleton (`id = 1`) homepage popup | `isActive`, `title`, `subtitle`, `buttonText`, `buttonLink`, `images` (`Json` array of base64/URLs), `updatedAt` |
| **`BotRule`** | Keyword-triggered chatbot overrides | `trigger` (comma-separated keywords), `response` (`@db.Text`), `category`, `language` (`Bilingual`), `isActive`, timestamps |
| **`ChatbotSetting`** | Singleton (`id = 1`) AI facts & prompt tone | `schoolFullName`, `founded`, `affiliation`, `principal`, `phone`, `email`, `admissionInfo`, `admissionPage`, `customSystemNote`, `botPersonality`, `updatedAt` |
| **`AdmissionSetting`** | Singleton (`id = 1`) admission toggle & seat matrix | `isOpen`, `bannerText`, `lastDateText`, `seats` (`Json` map class → seat count), `updatedAt` |
| **`SystemSetting`** | Singleton (`id = 1`) org, alert, security & theme config | General profile, notification toggles, security flags (`twoFactorAuth`, `ipWhitelisting`, `sessionTimeout`, `allowedIPs`), branding (`primaryColor`, `accentColor`, `logoUrl`, `faviconUrl`, `schoolTagline`), `updatedAt` |

## Migrations vs. Schema Push History

`backend/prisma/migrations/` contains **6 migration folders**:

1. `20260403120839_init`
2. `20260404143346_add_auth_fields`
3. `20260404144501_add_teacher_application`
4. `20260404155518_add_notice`
5. `20260407120112_add_gallery_store_calendar`
6. `20260407122724_add_pages_cms`

Subsequent models (`PopupSetting`, `BotRule`, `SystemSetting`, `ChatbotSetting`, `AdmissionSetting`, `SiteContent`, `PhotoCategory`, `BoardTopper`, `FeeStructure`, etc.) were applied directly via **`npx prisma db push`** rather than generating migration folders. When setting up a fresh database, use:

```bash
cd backend
npx prisma generate
npx prisma db push
```

Running `prisma migrate deploy` alone will **not** create the latest models.

## Automatic Seeding & Runtime Defaults

Several backend routes/startup hooks auto-seed idempotently when empty:

- **Board Toppers (`seedBoardToppers()` in `server.js`):** Runs automatically on every server start! Inserts 3 default Class X 2026 toppers if missing, and deduplicates rows sharing the same `name + year` (keeping the lowest `id`).
- **Site Content (`GET /api/site-content`):** Inserts 12 default keys (`DEFAULT_CONTENT`) on first read if table is empty.
- **Gallery Categories (`GET /api/gallery/categories`):** Inserts 6 defaults (`All`, `Events`, `Sports`, `Academic`, `Cultural`, `Infrastructure`) if table is empty.
- **Popup Settings (`GET /api/settings/popup`):** Creates singleton `id = 1` row if missing.
- **Admission Settings (`GET /api/admissions/settings`):** Creates singleton `id = 1` row with `DEFAULT_SEATS` (`Nursery`–`Class XII`) if missing.
- **Chatbot & System Settings:** Return in-memory `DEFAULTS` on `GET` without writing to DB until an admin saves via `PUT`.
- **Manual Initial Admin (`GET /api/init`):** Creates a single admin user only if the `User` table is completely empty. (Change credentials immediately; see [Known Issues](known-issues-and-roadmap.md).)

## Legacy Artifacts (Do Not Confuse with Active Schema)

- **[`database_schema.sql`](../database_schema.sql)** — Early 8-table SQL draft (includes `transactions` for Razorpay and `parent` role instead of `guest`). **Not used at runtime.**
- **[`backend/data/*.json`](../backend/data)** — Pre-database JSON files (`admissions.json`, `attendance.json`, `circulars.json`, `fees.json`, `results.json`, `students.json`, `users.json`). Most are empty arrays (`[]`, 2 bytes); `circulars.json`, `students.json`, and `users.json` hold early sample records. **Not read or written by the active server.**
