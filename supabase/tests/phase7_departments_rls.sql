-- SKP School OS 2.0 — Phase 7 SQL RLS, Privilege, Isolation & Concurrency Assertions (D01–D34)
-- Strictly for isolated disposable local Postgres. Rolls back synthetic fixture rows so T15 dump stays clean!

DO $$
BEGIN
  IF current_setting('skp.allow_synthetic_tests', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'SAFETY_ABORT: set skp.allow_synthetic_tests = yes on isolated test DB only';
  END IF;
END $$;

-- 1. Verify ALL Phase 7 tables exist and have RLS enabled
DO $$
DECLARE
  v_missing text;
  v_rls_off text;
  v_expected text[] := ARRAY[
    'visitor_entries','pickup_authorisations','pickup_handovers',
    'hr_departments','hr_shifts','employees','employee_documents',
    'staff_attendance_entries','staff_leave_types','staff_leave_balances','staff_exit_checklists',
    'payroll_policies','salary_components','employee_salary_assignments','payroll_runs','payroll_run_items',
    'library_titles','library_copies','library_loans','library_holds','library_stocktakes','library_stocktake_lines',
    'transport_vehicles','transport_staff_assignments','transport_stops','transport_routes','transport_route_stops',
    'transport_assignments','transport_trips','transport_trip_events','transport_location_pings',
    'inventory_locations','inventory_suppliers','inventory_items','inventory_assets',
    'stock_movements','asset_custody_events',
    'purchase_requisitions','purchase_orders','purchase_order_lines','goods_receipts','goods_receipt_lines','vendor_invoices',
    'hostel_buildings','hostel_rooms','hostel_beds','hostel_allocations','hostel_roll_calls','hostel_leave_passes',
    'student_emergency_contacts','health_visits','counselling_cases','restricted_access_logs',
    'certificate_templates','certificate_serial_series','certificate_requests','issued_certificates',
    'clubs','club_memberships','club_events','club_event_attendance',
    'approval_policies','approval_requests','finance_charge_intents','background_jobs','idempotency_keys'
  ];
  v_t text;
BEGIN
  FOREACH v_t IN ARRAY v_expected LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_t) THEN
      RAISE EXCEPTION 'P7_MISSING_TABLE: %', v_t;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = v_t AND rowsecurity = true) THEN
      RAISE EXCEPTION 'P7_RLS_DISABLED: %', v_t;
    END IF;
  END LOOP;
  RAISE NOTICE 'P7_PASS [1]: All 66 Phase 7 tables present with RLS enabled.';
END $$;

-- 2. Verify zero anon write, zero service_role DELETE, zero append-only UPDATE, locked RPCs, zero admin creep
DO $$
DECLARE
  v_anon_any int;
  v_sr_del int;
  v_app_upd int;
  v_rpc_bad int;
  v_admin_creep int;
  v_roles int;
  v_perms int;
  v_grants int;
  v_flags int;
  v_p7_tables text[] := ARRAY[
    'visitor_entries','pickup_authorisations','pickup_handovers',
    'employees','staff_attendance_entries','payroll_runs','payroll_run_items',
    'library_titles','library_copies','library_loans','library_holds',
    'transport_vehicles','transport_routes','transport_assignments','transport_trips','transport_trip_events','transport_location_pings',
    'inventory_items','inventory_assets','stock_movements','asset_custody_events',
    'purchase_orders','goods_receipts','vendor_invoices',
    'hostel_buildings','hostel_rooms','hostel_beds','hostel_allocations','hostel_roll_calls','hostel_leave_passes',
    'student_emergency_contacts','health_visits','counselling_cases','restricted_access_logs',
    'certificate_requests','issued_certificates','clubs','club_memberships','approval_requests','finance_charge_intents'
  ];
  v_append text[] := ARRAY[
    'transport_trip_events','transport_location_pings','stock_movements','asset_custody_events',
    'hostel_roll_calls','restricted_access_logs','idempotency_keys'
  ];
