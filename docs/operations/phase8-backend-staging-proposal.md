# SKP School OS 2.0 — Phase 8 Backend Staging Rollout Proposal (**APPLIED TO STAGING 2026-12-30**)

**Status:** **`APPLIED & NON-WRITING REMOTE VERIFIED ON STAGING — 2026-12-30`** *(Authenticated AAL2 `server-status 5/5` awaits owner browser check)*
**Approved Deployment Candidate SHA:** **`c925617101544b2ef7b80b925582583e02850918`** (`phase8/family-staff-mobile`)
**Applied Hosted Migration:** **`20261230163739` (`phase8_homework_idempotency_and_d15`)** on `pbabwsihoffmlujgykdp` (`40 → 41` entries, `sha256: daa6025bd954e87b2aeb0347e26e1baa34100da53dc00da05b95a66c44d8d638`)
**Deployed Cloudflare Worker:** `skp-school-os-staging` Deployment **`7cbbac1a-1929-4296-9042-70a2b963d6ec`** / Version **`f8670956-cfe4-478b-82d4-f865aee31567`** (`2026-12-30T16:39:24.230255Z`, `72 ms` startup, `6256.32 KiB` / `1731.56 KiB` gzip, `SUPABASE_SECRET_KEY` `secret_text` intact, `domains: []`, `ENABLE_LIVE_FINANCE` OFF, `ENABLE_EXTERNAL_DELIVERY=false`)
**Mobile APK Reference (Unchanged):** `v0.1.4` isolated APKs remain pinned to **`23ef94dae2bd4eee903f7dfc865a33141c08cafc`** (CI run `52771931279`); `.staging` `v0.1.1` apps remain untouched.

> **Execution Outcome (2026-12-30):** Preflight clean (`207/207` RLS ON, `40` entries, `new_cols=[]`, `new_fns=[]`, `dup_idem_keys=[]`, `archive_mode=on` `205` archived / `0` failed; Dashboard retention toggle not exposed to project-scoped MCP), `build:vinext` + `cf deploy --dry-run --prebuilt` passed (`CLIENT_ASSET_SECRET_HITS=0`), `000029` applied once with `0` advisor regressions and `207/207` tables + `65/65` RPCs hosted type parity, Worker deployed without `--force`, **`193/193`** Phase 7 checks + **`7/7`** Phase 8 remote guards + `FINANCE_LIVE_DISABLED` `403` + `SCHEDULER_DISABLED` `503` all passed. **Authenticated AAL2 `GET /api/v1/admin/server-status` (`5/5`): `NOT EXECUTED` (requires owner MFA session). Do NOT auto-rollback to `a6799908` (`oldReplayLeakedUnreleasedNote=true`).**

**Documented Hosted Staging Baseline (recheck live via Section 4 before executing):**
- Supabase project: `skpsps` (`pbabwsihoffmlujgykdp`, `eu-west-1`, Postgres `17.12`), `40` migration history entries through `000028` (`207/207` public tables RLS ON, `hr_enabled=true`, `transport_enabled=true`, remaining 11 dept flags OFF, `students=0`, `auth_users=1`).
- Cloudflare Worker: `skp-school-os-staging` Version **`a6799908-f39c-4ddb-9fdc-79c079224287`** (**`acd7e199daf3cb742c8478536905ffbcd6a1a5b8`**, `200/200` checks, `SUPABASE_SECRET_KEY` encrypted `secret_text`, `domains: []`). Earlier rollback reference: `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb`.
- Production safety switches (MUST remain unchanged): `ENABLE_LIVE_FINANCE` **OFF**, `ENABLE_EXTERNAL_DELIVERY=false`, `LIVE_IMPORT_DISABLED` enforced, `skpsps.in` DNS untouched, `.staging` `v0.1.1` apps untouched.

> **Corrections applied in this revision:** (1) Caught that earlier `packages/database-types/src/index.ts` (`488,857` B, from `6436034`) was **`000028`**, NOT `000029`, and replaced it with the exact output of `supabase gen types typescript --local --schema public` (`421,160` B, Supabase CLI `3.7.0`, `COMMITTED_TYPES_EXACT_MATCH=true`). (2) Fixed a real pre-`000029` attachment retry bug in `frontend/src/app/api/v1/learning/route.ts` where `file_sha256 IS NULL` caused a spurious `409 IDEMPOTENCY_KEY_CONFLICT` instead of verifying stored bytes SHA-256. (3) Executed a real **`acd7e19`** rollback compatibility + pre-`000029` text/PNG upgrade rehearsal in isolated CI (`6/6 PASS`) and documented the rollback security caveat honestly. (4) Corrected every commit reference, diff stat, and CI run link to candidate **`c925617101544b2ef7b80b925582583e02850918`**.

