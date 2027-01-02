-- 20270102000031_phase8_login_id_atomic_audit_and_revocation.sql
-- SKP School OS 2.0 — Phase 8 Migration A (ISOLATED / BRANCH ONLY — NOT APPLIED TO HOSTED STAGING)
--
-- Guarantees:
--   1. Every school-ID mutation (assign, suspend/revoke, reactivate, issue recovery code,
--      reserve recovery redemption, finalize recovery redemption) executes its DB state change
--      and append-only `app_private.audit_events` row in ONE atomic PostgreSQL transaction.
--      Any audit insert failure rolls back the entire mutation (zero false success / auditWarning).
--   2. Monotonic `login_identifiers.recovery_epoch` increments on every suspension (`revoke`) and
--      never resets on reactivation. Unused recovery tokens issued before suspension (or before
--      this migration with NULL `login_identifier_epoch`) stay permanently unusable even after
--      reactivation.
--   3. Session entries bind `login_identifier_id` + `login_identifier_epoch`. Suspending a
--      school login ID immediately invalidates matching web/Android sessions (including JWT
--      refresh and direct PostgREST RLS checks via `current_entry_mode()`) while preserving
--      legitimate unrelated `guardian_email` sessions for dual-role employees.
--   4. Deterministic lock order prevents deadlocks & TOCTOU races across concurrent assign,
--      issue, redeem, and suspend calls.
--   5. Legacy un-audited recovery RPCs (`p8_issue_id_recovery_token`,
--      `p8_mark_id_recovery_token_used`) fail closed with `DEPRECATED_USE_ATOMIC_RPC`.
--      Old Workers (3f60bd5f / 8aec5d9e / 7498ed98) are UNSAFE for rollback after 000031.
--   6. Preserves `app_private` isolation, `service_role`-only execution, and `search_path = ''`.

-- ─── 1. Additive Columns & Cutover Invalidation of Ambiguous Pre-000031 Codes ──
ALTER TABLE public.login_identifiers
  ADD COLUMN IF NOT EXISTS recovery_epoch integer NOT NULL DEFAULT 1 CHECK (recovery_epoch >= 1),
  ADD COLUMN IF NOT EXISTS lock_version integer NOT NULL DEFAULT 1 CHECK (lock_version >= 1);

ALTER TABLE app_private.id_recovery_tokens
  ADD COLUMN IF NOT EXISTS login_identifier_epoch integer CHECK (login_identifier_epoch IS NULL OR login_identifier_epoch >= 1),
  ADD COLUMN IF NOT EXISTS revoked_reason text,
  ADD COLUMN IF NOT EXISTS reserved_at timestamptz,
  ADD COLUMN IF NOT EXISTS reservation_ref text,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS failed_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_id_recovery_profile
  ON app_private.id_recovery_tokens (profile_id);

-- Any unconsumed, unrevoked pre-000031 token lacks an epoch stamp so its pre-suspension
-- validity cannot be proven. Durably invalidate it at cutover (active passwords unaffected).
UPDATE app_private.id_recovery_tokens
   SET revoked_at = COALESCE(revoked_at, now()),
       revoked_reason = COALESCE(revoked_reason, 'pre_000031_cutover_invalidation')
 WHERE used_at IS NULL
   AND revoked_at IS NULL
   AND login_identifier_epoch IS NULL;

ALTER TABLE app_private.session_auth_entries
  ADD COLUMN IF NOT EXISTS login_identifier_id uuid REFERENCES public.login_identifiers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS login_identifier_epoch integer CHECK (login_identifier_epoch IS NULL OR login_identifier_epoch >= 1);

CREATE INDEX IF NOT EXISTS idx_sess_entry_ident
  ON app_private.session_auth_entries (login_identifier_id)
  WHERE login_identifier_id IS NOT NULL;

