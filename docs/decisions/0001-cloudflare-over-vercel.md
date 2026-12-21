# ADR 0001 — Deploy Unified Web App on Cloudflare Workers (`skpsps.in`) Instead of Vercel

- **Date:** 2026-12-20
- **Status:** Accepted (owner-directed); live deployment & DNS cutover pending Cloudflare sign-in, Supabase provisioning, and owner approval
- **Supersedes:** Vercel hosting references in `docs/plan/00-MASTER-PROMPT.md`, `01-ARCHITECTURE.md`, `03-SECURITY.md`, and `18-DEPLOYMENT.md`

## Context

The initial SKP School OS 2.0 specification paired Next.js hosting on Vercel with Supabase (PostgreSQL, Auth, Storage, Cron). On 2026-12-20, the repository owner explicitly directed:

> *"remove vercel completely too and use cloudflare and use skpsps.in domain"*

Read-only cloud discovery also showed:
- Legacy Vercel project `skp-sps` (`prj_QJkRfkpSIm9UIm4aEVBWVsxX7n2g`) currently serves live production traffic for `skpsps.in`.
- Legacy Vercel project `skpsps` (`prj_zG7oqod0UG3NQVYeN3jueKJF0FWR`) is empty (no domains, no deployments).
- Supabase org `Crazzy` (`azquqjibvhdvibsbjepm`) is at the 2-project free-tier limit (`CrazyDo` and `Businnexx`, both off-limits), so a new isolated Supabase staging/production project is blocked until upgraded or placed in another org.

## Options Considered

1. **Vercel (original spec):** Violates explicit owner direction to remove Vercel completely.
2. **OpenNext on Cloudflare Workers:** Supported for existing OpenNext setups, but Cloudflare's current Next.js guidance recommends `vinext` over OpenNext for new Workers migrations.
3. **`vinext` on Cloudflare Workers (`cf` CLI + typed `cloudflare.config.ts`):** Matches Cloudflare's default recommendation (`https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/index.md`), supports App Router / RSC / Route Handlers on `workerd`, runs with `nodejs_compat`, and binds custom domain `skpsps.in` natively with zero Vercel dependency.

## Decision

1. **Hosting:** Remove all Vercel configuration, docs, env comments, and unused boilerplate from the repository. Deploy the unified Next.js web application (`frontend/`, migrating toward `apps/web/`) on **Cloudflare Workers** using **`vinext`** and **`cf`** (`cloudflare.config.ts`), with custom domain **`skpsps.in`** (and `www.skpsps.in` redirect if desired once zone records are confirmed).
2. **Backend / Data:** **Supabase** remains the target PostgreSQL, Auth, Storage, and Cron platform. **Render** and **Neon** remain scheduled for retirement after P9 parity and sign-off.
3. **Observability & Runtime Defaults:** Configure a current `compatibilityDate`, `compatibilityFlags: ["nodejs_compat"]`, and enable Workers Logs + Traces (`observability.enabled = true`, `observability.logs.enabled = true`, `observability.traces.enabled = true`) with redacted structured logging. Never store secrets in `cloudflare.config.ts` or source code; use Cloudflare Worker secrets (`--secrets-file` or `npx wrangler secret put`) for server-only credentials.
4. **Domain & Email Safety:** Before adding `skpsps.in` as a Cloudflare custom domain or changing DNS/nameservers, capture a full snapshot of existing `A`/`CNAME`/`MX`/`TXT`/`SPF`/`DKIM`/`DMARC` records so school email is never disrupted.
5. **No External AI or Payment Processors:** Unchanged — deterministic `packages/school-bot` and manual bank-transfer verification only.

## Impact

- Active specs, `status.md`, `cutover.md`, `setup-and-deployment.md`, `frontend/.env.example`, READMEs, `.gitignore` files, and CI are updated to target Cloudflare Workers + `skpsps.in`.
- Local `frontend/` routes under `/api/v1/` must remain compatible with `workerd` (`nodejs_compat`, no filesystem persistence, Web Crypto instead of Node-only assumptions where possible, zero module-level mutable request state).
- Preview deployments must target staging Supabase credentials only — never production data or outbound email.

## Safety & Rollback

- **Do NOT delete or modify live Vercel project `skp-sps` (`skpsps.in`)** until Cloudflare Workers staging verification, DNS snapshot, production smoke tests, and signed owner cutover approval are complete.
- If a cutover issue occurs, revert DNS / route traffic back to the preserved previous origin only if writes are frozen and any new transactions/audits are preserved; prefer forward fixes over overwriting newer payments.
- Retire empty Vercel project `skpsps` and (after retention window) `skp-sps`, Render, and Neon at P9.