---

## 1. Exact Commit History & Diff vs Live Staging Server (`acd7e19` → `c925617`)

### Backend / Schema Commits Between `acd7e199daf3cb742c8478536905ffbcd6a1a5b8` and `c925617101544b2ef7b80b925582583e02850918`

| Commit | Scope | Exact Backend / Schema Impact |
| --- | --- | --- |
| `64360348090594c23c05eb5ecba1b6d96b5f030e` | `000028` baseline types | Added `+156` lines to `packages/database-types/src/index.ts` for **`000028`** (previously misattributed to `000029` in the draft proposal). |
| `2b6bd3c59c4c4de4d4f742298d51a8662456c99a` | `v0.1.2` + `000029` | Added `000029` SQL (`255` lines) and updated `learning/route.ts`, `me/invoices/route.ts`, `staff/inventory/route.ts`, and `staff/inventory/page.tsx` (`+819 / -81`). |
| `c81d3ab48b46aab5b77f04b818135b41c4567355` | `v0.1.3` leak fix | Updated `learning/route.ts` (`+48 / -12`): split `toFamilySubmissionDto` vs `toTeacherSubmissionDto` and added `409 FEEDBACK_ALREADY_RELEASED`. |
| `87a7336da20d3bba42a2185697f3312a52bf7e92` | `v0.1.3` CI fixes | **Zero** backend/schema changes (E2E/shell fixes only). |
| `23ef94dae2bd4eee903f7dfc865a33141c08cafc` | `v0.1.4` mobile/runners | **Zero** backend/schema changes (`v0.1.4` Android APKs built here). |
| `e8014a6afd6a9591564e7bddddd21aa72730921d` | Pre-`000029` retry fix + rehearsal | Made `matchesExistingPayload` `async` in `learning/route.ts` (`+22 / -11`): selects `file_object_key`, verifies metadata + actual downloaded `academic-files` bytes SHA-256 when `file_sha256 IS NULL`. Added `tests/integration/phase8-rollback-and-pre29-rehearsal.mjs` and CI job `rollback-and-typegen-000029`. |
| **`c925617101544b2ef7b80b925582583e02850918`** | **Final candidate** | Replaced `packages/database-types/src/index.ts` (`+7,263 / -15,945`, formatting shift from Supabase CLI `3.7.0`, `421,160` B, SHA-256 `39bbc6e1eff4f0be785c3271bd321a6fae9db4a7f5d5fda31c4e9f6771a726c3`) with exact `000029` CLI-generated types. |

### Exact 6-File Backend / Schema Diff (`acd7e19` → `c925617`)

Hand-written backend/SQL files (`5` files, **`+872 / -87`** lines) plus exact regenerated database types (`1` file):

| File | Diff vs `acd7e19` | Summary of Change |
| --- | --- | --- |
| `supabase/migrations/20261231000029_phase8_homework_idempotency_and_d15.sql` | `+255` | **Additive**: 2 nullable SHA-256 columns on `assignment_submissions`, `CREATE UNIQUE INDEX IF NOT EXISTS uq_asg_sub_idem`, and 3 `service_role`-only `SECURITY DEFINER` PO RPCs. |
| `frontend/src/app/api/v1/learning/route.ts` | `+528` (incl. edits) | SHA-256 `payloadHash`/`fileSha256` idempotency (`409 IDEMPOTENCY_KEY_CONFLICT`), async pre-`000029` Storage byte-SHA fallback when `file_sha256 IS NULL`, strict teacher scoping, `teachingOptions`, split **`toFamilySubmissionDto`** vs `toTeacherSubmissionDto`, and **`409 FEEDBACK_ALREADY_RELEASED`**. |
| `frontend/src/app/api/v1/me/invoices/route.ts` | `+33` (incl. edits) | Post-read fail-closed `school_id`/`debtor_id` `403` assertions on every `ledgerDb` query; preserves `1,106`-row pagination & exact `₹650` parity. |
| `frontend/src/app/api/v1/staff/inventory/route.ts` | `+111` (incl. edits) | Routes PO approval, partial invoice match & explicit commitment release through `p8_approve_po_atomic`, `p8_match_po_invoice_atomic`, `p8_release_po_commitment`. |
| `frontend/src/app/staff/inventory/page.tsx` | `+32` (incl. edits) | Exposes explicit PO approval & commitment-release office controls with plain-language error feedback. |
| `packages/database-types/src/index.ts` | `+7,263 / -15,945` (`421,160` B) | Exact `supabase gen types typescript --local --schema public` output from upgraded `000029` (Supabase CLI `3.7.0`, `207` tables, `65` RPCs; CLI formatting differs from earlier MCP output, hence line-count shift). |

