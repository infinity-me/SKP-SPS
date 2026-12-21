# SKP Sainik Public School — Web Platform & Management Suite

![SKP Sainik Public School Logo](scl%20logo.png)

Full-stack digital platform for **SKP Sainik Public School** (`skpsps.in`), Manihari, Salempur, Deoria, Uttar Pradesh — 274509.

This repository brings together the **official public website**, a **multi-role management portal** (`admin`, `teacher`, `student`, `guest`), a **standalone back-office staff suite** (`student-fee-app/`), a **centralized Express + Prisma + Neon PostgreSQL API**, a **hybrid Groq AI chatbot**, and a **VIDYAOne legacy data export script**.

> **SKP School OS 2.0 Transformation (In Progress):** Hosting is pivoting from legacy Render/Neon/Vercel to **Cloudflare Workers (`vinext` + `cf`, custom domain `skpsps.in`)** and **Supabase** — see **[`docs/plan/status.md`](docs/plan/status.md)** and **[`docs/decisions/0001-cloudflare-over-vercel.md`](docs/decisions/0001-cloudflare-over-vercel.md)**. External AI (Groq/Gemini) and mock payment settlement are removed in favor of deterministic `packages/school-bot` and manual bank-transfer verification.
>
> **Complete Documentation:** Start with **[`docs/README.md`](docs/README.md)** for deep technical guides covering architecture, all 113 API endpoints, all 24 Prisma models, both frontends, the chatbot pipeline, VIDYAOne migration, setup, and a source-verified technical audit.

---

## Applications in This Repository

| App / Tool | Path | Stack | Local URL | Role |
| :--- | :--- | :--- | :--- | :--- |
| **Backend API** | [`backend/`](backend) | Node.js, Express `5.2`, Prisma `6.19`, Neon PostgreSQL | `http://localhost:5000` | Centralized REST API (113 active endpoints), auth/RBAC, base64 avatar storage, email alerts, AI chatbot |
| **Main Web Portal** | [`frontend/`](frontend) | Next.js `16.2`, React `19.2`, Tailwind CSS `v4`, TypeScript `5` | `http://localhost:3000` | Official `skpsps.in` website (16 public routes), CMS, Admin console (20 pages), Teacher & Student portals |
| **SKP School Suite** | [`student-fee-app/`](student-fee-app) | Next.js `16.2`, React `19.2`, Custom CSS, TypeScript `5` | `http://localhost:3001`\* | Standalone staff dashboard (fees, students, staff, attendance, exams, CSV import, A4 printables) |
| **VIDYAOne Exporter** | [`export-vidyaone-students.ps1`](export-vidyaone-students.ps1) | PowerShell (`System.Data.SqlClient`) | — | Exports active student rows from legacy VIDYAOne SQL Server LocalDB to UTF-8 CSV |

\* Run `student-fee-app` with `npm run dev -- -p 3001` so it runs alongside `frontend/` on port `3000`.

---

## Technical Stack

- **Frontends:** Next.js 16 (App Router), React 19, TypeScript 5, Axios
  - `frontend/`: Tailwind CSS v4, Radix UI / shadcn, Framer Motion 12, Lucide Icons, Recharts 3, Chart.js 4, Zod 4
  - `student-fee-app/`: Custom CSS, Lucide Icons, Recharts 3, `date-fns`, `react-hot-toast`
- **Backend:** Node.js, Express 5.2, Prisma ORM 6.19, Multer 2 (memory storage), `csv-parse`, Nodemailer 8
- **Database:** PostgreSQL (**Neon Serverless Postgres**) connected via `@prisma/adapter-neon` over secure WebSockets (WSS port `443`)
- **Authentication:** 7-day JWT (`jsonwebtoken` + `bcryptjs`) & Google OAuth 2.0 (`passport-google-oauth20` + `google-auth-library`)
- **AI Assistant:** Hybrid pipeline — PostgreSQL `BotRule` overrides → bilingual English/Hindi/Hinglish intent matching → live DB context → **Groq API (`llama-3.1-8b-instant`)** *(note: `@google/generative-ai` remains installed only for legacy diagnostic scripts)*

