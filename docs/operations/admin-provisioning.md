# First Administrator Provisioning Runbook

> **Security Invariants:**
> - **No** publicly exposed bootstrap HTTP endpoint.
> - **No** hardcoded administrator password or default credential.
> - **No** administrator self-registration on `/signup`.
> - **No** `SUPABASE_SECRET_KEY` / `service_role` key in browser code, Worker frontend bundle, or logs.
> - **No** passwords stored in `public.profiles` or any application table.

## Tool Location

[`tools/bootstrap/provision-first-admin.mjs`](../../tools/bootstrap/provision-first-admin.mjs)

## Prerequisites (Do Not Skip)

1. Owner approves and applies the institution bootstrap ([`database-bootstrap.md`](database-bootstrap.md)) so `public.schools` (`slug = 'skp-sainik-public-school'`) and `public.roles` (`code = 'admin'`) exist.
2. Owner provides the **exact verified administrator email** and display name (never guessed by automation).
3. If using `--mode=invite`, Supabase Auth SMTP must be configured and approved first.
4. For `--mode=link-existing`, create and email-verify the owner account directly inside the **Supabase Dashboard → Authentication → Users** UI first (so the password is set exclusively by the owner, never passed through scripts).

- **First-admin lock (P1.6):** Refuses to create an additional `admin` membership if any active `admin` already exists unless `--recovery-override --reason="<10+ chars>"` is explicitly supplied (`evaluateFirstAdminLock()` unit tested in `frontend/tests/p16-admin-and-bootstrap.test.mjs`).

## Dry-Run Verification (Default — Zero Writes)

```bash
node tools/bootstrap/provision-first-admin.mjs \
  --email="<owner-verified-email>" \
  --name="<Owner Display Name>" \
  --mode=link-existing
```

Outputs a redacted execution plan (`adminEmailRedacted`) with `writesExecuted: 0`.

## Owner-Controlled Execution (`--apply`)

In a private shell session where `SUPABASE_URL` and `SUPABASE_SECRET_KEY` are set as ephemeral environment variables (never saved in git or pasted into chat):

```bash
# PowerShell example (ephemeral session vars only)
$env:SUPABASE_URL = "https://pbabwsihoffmlujgykdp.supabase.co"
$env:SUPABASE_SECRET_KEY = "<copy-from-supabase-dashboard-never-commit>"

node tools/bootstrap/provision-first-admin.mjs \
  --email="<owner-verified-email>" \
  --name="<Owner Display Name>" \
  --mode=link-existing \
  --apply \
  --confirm-provision=SKP_FIRST_ADMIN

Remove-Item Env:SUPABASE_SECRET_KEY
```

To send an invitation email instead (after SMTP is approved): switch `--mode=invite` and optionally set `$env:ADMIN_INVITE_REDIRECT_URL = "https://skp-school-os-staging.mauryaman2005.workers.dev/auth/activate"`.

## What the Script Does (Idempotent & Duplicate-Safe)

1. Verifies `public.schools` row exists (`skp-sainik-public-school`).
2. Verifies `public.roles` row exists (`admin`).
3. Looks up the confirmed `auth.users` row by email (`--mode=link-existing`) or sends a one-time Auth invite (`--mode=invite`).
4. Inserts `public.profiles` if absent (duplicate-safe on `auth_user_id`).
5. Inserts active `public.memberships` row for role `admin` if absent (duplicate-safe on active `(school_id, profile_id, role_id)`).
6. Prints structured JSON confirming `profileId`, `schoolId`, and `membershipCreated` — zero secrets or passwords logged.

## Mandatory Post-Provisioning Step (MFA + Audit)

1. Sign in at `/login` with the owner email and password.
2. Immediately complete **TOTP MFA enrollment** at `/auth/mfa` (required for `aal2` on `admin` role and enforced at DB level in `app_private.post_verified_payment_claim()`).
3. Record the initial provisioning event in `app_private.audit_events` if running PostgREST with `app_private` unexposed.
4. Confirm `/api/v1/me` returns `activeRoles: ["admin"]` and `mfa.satisfied: true`.

## Failure Recovery

- **Partial failure after profile insert:** Safe to re-run the exact same command; existing `profiles` row is reused and only the missing `memberships` row is created.
- **Wrong email linked:** Set `memberships.status = 'revoked'` and `profiles.status = 'suspended'` via Supabase SQL Editor, then re-run with the confirmed email.
- **Lost MFA device:** Owner recovers via Supabase Dashboard → Authentication → Users → MFA Factors, revokes the lost factor, and re-enrolls at `/auth/mfa`.

## Status (2026-12-21 — Gate G7 `PASS`)

- **Script:** `IMPLEMENTED`, `UNIT TESTED` (`p16` lock tests), and `LOCALLY VERIFIED` in dry-run mode (`writesExecuted: 0`).
- **Bootstrap prerequisite (G5):** **`PASS`** (`223` records committed on `pbabwsihoffmlujgykdp`; `schools` & `roles` rows exist).
- **First real admin linked on `skpsps` (G7):** **`PASS`** — Owner-confirmed Auth user `d58c46a9-3ca2-4010-93f6-52efca837f9f` (`email_confirmed: true`) linked via transactional, lock-checked SQL on `pbabwsihoffmlujgykdp`:
  - `public.profiles.id`: `a4e8304f-d8ec-4031-80c1-cac7258d245c` (`display_name = "Maurya Aman Satyendra"`, `status = "active"`, `locale = "en"`)
  - `public.memberships.id`: `e41f2110-4576-4aca-a481-1d563c76a5c0` (`role = "admin"`, `status = "active"`, `22` effective permissions incl. `records.write_registry` & `guardians.verify`)
  - `app_private.audit_events`: `bootstrap.first_admin_provisioned` logged at `2026-12-21 11:09:56.374942+00` (`recoveryOverrideUsed: false`, redacted metadata only — zero email/secret/password).
  - First-admin lock active (`active_admin_count = 1`).
- **Pending Owner Private Step (MFA + G8 walkthrough):** Confirm `https://skp-school-os-staging.mauryaman2005.workers.dev/auth/callback` is saved in **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**, sign in privately at `/login`, enroll TOTP at `/auth/mfa` (`verified_mfa_factors` currently `0`), and walk through `/admin/*` & `/staff/registry/*`.