*(Combined `git diff --stat acd7e19 c925617` across all 6 paths: `8,135 insertions(+), 15,876 deletions(-)`.)*

## 2. Migration `000029` Audit & Verified Generated Types (5/5 Additions)

- **File:** `supabase/migrations/20261231000029_phase8_homework_idempotency_and_d15.sql`
- **SHA-256:** **`daa6025bd954e87b2aeb0347e26e1baa34100da53dc00da05b95a66c44d8d638`**
- **Generated Types Check (`packages/database-types/src/index.ts` vs isolated `000029` CLI output):**
  - `COMMITTED_TYPES_EXACT_MATCH=true` (run `52788805077`, job `163396372547`, `421,160` B, LF, SHA-256 `39bbc6e1eff4f0be785c3271bd321a6fae9db4a7f5d5fda31c4e9f6771a726c3`)
  - `207/207` tables match prior `000028` baseline (`onlyGEN=[]`, `onlyCUR=[]`); `65` functions (`62` prior + `3` new, `onlyCUR=[]`).
  - Previously missing additions now confirmed present in committed types (**5/5**):
    1. `assignment_submissions.payload_hash` (`string | null`, SQL `CHECK (payload_hash IS NULL OR char_length(payload_hash) = 64)`) — **`true`**
    2. `assignment_submissions.file_sha256` (`string | null`, SQL `CHECK (file_sha256 IS NULL OR char_length(file_sha256) = 64)`) — **`true`**
    3. `public.p8_approve_po_atomic(p_school_id uuid, p_po_id uuid, p_actor_id uuid, p_decision text)` → `jsonb` — **`true`**
    4. `public.p8_match_po_invoice_atomic(p_school_id uuid, p_invoice_id uuid, p_voucher_id uuid, p_actor_id uuid)` → `jsonb` — **`true`**
    5. `public.p8_release_po_commitment(p_school_id uuid, p_po_id uuid, p_amount_paise bigint, p_actor_id uuid)` → `jsonb` — **`true`**
- **Index idempotency:** `CREATE UNIQUE INDEX IF NOT EXISTS uq_asg_sub_idem` emits `NOTICE: relation "uq_asg_sub_idem" already exists, skipping` on upgraded `000028` DB (confirmed safe no-op).
- **RPC Grants:** All 3 RPCs use `SECURITY DEFINER`, `SET search_path = ''`, **`REVOKE ALL ... FROM PUBLIC, anon, authenticated`**, and **`GRANT EXECUTE ... TO service_role`**. Verified live in CI (`RPC_GRANTS_VERIFIED_SERVICE_ROLE_ONLY=true`).

## 3. Isolated CI Verification & Real `acd7e19` Rollback / Pre-`000029` Upgrade Rehearsal

### CI Runs on Exact Candidate `c925617101544b2ef7b80b925582583e02850918`

