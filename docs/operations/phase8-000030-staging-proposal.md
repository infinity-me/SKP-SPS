# SKP School OS 2.0 — Phase 8 Migration `000030` & Worker `3dd42ac` Staging Rollout (**APPLIED & LIVE — 2026-12-31**)

**Status:** **`APPLIED & REMOTELY VERIFIED ON STAGING (OPTION B ONE-TIME BACKUP WAIVER — OWNER ADMIN + MFA CHECK PENDING)`**
**Applied (2026-12-31, Option B One-Time Waiver):**
- **Sanitized Pre-`000030` Inventory:** [`phase8-pre-000030-staging-inventory-2026-12-31.md`](phase8-pre-000030-staging-inventory-2026-12-31.md) (`2026-12-31 09:28:52.855873+00`, `207/207` RLS ON, `41` entries, `students=0`, `storage_objects=0`, `auth_users=1`, `verified_mfa_factors=1`, `roles=24`, `permissions=117`, `role_permissions=303`, `audit_events=35`).
- **Migration `000030` Applied ONCE (`supabase_mcp` `apply_migration`):** version **`20261231092958` `phase8_school_id_login`** (`sha256: e60b2787a3e9230b10f74abe9b7a9719bd86e1f10a5bb751abc89f4345ff45b8`). Post-apply: **`208/208` public tables RLS ON**, `42` migration entries, all `4` new tables `rls=true`, `login_id_policies=0`, `login_id_anon_auth_privs=0`, `idx_att_ops_actor_profile` present, all **`11/11` `public.p8_*` RPCs** (`3` from `000029` + `8` from `000030`) **`anon=false, auth=false, sr=true`**, hosted `generate_typescript_types` parity **`208/208` tables & `73/73` RPCs (`MISSING=[]`)**, counts & flags unchanged.
- **Advisor Diff (Before → After):** Security `rls_enabled_no_policy` `75 → 79` (`+4` intentional default-deny server-only tables), `anon_security_definer_function_executable` `1→1`, `authenticated_security_definer_function_executable` `29→29`, `auth_leaked_password_protection` `1→1`. Performance: `unindexed_foreign_keys` `1 → 4` (`INFO`: `app_private.id_recovery_tokens.{issued_by,profile_id,school_id}_fkey` + `app_private.session_auth_entries.school_id_fkey`), `unused_index` `542 → 551`.
- **Exact `3dd42ac` Worker Deployed (`NO --force`):** **`skp-school-os-staging` Version `7498ed98-aee7-4b37-a6af-403504e50114`** (`62 ms` startup, `257` assets — `26` uploaded / `215` reused, `6313.53 KiB` / `1743.39 KiB` gzip, **`WORKER_ASSET_SCANNED_FILES=207 WORKER_SECRET_AND_LOCALHOST5000_HITS=0`**, `SUPABASE_SECRET_KEY` `secret_text` intact, `domains: []`, `ENABLE_LIVE_FINANCE` OFF, `ENABLE_EXTERNAL_DELIVERY=false`).
- **Live Remote Verification on `7498ed98`:** **`193/193`** Phase 7 remote verifier (`task-10243`, cold `/api/v1/health` `2,246ms`, warm `1,057ms`/`1,549ms`), **`21/21`** `verify-phase8-remote-guards.mjs`, **`12/12`** `000030` checks (`school-id-login` cross-origin `403`, validation `422`, `admin/login-identifiers` `401 private, no-store`, `learning` malformed JSON anon **`401 private, no-store`**, `/admin/login-ids` `307`, `/auth/recover-id` `200`, `payment-instructions` `403`, `outbox/process` `503`), and **`liveChunksScanned=17 liveBadHits=0`**.
- **Waiver Boundary:** One-time waiver applies ONLY to `pbabwsihoffmlujgykdp` / `000030` / `skp-school-os-staging` / `3dd42ac`; **does NOT apply to production, future migrations, real student onboarding, or live finance**.
**Backend Deployed SHA:** **`3dd42ac37cb6d5da51dede242d697cbcda54d327`** (`phase8/family-staff-mobile`; post-`3dd42ac` mobile `v0.1.7` + enhanced `/admin/login-ids` are **NOT** deployed over `7498ed98`!)
**Proposed Migration:** `supabase/migrations/20261231000030_phase8_school_id_login.sql` (**SHA-256:** `e60b2787a3e9230b10f74abe9b7a9719bd86e1f10a5bb751abc89f4345ff45b8`)
**Target Supabase Project (NOW AT `000030`):** `skpsps` (`pbabwsihoffmlujgykdp`, `eu-west-1`, Postgres `17.12`, **Free plan**, **`42`** migration entries through `20261231092958`, **`208/208`** public RLS ON)
**Target Cloudflare Worker (NOW LIVE AT `3dd42ac`):** `skp-school-os-staging` (Active Version **`7498ed98-aee7-4b37-a6af-403504e50114`**, rollback reference **`f8670956-cfe4-478b-82d4-f865aee31567`** — note `f8670956` restores multi-role leak & `localhost:5000`, so prefer forward repair; `SUPABASE_SECRET_KEY` `secret_text`, `domains: []`)
**`.staging` APK Promotion:** **HELD** until owner completes fresh **Admin Email + MFA** login on `7498ed98` (`server-status 5/5` + `/admin/login-ids` check).

