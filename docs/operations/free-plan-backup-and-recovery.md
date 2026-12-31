# Supabase Free-Plan Logical Backup & Recovery Runbook

> **Status (2026-12-31):** Hosted Supabase project `pbabwsihoffmlujgykdp` (**SKP SPS Staging**) runs on the **Supabase Free plan**, which does **not** include managed daily backups or Point-in-Time Recovery (PITR). A restorable backup of the actual hosted project has **not** yet been created or verified.
>
> **One-Time Pre-`000030` Staging Waiver (2026-12-31):** Owner explicitly selected **Option B**, waiving the pre-`000030` backup gate **exclusively** for staging project `pbabwsihoffmlujgykdp`, migration `20261231000030_phase8_school_id_login.sql` (applied as `20261231092958`, `sha256: e60b2787a3e9230b10f74abe9b7a9719bd86e1f10a5bb751abc89f4345ff45b8`), Worker `skp-school-os-staging`, and backend SHA `3dd42ac37cb6d5da51dede242d697cbcda54d327` (`students=0`, `storage_objects=0`). Sanitized pre-`000030` inventory: [`phase8-pre-000030-staging-inventory-2026-12-31.md`](phase8-pre-000030-staging-inventory-2026-12-31.md).
>
> **Scope Limit:** This waiver does **NOT** apply to production, future migrations (`000031+`), real student onboarding, or live finance. **Encrypted export + isolated restore rehearsal (or upgrading to managed backups/PITR) remain strictly REQUIRED before any real student onboarding or live finance activation.**
>
> Reference: [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)

## What Existing Checks Do **Not** Prove

- Postgres `pg_stat_archiver` counters confirm WAL archiving inside the host infrastructure only; on the Free plan they do **not** provide owner-downloadable snapshots or PITR.
- Clean schema replay (`000001..000030`) and CI synthetic T15 `pg_dump`/`pg_restore` prove schema and script mechanics on disposable databases — **never** recoverability of real hosted records.

## Owner-Controlled Export Procedure (Run Privately — Never in CI)

> **Safety rules:** Never commit dumps to Git, never upload dumps to GitHub Actions artifacts, never store unencrypted dumps inside OneDrive/synced Desktop folders, and never paste secrets or connection strings into chat.

### 1. Logical Database Export (Application Data, Schema & Roles)

Connect directly with the Supabase CLI using the owner's direct/session database URL (stored only in a transient shell variable):

```bash
# 1. Roles (metadata only; excludes managed superuser passwords)
supabase db dump --db-url "$DIRECT_DB_URL" --role-only -f skp-roles-$(date -u +%Y%m%d).sql

# 2. Application schemas (public + app_private) — schema + data
pg_dump "$DIRECT_DB_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=app_private \
  -f skp-app-$(date -u +%Y%m%d).dump

# 3. Checksum manifest
sha256sum skp-roles-*.sql skp-app-*.dump > SHA256SUMS.txt
```

### 2. Documented Managed-Schema & Auth Limitations

