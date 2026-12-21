# Architecture Overview

This document explains how the **SKP Sainik Public School** platform is organized, how its three applications communicate, how authentication and data persistence work, and how third-party services integrate into the runtime.

## Repository Layout

```text
SKP SPS WEb/
├── backend/                     # Express 5 REST API + Prisma 6 + Neon PostgreSQL
│   ├── server.js                # Main entry point (2,216 lines, 104 direct routes)
│   ├── db.js                    # PrismaClient configured with @prisma/adapter-neon + WebSocket
│   ├── middleware/
│   │   ├── auth.js              # Standalone JWT middleware (used only by unmounted routes/student.js)
│   │   └── roleAuth.js          # requireRole(...roles) RBAC guard
│   ├── routes/
│   │   ├── chat.js              # Hybrid AI chatbot (BotRule + intent + context + Groq LLM)
│   │   ├── botRule.js           # CRUD for chatbot keyword override rules
│   │   ├── chatbotSettings.js   # Singleton school facts & AI personality settings
│   │   ├── systemSettings.js    # Singleton org, notification, security & branding settings
│   │   └── student.js           # Unmounted legacy route file
│   ├── utils/
│   │   ├── contextManager.js    # Pulls public + personal live DB context for AI prompts
│   │   ├── intentMatcher.js     # English / Hindi / Hinglish regex intent detector
│   │   └── mailer.js            # Nodemailer Gmail App Password alerts (fire-and-forget)
│   ├── prisma/
│   │   ├── schema.prisma        # Active 24-model PostgreSQL schema
│   │   └── migrations/          # 6 SQL migrations (early schema history)
│   ├── data/                    # Legacy JSON seed/storage files (pre-Postgres)
│   ├── uploads/                 # Static upload directory (legacy disk uploads; avatars now base64 in DB)
│   ├── scripts/addAdmin.js      # Bootstrap script (uses raw PrismaClient)
│   ├── create-admin.js          # Alternate admin bootstrap script (uses raw PrismaClient)
│   ├── scratch/                 # Dev utilities (check-data, seedBotRules, testGroq)
│   └── test-*.js                # Ad-hoc API / Gemini diagnostic scripts
│
├── frontend/                    # Next.js 16.2 primary portal (skpsps.in)
│   ├── next.config.ts           # Allowed remote image hosts (gstatic, unsplash, *.onrender.com)
│   ├── public/images/           # about-bg.jpg, bot-icon.png, logo.png, school-img3.jpeg
│   └── src/
│       ├── app/
│       │   ├── (public)/        # 16 public pages + shared layout (Navbar, NoticeBar, Popup, ChatWidget)
│       │   ├── admin/           # 20 admin console pages + AdminSidebar layout
│       │   ├── teacher/         # 1 teacher dashboard page + TeacherSidebar layout
│       │   ├── student/         # 3 student pages + StudentSidebar layout
│       │   ├── apply-teacher/   # Public faculty recruitment form
│       │   ├── dashboard/       # Legacy/guest portal landing page
│       │   ├── login/           # Multi-role login (credentials + Google OAuth redirect)
│       │   └── signup/          # Guest registration (credentials + Google OAuth)
│       ├── components/          # Sidebars, Navbar, Hero, HomePopup, NoticeBar, ChatWidget, CMS blocks
│       ├── context/             # SiteSettingsContext (loads /api/system-settings with fallback defaults)
│       └── lib/                 # Axios API client (api.ts) + cn() helper (utils.ts)
│
├── student-fee-app/             # Next.js 16.2 standalone staff suite ("SKP School Suite")
│   ├── next.config.ts           # Turbopack root configuration
│   ├── app/
│   │   ├── login/               # Admin login screen
│   │   └── dashboard/           # 18 route files covering 15 operational views + 2 fee redirects
│   ├── components/Sidebar.tsx   # Collapsible dark-navy sidebar navigation
│   └── lib/                     # Axios API client (suite_token) + helpers/constants (utils.ts)
│
├── docs/                        # Comprehensive technical documentation (this folder)
├── export-vidyaone-students.ps1 # PowerShell script to export legacy VIDYAOne SQL LocalDB data to CSV
├── database_schema.sql          # Early legacy SQL schema draft (8 tables; superseded by Prisma)
├── package.json                 # Root manifest (only lists next-auth ^4.24.13)
├── README.md                    # Repository front door
├── scl logo.png                 # Root school emblem asset
├── school img1.jpeg             # Root campus photo asset
├── school img2.jpeg             # Root campus photo asset
└── VIDYAOne/                    # Gitignored legacy desktop school management software
```

## High-Level System Topology

