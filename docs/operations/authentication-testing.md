# Authentication & RLS Integration Testing Matrix

## Architecture Under Test (P1.5 Finalised)

- **Single consistent session strategy:** **100% Server-Managed HttpOnly BFF**.
  - Browser pages (`/login`, `/auth/forgot-password`, `/auth/activate`, `/auth/mfa`, `DashboardSessionActions`, Sidebars) call `/api/v1/auth/*` with `credentials: "same-origin"`.
  - `frontend/src/lib/supabase/client.ts` has been **removed** — zero `createBrowserClient` calls exist anywhere in `frontend/src/`.
  - Auth cookies are set exclusively server-side (`buildAuthCookieOptions()` in `frontend/src/lib/supabase/server.ts`) with `httpOnly: true`, `sameSite: "lax"`, `path: "/"`, and `secure: isRequestHttps(request)` (`true` on all HTTPS Workers/proxies; `false` on plain `http://localhost` preview so cookie jars work).
  - Protected and redirect responses set `Cache-Control: private, no-store, max-age=0` so Cloudflare never caches private responses.
  - Cookie-authenticated mutations validate `Origin`/`Referer` via `isSameOriginRequest()` (`403 CSRF_ORIGIN_DENIED` on cross-origin or headerless requests).
  - Cross-tab sync uses `BroadcastChannel("skp-auth-state")` (`notify-tabs.ts`) carrying **event labels only** (`login`, `logout`, `mfa`, `password`) — zero tokens or PII.

## Test Suites

| Suite | File | Scope | Status (2026-12-20) |
| :--- | :--- | :--- | :--- |
| Domain & Money/Scoring/State | `packages/domain/tests/domain.test.js` | Unit | Executed — **7/7 pass** |
| Deterministic School Bot | `packages/school-bot/tests/school-bot.test.js` | Unit (70 EN/HI/Hinglish cases) | Executed — **10/10 pass** |
| Legacy Backend P0 Containment | `backend/tests/p0-containment.test.js` | HTTP integration (local Express) | Executed — **12/12 pass** |
| Auth Roles, MFA, School Identity & Bot Fallback | `frontend/tests/auth-and-contracts.test.mjs` | Unit / Contract | Executed — **6/6 pass** |
| P1.5 RBAC (22 roles × 53 perms), SoD, CSRF & Bootstrap Dry-Run | `frontend/tests/p15-security-and-rbac.test.mjs` | Unit / Contract | Executed — **4/4 pass** |
| Local Disposable Supabase pgTAP / SQL RLS Checks | `supabase/tests/auth_rls_20_scenarios.sql` | Real Postgres RLS (synthetic fixtures) | **Authored, NOT executed** (`blocked`: Docker / `supabase` CLI / `psql` not installed locally) |
| Local Disposable Supabase Auth E2E | `tests/integration/supabase-auth-e2e.mjs` | Real Auth + API + RLS (synthetic fixtures) | **Authored, SKIPPED** (exit `0`; refuses `*.supabase.co` URLs; requires `supabase start`) |

## 20 Required Authenticated Scenarios — Exact Coverage Status

| # | Scenario | SQL Test | Node E2E Harness | Status |
| :--- | :--- | :---: | :---: | :--- |
| 1 | Valid administrator login | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 2 | Valid teacher login | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 3 | Valid student login | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 4 | Valid guardian login | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 5 | Suspended account denied (`403` + sign-out) | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 6 | Expired membership denied | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 7 | Multiple-role account resolves union + MFA rule | Authored | Authored | `blocked` (date/MFA unit tested; live DB blocked) |
| 8 | Teacher assigned to class (`is_assigned_teacher = true`) | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 9 | Teacher outside assigned class denied | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 10 | Guardian with two verified children | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 11 | Guardian with revoked access denied immediately | Authored | Authored | `blocked` (helper unit tested; live DB blocked) |
| 12 | Student accessing own record allowed | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 13 | Unrelated student record denied | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 14 | Cross-school record isolation | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 15 | Login persistence after browser refresh | — | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 16 | Logout & session termination (`local` + `global`) | — | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 17 | Password recovery (anti-enumeration + update flow) | — | Authored | `blocked` (awaiting local Docker + Supabase CLI + Mailpit) |
| 18 | MFA enrollment & TOTP verification (`aal1 → aal2`) | Authored | Authored | `blocked` (awaiting local Docker + Supabase CLI) |
| 19 | Restricted financial action rejected before MFA (`MFA_AAL2_REQUIRED`) | Authored | Authored | `blocked` (DB guard deployed in `000009`; live execution blocked) |
| 20 | Account switching on a shared device (zero cookie bleed) | — | Authored | `blocked` (awaiting local Docker + Supabase CLI) |

## How to Execute All 20 Scenarios on a Machine with Docker