---

## Documentation Hub

| Document | Contents |
| :--- | :--- |
| **[docs/README.md](docs/README.md)** | Documentation index & reading guide by role |
| **[docs/architecture.md](docs/architecture.md)** | Repository layout, Mermaid topology & auth diagrams, storage & CMS architecture |
| **[docs/backend-api.md](docs/backend-api.md)** | Full reference for all **113 active REST endpoints** + auth/RBAC rules |
| **[docs/database.md](docs/database.md)** | All **24 Prisma models**, ER diagram, Neon adapter, migrations vs. `db push`, legacy files |
| **[docs/frontend-portal.md](docs/frontend-portal.md)** | `frontend/` — all 44 routes (`(public)`, `admin`, `teacher`, `student`, standalone), components, CMS blocks |
| **[docs/student-fee-app.md](docs/student-fee-app.md)** | `student-fee-app/` — all 20 routes, API-backed vs. UI-only status matrix, printables, CSV wizard |
| **[docs/ai-chatbot.md](docs/ai-chatbot.md)** | Hybrid chatbot architecture, bilingual intents, live DB context, Groq config, admin UI |
| **[docs/vidyaone-migration.md](docs/vidyaone-migration.md)** | VIDYAOne LocalDB export script, CSV column aliases, class normalization, known quirks |
| **[docs/setup-and-deployment.md](docs/setup-and-deployment.md)** | Local setup, complete env variable reference (names only), bootstrapping, deployment notes |
| **[docs/known-issues-and-roadmap.md](docs/known-issues-and-roadmap.md)** | Source-verified bugs, security gaps, placeholder UI modules, inconsistencies & fix roadmap |

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** v18+ (v20+ recommended)
- **npm** v9+
- **PostgreSQL / Neon** database instance
- **Groq API key** *(optional unless testing the AI chatbot)*
- **Google OAuth 2.0 credentials** & **Gmail App Password** *(optional)*

### 1. Start the Backend (`backend/`, port `5000`)

```bash
cd backend
npm install
```

