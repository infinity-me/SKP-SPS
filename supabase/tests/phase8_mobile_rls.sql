-- SKP School OS 2.0 — Phase 8 SQL Assertions (000028_phase8_mobile_contracts.sql)
-- Strictly for isolated disposable local Postgres. Rolls back synthetic rows.

DO $$
BEGIN
  IF current_setting('skp.allow_synthetic_tests', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'SAFETY_ABORT: set skp.allow_synthetic_tests = yes on isolated test DB only';
  END IF;
END $$;

DO $$
DECLARE
  v_anon_ops int;
  v_anon_dev int;
  v_sr_upd_ops int;
  v_rpc_anon int;
BEGIN
  SELECT count(*)::int INTO v_anon_ops
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'anon' AND table_name = 'attendance_operations';
  IF v_anon_ops <> 0 THEN RAISE EXCEPTION 'P8_ANON_ATT_OPS_LEAK: %', v_anon_ops; END IF;

  SELECT count(*)::int INTO v_anon_dev
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'anon' AND table_name = 'mobile_push_devices';
  IF v_anon_dev <> 0 THEN RAISE EXCEPTION 'P8_ANON_DEVICE_LEAK: %', v_anon_dev; END IF;

  SELECT count(*)::int INTO v_sr_upd_ops
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'service_role' AND privilege_type IN ('UPDATE','DELETE') AND table_name = 'attendance_operations';
  IF v_sr_upd_ops <> 0 THEN RAISE EXCEPTION 'P8_ATT_OPS_IMMUTABLE_LEAK: %', v_sr_upd_ops; END IF;

  SELECT count(*)::int INTO v_rpc_anon
  FROM information_schema.role_routine_grants
  WHERE routine_schema = 'public'
    AND routine_name IN ('academics_save_attendance_draft_v2','academics_finalise_attendance_v2','academics_roster_revision')
    AND grantee IN ('PUBLIC','anon');
  IF v_rpc_anon <> 0 THEN RAISE EXCEPTION 'P8_RPC_ANON_LEAK: %', v_rpc_anon; END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='attendance_operations' AND rowsecurity=true) THEN
    RAISE EXCEPTION 'P8_ATT_OPS_RLS_OFF';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='mobile_push_devices' AND rowsecurity=true) THEN
    RAISE EXCEPTION 'P8_MOBILE_DEVICES_RLS_OFF';
  END IF;

  RAISE NOTICE 'P8_PASS [1]: 000028 attendance_operations & mobile_push_devices RLS and grants verified.';
END $$;
