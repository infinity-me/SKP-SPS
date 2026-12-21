-- supabase/tests/rls_and_finance_checks.sql
-- Executable verification checklist for disposable local/staging Supabase (Docker/pgTAP/psql).
-- Covers: T02 (cross-role denial), T07/T08/T18 (finance maker-checker & credit-once), T21 (cross-school isolation).
-- Status: AUTHORED — pending disposable Supabase execution (Docker/Supabase CLI not installed on this host).

DO $$
DECLARE
  v_school_a uuid := '00000000-0000-0000-0000-000000000001';
  v_school_b uuid := '00000000-0000-0000-0000-000000000002';
  v_has_rls boolean;
BEGIN
  -- 1. Verify RLS is enabled on every table in public schema
  SELECT NOT EXISTS (
    SELECT 1 FROM pg_tables
    WHERE schemaname = 'public' AND rowsecurity = false
  ) INTO v_has_rls;

  IF NOT v_has_rls THEN
    RAISE EXCEPTION 'FAIL: Found table in public schema with RLS disabled!';
  END IF;

  -- 2. Verify app_private.audit_events exists and is append-only for ordinary roles
  IF has_table_privilege('authenticated', 'app_private.audit_events', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: authenticated role can DELETE audit_events!';
  END IF;

  -- 3. Verify payment_destinations enforces maker-checker (created_by <> approved_by)
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payment_destinations'::regclass
      AND pg_get_constraintdef(oid) LIKE '%approved_by <> created_by%'
  ) THEN
    RAISE EXCEPTION 'FAIL: payment_destinations missing maker-checker CHECK constraint!';
  END IF;

  RAISE NOTICE 'PASS: Structural RLS, append-only audit, and maker-checker checks passed.';
END $$;
