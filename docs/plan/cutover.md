# Migration, Cutover & Retirement Checklist

> **Hard Safety Boundary:** Do NOT modify live Render, Neon, existing Vercel production (`skp-sps` serving `skpsps.in`), Cloudflare DNS records, live email lists, or live VIDYAOne records without explicit **owner approval** in writing.

## Current Legacy Infrastructure to Retire (Only After P9 Sign-Off)

- **Vercel** legacy projects (`skp-sps` serving `skpsps.in` until cutover, plus empty `skpsps`) — replaced by **Cloudflare Workers (`vinext` + `cf`)** per [ADR 0001](../decisions/0001-cloudflare-over-vercel.md)

- **Render** Express hosting (`backend/server.js`) & `**.onrender.com` image allowlist
- **Neon** PostgreSQL database & `@prisma/adapter-neon` / `ws` — **Code retired in Phase 3 (`2e857ac`);** remote deletion of dedicated test endpoint `ep-broad-grass-a43o5251` (`us-east-1.aws.neon.tech`) is `BLOCKED` solely on expired local `neonctl` auth (see [`docs/operations/asset-inventory-phase3.md`](../operations/asset-inventory-phase3.md)).
- **Legacy Duplicate Apps:** `student-fee-app/` (after parity sign-off into `apps/web/`)
- **External AI:** `groq` API calls, `@google/generative-ai`, `test-gemini-*.js`, `scratch/testGroq.js`
- **External Auth/Payments:** `passport-google-oauth20`, `google-auth-library`, `next-auth`, `razorpay`
- **Obsolete Artifacts:** `database_schema.sql`, `backend/data/*.json`, unmounted `backend/routes/student.js`, legacy `backend/uploads/`

## Pre-Cutover Checklist (P9 Gate)

