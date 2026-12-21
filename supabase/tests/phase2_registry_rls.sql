-- supabase/tests/phase2_registry_rls.sql
-- SKP School OS 2.0 — Phase 2 Real Postgres 17 RLS, Constraint, Trigger & Merge Assertions
-- NEVER run on hosted Supabase! Requires: SET skp.allow_synthetic_tests = 'yes';

DO $$
BEGIN
  IF COALESCE(current_setting('skp.allow_synthetic_tests', true), '') <> 'yes' THEN
    RAISE EXCEPTION 'SAFETY_ABORT: Set skp.allow_synthetic_tests = yes on a disposable local database only.';
  END IF;
END $$;

BEGIN;

-- ─── 1. Structural security invariants on new Phase 2 tables ────────────────
DO $$
DECLARE
  v_anon_bad bigint;
  v_del_bad bigint;
  v_rls_off bigint;
BEGIN
  SELECT count(*) INTO v_rls_off
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('student_documents', 'student_events', 'migration_mapping_versions', 'source_crosswalks', 'migration_merge_reviews')
    AND NOT c.relrowsecurity;
  IF v_rls_off > 0 THEN
    RAISE EXCEPTION 'P2_FAIL: % new Phase 2 table(s) missing RLS!', v_rls_off;
  END IF;

  SELECT count(*) INTO v_anon_bad
  FROM information_schema.role_table_grants
  WHERE grantee = 'anon'
    AND table_schema = 'public'
    AND table_name IN ('students', 'guardians', 'guardian_student_links', 'enrolments', 'student_documents', 'student_events', 'migration_mapping_versions', 'source_crosswalks', 'migration_merge_reviews', 'migration_batches', 'migration_staging_rows');
  IF v_anon_bad > 0 THEN
    RAISE EXCEPTION 'P2_FAIL: anon holds % forbidden grant(s) on Phase 2 registry tables!', v_anon_bad;
  END IF;

  SELECT count(*) INTO v_del_bad
  FROM information_schema.role_table_grants
  WHERE grantee IN ('anon', 'authenticated')
    AND table_schema = 'public'
    AND privilege_type = 'DELETE'
    AND table_name IN ('students', 'guardians', 'guardian_student_links', 'enrolments', 'student_documents', 'student_events', 'migration_mapping_versions', 'source_crosswalks', 'migration_merge_reviews');
  IF v_del_bad > 0 THEN
    RAISE EXCEPTION 'P2_FAIL: Found % forbidden DELETE grant(s) on registry tables!', v_del_bad;
  END IF;

  RAISE NOTICE 'P2_PASS [1]: Phase 2 RLS, zero-anon, and zero-DELETE invariants verified.';
END $$;

-- ─── 2. Functional constraint, trigger, as-of roster & RLS isolation checks ──
DO $$
DECLARE
  v_school_a uuid := gen_random_uuid();
  v_school_b uuid := gen_random_uuid();
  v_yr_id uuid := gen_random_uuid();
  v_cls1 uuid := gen_random_uuid();
  v_cls2 uuid := gen_random_uuid();
  v_sec1a uuid := gen_random_uuid();
  v_sec1b uuid := gen_random_uuid();
  v_sec2a uuid := gen_random_uuid();
  v_st1 uuid := gen_random_uuid();
  v_st2 uuid := gen_random_uuid();
  v_st_other uuid := gen_random_uuid();
  v_enr1 uuid := gen_random_uuid();
  v_reg_auth uuid := gen_random_uuid();
  v_reg_prof uuid := gen_random_uuid();
  v_reg2_auth uuid := gen_random_uuid();
  v_reg2_prof uuid := gen_random_uuid();
  v_it_auth uuid := gen_random_uuid();
  v_it_prof uuid := gen_random_uuid();
  v_t_auth uuid := gen_random_uuid();
  v_t_prof uuid := gen_random_uuid();
  v_rev_id uuid := gen_random_uuid();
  v_debtor uuid := gen_random_uuid();
  v_count bigint;
  v_err boolean;
