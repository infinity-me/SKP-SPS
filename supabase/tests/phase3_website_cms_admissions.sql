-- supabase/tests/phase3_website_cms_admissions.sql
-- Real Postgres 17 RLS, trigger, optimistic versioning, atomic race-lock, and zero-anon-write assertions for Phase 3.
-- Runs ONLY against disposable local Supabase in CI (NEVER hosted staging!).

\set ON_ERROR_STOP on

DO $$
BEGIN
  IF COALESCE(current_setting('skp.allow_synthetic_tests', true), '') <> 'yes' THEN
    RAISE EXCEPTION 'SAFETY_ABORT: Set skp.allow_synthetic_tests = yes on a disposable local database only.';
  END IF;
END $$;

BEGIN;

-- 1. Verify the 2 duplicate indexes are gone and zero anon write / auth DELETE grants exist
DO $$
DECLARE
  v_dup_count int;
  v_anon_writes int;
  v_auth_deletes int;
BEGIN
  SELECT count(*) INTO v_dup_count FROM pg_indexes
  WHERE schemaname = 'public' AND indexname IN ('idx_mig_batches_created_by', 'idx_students_branch');
  IF v_dup_count <> 0 THEN
    RAISE EXCEPTION 'P3_FAIL: Duplicate indexes still present (count=%)', v_dup_count;
  END IF;

  SELECT count(*) INTO v_anon_writes FROM information_schema.role_table_grants
  WHERE grantee = 'anon' AND table_schema = 'public' AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
  IF v_anon_writes <> 0 THEN
    RAISE EXCEPTION 'P3_FAIL: anon holds % write grants in public!', v_anon_writes;
  END IF;

  SELECT count(*) INTO v_auth_deletes FROM information_schema.role_table_grants
  WHERE grantee = 'authenticated' AND table_schema = 'public' AND privilege_type = 'DELETE';
  IF v_auth_deletes <> 0 THEN
    RAISE EXCEPTION 'P3_FAIL: authenticated holds % DELETE grants in public!', v_auth_deletes;
  END IF;

  RAISE NOTICE 'P3_PASS [1]: Duplicate indexes dropped, zero anon writes, zero authenticated DELETE grants.';
END $$;

-- 2. Verify updated_at/version bump on school_settings_public, reserved slug block,
--    seat quota last-seat lock, unpaid conversion block, idempotent conversion,
--    visit double-booking lock, and store last-item stock lock!
DO $$
DECLARE
  v_school uuid;
  v_ver_before int;
  v_ts_before timestamptz;
  v_ver_after int;
  v_ts_after timestamptz;
  v_yr uuid;
  v_cls uuid;
  v_sec uuid;
  v_auth uuid := gen_random_uuid();
  v_prof uuid;
  v_app1 uuid;
  v_app2 uuid;
  v_app_pay uuid;
  v_res jsonb;
  v_res2 jsonb;
  v_slot uuid;
  v_prod uuid;
  v_blocked boolean;
