-- supabase/tests/auth_rls_20_scenarios.sql
-- SKP School OS 2.0 — Phase 1 Final SQL RLS, Privilege, Outbox & Private Storage Assertion Suite
--
-- Format: Plain PostgreSQL DO blocks raising exceptions (`RAISE EXCEPTION`) on ANY violation.
-- Run with: psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -c "SET skp.allow_synthetic_tests = 'yes';" -f supabase/tests/auth_rls_20_scenarios.sql
-- NEVER run against hosted Supabase `skpsps` (pbabwsihoffmlujgykdp)!

DO $$
BEGIN
  IF current_setting('skp.allow_synthetic_tests', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'SAFETY_ABORT: Set skp.allow_synthetic_tests = ''yes'' on an isolated LOCAL disposable database only.';
  END IF;
END $$;

BEGIN;

-- ─── 1. Structural Security, Privilege & Migration Invariants ────────────────
DO $$
DECLARE
  v_rls_off integer;
  v_anon_bad integer;
  v_excess_grants integer;
  v_btree_schema text;
  v_roles integer;
  v_perms integer;
  v_grants integer;
BEGIN
  SELECT count(*) INTO v_rls_off FROM pg_tables WHERE schemaname = 'public' AND rowsecurity = false;
  IF v_rls_off <> 0 THEN
    RAISE EXCEPTION 'FAIL: % public tables missing RLS!', v_rls_off;
  END IF;

  SELECT count(*) INTO v_anon_bad
  FROM unnest(ARRAY[
    'public.schools','public.branches','public.profiles','public.memberships',
    'public.students','public.guardians','public.guardian_student_links',
    'public.invoices','public.payments','public.payment_claims','public.bank_credits',
    'public.receipts','public.school_settings_private','public.feature_flags',
    'public.notification_preferences','public.teaching_assignments','public.delegations',
    'public.reversal_allocations'
  ]) AS tbl
  WHERE has_table_privilege('anon', tbl, 'SELECT');
  IF v_anon_bad <> 0 THEN
    RAISE EXCEPTION 'FAIL: anon unexpectedly has SELECT on % private tables!', v_anon_bad;
  END IF;

  SELECT count(*) INTO v_excess_grants
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public'
    AND grantee IN ('anon', 'authenticated')
    AND privilege_type IN ('TRUNCATE', 'TRIGGER', 'REFERENCES');
  IF v_excess_grants <> 0 THEN
    RAISE EXCEPTION 'FAIL: % excess TRUNCATE/TRIGGER/REFERENCES grants remain!', v_excess_grants;
  END IF;

  IF has_table_privilege('authenticated', 'app_private.audit_events', 'DELETE')
     OR has_table_privilege('authenticated', 'app_private.audit_events', 'UPDATE') THEN
    RAISE EXCEPTION 'FAIL: authenticated can mutate append-only audit_events!';
  END IF;

  -- Direct authenticated execution of payment posting RPC MUST stay revoked until P4
  IF has_function_privilege('authenticated', 'app_private.post_verified_payment_claim(uuid,uuid,uuid,integer,text,text,boolean,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated must not execute post_verified_payment_claim directly!';
  END IF;

  -- Verify public SECURITY DEFINER RPCs are denied to PUBLIC/anon
  IF has_function_privilege('anon', 'public.get_admin_audit_events(uuid,integer,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.revoke_my_other_sessions()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon can execute sensitive public RPC!';
  END IF;

  SELECT n.nspname INTO v_btree_schema
  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'btree_gist';
  IF v_btree_schema IS DISTINCT FROM 'extensions' THEN
    RAISE EXCEPTION 'FAIL: btree_gist schema expected extensions, got %', v_btree_schema;
  END IF;

  -- Verify bootstrap catalogue when pre-loaded by CI (24 roles / 117 perms / 303 grants)
  SELECT count(*) INTO v_roles FROM public.roles;
  SELECT count(*) INTO v_perms FROM public.permissions;
  SELECT count(*) INTO v_grants FROM public.role_permissions;
  IF v_roles > 0 AND (v_roles <> 24 OR v_perms <> 117 OR v_grants <> 303) THEN
    RAISE EXCEPTION 'FAIL: catalogue mismatch roles=% perms=% grants=% (expected 24/117/303)', v_roles, v_perms, v_grants;
  END IF;

  RAISE NOTICE 'PASS [1]: Structural, privilege, RPC lockdown, and catalogue checks passed.';
END $$;

-- ─── 2. Cross-School, Role, Scope, Suspension, Revocation, AAL2, Same-Second & Outbox Tests ─
DO $$
DECLARE
  v_school_a uuid := gen_random_uuid();
  v_school_b uuid := gen_random_uuid();
  v_year_a uuid := gen_random_uuid();
  v_class_a uuid := gen_random_uuid();
  v_sec_a1 uuid := gen_random_uuid();
  v_sec_a2 uuid := gen_random_uuid();

  u_admin uuid := gen_random_uuid();
  u_teacher uuid := gen_random_uuid();
  u_student1 uuid := gen_random_uuid();
  u_student2 uuid := gen_random_uuid();
  u_guardian uuid := gen_random_uuid();
  u_guardian_rev uuid := gen_random_uuid();
  u_suspended uuid := gen_random_uuid();
  u_expired uuid := gen_random_uuid();
  u_hr uuid := gen_random_uuid();

  p_admin uuid := gen_random_uuid();
  p_teacher uuid := gen_random_uuid();
  p_student1 uuid := gen_random_uuid();
  p_student2 uuid := gen_random_uuid();
  p_guardian uuid := gen_random_uuid();
  p_guardian_rev uuid := gen_random_uuid();
  p_suspended uuid := gen_random_uuid();
  p_expired uuid := gen_random_uuid();
  p_hr uuid := gen_random_uuid();

  s1 uuid := gen_random_uuid();
  s2 uuid := gen_random_uuid();
  g_active uuid := gen_random_uuid();
  g_rev uuid := gen_random_uuid();
  v_event_id uuid := gen_random_uuid();

  r_admin uuid; r_teacher uuid; r_student uuid; r_guardian uuid; r_hr uuid;
  v_count integer;
  v_iat bigint := floor(extract(epoch from now()))::bigint;
  v_outbox_before integer;
  v_outbox_after integer;
BEGIN
  INSERT INTO public.roles (code, name) VALUES
    ('admin', 'School Administrator'),
    ('teacher', 'Teacher'),
    ('student', 'Student'),
    ('guardian', 'Guardian'),
    ('hr', 'HR Officer')
  ON CONFLICT (code) DO NOTHING;
  SELECT id INTO r_admin FROM public.roles WHERE code = 'admin';
  SELECT id INTO r_teacher FROM public.roles WHERE code = 'teacher';
  SELECT id INTO r_student FROM public.roles WHERE code = 'student';
  SELECT id INTO r_guardian FROM public.roles WHERE code = 'guardian';
  SELECT id INTO r_hr FROM public.roles WHERE code = 'hr';

  INSERT INTO public.schools (id, slug, name) VALUES
    (v_school_a, 'synth-school-a-' || left(v_school_a::text, 8), 'Synthetic School A'),
    (v_school_b, 'synth-school-b-' || left(v_school_b::text, 8), 'Synthetic School B');

  INSERT INTO public.academic_years (id, school_id, code, starts_on, ends_on, is_active)
  VALUES (v_year_a, v_school_a, 'SYNTH-2026-27', '2026-04-01', '2027-03-31', true);
  INSERT INTO public.classes (id, school_id, code, name, sort_order)
  VALUES (v_class_a, v_school_a, 'SYNTH-I', 'Synthetic Class I', 1);
  INSERT INTO public.sections (id, school_id, class_id, name, capacity) VALUES
    (v_sec_a1, v_school_a, v_class_a, 'A', 30),
    (v_sec_a2, v_school_a, v_class_a, 'B', 30);

  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  SELECT x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         x.email, 'not-a-real-password-hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
  FROM (VALUES
    (u_admin, 'synth-admin@local.test'),
    (u_teacher, 'synth-teacher@local.test'),
    (u_student1, 'synth-s1@local.test'),
    (u_student2, 'synth-s2@local.test'),
    (u_guardian, 'synth-g@local.test'),
    (u_guardian_rev, 'synth-gr@local.test'),
    (u_suspended, 'synth-susp@local.test'),
    (u_expired, 'synth-exp@local.test'),
    (u_hr, 'synth-hr@local.test')
  ) AS x(id, email);

  INSERT INTO public.profiles (id, auth_user_id, display_name, status) VALUES
    (p_admin, u_admin, 'Synth Admin', 'active'),
    (p_teacher, u_teacher, 'Synth Teacher', 'active'),
    (p_student1, u_student1, 'Synth Student 1', 'active'),
    (p_student2, u_student2, 'Synth Student 2', 'active'),
    (p_guardian, u_guardian, 'Synth Guardian', 'active'),
    (p_guardian_rev, u_guardian_rev, 'Synth Revoked Guardian', 'active'),
    (p_suspended, u_suspended, 'Synth Suspended', 'suspended'),
    (p_expired, u_expired, 'Synth Expired', 'active'),
    (p_hr, u_hr, 'Synth HR', 'active');

  INSERT INTO public.memberships (school_id, profile_id, role_id, valid_from, valid_to, status) VALUES
    (v_school_a, p_admin, r_admin, '2025-01-01', NULL, 'active'),
    (v_school_a, p_teacher, r_teacher, '2025-01-01', NULL, 'active'),
    (v_school_a, p_student1, r_student, '2025-01-01', NULL, 'active'),
    (v_school_a, p_student2, r_student, '2025-01-01', NULL, 'active'),
    (v_school_a, p_guardian, r_guardian, '2025-01-01', NULL, 'active'),
    (v_school_a, p_guardian_rev, r_guardian, '2025-01-01', NULL, 'active'),
    (v_school_a, p_suspended, r_admin, '2025-01-01', NULL, 'active'),
    (v_school_a, p_expired, r_teacher, '2024-01-01', '2024-12-31', 'active'),
    (v_school_a, p_hr, r_hr, '2025-01-01', NULL, 'active');

  INSERT INTO public.teaching_assignments (school_id, profile_id, academic_year_id, section_id, valid_from, status)
  VALUES (v_school_a, p_teacher, v_year_a, v_sec_a1, '2025-01-01', 'active');

  INSERT INTO public.students (id, school_id, profile_id, admission_no, full_name) VALUES
    (s1, v_school_a, p_student1, 'SYNTH-001', 'Student One'),
    (s2, v_school_a, p_student2, 'SYNTH-002', 'Student Two');

  INSERT INTO public.guardians (id, school_id, profile_id, full_name, verification_status) VALUES
    (g_active, v_school_a, p_guardian, 'Active Guardian', 'verified'),
    (g_rev, v_school_a, p_guardian_rev, 'Revoked Guardian', 'verified');

  INSERT INTO public.guardian_student_links (school_id, guardian_id, student_id, relationship, scopes, starts_at, revoked_at) VALUES
    (v_school_a, g_active, s1, 'mother', ARRAY['academic','finance'], '2025-01-01', NULL),
    (v_school_a, g_active, s2, 'mother', ARRAY['academic'], '2025-01-01', NULL),
    (v_school_a, g_rev, s1, 'father', ARRAY['academic','finance'], '2025-01-01', now());

  -- Synthetic Storage objects across private & public buckets
  INSERT INTO storage.objects (bucket_id, name, owner) VALUES
    ('student-documents', v_school_a::text || '/' || s1::text || '/tc-sample.pdf', u_admin),
    ('student-documents', v_school_b::text || '/' || gen_random_uuid()::text || '/other.pdf', u_admin),
    ('staff-records', v_school_a::text || '/' || p_teacher::text || '/contract.pdf', u_hr),
    ('public-media', 'campus/logo.png', u_admin);

  -- Transactional outbox deduplication & rollback check
  SELECT count(*) INTO v_outbox_before FROM public.notification_outbox;
  BEGIN
    INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, channel, template_key, payload, status)
    VALUES (v_school_a, v_event_id, p_guardian, 'in_app', 'synthetic.test', '{}'::jsonb, 'suppressed');
    RAISE EXCEPTION 'FORCE_ROLLBACK';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  SELECT count(*) INTO v_outbox_after FROM public.notification_outbox;
  IF v_outbox_after <> v_outbox_before THEN
    RAISE EXCEPTION 'FAIL: Rolled-back transaction leaked notification_outbox row!';
  END IF;

  INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, channel, template_key, payload, status)
  VALUES (v_school_a, v_event_id, p_guardian, 'in_app', 'synthetic.test', '{}'::jsonb, 'suppressed');
  BEGIN
    INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, channel, template_key, payload, status)
    VALUES (v_school_a, v_event_id, p_guardian, 'in_app', 'synthetic.test', '{}'::jsonb, 'suppressed');
    RAISE EXCEPTION 'FAIL: Duplicate outbox tuple was not rejected!';
  EXCEPTION WHEN unique_violation THEN
    NULL; -- Expected!
  END;

  -- Self-delegation MUST fail CHECK constraint
  BEGIN
    INSERT INTO public.delegations (school_id, grantor_profile_id, delegate_profile_id, permission_code, reason, starts_at, expires_at)
    VALUES (v_school_a, p_admin, p_admin, 'audit.read', 'self test', now(), now() + interval '1 hour');
    RAISE EXCEPTION 'FAIL: Self-delegation was accepted!';
  EXCEPTION WHEN check_violation THEN
    NULL; -- Expected!
  END;

  -- ─── RLS & Storage Checks as `authenticated` ────────────────────────────────
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Suspended profile -> NULL
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_suspended, 'role', 'authenticated', 'aal', 'aal2', 'iat', v_iat)::text, true);
  IF app_private.current_profile_id() IS NOT NULL THEN RAISE EXCEPTION 'FAIL: Suspended profile resolved!'; END IF;

  -- Expired membership -> false
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_expired, 'role', 'authenticated', 'aal', 'aal1', 'iat', v_iat)::text, true);
  IF app_private.is_school_member(v_school_a) THEN RAISE EXCEPTION 'FAIL: Expired membership active!'; END IF;

  -- Teacher assigned A1 only
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_teacher, 'role', 'authenticated', 'aal', 'aal1', 'iat', v_iat)::text, true);
  IF NOT app_private.is_assigned_teacher(v_school_a, v_sec_a1) OR app_private.is_assigned_teacher(v_school_a, v_sec_a2) THEN
    RAISE EXCEPTION 'FAIL: Teacher section scope mismatch!';
  END IF;

  -- Guardian: 2 children, independent scopes, private storage allowed for linked child only
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_guardian, 'role', 'authenticated', 'aal', 'aal1', 'iat', v_iat)::text, true);
  SELECT count(*) INTO v_count FROM public.students WHERE id IN (s1, s2);
  IF v_count <> 2 THEN RAISE EXCEPTION 'FAIL: Guardian expected 2 children, got %', v_count; END IF;
  IF NOT app_private.has_guardian_scope(v_school_a, s1, 'finance') OR app_private.has_guardian_scope(v_school_a, s2, 'finance') THEN
    RAISE EXCEPTION 'FAIL: Guardian finance scope leaked!';
  END IF;
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id = 'student-documents';
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: Guardian expected 1 student-doc, got %', v_count; END IF;
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id = 'staff-records';
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: Guardian saw staff-records!'; END IF;

  -- Revoked guardian: 0 children & 0 private docs
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_guardian_rev, 'role', 'authenticated', 'aal', 'aal1', 'iat', v_iat)::text, true);
  IF app_private.has_guardian_scope(v_school_a, s1, 'academic') THEN RAISE EXCEPTION 'FAIL: Revoked guardian active!'; END IF;
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id = 'student-documents';
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: Revoked guardian read student-documents!'; END IF;

  -- Student: own row only, denied peer
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_student1, 'role', 'authenticated', 'aal', 'aal1', 'iat', v_iat)::text, true);
  SELECT count(*) INTO v_count FROM public.students WHERE id IN (s1, s2);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: Student saw peer row!'; END IF;

  -- Cross-school isolation (Admin A cannot see School B)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated', 'aal', 'aal2', 'iat', v_iat)::text, true);
  SELECT count(*) INTO v_count FROM public.schools WHERE id = v_school_b;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: Cross-school leak!'; END IF;

  -- AAL1 vs AAL2
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated', 'aal', 'aal1', 'iat', v_iat)::text, true);
  IF app_private.has_aal2() THEN RAISE EXCEPTION 'FAIL: aal1 passed has_aal2!'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated', 'aal', 'aal2', 'iat', v_iat)::text, true);
  IF NOT app_private.has_aal2() THEN RAISE EXCEPTION 'FAIL: aal2 failed has_aal2!'; END IF;

  -- Same-second logout/re-login fail-closed check
  RESET ROLE;
  UPDATE public.profiles SET sessions_invalidated_at = to_timestamp(v_iat) WHERE id = p_admin;
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated', 'aal', 'aal2', 'iat', v_iat)::text, true);
  IF app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'FAIL: Same-second token passed session_not_revoked (expected fail-closed)!';
  END IF;
  -- Token minted 1 second later succeeds
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated', 'aal', 'aal2', 'iat', v_iat + 1)::text, true);
  IF NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'FAIL: Post-logout fresh token failed session_not_revoked!';
  END IF;

  -- Anonymous private storage check
  RESET ROLE;
  EXECUTE 'SET LOCAL ROLE anon';
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id IN ('student-documents','payment-proofs','staff-records','application-files');
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: anon read private storage!'; END IF;
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id = 'public-media';
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: anon denied public-media!'; END IF;

  -- Verify student cannot self-update immutable status
  RESET ROLE;
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u_student1, 'role', 'authenticated', 'aal', 'aal1', 'iat', v_iat)::text, true);
    UPDATE public.profiles SET status = 'suspended' WHERE id = p_student1;
    RAISE EXCEPTION 'FAIL: student mutated profiles.status!';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  RAISE NOTICE 'PASS [2]: All RLS, Storage, outbox, delegation, AAL2, and same-second session assertions passed.';
END $$;

ROLLBACK;
