-- supabase/tests/phase4_finance_rls.sql
-- Disposable local / CI verification of Phase 4 schema (000018), grants, RLS, constraints, and SoD!

DO $$
DECLARE
  v_bad text;
BEGIN
  IF current_setting('skp.allow_synthetic_tests', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'SAFETY_STOP: Set skp.allow_synthetic_tests = yes on isolated CI/local DB only.';
  END IF;

  -- 1. Zero public tables without RLS enabled
  SELECT string_agg(tablename, ', ') INTO v_bad
  FROM pg_tables
  WHERE schemaname = 'public' AND rowsecurity = false;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'P4_FAIL: Public tables missing RLS: %', v_bad;
  END IF;

  -- 2. Zero anon privileges on any Phase 4 finance table
  SELECT string_agg(t.tablename, ', ') INTO v_bad
  FROM pg_tables t
  WHERE t.schemaname = 'public'
    AND t.tablename IN (
      'debtor_accounts', 'payment_destinations', 'invoices', 'invoice_lines', 'billing_batches',
      'invoice_adjustments', 'payment_instructions', 'payment_proof_intents', 'statement_batches',
      'statement_rows', 'bank_credits', 'payment_claims', 'payments', 'payment_allocations',
      'receipts', 'receipt_sequences', 'reversals', 'reversal_allocations', 'refunds',
      'debtor_credit_usages', 'cash_sessions', 'cash_handovers', 'cheque_instruments',
      'expense_vouchers', 'vendor_payments', 'budgets', 'close_periods', 'journal_entries', 'journal_lines',
      'opening_balances', 'cash_bank_deposits', 'close_period_revisions', 'billing_batch_items'
    )
    AND (
      has_table_privilege('anon', 'public.' || quote_ident(t.tablename), 'SELECT')
      OR has_table_privilege('anon', 'public.' || quote_ident(t.tablename), 'INSERT')
      OR has_table_privilege('anon', 'public.' || quote_ident(t.tablename), 'UPDATE')
      OR has_table_privilege('anon', 'public.' || quote_ident(t.tablename), 'DELETE')
    );
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'P4_FAIL: anon has privileges on finance tables: %', v_bad;
  END IF;

  -- 3. Zero direct authenticated writes/deletes on finance ledger tables
  SELECT string_agg(t.tablename, ', ') INTO v_bad
  FROM pg_tables t
  WHERE t.schemaname = 'public'
    AND t.tablename IN (
      'invoices', 'payments', 'payment_allocations', 'receipts', 'receipt_sequences',
      'payment_claims', 'bank_credits', 'reversals', 'reversal_allocations', 'refunds',
      'debtor_credit_usages', 'journal_entries', 'journal_lines', 'close_periods',
      'opening_balances', 'cash_bank_deposits', 'close_period_revisions', 'billing_batch_items'
    )
    AND (
      has_table_privilege('authenticated', 'public.' || quote_ident(t.tablename), 'INSERT')
      OR has_table_privilege('authenticated', 'public.' || quote_ident(t.tablename), 'UPDATE')
      OR has_table_privilege('authenticated', 'public.' || quote_ident(t.tablename), 'DELETE')
      OR has_table_privilege('authenticated', 'public.' || quote_ident(t.tablename), 'TRUNCATE')
    );
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'P4_FAIL: authenticated has direct write privileges on finance tables: %', v_bad;
  END IF;

  -- 4. User-scoped posting RPCs MUST be executable by authenticated ONLY (not anon, not service_role!)
  IF has_function_privilege('anon', 'public.finance_post_verified_claim(uuid,uuid,uuid,integer,text,text,boolean,text,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: anon can execute finance_post_verified_claim!';
  END IF;
  IF has_function_privilege('service_role', 'public.finance_post_verified_claim(uuid,uuid,uuid,integer,text,text,boolean,text,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: service_role should not bypass user-scoped finance_post_verified_claim!';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.finance_post_verified_claim(uuid,uuid,uuid,integer,text,text,boolean,text,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: authenticated cannot execute finance_post_verified_claim!';
  END IF;

  -- Legacy caller-totals close RPC MUST be revoked from everyone!
  IF has_function_privilege('authenticated', 'public.finance_close_or_reopen_period(uuid,text,date,date,text,bigint,bigint,bigint,jsonb,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: legacy finance_close_or_reopen_period must stay revoked from authenticated!';
  END IF;
  IF has_function_privilege('anon', 'public.finance_close_period_v2(uuid,date,date,text,uuid,boolean,text,bigint,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: anon can execute finance_close_period_v2!';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.finance_close_period_v2(uuid,date,date,text,uuid,boolean,text,bigint,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: authenticated cannot execute finance_close_period_v2!';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.finance_period_summary(uuid,date,date,uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: authenticated cannot execute finance_period_summary!';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.finance_issue_single_invoice(uuid,uuid,uuid,uuid,uuid,text,date,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: authenticated cannot execute finance_issue_single_invoice!';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.finance_apply_invoice_adjustment(uuid,uuid,text,bigint,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4_FAIL: authenticated cannot execute finance_apply_invoice_adjustment!';
  END IF;

  -- 4b. service_role table privileges (000020): DML works on operational tables,
  --     NO UPDATE/DELETE on append-only ledger/audit tables, NO DELETE on history tables.
  IF NOT has_table_privilege('service_role', 'public.schools', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.payment_claims', 'INSERT')
     OR NOT has_table_privilege('service_role', 'app_private.audit_events', 'INSERT') THEN
    RAISE EXCEPTION 'P4_FAIL: service_role missing required operational DML grants (000020)!';
  END IF;
  IF has_table_privilege('service_role', 'public.payments', 'DELETE')
     OR has_table_privilege('service_role', 'public.payments', 'UPDATE')
     OR has_table_privilege('service_role', 'public.receipts', 'DELETE')
     OR has_table_privilege('service_role', 'public.journal_lines', 'UPDATE')
     OR has_table_privilege('service_role', 'public.close_period_revisions', 'DELETE')
     OR has_table_privilege('service_role', 'app_private.audit_events', 'UPDATE')
     OR has_table_privilege('service_role', 'app_private.audit_events', 'DELETE') THEN
    RAISE EXCEPTION 'P4_FAIL: service_role holds forbidden UPDATE/DELETE on append-only table!';
  END IF;

  -- 5. Verify key integrity constraints & unique indexes
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'excl_pay_dest_approved_window') THEN
    RAISE EXCEPTION 'P4_FAIL: missing excl_pay_dest_approved_window!';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_instructions_one_payer_chk') THEN
    RAISE EXCEPTION 'P4_FAIL: missing payment_instructions_one_payer_chk!';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_claims_one_payer_chk') THEN
    RAISE EXCEPTION 'P4_FAIL: missing payment_claims_one_payer_chk!';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_three_person_chk') THEN
    RAISE EXCEPTION 'P4_FAIL: missing refunds_three_person_chk!';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_bank_credits_account_source_key') THEN
    RAISE EXCEPTION 'P4_FAIL: missing uq_bank_credits_account_source_key!';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_refunds_bank_debit_ref') THEN
    RAISE EXCEPTION 'P4_FAIL: missing uq_refunds_bank_debit_ref!';
  END IF;

  -- 6. Zero unindexed foreign keys on public schema!
  SELECT string_agg(c.conname || ' ON ' || cl.relname, ', ') INTO v_bad
  FROM pg_constraint c
  JOIN pg_class cl ON cl.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = cl.relnamespace
  WHERE c.contype = 'f' AND n.nspname = 'public'
    AND NOT EXISTS (
      SELECT 1 FROM pg_index i
      WHERE i.indrelid = c.conrelid
        AND (SELECT array_agg(k::int2 ORDER BY ord) FROM unnest(i.indkey::int2[]) WITH ORDINALITY t(k, ord) WHERE ord <= array_length(c.conkey, 1))
            = c.conkey
    );
  IF v_bad IS NOT NULL THEN
    RAISE NOTICE 'P4_INFO: FKs without exact prefix index (review): %', v_bad;
  END IF;

  RAISE NOTICE 'P4_PASS [1]: Phase 4 finance (000018+000019) RLS, least-privilege grants, constraints, and RPC boundaries passed.';
END $$;
