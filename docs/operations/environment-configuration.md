# Environment Configuration Inventory

> **Security Rule:** Variable **names and scopes only** — never commit, print, or paste secret values into docs, tickets, or chat logs.

## 1. `frontend/` — Cloudflare Workers (`vinext` + `cf`)

| Variable Name | Scope | Required? | Purpose / Notes |
| :--- | :--- | :---: | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Build-time (client + Worker) | Yes | Public Supabase project URL (`https://pbabwsihoffmlujgykdp.supabase.co` for staging `skpsps`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Build-time (client + Worker) | Yes | Browser-safe publishable key (`sb_publishable_...`). **NEVER** substitute `service_role` or `sb_secret_...`. |
| `NEXT_PUBLIC_APP_ORIGIN` | Build-time / Runtime | Optional | Explicit allowed origin for CSRF same-origin validation (`https://skp-school-os-staging.mauryaman2005.workers.dev` in staging; `https://skpsps.in` after cutover). Defaults to `request.url` origin. |
| `ENABLE_EXTERNAL_DELIVERY` | Worker runtime (`var`) | Yes (`false` in staging) | Master kill switch for outbound email/WhatsApp. **MUST remain `"false"`** in staging. |
| `NEXT_PUBLIC_API_URL` | Legacy only (remove at P9) | No | Legacy Express API base URL still referenced by `src/lib/api.ts` for unmigrated pages. |

### Where Values Live

- **Local development / `vite build` / `vite preview`:** `frontend/.env.local` (gitignored).
- **Cloudflare Workers staging (`skp-school-os-staging`):**
  - Public values (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_APP_ORIGIN`, `ENABLE_EXTERNAL_DELIVERY`) must be available at **build time** (for `vite build`) and set as Worker variables/secrets via `npx cf` or Cloudflare Dashboard.
  - No `SUPABASE_SECRET_KEY` is required by the `frontend/` Worker for normal request paths (RLS + user JWT handle authorization).

## 2. `tools/bootstrap/provision-first-admin.mjs` — Ephemeral Operator Shell Only

| Variable Name | Scope | Required? | Purpose / Notes |
| :--- | :--- | :---: | :--- |
| `SUPABASE_URL` | Local shell session only | Only with `--apply` | Target Supabase URL. |
| `SUPABASE_SECRET_KEY` | Local shell session only | Only with `--apply` | Privileged key (`sb_secret_...` / `service_role`). Unset immediately after use; never store on disk or in Workers frontend bundle. |
| `ADMIN_INVITE_REDIRECT_URL` | Local shell session only | Optional (`--mode=invite`) | Redirect target after clicking invite email (`/auth/activate`). |

## 3. `tests/integration/supabase-auth-e2e.mjs` — Disposable Local Supabase Only

| Variable Name | Scope | Default | Notes |
| :--- | :--- | :--- | :--- |
| `LOCAL_SUPABASE_URL` | Local test runner | `http://127.0.0.1:54321` | Script **refuses** any `*.supabase.co` URL. |
| `LOCAL_SUPABASE_ANON_KEY` | Local test runner | *(required to run)* | Ephemeral key printed by `supabase start`. |
| `LOCAL_SUPABASE_SERVICE_ROLE_KEY` | Local test runner | *(required to run)* | Ephemeral key printed by `supabase start`. |

## 4. Legacy `backend/.env` & `backend/.env.local` (Retire at P9 — Rotation Warning)

- `backend/.env.local` contains legacy variable names (`DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FRONTEND_URL`, etc.).
- `backend/.env` contains a legacy `GROQ_API_KEY` entry (even though Groq has been removed from all active `backend/routes/chat.js` runtime code).
- **No values are stored in documentation.**
- **Action Required:** Immediately revoke the legacy `GROQ_API_KEY` (and any former `GEMINI_API_KEY`), remove them from local `.env` files, and rotate `DATABASE_URL`, `JWT_SECRET`, and `GOOGLE_CLIENT_SECRET` before production cutover.

## 5. Forbidden Environment Variables (Removed / Prohibited)

- `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY` — zero external AI inference permitted.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` — zero payment gateway processors permitted.
- `NEXTAUTH_SECRET`, `NEXTAUTH_URL` — `next-auth` removed from `frontend/package.json`.
- `VERCEL_*` — hosting target is Cloudflare Workers per [ADR 0001](../decisions/0001-cloudflare-over-vercel.md).