- **Supabase Auth (`auth.*`):** Password hashes, TOTP MFA factors/secrets, active sessions, and identity rows reside in the managed `auth` schema. A plain `public`/`app_private` dump **does not** restore user passwords or enrolled MFA factors. After restoring to a fresh project, users must re-verify or re-enrol MFA unless Supabase-supported project migration tooling preserves `auth` safely under matching secrets/keys.
- **Managed extensions/triggers:** `storage.*`, `realtime.*`, and `supabase_migrations.*` are managed by the platform. Restore schema migrations cleanly first before loading application data if rebuilding from scratch.
- **App configuration outside SQL:** Keep an encrypted inventory (without committing values) of:
  - Worker environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_APP_ORIGIN`, `ENABLE_EXTERNAL_DELIVERY=false`, `ENABLE_LIVE_FINANCE` state)
  - Encrypted Worker secret slot names (`SUPABASE_SECRET_KEY`, `FINANCE_VAULT_KEY` if ever enabled)
  - Supabase Auth redirect URLs and provider settings
  - Cloudflare Worker deployment ID / Git commit SHA

### 3. Storage Object Export & Checksum Manifest

Export every object from **both** public and private buckets (`public-media`, `academic-files`, `certificates`, `payment-proofs`, etc.) via an owner-run script reading `SUPABASE_URL` + `SUPABASE_SECRET_KEY` from local memory only, writing to a private encrypted directory with a matching `storage-SHA256SUMS.txt` manifest mapping `<bucket>/<object_path>` → `sha256` + byte length.

### 4. Encryption, Storage & Retention

- Encrypt the export bundle (`skp-roles-*.sql`, `skp-app-*.dump`, `storage/`, manifests) using `age` or `gpg` with an owner-held key stored separately from the archive.
- **Note for Windows build host (checked 2026-12-31):** `gpg` is already installed (`C:\Program Files\Git\usr\bin\gpg.exe`), and `openssl` is installed; `pg_dump`, `pg_restore`, `psql`, `supabase`, and `docker` are **not** installed locally. To encrypt an export tarball privately on Windows using symmetric AES-256:
  ```powershell
  # Run OUTSIDE this repo and OUTSIDE OneDrive/synced Desktop!
  & "C:\Program Files\Git\usr\bin\gpg.exe" --symmetric --cipher-algo AES256 -o skp-backup-$(Get-Date -UFormat %Y%m%d).tar.gz.gpg skp-backup.tar.gz
  ```
- Store encrypted archives outside this repository and outside synced Desktop/OneDrive folders (e.g., offline encrypted drive + separate private cloud vault).
- Suggested retention before production onboarding: daily exports (14 days), weekly (8 weeks), monthly (12 months). Verify zero stale plaintext copies remain after encryption.

### 5. Isolated Restore Rehearsal (Never Over Hosted Staging!)

1. Start a disposable local Postgres / Supabase stack (`supabase start` or ephemeral container).
2. Restore roles/schema/data with `pg_restore --exit-on-error --no-owner --no-privileges`.
3. Verify table counts (`roles=24`, `permissions=117`, `role_permissions=303` as of `000030`), RLS enabled (`relrowsecurity = true`) on `public.login_identifiers`, `app_private.session_auth_entries`, and all application tables, and an application read via `/api/v1/public/school` + authenticated RLS query.
4. Re-upload sample Storage objects into the local bucket and compare SHA-256 against `storage-SHA256SUMS.txt`.
5. Destroy the disposable container and record the date, operator, dump checksum prefix, and pass/fail result.

## Current Rehearsal Gap & Recovery Analysis (2026-12-31)

- **Waiver Expired:** The one-time Option B pre-`000030` staging waiver **expired after `20261231092958`**. Do **not** reuse it for `000031+`, production, real student onboarding, or live finance.
- **Verified locally (synthetic `gpg` drill — 2026-12-31):** `node tools/backup/verify-local-backup-drill.mjs` passed (`BACKUP_DRILL_PASS: encrypted=4 restored=4 checksumsVerified=3 corruptRejected=true wrongKeyRejected=true wrongTargetRefused=true durationMs=3577` using `C:\Program Files\Git\usr\bin\gpg.exe` AES-256 symmetric encryption with passphrase passed on stdin FD 0, never argv).
- **Verified in CI (synthetic only):** `supabase-integration.yml` runs `pg_dump --format=custom` → `pg_restore --exit-on-error`, checks restored catalog counts + RLS on `public.login_identifiers` & `app_private.session_auth_entries`, and verifies a synthetic Storage upload/download SHA-256 roundtrip.
- **Not yet run on hosted staging:** Actual owner-controlled export of `pbabwsihoffmlujgykdp` and offline restore test (Windows host currently lacks `pg_dump`, `pg_restore`, `psql`, `supabase`, and `docker`). Upgrade to a Supabase plan with managed backups/PITR **or** complete and schedule this owner-controlled encrypted export workflow before any live student onboarding or live finance activation.

### Proposed Recovery Targets (For Owner Approval Before Production)

| Metric | Suggested Target | Why |
| --- | --- | --- |
| **RPO (Max Data Loss)** | `<= 24 hours` (daily encrypted off-project export) or `<= 5 minutes` (Supabase Pro PITR) | Financial receipts and daily attendance require minimal loss window |
| **RTO (Restore Time)** | `<= 4 hours` (application DB + Storage + re-configured Worker + Auth re-verification) | Allows same-day office continuity |
| **Account Recovery Plan** | Re-issue Auth invite / password reset + re-enrol TOTP MFA after restoring `public` + `app_private` | Managed `auth.*` hashes and MFA secrets are excluded from logical `public`/`app_private` dumps |

### Review of 4 Post-`000030` `unindexed_foreign_keys` (`INFO` Advisor Notes — No Hosted SQL Applied)

| Table / Column | Lookup / Join Pattern | Recommendation |
| --- | --- | --- |
| `app_private.session_auth_entries(school_id)` | Used only on `ON DELETE RESTRICT` school delete/admin audit; hot path queries PK `session_id` and `idx_sess_entry_user(auth_user_id, issued_at DESC)`. | **Keep deferred** (zero hot-path benefit; add only if school-wide session reporting query appears). |
| `app_private.id_recovery_tokens(school_id)` | Hot path queries unique `token_hash` or `idx_id_recovery_ident(login_identifier_id, expires_at DESC)`. | **Keep deferred** unless admin token-revocation dashboard filters by `school_id`. |
| `app_private.id_recovery_tokens(profile_id)` | Helpful if revoking all pending recovery codes for a specific user on account suspension. | **Optional additive index** in a future reviewed `000031` migration (`idx_id_recovery_profile`). |
| `app_private.id_recovery_tokens(issued_by)` | Rarely queried (`ON DELETE RESTRICT` FK only). | **Keep deferred**. |

- **Existing unused indexes (`542 → 551` `INFO`):** **Do NOT drop** any index based on empty staging telemetry (`students=0`). Re-evaluate only after representative live workload telemetry.
- **Intentional deny-by-default server-only tables (`rls_enabled_no_policy: 75 → 79` `INFO`):** Retain zero client policies on `public.login_identifiers` and all `app_private.*` tables.
