# Cloudflare Workers Staging Deployment Runbook

> **Live Staging Updated (2026-12-31 — Gate C `32d54c6` / Worker `8aec5d9e`, Owner `4/4 PASS`):** Live Worker `skp-school-os-staging` runs **`8aec5d9e-b6ca-4e29-a188-fb4169921f03`** (Deployment **`41dea36f-5fc0-4bfc-b726-bb0ff837d9c0`**, clean detached **`32d54c681cc0122be9d030d680bf57dd6a410427`**) over unchanged hosted Supabase `pbabwsihoffmlujgykdp` migration **`20261231092958` `phase8_school_id_login`** (`42` entries, `208/208` public RLS ON, zero SQL changes). **Owner private 4 checks on `8aec5d9e`: `4/4 PASS`** (Admin MFA, `server-status 5/5`, `/admin/login-ids`, logout `401`). Historical `7498ed98` (`3dd42ac`) `4/4 PASS` retained separately below as rollback baseline.

## Latest Deployed Version (2026-12-31 — Gate C Hardened Login IDs Worker, No Migration)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Deployment ID:** **`41dea36f-5fc0-4bfc-b726-bb0ff837d9c0`** (`2026-12-31T15:01:41.584675Z`)
- **Active Version ID:** **`8aec5d9e-b6ca-4e29-a188-fb4169921f03`** (clean detached worktree SHA **`32d54c681cc0122be9d030d680bf57dd6a410427`**; **`42 ms` startup**, `257` assets — `5` uploaded / `236` reused, **`6364.70 KiB` / `1756.53 KiB` gzip**, **`GATE_C_ASSET_FILES=207 GATE_C_BAD_HITS=0`**, **`GATE_C_LIVE_CHUNKS=17 BAD_HITS=0`**, **`domains: []`**, **`ENABLE_LIVE_FINANCE` OFF**, `ENABLE_EXTERNAL_DELIVERY=false`, `LIVE_IMPORT_DISABLED` enforced, **`SUPABASE_SECRET_KEY` `secret_text` preserved**)
- **Diff vs Previous `7498ed98` (`3dd42ac`):** Only **4** runtime files (`frontend/src/app/admin/login-ids/page.tsx`, `frontend/src/app/api/v1/admin/login-identifiers/route.ts`, `frontend/src/lib/auth/login-id-eligibility.ts`, `frontend/src/server/operations/db.ts`) + **1** Playwright spec. Zero SQL changes.
- **Remote Non-Writing Verification on `8aec5d9e` (`225/225 PASS`, `0` retries):** **`193/193`** Phase 7 (`--expect-live-finance-off`, cold `/api/v1/health` `3,322ms`, warm `443ms`/`1,623ms`; re-probe `498ms`/`472ms`), **`21/21`** `verify-phase8-remote-guards.mjs`, **`11/11`** explicit Gate C probes (`anon list`/`auditOnly`/`profilesOnly`/`linkedRecordsFor` `401 private, no-store`, `limit=999` `422 private, no-store`, `/admin/login-ids` `307`, `school-id-login` x-origin `403` & email `422`, `learning` malformed anon `401`, `outbox` `503`, `payment-instructions` `403`), `GATE_C_LIVE_CHUNKS=17 BAD_HITS=0`.
- **Safe Rollback Target (if incident recovery explicitly authorized):** Restore **exact** immediately preceding **`7498ed98-aee7-4b37-a6af-403504e50114`** (`3dd42ac`). **NEVER** roll back to `f8670956` or `a6799908`.
- **Owner Private Checks on `8aec5d9e` (2026-12-31): `4/4 PASS`** — Admin Email + MFA `PASS`, `server-status 5/5` `PASS`, `/admin/login-ids` `PASS`, logout fresh `401` `PASS`.
- **Known Deferred Risks (NOT applied; require future `000031` + hosted backup first):** Atomic write+audit RPC (`writeAuditEventStrict` reports `auditWarning` separately today) and revoking unused recovery tokens on suspend/reactivate.

## Previous Deployed Version (2026-12-31 — Phase 8 `000030` / Worker `7498ed98`)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`7498ed98-aee7-4b37-a6af-403504e50114`** (`phase8/family-staff-mobile`, exact approved SHA **`3dd42ac37cb6d5da51dede242d697cbcda54d327`**; **`62 ms` startup**, `257` assets — `26` uploaded / `215` reused, **`6313.53 KiB` / `1743.39 KiB` gzip**, **`WORKER_ASSET_SCANNED_FILES=207 WORKER_SECRET_AND_LOCALHOST5000_HITS=0`**, **`liveChunksScanned=17 liveBadHits=0`**, **`domains: []`**, **`ENABLE_LIVE_FINANCE` OFF**, `ENABLE_EXTERNAL_DELIVERY=false`, `LIVE_IMPORT_DISABLED` enforced, **`SUPABASE_SECRET_KEY` `secret_text` preserved**)
- **Hosted Supabase (`pbabwsihoffmlujgykdp`, `eu-west-1`, Postgres `17.12.0.010`, Free plan):**
  - Applied **`20261231092958` `phase8_school_id_login`** (`sha256: e60b2787a3e9230b10f74abe9b7a9719bd86e1f10a5bb751abc89f4345ff45b8`) **once** (`41 → 42` entries) under the owner's one-time Option B staging waiver ([`free-plan-backup-and-recovery.md`](free-plan-backup-and-recovery.md)).
  - Verified: **`208/208` public tables RLS ON**, all `4` new tables `rls=true`, `login_id_policies=0`, `login_id_anon_auth_privs=0`, `idx_att_ops_actor_profile` present, all **`11/11` `public.p8_*` RPCs** (`3` from `000029` + `8` from `000030`) **`anon=false, auth=false, sr=true`**, hosted `generate_typescript_types` parity **`208/208` tables & `73/73` RPCs (`MISSING=[]`)**, unchanged counts & flags (`students=0`, `storage_objects=0`, `auth_users=1`, `verified_mfa_factors=1`, `hr_enabled=true`, `transport_enabled=true`, `14` OFF).
  - Advisor diff: Security `rls_enabled_no_policy` `75 → 79` (`+4` intentional default-deny server-only tables); Performance `unindexed_foreign_keys` `1 → 4` (`INFO` on new `app_private` FK columns), `unused_index` `542 → 551`.
- **Remote Non-Writing Verification on `7498ed98`:** **`193/193`** Phase 7 (`verify-preview-or-remote.mjs --phase7 --expect-live-finance-off`, cold `/api/v1/health` `2,246ms`, warm `1,057ms`/`1,549ms`), **`21/21`** `verify-phase8-remote-guards.mjs`, **`12/12`** `000030` checks (`school-id-login` cross-origin `403` / empty `422` / email rejections `422`, `school-id-recover` `422`, `admin/login-identifiers` `401 private, no-store`, `learning` malformed JSON anon **`401 private, no-store`**, `/admin/login-ids` `307`, `/auth/recover-id` `200`, `payment-instructions` `403`, `outbox/process` `503`), **`liveChunksScanned=17 liveBadHits=0`**.
- **Rollback Reference:** Prior `f8670956-cfe4-478b-82d4-f865aee31567` (`c925617` / `000029`) restores the multi-role leak & `localhost:5000` fallback, and `a6799908` restores the unreleased-feedback leak — prefer containment + additive forward repair.
- **Owner Private Verification on `7498ed98` (2026-12-31): `4/4 PASS`** — Admin Email + MFA `PASS`, `GET /api/v1/admin/server-status` (`5/5`) `PASS`, `/admin/login-ids` load `PASS`, Logout fresh `401` `PASS`. Gate C branch-only Login IDs Worker update proposal (NOT deployed): [`phase8-login-ids-worker-proposal.md`](phase8-login-ids-worker-proposal.md).

