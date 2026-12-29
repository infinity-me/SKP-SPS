-- supabase/tests/phase5_academics_rls.sql
-- SKP School OS 2.0 — Phase 5 SQL RLS, Privilege, RPC & Isolation Assertions
-- Guarded to isolated local Postgres only (NEVER runs on hosted staging).

DO $$
BEGIN
  IF current_setting('skp.allow_synthetic_tests', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'SAFETY_ABORT: set skp.allow_synthetic_tests=yes only on disposable local DB';
  END IF;
END $$;

DO $$
DECLARE
  v_bad integer;
  v_rls_off integer;
  v_anon_write integer;
  v_sr_del integer;
  v_rpc_bad integer;
  v_admin_creep integer;
BEGIN
  -- 1. All 26 Phase 5 tables + student_group_memberships MUST have RLS enabled
  SELECT count(*) INTO v_rls_off
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = ANY(ARRAY[
      'student_group_memberships',
      'academic_policies', 'rooms', 'period_slots', 'subject_offerings', 'teacher_availability',
      'timetable_versions', 'timetable_entries', 'teacher_leave_requests', 'substitutions',
      'attendance_corrections', 'lesson_topics', 'lesson_plans', 'assignments', 'assignment_submissions',
      'quiz_questions', 'quizzes', 'quiz_attempts', 'exam_seating', 're_evaluation_requests',
      'student_leave_requests', 'consent_forms', 'consent_responses', 'ptm_slots', 'class_notices',
      'family_cases', 'family_case_messages'
    ])
    AND c.relrowsecurity = false;
  IF v_rls_off > 0 THEN
    RAISE EXCEPTION 'P5_RLS_OFF: % tables missing RLS', v_rls_off;
  END IF;

  -- 2. ZERO anon SELECT/INSERT/UPDATE/DELETE grants on Phase 5 private tables
  SELECT count(*) INTO v_anon_write
  FROM information_schema.table_privileges
  WHERE table_schema = 'public'
    AND grantee = 'anon'
    AND table_name = ANY(ARRAY[
      'student_group_memberships',
      'academic_policies', 'rooms', 'period_slots', 'subject_offerings', 'teacher_availability',
      'timetable_versions', 'timetable_entries', 'teacher_leave_requests', 'substitutions',
      'attendance_corrections', 'lesson_topics', 'lesson_plans', 'assignments', 'assignment_submissions',
      'quiz_questions', 'quizzes', 'quiz_attempts', 'exam_seating', 're_evaluation_requests',
      'student_leave_requests', 'consent_forms', 'consent_responses', 'ptm_slots', 'class_notices',
      'family_cases', 'family_case_messages'
    ]);
  IF v_anon_write > 0 THEN
    RAISE EXCEPTION 'P5_ANON_GRANT: found % unexpected anon grants', v_anon_write;
  END IF;

  -- 3. ZERO authenticated INSERT/UPDATE/DELETE on Phase 5 tables
  SELECT count(*) INTO v_bad
  FROM information_schema.table_privileges
  WHERE table_schema = 'public'
    AND grantee = 'authenticated'
    AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
    AND table_name = ANY(ARRAY[
      'student_group_memberships',
      'academic_policies', 'rooms', 'period_slots', 'subject_offerings', 'teacher_availability',
      'timetable_versions', 'timetable_entries', 'teacher_leave_requests', 'substitutions',
      'attendance_corrections', 'lesson_topics', 'lesson_plans', 'assignments', 'assignment_submissions',
      'quiz_questions', 'quizzes', 'quiz_attempts', 'exam_seating', 're_evaluation_requests',
      'student_leave_requests', 'consent_forms', 'consent_responses', 'ptm_slots', 'class_notices',
      'family_cases', 'family_case_messages'
    ]);
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'P5_AUTH_WRITE_GRANT: found % unexpected authenticated write grants', v_bad;
  END IF;

  -- 4. service_role has DML (SELECT/INSERT/UPDATE) and NO DELETE on Phase 5 tables; NO UPDATE on append-only logs
  SELECT count(*) INTO v_sr_del
  FROM information_schema.table_privileges
  WHERE table_schema = 'public'
    AND grantee = 'service_role'
    AND (
      (privilege_type = 'DELETE' AND table_name = ANY(ARRAY[
        'academic_policies', 'rooms', 'period_slots', 'subject_offerings', 'teacher_availability',
        'timetable_versions', 'timetable_entries', 'teacher_leave_requests', 'substitutions',
        'attendance_corrections', 'lesson_topics', 'lesson_plans', 'assignments', 'assignment_submissions',
        'quiz_questions', 'quizzes', 'quiz_attempts', 'exam_seating', 're_evaluation_requests',
        'student_leave_requests', 'consent_forms', 'consent_responses', 'ptm_slots', 'class_notices',
        'family_cases', 'family_case_messages'
      ]))
      OR (privilege_type = 'UPDATE' AND table_name = ANY(ARRAY[
        'attendance_corrections', 'family_case_messages', 'report_snapshots'
      ]))
    );
  IF v_sr_del > 0 THEN
    RAISE EXCEPTION 'P5_SR_APPEND_ONLY_VIOLATION: found % forbidden UPDATE/DELETE grants', v_sr_del;
  END IF;

  -- 5. All Phase 5 + F-B RPCs must be authenticated-only (NO PUBLIC, anon, or service_role!)
  SELECT count(*) INTO v_rpc_bad
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = ANY(ARRAY[
      'finance_acknowledge_cash_handover',
      'academics_finalise_attendance',
      'academics_correct_attendance',
      'academics_publish_exam_reports',
      'academics_reissue_corrected_report',
      'family_book_ptm_slot'
    ])
    AND (
      has_function_privilege('anon', p.oid, 'EXECUTE')
      OR has_function_privilege('service_role', p.oid, 'EXECUTE')
      OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
    );
  IF v_rpc_bad > 0 THEN
    RAISE EXCEPTION 'P5_RPC_GRANT_VIOLATION: % RPCs have improper EXECUTE grants', v_rpc_bad;
  END IF;

  -- 6. Zero auto-grant of sensitive academic/grievance permissions to `admin`
  SELECT count(*) INTO v_admin_creep
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions pm ON pm.id = rp.permission_id
  WHERE r.code = 'admin'
    AND pm.code IN ('marks.publish', 'results.publish', 'results.correct', 'reports.reissue', 'cases.family.handle');
  IF v_admin_creep > 0 THEN
    RAISE EXCEPTION 'P5_ADMIN_PRIV_CREEP: admin unexpectedly holds % academic/grievance publish perms', v_admin_creep;
  END IF;

  -- 7. Verify deterministic_uuid produces stable RFC-like UUIDs without uuid-ossp
  IF app_private.deterministic_uuid('skp-check-1') <> app_private.deterministic_uuid('skp-check-1') THEN
    RAISE EXCEPTION 'P5_DET_UUID_UNSTABLE';
  END IF;
  IF app_private.deterministic_uuid('skp-check-1') = app_private.deterministic_uuid('skp-check-2') THEN
    RAISE EXCEPTION 'P5_DET_UUID_COLLISION';
  END IF;

  -- 8. Verify academic-files bucket exists and is private
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'academic-files' AND public = false) THEN
    RAISE EXCEPTION 'P5_BUCKET_NOT_PRIVATE';
  END IF;

  -- 9. Verify unique indexes enforcing F-B handover & active single current report & timetable conflicts
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_cash_handovers_session') THEN
    RAISE EXCEPTION 'P5_MISSING_HANDOVER_UQ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_report_current_per_exam_enrol') THEN
    RAISE EXCEPTION 'P5_MISSING_REPORT_CURRENT_UQ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_tte_teacher_slot') THEN
    RAISE EXCEPTION 'P5_MISSING_TEACHER_SLOT_UQ';
  END IF;

  RAISE NOTICE 'P5_PASS [1]: All Phase 5 + F-B/F-C/F-D/F-E RLS, grant, append-only, RPC, bucket, admin-creep, and uniqueness assertions passed.';
END $$;
