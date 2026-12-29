-- 20261231000020_grant_service_role_table_privileges.sql
-- SKP School OS 2.0 — Fix Hosted Postgres 17.12 Missing service_role Table Grants
--
-- Root cause found by owner's private AAL2 /api/v1/admin/server-status check on 2026-12-29:
--   { serverKeyConfigured: true, keySlot: "secret_key", serverDbReachable: false, privateStorageReachable: true }
-- On hosted Supabase Postgres 17.12 (pbabwsihoffmlujgykdp), role `postgres` had default ACL
--   service_role=Dxtm/postgres  (missing SELECT, INSERT, UPDATE, DELETE!)
-- so all 101 public tables and both app_private tables denied table-level access to `service_role`
-- even though `service_role` has BYPASSRLS (while `storage` tables already granted arwd).
--
-- Fix:
--   1. Grant SELECT, INSERT, UPDATE, DELETE on public tables to `service_role`
--      (without TRUNCATE, TRIGGER, REFERENCES).
--   2. Immediately revoke UPDATE/DELETE on append-only audit & ledger tables, and revoke
--      DELETE on protected financial/history tables (defense-in-depth).
--   3. Grant minimal app_private access (audit_events: SELECT/INSERT; idempotency_keys: SELECT/INSERT/UPDATE).
--   4. Fix default privileges for future tables created by `postgres` in `public`.
--
-- Does NOT modify `anon` grants, `authenticated` grants, RLS policies, or ANY function grants
-- (all public.finance_* RPCs remain strictly `authenticated`-only, revoked from `service_role`).
-- Zero data rows inserted, updated, or deleted.

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM service_role;

-- Append-only ledger & event tables: service_role may read & insert only (no UPDATE/DELETE)
REVOKE UPDATE, DELETE ON TABLE
  public.student_events,
  public.application_events,
  public.payments,
  public.payment_allocations,
  public.receipts,
  public.reversal_allocations,
  public.journal_entries,
  public.journal_lines,
  public.close_period_revisions,
  public.debtor_credit_usages
FROM service_role;

-- Protected financial & billing history tables: no DELETE by service_role
REVOKE DELETE ON TABLE
  public.reversals,
  public.refunds,
  public.bank_credits,
  public.payment_claims,
  public.payment_instructions,
  public.payment_destinations,
  public.payment_proof_intents,
  public.invoices,
  public.invoice_lines,
  public.invoice_adjustments,
  public.billing_batches,
  public.billing_batch_items,
  public.statement_batches,
  public.statement_rows,
  public.cash_sessions,
  public.cash_handovers,
  public.cash_bank_deposits,
  public.cheque_instruments,
  public.expense_vouchers,
  public.vendor_payments,
  public.close_periods,
  public.opening_balances,
  public.debtor_accounts
FROM service_role;

-- Minimal app_private table grants (service_role already has USAGE on app_private)
GRANT SELECT, INSERT ON TABLE app_private.audit_events TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE app_private.idempotency_keys TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE app_private.audit_events FROM service_role;
REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE app_private.idempotency_keys FROM service_role;

-- Ensure future tables created in `public` grant DML (without TRUNCATE/TRIGGER/REFERENCES) to service_role
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLES FROM service_role;