| Workflow / Job | Run / Job | Result | Key Evidence |
| --- | --- | --- | --- |
| `SKP School OS 2.0 CI` | [`52788804982`](https://github.com/infinity-me/SKP-SPS/actions/runs/52788804982) | **`success` (4/4)** | `domain-and-bot-tests`, `frontend-build` (`cf workers types`, `tsc --noEmit`, `build:vinext`, `next build`), `backend-p0-containment`, `student-fee-app-build`. |
| `Isolated Supabase Integration Tests` / `supabase-rls-and-auth-e2e` | [`52788805077`](https://github.com/infinity-me/SKP-SPS/actions/runs/52788805077) / `163396373025` | **`success`** | Clean `000001..000029` + `000017 → 000029` upgrade + `471`-row bootstrap + SQL RLS + T15 Storage checksum + **`117/117` E2E** (`24/24` Auth, `18/18` P2, `8/8` P3, `9/9` P4, `7/7` P5, `7/7` P6, `13/13` P7, `6/6` P8, `9/9` P8.1, `10/10` P8.2, `6/6` P8.3) + **`22/22` Playwright browser** (`6/6` + `12/12` + `4/4`) + **`146/146` unit/contract** (`0` fail, `0` skip) + `191/191` & `193/193` preview checks. |
| `Isolated Supabase Integration Tests` / `rollback-and-typegen-000029` | [`52788805077`](https://github.com/infinity-me/SKP-SPS/actions/runs/52788805077) / `163396372547` | **`success`** | `GENERATED_TYPES_VERIFIED_5_OF_5 bytes=421160`, **`COMMITTED_TYPES_EXACT_MATCH=true`**, `RPC_GRANTS_VERIFIED_SERVICE_ROLE_ONLY=true`, **`ROLLBACK_PRE29_REHEARSAL_PASS: 6/6 oldReplayLeakedUnreleasedNote=true`**. |

### Real `acd7e19` Rollback + Genuine Pre-`000029` Text & PNG Rehearsal (`52788805077` / `163396372547`)

Seeded against an isolated Postgres 17 database halted strictly at **`000028`** using the **real `acd7e19` Next.js server** (`http://127.0.0.1:3009`): revision 1 (keyed text + teacher unreleased private draft `PRE29_UNRELEASED_NOTE`), revision 2 (keyed 1×1 PNG `sha256=f515c5c2d93e10def9dbac13b5add3ce9897da8b59cc95acde226a9b271ef2a0`), revision 3 (unkeyed text). Upgraded in-place `000028 → 000029`, then exercised BOTH real `acd7e19` and candidate `c925617` (`http://127.0.0.1:3000`):

| Check | Result | Observed Evidence |
| --- | --- | --- |
| `pre29_rows_null_hashes_preserved` | **PASS** | `rows=3`, `allHashesNull=true`, `hasFileObjectKey=true` (zero row rewrites/backfills on upgrade). |
| `old_acd7e19_health_and_read_on_000029` | **PASS** | `health=200`, `submissionsVisible=3`, `pngShaMatched=true`, `invoicesStatus=200` on real `acd7e19` vs `000029` DB. |
| `old_acd7e19_replay_and_new_write_on_000029` | **PASS** | `replayedIdMatch=true`, `oldWriteRev=4`, **`oldReplayLeakedUnreleasedNote=true`** (see caveat below). |
| `new_head_pre29_text_retry_no_leak_and_conflict` | **PASS** | Identical retry: `200`, `leakedNote=false`; modified text on same key: **`409 IDEMPOTENCY_KEY_CONFLICT`**. |
| `new_head_pre29_attachment_retry_sha_fallback_and_conflict` | **PASS** | Identical PNG retry (stored-byte SHA fallback with `file_sha256 IS NULL`): **`200`**; different PNG bytes, same key & filename: **`409 IDEMPOTENCY_KEY_CONFLICT`**; `pngShaMatched=true`; sibling download: **`403`**. |
| `final_row_and_storage_object_counts_zero_dups` | **PASS** | `totalRows=4` (`3` pre-`000029` + `1` post-upgrade `acd7e19` write), `storedObjects=1` (zero orphan/duplicate Storage objects). |

*(Earlier run `52786921971` on `e8014a6` logged `COMMITTED_TYPES_EXACT_MATCH=false` before type sync, confirming the gate actually detects drift; `52788805077` on `c925617` flipped it to `COMMITTED_TYPES_EXACT_MATCH=true`.)*

### Rollback Compatibility Caveat (Important — Do Not Overclaim)

- **Schema/runtime compatibility:** Rolling the Worker back to `a6799908` (`acd7e19`) against an upgraded `000029` database is **operationally compatible** — health, reads, PNG downloads, invoices, idempotent replay, and new submissions continue to return `200`/`201` with no schema errors.
- **Security/behavioral regression if rolled back to `acd7e19`:** Rehearsed evidence proved **`oldReplayLeakedUnreleasedNote=true`** on `acd7e19`. Reverting to `acd7e19` restores pre-`v0.1.3` behavior: unreleased draft teacher notes/scores are exposed on idempotent replay, `409 FEEDBACK_ALREADY_RELEASED` is absent, SHA-256 `409 IDEMPOTENCY_KEY_CONFLICT` collision rejection is absent, and atomic D15 PO budget locking / invoice `school_id` post-read checks are bypassed. Therefore treat Worker rollback to `a6799908` as an **emergency availability fallback only** and prefer forward repair (`000030_*.sql` / patched Worker) whenever possible.

*(Note on split migration history: Hosted `pbabwsihoffmlujgykdp` carries `40` history entries through `000028` because earlier phases applied multi-part chunks cleanly. Never re-run old migrations to align entry counts — verify schema/columns directly.)*

## 4. Required Read-Only Hosted Preflight (Run ONLY After Owner Approval)

```sql
-- 1. Confirm target project, RLS coverage & no drift
SELECT count(*) AS public_tables,
       count(*) FILTER (WHERE rowsecurity) AS rls_enabled
FROM pg_tables WHERE schemaname = 'public';

-- 2. Confirm 000029 columns/functions not already partially applied
SELECT column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name='assignment_submissions'
  AND column_name IN ('payload_hash','file_sha256');

SELECT proname FROM pg_proc
WHERE pronamespace='public'::regnamespace
  AND proname IN ('p8_approve_po_atomic','p8_match_po_invoice_atomic','p8_release_po_commitment');

-- 3. Confirm zero duplicate non-null idempotency keys & existing index definition
SELECT school_id, assignment_id, student_id, idempotency_key, count(*)
FROM public.assignment_submissions
WHERE idempotency_key IS NOT NULL
GROUP BY 1,2,3,4 HAVING count(*) > 1;

SELECT indexdef FROM pg_indexes
WHERE schemaname='public' AND tablename='assignment_submissions' AND indexname='uq_asg_sub_idem';

-- 4. Confirm live switches & record counts before any change
SELECT key, enabled FROM public.feature_flags ORDER BY key;
SELECT count(*) AS students FROM public.students;
SELECT count(*) AS auth_users FROM auth.users;
```

## 5. Rollout Order, Halt Conditions & Recovery Separation

1. **Snapshot / Recovery Readiness:** Confirm Supabase PITR/backup status in Dashboard (never assume without checking).
2. **Apply `000029` once** via Supabase MCP `apply_migration` or CLI (`sha256=daa6025bd954e87b2aeb0347e26e1baa34100da53dc00da05b95a66c44d8d638`). If the call **times out**, DO NOT blindly retry: query `information_schema.columns`, `pg_proc`, and `supabase_migrations.schema_migrations` first to verify whether the transaction committed.
3. **Verify DB post-apply:** `2` new nullable columns, `3` new RPCs locked to `service_role` only (`anon`/`authenticated` `has_function_privilege = false`), `207/207` RLS ON, `hr_enabled=true`, `transport_enabled=true`, other 11 flags OFF, `students=0`.
4. **Build & deploy Worker** from exact commit **`c925617101544b2ef7b80b925582583e02850918`** (`npm run build:vinext && npx cf deploy --dry-run --prebuilt && npx cf deploy --prebuilt`), confirming `SUPABASE_SECRET_KEY` (`secret_text`) stays bound and `domains: []`.
5. **Run remote non-writing checks** (`verify-preview-or-remote.mjs --phase7 --expect-live-finance-off` + `server-status` 5/5 + `401 private, no-store` on `/api/v1/learning`, `/api/v1/me/invoices`, `/api/v1/staff/inventory`).
6. **Halt conditions:** Unexpected Supabase project ref, duplicate non-null `idempotency_key` rows, `students > 0` mismatch, missing `SUPABASE_SECRET_KEY`, `externalDeliveryEnabled: true`, or any `5xx` on health/public routes.
7. **Rollback vs Forward Repair (Separated):**
   - **Emergency Worker rollback:** `npx cf rollback` / revert to Version **`a6799908-f39c-4ddb-9fdc-79c079224287`** (`acd7e19`) — operationally compatible with `000029`, **subject to the security/behavioral regression caveat in Section 3 (`oldReplayLeakedUnreleasedNote=true`)**.
   - **Database forward repair:** Because `000029` is strictly additive, fix any RPC/policy defect with a new additive migration (`000030_*.sql`) — never run destructive `DROP TABLE` / `supabase db reset` on hosted staging.

## 6. Recommendation & Remaining Risks

- **Recommendation:** **`READY FOR OWNER STAGING APPROVAL`** on exact deployment candidate **`c925617101544b2ef7b80b925582583e02850918`** (subject to owner confirming backup status + read-only Section 4 preflight SQL). All 5 requested pre-approval corrections are closed with green CI evidence.
- **Residual risks:** (a) Hosted `pbabwsihoffmlujgykdp` currently has `0` students/POs, so post-apply checks validate schema/grants/auth rather than populated data until pilot onboarding; (b) keep `ENABLE_LIVE_FINANCE` **OFF** until accountant/owner sign-off and `FINANCE_VAULT_KEY` provisioning; (c) rolling back to `acd7e19` restores pre-`v0.1.3` feedback leak on replay (`oldReplayLeakedUnreleasedNote=true`) and drops SHA-256 idempotency conflict rejection; (d) `packages/database-types/src/index.ts` now uses Supabase CLI `3.7.0` formatting (`421,160` B, quoted keys, `ComputedFields: never`), which passes `tsc --noEmit` cleanly and matches `supabase gen types typescript --local --schema public` byte-for-byte.