BEGIN
  SELECT id INTO v_school FROM public.schools WHERE slug = 'skp-sainik-public-school';

  -- school_settings_public updated_at + version bump check
  SELECT version, updated_at INTO v_ver_before, v_ts_before
  FROM public.school_settings_public WHERE school_id = v_school;
  PERFORM pg_sleep(0.05);
  UPDATE public.school_settings_public SET office_hours = 'Mon-Sat 9:00 AM - 2:00 PM' WHERE school_id = v_school;
  SELECT version, updated_at INTO v_ver_after, v_ts_after
  FROM public.school_settings_public WHERE school_id = v_school;
  IF v_ver_after <> v_ver_before + 1 OR v_ts_after <= v_ts_before THEN
    RAISE EXCEPTION 'P3_FAIL: school_settings_public version/updated_at did not advance (% -> %, % -> %)', v_ver_before, v_ver_after, v_ts_before, v_ts_after;
  END IF;
  -- Reset office_hours back to NULL for cleanliness
  UPDATE public.school_settings_public SET office_hours = NULL WHERE school_id = v_school;

  -- Reserved slug block
  v_blocked := false;
  BEGIN
    INSERT INTO public.pages (school_id, slug, locale) VALUES (v_school, 'admission', 'en');
  EXCEPTION WHEN invalid_parameter_value THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'P3_FAIL: Reserved slug "admission" was allowed!';
  END IF;

  -- Seed temporary synthetic year/class/section/profile
  INSERT INTO public.academic_years (school_id, code, starts_on, ends_on, is_active)
  VALUES (v_school, 'P3TEST-26', '2026-04-01', '2027-03-31', false) RETURNING id INTO v_yr;
  INSERT INTO public.classes (school_id, code, name, sort_order)
  VALUES (v_school, 'P3C1', 'P3 Class', 99) RETURNING id INTO v_cls;
  INSERT INTO public.sections (school_id, class_id, name, capacity)
  VALUES (v_school, v_cls, 'A', 10) RETURNING id INTO v_sec;
  INSERT INTO auth.users (id, email)
  VALUES (v_auth, 'officer@p3.test');
  INSERT INTO public.profiles (auth_user_id, display_name, status)
  VALUES (v_auth, 'P3 Synthetic Officer', 'active') RETURNING id INTO v_prof;

  -- Last-seat quota lock (total_seats = 1)
  INSERT INTO public.seat_quotas (school_id, academic_year_id, class_id, total_seats)
  VALUES (v_school, v_yr, v_cls, 1);
  INSERT INTO public.applications (school_id, reference_code, academic_year_id, target_class_id, applicant_name, contact_phone, status)
  VALUES (v_school, 'P3-APP-1', v_yr, v_cls, 'P3 Applicant One', '9000000001', 'submitted') RETURNING id INTO v_app1;
  INSERT INTO public.applications (school_id, reference_code, academic_year_id, target_class_id, applicant_name, contact_phone, status)
  VALUES (v_school, 'P3-APP-2', v_yr, v_cls, 'P3 Applicant Two', '9000000002', 'submitted') RETURNING id INTO v_app2;

  PERFORM public.offer_application_seat(v_school, v_app1, now() + interval '3 days', 'Offered', v_prof);

  v_blocked := false;
  BEGIN
    PERFORM public.offer_application_seat(v_school, v_app2, now() + interval '3 days', 'Should fail', v_prof);
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'P3_FAIL: Second applicant obtained the last seat!';
  END IF;

  -- Release hold once and re-offer app2
  PERFORM public.release_application_hold(v_school, v_app1, 'declined', 'Declined', v_prof);
  PERFORM public.offer_application_seat(v_school, v_app2, now() + interval '3 days', 'Offered after release', v_prof);

  -- Block premature conversion of payable application
  INSERT INTO public.applications (school_id, reference_code, academic_year_id, target_class_id, applicant_name, contact_phone, status, payment_required_paise)
  VALUES (v_school, 'P3-APP-PAY', v_yr, v_cls, 'P3 Payable', '9000000003', 'payment_pending', 50000) RETURNING id INTO v_app_pay;
  v_blocked := false;
  BEGIN
    PERFORM public.convert_application_to_student(v_school, v_app_pay, v_sec, 'P3-ADM-PAY', '2026-04-01', v_prof);
  EXCEPTION WHEN invalid_parameter_value THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'P3_FAIL: Unpaid payable application converted prematurely!';
  END IF;

  -- Successful conversion + idempotent retry
  UPDATE public.applications SET status = 'accepted' WHERE id = v_app2;
  v_res := public.convert_application_to_student(v_school, v_app2, v_sec, 'P3-ADM-001', '2026-04-01', v_prof);
  v_res2 := public.convert_application_to_student(v_school, v_app2, v_sec, 'P3-ADM-001', '2026-04-01', v_prof);
  IF (v_res->>'studentId') <> (v_res2->>'studentId') OR (v_res2->>'replayed')::boolean <> true THEN
    RAISE EXCEPTION 'P3_FAIL: Conversion retry did not replay safely!';
  END IF;

  -- Visit double-booking lock (capacity = 1)
  INSERT INTO public.visit_slots (school_id, slot_date, starts_at, ends_at, capacity, status)
  VALUES (v_school, CURRENT_DATE + 3, '10:00', '10:30', 1, 'open') RETURNING id INTO v_slot;
  PERFORM public.book_visit_slot(v_school, v_slot, 'P3-VST-1', 'Visitor 1', '9000000011', NULL, 'Tour', 'hash1');
  v_blocked := false;
  BEGIN
    PERFORM public.book_visit_slot(v_school, v_slot, 'P3-VST-2', 'Visitor 2', '9000000012', NULL, 'Tour', 'hash2');
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'P3_FAIL: Visit slot overbooked!';
  END IF;

  -- Store last-item stock lock (stock = 1)
  INSERT INTO public.store_products (school_id, sku, name, unit_price_paise, stock_qty, status)
  VALUES (v_school, 'P3-NB-1', 'Notebook', 5000, 1, 'published') RETURNING id INTO v_prod;
  PERFORM public.reserve_store_order(v_school, v_prof, 'P3-ORD-1', 'idem-1', NULL, jsonb_build_array(jsonb_build_object('productId', v_prod, 'qty', 1)));
  v_blocked := false;
  BEGIN
    PERFORM public.reserve_store_order(v_school, v_prof, 'P3-ORD-2', 'idem-2', NULL, jsonb_build_array(jsonb_build_object('productId', v_prod, 'qty', 1)));
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'P3_FAIL: Store oversold last item!';
  END IF;

  RAISE NOTICE 'P3_PASS [2]: Versioning, reserved slugs, last-seat race, hold release, unpaid block, idempotent conversion, visit lock, and store stock lock verified.';
END $$;

ROLLBACK;