---

## 1. Exact Scope of Changes (`c925617` → `3dd42ac`)

### A. Additive Migration `000030` (`20261231000030_phase8_school_id_login.sql`, `334` lines)

All objects are **strictly additive**. Zero destructive statements, zero replayed historical migrations, and zero synthetic seed data. `app_private` stays **unexposed** on PostgREST (`supabase/config.toml` exposes only `public` and `storage`).

| Object | Schema / Name | Purpose & Access Control |
| --- | --- | --- |
| Table | `public.login_identifiers` | Authoritative Student Reg No & Staff Teacher ID mapping (`category IN ('student','staff')`, normalized `identifier_norm` forbidding whitespace & `@`, partial unique indexes `uq_login_id_active_key` & `uq_login_id_active_profile_cat`). **RLS ON, zero client policies, `PUBLIC`/`anon`/`authenticated` revoked; `service_role` SELECT/INSERT/UPDATE only (no DELETE).** |
| Table | `app_private.session_auth_entries` | Server-verified `session_id → entry_mode` (`student_id`, `teacher_id`, `guardian_email`, `admin_email`) binding with `revoked_at`. **RLS ON, `service_role` SELECT/INSERT/UPDATE only (no DELETE).** |
| Table | `app_private.login_attempts` | Hashed request throttling buckets (`bucket_hash` 64-hex, `category`, `succeeded`, `attempted_at`). **RLS ON, `service_role` SELECT/INSERT/DELETE only.** |
| Table | `app_private.id_recovery_tokens` | Single-use office-assisted recovery tokens stored as SHA-256 `token_hash` only (`expires_at`, `used_at`, `revoked_at`). **RLS ON, `service_role` SELECT/INSERT/UPDATE only (no DELETE).** |
| Helper RPCs | `app_private.current_entry_mode()`, `app_private.entry_mode_allows(text[])` | `STABLE SECURITY DEFINER`, `search_path = ''`; `authenticated`/`service_role` only. |
| Index | `public.idx_att_ops_actor_profile` | Fixes `0001_unindexed_foreign_keys` lint on `public.attendance_operations(actor_profile_id)`. |
| 8 `public.p8_*` RPCs | `p8_record_session_entry`, `p8_read_session_entry`, `p8_revoke_user_session_entries`, `p8_check_login_throttle`, `p8_log_login_attempt`, `p8_issue_id_recovery_token`, `p8_lookup_id_recovery_token`, `p8_mark_id_recovery_token_used` | All `SECURITY DEFINER`, `SET search_path = ''`, **`REVOKE ALL ... FROM PUBLIC, anon, authenticated`**, **`GRANT EXECUTE ... TO service_role`**. `p8_mark_id_recovery_token_used` performs atomic single-use claim (`AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()`). |