```bash
# 1. Install Docker Desktop + Supabase CLI (never target hosted pbabwsihoffmlujgykdp!)
supabase start

# 2. Apply migrations 000001..000010 to the disposable local DB
supabase db reset --no-seed

# 3. Run SQL RLS checks (explicit synthetic safety guard required)
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  -v ON_ERROR_STOP=1 \
  -c "SET skp.allow_synthetic_tests = 'yes';" \
  -f supabase/tests/auth_rls_20_scenarios.sql

# 4. Run Node Auth E2E harness against http://127.0.0.1:54321
LOCAL_SUPABASE_URL=http://127.0.0.1:54321 \
LOCAL_SUPABASE_ANON_KEY="<local-anon-key>" \
LOCAL_SUPABASE_SERVICE_ROLE_KEY="<local-service-role-key>" \
node tests/integration/supabase-auth-e2e.mjs
```

> **Honesty Guarantee:** Mocked or unit-tested auth checks are **never** counted as real Supabase authenticated integration passes. Hosted `skpsps` (`pbabwsihoffmlujgykdp`) contains zero synthetic fixtures.

## Remote GitHub Actions CI Verification (2026-12-21 — Commit `2db87e8`)

All 24 real authenticated Supabase E2E scenarios, SQL RLS/Storage/outbox/delegation assertions, strict `T15` backup/restore, dual builds, regression suites, and preview checks **PASSED on GitHub Actions** (branch `phase1/staging-acceptance`, commit `2db87e8a74cd486a2c1d7729ce6b137668940735`, **`0` failures, `0` skipped**):

- **`SKP School OS 2.0 CI`:** [`50748970517`](https://github.com/infinity-me/SKP-SPS/actions/runs/50748970517) — **`4/4` jobs `success`** (`backend-p0-containment`, `domain-and-bot-tests`, `student-fee-app-build`, `frontend-build`).
- **`Isolated Supabase Integration Tests`:** [`50748970589`](https://github.com/infinity-me/SKP-SPS/actions/runs/50748970589) — **`success`** (`3m2s`):
  - Clean empty DB migration replay: **`000001..000014`**
  - Double idempotent institution bootstrap: **`223` rows, zero drift**
  - SQL RLS/Storage/outbox/delegation/AAL2/same-second session assertions (`supabase/tests/auth_rls_20_scenarios.sql`): **`PASS [1]` + `PASS [2]`**
  - Strict `T15` `pg_restore --exit-on-error` (`roles=22, perms=53, grants=134`) + Storage SHA-256 roundtrip (`8f986866c5d23bda74bb1ec7d18cd456dbcab314a2d6f1aa9555e4438a2c8615`)
  - Frontend typegen, `tsc --noEmit`, `build:vinext`, `next build`: **`PASS`**
  - Real authenticated Supabase E2E (`REQUIRE_LIVE_SUPABASE=true node tests/integration/supabase-auth-e2e.mjs`): **`executed=24 passed=24 failed=0 skipped=0`** (including RFC 6238 TOTP `aal1→aal2`, 2-session local vs global logout, `/signup` + GoTrue signup lockout, all 5 admin workspace flows & audit log, and external delivery flag lock)
  - Unit/contract/legacy regression suites: **`tests 43, pass 43, fail 0, skipped 0`**
  - Endpoint verifier (`tools/verify/verify-preview-or-remote.mjs`): **`total=46 pass=46 fail=0`**

### Real Bugs Caught & Fixed by CI Runs

1. `000014_explicit_revoke_anon_private_tables.sql` (`35b64e0`): Supabase CLI Docker image left default `anon` `SELECT` on `public.branches`; fixed globally with `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon` + explicit 8-table public grant + `ALTER DEFAULT PRIVILEGES` (also applied live to hosted `skpsps`).
2. `createSupabaseRouteClient()` `cookieOverlay` `Map` (`2128097`): `setAll()` buffered cookies without updating `getAll()` within the same request, causing post-login/post-MFA `getUser()` to miss fresh tokens. Fixed with in-request `cookieOverlay` `Map` (verified by `24/24` E2E pass).
3. `supabase/config.toml` (`739dc76` + `2db87e8`): Replaced deprecated `[auth.email] enable_signup = false` (which disabled email logins in Supabase CLI `3.7.0`) with `[auth.email] enabled = true` while keeping `[auth] enable_signup = false`, and explicitly set `[auth.mfa.totp] enroll_enabled = true` / `verify_enabled = true`.
4. `tools/bootstrap/provision-first-admin.mjs` (`35b64e0`): Lazy dynamic `await import(...)` for `@supabase/supabase-js` inside `--apply` so dry-run works without `frontend/node_modules`.
5. `supabase-integration.yml` (`458151c`): Pinned `supabase/setup-cli@v1` to `version: 3.7.0` to avoid unauthenticated GitHub API rate limits on `latest`, and added non-secret preflight/MFA diagnostics (`6d602b3`, `2db87e8`).

- **CI execution status:** **`PASS` / `INTEGRATION TESTED` (2026-12-21, `0` skips)** — local Docker remains absent, so execution runs via GitHub Actions.
