# SKP School OS 2.0 — Phase 8 Backend Staging Rollout Proposal (UNAPPLIED)

**Status:** **`PREPARED & REHEARSED IN ISOLATED CI ONLY — NOT APPLIED TO HOSTED STAGING`**
**Documented Hosted Staging Baseline (recheck live before executing):**
- Supabase project: `skpsps` (`pbabwsihoffmlujgykdp`, `eu-west-1`, Postgres `17.12`), `40` migration history entries through `000028` (`207/207` public tables RLS ON, `hr_enabled=true`, `transport_enabled=true`, remaining 11 dept flags OFF, `students=0`, `auth_users=1`).
- Cloudflare Worker: `skp-school-os-staging` Version **`a6799908-f39c-4ddb-9fdc-79c079224287`** (`acd7e19`, `200/200` checks, `SUPABASE_SECRET_KEY` encrypted `secret_text`, `domains: []`). Rollback reference: `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb`.
- Production safety switches (MUST remain unchanged): `ENABLE_LIVE_FINANCE` **OFF**, `ENABLE_EXTERNAL_DELIVERY=false`, `LIVE_IMPORT_DISABLED` enforced, `skpsps.in` DNS untouched.

> **Independence from Mobile APK:** Backend + migration `000029` fixes real server-side privacy, idempotency, and concurrent PO budget issues independently of the Android UI polish / `v0.1.4` APK decision. Do **NOT** execute any step below until the school owner explicitly approves.

---

## 1. Exact Diff vs Documented Staging Server (`acd7e19` → `87a7336` / `v0.1.4` HEAD)

Only **6 backend/database files** changed between `acd7e19` and `87a7336` (`+1,017 / -87` lines):

| File | Summary of Change |
| --- | --- |
| `supabase/migrations/20261231000029_phase8_homework_idempotency_and_d15.sql` | **Additive** (`255` lines): 2 nullable SHA-256 columns on `assignment_submissions`, `CREATE UNIQUE INDEX IF NOT EXISTS uq_asg_sub_idem`, and 3 `service_role`-only `SECURITY DEFINER` PO RPCs (`p8_approve_po_atomic`, `p8_match_po_invoice_atomic`, `p8_release_po_commitment`). |
| `frontend/src/app/api/v1/learning/route.ts` | SHA-256 `payloadHash`/`fileSha256` idempotency (`409 IDEMPOTENCY_KEY_CONFLICT`), strict teacher scoping on `GET ?scope=teacher`, downloads & mutations, `teachingOptions`, split **`toFamilySubmissionDto`** (masks unreleased `score`/`feedback` across `GET`, insert, replay & concurrent `23505` replay) vs `toTeacherSubmissionDto`, and **`409 FEEDBACK_ALREADY_RELEASED`** guard. |
| `frontend/src/app/api/v1/me/invoices/route.ts` | Post-read fail-closed `school_id`/`debtor_id` `403` boundary assertions on every `ledgerDb` query; preserves `1,106`-row pagination & exact `₹650` parity. |
| `frontend/src/app/api/v1/staff/inventory/route.ts` | Routes PO approval, partial invoice match & explicit commitment release through `p8_approve_po_atomic`, `p8_match_po_invoice_atomic`, `p8_release_po_commitment`. |
| `frontend/src/app/staff/inventory/page.tsx` | Exposes explicit PO approval & commitment-release office controls with plain-language error feedback. |
| `packages/database-types/src/index.ts` | Generated Supabase TypeScript definitions (`+156` lines) matching `000029`. |

## 2. Migration `000029` Audit & Checksum

- **File:** `supabase/migrations/20261231000029_phase8_homework_idempotency_and_d15.sql`
- **SHA-256:** **`daa6025bd954e87b2aeb0347e26e1baa34100da53dc00da05b95a66c44d8d638`**
- **Schema effects (strictly additive, zero destructive statements, zero fake rows):**
  1. `assignment_submissions.payload_hash text CHECK (payload_hash IS NULL OR char_length(payload_hash) = 64)` (nullable).
  2. `assignment_submissions.file_sha256 text CHECK (file_sha256 IS NULL OR char_length(file_sha256) = 64)` (nullable).
  3. `CREATE UNIQUE INDEX IF NOT EXISTS uq_asg_sub_idem ON public.assignment_submissions (school_id, assignment_id, student_id, idempotency_key) WHERE idempotency_key IS NOT NULL;` (already created in `000022`; `IF NOT EXISTS` is a safe no-op).
  4. `public.p8_approve_po_atomic(uuid, uuid, uuid, text)` — row-locks `purchase_orders` and `budgets` (`FOR UPDATE`), blocks self-approval (`SELF_APPROVAL_PROHIBITED`), rejects concurrent over-budget approvals (`BUDGET_EXCEEDED`).
  5. `public.p8_match_po_invoice_atomic(uuid, uuid, uuid, uuid)` — partial invoice recognition without prematurely releasing open commitments; marks over-committed invoices `variance_hold`.
  6. `public.p8_release_po_commitment(uuid, uuid, bigint, uuid)` — explicit remaining commitment release (`₹5,000` release → `₹43,000` available in `D15`); closes PO when open hits `0` with `recognised_paise > 0`.