## Previous Deployed Version (2026-12-30 — Phase 8 Backend `000029`, Homework Integrity & D15 Atomic PO)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Deployment ID:** **`7cbbac1a-1929-4296-9042-70a2b963d6ec`** (`2026-12-30T16:39:24.230255Z`)
- **Active Version ID:** **`f8670956-cfe4-478b-82d4-f865aee31567`** (`phase8/family-staff-mobile`, exact approved SHA **`c925617101544b2ef7b80b925582583e02850918`**; **`72 ms` startup**, `255` assets — `3` uploaded / `236` reused, **`6256.32 KiB` / `1731.56 KiB` gzip**, **`CLIENT_ASSET_SECRET_HITS=0`** across `205` scanned files, server bundle `realSecretHits=0`, **`domains: []`**, **`ENABLE_LIVE_FINANCE` OFF**, `ENABLE_EXTERNAL_DELIVERY=false`, `LIVE_IMPORT_DISABLED` enforced, `compatibility_date: 2026-12-20`, `compatibility_flags: ["nodejs_compat"]`, `placement: {}`)
- **Encrypted Secret Binding:** **`SUPABASE_SECRET_KEY` (`type: "secret_text"`)** verified preserved before and after deploy via Cloudflare MCP (`cf deploy --prebuilt`, NO `--force`).
- **Recovery Safety Note (Do NOT Auto-Rollback to `a6799908`):** Previous deployment `0bd4df9b-0407-40da-a7b8-46170c3aeb8b` / Version **`a6799908-f39c-4ddb-9fdc-79c079224287`** (`acd7e19`) **restores the confirmed unreleased-feedback privacy leak (`oldReplayLeakedUnreleasedNote=true`)** and removes SHA-256 `409 IDEMPOTENCY_KEY_CONFLICT`, `409 FEEDBACK_ALREADY_RELEASED`, atomic D15 PO locking, and invoice post-read `school_id` guards. Prefer containment + forward repair (`000030_*.sql` / patched Worker) instead of reverting to `a6799908`. Earlier reference: `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb`.
- **Hosted Supabase (`pbabwsihoffmlujgykdp`, `eu-west-1`, Postgres `17.12.0.010`):**
  - Applied **`20261230163739` `phase8_homework_idempotency_and_d15`** (exact SQL of `20261231000029_phase8_homework_idempotency_and_d15.sql`, `sha256: daa6025bd954e87b2aeb0347e26e1baa34100da53dc00da05b95a66c44d8d638`) **once** (`40 → 41` migration entries).
  - Verified: **`207/207` public RLS ON**, `assignment_submissions.{payload_hash, file_sha256}` nullable `text` + both `char_length = 64` `CHECK` constraints, `uq_asg_sub_idem` unchanged, all 3 `p8_*` `SECURITY DEFINER` RPCs (`search_path=""`) **`anon_exec=false`, `auth_exec=false`, `sr_exec=true`**, hosted `generate_typescript_types` parity (`207/207` tables, `65/65` RPCs, `0` diffs), unchanged flags (`hr_enabled=true`, `transport_enabled=true`, `external_ai_disabled=true`, `manual_payments_only=true`, `public_self_signup_disabled=true`, remaining `14` `false`) and unchanged counts (`schools=1`, `branches=1`, `roles=24`, `permissions=117`, `role_permissions=303`, `students=0`, `assignment_submissions=0`, `purchase_orders=0`, `auth_users=1`, `memberships=1`, `audit_events=35`).
  - Recovery/WAL preflight: `wal_level=logical`, `archive_mode=on`, `pg_stat_archiver`: `archived_count=205`, `failed_count=0`, `last_archived_time=2026-12-30T11:19:32.340347+00:00`. (Note: Supabase Dashboard backup/PITR retention UI toggle is outside the project-scoped MCP token.)
  - Advisor diff before → after: **`0` new findings** (`rls_enabled_no_policy` `75→75`, `anon_security_definer_function_executable` `1→1`, `authenticated_security_definer_function_executable` `29→29`, `auth_leaked_password_protection` `1→1`, `unindexed_foreign_keys` `1→1`, `unused_index` `542→542`, `health: []`).
- **Remote Non-Writing Verification:**
  - `verify-preview-or-remote.mjs --phase7 --expect-live-finance-off`: **`193/193 PASS`** (cold `/api/v1/health` **`1,629 ms`**, warm **`377 ms` / `388 ms`**; immediate post-deploy probe `2,189 ms` cold / `522–542 ms` warm, `supabaseConfigured: true`, `supabaseReachable: true`, `deliveryMode: "disabled"`, `CF-RAY` `SIN`/`CDG`/`MRS`).
  - **7/7 Phase 8 remote guards (`401 private, no-store`):** `GET /api/v1/mobile/capabilities`, `GET /api/v1/me/devices`, `POST /api/v1/me/devices`, `GET /api/v1/attendance/sessions`, `GET /api/v1/me/invoices`, `POST /api/v1/learning` (valid RFC-4122 v4 UUID; plus `GET /api/v1/learning`), `POST /api/v1/staff/inventory` (plus `GET /api/v1/staff/inventory`).
  - Additional checks: `POST /api/v1/payment-instructions` → **`403 FINANCE_LIVE_DISABLED`** (`private, no-store`), `POST /api/v1/internal/outbox/process` → **`503 SCHEDULER_DISABLED`** (`no-store`), `GET /api/v1/webhooks/whatsapp` → `503`, `GET /api/v1/finance/claims` / `POST /api/v1/attendance/sessions` / `POST /api/v1/registry/imports` / `GET /api/v1/admin/server-status` → `401 private, no-store`.
  - **Authenticated AAL2 `GET /api/v1/admin/server-status` (`5/5`): `PASS` (owner-supplied 2026-12-30T16:48:13.089Z, `requestId`: `eb1b193b-1d23-4c0a-91ea-d878ab99e9ba`).** Live read-only `verify-phase8-remote-guards.mjs --expect-live-finance-off` also re-verified **`21/21 PASS`** against `f8670956`.
