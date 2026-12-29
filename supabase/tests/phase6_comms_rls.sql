-- SKP School OS 2.0 — Phase 6 Communications, School Bot & Hygiene RLS Verification
-- Requires isolated Postgres with: SET skp.allow_synthetic_tests = 'yes';

DO $$
BEGIN
  IF current_setting('skp.allow_synthetic_tests', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'SAFETY_ABORT: set skp.allow_synthetic_tests = ''yes'' in isolated test DB only!';
  END IF;
END $$;

DO $$
DECLARE
  v_no_rls integer;
  v_dup_idx integer;
  v_admin_creep integer;
  v_sr_del integer;
  v_append_upd integer;
  v_anon_write integer;
  v_roles integer;
  v_perms integer;
  v_grants integer;
  v_multi_pol integer;
BEGIN
  -- 1. Every public table MUST have RLS enabled
  SELECT count(*) INTO v_no_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity;
  IF v_no_rls > 0 THEN
    RAISE EXCEPTION 'FAIL: % public tables missing RLS!', v_no_rls;
  END IF;

  -- 2. Zero duplicate identical indexes remain on public schema (000023 hygiene)
  WITH idx_defs AS (
    SELECT schemaname, tablename, indexname,
           regexp_replace(indexdef, '^CREATE (UNIQUE )?INDEX \S+ ON ', 'CREATE \1INDEX _ ON ') AS norm_def
    FROM pg_indexes
    WHERE schemaname = 'public'
  )
  SELECT count(*) INTO v_dup_idx
  FROM (SELECT tablename, norm_def FROM idx_defs GROUP BY tablename, norm_def HAVING count(*) > 1) d;
  IF v_dup_idx > 0 THEN
    RAISE EXCEPTION 'FAIL: % duplicate index groups remain in public schema!', v_dup_idx;
  END IF;

  -- 3. No multiple permissive SELECT policies per role on pages or page_revisions
  SELECT count(*) INTO v_multi_pol
  FROM (
    SELECT tablename, cmd, role_name
    FROM pg_policies, unnest(roles) AS role_name
    WHERE schemaname = 'public' AND tablename IN ('pages', 'page_revisions') AND permissive = 'PERMISSIVE' AND cmd = 'SELECT'
    GROUP BY tablename, cmd, role_name HAVING count(*) > 1
  ) p;
  IF v_multi_pol > 0 THEN
    RAISE EXCEPTION 'FAIL: duplicate permissive SELECT policy per role remains on pages/page_revisions';
  END IF;

  -- 4. Bootstrap RBAC catalogue = 24 roles / 117 perms / 303 grants
  SELECT count(*) INTO v_roles FROM public.roles;
  SELECT count(*) INTO v_perms FROM public.permissions;
  SELECT count(*) INTO v_grants FROM public.role_permissions;
  IF v_roles > 0 AND (v_roles <> 24 OR v_perms <> 117 OR v_grants <> 303) THEN
    RAISE EXCEPTION 'FAIL: expected 24/117/303, got %/%/%', v_roles, v_perms, v_grants;
  END IF;

  -- 5. Zero admin privilege creep (NO bot.approve / comms.approve / academic publish / grievance powers!)
  SELECT count(*) INTO v_admin_creep
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions pm ON pm.id = rp.permission_id
  WHERE r.code = 'admin'
    AND pm.code IN (
      'bot.approve', 'comms.approve', 'marks.publish', 'results.publish',
      'results.correct', 'reports.reissue', 'cases.family.handle'
    );
  IF v_admin_creep > 0 THEN
    RAISE EXCEPTION 'FAIL: admin privilege creep detected (% forbidden grants)', v_admin_creep;
  END IF;

  -- 6. Zero anon writes on Phase 6 tables
  SELECT count(*) INTO v_anon_write
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'anon'
    AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
    AND table_name IN (
      'bot_answers', 'bot_answer_revisions', 'bot_unresolved_stats', 'bot_handoffs',
      'bot_handoff_actions', 'inbox_messages', 'notification_templates', 'notification_consents',
      'channel_suppressions', 'notification_outbox', 'notification_attempts',
      'notification_delivery_events', 'communication_broadcasts', 'communication_manual_logs', 'webhook_events'
    );
  IF v_anon_write > 0 THEN
    RAISE EXCEPTION 'FAIL: anon holds write grant on % Phase 6 tables', v_anon_write;
  END IF;

  -- 7. Zero DELETE for service_role on new Phase 6 operational tables
  SELECT count(*) INTO v_sr_del
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'service_role' AND privilege_type = 'DELETE'
    AND table_name IN (
      'bot_answer_revisions', 'bot_unresolved_stats', 'bot_handoffs', 'bot_handoff_actions',
      'notification_templates', 'notification_consents', 'channel_suppressions',
      'notification_attempts', 'notification_delivery_events', 'communication_broadcasts',
      'communication_manual_logs'
    );
  IF v_sr_del > 0 THEN
    RAISE EXCEPTION 'FAIL: service_role holds unexpected DELETE on % Phase 6 tables', v_sr_del;
  END IF;

  -- 8. Append-only log tables revoke UPDATE from service_role
  SELECT count(*) INTO v_append_upd
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'service_role' AND privilege_type = 'UPDATE'
    AND table_name IN (
      'bot_answer_revisions', 'bot_handoff_actions', 'notification_consents',
      'notification_attempts', 'notification_delivery_events', 'communication_manual_logs'
    );
  IF v_append_upd > 0 THEN
    RAISE EXCEPTION 'FAIL: append-only log table still grants UPDATE to service_role (% hits)', v_append_upd;
  END IF;

  -- 9. Lease claim RPC locked to service_role only (PUBLIC/anon/authenticated denied)
  IF has_function_privilege('anon', 'public.comms_claim_outbox_batch(uuid,text,integer,integer,text[])', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.comms_claim_outbox_batch(uuid,text,integer,integer,text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: comms_claim_outbox_batch exposed to anon/authenticated!';
  END IF;

  RAISE NOTICE 'P6_PASS [1]: Structural, duplicate-index, policy hygiene, RBAC 24/117/303, append-only & RPC lockdown verified.';
END $$;

-- ── Actor-level RLS check: revoked guardian cannot read student-scoped inbox_messages
BEGIN;
DO $$
DECLARE
  v_school uuid := gen_random_uuid();
  v_u_g uuid := gen_random_uuid();
  v_p_g uuid := gen_random_uuid();
  v_stu uuid := gen_random_uuid();
  v_gua uuid := gen_random_uuid();
  v_role_g uuid;
  v_cnt integer;
BEGIN
  INSERT INTO public.schools (id, slug, name) VALUES (v_school, 'p6-rls-' || left(v_school::text, 8), 'P6 Synth');
  INSERT INTO auth.users (id, email) VALUES (v_u_g, 'p6-g-' || left(v_u_g::text, 8) || '@example.invalid');
  INSERT INTO public.profiles (id, auth_user_id, display_name) VALUES (v_p_g, v_u_g, 'P6 Guardian');
  SELECT id INTO v_role_g FROM public.roles WHERE code = 'guardian';
  INSERT INTO public.memberships (school_id, profile_id, role_id, status) VALUES (v_school, v_p_g, v_role_g, 'active');
  INSERT INTO public.students (id, school_id, admission_no, full_name, status) VALUES (v_stu, v_school, 'P6ADM1', 'P6 Child', 'active');
  INSERT INTO public.guardians (id, school_id, profile_id, full_name, verification_status) VALUES (v_gua, v_school, v_p_g, 'P6 Guardian', 'verified');
  -- Revoked link!
  INSERT INTO public.guardian_student_links (school_id, guardian_id, student_id, relationship, scopes, revoked_at)
  VALUES (v_school, v_gua, v_stu, 'mother', ARRAY['academic'], now());

  INSERT INTO public.inbox_messages (school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category, event_key, title, body)
  VALUES
    (v_school, gen_random_uuid(), v_p_g, v_stu, 'student', 'academic', 'service', 'attendance.absent', 'Child Alert', 'Revoked child body'),
    (v_school, gen_random_uuid(), v_p_g, NULL, 'account', NULL, 'service', 'class.notice', 'Account Notice', 'General school notice');

  EXECUTE format('SET LOCAL request.jwt.claims = %L', json_build_object('sub', v_u_g::text, 'role', 'authenticated', 'aal', 'aal1')::text);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt FROM public.inbox_messages WHERE recipient_profile_id = v_p_g;
  RESET ROLE;

  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAIL: revoked guardian saw % inbox rows (expected ONLY 1 account-wide row!)', v_cnt;
  END IF;

  RAISE NOTICE 'P6_PASS [2]: Revoked guardian blocked from student-scoped inbox_messages under direct DB RLS.';
END $$;
ROLLBACK;
