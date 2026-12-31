# SKP School OS 2.0 — Gate C Proposal: Login IDs Office Worker Update (**DRAFT — NOT DEPLOYED**)

**Status:** **`PREPARED ONLY — DO NOT DEPLOY WITHOUT SEPARATE OWNER APPROVAL`**
**Current Live Worker (Compatibility Baseline):** `skp-school-os-staging` Version **`7498ed98-aee7-4b37-a6af-403504e50114`** (SHA **`3dd42ac37cb6d5da51dede242d697cbcda54d327`**, migration `20261231092958` `phase8_school_id_login`)
**Proposed Branch Scope (`3dd42ac` → `2728cdb` `v0.1.10` triple-green candidate):** Only **2** frontend/server files changed relative to deployed `3dd42ac`:
1. `frontend/src/app/api/v1/admin/login-identifiers/route.ts` *(includes `PGRST201` explicit FK fix `profiles!memberships_profile_id_fkey!inner(...)` verified in `52959455560` P8.4 `11/11`!)*
2. `frontend/src/app/admin/login-ids/page.tsx`

*(All other changes in `3dd42ac..2728cdb` touch `apps/*`, `packages/mobile-core/*`, `tests/*`, `tools/*`, `.github/workflows/mobile-native.yml`, and `docs/*` — zero backend schema or other API routes changed.)*

## 1. Database & Schema Impact

- **Required migration:** **NONE** (`000030` `20261231092958` is already applied and sufficient).
- **Optional future optimization (NOT applied, NOT required here):** `public.get_login_id_audit_events` RPC to push audit filtering into Postgres instead of bounded `2,000`-event RPC scan, and `idx_id_recovery_profile` on `app_private.id_recovery_tokens(profile_id)`.

## 2. Dry-Run Build Metadata (`cf deploy --dry-run --prebuilt`)

- **Static assets:** `257` files
- **Worker upload:** **`6342.17 KiB` raw / `1751.86 KiB` gzip** (`+28.64 KiB` raw / `+8.47 KiB` gzip vs `7498ed98`)
- **Bindings / domains / secrets to preserve:** `env.ASSETS` only, `domains: []`, `SUPABASE_SECRET_KEY` (`secret_text`), `ENABLE_LIVE_FINANCE` OFF, `ENABLE_EXTERNAL_DELIVERY=false`, `LIVE_IMPORT_DISABLED` enforced, `hr_enabled=true`, `transport_enabled=true`, remaining `14` flags OFF.

## 3. Functional Improvements Included

- Server-side parameterized search (`q` across raw ID, normalized ID, source kind, and English/Hindi Devanagari `profiles.display_name`) **before** pagination (`limit<=100`, stable `(assigned_at DESC, id DESC)` tie-breaker — matches past row `300`).
- Dedicated paginated eligible-profile picker (`?profilesOnly=1`) enforcing active date-valid memberships (`valid_from <= schoolToday <= valid_to`), excluding `guardian` and **all** `admin` profiles across **every** membership page (dual-role admins stay email + MFA only, enforced `403 ADMIN_ACCOUNT_EMAIL_ONLY` on `POST assign` too).
- Dedicated Login ID audit query (`?auditOnly=1`) enforcing `audit.read + AAL2` separately (`403` restricted history vs `200 []` empty vs `historyPartial`).
- Guided EN/HI clerk workflow: **Find person → Choose ID → Preview (`preview_batch`) → Confirm → Result**, confirmation + required reason (`>= 3` chars) before Suspend/Reactivate, ephemeral recovery code with explicit Hide/Clear control, and safe `requestId` references on errors.

## 4. Compatibility & Rollback / Forward-Repair Safety

- **Mobile Compatibility:** 100% compatible with `v0.1.5`–`v0.1.10` Android clients (zero auth/mobile API route changes).
- **Safe Recovery:** Do **NOT** auto-rollback to `f8670956` (restores multi-role leak & `localhost:5000`) or `a6799908` (restores unreleased-feedback leak). If an issue appears after an approved future deploy of this candidate, prefer containment + forward fix or restoring exact `7498ed98` (`3dd42ac`).

## 5. Non-Writing Post-Deploy Probes (Run Only After Separate Owner Approval)

1. `verify-preview-or-remote.mjs --phase7 --expect-live-finance-off` (`193/193`)
2. `verify-phase8-remote-guards.mjs --expect-live-finance-off` (`21/21`)
3. `GET /api/v1/admin/login-identifiers` (anon) → `401 private, no-store`
4. `GET /api/v1/admin/login-identifiers?auditOnly=1` (anon) → `401 private, no-store`
5. `GET /api/v1/admin/login-identifiers?limit=999` (invalid) → `422 private, no-store`
6. `GET /api/v1/admin/login-identifiers?profilesOnly=1` (anon) → `401 private, no-store`
7. `POST /api/v1/auth/school-id-login` cross-origin `403`, email `422`; `POST /api/v1/learning` malformed JSON anon `401 private, no-store`; `POST /api/v1/payment-instructions` `403`; `POST /api/v1/internal/outbox/process` `503`.
8. Fresh cold/warm `/api/v1/health` latency comparison + live chunk scan (`0` secret/`localhost:5000` hits).
9. **Renewed Owner Private Checks:** Admin Email + MFA login → `server-status 5/5` → `/admin/login-ids` load (EN/HI toggle, empty search, audit panel) → logout → fresh `401`.
