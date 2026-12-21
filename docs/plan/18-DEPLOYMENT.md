# 18 · Cloudflare Workers (`skpsps.in`) and Supabase operations

> Updated per [ADR 0001](../decisions/0001-cloudflare-over-vercel.md): Vercel is replaced by **Cloudflare Workers** (`vinext` + `cf` CLI, `cloudflare.config.ts`) targeting **`skpsps.in`**.

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [01-ARCHITECTURE](01-ARCHITECTURE.md) · [03-SECURITY](03-SECURITY.md) · [16-COMMUNICATION](16-COMMUNICATION.md) · [17-MIGRATION](17-MIGRATION.md) · [19-TESTING](19-TESTING.md)

## Configuration register

Use server-only secrets for privileged Supabase operations, worker authentication, SMTP credentials and WhatsApp verification/access tokens. Allow only project URL, publishable key and public application origin in browser configuration. Mobile may contain only public configuration. Store values in the appropriate environment secret store. Document names in .env.example without live values. Prevent preview callbacks and email redirects from targeting production.

Setup sequence: create staging project, apply migrations, generate types, configure Auth and private buckets, add synthetic records, connect Cloudflare Workers staging (`vinext` + `cloudflare.config.ts`), configure allowed URLs, deploy preview, run role and workflow tests, test restore, then prepare a separately authorised production release on `skpsps.in`. Define who monitors queued sends, who verifies bank accounts and who can trigger rollback.

Before DNS changes record old values and preserve mail records. Test HTTPS, callback allowlists, deep links, public pages, login, uploads and printed receipts. Monitor failed logins, duplicate claims, overdue queue jobs and server errors. Keep approved exports independently recoverable. Never assume a database backup includes stored file bytes.

## 14. Phase 9 • Deployment, cutover and retirement
 
Apply this checklist at every release, starting with staging in phase 1. Run the first controlled web pilot after phase 6 if required workflows pass. Phase 8 is independent of the school cutover. Retire each old service only after all of its required workflows have replacements.

1. Deploy apps/web (or `frontend/` during transition) from the monorepo to Cloudflare Workers staging using `vinext` and `cf` (`cloudflare.config.ts`). Configure `compatibilityDate`, `compatibilityFlags: ["nodejs_compat"]`, `observability` (logs + traces enabled), custom domain `skpsps.in` (production only after DNS snapshot & owner approval), environment scopes/secrets, HTTPS, email redirects, security headers and private caching rules. Verify commercial plan suitability, Worker CPU/memory/bundle limits, scheduler frequency, database and storage quotas, backup retention and recurring costs. No assumed free tier capacity.
2. Keep durable work in PostgreSQL. Use Supabase Cron to invoke bounded authenticated workers. No process-local queues or reliance on background work after response. Batch imports, mail and reports. Use restricted direct-to-Storage uploads for large files with policies, size/type checks, quarantine and review. Do not depend on server filesystem persistence.
3. Add monitored health checks without sensitive details, structured redacted logs, slow-query reports, queue age, failed jobs, auth anomalies, payment backlog and backup alerts. Set recovery time and allowable data loss with school leadership. Document restore, leaked secret, lost device, incorrect payment destination, message outage and data correction procedures.
4. Run parallel comparison against VIDYAOne using read-only reports. Select one operational system of record at any moment. Pilot with one class, cashier, teacher and linked families. Record defects, train staff in English/Hindi, verify printouts on office hardware. Provide one-page guides per role and emergency paper procedures.
5. Before cutover get owner approval, inventory DNS, preserve email records, export and test recovery, freeze legacy writes, apply final delta, reconcile counts and paise, verify permissions, enable new origin and smoke-test with authorised operators. Monitor first working day and first month close. Keep a documented rollback decision owner.
6. On privacy exposure, unexplained financial difference, broken identity or failed critical workflows, pause affected writes and deliveries. Preserve audit and new transactions. Reconcile changes since cutover before reopening the old system. Never restore a stale snapshot over new payments. Prefer forward fixes when reverse migration would lose data.
7. After signed acceptance and rollback retention requirements, remove legacy Vercel projects (`skp-sps`, `skpsps`), Render services, deploy hooks, domains, image allowlist, environment references and credentials. Remove Neon adapter, URLs and obsolete database after verified export and approval. Retire Express deployment, duplicate Next app, unused Prisma clients, NextAuth, Passport Google, Gemini and Groq packages/scripts, Razorpay, hardcoded school data, sample startup writes and stale CI. Search active code, lockfile, docs, CI and environment configs for remnants. Historical decision notes may describe former systems. Verify no runtime traffic to retired providers.

### Official implementation references to recheck before integration

- https://supabase.com/docs/guides/auth/server-side/nextjs
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/storage/security/access-control
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/cron
- https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/index.md
- https://developers.cloudflare.com/cf/
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/index.md
- https://developers.cloudflare.com/workers/observability/traces/index.md
- https://business.whatsapp.com/policy
- https://developers.facebook.com/docs/whatsapp/
- https://www.npci.org.in/what-we-do/upi/faqs