Create `backend/.env` (see [all environment variable names](docs/setup-and-deployment.md#complete-environment-variable-reference)):

```env
DATABASE_URL="postgresql://<user>:<password>@<host>/<db>?sslmode=require"
DIRECT_URL="postgresql://<user>:<password>@<host>/<db>?sslmode=require"
JWT_SECRET="<strong-random-secret>"
PORT=5000
FRONTEND_URL="http://localhost:3000"

# Optional integrations
GROQ_API_KEY="<your-groq-api-key>"
GOOGLE_CLIENT_ID="<your-google-client-id>"
GOOGLE_CLIENT_SECRET="<your-google-client-secret>"
GOOGLE_CALLBACK_URL="http://localhost:5000/api/auth/google/callback"
GMAIL_USER="<sender-gmail-address>"
GMAIL_APP_PASSWORD="<16-char-gmail-app-password>"
```

Generate Prisma client, push the schema *(use `db push` — see [docs/database.md](docs/database.md#migrations-vs-schema-push-history))*, and start the server:

```bash
npx prisma generate
npx prisma db push
npm run dev
```

Verify health at `http://localhost:5000/api/health`.

### 2. Start the Main Portal (`frontend/`, port `3000`)

```bash
cd ../frontend
npm install
```

Create `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api
```

```bash
npm run dev
```

Open **http://localhost:3000**.

### 3. Start SKP School Suite (`student-fee-app/`, port `3001`)

```bash
cd ../student-fee-app
npm install
```

Create `student-fee-app/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api
NEXT_PUBLIC_APP_NAME=SKP School Suite
NEXT_PUBLIC_APP_VERSION=1.0.0
```

```bash
npm run dev -- -p 3001
```

Open **http://localhost:3001**.

---

## Key Features Overview

- **Public School Website (`skpsps.in`)** — Homepage, About, Principal's Desk, Rules, Board Toppers Hall of Fame, Online Admissions (with seat matrix & open/closed toggle), Fee Structure, 3-step Online Fee Payment *(mock backend endpoint; Razorpay not yet wired)*, Notices/Circulars ticker, Calendar, Categorized Gallery, Stationery Store & Orders, Contact, and dynamic CMS pages (`/[slug]`).
- **Admin Control Center (`frontend/src/app/admin/`)** — 20 management pages for students, teachers, teacher applications, results, board toppers, fees & bulk monthly generation, admissions, website content, calendar, circulars, notices, gallery & categories, store, visual block page builder, startup popup, system settings, and chatbot rules/AI settings.
- **SKP School Suite (`student-fee-app/`)** — Dedicated back-office app for daily operations, including A4 browser-printable reports (`@media print`) and a 3-step VIDYAOne CSV import wizard.
  > *Note:* `transport`, `inventory`, `certificates`, and `settings` inside `student-fee-app` are currently UI-only prototypes (not persisted to PostgreSQL).
- **Hybrid AI School Assistant** — Floating chat widget answering in English, Hindi, and Hinglish using admin keyword rules, live DB notices/events/fee structure, optional personal student/teacher context, and Groq `llama-3.1-8b-instant`.
- **Teacher & Student Portals (`frontend/`)** — Entry dashboards and student results view (`/student/results`, `/student/stationery`); several sidebar links are scaffolded for future implementation.
- **Email Alerts** — Fire-and-forget Gmail notifications via Nodemailer for new admission inquiries and teacher job applications.
- **VIDYAOne Migration Tool** — PowerShell SQL LocalDB exporter (`export-vidyaone-students.ps1`) paired with `/api/import/students` CSV ingestion.

---

## Directory Overview

```text
├── backend/                    # Express 5 API, Prisma 6 schema, routes, utils, middleware
│   ├── prisma/                 # schema.prisma (24 models) + 6 early migrations
│   ├── routes/                 # chat, botRule, chatbotSettings, systemSettings (+ unused student.js)
│   ├── middleware/             # roleAuth.js + standalone auth.js
│   ├── utils/                  # contextManager.js, intentMatcher.js, mailer.js
│   ├── data/                   # Legacy pre-Postgres JSON files
│   ├── uploads/                # Legacy disk upload dir (avatars now base64 in Postgres)
│   └── server.js               # Main server entry point (104 direct routes)
├── frontend/                   # Main Next.js 16 portal (skpsps.in, 44 routes)
│   └── src/
│       ├── app/                # (public), admin, teacher, student, login, signup, apply-teacher, dashboard
│       ├── components/         # Sidebars, Navbar, NoticeBar, HomePopup, ChatWidget, CMS blocks
│       ├── context/            # SiteSettingsContext
│       └── lib/                # Axios API client & utils
├── student-fee-app/            # Standalone Next.js 16 back-office suite (20 routes)
│   ├── app/                    # login + dashboard (18 routes)
│   ├── components/             # Sidebar.tsx
│   └── lib/                    # Axios API client (suite_token) & helpers/constants
├── docs/                       # Full technical documentation suite (10 Markdown files)
├── export-vidyaone-students.ps1# Legacy VIDYAOne SQL LocalDB → CSV exporter
├── database_schema.sql         # Early legacy SQL draft (superseded by Prisma)
└── VIDYAOne/                   # Gitignored legacy desktop software directory
```

---

## Roles & Known Caveats

The platform defines four roles in `User.role`: **`admin`**, **`teacher`**, **`student`**, and **`guest`**.

Before exposing this repository to production traffic, review **[docs/known-issues-and-roadmap.md](docs/known-issues-and-roadmap.md)** — it documents real source-verified items that need attention (such as the mock unauthenticated fee-payment endpoint, `GET /api/results/my` claim key bug, CSV import Prisma field mismatches, `student-fee-app` field/URL mismatches, and hardening hardcoded defaults/CORS).

---

*Built for SKP Sainik Public School (`skpsps.in`).*