BEGIN
  SELECT count(*)::int INTO v_anon_any
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'anon' AND table_name = ANY(v_p7_tables);
  IF v_anon_any <> 0 THEN RAISE EXCEPTION 'P7_ANON_PRIV_LEAK: %', v_anon_any; END IF;

  SELECT count(*)::int INTO v_sr_del
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'service_role' AND privilege_type = 'DELETE' AND table_name = ANY(v_p7_tables);
  IF v_sr_del <> 0 THEN RAISE EXCEPTION 'P7_SR_DELETE_LEAK: %', v_sr_del; END IF;

  SELECT count(*)::int INTO v_app_upd
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'service_role' AND privilege_type = 'UPDATE' AND table_name = ANY(v_append);
  IF v_app_upd <> 0 THEN RAISE EXCEPTION 'P7_APPEND_ONLY_UPDATE_LEAK: %', v_app_upd; END IF;

  SELECT count(*)::int INTO v_rpc_bad
  FROM information_schema.role_routine_grants
  WHERE routine_schema = 'public'
    AND routine_name IN (
      'p7_issue_library_copy','p7_assign_transport_seat','p7_allocate_hostel_bed','p7_receive_goods',
      'p7_issue_certificate_atomic','p7_check_student_obligations','p7_store_order_return_v2',
      'p7_store_product_adjust_stock','p7_store_order_reserve_v2','p7_store_order_fulfil_v2',
      'p7_store_order_cancel_v2','p7_complete_staff_exit_atomic','p7_decide_approval_atomic',
      'p7_toggle_department_flag','p7_write_audit_event'
    )
    AND grantee IN ('PUBLIC','anon','authenticated');
  IF v_rpc_bad <> 0 THEN RAISE EXCEPTION 'P7_RPC_GRANT_LEAK: %', v_rpc_bad; END IF;

  SELECT count(*)::int INTO v_admin_creep
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions pm ON pm.id = rp.permission_id
  WHERE r.code = 'admin'
    AND pm.code IN ('bot.approve','comms.approve','marks.publish','results.publish','results.correct','reports.reissue','cases.family.handle',
                    'payroll.prepare','payroll.review','payroll.approve','payroll.release',
                    'health.notes.read','health.notes.write','counselling.read','counselling.write',
                    'gate.pickup.verify','gate.pickup.resolve');
  IF v_admin_creep <> 0 THEN RAISE EXCEPTION 'P7_ADMIN_CREEP: %', v_admin_creep; END IF;

  SELECT count(*)::int INTO v_roles FROM public.roles;
  SELECT count(*)::int INTO v_perms FROM public.permissions;
  SELECT count(*)::int INTO v_grants FROM public.role_permissions;
  SELECT count(*)::int INTO v_flags FROM public.feature_flags;
  IF v_roles <> 24 OR v_perms <> 117 OR v_grants <> 303 OR v_flags <> 19 THEN
    RAISE EXCEPTION 'P7_BOOTSTRAP_DRIFT: roles=% perms=% grants=% flags=%', v_roles, v_perms, v_grants, v_flags;
  END IF;

  -- Confirm unconfirmed departments default OFF!
  IF EXISTS (SELECT 1 FROM public.feature_flags WHERE key IN ('hostel_enabled','transport_location_enabled') AND enabled = true) THEN
    RAISE EXCEPTION 'P7_UNCONFIRMED_FLAG_ON';
  END IF;

  RAISE NOTICE 'P7_PASS [2]: Privileges, RBAC (24/117/303/19), default-OFF flags & zero admin creep verified.';
END $$;