BEGIN
  INSERT INTO public.schools (id, slug, name) VALUES
    (v_school_a, 'p2-synth-a', 'Synthetic School A'),
    (v_school_b, 'p2-synth-b', 'Synthetic School B');

  INSERT INTO public.academic_years (id, school_id, code, starts_on, ends_on, is_active) VALUES
    (v_yr_id, v_school_a, '2026-27', '2026-04-01', '2027-03-31', true);

  INSERT INTO public.classes (id, school_id, code, name, sort_order) VALUES
    (v_cls1, v_school_a, 'CLASS_V', 'Class V', 5),
    (v_cls2, v_school_a, 'CLASS_VI', 'Class VI', 6);

  INSERT INTO public.sections (id, school_id, class_id, name) VALUES
    (v_sec1a, v_school_a, v_cls1, 'A'),
    (v_sec1b, v_school_a, v_cls1, 'B'),
    (v_sec2a, v_school_a, v_cls2, 'A');

  -- R01: Enrol pupil WITHOUT any Auth user (profile_id NULL!) & leading zeros preserved
  INSERT INTO public.students (id, school_id, profile_id, admission_no, sr_no, full_name, admission_source) VALUES
    (v_st1, v_school_a, NULL, '00101', 'SR-001', 'आरव शर्मा (Synthetic)', 'direct'),
    (v_st2, v_school_a, NULL, '00102', 'SR-002', 'Duplicate Candidate', 'direct'),
    (v_st_other, v_school_b, NULL, '00101', NULL, 'Other Tenant Pupil', 'direct');

  -- Valid placement
  INSERT INTO public.enrolments (id, school_id, student_id, academic_year_id, class_id, section_id, roll_no, effective_from, status) VALUES
    (v_enr1, v_school_a, v_st1, v_yr_id, v_cls1, v_sec1a, 1, '2026-04-01', 'active');

  -- R04: Reject section from wrong class
  v_err := false;
  BEGIN
    INSERT INTO public.enrolments (school_id, student_id, academic_year_id, class_id, section_id, effective_from)
    VALUES (v_school_a, v_st2, v_yr_id, v_cls1, v_sec2a, '2026-04-01');
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%SECTION_CLASS_MISMATCH%');
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'P2_FAIL: Wrong class/section mismatch was NOT rejected!'; END IF;

  -- R04: Reject date outside academic session
  v_err := false;
  BEGIN
    INSERT INTO public.enrolments (school_id, student_id, academic_year_id, class_id, section_id, effective_from)
    VALUES (v_school_a, v_st2, v_yr_id, v_cls1, v_sec1a, '2025-01-01');
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%ENROLMENT_DATE_OUTSIDE_SESSION%');
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'P2_FAIL: Outside-session date was NOT rejected!'; END IF;

  -- R02: Reject duplicate occupied active roll slot
  v_err := false;
  BEGIN
    INSERT INTO public.enrolments (school_id, student_id, academic_year_id, class_id, section_id, roll_no, effective_from)
    VALUES (v_school_a, v_st2, v_yr_id, v_cls1, v_sec1a, 1, '2026-04-01');
  EXCEPTION WHEN unique_violation THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'P2_FAIL: Duplicate roll number was NOT rejected!'; END IF;

  -- R05: Midyear section change & as-of-date roster verification
  UPDATE public.enrolments SET status = 'transferred', effective_to = '2026-07-31' WHERE id = v_enr1;
  INSERT INTO public.enrolments (school_id, student_id, academic_year_id, class_id, section_id, roll_no, effective_from, status, source_enrolment_id)
  VALUES (v_school_a, v_st1, v_yr_id, v_cls1, v_sec1b, 1, '2026-08-01', 'active', v_enr1);

  SELECT count(*) INTO v_count FROM public.registry_get_roster_as_of(v_school_a, '2026-06-01', v_yr_id, v_sec1a);
  IF v_count <> 1 THEN RAISE EXCEPTION 'P2_FAIL: Historical roster before transfer expected 1, got %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.registry_get_roster_as_of(v_school_a, '2026-09-01', v_yr_id, v_sec1a);
  IF v_count <> 0 THEN RAISE EXCEPTION 'P2_FAIL: Old section after transfer expected 0, got %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.registry_get_roster_as_of(v_school_a, '2026-09-01', v_yr_id, v_sec1b);
  IF v_count <> 1 THEN RAISE EXCEPTION 'P2_FAIL: New section after transfer expected 1, got %', v_count; END IF;

  -- R08: Create auth users for IT admin (NO student access!), assigned teacher (sec1b only), and 2 registrars
  INSERT INTO auth.users (id, email) VALUES
    (v_reg_auth, 'reg1@p2.test'), (v_reg2_auth, 'reg2@p2.test'),
    (v_it_auth, 'it@p2.test'), (v_t_auth, 'teach@p2.test');
  INSERT INTO public.profiles (id, auth_user_id, display_name, status) VALUES
    (v_reg_prof, v_reg_auth, 'Registrar 1', 'active'),
    (v_reg2_prof, v_reg2_auth, 'Registrar 2', 'active'),
    (v_it_prof, v_it_auth, 'IT Admin', 'active'),
    (v_t_prof, v_t_auth, 'Teacher 1B', 'active');
  INSERT INTO public.memberships (school_id, profile_id, role_id, valid_from, status)
    SELECT v_school_a, v_reg_prof, id, '2026-01-01', 'active' FROM public.roles WHERE code = 'admin';
  INSERT INTO public.memberships (school_id, profile_id, role_id, valid_from, status)
    SELECT v_school_a, v_reg2_prof, id, '2026-01-01', 'active' FROM public.roles WHERE code = 'admin';
  INSERT INTO public.memberships (school_id, profile_id, role_id, valid_from, status)
    SELECT v_school_a, v_it_prof, id, '2026-01-01', 'active' FROM public.roles WHERE code = 'it_admin';
  INSERT INTO public.memberships (school_id, profile_id, role_id, valid_from, status)
    SELECT v_school_a, v_t_prof, id, '2026-01-01', 'active' FROM public.roles WHERE code = 'teacher';
  INSERT INTO public.teaching_assignments (school_id, profile_id, academic_year_id, section_id, valid_from, status)
    VALUES (v_school_a, v_t_prof, v_yr_id, v_sec1b, '2026-04-01', 'active');

  -- Switch to IT admin -> MUST see 0 students!
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_it_auth, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  SELECT count(*) INTO v_count FROM public.students WHERE school_id = v_school_a;
  IF v_count <> 0 THEN RAISE EXCEPTION 'P2_FAIL: IT admin leaked % student row(s)!', v_count; END IF;

  -- Switch to Registrar 1 (AAL2) -> propose merge -> self-approve MUST fail!
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_reg_auth, 'role', 'authenticated', 'aal', 'aal2', 'iat', extract(epoch from now())::bigint)::text, true);
  INSERT INTO public.migration_merge_reviews (id, school_id, source_student_id, target_student_id, reason, proposed_by)
  VALUES (v_rev_id, v_school_a, v_st2, v_st1, 'Duplicate synthetic test', v_reg_prof);

  v_err := false;
  BEGIN
    PERFORM public.registry_approve_student_merge(v_school_a, v_rev_id, 'Self approve attempt');
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%SELF_APPROVAL_PROHIBITED%');
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'P2_FAIL: Self-approval of merge was NOT blocked!'; END IF;

  -- Financial merge guard: attach invoice to v_st2, switch to Registrar 2 -> MUST block!
  PERFORM set_config('role', 'postgres', true);
  INSERT INTO public.debtor_accounts (id, school_id, student_id) VALUES (v_debtor, v_school_a, v_st2);
  INSERT INTO public.invoices (school_id, debtor_id, academic_year_id, billing_key, due_date, total_paise)
  VALUES (v_school_a, v_debtor, v_yr_id, 'TEST-INV-MERGE-1', '2026-05-01', 100000);

  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_reg2_auth, 'role', 'authenticated', 'aal', 'aal2', 'iat', extract(epoch from now())::bigint)::text, true);
  v_err := false;
  BEGIN
    PERFORM public.registry_approve_student_merge(v_school_a, v_rev_id, 'Independent approve with invoice');
  EXCEPTION WHEN OTHERS THEN
    v_err := (SQLERRM LIKE '%FINANCIAL_MERGE_BLOCKED%');
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'P2_FAIL: Financial merge was NOT blocked!'; END IF;

  -- R13: 8-label outcome check constraint rejects unbalanced totals
  PERFORM set_config('role', 'postgres', true);
  v_err := false;
  BEGIN
    INSERT INTO public.migration_batches (school_id, source, checksum_sha256, mapping_version, total_rows, create_count, created_by)
    VALUES (v_school_a, 'vidyaone_csv', repeat('a', 64), 'v2.0', 5, 1, v_reg_prof);
  EXCEPTION WHEN check_violation THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'P2_FAIL: Unbalanced 8-label migration batch was NOT rejected!'; END IF;

  RAISE NOTICE 'P2_PASS [2]: R01/R02/R04/R05/R08/R09/R13 DB constraints, triggers, IT-admin denial, and merge guards verified.';
END $$;

ROLLBACK;