- [ ] **Owner approvals recorded:** official school address/phone/affiliation, principal name, bank receiving account & maker-checker approvers, chart of accounts, receipt series, grading/attendance policies, privacy/retention schedule.
- [ ] **Credentials rotated:** `DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_SECRET`, and any former `GROQ_API_KEY` / `GEMINI_API_KEY`.
- [x] **Supabase `skpsps` (`pbabwsihoffmlujgykdp`, `eu-west-1`) schema migrated & verified (2026-12-21):** Migrations `000001`–`000015` applied (latest `20261221111155` `phase2_registry_and_migration`); **`66/66`** public RLS enabled (`0` off), `btree_gist` in `extensions`, `p2_excess_grants = 0`, `anon_select = 8`, `anon_write = 0`, `auth_delete = 0`, `0` health issues, **`0` `unindexed_foreign_keys`**, scoped private Storage RLS, `post_verified_payment_claim()` locked to `service_role`. Zero student/financial rows.
- [x] **Institution bootstrap approved & applied (2026-12-21 — Gate G5 `PASS`):** Exact `223` records committed to `skpsps` (`school_settings_public.status = 'draft'`, `0` students/invoices/payments).
- [x] **First administrator linked (2026-12-21 — Gate G7 `PASS`; private TOTP MFA pending):** Owner-confirmed Auth user `d58c46a9-3ca2-4010-93f6-52efca837f9f` (`Maurya Aman Satyendra`) linked to `profiles.id` `a4e8304f-d8ec-4031-80c1-cac7258d245c` with active `admin` membership (`e41f2110-4576-4aca-a481-1d563c76a5c0`, `22` perms), first-admin lock active, audit event `bootstrap.first_admin_provisioned` logged. Owner must confirm `/auth/callback` Redirect URL, sign in at `/login`, enroll TOTP at `/auth/mfa`, and walk through `/admin/*` & `/staff/registry/*`.
- [x] **Authenticated local-Supabase E2E suite executed (2026-12-21 — Gate G2 `PASS`):** `24/24` real Auth E2E scenarios (`0` fail, `0` skipped) + SQL RLS/Storage/outbox/delegation assertions + strict `T15` restore/checksum passed in GitHub Actions [`50748970589`](https://github.com/infinity-me/SKP-SPS/actions/runs/50748970589) (`2db87e8`).
- [x] **Cloudflare `skpsps.in` zone active (read-only check 2026-12-21):** Zone `d548e117b511dbfcedb6168db74a8063` (`cheryl.ns.cloudflare.com`, `houston.ns.cloudflare.com`) is **`active`** with all 6 Google Workspace mail/verification records intact. `skpsps.in` / `www.skpsps.in` currently have no web records — **owner explicitly decided to wait for Cloudflare deployment and NOT temporarily restore Vercel DNS**.
- [x] **Cloudflare Workers Phase 3 staging deployed & verified (2026-12-22):** `https://skp-school-os-staging.mauryaman2005.workers.dev` — **Phase 3 LIVE** Version ID **`0c2ed33e-2c17-4ba7-874a-2d920ce53a78`** (tag `phase3-f038d37`, `50 ms` startup, `201` assets, `3551.98 KiB` / `898.25 KiB` gzip, **`CF_ASSET_SECRET_HITS=0`**, **`108/108`** `--phase3` remote checks `PASS`, **`22/22`** live Chrome CDP checks `PASS`, zero custom domains bound; rollbacks `8789aca9...`, `53e25167...`, `08a30d98...`). Hosted Supabase `pbabwsihoffmlujgykdp` at **`16/16`** migrations (`20261221141551`, `85/85` RLS ON). **Phase 4 NOT started.**
- [x] **Phase 2 registry & migration rehearsal verified in CI (2026-12-21 — `0c3e6cf` / `28eaac7`):** Migration `000015`, canonical `/staff/registry` + 11 APIs, `VIDYAOne`/`Neon` adapters, `P2-D` interrupt/resume/zero-dup rehearsal, `14/14` Registry E2E, `53/53` unit/migration tests, and `000014→000015` upgrade check passed ([`50768010357`](https://github.com/infinity-me/SKP-SPS/actions/runs/50768010357), [`50777279053`](https://github.com/infinity-me/SKP-SPS/actions/runs/50777279053)). Live hosted `000015` apply and staging Worker deploy (`P2-F` anon verification) completed; signed-in walkthrough (`G8` + `P2-F`) and real-source reconciliation (`P2-G`) remain pending.
- [x] **Real student onboarding decision (`P2-G` — 2026-12-21):** **Deferred by owner — real student onboarding later through the admin panel.** Old Neon data is classified as test data and excluded from live migration (do not read/copy/reconcile). Live bulk import remains disabled (`403 LIVE_IMPORT_DISABLED`) until a separate approved release implements the owner-operated import job tracked in `docs/operations/registry-guide.md`.
- [ ] **Dry-run reconciliation:** `source count = created + linked/skipped + unresolved + rejected`; zero unexplained paise differences; duplicate re-import yields zero duplicate rows.
- [ ] **Storage migration:** base64 avatars/photos moved to private/public Supabase Storage buckets with hash checks.
- [ ] **Restore rehearsal passed:** isolated restore of database, Auth config, and Storage object bytes into clean staging project (`T15`).
- [ ] **Pilot accepted:** one class, cashier, teacher, principal, and linked families sign off in staging/pilot.
- [ ] **Cloudflare Workers staging deployed:** `cd frontend && npx cf auth login` required once (CLI currently `authenticated: false`), then `npm run deploy:vinext` to `skp-school-os-staging.mauryaman2005.workers.dev` (do NOT attach `skpsps.in` until DNS cutover & owner sign-off). Evaluate Worker placement near `eu-west-1` (`docs/operations/staging-deployment.md`).
- [x] **Public DNS snapshot captured (2026-12-20):** GoDaddy (`ns73/ns74.domaincontrol.com`), `A` `76.76.21.21`, `www` `cname.vercel-dns.com`, Google Workspace `MX` (`smtp.google.com`), `SPF` (`dc-bdaca08905._spfm.skpsps.in`), `DKIM` (`google._domainkey`), `DMARC`, and `google-site-verification` saved in [`docs/operations/skpsps-dns-snapshot-2026-12-20.md`](../operations/skpsps-dns-snapshot-2026-12-20.md). Still export full GoDaddy zone panel before changing nameservers to catch any obscure records.
- [ ] **Rollback owner named:** pause writes on privacy/finance/identity incident; preserve new audit & transactions; prefer forward fix over restoring stale snapshots over new payments.

## Post-Cutover Verification & Retirement

1. Smoke-test HTTPS, public pages, login/recovery, uploads, manual payment claim + verification + A4 receipt print on office hardware.
2. Monitor first working day and first month close.
3. After retention window and signed owner acceptance: remove Render, Neon, legacy Vercel projects (`skp-sps`, `skpsps`), unused packages/env vars, and confirm zero runtime traffic to retired providers.