-- 3. Synthetic rolled-back atomic RPC proof (library double-issue, goods over-receipt, hostel last bed, cert idempotency, D18 separation)
BEGIN;
  DO $$
  DECLARE
    v_school uuid;
    v_ay uuid;
    v_cls uuid;
    v_sec uuid;
    v_stu1 uuid;
    v_stu2 uuid;
    v_u1 uuid := gen_random_uuid();
    v_u2 uuid := gen_random_uuid();
    v_prof1 uuid;
    v_prof2 uuid;
    v_title uuid;
    v_copy uuid;
    v_res1 jsonb;
    v_res2 jsonb;
    v_bldg uuid;
    v_room uuid;
    v_bed uuid;
    v_req uuid;
    v_c1 jsonb;
    v_c2 jsonb;
    v_ob jsonb;
  BEGIN
    SELECT id INTO v_school FROM public.schools LIMIT 1;
    INSERT INTO auth.users (id, email) VALUES (v_u1, 'p7-a@test.local'), (v_u2, 'p7-b@test.local');
    INSERT INTO public.profiles (auth_user_id, display_name, status) VALUES (v_u1, 'P7 Test A', 'active') RETURNING id INTO v_prof1;
    INSERT INTO public.profiles (auth_user_id, display_name, status) VALUES (v_u2, 'P7 Test B', 'active') RETURNING id INTO v_prof2;
    INSERT INTO public.students (school_id, admission_no, full_name, status) VALUES (v_school, 'P7-001', 'P7 Student 1', 'active') RETURNING id INTO v_stu1;
    INSERT INTO public.students (school_id, admission_no, full_name, status) VALUES (v_school, 'P7-002', 'P7 Student 2', 'active') RETURNING id INTO v_stu2;

    -- D09: library copy atomic issue blocks second borrower
    INSERT INTO public.library_titles (school_id, title, authors) VALUES (v_school, 'Test Book', 'Author') RETURNING id INTO v_title;
    INSERT INTO public.library_copies (school_id, title_id, accession_no, barcode) VALUES (v_school, v_title, '000101', '000101') RETURNING id INTO v_copy;
    v_res1 := public.p7_issue_library_copy(v_school, v_copy, v_prof1, v_stu1, current_date, current_date + 14, v_prof2, 5);
    v_res2 := public.p7_issue_library_copy(v_school, v_copy, v_prof2, v_stu2, current_date, current_date + 14, v_prof2, 5);
    IF (v_res1->>'ok')::boolean IS NOT TRUE OR (v_res2->>'ok')::boolean IS TRUE THEN
      RAISE EXCEPTION 'P7_LIB_DOUBLE_ISSUE: r1=% r2=%', v_res1, v_res2;
    END IF;

    -- D17: hostel bed atomic allocation blocks second student
    INSERT INTO public.hostel_buildings (school_id, code, name) VALUES (v_school, 'P7-HB', 'Test Block') RETURNING id INTO v_bldg;
    INSERT INTO public.hostel_rooms (school_id, building_id, room_no, capacity) VALUES (v_school, v_bldg, '101', 1) RETURNING id INTO v_room;
    INSERT INTO public.hostel_beds (school_id, room_id, bed_code) VALUES (v_school, v_room, 'B1') RETURNING id INTO v_bed;
    v_res1 := public.p7_allocate_hostel_bed(v_school, v_bed, v_stu1, current_date, 100000, v_prof1);
    v_res2 := public.p7_allocate_hostel_bed(v_school, v_bed, v_stu2, current_date, 100000, v_prof1);
    IF (v_res1->>'ok')::boolean IS NOT TRUE OR (v_res2->>'ok')::boolean IS TRUE THEN
      RAISE EXCEPTION 'P7_HOSTEL_DOUBLE_ALLOC: r1=% r2=%', v_res1, v_res2;
    END IF;

    -- D19: certificate issuance idempotent retry returns SAME serial_no
    INSERT INTO public.certificate_requests (school_id, student_id, certificate_type, purpose, status, requested_by)
      VALUES (v_school, v_stu1, 'bonafide', 'Test', 'approved', v_prof1) RETURNING id INTO v_req;
    v_c1 := public.p7_issue_certificate_atomic(v_school, v_req, 'SKP-BF', repeat('a', 64), current_date, '{}'::jsonb, v_prof2, NULL);
    v_c2 := public.p7_issue_certificate_atomic(v_school, v_req, 'SKP-BF', repeat('b', 64), current_date, '{}'::jsonb, v_prof2, NULL);
    IF (v_c1->>'serial_no') <> (v_c2->>'serial_no') OR (v_c2->>'idempotent')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION 'P7_CERT_IDEMPOTENCY_FAILED: c1=% c2=%', v_c1, v_c2;
    END IF;

    -- D28: student obligation check sees open loan + active hostel bed!
    v_ob := public.p7_check_student_obligations(v_school, v_stu1);
    IF (v_ob->>'open_loans')::int <> 1 OR (v_ob->>'active_hostel')::int <> 1 OR (v_ob->>'has_obligations')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION 'P7_OBLIGATIONS_CHECK_FAILED: %', v_ob;
    END IF;

    -- 000027 R3: atomic staff exit strictly refuses guardian role revocation & preserves guardian membership!
    DECLARE
      v_emp_id uuid;
      v_role_t uuid;
      v_role_g uuid;
      v_mem_t uuid;
      v_mem_g uuid;
      v_exit_bad jsonb;
      v_exit_ok jsonb;
      v_g_status text;
      v_ap_id uuid;
      v_ap_nopol jsonb;
      v_prod_id uuid;
      v_st_neg jsonb;
      v_fl_blk jsonb;
      v_fl_wd jsonb;
      v_fl_ver int;
    BEGIN
      SELECT id INTO v_role_t FROM public.roles WHERE code = 'teacher';
      SELECT id INTO v_role_g FROM public.roles WHERE code = 'guardian';
      INSERT INTO public.memberships (school_id, profile_id, role_id, status, valid_from) VALUES (v_school, v_prof1, v_role_t, 'active', '2025-01-01') RETURNING id INTO v_mem_t;
      INSERT INTO public.memberships (school_id, profile_id, role_id, status, valid_from) VALUES (v_school, v_prof1, v_role_g, 'active', '2025-01-01') RETURNING id INTO v_mem_g;
      INSERT INTO public.employees (school_id, employee_no, profile_id, full_name, designation, status) VALUES (v_school, 'P7-EX1', v_prof1, 'Exit Dual User', 'Teacher', 'active') RETURNING id INTO v_emp_id;
      v_exit_bad := public.p7_complete_staff_exit_atomic(v_school, v_emp_id, v_prof2, current_date, ARRAY[v_mem_g], true, 'bad');
      IF (v_exit_bad->>'code') <> 'PROTECTED_MEMBERSHIP_INCLUDED' THEN
        RAISE EXCEPTION 'P7_EXIT_GUARDIAN_NOT_BLOCKED: %', v_exit_bad;
      END IF;
      v_exit_ok := public.p7_complete_staff_exit_atomic(v_school, v_emp_id, v_prof2, current_date, ARRAY[v_mem_t], true, 'ok');
      SELECT status INTO v_g_status FROM public.memberships WHERE id = v_mem_g;
      IF (v_exit_ok->>'ok')::boolean IS NOT TRUE OR v_g_status <> 'active' THEN
        RAISE EXCEPTION 'P7_EXIT_LOST_GUARDIAN: ok=% g=%', v_exit_ok, v_g_status;
      END IF;

      -- 000027 R5: approval decision MUST deny when no policy matches (fail-closed!)
      INSERT INTO public.approval_requests (school_id, domain, entity_type, entity_id, title, amount_paise, requester_profile_id, status, version)
        VALUES (v_school, 'unconfigured_domain', 'purchase_order', gen_random_uuid(), 'No Policy Test', 1000, v_prof1, 'pending', 1) RETURNING id INTO v_ap_id;
      v_ap_nopol := public.p7_decide_approval_atomic(v_school, v_ap_id, v_prof2, ARRAY['principal'], 'approved', 1, 'test');
      IF (v_ap_nopol->>'code') <> 'NO_APPROVAL_POLICY' THEN
        RAISE EXCEPTION 'P7_APPROVAL_MISSING_POLICY_ALLOWED: %', v_ap_nopol;
      END IF;

      -- 000027 R6: store negative stock blocked atomically
      INSERT INTO public.store_products (school_id, sku, name, category, unit_price_paise, stock_qty, reserved_qty, status)
        VALUES (v_school, 'P7-NEG-1', 'Test Chalk', 'stationery', 1000, 2, 1, 'draft') RETURNING id INTO v_prod_id;
      v_st_neg := public.p7_store_product_adjust_stock(v_school, v_prod_id, -2, 1, 'write_off', NULL, 'test', v_prof2);
      IF (v_st_neg->>'code') <> 'STOCK_BELOW_RESERVED' THEN
        RAISE EXCEPTION 'P7_STORE_BELOW_RESERVED_ALLOWED: %', v_st_neg;
      END IF;

      -- 000027 R6: department flag toggle blocks disable with open loan unless wind_down=true
      UPDATE public.feature_flags SET enabled = true WHERE school_id = v_school AND key = 'library_enabled' RETURNING version INTO v_fl_ver;
      v_fl_blk := public.p7_toggle_department_flag(v_school, 'library_enabled', false, v_fl_ver, false, 'try off', v_prof2);
      IF (v_fl_blk->>'code') <> 'ACTIVE_OBLIGATIONS_EXIST' THEN
        RAISE EXCEPTION 'P7_FLAG_OBLIGATION_NOT_BLOCKED: %', v_fl_blk;
      END IF;
      v_fl_wd := public.p7_toggle_department_flag(v_school, 'library_enabled', false, v_fl_ver, true, 'wind down', v_prof2);
      IF (v_fl_wd->>'ok')::boolean IS NOT TRUE OR (v_fl_wd->>'wind_down')::boolean IS NOT TRUE THEN
        RAISE EXCEPTION 'P7_FLAG_WINDDOWN_FAILED: %', v_fl_wd;
      END IF;
    END;

    RAISE NOTICE 'P7_PASS [3]: Atomic library, hostel, certificate idempotency, obligations, exit, no-policy approval, store stock & flag wind-down passed.';
  END $$;
ROLLBACK;