- **Non-Blocking Findings (FIXED on branch `3dd42ac`, NOT yet deployed):** (1) `POST /api/v1/learning` validated Zod before auth on `f8670956` (`422` anon malformed UUID) — fixed on `3dd42ac` (`401` anon); (2) `http://localhost:5000/api` axios fallback baked into `f8670956`'s `assets/C6r4ccw6.js` from `NEXT_PUBLIC_API_URL` in `frontend/src/lib/api.ts` — removed on `3dd42ac` (`SCANNED_FILES=207 CLIENT_ASSET_SECRET_AND_LOCALHOST5000_HITS=0`); (3) `placement: {}` bounces across `SIN`/`CDG`/`MRS` vs `eu-west-1` DB.
- **CI Evidence:** [`52788804982`](https://github.com/infinity-me/SKP-SPS/actions/runs/52788804982) (`4/4` GREEN on `c925617`) & [`52788805077`](https://github.com/infinity-me/SKP-SPS/actions/runs/52788805077) (`2/2` GREEN on `c925617`, `COMMITTED_TYPES_EXACT_MATCH=true`, `117/117` E2E, `22/22` Playwright, `146/146` unit, `6/6` rollback/pre-`000029` rehearsal). Mobile `v0.1.4` APKs remain pinned to `23ef94d` (`52771931279`).

## Previous Deployed Version (2026-12-30 — Phase 8.1 Mobile Contracts `000028`, API Fixes & `v0.1.1`)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Deployment ID:** **`0bd4df9b-0407-40da-a7b8-46170c3aeb8b`** (`2026-12-30T06:01:04Z`)
- **Active Version ID:** **`a6799908-f39c-4ddb-9fdc-79c079224287`** (`phase8/family-staff-mobile`, CI-verified `acd7e19`; **`56 ms` startup**, `255` assets — `8` uploaded / `231` reused, **`6245.04 KiB` / `1729.69 KiB` gzip**, **`CLIENT_ASSET_SECRET_HITS=0`**, `domains: []`, **`ENABLE_LIVE_FINANCE` OFF**, `ENABLE_EXTERNAL_DELIVERY=false`)
- **Encrypted Secret Binding:** **`SUPABASE_SECRET_KEY` (`type: "secret_text"`)** verified preserved before and after deploy via Cloudflare MCP (never pass `--force`).
- **Rollback Version IDs:** **`ddf8f63c-c2a9-4476-b3c8-68de68e73cdb` (Phase 7 closeout)**, `bb266767-5fed-4c8a-814d-a0f0fbde79e2` (Phase 7 initial), `f8aaf026-8e73-4ee0-ac1f-5e6caeea9681` (Phase 6)
- **Hosted Supabase:** `pbabwsihoffmlujgykdp` at **`40` migration entries** (`phase8_mobile_tables_and_rev` + `phase8_mobile_attendance_v2_rpcs`, matching reviewed `20261231000028_phase8_mobile_contracts.sql` SHA-256 `3E7B7F03B54DAB629C490CD8FC60BCE0769448477D47318D198A208DBC54ED82` split into two additive calls after a single-call MCP timeout) — **`207/207` public RLS ON**, `p8_anon_any=0`, `p8_sr_delete=0`, `att_ops_auth_write=0`, `rpc_bad_grants=0`, `rpc_auth_exec=2`, `flags_on_count=5` unchanged (`hr_enabled=true`, `transport_enabled=true`, 11 dept flags OFF), `students=0`, `auth_users=1`; `packages/database-types/src/index.ts` synced (`488,857` bytes, `TYPES_TSC_EXIT=0`).
- **Remote Verification:** **`200/200 PASS`** (`193/193` `--phase7 --expect-live-finance-off` — cold `/api/v1/health` **`1,853 ms`**, warm **`271 ms` / `325 ms`** — plus **`7/7`** Phase 8 remote guards: `capabilities`, `devices`, `inbox?scope=staff`, `exams`, `student/overview` `401 private, no-store`, malformed Bearer `401`, mixed Cookie+Bearer `400`).
- **CI Evidence:** [`52689291340`](https://github.com/infinity-me/SKP-SPS/actions/runs/52689291340) (`4/4` GREEN on `acd7e19`), [`52689291468`](https://github.com/infinity-me/SKP-SPS/actions/runs/52689291468) (`32/32` steps GREEN on `acd7e19`), [`52681681119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52681681119) (`3/3` GREEN on `b2d53e8`, identical mobile source).

## Previous Deployed Version (2026-12-29 — Phase 7 Closeout `R1`–`R6`, Migration `000027`, Full Dept UIs)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`ddf8f63c-c2a9-4476-b3c8-68de68e73cdb`** (`phase7/acceptance-closeout`, CI-verified `ef437ec` + synced `484,313`-byte DB types + `staff/inventory/page.tsx` button layout fix + `p7-closeout-e2e.mjs` `principal` role fix; **`44 ms` startup**, `255` assets — `21` uploaded / `218` reused, **`6210.94 KiB` / `1720.93 KiB` gzip**, **`CLIENT_ASSET_SECRET_HITS=0`**, `domains: []`, **`ENABLE_LIVE_FINANCE` OFF**, `ENABLE_EXTERNAL_DELIVERY=false`)
- **Encrypted Secret Binding:** **`SUPABASE_SECRET_KEY` (`type: "secret_text"`)** verified preserved before and after deploy (`cf workers secrets list --worker skp-school-os-staging`). Do **NOT** pass `--force` on `cf deploy` and do **NOT** run `cf workers versions list`.
- **Rollback Version IDs:** **`bb266767-5fed-4c8a-814d-a0f0fbde79e2` (Phase 7 initial)**, `f8aaf026-8e73-4ee0-ac1f-5e6caeea9681` (Phase 6), `aa5c2a91-65b3-4a1c-a06e-8d63afecccec` (Phase 5), `e6dafc54-a409-4fef-b663-fdfba99a21b3` (Phase 4 `C1`–`C5`)
- **Hosted Supabase:** `pbabwsihoffmlujgykdp` at **`38` migration entries** (`phase7_closeout_hardening` `000027` applied — **`205/205`** public RLS ON, `p7_closeout_rpc_sr=8`, `p7_closeout_rpc_bad=0`, **`24/117/303`**, **`19` flags**, `admin_creep=0`, **`0` performance warnings**, `health: []`, `students=0, invoices=0, payments=0, auth_users=1, audit_events=35`; preserved owner's pre-existing `hr_enabled=true` & `transport_enabled=true`, remaining **11** dept flags strictly `false`).
- **Remote `--phase7 --expect-live-finance-off` Verifier:**
  - Run #1 (immediately post-deploy): `192/193` (1 transient 30s timeout on `GET /contact`; cold `/api/v1/health` `2,957 ms`, warm `1,223 ms` / `1,210 ms`).
  - Run #2 (full rerun): **`193/193 PASS`** (cold `/api/v1/health`: **`1,660 ms`**; warm1: **`430 ms`**; warm2: **`424 ms`**; `GET /contact`: `200`, `647 ms`).
  - Additional anonymous guard checks: `CERT_PDF_ANON` (`/api/v1/staff/certificates/.../pdf`), `STORE_ANON` (`/api/v1/staff/store`), and `MGMT_CSV_ANON` (`/api/v1/management/academics?export=summary_csv`) all returned **`401 private, no-store`**.
- **CI Evidence:** [`52566681559`](https://github.com/infinity-me/SKP-SPS/actions/runs/52566681559) (`4/4`) & [`52566681574`](https://github.com/infinity-me/SKP-SPS/actions/runs/52566681574) (**`30/30` steps GREEN** on `ef437ec`: `13/13` Phase 7 Closeout E2E, `6/6` smoke browser, `12/12` dept closeout browser; final CI re-run follows commit of types + inventory button polish + `p7-closeout-e2e.mjs` + docs).

## Previous Deployed Version (2026-12-29 — Phase 7 Department Staff Portals, Management & `C1`–`C5`)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`bb266767-5fed-4c8a-814d-a0f0fbde79e2`** (`phase7/staff-portals-management`, `097c5f8` + live-schema fixes in `management/academics/route.ts` & `000026` + synced `481,255`-byte DB types; **`71 ms` startup**, `255` assets — `50` uploaded / `189` reused, **`6050.90 KiB` / `1688.53 KiB` gzip**, **`CLIENT_ASSET_SECRET_HITS=0`**, `domains: []`, **`ENABLE_LIVE_FINANCE` OFF**, `ENABLE_EXTERNAL_DELIVERY=false`, **all 13 department flags `false`**)
- **Encrypted Secret Binding:** **`SUPABASE_SECRET_KEY` (`type: "secret_text"`)** verified preserved before and after deploy (`cf workers secrets list --worker skp-school-os-staging`). Do **NOT** pass `--force` on `cf deploy`.
- **Rollback Version IDs:** **`f8aaf026-8e73-4ee0-ac1f-5e6caeea9681` (Phase 6)**, `aa5c2a91-65b3-4a1c-a06e-8d63afecccec` (Phase 5), `e6dafc54-a409-4fef-b663-fdfba99a21b3` (Phase 4 `C1`–`C5`)
- **Hosted Supabase:** `pbabwsihoffmlujgykdp` at **`37` migration entries** (`phase7_rbac_flags_and_departments`, `phase7_hostel_health_certs_activities_approvals_rpcs`, `phase7_rbac_roles_perms_and_flags`, `phase7_rbac_grants`; **`205/205`** public RLS ON, **`24/117/303`**, **`19` flags / `0` dept flags ON**, `admin_creep=0`, `p7_anon_any=0`, `p7_sr_delete=0`, `p7_append_upd=0`, `p7_auth_unexpected=0`, `p7_rpc_bad=0`, **`4` private buckets**, **`0` performance warnings**, `health: []`, `unused_index: 558 INFO`, `students=0, invoices=0, payments=0, auth_users=1, academic_years=1, classes=2, audit_events=31`).
- **Pre-Deploy Schema Bug Fixes Caught:** Removed non-existent `.eq("status","posted")` on `payments`, fixed `refunds.status='refunded'`, `payment_claims.status IN ('submitted','reviewing','clarification')`, `invoices.state IN ('open','partial')` (both `management/academics/route.ts` and `000026` `p7_check_student_obligations`), and `admission_applications` → `applications`.
- **Remote `--phase7 --expect-live-finance-off` Verifier:** **`193/193 PASS`** (Cold `/api/v1/health`: **`3,515 ms`**; Warm1: **`2,097 ms`**; Warm2: **`1,216 ms`**; all 14 Phase 7 private APIs `401 private, no-store`; all 13 Phase 7 SSR pages `307 private, no-store`; `/verify-certificate` `200` + invalid/unknown code `404 no-store`; unconfigured webhook/outbox `503 no-store`; live-finance-off & anon receipt `403 private, no-store`).
- **CI Evidence:** [`52540048000`](https://github.com/infinity-me/SKP-SPS/actions/runs/52540048000) (`4/4`) & [`52540048040`](https://github.com/infinity-me/SKP-SPS/actions/runs/52540048040) (`26/26` steps GREEN on `097c5f8` — final CI re-run follows commit of `management/academics/route.ts` + `000026` + synced DB types).

## Previous Deployed Version (2026-12-29 — Phase 6 Communications, School Assistant & `U1`–`U6` UI)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`f8aaf026-8e73-4ee0-ac1f-5e6caeea9681`** (`phase6/communications-school-bot`, CI verified `d59d4d8` + synced `338,433`-byte DB types; **`47 ms` startup**, `240` assets, `5711.50 KiB` / `1632.73 KiB` gzip, **`CLIENT_ASSET_SECRET_HITS=0`**, `domains: []`, **`ENABLE_LIVE_FINANCE` OFF**, `ENABLE_EXTERNAL_DELIVERY=false`)
- **Encrypted Secret Binding:** **`SUPABASE_SECRET_KEY` (`type: "secret_text"`)** verified preserved before and after deploy (`cf workers secrets list --worker skp-school-os-staging`). Do **NOT** pass `--force` on `cf deploy`.
- **Rollback Version IDs:** `aa5c2a91-65b3-4a1c-a06e-8d63afecccec` (Phase 5), `e6dafc54-a409-4fef-b663-fdfba99a21b3` (Phase 4 `C1`–`C5`), `72fd9d84`, `358c2609`, `7ea50d2b`
- **Hosted Supabase:** `pbabwsihoffmlujgykdp` at **`33` migration entries** + **[`phase6-hosted-drop-cleanup.sql`](phase6-hosted-drop-cleanup.sql) APPLIED & VERIFIED** (`139/139` public RLS ON, **`22/72/183`**, `admin_creep=0`, `unindexed_foreign_keys` `5 → 0`, **`duplicate_index` `18 → 0`**, **`multiple_permissive_policies` `2 → 0`**, **`unused_index` `408 → 372` `INFO`**, **`0` performance warnings**, `health: []`, `bot_answers_status_check` & `notification_outbox_status_check` + 7 tightened policies live, `p6_anon_write=0`, `p6_sr_delete=0`, `append_only_sr_update=0`, `rpc_bad_grants=0`, `students=0`, `invoices=0`, `payments=0`, `auth_users=1`, `audit_events=18`).
- **Owner Private Admin + MFA Walkthrough & `server-status` (`2026-12-29T13:05:46.336Z`):** **DONE** (`requestId`: `f087d237-336f-4389-9d2d-ebcd06d50dcb` — `serverKeyConfigured: true`, `keySlot: "secret_key"`, `serverDbReachable: true`, `privateStorageReachable: true`, `externalDeliveryEnabled: false`).
- **CI Evidence:** [`52524743367`](https://github.com/infinity-me/SKP-SPS/actions/runs/52524743367) (`4/4`) & [`52524743211`](https://github.com/infinity-me/SKP-SPS/actions/runs/52524743211) (`25/25` steps GREEN on `69303b6`; prior [`52519855073`](https://github.com/infinity-me/SKP-SPS/actions/runs/52519855073) & [`52519852828`](https://github.com/infinity-me/SKP-SPS/actions/runs/52519852828) on `d59d4d8`: `000001..000024` replay, `000017→000024` upgrade, `291` bootstrap, `6/6` SQL RLS, T15 restore, `24/24` Auth, `18/18` Registry, `8/8` P3, `9/9` P4, `7/7` P5, **`7/7` Phase 6 E2E**, **`5/5` Playwright signed-in browser E2E**, `102/102` unit tests, `161/161` enabled + `163/163` disabled preview).
- **Remote `--phase6 --expect-live-finance-off` Verifier:** **`163/163 PASS`** (rerun after initial post-deploy transient client blip `157/163` where the first 6 requests timed out / failed to connect; Cold `/api/v1/health`: **`6,330 ms`**; Warm1: **`1,050 ms`**; Warm2: **`709 ms`**; `GET /`: `1,814 ms`; `GET /api/v1/public/school`: `851 ms`; `GET /api/v1/public/calendar`: `354 ms`; `POST /api/v1/bot/respond (actionLabel)`: `200` `1,133 ms`; `422` oversized / `415` content-type / `422` handoff no-consent; `503` unconfigured WhatsApp webhook & outbox processor; all 4 Phase 6 private APIs `401 private, no-store`; all 3 Phase 6 SSR pages `307 private, no-store`; live-finance-off & anon receipt `403 private, no-store`).

## Previous Deployed Version (2026-12-29 — Phase 5 Academics, Teacher & Family + `F-A`–`F-F`)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`aa5c2a91-65b3-4a1c-a06e-8d63afecccec`** (`phase5/academics-teacher-family`, CI verified `e6eea16` + synced `307,714`-byte DB types; **`32 ms` startup**, `234` assets, `74` uploaded incl. `/fonts/NotoSansDevanagari-Regular.ttf`, `5538.38 KiB` / `1594.37 KiB` gzip, **`CLIENT_ASSET_SECRET_HITS=0`**, `domains: []`, **`ENABLE_LIVE_FINANCE` OFF**, `ENABLE_EXTERNAL_DELIVERY=false`)
- **Encrypted Secret Binding:** **`SUPABASE_SECRET_KEY` (`type: "secret_text"`)** verified preserved before and after deploy (`cf workers secrets list --worker skp-school-os-staging`). Do **NOT** pass `--force` on `cf deploy`.
- **Rollback Version IDs:** `e6dafc54-a409-4fef-b663-fdfba99a21b3` (Phase 4 `C1`–`C5` + zoom fix), `72fd9d84-7fd7-4349-9b08-7197b6a0f997`, `358c2609-54e1-48c6-8c56-6afefee1ce49`, `7ea50d2b-dbd6-4461-9ec6-264e674bd403`
- **Hosted Supabase:** `pbabwsihoffmlujgykdp` at **`29` migration entries** (`000021` + `000022` applied as `20261229103730`..`20261229104020`; `128/128` public RLS ON, `22/65/156`, `0` admin creep, `academic-files` private, `p5_sr_delete=0`, `append_only_sr_update=0`, `rpc_bad_grants=0`, `health` `0` issues)
- **Remote `--phase5 --expect-live-finance-off` Verifier:** **`150/150 PASS`** (Cold `/api/v1/health`: **`2,371 ms`**; Warm1: **`1,152 ms`**; Warm2: **`1,126 ms`**; `/fonts/NotoSansDevanagari-Regular.ttf`: `200`; all 11 Phase 5 APIs: `401 private, no-store`; all 11 Phase 5 SSR pages: `307 private, no-store`; anon receipt: `403 private, no-store`; live-finance-off POSTs: `403 private, no-store`)
- **Chrome CDP (`Chrome/159.0.8154.113`):** **`13/13 PASS`** (`/`, `/login` at `320/390/768/1440px`, `/pay-fees` EN/HI + `720x450@2x` 200% zoom, Hindi reload persistence, and real-browser redirects for `/teacher`, `/parent`, `/staff/exams`, `/management`; `overflow=false`, `brokenImgs=0`, `me401=0`, `httpErr=0`, `consoleErr=0`, `exc=0`, `liveQr=false`, `fabOverlap=false`)
- **CI Evidence:** [`52501870134`](https://github.com/infinity-me/SKP-SPS/actions/runs/52501870134) (`4/4`) & [`52501870119`](https://github.com/infinity-me/SKP-SPS/actions/runs/52501870119) (ALL steps **100% GREEN** on `e6eea16`: `24/24` Auth, `18/18` Registry, `8/8` P3, `9/9` P4, `7/7` P5 `A01`–`A18`, `81/81` unit, `148/148` + `150/150` preview)

## Previous Deployed Version (2026-12-29 — Phase 4 Corrections & Acceptance `C1`–`C5`)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`e6dafc54-a409-4fef-b663-fdfba99a21b3`** (`d969264` + 200%-zoom `ChatWidget`/`/pay-fees` gutter fix + synced `238,269`-byte DB types; `48 ms` startup, `215` assets, `4047.75 KiB` / `1011.61 KiB` gzip, `CLIENT_ASSET_SECRET_HITS=0`, `domains: []`, `ENABLE_LIVE_FINANCE` **OFF**, `ENABLE_EXTERNAL_DELIVERY=false`)
- **Encrypted Secret Binding:** **`SUPABASE_SECRET_KEY` (`type: "secret_text"`)** verified preserved before and after deploy (`cf workers secrets list --worker skp-school-os-staging`). **Owner AAL2 `/api/v1/admin/server-status` (`2026-12-29T06:35:52.821Z`, `requestId`: `6bf0ec23-bda1-4b86-b456-25160a1cd558`) confirmed:** `serverKeyConfigured: true`, `keySlot: "secret_key"`, `serverDbReachable: true`, `privateStorageReachable: true`, `externalDeliveryEnabled: false` (fixed by migration `000020`, `3d6edd0`, CI `52465059558` & `52465059547` GREEN). Do **NOT** pass `--force` on `cf deploy`. (`FINANCE_VAULT_KEY` / `FINANCE_VAULT_KEYS_JSON` are optional encrypted secrets needed by name only before enabling live bank-transfer full-account reveal.)
- **Rollback Version IDs:** `72fd9d84-7fd7-4349-9b08-7197b6a0f997` (pre-zoom-fix `C1`–`C5`), `358c2609-54e1-48c6-8c56-6afefee1ce49` (`f44b68c`), `7ea50d2b-dbd6-4461-9ec6-264e674bd403` (`aac20bf`)
- **Hosted Supabase:** `pbabwsihoffmlujgykdp` at **`23` migration entries** (`000019` applied as `20261228182043`, `20261228182119`, `20261228182233`; `101/101` public RLS ON, `0` unindexed FKs on new tables, `9/9` new RPCs `authenticated`-only, legacy `finance_close_or_reopen_period` revoked)
- **Remote `--phase4 --expect-live-finance-off` Verifier:** **`127/127 PASS`** (Cold `/api/v1/health`: `2,854 ms`; Warm1: `1,043 ms`; Warm2: `952 ms`; prior `72fd9d84` run measured `1,352 ms` / `238 ms` / `317 ms`; anon `GET /api/v1/receipts/...`: **`403 private, no-store`**; `POST /api/v1/payment-instructions` & `/payment-claims`: **`403`**; `POST /api/v1/payment-instructions/.../reveal-bank` anon & CSRF: **`403 private, no-store`**)
- **Chrome CDP (`Chrome/159.0.8154.113`):** **`8/8 PASS`** (`fabOverlap=false` across all 7 viewports incl. `720x450@2x`, `me401=0`, `httpErr=0`, `consoleErr=0`, `exc=0`, `brokenImgs=0`, `overflow=false`, `liveQr=false`, Hindi reload persisted)
- **CI Evidence:** [`52355860341`](https://github.com/infinity-me/SKP-SPS/actions/runs/52355860341) (`4/4`) & [`52355860259`](https://github.com/infinity-me/SKP-SPS/actions/runs/52355860259) (`20/20` steps, `8/8` Finance E2E incl. `C1_TWO_DAY_EXACT` + IST boundary + custody deposit + 56-line journal CSV)

## Previous Deployed Version (2026-12-28 — Phase 4 Finance & Manual Verification `f44b68c`)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`358c2609-54e1-48c6-8c56-6afefee1ce49`** (commit `f44b68c`, `51 ms` startup, `210` assets, `3957.44 KiB` / `994.19 KiB` gzip, `domains: []`, `ENABLE_LIVE_FINANCE` **OFF**, `ENABLE_EXTERNAL_DELIVERY=false`)
- **Rollback Version ID:** **`7ea50d2b-dbd6-4461-9ec6-264e674bd403`** (`aac20bf`, Phase 3 completion; dashboard v7 `bdb4e40d` bypassed because it stored `SUPABASE_SECRET_KEY` as `plain_text`)
- **Hosted Supabase:** `pbabwsihoffmlujgykdp` at **`20` migration entries** (`000018` applied as `20261228170504` `phase4_finance_schema`, `20261228170800` `phase4_finance_posting_rpcs`, `20261228171058` `phase4_finance_rls_and_ops_rpcs`; `97/97` public RLS ON, `0` `anon` privileges & `0` `authenticated` write grants on 29 finance tables, `8/8` `public.finance_*` RPCs `authenticated`-only, `0` unindexed FKs)
- **Remote `--phase4 --expect-live-finance-off` Verifier:** **`126/127 PASS`** (Cold `/api/v1/health`: `2,606 ms`; Warm1: `592 ms`; Warm2: `1,631 ms`; `POST /api/v1/payment-instructions` & `/payment-claims`: **`403`**; sole `FAIL`: anon `GET /api/v1/receipts/...` returned **`503 SERVICE_UNAVAILABLE` (`private, no-store`)** because `SUPABASE_SECRET_KEY` is currently unset after removing the `plain_text` dashboard var)
- **Chrome CDP (`Chrome/159.0.8154.113`):** **`10/10 PASS`** (`me401=0`, `httpErr=0`, `consoleErr=0`, `exc=0`, `brokenImgs=0`, `overflow=false`, `liveQr=false`, Hindi reload persisted, A4 PDF `282,965` bytes)
- **URGENT Security Action (`SUPABASE_SECRET_KEY`):** Dashboard version `bdb4e40d` stored `SUPABASE_SECRET_KEY` as `plain_text` (NOT encrypted `secret_text`) and its value appeared in `cf deploy` conflict-diff stdout. Version `358c2609` removed it from the active Worker (`cf workers secrets list` = `[]`). Owner MUST: (1) revoke & regenerate `SUPABASE_SECRET_KEY` in Supabase `pbabwsihoffmlujgykdp`, (2) delete any old `plain_text` variable if reappearing in dashboard, (3) run `cd frontend && npx cf workers secrets put SUPABASE_SECRET_KEY --worker skp-school-os-staging` privately, and (4) inspect `GET /api/v1/admin/server-status` privately with AAL2. **Never run `cf workers versions list` again on any Worker containing `plain_text` vars.**
- **CI Evidence:** [`52342317772`](https://github.com/infinity-me/SKP-SPS/actions/runs/52342317772) (`4/4`) & [`52342317982`](https://github.com/infinity-me/SKP-SPS/actions/runs/52342317982) (`20/20` steps, `7/7` Finance E2E + `13-FINANCE.md` worked example).

## Previous Deployed Version (2026-12-28 — Phase 3 Completion `aac20bf`)

- **Worker:** `skp-school-os-staging` · **URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** `7ea50d2b-dbd6-4461-9ec6-264e674bd403` (commit `aac20bf`, `78 ms` startup, `204` assets, `3707.98 KiB` / `933.06 KiB` gzip)
- **Rollback Version ID:** `9bd439ba-e30d-499b-a273-d5c3d4988814` (`hero-66cb13a`); prior rollbacks: `0c2ed33e-2c17-4ba7-874a-2d920ce53a78` (`phase3-f038d37`), `8789aca9-0dbf-448d-9347-6a62972ce2c9` (`office-ui-8c93517`)
- **Hosted Supabase:** `pbabwsihoffmlujgykdp` at **`17/17`** migrations (`phase3_completion` applied after CI green; `85/85` public RLS ON, `0` unindexed FKs)
- **Remote `--phase3` Verifier:** **`113/113 PASS`** (Cold `/api/v1/health`: `1,592 ms`; Warm: `379–392 ms`; `/api/v1/admissions/intakes`: `240 ms` without service key; SSR Hindi cookie `lang="hi"` verified)
- **Worker Secrets (`npx cf workers secrets list`):** **`[]` (MISSING)** — Owner action required privately: `cd frontend && npx cf workers secrets put SUPABASE_SECRET_KEY --worker skp-school-os-staging` (do **not** set both `SUPABASE_SECRET_KEY` and `SUPABASE_SERVICE_ROLE_KEY`; do **not** share keys in chat).
- **CI Evidence:** [`52313518505`](https://github.com/infinity-me/SKP-SPS/actions/runs/52313518505) & [`52313518449`](https://github.com/infinity-me/SKP-SPS/actions/runs/52313518449) (100% GREEN).

## Target Staging Worker

- **Worker Name:** `skp-school-os-staging`
- **Expected Staging URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Config File:** [`frontend/cloudflare.config.ts`](../../frontend/cloudflare.config.ts) (`vinext` + `cf@1.2.0`, `compatibilityDate: "2026-12-20"`, `compatibilityFlags: ["nodejs_compat"]`, `workersDev: true`, `previewUrls: true`, Observability Logs + Traces + Issues enabled with `redactQueryString: true`).
- **Cloudflare Account:** `983f1497bd9c7601f70d9dc6342027c2` (`Mauryaman2005@gmail.com's Account`)
- **Production Domain (NOT attached yet):** `skpsps.in` (pending zone ID `d548e117b511dbfcedb6168db74a8063`, assigned NS `cheryl.ns.cloudflare.com`, `houston.ns.cloudflare.com`).

> **Hard Safety Boundary:** During staging, do **NOT** attach `skpsps.in` or `www.skpsps.in`, do **NOT** change GoDaddy nameservers, do **NOT** delete legacy Vercel projects (`skp-sps`, `skpsps`), Render, or Neon, and do **NOT** touch unrelated Workers (`businnexx`, `businnex-api-gateway`). Keep `ENABLE_EXTERNAL_DELIVERY=false`.

## Verified Local Build & Dry-Run Metrics (2026-12-21)

- `npx next typegen`: exit `0`
- `npx tsc --noEmit`: exit `0`
- `npm run build:vinext`: exit `0` (RSC + SSR + Client bundles built cleanly)
- `npm run build` (`next build` Turbopack 16.2.2): exit `0` (`47/47` static + `19` dynamic + `ƒ Proxy`)
- `npx cf deploy --dry-run --prebuilt`: exit `0`
  - Static assets: **`170` files** (`frontend/.cloudflare/output/v1/workers/default/assets`)
  - Worker upload size: **`3222.96 KiB` raw / `842.67 KiB` gzip**
  - Bindings: `env.ASSETS` (`Assets`)

## P1.6 Latency Decomposition & Bundle Update (2026-12-21)

- **Bundle (`npx cf deploy --dry-run --prebuilt`):** exit `0` — **`180` assets**, **`3409.80 KiB` raw / `884.63 KiB` gzip**, binding `env.ASSETS`. Client asset secret scan: **CLEAN** (zero `sb_secret_`, `service_role`, `GROQ_API_KEY`, `GEMINI_API_KEY`, or `GOOGLE_CLIENT_SECRET`).
- **Measured Cold-Start Breakdown (India → `eu-west-1` Supabase `pbabwsihoffmlujgykdp`):**
  - Direct Supabase HTTP (NO Worker / NO `vinext`): `#1 = 2,209ms` (cold DNS + TLS + `eu-west-1` RTT + DB), `#2 = 878ms`, `#3 = 894ms` (PowerShell `Invoke-WebRequest`).
  - Local `workerd` boot time (`vite preview`): `17,917ms` (dev preview server start, not production Worker runtime).
  - Local `workerd` cold `GET /api/v1/health` (1st request): **`7,172ms`** (`~4.96s` Worker/vinext isolate cold-init on top of `~2.21s` cold DNS/TLS/DB).
  - Local `workerd` warm `GET /api/v1/health` (#2 / #3): **`291ms` / `295ms`** (matches `public/school` `301ms`, `public/notices` `324ms`, `public/calendar` `376ms`).
  - Zero-DB Worker middleware/API routes (`401` / `307` / `403`): **`21–81ms`**.
- **25/25 P1.6 local `workerd` checks passed** (all 8 `/api/v1/admin/*` return `401` + `Cache-Control: no-store, private`; cross-origin `PATCH /api/v1/admin/institution` returns `403`; all 5 `/admin/{setup,institution,academics,roles,audit}` return `307 /login?next=...` + `no-store, private`; `/gallery` & `/store` return `200` with zero missing `hero-pattern.png`).

## Local `workerd` Cold-Start vs. Warm Latency Audit (2026-12-21)

Measured directly against local `npx vite preview --host 127.0.0.1 --port 4189` hitting live hosted Supabase `skpsps` (`pbabwsihoffmlujgykdp`, `eu-west-1`) — **no warmup skipped or concealed**:

| Endpoint | Status | First (Cold) | Warm | Cache-Control |
| :--- | :---: | :---: | :---: | :--- |
| `GET /api/v1/health` | `200` | **`8,475ms`** | `404ms` / `396ms` | `no-store` |
| `GET /api/v1/public/school` | `200` | `374ms` | `340ms` | `no-store` |
| `GET /api/v1/public/notices` | `200` | `303ms` | — | `public, s-maxage=60, stale-while-revalidate=300` |
| `GET /api/v1/public/calendar` | `200` | `301ms` | — | `public, s-maxage=300, stale-while-revalidate=600` |
| `GET /` (SSR) | `200` | `895ms` | — | `no-store, must-revalidate` |
| `GET /about`, `/admission`, `/contact`, `/login` | `200` | `69–85ms` | — | `no-store, must-revalidate` |
| `GET /api/v1/me`, `/permissions`, `/children`, `/auth/mfa` | `401` | `22–35ms` | — | `no-store` (`no-store, private` on `/auth/mfa`) |
| `POST /api/v1/bot/respond` (EN / HI / private) | `200` | `1,116ms` / `819ms` / `330ms` | — | `no-store` |
| `POST /api/v1/payment-claims/validate` (forged) | `422` | `30ms` | — | `no-store, must-revalidate, no-cache, max-age=0, private` |
| `POST /api/v1/auth/login` (cross-origin / headerless) | `403` | `48ms` / `32ms` | — | `no-store` |
| `POST /api/v1/auth/logout` (cross-origin) | `403` | `38ms` | — | `no-store` |
| `GET /dashboard`, `/admin`, `/student`, `/teacher` | `307` → `/login` | `22–33ms` | — | `no-store, max-age=0, private` |

### Cold-Start & Placement Analysis (`eu-west-1`)

- **Why the first `/api/v1/health` request takes `8.5s` locally (and timed out at `10s` in P1.4):** Isolate startup + first outbound TLS connection & DNS handshake to `pbabwsihoffmlujgykdp.supabase.co` (`eu-west-1`, Ireland) from India adds ~8 seconds once per cold start; subsequent warm requests drop to **`301–404ms`** (pure India → `eu-west-1` RTT per query).
- **Recommended Cloudflare Placement Decision:**
  1. Enable **Cloudflare Smart Placement** (`placement: { mode: "smart" }`) once remote staging is live and measure real edge vs. placed TTFB (Workers Smart Placement moves server execution closer to Supabase `eu-west-1` instead of executing 160ms+ away in India for multi-query SSR pages).
  2. For future **production**, evaluate creating a **Mumbai (`ap-south-1`)** Supabase project for low latency to Salempur, Deoria, UP families (do NOT migrate or create another project during staging).
  3. On `POST /api/v1/bot/respond`, latency (`819–1,116ms`) reflects sequential Supabase public projection queries from India → `eu-west-1`; once Smart Placement or edge caching of public projections (`notices`/`calendar`) lands, this drops sharply.

## Owner Steps to Complete Remote Staging Deploy (`blocked` on `cf auth login`)

`npx cf auth whoami` currently reports `authenticated: false` (separate from the MCP plugin). Do **NOT** use `--temporary-account`.

```bash
cd frontend

# 1. Authenticate cf CLI with the Cloudflare account owning 983f1497bd9c7601f70d9dc6342027c2
npx cf auth login

# 2. Verify authenticated account (must be Mauryaman2005@gmail.com's Account)
npx cf auth whoami

# 3. Ensure build-time public env vars are present in frontend/.env.local
#    (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
#     NEXT_PUBLIC_APP_ORIGIN=https://skp-school-os-staging.mauryaman2005.workers.dev)
#    and ENABLE_EXTERNAL_DELIVERY=false is configured on the Worker runtime.

# 4. Build & deploy to staging Worker ONLY (no custom domain attached)
npm run build:vinext && npx cf deploy --prebuilt
```

5. Add `https://skp-school-os-staging.mauryaman2005.workers.dev/auth/callback` to **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**.
6. Re-run the remote verification matrix against `https://skp-school-os-staging.mauryaman2005.workers.dev` and record cold first-request vs. warm latency separately.

## Live Remote Cloudflare Staging Deployment — Phase 3 (`phase3-f038d37`, 2026-12-22)

- **Worker Name:** `skp-school-os-staging` (account `983f1497bd9c7601f70d9dc6342027c2`, `mauryaman2005@gmail.com`)
- **Live Staging URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`0c2ed33e-2c17-4ba7-874a-2d920ce53a78`** (tag: `phase3-f038d37`, deployed `2026-12-21T14:19Z`)
- **Rollback Version IDs:**
  - Office UI Redesign (Phase 2): **`8789aca9-0dbf-448d-9347-6a62972ce2c9`** (tag: `office-ui-8c93517`)
  - Initial Phase 2 deploy: **`53e25167-269b-40eb-a410-89a7ea0b574d`** (tag: `phase2-50a9816`)
  - Phase 1 baseline: **`08a30d98-f1d0-4ee6-8ba4-71aed033ad4a`** (tag: `phase1-2db87e8`)
- **Source Revision:** `phase3/website-cms-admissions` (`f038d37`, CI [`50818638791`](https://github.com/infinity-me/SKP-SPS/actions/runs/50818638791) + [`50818638788`](https://github.com/infinity-me/SKP-SPS/actions/runs/50818638788) both `success` on `c8e636a` + synced DB types `f038d37`)
- **Build & Upload:** `201` assets read (`107` uploaded, `79` reused), **`3551.98 KiB` raw / `898.25 KiB` gzip** (down from `3730.02 KiB` pre-Phase-3!), Worker startup **`50 ms`**, binding `env.ASSETS` only, **`CF_ASSET_SECRET_HITS=0`**, **`domains: []`** (unrelated Workers `businnexx` and `businnex-api-gateway` untouched; `skpsps.in` untouched).
- **Remote Verification (`node tools/verify/verify-preview-or-remote.mjs --base=https://skp-school-os-staging.mauryaman2005.workers.dev --phase3`):**
  - **`SUMMARY: total=108 pass=108 fail=0`** (`exit 0`).
  - Legacy redirects verified: `/images/logo.png` → `308 /brand/logo.svg?v=3`, `/images/school-img3.jpeg` → `308 /images/campus-hero-1280.webp`, `/images/about-bg.jpg` → `308 /images/campus-vertical-768.webp`, `/images/bot-icon.png` → `308 /images/bot-icon-256.webp`, `/apply-teacher` → `307 /careers`.
  - Measured latency (India → Cloudflare → Supabase `eu-west-1`): `COLD GET /api/v1/health`: **`6,736 ms`**, `WARM1`: **`993 ms`**, `WARM2`: **`941 ms`**; `/` `1,931 ms`, `/login` `265 ms`, `/public/school` `2,277 ms`, `/public/notices` `576 ms`, `/public/calendar` `499 ms`, `/sitemap.xml` `144 ms`, `/robots.txt` `139 ms`, anon 401/307 `107–357 ms`.
  - Brand/icon/asset propagation note: Immediately after deploy, static JS chunks returned transient `404` during the brief edge propagation window; once propagated, all `30/30` HTML JS chunks returned `200` (`HIT` / `immutable`), and fresh-profile headless Chrome passed **`22/22`** (`0` console errors, homepage transfer **`936 KB`**, mobile login `campusPhotoFetched=false`, zero overflow across `320`/`390`/`768`/`1440`/`200%` zoom).

## Live Remote Cloudflare Staging Deployment — Office UI Redesign (`office-ui-8c93517`, 2026-12-21)

- **Worker Name:** `skp-school-os-staging` (account `983f1497bd9c7601f70d9dc6342027c2`, `mauryaman2005@gmail.com`)
- **Live Staging URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Version ID:** **`8789aca9-0dbf-448d-9347-6a62972ce2c9`** (tag: `office-ui-8c93517`, deployed `2026-12-21T12:29:51Z`)
- **Rollback Version IDs:**
  - Prior Phase 2 deploy: **`53e25167-269b-40eb-a410-89a7ea0b574d`** (tag: `phase2-50a9816`)
  - Phase 1 baseline: **`08a30d98-f1d0-4ee6-8ba4-71aed033ad4a`** (tag: `phase1-2db87e8`)
- **Source Revision:** `phase2/registry-migration` (`8c93517`, CI [`50800294405`](https://github.com/infinity-me/SKP-SPS/actions/runs/50800294405) + [`50800294384`](https://github.com/infinity-me/SKP-SPS/actions/runs/50800294384) both `success`)
- **Build & Upload:** `190` assets read (`43` uploaded, `133` already uploaded), `3730.02 KiB` raw / `959.55 KiB` gzip, Worker startup **`36 ms`**, binding `env.ASSETS` only, **`PUBLIC_ASSET_SECRET_HITS=0`**, **`domains: []`** (unrelated Workers `businnexx` and `businnex-api-gateway` untouched; `skpsps.in` untouched).
- **Remote Verification (`node tools/verify/verify-preview-or-remote.mjs --base=https://skp-school-os-staging.mauryaman2005.workers.dev --phase2`):**
  - **Run 1 (transient slow link — `logo.png` took `67.7s`):** `total=59 pass=51 fail=8` (7 `fetch failed` undici timeouts + 1 payload assertion below).
  - **Run 2 (after link cleared):** **`total=59 pass=58 fail=1`** — every route, auth gate (`401 private, no-store`), CSRF block (`403 private, no-store`), SSR redirect (`307 private, no-store`), chatbot EN/HI/private check, forged payment validator (`422`), and asset `HEAD /images/logo.png` (`200`) passed.
  - **Single remaining check (`GET /api/v1/public/school`):** Returned HTTP **`200`** (`4,015 ms`, `public, s-maxage=300, stale-while-revalidate=600`) with `publishedRowPresent: true` and the owner's legitimately published phone/principal values (`school_settings_public.update` at `2026-12-21T11:31:20Z`). The verifier's pre-edit assertion expects `phone === null` (which remains green against fresh bootstrap in CI: `59/59`). Note: minor observation — `school_settings_public.updated_at` remained `2026-12-21T06:25:11Z` after the owner's update.
  - **Extra spot-checks:** `GET /admin/students` → `307 /login?next=%2Fadmin%2Fstudents`; `GET /staff/registry/:id` → `307`; `POST /api/v1/registry/imports` without `Origin` → `403`, with `Origin` → **`401 AUTH_REQUIRED`** (`private, no-store`); `HEAD /images/logo.png` → `200` (`1,237 ms`).
- **Measured Remote Latency (Run 2, India → `SIN`/`MRS` → Supabase `eu-west-1`):**
  - `COLD GET /api/v1/health`: `200`, **`1,961 ms`** (`WARM1`: `912 ms`, `WARM2`: `954 ms`) — stable 3-call check: `2.47s` (`SIN`), `1.65s` (`SIN`), `1.10s` (`MRS`).
  - Public SSR (`/`, `/about`, `/admission`, `/contact`, `/gallery`, `/store`, `/login`, `/signup`, `/auth/*`): `200`, `205–7,187 ms` (`/` `560 ms`, `/login` `205 ms`).
  - Public APIs (`/public/{school,notices,calendar}`): `200`, `1,005–4,357 ms`.
  - Chatbot EN / HI / private: `200`, `1,055–1,885 ms`.
  - Anon APIs (`/me*`, `/auth/mfa`, `/admin/*`, `/registry/*`): `401` `private, no-store` (`256–4,903 ms`).
  - Anon SSR (`/dashboard`, `/admin/*`, `/student`, `/teacher`, `/staff/registry/*`): `307` `private, no-store` (`240–767 ms`).
- **Live Hosted DB State Note (`pbabwsihoffmlujgykdp`, read-only check 2026-12-21):** `auth_users=1`, `mfa_verified=1`, `academic_years=1`, `classes=2`, `sections=0`, `subjects=0`, `students=0`, `guardians=0`, `enrolments=0`, `invoices=0`, `payments=0`, `audit_events=18`, `school_settings_public.status='published'`.

## Live Remote Cloudflare Staging Deployment — Phase 2 (`P2-F` Anon/Infra Verified, 2026-12-21)

- **Worker Name:** `skp-school-os-staging` (account `983f1497bd9c7601f70d9dc6342027c2`, `mauryaman2005@gmail.com`)
- **Live Staging URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Active Phase 2 Version ID:** **`53e25167-269b-40eb-a410-89a7ea0b574d`** (tag: `phase2-50a9816`)
- **Phase 1 Rollback Version ID:** **`08a30d98-f1d0-4ee6-8ba4-71aed033ad4a`** (tag: `phase1-2db87e8`)
- **Source Revision:** `phase2/registry-migration` (`50a9816`, built on green CI `28eaac7` / `0c3e6cf` + synced types from hosted `000015` `20261221111155`)
- **Build & Upload:** `194` assets (`80` uploaded, `100` reused), `3585.11 KiB` raw / `920.64 KiB` gzip, Worker startup **`40 ms`**, binding `env.ASSETS`, **`PUBLIC_ASSET_SECRET_HITS=0`**, **zero custom domains bound**.
- **Build/Runtime Config:** `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` baked from local config, `NEXT_PUBLIC_APP_ORIGIN=https://skp-school-os-staging.mauryaman2005.workers.dev`, `ENABLE_EXTERNAL_DELIVERY=false`, `ALLOW_ISOLATED_MIGRATION_WRITES` unset (`LIVE_IMPORT_DISABLED` hard-enforced because remote URL is non-loopback).
- **Remote Verification (`node tools/verify/verify-preview-or-remote.mjs --base=https://skp-school-os-staging.mauryaman2005.workers.dev --phase2`):** **`SUMMARY: total=59 pass=59 fail=0`** (`exit 0`), plus `5/5` extra spot-checks (`POST /api/v1/registry/{imports,transitions}`, `GET /api/v1/registry/students/:id` → `401`, `GET /staff/registry/:id`, `GET /admin/students` → `307`, all `no-store, private`).
- **Measured Latency (India → `CF-RAY=a6d680c1edb378c3-SIN` → Supabase `eu-west-1`):**
  - `COLD GET /api/v1/health`: `200`, **`3,761 ms`** (`WARM1`: `907 ms`, `WARM2`: `1,108 ms`)
  - Public SSR (`/`, `/about`, `/admission`, `/contact`, `/gallery`, `/store`, `/login`, `/signup`, `/auth/*`): `200`, `331–1,710 ms`
  - Public APIs (`/public/{school,notices,calendar}`): `200`, `1,121–1,806 ms`
  - Chatbot EN / HI / private: `200`, `931–1,443 ms`
  - Forged payment validator: `422`, `379 ms`
  - `HEAD /images/logo.png`: `200`, `229 ms`
  - Anon APIs (`/me*`, `/auth/mfa`, `/admin/*`, `/registry/*`): `401` `private, no-store` (`148–1,367 ms`)
  - Anon SSR (`/dashboard`, `/admin/*`, `/student`, `/teacher`, `/staff/registry/*`): `307` `private, no-store` (`150–938 ms`)
  - **Signed-in UI walkthrough (`G8` + `P2-F`):** Pending owner TOTP enrollment at `/auth/mfa`.

## Live Remote Cloudflare Staging Deployment — Phase 1 Baseline (2026-12-21 — Gate G6 `PASS`)

- **Worker Name:** `skp-school-os-staging` (account `983f1497bd9c7601f70d9dc6342027c2`, `mauryaman2005@gmail.com`)
- **Live Staging URL:** `https://skp-school-os-staging.mauryaman2005.workers.dev`
- **Deployed Version ID:** **`08a30d98-f1d0-4ee6-8ba4-71aed033ad4a`** (tag: `phase1-2db87e8`)
- **Source Revision:** `phase1/staging-acceptance` (`14acf1b`, green CI code `2db87e8a74cd486a2c1d7729ce6b137668940735`)
- **Build & Upload:** `166` uploaded static assets (`180` total), `3410.36 KiB` raw / `885.11 KiB` gzip, Worker startup **`78 ms`**, binding `env.ASSETS`.
- **Custom Domains Bound:** **NONE** (`skpsps.in` and `www.skpsps.in` untouched; unrelated Workers `businnexx` and `businnex-api-gateway` untouched).
- **Build/Runtime Config:** `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` baked from local config, `NEXT_PUBLIC_APP_ORIGIN=https://skp-school-os-staging.mauryaman2005.workers.dev`, `ENABLE_EXTERNAL_DELIVERY=false`. Public asset secret scan: **`PUBLIC_ASSET_SECRET_HITS=0`**.
- **Remote Verification (`node tools/verify/verify-preview-or-remote.mjs --base=https://skp-school-os-staging.mauryaman2005.workers.dev`):** **`SUMMARY: total=46 pass=46 fail=0`** (`exit 0`).

### Measured Live Remote Latency (India → Cloudflare `SIN`/`MRS` → Supabase `eu-west-1`)

| Endpoint | Status | Measured Time | Cache-Control |
| :--- | :---: | :---: | :--- |
| `GET /api/v1/health` (cold #1 / initial deploy) | `200` | `7,843 ms` (`3,862 ms` next run) | `no-store` |
| `GET /api/v1/health` (warm #1 / #2) | `200` | `380–462 ms` / `264–965 ms` | `no-store` |
| `GET /api/v1/public/{school,notices,calendar}` | `200` | `2,012–2,196 ms` | `no-store` (draft) / `s-maxage=60` / `s-maxage=300` |
| `POST /api/v1/bot/respond` (EN / HI / private) | `200` | `1,009–1,946 ms` | `no-store` |
| `POST /api/v1/payment-claims/validate` (forged) | `422` | `511 ms` | `private, no-cache, no-store, max-age=0, must-revalidate` |
| `GET /api/v1/admin/*` (anon) | `401` | `158–3,341 ms` | `private, no-store` |
| `SSR /dashboard,/admin/*,/student,/teacher` (anon) | `307` | `140–1,290 ms` | `private, no-store` |
| `HEAD /images/logo.png` | `200` | `291 ms` | `public, max-age=0, must-revalidate` |

**Real Asset & Placement Findings:**
1. **Large Public Images:** `logo.png` is **`7.35 MB`** (`7,349,947` bytes), `school-img3.jpeg` is **`3.57 MB`**, `about-bg.jpg` is **`3.04 MB`** (`bot-icon.png` is `394 KB`). Downloading the full `7.35 MB` logo over slower links exceeded 10s; optimize to compressed PNG/WebP in Phase 3 without altering brand identity!
2. **Smart Placement Evaluation:** `CF-RAY` intermittently hit Singapore (`SIN`) and Marseille (`MRS`) while Supabase `skpsps` sits in `eu-west-1` (Ireland). Enabling **Cloudflare Smart Placement** (`placement: { mode: "smart" }`) is recommended once Phase 2 deploys to staging so multi-query SSR/API routes execute closer to `eu-west-1`. No DB region change performed.

## Status (2026-12-21 — Post-Deploy `G6 PASS`)

- **Local build & `cf deploy --dry-run --prebuilt`:** `LOCALLY VERIFIED` (exit `0`).
- **Remote Cloudflare deployment (`skp-school-os-staging`):** **`PASS` / `REMOTELY DEPLOYED`** (Version ID `08a30d98-f1d0-4ee6-8ba4-71aed033ad4a`).
- **Remote endpoint verification (Phase 1):** **`PASS` / `REMOTELY VERIFIED`** (`46/46`, exit `0`).
- **`skpsps.in` Cloudflare zone (read-only check):** **`active`** (Zone ID `d548e117b511dbfcedb6168db74a8063`, NS `cheryl.ns.cloudflare.com`, `houston.ns.cloudflare.com`), `6` Google Workspace mail/verification records intact, **NO apex `A` or `www` `CNAME` web record** — owner explicitly decided to wait for Cloudflare deployment and **NOT** temporarily restore Vercel DNS.

## Worker Runtime & Build-Time Config Check + `sb_secret_` Verification (2026-12-21)

- `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are baked into the Worker server bundle by Vite (`URL_FILES: 1`, `PUB_FILES: 2`).
- `ENABLE_EXTERNAL_DELIVERY` defaults to `false` when unset; confirm explicitly as `ENABLE_EXTERNAL_DELIVERY=false` in Cloudflare Worker Variables after deploy.
- Bundle secret audit: public `assets/` has **0** matches; server `bundle/` has 1 prefix-check hit inside `@supabase/supabase-js` (`e.startsWith('sb_publishable_')||e.startsWith('sb_secret_')`) — **zero real credentials present**.
- Local `workerd` verifier (`tools/verify/verify-preview-or-remote.mjs`): **`46/46` PASS (`VERIFIER_EXIT_CODE:0`)**, fixing the prior PowerShell self-kill `exit -1`.
