-- SKP School OS 2.0 — Phase 8 v0.1.2 SQL Assertions (000029_phase8_homework_idempotency_and_d15.sql)
-- Strictly for isolated disposable local Postgres.

DO $$
BEGIN
  IF current_setting('skp.allow_synthetic_tests', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'SAFETY_ABORT: set skp.allow_synthetic_tests = yes on isolated test DB only';
  END IF;
END $$;

DO $$
DECLARE
  v_cols int;
  v_rpc_bad int;
  v_rpc_sr int;
BEGIN
  SELECT count(*)::int INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'assignment_submissions'
    AND column_name IN ('payload_hash', 'file_sha256');
  IF v_cols <> 2 THEN
    RAISE EXCEPTION 'P82_SUB_HASH_COLS_MISSING: expected 2, got %', v_cols;
  END IF;

  SELECT count(*)::int INTO v_rpc_bad
  FROM information_schema.role_routine_grants
  WHERE routine_schema = 'public'
    AND routine_name IN ('p8_approve_po_atomic', 'p8_match_po_invoice_atomic', 'p8_release_po_commitment')
    AND grantee IN ('PUBLIC', 'anon', 'authenticated');
  IF v_rpc_bad <> 0 THEN
    RAISE EXCEPTION 'P82_RPC_PRIV_LEAK: %', v_rpc_bad;
  END IF;

  SELECT count(*)::int INTO v_rpc_sr
  FROM information_schema.role_routine_grants
  WHERE routine_schema = 'public'
    AND routine_name IN ('p8_approve_po_atomic', 'p8_match_po_invoice_atomic', 'p8_release_po_commitment')
    AND grantee = 'service_role'
    AND privilege_type = 'EXECUTE';
  IF v_rpc_sr <> 3 THEN
    RAISE EXCEPTION 'P82_RPC_SR_MISSING: expected 3, got %', v_rpc_sr;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_asg_sub_idem') THEN
    RAISE EXCEPTION 'P82_UQ_ASG_SUB_IDEM_MISSING';
  END IF;

  RAISE NOTICE 'P8_PASS [2]: 000029 homework payload hashes & D15 atomic PO RPC grants verified.';
END $$;
