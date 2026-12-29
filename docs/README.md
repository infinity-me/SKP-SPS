# SKP Sainik Public School — Documentation Index

Welcome to the complete technical and functional documentation for the **SKP Sainik Public School** web platform (`skpsps.in`). Every detail in these docs is derived directly from the repository source code.

> **Active Transformation (SKP School OS 2.0):** See **[`plan/status.md`](plan/status.md)** for live progress, **[`decisions/0001-cloudflare-over-vercel.md`](decisions/0001-cloudflare-over-vercel.md)** for the Cloudflare Workers (`vinext`, `skpsps.in`) hosting decision replacing Vercel, and **[`plan/cutover.md`](plan/cutover.md)** for safety gates. External AI (Groq/Gemini) and mock fee settlement have already been removed in favor of deterministic `packages/school-bot` and manual bank-transfer verification.

## System at a Glance

This repository is a multi-app web platform consisting of **three runnable JavaScript/TypeScript applications**, a **legacy data migration script**, and an **archived desktop software folder** (`VIDYAOne/`, gitignored):

| Component | Path | Stack | Default Port | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Backend API** | [`backend/`](../backend) | Node.js, Express 5.2, Prisma 6.19, Neon PostgreSQL | `5000` | Centralized REST API (113 active endpoints), auth, file uploads, email alerts, hybrid AI chatbot |
| **Public & Multi-Role Portal** | [`frontend/`](../frontend) | Next.js 16.2, React 19, Tailwind CSS v4, TypeScript | `3000` | Official `skpsps.in` website, CMS, admin control center, teacher & student portals |
| **SKP School Suite** | [`student-fee-app/`](../student-fee-app) | Next.js 16.2, React 19, Custom CSS, TypeScript | `3001`\* | Standalone staff operations dashboard (fees, students, imports, printables, exams) |
| **Legacy Export Tool** | [`export-vidyaone-students.ps1`](../export-vidyaone-students.ps1) | PowerShell + `System.Data.SqlClient` | — | Extracts active student records from VIDYAOne SQL Server LocalDB to CSV |

\* `student-fee-app` uses `next dev` (default `3000`); `export-vidyaone-students.ps1` expects it on port `3001` alongside `frontend`. For administrator provisioning in SKP School OS 2.0, use [`tools/bootstrap/provision-first-admin.mjs`](../tools/bootstrap/provision-first-admin.mjs) and [`docs/operations/admin-provisioning.md`](operations/admin-provisioning.md).

## Reading Guide by Role

- **New Developer / Onboarding:** Start with [Architecture](architecture.md), then [Setup & Deployment](setup-and-deployment.md), then [Known Issues & Roadmap](known-issues-and-roadmap.md).
- **Backend Engineer:** Read [Backend API Reference](backend-api.md), [Database & Schema](database.md), and [AI Chatbot Pipeline](ai-chatbot.md).
- **Frontend Engineer:** Read [Main Web Portal (`frontend/`)](frontend-portal.md) and [SKP School Suite (`student-fee-app/`)](student-fee-app.md).
- **School Admin / Data Migration Operator:** Read [VIDYAOne Migration Guide](vidyaone-migration.md) and the module status tables in [Main Web Portal](frontend-portal.md) and [SKP School Suite](student-fee-app.md).
- **Project Evaluator / Reviewer:** Read [Architecture](architecture.md) for the high-level design, [Database](database.md) for data modeling, and [Known Issues & Roadmap](known-issues-and-roadmap.md) for an honest production-readiness audit.

## All Documentation Pages

1. **[Architecture Overview](architecture.md)** — Repository layout, three-app topology, Mermaid system and request-flow diagrams, authentication & RBAC architecture, storage strategy, and CMS architecture.
2. **[Backend API Reference](backend-api.md)** — All 113 active REST endpoints grouped by domain, auth/role requirements, payload/query contracts, middleware stack, error handling, and the unmounted legacy router.
3. **[Database & Schema Guide](database.md)** — All 24 Prisma models, Mermaid ER diagram, Neon WebSocket driver adapter (`db.js`), migrations vs. `prisma db push`, seed behavior, and legacy schema/JSON files.
4. **[Main Web Portal (`frontend/`)](frontend-portal.md)** — All 44 Next.js App Router pages across `(public)`, `admin`, `teacher`, `student`, and standalone auth routes; shared layout, `SiteSettingsContext`, block CMS renderer, and component catalog.
5. **[SKP School Suite (`student-fee-app/`)](student-fee-app.md)** — All 20 routes, API-backed vs. UI-only mock module matrix, printable report engine, CSV import wizard, and shared utilities.
6. **[AI Chatbot Pipeline (`routes/chat.js`)](ai-chatbot.md)** — End-to-end 5-step request flow: admin `BotRule` overrides, bilingual English/Hindi/Hinglish intent matching, live DB context injection, Groq `llama-3.1-8b-instant` inference, admin settings UI, and leftover Gemini test scripts.
7. **[VIDYAOne Data Migration](vidyaone-migration.md)** — SQL Server LocalDB export script, SQL join logic, CSV column alias mapping (`COL_MAP`), class normalization (`mapClass`), auto-account provisioning, and known migration bugs/fallbacks.
8. **[Setup & Deployment](setup-and-deployment.md)** — Prerequisites, local installation for all three apps, complete environment variable reference (names only, no secret values), bootstrap scripts, email setup, and production deployment topology.
9. **[Known Issues & Roadmap](known-issues-and-roadmap.md)** — Verified bugs, security caveats, schema/UI mismatches, data inconsistencies across defaults, unimplemented sidebar links, and prioritized remediation checklist.

## Key Repository Facts

- **Active REST Endpoints:** 113 (104 in `backend/server.js` + 9 across 4 mounted routers)
- **Prisma Database Models:** 24 (PostgreSQL via Neon serverless WebSocket adapter)
- **Frontend Portal Pages (`frontend/`):** 44 `page.tsx` routes (16 public, 20 admin, 1 teacher, 3 student, 4 standalone)
- **School Suite Pages (`student-fee-app/`):** 20 `page.tsx` routes (1 root redirect, 1 login, 18 dashboard routes incl. 2 fee redirects)
- **AI Inference Engine (Active):** Groq API (`llama-3.1-8b-instant`) augmented with DB rules, bilingual regex intent matching, and live database context