- **Grants:** All 3 RPCs use `SECURITY DEFINER`, `SET search_path = ''`, **`REVOKE ALL ... FROM PUBLIC, anon, authenticated`**, and **`GRANT EXECUTE ... TO service_role`**.

## 3. Isolated Rehearsal & Backwards-Compatibility Evidence

- Clean replay (`000001..000029`) + upgrade (`000017 → 000029`) + `471`-row idempotent bootstrap + SQL RLS + `117/117` E2E (`6/6` `P83`, `10/10` `P82`, `9/9` `P81`, `6/6` `P8`, `13/13` `P7`, `24/24` Auth, `18/18` P2, `8/8` P3, `9/9` P4, `7/7` P5, `7/7` P6) + `22/22` Playwright browser suites GREEN in CI (`52753433808`).
- **Backwards compatibility with previous Worker (`a6799908` / `acd7e19`) & legacy rows:**
  - `payload_hash` and `file_sha256` are **nullable**; existing rows remain valid without rewrite.
  - Updated `learning/route.ts` falls back to strict field equality (`text_body`, `file_name`, `file_sha256`) when `payload_hash` is `NULL` (verified in `P82-01` against legacy `v0.1.1` `mobhw-*` keys → `409 IDEMPOTENCY_KEY_CONFLICT`).
  - Older Worker `a6799908` never touches the new nullable columns or new RPCs, so **Worker rollback to `a6799908` is 100% compatible with an upgraded `000029` database**.

*(Note on split migration history: Hosted `pbabwsihoffmlujgykdp` carries `40` history entries through `000028` because earlier phases applied multi-part chunks cleanly. Never re-run old migrations to align entry counts — verify schema/columns directly!)*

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
2. **Apply `000029` once** via Supabase MCP `apply_migration` or CLI (`sha256=daa6025b...d638`). If the call **times out**, DO NOT blindly retry: query `information_schema.columns`, `pg_proc`, and `supabase_migrations.schema_migrations` first to verify whether the transaction committed.
3. **Verify DB post-apply:** `2` new nullable columns, `3` new RPCs locked to `service_role` only (`anon`/`authenticated` `has_function_privilege = false`), `207/207` RLS ON, `hr_enabled=true`, `transport_enabled=true`, other 11 flags OFF, `students=0`.
4. **Build & deploy Worker** from the approved commit (`npm run build:vinext && npx cf deploy --dry-run --prebuilt && npx cf deploy --prebuilt`), confirming `SUPABASE_SECRET_KEY` (`secret_text`) stays bound and `domains: []`.
5. **Run remote non-writing checks** (`verify-preview-or-remote.mjs --phase7 --expect-live-finance-off` + `server-status` 5/5 + `401 private, no-store` on `/api/v1/learning`, `/api/v1/me/invoices`, `/api/v1/staff/inventory`).
6. **Halt conditions:** Unexpected Supabase project ref, duplicate non-null `idempotency_key` rows, `students > 0` mismatch, missing `SUPABASE_SECRET_KEY`, `externalDeliveryEnabled: true`, or any `5xx` on health/public routes.
7. **Rollback vs Forward Repair (Separated):**
   - **Worker rollback (fast, non-destructive):** `npx cf rollback` / revert to Version **`a6799908-f39c-4ddb-9fdc-79c079224287`**. Safe with `000029` schema already applied.
   - **Database forward repair:** Because `000029` is strictly additive, fix any RPC/policy defect with a new additive migration (`000030_*.sql`) — never run destructive `DROP TABLE` / `supabase db reset` on hosted staging.

## 6. Recommendation & Unresolved Risks

- **Recommendation:** **`APPROVE FOR STAGING APPLICATION`** (subject to owner confirming backup status + live preflight SQL above). Zero unresolved blocker bugs remain in the 6 backend files.
- **Residual risks:** (a) Live hosted `pbabwsihoffmlujgykdp` currently has `0` students/POs, so post-apply checks validate schema/grants/auth rather than populated data until real pilot onboarding; (b) keep `ENABLE_LIVE_FINANCE` **OFF** until accountant/owner sign-off and `FINANCE_VAULT_KEY` provisioning.
