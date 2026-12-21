# Migration, Cutover & Retirement Checklist

> **Hard Safety Boundary:** Do NOT modify live Render, Neon, existing Vercel production (`skp-sps` serving `skpsps.in`), Cloudflare DNS records, live email lists, or live VIDYAOne records without explicit **owner approval** in writing.

## Current Legacy Infrastructure to Retire (Only After P9 Sign-Off)

- **Vercel** legacy projects (`skp-sps` serving `skpsps.in` until cutover, plus empty `skpsps`) — replaced by **Cloudflare Workers (`vinext` + `cf`)** per [ADR 0001](../decisions/0001-cloudflare-over-vercel.md)

- **Render** Express hosting (`backend/server.js`) & `**.onrender.com` image allowlist
- **Neon** PostgreSQL database & `@prisma/adapter-neon` / `ws`
- **Legacy Duplicate Apps:** `student-fee-app/` (after parity sign-off into `apps/web/`)
- **External AI:** `groq` API calls, `@google/generative-ai`, `test-gemini-*.js`, `scratch/testGroq.js`
- **External Auth/Payments:** `passport-google-oauth20`, `google-auth-library`, `next-auth`, `razorpay`
- **Obsolete Artifacts:** `database_schema.sql`, `backend/data/*.json`, unmounted `backend/routes/student.js`, legacy `backend/uploads/`

## Pre-Cutover Checklist (P9 Gate)

- [ ] **Owner approvals recorded:** official school address/phone/affiliation, principal name, bank receiving account & maker-checker approvers, chart of accounts, receipt series, grading/attendance policies, privacy/retention schedule.
- [ ] **Credentials rotated:** `DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_SECRET`, and any former `GROQ_API_KEY` / `GEMINI_API_KEY`.
- [x] **Supabase `skpsps` (`pbabwsihoffmlujgykdp`, `eu-west-1`) schema migrated & verified (2026-12-21):** Migrations `000001`–`000014` applied (`61/61` public + `2/2` `app_private` RLS enabled, `btree_gist` in `extensions`, `excess_grants = 0`, `anon_select = 8`, `anon_write = 0`, `auth_delete = 0`, `0` health issues, **`0` `unindexed_foreign_keys`**, scoped private Storage RLS, `post_verified_payment_claim()` locked to `service_role`). Confirm staging vs. production separation (distinct from `CrazyDo`, `Businnexx`, and `fmmslmpkcibobnuqhota`) before real family data.
- [x] **Institution bootstrap approved & applied (2026-12-21 — Gate G5 `PASS`):** Exact `223` records committed to `skpsps` (`school_settings_public.status = 'draft'`, `0` students/invoices/payments/memberships/profiles/auth users, `13` trigger-recorded audit rows); post-commit diff `new=0, matching=223, conflict=0, review=0`.
- [ ] **First administrator provisioned + MFA enrolled:** Dry-run & lock verified ([`docs/operations/admin-provisioning.md`](../operations/admin-provisioning.md)); `auth.users = 0` — requires owner creating/verifying Auth account in Supabase Dashboard, running `--apply --confirm-provision=SKP_FIRST_ADMIN`, and enrolling TOTP at `/auth/mfa`.
- [x] **Authenticated local-Supabase E2E suite executed (2026-12-21 — Gate G2 `PASS`):** `24/24` real Auth E2E scenarios (`0` fail, `0` skipped) + SQL RLS/Storage/outbox/delegation assertions + strict `T15` restore/checksum passed in GitHub Actions [`50748970589`](https://github.com/infinity-me/SKP-SPS/actions/runs/50748970589) (`2db87e8`).
- [x] **Cloudflare `skpsps.in` zone active (read-only check 2026-12-21):** Zone `d548e117b511dbfcedb6168db74a8063` (`cheryl.ns.cloudflare.com`, `houston.ns.cloudflare.com`) is **`active`** with all 6 Google Workspace mail/verification records intact. `skpsps.in` / `www.skpsps.in` currently have no web records — **owner explicitly decided to wait for Cloudflare deployment and NOT temporarily restore Vercel DNS**.
- [x] **Cloudflare Workers Phase 1 staging deployed & verified (2026-12-21 — Gate G6 `PASS`):** `https://skp-school-os-staging.mauryaman2005.workers.dev` (Version ID `08a30d98-f1d0-4ee6-8ba4-71aed033ad4a`, tag `phase1-2db87e8`, `78 ms` startup, `46/46` remote HTTPS checks `PASS`, zero custom domains attached, `PUBLIC_ASSET_SECRET_HITS=0`).
- [x] **Phase 2 registry & migration rehearsal verified in CI (2026-12-21 — `0c3e6cf`):** Migration `000015`, canonical `/staff/registry` + 11 APIs, `VIDYAOne`/`Neon` adapters, `P2-D` interrupt/resume/zero-dup rehearsal, `14/14` Registry E2E, `53/53` unit/migration tests, and `000014→000015` upgrade check passed ([`50768010357`](https://github.com/infinity-me/SKP-SPS/actions/runs/50768010357)). Live staging apply of `000015` (`P2-F`) and real-source reconciliation (`P2-G`) remain pending.
- [ ] **Read-only exports verified:** Neon dump + checksums + `VIDYAOne` UTF-8 CSV + fee ledger/opening balances (not just active student list!).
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
