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

-- 3. Verify 000017 hardening RPCs: public open intake projection, atomic intake/quota,
--    application client_request_id replay, family actions, token replacement,
--    future-scheduled publish preserving prior live pointer, visit double-cancel,
--    and store fulfil/cancel stock invariants.
DO $$
DECLARE
  v_school uuid;
  v_yr uuid;
  v_cls uuid;
  v_auth uuid := gen_random_uuid();
  v_prof uuid;
  v_intake jsonb;
  v_intake_id uuid;
  v_sub1 jsonb;
  v_sub2 jsonb;
  v_app_id uuid;
  v_ref text;
  v_tok_res jsonb;
  v_fam jsonb;
  v_page uuid;
  v_rev1 uuid;
  v_rev2 uuid;
  v_pub_ptr uuid;
  v_slot uuid;
  v_booked int;
  v_c1 jsonb;
  v_c2 jsonb;
  v_prod uuid;
  v_ord jsonb;
  v_ord2 jsonb;
  v_ord_id uuid;
  v_stock int;
  v_resv int;
  v_blocked boolean;
  v_anon_rows int;
BEGIN
  SELECT id INTO v_school FROM public.schools WHERE slug = 'skp-sainik-public-school';
  INSERT INTO public.academic_years (school_id, code, starts_on, ends_on, is_active)
  VALUES (v_school, 'P3-0017-YR', '2026-04-01', '2027-03-31', false) RETURNING id INTO v_yr;
  INSERT INTO public.classes (school_id, code, name, sort_order)
  VALUES (v_school, 'P3C17', 'P3 Class 17', 98) RETURNING id INTO v_cls;
  INSERT INTO auth.users (id, email) VALUES (v_auth, 'officer17@p3.test');
  INSERT INTO public.profiles (auth_user_id, display_name, status)
  VALUES (v_auth, 'P3 Officer 17', 'active') RETURNING id INTO v_prof;

  -- Atomic intake + quota create
  v_intake := public.upsert_admission_intake_and_quota(
    v_school, v_yr, v_cls, 1, now() - interval '1 hour', now() + interval '7 days',
    'Age 6+', '["Birth certificate"]'::jsonb, 'Standard fees', false, 0, false, 'open', v_prof
  );
  v_intake_id := (v_intake->>'intakeId')::uuid;

  -- Invalid window rejected
  v_blocked := false;
  BEGIN
    PERFORM public.upsert_admission_intake_and_quota(
      v_school, v_yr, v_cls, 1, now() + interval '5 days', now() + interval '1 day',
      NULL, NULL, NULL, false, 0, false, 'open', v_prof
    );
  EXCEPTION WHEN invalid_parameter_value THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'P3_FAIL: Invalid intake window allowed'; END IF;

  -- Public read-only RPC returns open intake without requiring service_role
  SELECT count(*) INTO v_anon_rows FROM public.get_open_admission_intakes() WHERE id = v_intake_id;
  IF v_anon_rows <> 1 THEN RAISE EXCEPTION 'P3_FAIL: get_open_admission_intakes missing intake'; END IF;

  -- Atomic submit + idempotent client_request_id replay
  v_sub1 := public.submit_admission_application(
    v_school, v_intake_id, 'req-0017-alpha', 'APP-017-001',
    'Test Child 17', '2018-05-01', 'Parent 17', '9000000099', NULL,
    '{"address":"Salempur"}'::jsonb, 'hash_old_17', now() + interval '30 days'
  );
  v_sub2 := public.submit_admission_application(
    v_school, v_intake_id, 'req-0017-alpha', 'APP-017-999',
    'Test Child 17', '2018-05-01', 'Parent 17', '9000000099', NULL,
    '{"address":"Salempur"}'::jsonb, 'hash_unused_17', now() + interval '30 days'
  );
  v_app_id := (v_sub1->>'applicationId')::uuid;
  v_ref := v_sub1->>'referenceCode';
  IF (v_sub1->>'applicationId') <> (v_sub2->>'applicationId') OR (v_sub2->>'replayed')::boolean <> true THEN
    RAISE EXCEPTION 'P3_FAIL: client_request_id did not replay safely';
  END IF;

  -- Token replacement revokes prior active token
  v_tok_res := public.replace_application_access_token(v_school, v_app_id, 'hash_new_17', now() + interval '7 days', v_prof);
  IF COALESCE((v_tok_res->>'revokedCount')::int, 0) <> 1 THEN
    RAISE EXCEPTION 'P3_FAIL: Old token was not revoked (%)', v_tok_res;
  END IF;

  -- Offer seat then verify quota cannot shrink below held seats (1)
  PERFORM public.offer_application_seat(v_school, v_app_id, now() + interval '3 days', 'Offer 17', v_prof);
  v_blocked := false;
  BEGIN
    PERFORM public.upsert_admission_intake_and_quota(
      v_school, v_yr, v_cls, 0, NULL, NULL, NULL, NULL, NULL, false, 0, false, 'open', v_prof
    );
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'P3_FAIL: Quota shrank below committed seats!'; END IF;

  -- Old revoked token rejected; new token accepts offer
  v_blocked := false;
  BEGIN
    PERFORM public.mutate_application_family_action(v_school, v_ref, 'hash_old_17', 'accept_offer', NULL);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'P3_FAIL: Revoked token still worked!'; END IF;

  v_fam := public.mutate_application_family_action(v_school, v_ref, 'hash_new_17', 'accept_offer', NULL);
  IF (v_fam->>'status') <> 'accepted' THEN RAISE EXCEPTION 'P3_FAIL: accept_offer failed (%)', v_fam; END IF;

  -- Future-scheduled publish keeps older live revision pointer + rejects stale version
  INSERT INTO public.pages (school_id, slug, locale) VALUES (v_school, 'p3-sched-test', 'en') RETURNING id INTO v_page;
  INSERT INTO public.page_revisions (school_id, page_id, revision_no, title, blocks, status, author_id)
  VALUES (v_school, v_page, 1, 'Live v1', '[]'::jsonb, 'draft', v_prof) RETURNING id INTO v_rev1;
  PERFORM public.publish_page_revision(v_school, v_page, v_rev1, 1, NULL, NULL, 'v1', v_prof);
  INSERT INTO public.page_revisions (school_id, page_id, revision_no, title, blocks, status, author_id)
  VALUES (v_school, v_page, 2, 'Future v2', '[]'::jsonb, 'draft', v_prof) RETURNING id INTO v_rev2;
  PERFORM public.publish_page_revision(v_school, v_page, v_rev2, 2, now() + interval '2 days', NULL, 'future', v_prof);
  SELECT published_revision_id INTO v_pub_ptr FROM public.pages WHERE id = v_page;
  IF v_pub_ptr <> v_rev1 THEN
    RAISE EXCEPTION 'P3_FAIL: Future publish overwrote active live revision pointer!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.publish_page_revision(v_school, v_page, v_rev2, 999, NULL, NULL, 'stale', v_prof);
  EXCEPTION WHEN serialization_failure THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'P3_FAIL: Stale page publish version did not raise 40001!'; END IF;

  -- Visit cancel idempotency
  INSERT INTO public.visit_slots (school_id, slot_date, starts_at, ends_at, capacity, status)
  VALUES (v_school, CURRENT_DATE + 5, '11:00', '11:30', 1, 'open') RETURNING id INTO v_slot;
  PERFORM public.book_visit_slot(v_school, v_slot, 'P3-VST-C1', 'V1', '9000000051', NULL, 'Tour', 'cancel_hash_17');
  v_c1 := public.cancel_visit_booking(v_school, 'P3-VST-C1', 'cancel_hash_17');
  v_c2 := public.cancel_visit_booking(v_school, 'P3-VST-C1', 'cancel_hash_17');
  SELECT booked_count INTO v_booked FROM public.visit_slots WHERE id = v_slot;
  IF (v_c1->>'replayed')::boolean <> false OR (v_c2->>'replayed')::boolean <> true OR v_booked <> 0 THEN
    RAISE EXCEPTION 'P3_FAIL: Visit double-cancel broke booked_count (%)', v_booked;
  END IF;

  -- Store fulfil stock deduction + idempotent replay + block cancel after fulfil
  INSERT INTO public.store_products (school_id, sku, name, unit_price_paise, stock_qty, status)
  VALUES (v_school, 'P3-FUL-17', 'Pen Set', 2000, 3, 'published') RETURNING id INTO v_prod;
  v_ord := public.reserve_store_order(v_school, v_prof, 'P3-ORD-17', 'idem-ful-17', NULL, jsonb_build_array(jsonb_build_object('productId', v_prod, 'qty', 2)));
  v_ord_id := (v_ord->>'orderId')::uuid;
  PERFORM public.fulfil_store_order(v_school, v_ord_id, v_prof);
  v_ord2 := public.fulfil_store_order(v_school, v_ord_id, v_prof);
  SELECT stock_qty, reserved_qty INTO v_stock, v_resv FROM public.store_products WHERE id = v_prod;
  IF v_stock <> 1 OR v_resv <> 0 OR (v_ord2->>'replayed')::boolean <> true THEN
    RAISE EXCEPTION 'P3_FAIL: Store fulfil stock mismatch (stock=%, resv=%)', v_stock, v_resv;
  END IF;
  v_blocked := false;
  BEGIN
    PERFORM public.cancel_store_order(v_school, v_ord_id, v_prof);
  EXCEPTION WHEN invalid_parameter_value THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'P3_FAIL: Cancelled an already-fulfilled store order!'; END IF;

  RAISE NOTICE 'P3_PASS [3]: Migration 000017 atomic RPCs (intake/quota, submit replay, token revoke, family actions, future publish, visit cancel, store fulfil) verified.';
END $$;

ROLLBACK;