```mermaid
flowchart LR
    subgraph Clients["Client Applications (Next.js 16 / React 19)"]
        PUB["frontend/ — Public Site\n(skpsps.in, Port 3000)"]
        PORTAL["frontend/ — Role Portals\n(/admin, /teacher, /student)"]
        SUITE["student-fee-app/ — SKP Suite\n(Port 3001 in local dev)"]
    end

    subgraph Backend["backend/ — Express 5 API (Port 5000)"]
        API["server.js + Mounted Routers\n(113 REST Endpoints)"]
        AUTH["JWT + Passport Google OAuth 2.0\n+ requireRole() RBAC"]
        BOT["Hybrid Chatbot Pipeline\n(BotRule -> Intent -> Context -> Groq)"]
        MAIL["Nodemailer Mailer\n(Fire-and-forget SMTP)"]
    end

    subgraph Data["Persistence & Legacy"]
        DB[("Neon PostgreSQL\n24 Prisma Models\nvia WebSocket Adapter")]
        V1["VIDYAOne Desktop\n(SQL Server LocalDB)"]
        PS["export-vidyaone-students.ps1"]
    end

    subgraph External["External Services"]
        GROQ["Groq API\n(llama-3.1-8b-instant)"]
        GOOG["Google OAuth 2.0"]
        GMAIL["Gmail SMTP\n(App Password)"]
    end

    PUB -->|"HTTPS / JSON"| API
    PORTAL -->|"HTTPS / JWT"| API
    SUITE -->|"HTTPS / Bearer JWT"| API
    API --- AUTH
    API --- BOT
    API --- MAIL
    API -->|"Prisma + @prisma/adapter-neon (WSS:443)"| DB
    BOT -->|"Chat Completions"| GROQ
    AUTH -->|"OAuth2 / ID Token"| GOOG
    MAIL -->|"SMTP"| GMAIL
    V1 -->|"SqlClient"| PS
    PS -.->|"CSV Upload"| SUITE
```

## Why There Are Two Frontend Apps

Both `frontend/` and `student-fee-app/` connect to the **exact same `backend/` REST API and PostgreSQL database**:

- **`frontend/`** is the unified public-facing school website (`skpsps.in`) plus the built-in CMS, `/admin` control center, `/teacher` hub, and `/student` portal. It uses Tailwind CSS v4, Radix UI / shadcn primitives, Framer Motion, Chart.js, and Recharts.
- **`student-fee-app/`** ("SKP School Suite") is a dedicated, back-office administrative interface built with custom CSS, focused on daily fee collection, student management, attendance, exam marks, VIDYAOne CSV import, and browser-printable documents (`@media print`). Several planned sections (`transport`, `inventory`, `certificates`, `settings`) are currently UI-only prototypes — see [SKP School Suite](student-fee-app.md) for the exact status matrix.

## Authentication & Authorization Flow

The backend supports **three login paths**, all of which converge on a **7-day HS256 JWT** signed with `process.env.JWT_SECRET` carrying payload `{ userId, role }`:

1. **Email & Password Login (`POST /api/auth/login`)** — Validates bcrypt hash (`bcryptjs`), optionally enforces requested `role`, returns `{ success, token, user }`.
2. **Guest Registration (`POST /api/auth/register-guest`)** — Creates a `role: "guest"` account (or logs in an existing guest with the same email) and issues a JWT. Blocks emails belonging to non-guest roles.
3. **Google OAuth 2.0** — Two implementations exist:
   - **Redirect flow (`GET /api/auth/google` → `GET /api/auth/google/callback`)**: Uses `passport-google-oauth20` with `express-session`. Links existing account by email or creates a new `guest` user, then redirects to `${FRONTEND_URL}/login?token=<jwt>&role=<role>`.
   - **Token flow (`POST /api/auth/google`)**: Verifies a Google `idToken` via `google-auth-library` (`verifyIdToken`). Falls back to a demo guest payload when `GOOGLE_CLIENT_ID` is not set.

```mermaid
sequenceDiagram
    participant U as Browser
    participant FE as frontend / student-fee-app
    participant BE as Express API (server.js)
    participant G as Google OAuth
    participant DB as PostgreSQL (Prisma)

    U->>FE: Submit Email/Password or Click Google Login
    alt Credentials Login
        FE->>BE: POST /api/auth/login { email, password, role? }
        BE->>DB: user.findUnique({ email })
        BE->>BE: bcrypt.compare() + jwt.sign({ userId, role }, 7d)
        BE-->>FE: { success: true, token, user }
        FE->>FE: Store token in localStorage ("token" or "suite_token")
    else Google OAuth Redirect Flow
        FE->>BE: Redirect GET /api/auth/google?role=...
        BE->>G: OAuth Consent Screen
        G-->>BE: GET /api/auth/google/callback
        BE->>DB: Find/link or create User (role: "guest")
        BE-->>FE: 302 Redirect /login?token=<jwt>&role=<role>
        FE->>BE: GET /api/auth/me (with token)
        BE-->>FE: { success: true, user }
    end
```

