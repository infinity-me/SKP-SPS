# Supabase Free-Plan Logical Backup, Effective Grants & Recovery Runbook

> **Current Status:** See [`docs/plan/status.md`](../plan/status.md). Hosted Supabase project `pbabwsihoffmlujgykdp` (**SKP SPS Staging**) runs on the **Supabase Free plan** (no managed daily backups or PITR). A verified backup of the **actual hosted project** has **NOT** yet been captured or restored.
>
> **Cloud-First Rule:** Do **not** run actual hosted exports in GitHub Actions or install PG17 on the owner's laptop just for automated tests — disposable CI validates the operator script against **separate** empty PG17 + Storage stacks, while an actual hosted export stays strictly **owner-controlled** on a private encrypted workstation.
>
> **One-Time Pre-`000030` Staging Waiver (EXPIRED):** Owner selected **Option B** exclusively for `pbabwsihoffmlujgykdp` migration `000030` (`20261231092958`, Worker `7498ed98`, SHA `3dd42ac`, `students=0`, `storage_objects=0`). **It cannot cover `000031+`, real student onboarding, live finance, or production.**
>
> References: [PostgreSQL 17 `pg_restore`](https://www.postgresql.org/docs/17/app-pgrestore.html) · [Supabase Backups Coverage](https://supabase.com/docs/guides/platform/backups)

## 1. Single Reproducible Restore Path (Fixes `--no-privileges` Gap)

Choose **one** clean path — never load full schema DDL twice and never blindly pass `--no-privileges` without reconstructing effective grants:

1. **Clean compatible Supabase baseline** (same Postgres `17.x` major version with `extensions`, `auth`, `storage` managed schemas present).
2. **Preserve ALL object `GRANT` / `REVOKE` in the logical archive** (`pg_dump --format=custom --no-owner --schema=public --schema=app_private` — **omitting `--no-privileges`**, because cluster roles `anon`, `authenticated`, and `service_role` already exist on Supabase targets; filter **only** managed `DEFAULT ACL ... supabase_admin` lines via `pg_restore --list` so non-superuser `postgres` can run `pg_restore --no-owner --exit-on-error --use-list=skp-restore.list` without `permission denied to change default privileges`, while keeping 100% of table/view/sequence/function `ACL`s intact).
3. **If performing a data-only import onto a freshly migrated (`000001..000030`) project instead:** Do **NOT** re-run `institution-bootstrap.mjs` over imported school rows (prevents double bootstrap), verify Auth UUID mappings before importing `profiles.auth_user_id`, and run `pg_restore --data-only --disable-triggers --exit-on-error`.
4. **Restore Storage object bytes separately** (SQL dumps NEVER contain file bytes!) and verify every `<bucket>/<path>` SHA-256 against `storage-SHA256SUMS.txt`.
5. **Run the mandatory effective-grants SQL audit** (`tools/backup/skp-effective-grants-check.sql`) — proves `anon`/`authenticated`/`service_role` privileges on `public.login_identifiers`, every `app_private.*` table, and all **11** `public.p8_*` `SECURITY DEFINER` RPCs (plus locked `search_path = ''`, zero `anon` writes, and zero `service_role` `DELETE` on `login_identifiers`). **RLS enabled counts alone never pass!**
6. **Verify application-level recovery checks:** catalog counts (`roles=24`, `permissions=117`, `role_permissions=303` on `000030`), school totals, guardian cross-child isolation, a staff login, and password/MFA re-enrolment.

## 2. Managed vs Uncovered Component Matrix

| Component | Included in Logical `public`/`app_private` Dump? | Recovery Action / Limitation |
| --- | :---: | :--- |
| Application tables, rows, indexes, RLS policies, triggers, functions (`public` & `app_private`) | **YES** | Restored directly by `pg_restore --no-owner --exit-on-error` (preserves `GRANT`/`REVOKE`). |
| Effective table/function privileges (`anon`, `authenticated`, `service_role`) | **YES** *(when `--no-privileges` omitted)* | Verified by `tools/backup/skp-effective-grants-check.sql`. |
| **Supabase Auth (`auth.users`, password hashes, TOTP MFA factors, active sessions)** | **NO** | Managed schema. After restoring to a fresh project, users must reset passwords / re-accept invites and **re-enrol TOTP MFA** (`provision-first-admin.mjs` for first admin if needed). |
| **Storage object bytes (`public-media`, private docs, receipts, certificates)** | **NO** | Export/import separately via authenticated Storage API + `storage-SHA256SUMS.txt`. |
| **Storage bucket definitions & `storage.objects` policies** | **NO** | Recreate from reviewed migrations (`000001..000030`) before restoring object bytes. |
| **Extensions (`pgcrypto`, `btree_gist`) & `supabase_migrations` history** | **NO** | Provision extensions via baseline Supabase setup; record migration head separately. |
| **Cloudflare Worker env vars & encrypted secrets** | **NO** | Keep encrypted offline inventory of slot names & public vars (`SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_*`, `ENABLE_LIVE_FINANCE`, `ENABLE_EXTERNAL_DELIVERY`, Auth redirect URLs, active Worker version SHA). |

## 3. Private Windows Operator Guide (Owner-Run Only — Never in CI)

> **Storage rule:** Run inside a private encrypted directory **outside** this Git repo and **outside** OneDrive/synced Desktop folders (e.g., BitLocker/external drive `E:\skp-vault\`). Never pass database URLs, passwords, or passphrases in command arguments, chat, tickets, or CI artifacts.
>
> **Important:** Do **NOT** use an inline `postgresql://postgres:<ref>.supabase.co:5432/...` URI — copy the **exact** direct or session-pooler host, port, database, and user from the **Supabase Dashboard → Connect** panel privately into separate libpq environment variables or a protected `pg_service.conf` file with `sslmode=require` (see [PostgreSQL 17 connection parameters](https://www.postgresql.org/docs/17/libpq-connect.html)).

**Provenance & Partial vs Full Guards (`skp-backup-operator.ps1`):**
- `-SourceMode HostedReadOnly` parses `-PgServiceFile` / `-PgServiceName` (`sslmode=require|verify-ca|verify-full` required; passwords never copied) and binds `-ExpectedProjectRef` strictly to BOTH the effective DB host/user (`db.<ref>.supabase.co` or `*.pooler.supabase.com` w/ `.<ref>` user suffix) AND `-SourceStorageUrl` (`https://<ref>.supabase.co`). Mismatches fail before connecting.
- Full captures require `-SourceStorageUrl` + `-SourceStorageKeyEnvVar` (`archiveKind: "full"`, `listedComplete: true`, `storageComplete: true` with per-object byte sizes and SHA-256). `-DbOnlyPartial` produces `archiveKind: "db_only_partial"` which **refuses** full `VerifyArchive` / `IsolatedRestore` passes.
- Full `IsolatedRestore` refuses matching source Storage origins (`SAME_STORAGE_ORIGIN_REFUSED`), refuses non-empty target DBs or populated Storage buckets (`NON_EMPTY_TARGET_REFUSED` / `NON_EMPTY_STORAGE_REFUSED`), omits `x-upsert`, recreates bucket privacy flags (including empty buckets), downloads every restored byte back to verify size + SHA-256, and verifies private buckets deny anonymous reads (`!= 200`).
- **Managed dependencies NOT recreated by any logical archive:** `auth.users` passwords & TOTP MFA factors (note: `public.profiles.auth_user_id` enforces a foreign key to `auth.users(id)` — during a real fresh-project restore, matching `auth.users(id)` rows must exist or be relinked before `profiles_auth_user_id_fkey` validates; then delete stale source UUIDs, clear `app_private.session_auth_entries`, have users reset passwords and re-enrol MFA), `storage.objects` RLS policies (replay reviewed migrations), extensions / `supabase_migrations` history, and Cloudflare Worker env/secrets.

**Tool availability (not required for CI):** Windows host lacks `docker`, `supabase`, `psql`, `pg_dump`, `pg_restore`, `maestro` — only needed on the private workstation where an owner-controlled hosted export/restore is executed.

**Tested operator utility:** [`tools/backup/skp-backup-operator.ps1`](../../tools/backup/skp-backup-operator.ps1) (defaults strictly to `SyntheticCapture`; refuses hosted restores, refuses output inside Git/OneDrive/Desktop, refuses failed Storage listings and missing objects, requires explicit `-ConfirmHostedRead` for any hosted read, and has NO `-Password` parameter).

```powershell
# 0. Check Windows prerequisites (synthetic mode works even before PG17 is installed!)
.\tools\backup\skp-backup-operator.ps1 -Mode Preflight
.\tools\backup\skp-backup-operator.ps1 -Mode SyntheticCapture   # default mode

# 1. Protected pg_service.conf (saved ONLY inside encrypted vault, e.g. E:\skp-vault\pg_service.conf):
#    [skp_staging_ro]
#    host=<exact-host-from-dashboard-connect-panel>
#    port=<exact-port-from-dashboard-connect-panel>
#    dbname=postgres
#    user=<exact-user-from-dashboard-connect-panel>
#    sslmode=require
#    channel_binding=prefer

# 2. Transient session-only env vars (NEVER saved to disk, shell history, or repo files!)
$env:PGSERVICEFILE = "E:\skp-vault\pg_service.conf"
$env:PGSERVICE     = "skp_staging_ro"
$env:PGPASSWORD    = Read-Host "Enter Supabase DB password" -MaskInput

# 3. Put app.dump, filtered restore.list, buckets.json, storage/, storage-SHA256SUMS.txt,
#    migrations.json, config-inventory.json & SHA256SUMS.txt inside ONE protected bundle root!
#    Prefer running the operational script directly (handles ALL steps, pagination, encryption & cleanup):
.\tools\backup\skp-backup-operator.ps1 -Mode CaptureBundle -SourceMode HostedReadOnly `
  -ConfirmHostedRead -ExpectedProjectRef pbabwsihoffmlujgykdp `
  -PgServiceFile E:\skp-vault\pg_service.conf -PgServiceName skp_staging_ro `
  -OutputDir E:\skp-vault\archives -BundleName skp-staging-YYYYMMDD `
  -ReceiptPath E:\skp-vault\archives\receipt-YYYYMMDD.json

#    (Or manually inside ONE E:\skp-vault\bundle\ directory — never leave dump/list beside it!)
New-Item -ItemType Directory -Force E:\skp-vault\bundle\storage | Out-Null
pg_dump --no-password --format=custom --no-owner `
  --schema=public --schema=app_private -f E:\skp-vault\bundle\app.dump
pg_restore --list E:\skp-vault\bundle\app.dump | awk '
  / DEFAULT ACL / && / supabase_admin([[:space:]]|$)/ { next }
  { print }
' > E:\skp-vault\bundle\restore.list

# 4. Export Storage object bytes into E:\skp-vault\bundle\storage\ + paginated complete listing
#    (buckets.json listedComplete=true even for empty buckets!) + storage-SHA256SUMS.txt + SHA256SUMS.txt

# 5. Archive & encrypt the SINGLE bundle root symmetrically with AES-256 via stdin FD 0
tar -czf E:\skp-vault\skp-bundle-YYYYMMDD.tar.gz -C E:\skp-vault\bundle .
& "C:\Program Files\Git\usr\bin\gpg.exe" --symmetric --cipher-algo AES256 `
  -o E:\skp-vault\archives\skp-bundle-YYYYMMDD.tar.gz.gpg E:\skp-vault\skp-bundle-YYYYMMDD.tar.gz

# 6. Verify encrypted bundle & test restore into a NEW EMPTY disposable local DB (`skp_restore_*` prefix required!)
.\tools\backup\skp-backup-operator.ps1 -Mode VerifyArchive -ArchivePath E:\skp-vault\archives\skp-bundle-YYYYMMDD.tar.gz.gpg
.\tools\backup\skp-backup-operator.ps1 -Mode IsolatedRestore -TargetDbHost 127.0.0.1 -TargetDbPort 54322 -TargetDbName skp_restore_verify -ArchivePath E:\skp-vault\archives\skp-bundle-YYYYMMDD.tar.gz.gpg

# 7. Delete ALL plaintext immediately after verifying decrypted checksums & effective-grants audit!
Remove-Item -Recurse -Force E:\skp-vault\bundle
Remove-Item -Force E:\skp-vault\skp-bundle-*.tar.gz
Remove-Item Env:\PGPASSWORD, Env:\PGSERVICE, Env:\PGSERVICEFILE
```

**Minimal status-only receipt fields to record after an owner capture/restore (zero secrets/PII):**
- **Timestamps & timing:** UTC/IST timestamp, measured `elapsedMs` (never estimated).
- **Separate result statuses:** `syntheticRehearsal` (separate from hosted!), `hostedExport` (`PASS`/`NOT RUN`), `dbRestoreStatus` (`PASS`/`FAIL`), `storageVerifyStatus` (`PASS`/`PASS_EMPTY_SOURCE`/`SKIPPED_PARTIAL`/`FAIL`), `storageObjectsRoundTripped` (`true`/`false` — never claim file round-trip when `0` objects!), `emptyProjectSnapshot`, `identityContinuityRequired: true`.
- **Provenance & integrity:** target project ref, `migrationCount`/`migrationHead`, `archiveKind`, `archiveBytes`, `archiveSha256Prefix` (8 chars), `bucketsCount`, `storageObjects`, `storageBytes`, `listedComplete`, `objectAclKept`, `grantsAudit`.
- **Exclusions & follow-up:** `excludedData` (`auth.users_passwords_and_totp_mfa`, `storage.objects_rls_policies`, `cloudflare_worker_secrets_and_env`, `supabase_extensions_and_migrations_history`), unresolved gaps, and next recommended rehearsal date (quarterly or before any major migration).

### 3.1 Owner Private Workstation Checklist (PG17 + Supabase Tools)

| Step | Action / Verification | Disk / Input Note |
| :---: | :--- | :--- |
| 1 | Confirm existing trusted encrypted workstation (e.g. BitLocker `E:\skp-vault\`, outside Git/OneDrive/Desktop) has `psql`/`pg_dump`/`pg_restore` **17.x**, `gpg`, `tar`, and (for restore) Docker + Supabase CLI `3.7.0`. | Empty staging DB + archive typically `< 50 MB`; reserve **`>= 5 GB` free** for disposable PG17/Storage containers + temp plaintext during decrypt. |
| 2 | Create `E:\skp-vault\pg_service.conf` with exact **Supabase Dashboard → Connect** host/port/dbname/user + `sslmode=require` (no password inside the file!). | Hold AES-256 passphrase (`>= 12 chars`) separately from the archive drive. |
| 3 | Set session-only `$env:PGPASSWORD`, `$env:PGSERVICEFILE`, `$env:PGSERVICE`, `$env:SKP_RO_KEY`, `$env:SKP_BAK_PASS` via `Read-Host -MaskInput` / `-AsSecureString` (zero CLI args!). | Never print or copy values into chat, screenshots, Git, or CI. |
| 4 | Run `.\tools\backup\skp-backup-operator.ps1 -Mode CaptureBundle -SourceMode HostedReadOnly -ConfirmHostedRead -ExpectedProjectRef pbabwsihoffmlujgykdp -PgServiceFile E:\skp-vault\pg_service.conf -PgServiceName skp_staging_ro -SourceStorageUrl https://pbabwsihoffmlujgykdp.supabase.co -SourceStorageKeyEnvVar SKP_RO_KEY -PassphraseEnvVar SKP_BAK_PASS -OutputDir E:\skp-vault\archives -BundleName skp-staging-YYYYMMDD -ReceiptPath E:\skp-vault\archives\capture-YYYYMMDD.json`. | Aborts automatically on `SOURCE_CHANGED_DURING_CAPTURE`, missing objects, wrong project ref, or weak `sslmode`. |
| 5 | Run `-Mode VerifyArchive -ArchivePath ... -PassphraseEnvVar SKP_BAK_PASS`. | Confirms manifest SHA-256, `listedComplete=true`, `restore.list` object ACLs, and zero managed `supabase_admin` default ACLs. |
| 6 | Start a **separate empty disposable PG17 + Storage stack** (different port/cluster from any local dev stack) and run `-Mode IsolatedRestore -TargetDbHost 127.0.0.1 -TargetDbPort <PORT> -TargetDbName skp_restore_verify -TargetStorageUrl http://127.0.0.1:<API_PORT> -TargetStorageKeyEnvVar SKP_DEST_KEY -ArchivePath ... -PassphraseEnvVar SKP_BAK_PASS -ReceiptPath ...`. | Refuses `127.0.0.1`/`localhost`/`[::1]` aliases, same `system_identifier`, non-empty `public`/`app_private`, and populated target buckets. |
| 7 | Stop/remove only the `skp_restore_verify` disposable target; delete temp plaintext; clear session env vars (`Remove-Item Env:\PGPASSWORD,Env:\PGSERVICE,Env:\PGSERVICEFILE,Env:\SKP_RO_KEY,Env:\SKP_BAK_PASS,Env:\SKP_DEST_KEY`). | **Alternative (DB portion only):** Enabling a backup-enabled Supabase plan covers Postgres daily backups/PITR, **but Storage object bytes still require separate export/verification**. |

## 4. Rehearsal Evidence Status & Proposed Targets

| Drill / Artifact | Status | Details |
| --- | --- | --- |
| **Windows `skp-backup-operator.ps1` unit/mock suite** (`tools/backup/tests/skp-backup-operator.test.mjs`) | **`PASS` (local + CI)** | **`12/12 PASS`** (`SyntheticCapture` AES-256 FD 0, `listedComplete=true`, `objectAclKept>=1`, corrupt/wrong-key/failed-listing/missing-object/traversal/backslash/duplicate-path refusals, `HostedReadOnly` provenance host+user+`sslmode` binding, `db_only_partial` refusal, canonical `127.0.0.1`/`localhost`/`[::1]` alias resolution, `SAME_DB_INSTANCE_REFUSED`, `SOURCE_CHANGED_DURING_CAPTURE`, `app_private` empty-DB check, `SAME_STORAGE_ORIGIN_REFUSED`, `NON_EMPTY_STORAGE_REFUSED`, Git/OneDrive dir refusal, mock HTTP pagination) |
| **Real PowerShell `T15-PS` INDEPENDENT PG17 + Storage `CaptureBundle` → `VerifyArchive` → `IsolatedRestore` + identity relink** (`supabase-integration.yml` [`53091804176`](https://github.com/infinity-me/SKP-SPS/actions/runs/53091804176), `e1fd56d`) | **`PASS` (CI disposable PG17 + independent `dest`)** | `src=54321/54322` → **separate empty `dest=15421/15422`** (no `x-upsert`, no source access during restore): `bucketsRecreated=12`, `storageObjectsRestored=5`, `storageBytesRestored=134`, `privateAnonDeniedChecks=4`, `objectAclKept=331`, `filesVerified=11`, `grantsAudit=PASS`, `fullRecoveryVerified=true`, `independentStorageVerified=true`, `hostedBackupRestored=false`; **`T15_IDENTITY_CONTINUITY owner=1 stranger=0 oldUid=0 inheritedSessions=0`**; partial DB-only, same-origin Storage, wrong passphrase, non-empty DB, and populated Storage all refused. |
| **Synthetic `gpg` AES-256 encrypted drill** (`tools/backup/verify-local-backup-drill.mjs`) | **`PASS` (local + CI)** | `encrypted=4 restored=4 checksumsVerified=3 corruptRejected=true wrongKeyRejected=true wrongTargetRefused=true durationMs=1861` (2026-12-31) |
| *Historical same-service `T15-PS` (`53003039466`, `5efda80`)* | `PASS` *(superseded by independent `dest` above)* | Same-service round trip prior to adding separate `15421`/`15422` destination stack (`buckets=12`, `storageObjects=4`, `objectAclKept=331`, `hostedBackupCreated=false`). |
| **Synthetic Postgres `T15` + effective grants audit** (`supabase-integration.yml` [`53003039466`](https://github.com/infinity-me/SKP-SPS/actions/runs/53003039466), `5efda80`; prior [`52979605409`](https://github.com/infinity-me/SKP-SPS/actions/runs/52979605409)) | **`PASS` (CI)** | `pg_dump --no-owner` → `pg_restore --list` filter (`T15_DEFAULT_ACL_FILTERED=3`, **`T15_OBJECT_ACL_KEPT=331`**) → `pg_restore --no-owner --exit-on-error --use-list=...` → `tools/backup/skp-effective-grants-check.sql` **`EFFECTIVE_GRANTS_AUDIT_PASS`** on source & restored (`login_identifiers=OK`, `app_private_tables=5`, `p8_rpcs=11`, `rls_all_public=OK`, `anon_writes=0`), **`BACKUP_DRILL_PASS`** + Storage SHA-256 roundtrip |
| **Actual hosted `pbabwsihoffmlujgykdp` export + restore** | **`NOT RUN` (owner prerequisite)** | Free plan has no managed backups; Windows host lacks `pg_dump`/`pg_restore`/`docker`/`supabase`. Mandatory before `000031+`, real student onboarding, live finance, or production. |

**Proposed Recovery Targets (unapproved until owner measures real hosted restore and accepts):**
- **RPO:** `<= 24 hours` (scheduled daily off-project encrypted export) **or** `<= 5 minutes` (Supabase Pro PITR — note PITR still excludes Storage object bytes unless backed up separately).
- **RTO:** `<= 4 hours` (database + Storage bytes + Worker env/secrets + Auth password/MFA re-enrolment).

## 5. Legacy Local Environment Inventory (KEY NAMES ONLY — Zero Values Printed!)

Checked read-only on 2026-12-31 across `frontend/`, `backend/`, `student-fee-app/`, and `packages/` (no values read, modified, or rotated):

| File | Key Name | Kind | Active Reference | Classification |
| --- | --- | --- | --- | --- |
| `frontend/.env.local` | `NEXT_PUBLIC_SUPABASE_URL` | Public URL | Active Supabase SSR/BFF & staging APK build | **`REQUIRED`** |
| `frontend/.env.local` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public publishable key | Active Supabase SSR/BFF & staging APK build | **`REQUIRED`** |
| `frontend/.env.local` | `NEXT_PUBLIC_API_URL` | Public URL (legacy) | Comment only in `frontend/src/lib/api.ts` | **`UNUSED` — retire before P9** |
| `frontend/.env.local` | `NEXTAUTH_URL` | Public URL (legacy) | Zero active references (`next-auth` removed) | **`UNUSED` — retire before P9** |
| `frontend/.env.local` | `NEXTAUTH_SECRET` | Secret (legacy) | Zero active references (`next-auth` removed) | **`OWNER-LED RETIREMENT` (delete & rotate if reused)** |
| `frontend/.env.local` | `GOOGLE_CLIENT_ID` | Public OAuth ID (legacy) | Zero active references in `frontend/` | **`OWNER-LED RETIREMENT`** |
| `frontend/.env.local` | `GOOGLE_CLIENT_SECRET` | Secret (legacy) | Zero active references in `frontend/` | **`OWNER-LED RETIREMENT` (revoke in Google Cloud)** |
| `backend/.env.local` | `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `FRONTEND_URL`, `BACKEND_URL` | Legacy Express secrets/URLs | Used only by legacy `backend/server.js` (to retire at P9) | **`OWNER-LED RETIREMENT` (rotate/revoke at P9)** |
| `backend/.env` | `JWT_SECRET`, `GOOGLE_CLIENT_*`, `GOOGLE_CALLBACK_URL`, `FRONTEND_URL`, `BACKEND_URL`, `NODE_ENV` | Legacy Express secrets/URLs | Used only by legacy `backend/server.js` | **`OWNER-LED RETIREMENT` (rotate/revoke at P9)** |
| `backend/.env` | `GROQ_API_KEY` | Secret (retired AI) | Zero active references (external AI disabled) | **`OWNER-LED RETIREMENT` (revoke immediately)** |
| `backend/.env` | `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Secret (legacy SMTP) | Used only by legacy `backend/utils/mailer.js` | **`OWNER-LED RETIREMENT` (revoke App Password at P9)** |
| `student-fee-app/.env.local` | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_VERSION` | Public config (legacy) | Used only by legacy `student-fee-app/lib/api.ts` | **`UNUSED` after P9 retirement** |

### 5.1 Obsolete Credential Retirement Order (Variable Names & Services Only — Zero Values)

| Order | Variable Name(s) | Service / Source | Code Status | Retirement Action & Validation |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `GROQ_API_KEY`, `GEMINI_API_KEY` | Retired external AI (`backend/test-api-matrix.js`, `test-fetch.js`, gitignored `.env`) | Dormant / zero active runtime | Revoke keys in provider consoles first; remove from local `.env`; verify `ci.yml` AI blocklist stays green. |
| 2 | `NEXTAUTH_SECRET`, `NEXTAUTH_URL` | Removed `next-auth` (gitignored `.env.local`, blocklist only) | Zero runtime references | Delete from local `.env.local`; rotate immediately if reused elsewhere. |
| 3 | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Legacy Google OAuth (`backend/server.js`, gitignored `.env*`) | Active only in legacy Express | Disable/revoke OAuth client in Google Cloud **only after** Phase 9 retires legacy Express. Do **not** touch Google Workspace email! |
| 4 | `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Legacy Express SMTP (`backend/utils/mailer.js`) | Active only in legacy Express | Revoke App Password **after** approved school-domain SMTP replaces it at Phase 9. |
| 5 | `JWT_SECRET`, `DATABASE_URL`, `DIRECT_URL` | Legacy Express + Prisma (`backend/prisma/schema.prisma`) | Active only in legacy Express | Retire & rotate after Render/Express shutdown at Phase 9; confirm zero runtime traffic. |
| 6 | `NEXT_PUBLIC_API_URL` | Legacy `student-fee-app/lib/api.ts` | Active only in legacy app | Delete with `student-fee-app/` after Phase 9 sign-off. |

*Note:* Zero `RAZORPAY_*` references exist in tracked code. Active/optional v2 server slots (do **NOT** retire): `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (fallback slot in `server-db.ts:28` & CI scripts), `FINANCE_VAULT_KEY`, `SMTP_*`, `WHATSAPP_*`.

## 6. Post-`000030` `unindexed_foreign_keys` (`INFO` Advisor Notes — No Hosted SQL Applied)

| Table / Column | Recommendation |
| --- | --- |
| `app_private.session_auth_entries(school_id)` | **Keep deferred** (hot path queries PK `session_id` / `idx_sess_entry_user`). |
| `app_private.id_recovery_tokens(school_id)` | **Keep deferred** unless admin revocation dashboard filters by `school_id`. |
| `app_private.id_recovery_tokens(profile_id)` | **Optional additive index** in a future reviewed `000031` migration (`idx_id_recovery_profile`). |
| `app_private.id_recovery_tokens(issued_by)` | **Keep deferred** (`ON DELETE RESTRICT` FK only). |

- Existing unused indexes (`542 → 551` `INFO`): **Do NOT drop** on empty staging telemetry (`students=0`).
- Intentional deny-by-default server-only tables (`rls_enabled_no_policy: 75 → 79` `INFO`): **Retain zero client policies**.
