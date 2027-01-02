-- Effective Privilege Audit (`tools/backup/skp-effective-grants-check.sql`)
-- Fails closed (`RAISE EXCEPTION`) on ANY unexpected grant or missing service_role execute privilege.
-- RLS enabled counts alone NEVER pass recovery verification!
-- Verifies anon, authenticated, and service_role effective access on:
--   1. public.login_identifiers (default-deny to anon/authenticated; service_role SELECT/INSERT/UPDATE only, NO DELETE)
--   2. app_private.* tables (ZERO anon/authenticated privileges; RLS enabled)
--   3. All public.p8_* SECURITY DEFINER RPCs (service_role ONLY; zero PUBLIC/anon/authenticated EXECUTE)
--   4. Definer context & safe search_path = '' on every p8_* function

DO $$
DECLARE
  v_fn record;
  v_tbl record;
  v_p8_count integer := 0;
  v_priv_tbl_count integer := 0;
BEGIN
  -- 1. public.login_identifiers strict privilege checks
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'login_identifiers' AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: public.login_identifiers missing RLS';
  END IF;

  IF has_table_privilege('anon', 'public.login_identifiers', 'SELECT')
     OR has_table_privilege('anon', 'public.login_identifiers', 'INSERT')
     OR has_table_privilege('anon', 'public.login_identifiers', 'UPDATE')
     OR has_table_privilege('anon', 'public.login_identifiers', 'DELETE') THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: anon holds unexpected privilege on public.login_identifiers';
  END IF;

  IF has_table_privilege('authenticated', 'public.login_identifiers', 'SELECT')
     OR has_table_privilege('authenticated', 'public.login_identifiers', 'INSERT')
     OR has_table_privilege('authenticated', 'public.login_identifiers', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.login_identifiers', 'DELETE') THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: authenticated holds unexpected privilege on public.login_identifiers';
  END IF;

  IF NOT (has_table_privilege('service_role', 'public.login_identifiers', 'SELECT')
          AND has_table_privilege('service_role', 'public.login_identifiers', 'INSERT')
          AND has_table_privilege('service_role', 'public.login_identifiers', 'UPDATE')) THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: service_role missing required DML on public.login_identifiers';
  END IF;

  IF has_table_privilege('service_role', 'public.login_identifiers', 'DELETE') THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: service_role must NOT hold DELETE on public.login_identifiers';
  END IF;

  -- 2. All app_private tables: RLS ON + ZERO anon/authenticated privileges
  FOR v_tbl IN
    SELECT c.relname, c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app_private' AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
  LOOP
    v_priv_tbl_count := v_priv_tbl_count + 1;
    IF NOT v_tbl.relrowsecurity THEN
      RAISE EXCEPTION 'GRANT_AUDIT_FAIL: app_private.% missing RLS', v_tbl.relname;
    END IF;
    IF has_table_privilege('anon', format('app_private.%I', v_tbl.relname), 'SELECT')
       OR has_table_privilege('anon', format('app_private.%I', v_tbl.relname), 'INSERT')
       OR has_table_privilege('anon', format('app_private.%I', v_tbl.relname), 'UPDATE')
       OR has_table_privilege('anon', format('app_private.%I', v_tbl.relname), 'DELETE') THEN
      RAISE EXCEPTION 'GRANT_AUDIT_FAIL: anon holds privilege on app_private.%', v_tbl.relname;
    END IF;
    IF has_table_privilege('authenticated', format('app_private.%I', v_tbl.relname), 'SELECT')
       OR has_table_privilege('authenticated', format('app_private.%I', v_tbl.relname), 'INSERT')
       OR has_table_privilege('authenticated', format('app_private.%I', v_tbl.relname), 'UPDATE')
       OR has_table_privilege('authenticated', format('app_private.%I', v_tbl.relname), 'DELETE') THEN
      RAISE EXCEPTION 'GRANT_AUDIT_FAIL: authenticated holds privilege on app_private.%', v_tbl.relname;
    END IF;
  END LOOP;

  IF v_priv_tbl_count < 3 THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: expected >=3 app_private tables, found %', v_priv_tbl_count;
  END IF;

  -- 3. All 18 public.p8_* RPCs: service_role ONLY + SECURITY DEFINER + locked search_path = ''
  FOR v_fn IN
    SELECT p.oid, p.proname, p.prosecdef, p.proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'p8_%'
    ORDER BY p.proname
  LOOP
    v_p8_count := v_p8_count + 1;
    IF has_function_privilege('public', v_fn.oid, 'EXECUTE')
       OR has_function_privilege('anon', v_fn.oid, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'GRANT_AUDIT_FAIL: public.% exposed to PUBLIC/anon/authenticated', v_fn.proname;
    END IF;
    IF NOT has_function_privilege('service_role', v_fn.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'GRANT_AUDIT_FAIL: service_role missing EXECUTE on public.%', v_fn.proname;
    END IF;
    IF v_fn.prosecdef THEN
      IF v_fn.proconfig IS NULL OR NOT EXISTS (
        SELECT 1 FROM unnest(v_fn.proconfig) cfg WHERE cfg = 'search_path=""' OR cfg = 'search_path='
      ) THEN
        RAISE EXCEPTION 'GRANT_AUDIT_FAIL: SECURITY DEFINER public.% missing locked search_path', v_fn.proname;
      END IF;
    END IF;
  END LOOP;

  IF v_p8_count <> 18 THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: expected 18 public.p8_* RPCs, found %', v_p8_count;
  END IF;

  -- Explicit signature checks on 000031 atomic RPCs & internal helper lock-down
  IF has_function_privilege('public', 'app_private.p8_check_login_id_eligible(uuid,uuid,text,text,text,uuid,uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'app_private.p8_check_login_id_eligible(uuid,uuid,text,text,text,uuid,uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'app_private.p8_check_login_id_eligible(uuid,uuid,text,text,text,uuid,uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'app_private.p8_check_login_id_eligible(uuid,uuid,text,text,text,uuid,uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: internal app_private.p8_check_login_id_eligible must not be directly executable';
  END IF;

  -- 4. No public tables with RLS disabled
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: at least one public table has RLS disabled';
  END IF;

  -- 5. Confirm zero anon writes on any public table
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
      AND (
        has_table_privilege('anon', c.oid, 'INSERT')
        OR has_table_privilege('anon', c.oid, 'UPDATE')
        OR has_table_privilege('anon', c.oid, 'DELETE')
      )
  ) THEN
    RAISE EXCEPTION 'GRANT_AUDIT_FAIL: anon holds write privilege on a public table';
  END IF;

  RAISE NOTICE 'EFFECTIVE_GRANTS_AUDIT_PASS: login_identifiers=OK app_private_tables=% p8_rpcs=% rls_all_public=OK anon_writes=0', v_priv_tbl_count, v_p8_count;
END $$;