### Token Key & Header Differences Between Frontends

| App | `localStorage` Key | Authorization Header Sent | On HTTP 401 |
| :--- | :--- | :--- | :--- |
| `frontend/` | `token`, `user` | Raw token (`Authorization: <jwt>`) | Clears `token`, redirects to `/login` |
| `student-fee-app/` | `suite_token`, `suite_user` | Bearer scheme (`Authorization: Bearer <jwt>`) | Clears `suite_token` & `suite_user`, redirects to `/login` |

Both work with the backend because the inline `auth` middleware in `server.js`, `botRule.js`, `chatbotSettings.js`, and `systemSettings.js` strips `Bearer ` if present and accepts raw tokens otherwise.

### Roles & Enforcement

Four roles exist in `User.role`: `admin`, `teacher`, `student`, and `guest`. Authorization is enforced by `backend/middleware/roleAuth.js`:

```js
requireRole('admin')
requireRole('admin', 'teacher')
```

> **Note:** Several endpoints and pages have important auth gaps (e.g., `POST /api/fees/pay/:id` is public, `GET /api/students` and `GET /api/fees` only check `auth` without `requireRole`, and `GET /api/results/my` has a JWT claim key bug). See [Known Issues & Roadmap](known-issues-and-roadmap.md) for the complete list.

## Database Transport Architecture (Neon WebSocket Adapter)

Instead of connecting over raw PostgreSQL TCP ports (`5432`/`6543`), [`backend/db.js`](../backend/db.js) configures Prisma with `@prisma/adapter-neon` and the `ws` WebSocket implementation (`neonConfig.useSecureWebSocket = true`). This routes database traffic over **HTTPS/WSS port 443**, explicitly bypassing ISP blocks on ports `5432`/`6543` in local development networks while working seamlessly with Neon Serverless Postgres in production.

On server startup, `db.js` executes an asynchronous warm-up `SELECT 1` probe to wake serverless compute and log connection health.

## File & Media Storage Strategy

- **User Avatars (`POST /api/auth/upload-avatar`)**: Uses `multer.memoryStorage()` (5 MB limit, `jpeg|jpg|png|webp`). Converts the binary buffer into a `data:<mime>;base64,...` Data URI and persists it directly in `User.profilePic` in PostgreSQL to survive ephemeral cloud container disks (e.g., Render).
- **Board Topper / Student / Teacher / Popup Images**: Accepted as URLs or base64 strings directly inside JSON payloads (`express.json({ limit: '50mb' })`).
- **CSV Bulk Import (`POST /api/import/students`)**: Uses `multer.memoryStorage()` (10 MB limit) and parses synchronously via `csv-parse/sync`.
- **Legacy Disk Directory (`backend/uploads/`)**: Still created and statically served at `/uploads` for backward compatibility with older avatar filenames.

## Request Processing & Error Handling

1. Global middleware order in `backend/server.js`:
   - `cors()` (unrestricted default origins)
   - `express.json({ limit: '50mb' })` & `express.urlencoded({ limit: '50mb', extended: true })`
   - `express.static('/uploads')`
   - `express-session` + `passport.initialize()` + `passport.session()`
2. Mounted routers: `/api/chat`, `/api/bot-rules`, `/api/chatbot-settings`, `/api/system-settings`
3. Direct route handlers (lines 116–2022)
4. Global error-handling middleware (lines 2030–2050) — detects DB reachability errors (`P1001`, `P1002`, `ECONNREFUSED`, `ENOTFOUND`, `"Can't reach database"`) and returns `503` with `code: 'DB_UNAVAILABLE'` ("Database is currently waking up. Please try again in 30 seconds.")
5. Bulk import routes (`/api/import/students`, `/api/import/template`) — **registered after the error handler** (see [Known Issues](known-issues-and-roadmap.md)).

## Dynamic Content & Settings Architecture

Three independent singleton/key-value mechanisms drive dynamic school configuration in `frontend/`:

1. **`SystemSetting` (id=1)** via `/api/system-settings` — Loaded globally by `SiteSettingsContext` inside `frontend/src/app/(public)/layout.tsx` for school name, contact info, address, affiliation, tagline, and colors.
2. **`SiteContent` (key/value pairs)** via `/api/site-content` — Sectioned text snippets (`homepage`, `about`, `contact`) editable at `/admin/content`.
3. **`Page` (JSON block arrays)** via `/api/pages` — Block-based CMS pages rendered at `frontend/src/app/(public)/[slug]/page.tsx` using `HeroBlock`, `FeaturesBlock`, and `ContentBlock`.
4. **`PopupSetting` (id=1)** via `/api/settings/popup` — Controls the homepage modal overlay (`HomePopup.tsx`).
5. **`AdmissionSetting` (id=1)** via `/api/admissions/settings` — Controls whether admissions are open/closed, banner text, deadline text, and per-class seat quotas.