### B. Application Changes (`c925617` → `3dd42ac`, `25` files under `supabase/`, `frontend/`, `packages/`)

- **School-ID Authentication (Section 1A):**
  - `frontend/src/lib/auth/school-id.ts`, `/api/v1/auth/school-id-login`, `/api/v1/auth/school-id-recover`, `/api/v1/admin/login-identifiers`, `/admin/login-ids`, `/auth/recover-id`.
  - `/api/v1/auth/login`: rejects email fallback for student/staff roles, enforces `isMembershipDateActive` on Guardian Bearer login, and fails closed (`503`) if cookie-mode session binding fails.
  - `/login`: 4-tab selector (Student Reg No / Staff Teacher ID / Guardian Email / Dedicated Admin Email + MFA).
  - `frontend/src/lib/auth/identity.ts`: sessions lacking a recorded server `session_auth_entries` row resolve as `direct_provider` with `0` active roles (fail-closed).
- **Security & Correctness Fixes Included in `3dd42ac`:**
  - **5-route multi-role isolation (`565047c`):** `me/children`, `me/invoices`, `payment-instructions`, `receipts/[id]`, and `staff/certificates/[id]/pdf` now gate `ownStudent` strictly on `student_id` (`|| null`) and `resolveAuthorizedChildren` strictly on `guardian_email` (`|| null`).
  - **Atomic password recovery (`9f8e18f`):** `school-id-recover/route.ts` atomically claims the one-time token **before** `updateUserById`, handles every RPC error explicitly (`503`/`500` — zero false `200`), and revokes all `session_auth_entries` via `p8_revoke_user_session_entries`.
  - **`learning` POST auth-before-validation (`2a85803`):** `resolveServerIdentity()` runs before cookie CSRF/Zod validation (`415`/`413`/anon `401`/cross-origin authed cookie `403`).
  - **Removed `NEXT_PUBLIC_API_URL` read from `frontend/src/lib/api.ts`:** eliminates the baked `http://localhost:5000/api` string seen inside `f8670956`'s `C6r4ccw6.js` (**`SCANNED_FILES=207 CLIENT_ASSET_SECRET_AND_LOCALHOST5000_HITS=0`**).
  - **`NoticeTicker.tsx` TS fix** + `/api/v1/mobile/capabilities` `authEntryMode` reporting.
- **Database Types Parity (`packages/database-types/src/index.ts`):** Exact `supabase gen types typescript --local --schema public` output from `000030` (`425,048` B, LF, `COMMITTED_TYPES_000030_EXACT_MATCH=true` verified in CI [`52816198319`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198319), `9/9` new symbols present).

---

## 2. CI Verification Evidence (All 3 Workflows `SUCCESS` on Exact SHA `3dd42ac`)

