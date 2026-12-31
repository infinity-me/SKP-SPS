# SKP School OS 2.0 — Gate C Proposal: Hardened Login IDs Worker Update (**DEPLOYED & OWNER 4/4 PASS**)

**Status:** **`DEPLOYED TO STAGING — OWNER 4/4 PASS (2026-12-31)`** (no hosted migration; `225/225` remote non-writing checks `PASS`; owner confirmed Admin MFA `PASS`, `server-status 5/5` `PASS`, `/admin/login-ids` `PASS`, logout `401` `PASS`)
**Deployed Gate C Version:** `skp-school-os-staging` Version **`8aec5d9e-b6ca-4e29-a188-fb4169921f03`** (Deployment **`41dea36f-5fc0-4bfc-b726-bb0ff837d9c0`**, `2026-12-31T15:01:41.584675Z`, `42 ms` startup, `257` assets, `6364.70 KiB` / `1756.53 KiB` gzip, `GATE_C_ASSET_FILES=207 GATE_C_BAD_HITS=0`, `GATE_C_LIVE_CHUNKS=17 BAD_HITS=0`, `SUPABASE_SECRET_KEY` `secret_text` preserved, `domains: []`)
**Immediately Preceding Safe Rollback Baseline:** **`7498ed98-aee7-4b37-a6af-403504e50114`** (SHA **`3dd42ac37cb6d5da51dede242d697cbcda54d327`**, migration `20261231092958` `phase8_school_id_login`; owner `4/4 PASS` belongs strictly to `7498ed98`)
**Deployed Gate C Implementation Source SHA:** **`32d54c681cc0122be9d030d680bf57dd6a410427`** (clean detached worktree; CI [`52979605419`](https://github.com/infinity-me/SKP-SPS/actions/runs/52979605419) **`SUCCESS`** + [`52979605409`](https://github.com/infinity-me/SKP-SPS/actions/runs/52979605409) **`SUCCESS`**, plus Mobile Native [`52978380051`](https://github.com/infinity-me/SKP-SPS/actions/runs/52978380051) on `9fb7906` **`SUCCESS`** — zero app/mobile diffs vs `32d54c6`)

## 1. Exact File-Level Diff vs Live `3dd42ac`

Only **4** frontend/server runtime files (+ **1** Playwright spec) changed relative to deployed `3dd42ac`:
1. `frontend/src/server/operations/db.ts` — adds `writeAuditEventStrict` returning `{ ok: true } | { ok: false; code }` (existing `writeAuditEvent` untouched).
2. `frontend/src/lib/auth/login-id-eligibility.ts` *(new)* — single shared server-side eligibility service (`getSchoolTodayIst`, fail-closed `loadSchoolAdminProfileIds` capped at `50_000`, `loadSchoolBranches`, `listLinkedSourceRecords` with class/section/roll/designation labels, and `evaluateLoginIdEligibility` verifying active profile, date-valid membership, admin exclusion, category/role match, branch ownership, active source record & exact normalized school number match, active duplicate ID & profile-category conflicts).
3. `frontend/src/app/api/v1/admin/login-identifiers/route.ts` — fixes `PGRST201` FK hint (`profiles!memberships_profile_id_fkey!inner`), adds `?linkedRecordsFor=<uuid>&linkedCategory=<cat>`, school-scoped `?profilesOnly=1` (removes global 1,000-row scan, returns `contextLabel` + `profilesIncomplete`), school-scoped `?q=` via `profiles!login_identifiers_profile_id_fkey!inner(display_name)` (returns `searchIncomplete`), `preview_batch` via shared evaluator with `reasons[]`, live eligibility re-check on `assign`/`reactivate`/`issue_recovery_token`, `revoke` always permitted + calls `p8_revoke_user_session_entries` (`sessionsRevoked`), `409 ALREADY_REVOKED`/`ALREADY_ACTIVE` guards, and `writeAuditEventStrict` returning `auditRecorded`/`auditWarning` + sanitized `login_id_audit_failure` log. Preserves anonymous `?limit=999` → `422` and valid anon → `401 private, no-store`.
4. `frontend/src/app/admin/login-ids/page.tsx` — **removes `"Linked Record Reference ID"` UUID text input completely**; auto-preselects single active linked record, labelled `<select>` for multiple, clear EN/HI guidance for zero (no silent fallback to manual), explicit Manual ID radio, resets preview/linked state on change, zero truncated UUID fallbacks (`"Linked School Account"`), duplicate Hindi name `contextLabel` in picker, readable Preview card with `reasons[]`, and amber disclosures for `searchIncomplete`, `profilesIncomplete`, `auditWarning`, and `historyPartial` **even when `auditItems.length === 0`**.
5. `frontend/tests/gate-c-login-ids-clerk.spec.mjs` *(new test only)* — signed-in Playwright EN/HI clerk journey (`total=4 pass=4 fail=0`, zero overflow at `390x844`).

## 2. Database & Optional Future `000031` Enhancements

- **Required hosted migration for Gate C:** **NONE** (`000030` `20261231092958` is already applied and sufficient).
- **Optional future `000031` SQL enhancements (NOT applied, NOT required for Gate C):**
  - `public.p8_mutate_login_identifier_with_audit(...)` — atomic DB-level write + audit event (eliminates the tiny window where a mutation succeeds while `writeAuditEventStrict` surfaces `auditWarning`).
  - `public.p8_revoke_id_recovery_tokens_for_identifier(...)` — revokes unused recovery tokens on suspend so a previously issued token cannot revive after reactivation (`p8_lookup_id_recovery_token` currently lacks `issued_at`).
  - `idx_id_recovery_profile` on `app_private.id_recovery_tokens(profile_id)` (`INFO` advisor note).
  - `public.get_login_id_audit_events(...)` — pushes audit filtering into Postgres instead of bounded `2,000`-event RPC scan.
- *(Reminder: one-time Option B pre-`000030` backup waiver is **EXPIRED**. Any future `000031+` migration requires a verified hosted backup + restore drill first.)*

## 3. Dry-Run Build Metadata (`cf deploy --dry-run --prebuilt`, from `ab356f0`, unchanged runtime in `32d54c6`)

- **Static assets:** `257` files
- **Worker upload:** **`6364.32 KiB` raw / `1755.93 KiB` gzip** (`+50.79 KiB` raw / `+12.54 KiB` gzip vs `7498ed98`)
- **Client asset secret/URL scan:** **`GATE_C_ASSET_FILES=207 GATE_C_BAD_HITS=0`**
- **Bindings / domains / secrets to preserve:** `env.ASSETS` only, `domains: []`, `SUPABASE_SECRET_KEY` (`secret_text`), `ENABLE_LIVE_FINANCE` OFF, `ENABLE_EXTERNAL_DELIVERY=false`, `LIVE_IMPORT_DISABLED` enforced, `hr_enabled=true`, `transport_enabled=true`, remaining `14` flags OFF.

## 4. Isolated Verification Evidence (`52979605409` on `32d54c6`)

- **`GC-01`** anonymous contract: `?limit=999` → `422 private, no-store`, valid list/`profilesOnly`/`linkedRecordsFor`/`auditOnly` → `401 private, no-store`.
- **`GC-02`** `>1,000` cross-school Hindi names: `found=2/2 decoys=1020 ms=92` (School A disambiguated by Class/Section + Admission No).
- **`GC-03`** linked lookup, wrong-school block, preview & school-scoped search: `searchMs=35 total=1`.
- **`GC-04`** reactivate/recovery re-checks & suspend session revocation: `exited=422`, `suspend=200/revoked`, `dupRevoke=409`, `newAdmin=403`, `oldSess=0 roles`.
- **`GC-05`** partial audit disclosure on zero matches: `events=2050 items=0 historyPartial=true`.
- **`PHASE8_4_SCHOOL_ID_E2E_PASS: 11/11`** (with strict Gate C guard enforcing `source_record_id`!).
- **`GATE_C_CLERK_BROWSER_SUMMARY: total=4 pass=4 fail=0`** (no UUID input, EN/HI toggle, duplicate Hindi name disambiguation, auto-preselect, preview → confirm → reload, `390x844` zero overflow).

## 5. Compatibility & Safe Recovery Rules

- **Mobile Compatibility:** 100% compatible with `v0.1.5`–`v0.1.11` Android clients (zero auth/mobile API route changes).
- **Unsafe rollback targets (EXCLUDED):** Do **NOT** roll back to **`f8670956`** (restores multi-role leak & `localhost:5000`) or **`a6799908`** (restores unreleased-feedback privacy defect).
- **Safe Recovery:** If an issue appears after an approved future deploy of Gate C, prefer containment + forward fix, or restore exact **`7498ed98-aee7-4b37-a6af-403504e50114`** (`3dd42ac`).

## 6. Non-Writing Post-Deploy Probes (Run Only After Separate Owner Approval)

1. `verify-preview-or-remote.mjs --phase7 --expect-live-finance-off` (`193/193`)
2. `verify-phase8-remote-guards.mjs --expect-live-finance-off` (`21/21`)
3. `GET /api/v1/admin/login-identifiers` (anon) → `401 private, no-store`
4. `GET /api/v1/admin/login-identifiers?auditOnly=1` (anon) → `401 private, no-store`
5. `GET /api/v1/admin/login-identifiers?profilesOnly=1` (anon) → `401 private, no-store`
6. `GET /api/v1/admin/login-identifiers?linkedRecordsFor=<uuid>&linkedCategory=student` (anon) → `401 private, no-store`
7. `GET /api/v1/admin/login-identifiers?limit=999` (invalid) → `422 private, no-store`
8. `POST /api/v1/auth/school-id-login` cross-origin `403`, email `422`; `POST /api/v1/learning` malformed JSON anon `401 private, no-store`; `POST /api/v1/payment-instructions` `403`; `POST /api/v1/internal/outbox/process` `503`.
9. Fresh cold/warm `/api/v1/health` latency + live chunk scan (`0` secret/`localhost:5000` hits) + `SUPABASE_SECRET_KEY` (`secret_text`) preservation check.
10. **Owner Private Checks on `8aec5d9e` (2026-12-31): `4/4 PASS`** — Admin Email + MFA `PASS`, `server-status 5/5` `PASS`, `/admin/login-ids` `PASS`, logout fresh `401` `PASS`. *(Note: deferred `000031` items — atomic audit RPC & permanent recovery-code revocation on suspend — remain tracked before real credential issuance.)*