-- ─── 2. Session Entry Read & RLS Guards Check Live Identifier Status + Epoch ──
CREATE OR REPLACE FUNCTION app_private.current_entry_mode()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT e.entry_mode
  FROM app_private.session_auth_entries e
  WHERE e.session_id = NULLIF(auth.jwt()->>'session_id', '')::uuid
    AND e.revoked_at IS NULL
    AND (
      e.login_identifier_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.login_identifiers li
        WHERE li.id = e.login_identifier_id
          AND li.status = 'active'
          AND li.recovery_epoch = e.login_identifier_epoch
      )
    )
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION app_private.current_entry_mode() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.current_entry_mode() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.p8_read_session_entry(p_session_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT e.entry_mode
  FROM app_private.session_auth_entries e
  WHERE e.session_id = p_session_id
    AND e.revoked_at IS NULL
    AND (
      e.login_identifier_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.login_identifiers li
        WHERE li.id = e.login_identifier_id
          AND li.status = 'active'
          AND li.recovery_epoch = e.login_identifier_epoch
      )
    )
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.p8_record_session_entry_v2(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_school_id uuid,
  p_entry_mode text,
  p_login_identifier_id uuid DEFAULT NULL,
  p_login_identifier_epoch integer DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_li public.login_identifiers%ROWTYPE;
BEGIN
  IF p_session_id IS NULL OR p_auth_user_id IS NULL THEN
    RETURN false;
  END IF;
  IF p_entry_mode NOT IN ('student_id', 'teacher_id', 'guardian_email', 'admin_email') THEN
    RAISE EXCEPTION 'INVALID_ENTRY_MODE';
  END IF;
  IF p_entry_mode IN ('student_id', 'teacher_id') THEN
    IF p_login_identifier_id IS NULL OR p_login_identifier_epoch IS NULL THEN
      RAISE EXCEPTION 'IDENTIFIER_BINDING_REQUIRED';
    END IF;
    SELECT * INTO v_li
      FROM public.login_identifiers li
     WHERE li.id = p_login_identifier_id
       AND li.school_id = p_school_id
       AND li.status = 'active'
       AND li.recovery_epoch = p_login_identifier_epoch
     FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'IDENTIFIER_NOT_ACTIVE';
    END IF;
  END IF;

  INSERT INTO app_private.session_auth_entries (
    session_id, auth_user_id, school_id, entry_mode, login_identifier_id, login_identifier_epoch, issued_at, revoked_at
  )
  VALUES (
    p_session_id, p_auth_user_id, p_school_id, p_entry_mode, p_login_identifier_id, p_login_identifier_epoch, now(), NULL
  )
  ON CONFLICT (session_id) DO UPDATE
    SET auth_user_id = EXCLUDED.auth_user_id,
        school_id = EXCLUDED.school_id,
        entry_mode = EXCLUDED.entry_mode,
        login_identifier_id = EXCLUDED.login_identifier_id,
        login_identifier_epoch = EXCLUDED.login_identifier_epoch,
        issued_at = now(),
        revoked_at = NULL;
  RETURN true;
END;
$$;

-- ─── 3. Internal Non-Exposed Eligibility Helper (Strict School/Branch/Role/Source Check) ──
CREATE OR REPLACE FUNCTION app_private.p8_check_login_id_eligible(
  p_school_id uuid,
  p_profile_id uuid,
  p_category text,
  p_identifier_raw text,
  p_source_kind text,
  p_source_record_id uuid,
  p_branch_id uuid,
  p_exclude_identifier_id uuid DEFAULT NULL
)
RETURNS TABLE (
  ok boolean,
  err_code text,
  http_status integer,
  err_message text,
  identifier_raw text,
  identifier_norm text,
  resolved_branch_id uuid,
  auth_user_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_raw text := btrim(COALESCE(p_identifier_raw, ''));
  v_norm text;
  v_prof public.profiles%ROWTYPE;
  v_has_admin boolean := false;
  v_has_cat_role boolean := false;
  v_branch_ok boolean := false;
  v_res_branch uuid := p_branch_id;
  v_stu public.students%ROWTYPE;
  v_emp public.employees%ROWTYPE;
  v_expected text;
BEGIN
  IF p_category NOT IN ('student', 'staff') THEN
    RETURN QUERY SELECT false, 'INVALID_CATEGORY', 422, 'Category must be student or staff.', NULL::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  IF p_source_kind NOT IN ('student_admission_no', 'student_sr_no', 'employee_no', 'manual_school_id') THEN
    RETURN QUERY SELECT false, 'INVALID_SOURCE_KIND', 422, 'Invalid identifier source.', NULL::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  IF char_length(v_raw) < 2 OR char_length(v_raw) > 64 THEN
    RETURN QUERY SELECT false, 'INVALID_IDENTIFIER_LENGTH', 422, 'School identifier must be 2 to 64 characters.', NULL::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  IF v_raw LIKE '%@%' THEN
    RETURN QUERY SELECT false, 'EMAIL_NOT_ALLOWED_ON_ID_PATH', 422, 'Emails are not allowed as school IDs.', NULL::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  IF v_raw ~ '\s' OR v_raw !~ '^[A-Za-z0-9/._-]+$' THEN
    RETURN QUERY SELECT false, 'INVALID_IDENTIFIER_CHARS', 422, 'School identifier contains invalid characters or spaces.', NULL::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  v_norm := upper(v_raw);

  SELECT * INTO v_prof
    FROM public.profiles p
   WHERE p.id = p_profile_id
   FOR SHARE;
  IF NOT FOUND OR v_prof.status <> 'active' THEN
    RETURN QUERY SELECT false, 'PROFILE_INVALID', 404, 'Active school profile not found or account is suspended.', v_raw, v_norm, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    JOIN public.roles r ON r.id = m.role_id
    WHERE m.school_id = p_school_id
      AND m.profile_id = p_profile_id
      AND m.status = 'active'
      AND r.code = 'admin'
      AND m.valid_from <= v_today
      AND (m.valid_to IS NULL OR m.valid_to >= v_today)
  ) INTO v_has_admin;

  IF v_has_admin THEN
    RETURN QUERY SELECT false, 'ADMIN_ACCOUNT_EMAIL_ONLY', 403, 'Administrator accounts must use Admin Email + MFA only.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    JOIN public.roles r ON r.id = m.role_id
    WHERE m.school_id = p_school_id
      AND m.profile_id = p_profile_id
      AND m.status = 'active'
      AND m.valid_from <= v_today
      AND (m.valid_to IS NULL OR m.valid_to >= v_today)
      AND (
        (p_category = 'student' AND r.code = 'student')
        OR (p_category = 'staff' AND r.code NOT IN ('student', 'guardian', 'admin'))
      )
  ) INTO v_has_cat_role;

  IF NOT v_has_cat_role THEN
    RETURN QUERY SELECT false, 'CATEGORY_ROLE_MISMATCH', 422, 'Target account does not have an active, date-valid role for this login ID category in this school.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
    RETURN;
  END IF;

  IF v_res_branch IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = v_res_branch AND b.school_id = p_school_id AND b.status = 'active'
    ) INTO v_branch_ok;
    IF NOT v_branch_ok THEN
      RETURN QUERY SELECT false, 'BRANCH_INVALID', 422, 'Selected branch is inactive or does not belong to this school.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
  END IF;

  IF p_source_kind IN ('student_admission_no', 'student_sr_no') THEN
    IF p_category <> 'student' THEN
      RETURN QUERY SELECT false, 'SOURCE_MISMATCH', 422, 'Student source mapping can only be used for student Registration Numbers.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    IF p_source_record_id IS NULL THEN
      RETURN QUERY SELECT false, 'SOURCE_RECORD_REQUIRED', 422, 'Select the linked student record.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    SELECT * INTO v_stu
      FROM public.students s
     WHERE s.id = p_source_record_id AND s.school_id = p_school_id;
    v_expected := CASE WHEN p_source_kind = 'student_admission_no' THEN v_stu.admission_no ELSE v_stu.sr_no END;
    IF NOT FOUND OR v_stu.profile_id IS DISTINCT FROM p_profile_id OR v_expected IS NULL OR upper(btrim(v_expected)) <> v_norm THEN
      RETURN QUERY SELECT false, 'SOURCE_MISMATCH', 422, 'Identifier does not match the linked student record in this school.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    IF v_stu.status <> 'active' THEN
      RETURN QUERY SELECT false, 'SOURCE_INACTIVE', 422, 'Linked student record is not active.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    IF v_res_branch IS NOT NULL AND v_stu.branch_id IS NOT NULL AND v_stu.branch_id <> v_res_branch THEN
      RETURN QUERY SELECT false, 'SOURCE_BRANCH_MISMATCH', 422, 'Selected branch does not match the student record branch.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    IF v_res_branch IS NULL THEN v_res_branch := v_stu.branch_id; END IF;
  ELSIF p_source_kind = 'employee_no' THEN
    IF p_category <> 'staff' THEN
      RETURN QUERY SELECT false, 'SOURCE_MISMATCH', 422, 'Employee mapping can only be used for staff/teacher IDs.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    IF p_source_record_id IS NULL THEN
      RETURN QUERY SELECT false, 'SOURCE_RECORD_REQUIRED', 422, 'Select the linked employee record.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    SELECT * INTO v_emp
      FROM public.employees e
     WHERE e.id = p_source_record_id AND e.school_id = p_school_id;
    IF NOT FOUND OR v_emp.profile_id IS DISTINCT FROM p_profile_id OR upper(btrim(COALESCE(v_emp.employee_no, ''))) <> v_norm THEN
      RETURN QUERY SELECT false, 'SOURCE_MISMATCH', 422, 'Identifier does not match the linked employee record in this school.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    IF v_emp.status <> 'active' THEN
      RETURN QUERY SELECT false, 'SOURCE_INACTIVE', 422, 'Linked employee record is not active.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    IF v_res_branch IS NOT NULL AND v_emp.branch_id IS NOT NULL AND v_emp.branch_id <> v_res_branch THEN
      RETURN QUERY SELECT false, 'SOURCE_BRANCH_MISMATCH', 422, 'Selected branch does not match the employee record branch.', v_raw, v_norm, NULL::uuid, v_prof.auth_user_id;
      RETURN;
    END IF;
    IF v_res_branch IS NULL THEN v_res_branch := v_emp.branch_id; END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.login_identifiers li
    WHERE li.school_id = p_school_id
      AND li.category = p_category
      AND li.identifier_norm = v_norm
      AND li.status = 'active'
      AND (p_exclude_identifier_id IS NULL OR li.id <> p_exclude_identifier_id)
  ) THEN
    RETURN QUERY SELECT false, 'IDENTIFIER_CONFLICT', 409, 'This school ID is already active for another account in this school.', v_raw, v_norm, v_res_branch, v_prof.auth_user_id;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.login_identifiers li
    WHERE li.school_id = p_school_id
      AND li.profile_id = p_profile_id
      AND li.category = p_category
      AND li.status = 'active'
      AND (p_exclude_identifier_id IS NULL OR li.id <> p_exclude_identifier_id)
  ) THEN
    RETURN QUERY SELECT false, 'IDENTIFIER_CONFLICT', 409, 'This account already has an active login ID in this category.', v_raw, v_norm, v_res_branch, v_prof.auth_user_id;
    RETURN;
  END IF;

  RETURN QUERY SELECT true, 'READY', 200, NULL::text, v_raw, v_norm, v_res_branch, v_prof.auth_user_id;
