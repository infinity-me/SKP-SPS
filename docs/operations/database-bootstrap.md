# Institution Bootstrap Runbook — SKP Sainik Public School

> **Strict Separation:** Institution bootstrap (`tools/bootstrap/institution-bootstrap.mjs`) inserts **only owner-confirmed legitimate institution configuration** — zero students, zero teachers, zero bank accounts, zero fee amounts, zero academic session dates, and zero synthetic/demo records. Synthetic fixtures (`supabase/seed.sql`) MUST **never** be executed on hosted Supabase `skpsps` (`pbabwsihoffmlujgykdp`).

## Script Location

- [`tools/bootstrap/institution-bootstrap.mjs`](../../tools/bootstrap/institution-bootstrap.mjs)
- Single source of truth for roles & permissions: [`packages/domain/src/permissions.js`](../../packages/domain/src/permissions.js) (`22` roles, `53` permissions, `134` role-permission grants).

## Confirmed Values vs. Unconfirmed (`NULL`) Fields

| Field | Value Inserted | Source |
| :--- | :--- | :--- |
| `slug` | `skp-sainik-public-school` | Confirmed |
| `name` | `SKP Sainik Public School` | Confirmed |
| `short_name` | `SKP SPS` | Confirmed |
| `domain` | `skpsps.in` | Confirmed |
| `village` / `road` / `block_city` | `Manihari` / `Deoria Road` / `Salempur` | Confirmed |
| `district` / `state` / `pin_code` / `country` | `Deoria` / `Uttar Pradesh` / `274509` / `India` | Confirmed |
| `timezone` / `currency` / `default_locale` / `additional_locales` | `Asia/Kolkata` / `INR` / `en-IN` / `['hi']` | Confirmed |
| Primary branch | `MAIN` (`Main Campus — Manihari, Salempur`) | Confirmed |
| `school_settings_public.status` | `'draft'` (not auto-published until owner verifies) | Safety default |
| `school_settings_private.external_delivery_enabled` | `false` | Safety default |
| `school_settings_private.mfa_enforced_for_staff` | `true` | Security policy |
| `phone`, `email`, `office_hours`, `principal_name`, `affiliation_code`, `academic_session` | **`NULL`** | Unconfirmed — awaiting owner |
| Bank account details, UPI ID, fee amounts, student/teacher counts | **Not inserted** | Unconfirmed — awaiting owner |

## Usage

### 1. Dry-Run Preview (Default — Zero Database Writes)

```bash
node tools/bootstrap/institution-bootstrap.mjs --dry-run
```

Latest captured dry-run output: [`docs/operations/bootstrap-dry-run-2026-12-20.md`](bootstrap-dry-run-2026-12-20.md).

### 2. Emit Idempotent SQL (Review Before Applying)

```bash
node tools/bootstrap/institution-bootstrap.mjs --emit-sql > tools/bootstrap/out-bootstrap.sql
```

Every `INSERT` statement uses `ON CONFLICT ... DO NOTHING` inside a single `BEGIN; ... COMMIT;` transaction. Re-running it:
- Creates zero duplicate rows.
- Never overwrites subsequent administrator edits to settings, roles, feature flags, or notification preferences.

### 3. Apply to Hosted `skpsps` (Requires Explicit Owner Approval)

1. Owner reviews [`bootstrap-dry-run-2026-12-20.md`](bootstrap-dry-run-2026-12-20.md) and approves in writing.
2. Owner (or approved operator via Supabase SQL Editor / `supabase_mcp/execute_sql`) executes the emitted SQL transaction against `pbabwsihoffmlujgykdp`.
3. Verify row counts:
   - `schools = 1`, `branches = 1`, `school_settings_private = 1`, `school_settings_public = 1` (`status = 'draft'`), `roles = 22`, `permissions = 53`, `role_permissions = 134`, `notification_preferences = 4`, `feature_flags = 6`.
   - `students = 0`, `employees = 0`, `invoices = 0`, `payment_destinations = 0`.
4. Delete any temporary `out-bootstrap.sql` file after verification (or keep gitignored).

## Hosted `skpsps` Bootstrap Execution & Verification (2026-12-21 — Gate G5 `PASS`)

Applied transactionally to **`skpsps` (`pbabwsihoffmlujgykdp`)** after owner approval on 2026-12-21 (following migrations `000001`–`000014`):

- **Committed counts (`223` total config records):**
  - `schools = 1`, `branches = 1`, `school_settings_private = 1`, `school_settings_public = 1` (`status = 'draft'`), `roles = 22`, `permissions = 53`, `role_permissions = 134`, `notification_preferences = 4`, `feature_flags = 6`
- **Zero synthetic/private/user rows:**
  - `students = 0`, `invoices = 0`, `payments = 0`, `memberships = 0`, `profiles = 0`, `auth.users = 0`
  - `app_private.audit_events = 13` (auto-recorded by audit triggers during bootstrap)
- **Post-commit idempotency check (`institution-bootstrap.mjs --compare-file`):**
  - `newRecords: 0`, `existingMatchingRecords: 223`, `conflictingRecords: 0`, `requiresReview: 0`, `partialApplicationDetected: false`
- **Double-apply CI verification (`50748970589`, commit `2db87e8`):** Applied twice to empty disposable Postgres 17 DB with zero drift (`total = 223`).
- **Note:** Initial live attempt failed the transactional `223` assertion (`grants=133, total=222` due to `'counselling'` vs `'counsellor'` typo), rolled back cleanly with zero partial rows, fixed, and committed at `223/223`.
- **Hosted bootstrap status:** **`PASS` / `REMOTELY VERIFIED`**.
