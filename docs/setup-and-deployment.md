# Setup & Deployment Guide

This guide covers running all three applications locally, configuring environment variables, bootstrapping an initial admin account, and deploying to production.

## Prerequisites

- **Node.js** v18+ (v20+ recommended for Next.js 16 and Prisma 6)
- **npm** v9+
- **PostgreSQL** database — **Neon Serverless Postgres** recommended (the backend is pre-configured with `@prisma/adapter-neon` over WebSocket port 443)
- **Groq API Key** (free or paid) for the live AI chatbot (`llama-3.1-8b-instant`)
- *(Optional)* **Google Cloud Console OAuth 2.0 Client** for Google Sign-In
- *(Optional)* **Gmail App Password** (requires 2-Step Verification) for admission & teacher application email alerts

## 1. Clone the Repository

```bash
git clone <your-repo-url>
cd "SKP SPS WEb"
```

## 2. Backend Setup (`backend/`)

```bash
cd backend
npm install
```

Create `backend/.env` with the required variable names (see full matrix below), then generate the Prisma client and push the schema:

```bash
npx prisma generate
npx prisma db push
```

> **Important:** Use `npx prisma db push` (not just `prisma migrate deploy`) because newer models were pushed directly without generating files in `prisma/migrations/`.

Start the backend API server:

```bash
npm run dev      # development (nodemon server.js)
# or
npm start        # production (node server.js)
```

Verify health at `http://localhost:5000/api/health` — expected response: `{"status":"ok","db":"connected",...}`.

## 3. Main Web Portal Setup (`frontend/`)

```bash
cd ../frontend
npm install
```

Create `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api
```

Start the dev server (runs on **`http://localhost:3000`**):

```bash
npm run dev
```

Production build:

```bash
npm run build
npm start
```

## 4. SKP School Suite Setup (`student-fee-app/`)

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

Start on port **`3001`** to avoid colliding with `frontend/` on `3000` (matches `export-vidyaone-students.ps1` and `backend/create-admin.js`):

```bash
npm run dev -- -p 3001
```

## Complete Environment Variable Reference

> Only variable **names** and safe format examples are listed here. Never commit `.env` or `.env.local` files to version control (they are excluded by `.gitignore`).

### `backend/.env`

| Variable | Required | Used In | Description |
| :--- | :---: | :--- | :--- |
| `DATABASE_URL` | Yes | `db.js`, `prisma/schema.prisma` | PostgreSQL / Neon pooled connection string |
| `DIRECT_URL` | For CLI | `prisma/schema.prisma` | Direct PostgreSQL URL used by Prisma CLI (`db push`, `migrate`) |
| `JWT_SECRET` | Yes | `server.js`, `routes/*.js`, `middleware/auth.js` | Random secret used to sign/verify 7-day JWTs (and Express session secret) |
| `PORT` | No | `server.js` | HTTP port (defaults to `5000`) |
| `NODE_ENV` | No | `db.js` | Enables Prisma `warn` logs when set to `development` |
| `FRONTEND_URL` | No | `server.js` | Base URL for Google OAuth callback redirect (defaults to `http://localhost:3000`) |
| `GROQ_API_KEY` | For AI | `routes/chat.js`, `scratch/testGroq.js` | Groq API key for `llama-3.1-8b-instant` chatbot responses |
| `GOOGLE_CLIENT_ID` | For OAuth | `server.js` | Google OAuth 2.0 Client ID (enables real ID token verification & Passport strategy) |
| `GOOGLE_CLIENT_SECRET` | For OAuth | `server.js` | Google OAuth 2.0 Client Secret |
| `GOOGLE_CALLBACK_URL` | For OAuth | `server.js` | OAuth callback (defaults to `http://localhost:5000/api/auth/google/callback`) |
| `GMAIL_USER` | For Email | `utils/mailer.js` | Sender Gmail address (alerts silently skipped if unset) |
| `GMAIL_APP_PASSWORD` | For Email | `utils/mailer.js` | 16-char Google App Password (NOT regular Gmail password) |
| `GEMINI_API_KEY` | Legacy | `test-gemini-*.js`, `test-api-matrix.js`, `test-fetch.js` | Unused by active server; kept only by diagnostic scripts |

### `frontend/.env.local`

| Variable | Required | Used In | Description |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | Yes | `src/lib/api.ts`, `login/page.tsx`, `signup/page.tsx` | Backend API base URL including `/api` (defaults to `http://localhost:5000/api`) |

### `student-fee-app/.env.local`

| Variable | Required | Used In | Description |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | Yes | `lib/api.ts`, `app/dashboard/import/page.tsx` | Backend API base URL including `/api` (note bug in `import/page.tsx` appending another `/api`) |
| `NEXT_PUBLIC_APP_NAME` | No | App metadata/config | Display name (`SKP School Suite`) |
| `NEXT_PUBLIC_APP_VERSION` | No | App metadata/config | Display version (`1.0.0`) |

## Bootstrapping an Admin Account & Seed Data

Three mechanisms exist — **change any default password immediately after first login**:

1. **`GET http://localhost:5000/api/init`** — Seeds one default admin (`admin@school.com`) **only** when the `User` table is empty.
2. **`node backend/create-admin.js`** — Upserts an admin account (`admin@skpsainik.edu.in`). Uses raw `new PrismaClient()` without the Neon adapter.
3. **`node backend/scripts/addAdmin.js`** — Alternate script creating a user with `email: "admin"`. Uses raw `new PrismaClient()` without the Neon adapter.
4. **`node backend/scratch/seedBotRules.js`** — Inserts 5 sample chatbot override rules (uniform, timings, hostel, NCC, vacation). Also uses raw `new PrismaClient()`.

### Checking Groq Connectivity

```bash
cd backend
node scratch/testGroq.js
```

### Email Notifications Setup (`backend/utils/mailer.js`)

1. Enable **2-Step Verification** on the sender Google account.
2. Generate a **16-character App Password** under Google Account → Security → App Passwords.
3. Set `GMAIL_USER` and `GMAIL_APP_PASSWORD` in `backend/.env`.
4. Note: `ADMIN_EMAIL` (recipient) is currently hardcoded to `skpspsmanihari09@gmail.com` in `mailer.js`.

## Production Deployment Notes

- **Backend:** Hosted on a Node platform (such as Render — `frontend/next.config.ts` explicitly whitelists `**.onrender.com` for remote images). Build command: `npm install && npm run build` (`postinstall` also runs `prisma generate`); Start command: `npm start`. Ensure `FRONTEND_URL` and `GOOGLE_CALLBACK_URL` point to the production HTTPS domains (`passport` sets `proxy: true`).
- **Database:** Neon Serverless Postgres over WSS port `443` via `@prisma/adapter-neon`. Because avatars are saved as base64 Data URIs in `User.profilePic`, ephemeral container restarts do not lose uploaded profile pictures.
- **Frontend (`frontend/` — SKP School OS 2.0 target):** Next.js app serving `https://skpsps.in`, migrating from legacy hosting to **Cloudflare Workers** (`vinext` + `cf` CLI, `cloudflare.config.ts`) per [ADR 0001](decisions/0001-cloudflare-over-vercel.md). Vercel is excluded from the target stack. Set `NEXT_PUBLIC_API_URL` only during the Express transition; Supabase variables are configured per environment (never store secrets in source or `cloudflare.config.ts`).
- **Root `package.json`:** Contains only `next-auth` (`^4.24.13`) and is not used to build or run the sub-apps; install and run inside `backend/`, `frontend/`, and `student-fee-app/` individually.