END;
$$;

REVOKE ALL ON FUNCTION app_private.p8_check_login_id_eligible(uuid, uuid, text, text, text, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- ─── 4. Atomic Assign / Revoke / Reactivate / Issue / Reserve / Finalize RPCs ──
CREATE OR REPLACE FUNCTION public.p8_assign_login_id_atomic(
  p_school_id uuid,
  p_actor_profile_id uuid,
  p_profile_id uuid,
  p_category text,
  p_identifier_raw text,
  p_source_kind text,
  p_source_record_id uuid,
  p_branch_id uuid,
  p_has_personal_email boolean,
  p_notes text,
  p_request_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm text := upper(btrim(COALESCE(p_identifier_raw, '')));
  v_chk record;
  v_ins public.login_identifiers%ROWTYPE;
BEGIN
  IF p_school_id IS NULL OR p_actor_profile_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ACTOR', 'httpStatus', 403, 'message', 'Actor context missing.');
  END IF;

  -- Deterministic xact advisory locks prevent simultaneous duplicate assign races
  PERFORM pg_advisory_xact_lock(hashtextextended('skp_lid_id:' || p_school_id::text || ':' || COALESCE(p_category, '') || ':' || v_norm, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('skp_lid_prof:' || p_school_id::text || ':' || COALESCE(p_profile_id::text, '') || ':' || COALESCE(p_category, ''), 0));

  SELECT * INTO v_chk FROM app_private.p8_check_login_id_eligible(
    p_school_id, p_profile_id, p_category, p_identifier_raw, p_source_kind, p_source_record_id, p_branch_id, NULL
  );
  IF NOT v_chk.ok THEN
    RETURN jsonb_build_object('ok', false, 'code', v_chk.err_code, 'httpStatus', v_chk.http_status, 'message', v_chk.err_message);
  END IF;

  INSERT INTO public.login_identifiers (
    school_id, branch_id, profile_id, category, identifier_raw, identifier_norm,
    source_kind, source_record_id, has_personal_email, status, assigned_by, notes,
    recovery_epoch, lock_version
  ) VALUES (
    p_school_id, v_chk.resolved_branch_id, p_profile_id, p_category, v_chk.identifier_raw, v_chk.identifier_norm,
    p_source_kind, p_source_record_id, COALESCE(p_has_personal_email, false), 'active', p_actor_profile_id,
    NULLIF(btrim(COALESCE(p_notes, '')), ''), 1, 1
  )
  RETURNING * INTO v_ins;

  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, request_id, redacted_diff
  ) VALUES (
    p_school_id, p_actor_profile_id, 'auth.login_id_assigned', 'login_identifiers', v_ins.id::text, p_request_id,
    jsonb_build_object('category', v_ins.category, 'sourceKind', v_ins.source_kind, 'hasPersonalEmail', v_ins.has_personal_email, 'recoveryEpoch', v_ins.recovery_epoch)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'item', jsonb_build_object(
      'id', v_ins.id,
      'profile_id', v_ins.profile_id,
      'branch_id', v_ins.branch_id,
      'category', v_ins.category,
      'identifier_raw', v_ins.identifier_raw,
      'source_kind', v_ins.source_kind,
      'source_record_id', v_ins.source_record_id,
      'has_personal_email', v_ins.has_personal_email,
      'status', v_ins.status,
      'recovery_epoch', v_ins.recovery_epoch,
      'assigned_at', v_ins.assigned_at
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.p8_revoke_login_id_atomic(
  p_school_id uuid,
  p_actor_profile_id uuid,
  p_identifier_id uuid,
  p_reason text,
  p_request_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ident public.login_identifiers%ROWTYPE;
  v_auth_user_id uuid;
  v_revoked_tokens integer := 0;
  v_revoked_sessions integer := 0;
  v_entry_mode text;
  v_now timestamptz := now();
BEGIN
  IF char_length(btrim(COALESCE(p_reason, ''))) < 3 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REASON_REQUIRED', 'httpStatus', 422, 'message', 'Suspension reason must be at least 3 characters.');
  END IF;

  -- Lock order 1: login_identifiers FOR UPDATE
  SELECT * INTO v_ident
    FROM public.login_identifiers li
   WHERE li.id = p_identifier_id AND li.school_id = p_school_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'httpStatus', 404, 'message', 'School login ID not found.');
  END IF;
  IF v_ident.status <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_REVOKED', 'httpStatus', 409, 'message', 'This login ID is already suspended.');
  END IF;

  -- Lock order 2: profiles FOR SHARE
  SELECT p.auth_user_id INTO v_auth_user_id
    FROM public.profiles p
   WHERE p.id = v_ident.profile_id
   FOR SHARE;

  UPDATE public.login_identifiers
     SET status = 'revoked',
         revoked_by = p_actor_profile_id,
         revoked_at = v_now,
         recovery_epoch = v_ident.recovery_epoch + 1,
         lock_version = v_ident.lock_version + 1,
         updated_at = v_now
   WHERE id = v_ident.id
   RETURNING * INTO v_ident;

  -- Lock order 3: durably revoke ALL unused recovery codes for this identifier
  UPDATE app_private.id_recovery_tokens
     SET revoked_at = v_now,
         revoked_reason = 'identifier_suspended'
   WHERE login_identifier_id = v_ident.id
     AND used_at IS NULL
     AND revoked_at IS NULL;
  GET DIAGNOSTICS v_revoked_tokens = ROW_COUNT;

  -- Lock order 4: revoke ONLY matching school-ID session entries (preserving dual-role guardian_email sessions!)
  v_entry_mode := CASE WHEN v_ident.category = 'student' THEN 'student_id' ELSE 'teacher_id' END;
  UPDATE app_private.session_auth_entries e
     SET revoked_at = v_now
   WHERE e.revoked_at IS NULL
     AND (
       e.login_identifier_id = v_ident.id
       OR (
         v_auth_user_id IS NOT NULL
         AND e.auth_user_id = v_auth_user_id
         AND e.school_id = p_school_id
         AND e.entry_mode = v_entry_mode
         AND e.login_identifier_id IS NULL
       )
     );
  GET DIAGNOSTICS v_revoked_sessions = ROW_COUNT;

  -- Lock order 5: append-only audit event inside the SAME transaction
  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, reason, request_id, redacted_diff
  ) VALUES (
    p_school_id, p_actor_profile_id, 'auth.login_id_revoked', 'login_identifiers', v_ident.id::text, btrim(p_reason), p_request_id,
    jsonb_build_object(
      'category', v_ident.category,
      'recoveryEpoch', v_ident.recovery_epoch,
      'revokedRecoveryTokenCount', v_revoked_tokens,
      'revokedSessionCount', v_revoked_sessions
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'sessionsRevoked', v_revoked_sessions,
    'recoveryTokensRevoked', v_revoked_tokens,
    'item', jsonb_build_object(
      'id', v_ident.id,
      'profile_id', v_ident.profile_id,
      'category', v_ident.category,
      'status', v_ident.status,
      'recovery_epoch', v_ident.recovery_epoch,
      'revoked_at', v_ident.revoked_at
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.p8_reactivate_login_id_atomic(
  p_school_id uuid,
  p_actor_profile_id uuid,
  p_identifier_id uuid,
  p_reason text,
  p_request_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ident public.login_identifiers%ROWTYPE;
  v_chk record;
  v_now timestamptz := now();
BEGIN
  IF char_length(btrim(COALESCE(p_reason, ''))) < 3 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REASON_REQUIRED', 'httpStatus', 422, 'message', 'Reactivation reason must be at least 3 characters.');
  END IF;

  -- Unlocked peek strictly to compute deterministic advisory lock keys in the same order as assign!
  SELECT li.profile_id, li.category, li.identifier_norm
    INTO v_ident.profile_id, v_ident.category, v_ident.identifier_norm
    FROM public.login_identifiers li
   WHERE li.id = p_identifier_id AND li.school_id = p_school_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'httpStatus', 404, 'message', 'Revoked school ID not found.');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('skp_lid_id:' || p_school_id::text || ':' || v_ident.category || ':' || v_ident.identifier_norm, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('skp_lid_prof:' || p_school_id::text || ':' || v_ident.profile_id::text || ':' || v_ident.category, 0));

  -- Lock order 1: login_identifiers FOR UPDATE (re-checks state after acquiring advisory locks)
  SELECT * INTO v_ident
    FROM public.login_identifiers li
   WHERE li.id = p_identifier_id AND li.school_id = p_school_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'httpStatus', 404, 'message', 'Revoked school ID not found.');
  END IF;
  IF v_ident.status <> 'revoked' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_ACTIVE', 'httpStatus', 409, 'message', 'This login ID is already active.');
  END IF;

  SELECT * INTO v_chk FROM app_private.p8_check_login_id_eligible(
    p_school_id, v_ident.profile_id, v_ident.category, v_ident.identifier_raw,
    v_ident.source_kind, v_ident.source_record_id, v_ident.branch_id, v_ident.id
  );
  IF NOT v_chk.ok THEN
    RETURN jsonb_build_object('ok', false, 'code', v_chk.err_code, 'httpStatus', v_chk.http_status, 'message', v_chk.err_message);
  END IF;

  -- Note: recovery_epoch is NOT reset and revoked tokens are NEVER un-revoked!
  UPDATE public.login_identifiers
     SET status = 'active',
         revoked_by = NULL,
         revoked_at = NULL,
         lock_version = v_ident.lock_version + 1,
         updated_at = v_now
   WHERE id = v_ident.id
   RETURNING * INTO v_ident;

  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, reason, request_id, redacted_diff
  ) VALUES (
    p_school_id, p_actor_profile_id, 'auth.login_id_reactivated', 'login_identifiers', v_ident.id::text, btrim(p_reason), p_request_id,
    jsonb_build_object('category', v_ident.category, 'recoveryEpoch', v_ident.recovery_epoch)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'item', jsonb_build_object(
      'id', v_ident.id,
      'profile_id', v_ident.profile_id,
      'category', v_ident.category,
      'identifier_raw', v_ident.identifier_raw,
      'status', v_ident.status,
      'recovery_epoch', v_ident.recovery_epoch
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.p8_issue_recovery_token_atomic(
  p_school_id uuid,
  p_actor_profile_id uuid,
  p_identifier_id uuid,
  p_token_hash text,
  p_expires_at timestamptz,
  p_request_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ident public.login_identifiers%ROWTYPE;
  v_chk record;
  v_tok_id uuid;
BEGIN
  IF char_length(COALESCE(p_token_hash, '')) <> 64 OR p_expires_at IS NULL OR p_expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TOKEN_INPUT', 'httpStatus', 422, 'message', 'Invalid recovery token parameters.');
  END IF;

  SELECT * INTO v_ident
    FROM public.login_identifiers li
   WHERE li.id = p_identifier_id AND li.school_id = p_school_id
   FOR UPDATE;

  IF NOT FOUND OR v_ident.status <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'httpStatus', 404, 'message', 'Active school ID not found.');
  END IF;

  SELECT * INTO v_chk FROM app_private.p8_check_login_id_eligible(
    p_school_id, v_ident.profile_id, v_ident.category, v_ident.identifier_raw,
    v_ident.source_kind, v_ident.source_record_id, v_ident.branch_id, v_ident.id
  );
  IF NOT v_chk.ok THEN
    RETURN jsonb_build_object('ok', false, 'code', v_chk.err_code, 'httpStatus', v_chk.http_status, 'message', v_chk.err_message);
  END IF;

  INSERT INTO app_private.id_recovery_tokens (
    school_id, login_identifier_id, profile_id, token_hash, issued_by, expires_at, login_identifier_epoch
  ) VALUES (
    p_school_id, v_ident.id, v_ident.profile_id, p_token_hash, p_actor_profile_id, p_expires_at, v_ident.recovery_epoch
  )
  RETURNING id INTO v_tok_id;

  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, request_id, redacted_diff
  ) VALUES (
    p_school_id, p_actor_profile_id, 'auth.recovery_token_issued', 'login_identifiers', v_ident.id::text, p_request_id,
    jsonb_build_object('category', v_ident.category, 'expiresAt', p_expires_at, 'recoveryEpoch', v_ident.recovery_epoch)
  );

  RETURN jsonb_build_object('ok', true, 'tokenId', v_tok_id, 'expiresAt', p_expires_at, 'recoveryEpoch', v_ident.recovery_epoch);
END;
$$;

CREATE OR REPLACE FUNCTION public.p8_reserve_recovery_redemption_atomic(
  p_token_hash text,
  p_category text,
  p_identifier_norm text,
  p_request_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_tok_ident_id uuid;
  v_ident public.login_identifiers%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_tok app_private.id_recovery_tokens%ROWTYPE;
  v_has_admin boolean := false;
  v_has_cat_role boolean := false;
  v_now timestamptz := now();
BEGIN
  -- Initial un-locked read strictly to identify login_identifier_id for canonical lock order!
  SELECT t.login_identifier_id INTO v_tok_ident_id
    FROM app_private.id_recovery_tokens t
   WHERE t.token_hash = p_token_hash
   LIMIT 1;
  IF v_tok_ident_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_RECOVERY_TOKEN', 'httpStatus', 401, 'message', 'Recovery code is invalid or expired.');
  END IF;

  -- Lock order 1: login_identifiers FOR UPDATE (serializes against concurrent revoke/reactivate/redeem!)
  SELECT * INTO v_ident
    FROM public.login_identifiers li
   WHERE li.id = v_tok_ident_id
   FOR UPDATE;
  IF NOT FOUND OR v_ident.status <> 'active' OR v_ident.category <> p_category OR v_ident.identifier_norm <> p_identifier_norm THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_RECOVERY_TOKEN', 'httpStatus', 401, 'message', 'Recovery code is invalid or expired.');
  END IF;

  -- Lock order 2: profiles FOR SHARE
  SELECT * INTO v_prof
    FROM public.profiles p
   WHERE p.id = v_ident.profile_id
   FOR SHARE;
  IF NOT FOUND OR v_prof.status <> 'active' OR v_prof.auth_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_SUSPENDED', 'httpStatus', 403, 'message', 'Account is inactive. Visit the school office.');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.memberships m JOIN public.roles r ON r.id = m.role_id
    WHERE m.school_id = v_ident.school_id AND m.profile_id = v_prof.id AND m.status = 'active'
      AND r.code = 'admin' AND m.valid_from <= v_today AND (m.valid_to IS NULL OR m.valid_to >= v_today)
  ) INTO v_has_admin;
  IF v_has_admin THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ADMIN_ACCOUNT_EMAIL_ONLY', 'httpStatus', 403, 'message', 'Administrator accounts must use email recovery with MFA.');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.memberships m JOIN public.roles r ON r.id = m.role_id
    WHERE m.school_id = v_ident.school_id AND m.profile_id = v_prof.id AND m.status = 'active'
      AND m.valid_from <= v_today AND (m.valid_to IS NULL OR m.valid_to >= v_today)
      AND ((v_ident.category = 'student' AND r.code = 'student') OR (v_ident.category = 'staff' AND r.code NOT IN ('student', 'guardian', 'admin')))
  ) INTO v_has_cat_role;
  IF NOT v_has_cat_role THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_RECOVERY_TOKEN', 'httpStatus', 401, 'message', 'Account is not eligible for recovery.');
  END IF;

  -- Lock order 3: id_recovery_tokens FOR UPDATE + strict epoch match
  SELECT * INTO v_tok
    FROM app_private.id_recovery_tokens t
   WHERE t.token_hash = p_token_hash
     AND t.login_identifier_id = v_ident.id
   FOR UPDATE;

  IF NOT FOUND
     OR v_tok.profile_id <> v_ident.profile_id
     OR v_tok.used_at IS NOT NULL
     OR v_tok.revoked_at IS NOT NULL
     OR v_tok.completed_at IS NOT NULL
     OR v_tok.expires_at <= v_now
     OR v_tok.login_identifier_epoch IS DISTINCT FROM v_ident.recovery_epoch
  THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_RECOVERY_TOKEN', 'httpStatus', 401, 'message', 'Recovery code is invalid, revoked, already used, or expired.');
  END IF;

  UPDATE app_private.id_recovery_tokens
     SET used_at = v_now,
         reserved_at = v_now,
         reservation_ref = p_request_id
   WHERE id = v_tok.id;

  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, request_id, redacted_diff
  ) VALUES (
    v_ident.school_id, v_prof.id, 'auth.school_id_password_recovery_reserved', 'login_identifiers', v_ident.id::text, p_request_id,
    jsonb_build_object('category', v_ident.category, 'recoveryEpoch', v_ident.recovery_epoch)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'tokenId', v_tok.id,
    'schoolId', v_ident.school_id,
    'loginIdentifierId', v_ident.id,
    'profileId', v_prof.id,
    'authUserId', v_prof.auth_user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.p8_finalize_recovery_redemption_atomic(
  p_token_id uuid,
  p_outcome text,
  p_request_id text,
  p_stage text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tok app_private.id_recovery_tokens%ROWTYPE;
  v_ident public.login_identifiers%ROWTYPE;
  v_auth_user_id uuid;
  v_rev_sess integer := 0;
  v_rev_tok integer := 0;
  v_now timestamptz := now();
BEGIN
  SELECT t.login_identifier_id INTO v_tok.login_identifier_id
    FROM app_private.id_recovery_tokens t
   WHERE t.id = p_token_id;
  IF v_tok.login_identifier_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  -- Keep canonical lock order: login_identifiers -> profiles -> id_recovery_tokens -> session_auth_entries -> audit_events
  SELECT * INTO v_ident FROM public.login_identifiers li WHERE li.id = v_tok.login_identifier_id FOR UPDATE;
  SELECT p.auth_user_id INTO v_auth_user_id FROM public.profiles p WHERE p.id = v_ident.profile_id FOR SHARE;
  SELECT * INTO v_tok FROM app_private.id_recovery_tokens t WHERE t.id = p_token_id FOR UPDATE;

  IF p_outcome = 'succeeded' THEN
    UPDATE app_private.id_recovery_tokens
       SET completed_at = v_now
     WHERE id = v_tok.id;

    -- Also invalidate any other unused recovery tokens for this identifier after password reset
    UPDATE app_private.id_recovery_tokens
       SET revoked_at = v_now,
           revoked_reason = 'superseded_by_password_recovery'
     WHERE login_identifier_id = v_ident.id
       AND id <> v_tok.id
       AND used_at IS NULL
       AND revoked_at IS NULL;
    GET DIAGNOSTICS v_rev_tok = ROW_COUNT;

    -- Password itself changed: revoke ALL session entries for this auth user!
    IF v_auth_user_id IS NOT NULL THEN
      UPDATE app_private.session_auth_entries
         SET revoked_at = v_now
       WHERE auth_user_id = v_auth_user_id
         AND revoked_at IS NULL;
      GET DIAGNOSTICS v_rev_sess = ROW_COUNT;
    END IF;

    INSERT INTO app_private.audit_events (
      school_id, actor_profile_id, action, entity_type, entity_id, request_id, redacted_diff
    ) VALUES (
      v_ident.school_id, v_ident.profile_id, 'auth.school_id_password_recovered', 'login_identifiers', v_ident.id::text, p_request_id,
      jsonb_build_object('category', v_ident.category, 'revokedSessions', v_rev_sess, 'supersededTokens', v_rev_tok)
    );
    RETURN jsonb_build_object('ok', true, 'revokedSessions', v_rev_sess, 'supersededTokens', v_rev_tok);
  END IF;

  -- Failure outcomes: token stays permanently consumed (never auto-reopened for replay!)
  UPDATE app_private.id_recovery_tokens
     SET failed_at = v_now,
         revoked_at = COALESCE(revoked_at, v_now),
         revoked_reason = COALESCE(NULLIF(p_stage, ''), 'recovery_failed')
   WHERE id = v_tok.id;

  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, request_id, redacted_diff
  ) VALUES (
    v_ident.school_id, v_ident.profile_id, 'auth.school_id_password_recovery_failed', 'login_identifiers', v_ident.id::text, p_request_id,
    jsonb_build_object('category', v_ident.category, 'stage', COALESCE(p_stage, 'unknown'))
  );
  RETURN jsonb_build_object('ok', true, 'recordedFailure', true);
END;
$$;

-- ─── 5. Fail-Closed Legacy 000030 Un-Audited Recovery Helpers ─────────────────
CREATE OR REPLACE FUNCTION public.p8_issue_id_recovery_token(
  p_school_id uuid,
  p_login_identifier_id uuid,
  p_profile_id uuid,
  p_token_hash text,
  p_issued_by uuid,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'DEPRECATED_USE_ATOMIC_RPC: use public.p8_issue_recovery_token_atomic';
END;
$$;

CREATE OR REPLACE FUNCTION public.p8_mark_id_recovery_token_used(p_token_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'DEPRECATED_USE_ATOMIC_RPC: use public.p8_reserve_recovery_redemption_atomic';
END;
$$;

-- ─── 6. Strict Least-Privilege Execution Grants (service_role ONLY) ──────────
REVOKE ALL ON FUNCTION public.p8_record_session_entry_v2(uuid, uuid, uuid, text, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_assign_login_id_atomic(uuid, uuid, uuid, text, text, text, uuid, uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_revoke_login_id_atomic(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_reactivate_login_id_atomic(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_issue_recovery_token_atomic(uuid, uuid, uuid, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_reserve_recovery_redemption_atomic(text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_finalize_recovery_redemption_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.p8_record_session_entry_v2(uuid, uuid, uuid, text, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_assign_login_id_atomic(uuid, uuid, uuid, text, text, text, uuid, uuid, boolean, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_revoke_login_id_atomic(uuid, uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_reactivate_login_id_atomic(uuid, uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_issue_recovery_token_atomic(uuid, uuid, uuid, text, timestamptz, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_reserve_recovery_redemption_atomic(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_finalize_recovery_redemption_atomic(uuid, text, text, text) TO service_role;