| Workflow | Run | Result | Key Verified Evidence |
| --- | --- | --- | --- |
| `SKP School OS 2.0 CI` | [`52816198276`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198276) | **`SUCCESS`** (`4/4`) | `backend-p0-containment`, `frontend-build`, `student-fee-app-build`, `domain-and-bot-tests` |
| `Isolated Supabase Integration Tests` | [`52816198319`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198319) | **`SUCCESS`** (`2/2`) | Clean `000001..000030`, `000017→000030` upgrade, `471`-row bootstrap, T15 RLS on `login_identifiers` & `session_auth_entries` + Storage SHA-256, **`GENERATED_TYPES_000030_VERIFIED_9_OF_9` (`425,048` B)**, **`COMMITTED_TYPES_000030_EXACT_MATCH=true`**, `24/24` Auth, `18/18` P2, `8/8` P3, `9/9` P4, `7/7` P5, `7/7` P6, `13/13` P7, `6/6` P8, `9/9` P8.1, `10/10` P8.2, `6/6` P8.3, **`10/10` P8.4 School-ID** (incl. 5-route multi-role + refresh + accountant MFA `aal2` + recovery race `[200, 401]` / reuse `401` / expired `401` / old session `401` / entry revoke `direct_provider/0 roles` / old pw `401` / new pw `200`), `22/22` Playwright (`6+12+4`), `148/148` unit/contract (`0` fail, `0` skip), `191/191` & `193/193` preview, historical **`6/6` `000029` rollback rehearsal** (`COMMITTED_TYPES_EXACT_MATCH=false` expected because committed types are `000030`) |
| `Mobile Native` | [`52816198256`](https://github.com/infinity-me/SKP-SPS/actions/runs/52816198256) | **`SUCCESS`** | `mobile-verify` (`MOBILE_ISOLATED_BUNDLE_SECRET_HITS=0`, `10/10` `mobile-core`, `10/10` `runner-safety`), `android-isolated-apks-and-n25` (**8/8 `MAESTRO_N25_*` + 6/6 `DB_STAGE` + V2 cert `fac61745...b9c` + zero forbidden perms**); `ios-simulator-builds` & `android-staging-apks` `SKIPPED` |

---

## 3. Prerequisites & Owner Actions Required BEFORE Applying `000030`

1. **Free-Plan Backup & Recovery Gap (CRITICAL):** `pbabwsihoffmlujgykdp` is on the **Supabase Free plan** (no managed daily backups or PITR). Complete the owner-controlled encrypted export (`skp-roles-*.sql`, `skp-app-*.dump`, Storage manifest) documented in [`free-plan-backup-and-recovery.md`](free-plan-backup-and-recovery.md) — or upgrade to a Supabase plan with managed backups — **before** onboarding real data or applying irreversible changes.
2. **Existing Administrator Continuity (`admin_email`):** The owner's existing dedicated administrator Auth account (`d58c46a9-3ca2-4010-93f6-52efca837f9f`, `mfa_verified=1`) continues using **Admin Email + Password + MFA** (`/login` Admin tab). Confirm that the existing admin account is NOT mapped as a student/staff school-ID until intentionally needed, and verify admin login + AAL2 MFA immediately after rollout so `session_auth_entries` records `entry_mode='admin_email'`.
3. **Existing / Future Non-Admin Accounts (`public.login_identifiers` Mapping Prerequisite):**
   - **Important breaking-behavior check:** Once `3dd42ac` deploys, ANY existing active session (issued before `000030` without a `session_auth_entries` row) will resolve as `direct_provider` (`0` active roles) and require signing in again via the correct `/login` tab (expected fail-closed security behavior).
   - **No student or staff rows exist yet on hosted staging** (`students=0`, `auth_users=1` admin only), so zero hosted students/staff are locked out right now. Whenever future students or staff (teaching or non-teaching) are created, map their authoritative Registration Number / Teacher ID in `/admin/login-ids` (`POST /api/v1/admin/login-identifiers`, AAL2) — **students and staff can no longer sign in with email fallback**.
4. **Read-Only Hosted Preflight SQL (Run Right Before Apply):**
   ```sql
   SELECT count(*) AS public_tables, count(*) FILTER (WHERE rowsecurity) AS rls_enabled
   FROM pg_tables WHERE schemaname = 'public';
   SELECT to_regclass('public.login_identifiers') AS login_identifiers,
          to_regclass('app_private.session_auth_entries') AS session_auth_entries,
          to_regclass('app_private.login_attempts') AS login_attempts,
          to_regclass('app_private.id_recovery_tokens') AS id_recovery_tokens;
   SELECT proname FROM pg_proc
   WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'p8_%' ORDER BY 1;
   SELECT key, enabled FROM public.feature_flags ORDER BY key;
   SELECT count(*) AS students FROM public.students;
   SELECT count(*) AS auth_users FROM auth.users;
   ```

---

## 4. Exact Rollout Sequence (ONLY After Explicit Owner Approval)

1. Confirm backup/export status (Section 3.1) and verify Section 3.4 preflight (`207/207` RLS ON, all 4 new tables `null`, only the 3 `000029` PO RPCs under `p8_%`, `students=0`, `auth_users=1`).
2. Build & dry-run exact commit **`3dd42ac37cb6d5da51dede242d697cbcda54d327`** (`cd frontend && npm run build:vinext && npx cf deploy --dry-run --prebuilt`), verifying `SCANNED_FILES` client asset scan has **`0` secret hits and `0` `localhost:5000` hits**.
3. Apply `20261231000030_phase8_school_id_login.sql` (`sha256: e60b2787a3e9230b10f74abe9b7a9719bd86e1f10a5bb751abc89f4345ff45b8`) **exactly once** to `pbabwsihoffmlujgykdp`. If it times out, inspect `pg_proc` and `to_regclass(...)` before retrying.
4. Verify DB post-apply: `208/208` public tables RLS ON (`login_identifiers` added with `0` client policies), `3` new `app_private` tables RLS ON, all `8` new `p8_*` RPCs **`anon_exec=false`, `auth_exec=false`, `sr_exec=true`**, `idx_att_ops_actor_profile` present (`unindexed_foreign_keys` `1→0`), `0` new advisor regressions, `students=0`, `auth_users=1`, `hr_enabled=true`, `transport_enabled=true`, remaining 11 dept flags OFF.
5. Deploy exact prebuilt Worker (`npx cf deploy --prebuilt`, **NO `--force`**) to `skp-school-os-staging`, confirming `SUPABASE_SECRET_KEY` (`secret_text`) preserved, `domains: []`, `ENABLE_LIVE_FINANCE` OFF, `ENABLE_EXTERNAL_DELIVERY=false`, `LIVE_IMPORT_DISABLED` enforced.
6. Run non-writing remote checks:
   - `verify-preview-or-remote.mjs --phase7 --expect-live-finance-off` (`193/193`)
   - `verify-phase8-remote-guards.mjs --base=https://skp-school-os-staging.mauryaman2005.workers.dev --expect-live-finance-off` (`21/21`, plus add `school-id-login`, `school-id-recover`, `admin/login-identifiers` `401`/`422` checks)
   - Confirm `POST /api/v1/learning` with malformed JSON / anon returns **`401 private, no-store`** (not `422`) and `C6r4ccw6` bundle contains zero `localhost:5000`.
7. Owner signs in privately via `/login` **Admin Email** tab + TOTP MFA and confirms `GET /api/v1/admin/server-status` returns **`5/5`**, `/admin/login-ids` loads cleanly (`0` errors), and logout invalidates access.
8. **Only AFTER steps 1–7 pass** (and physical `iQOO I2011` visual check of isolated `v0.1.5` passes), trigger `workflow_dispatch` `build_staging=true` for `.staging` `v0.1.5` APKs and promote via `tools/mobile/install-android-staging-usb.ps1`.

---

## 5. Rollback & Forward-Repair Safety

- **Operational rollback to Worker `f8670956-cfe4-478b-82d4-f865aee31567` (`c925617`):** Schema-compatible with additive `000030` tables/RPCs, **HOWEVER** reverting to `f8670956` removes Section 1A School-ID auth, restores the **5-route multi-role cross-entry leak** (for any dual-role user), restores the **TOCTOU recovery defect**, restores `learning` validation-before-auth (`422` anon), and reintroduces the `localhost:5000` fallback string in `C6r4ccw6.js`. **Do NOT auto-rollback to `f8670956` (and never to `a6799908`).** Prefer containment + additive forward repair (`000031_*.sql` / patched Worker).
- **Database:** `000030` is strictly additive; never run destructive `DROP TABLE` or `supabase db reset` on hosted staging.

## 6. Post-Rollout Status

- **`APPLIED & REMOTELY VERIFIED` (2026-12-31, Option B One-Time Waiver).** Next gate: owner completes fresh **Admin Email + MFA** login on `7498ed98` (`server-status 5/5` + `/admin/login-ids`), after which local `.staging` APKs can be built and installed via `tools/mobile/build-android-staging.ps1` + `tools/mobile/install-android-staging-usb.ps1`. Post-`3dd42ac` `/admin/login-ids` UI/filter enhancements remain branch-only until separately approved for deployment.
