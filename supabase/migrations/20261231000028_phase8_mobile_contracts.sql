-- 20261231000028_phase8_mobile_contracts.sql
-- SKP School OS 2.0 — Phase 8 Mobile Contracts, Atomic Versioned Attendance & Disabled Push Registry
-- Strictly additive forward migration after 000027. Zero edits to deployed migrations. Zero fake rows.

-- ─── 1. Attendance Operations Idempotency Ledger (P8-00.3 & P8-I) ──────────
CREATE TABLE IF NOT EXISTS public.attendance_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  operation_id text NOT NULL CHECK (char_length(operation_id) BETWEEN 8 AND 160),
  action text NOT NULL CHECK (action IN ('save_draft', 'finalise')),
  request_hash text NOT NULL CHECK (char_length(request_hash) = 64),
  accepted_version integer NOT NULL,
  response_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, operation_id),
  FOREIGN KEY (school_id, session_id) REFERENCES public.attendance_sessions(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_att_ops_session ON public.attendance_operations (school_id, session_id, created_at DESC);
ALTER TABLE public.attendance_operations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.attendance_operations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.attendance_operations TO service_role;
REVOKE UPDATE, DELETE ON public.attendance_operations FROM service_role;

DROP POLICY IF EXISTS "att_ops_select_staff" ON public.attendance_operations;
CREATE POLICY "att_ops_select_staff" ON public.attendance_operations
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'attendance.read'));

-- ─── 2. Deterministic Section Roster Revision (P8-00.3) ────────────────────
-- Computes a stable SHA-256 fingerprint of eligible enrolment IDs effective on `p_session_date`.
-- Detects student transfers, admissions, or removals between offline draft open and reconnect/save.
CREATE OR REPLACE FUNCTION public.academics_roster_revision(
  p_school_id uuid,
  p_section_id uuid,
  p_session_date date
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids text;
BEGIN
  SELECT COALESCE(string_agg(e.id::text, ',' ORDER BY e.id), '')
  INTO v_ids
  FROM public.enrolments e
  WHERE e.school_id = p_school_id
    AND e.section_id = p_section_id
    AND e.status IN ('active', 'promoted', 'retained')
    AND e.effective_from <= p_session_date
    AND (e.effective_to IS NULL OR e.effective_to >= p_session_date);

  RETURN encode(extensions.digest(convert_to(p_section_id::text || '|' || p_session_date::text || '|' || v_ids, 'UTF8'), 'sha256'), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.academics_roster_revision(uuid, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academics_roster_revision(uuid, uuid, date) TO authenticated, service_role;

-- ─── 3. Atomic Versioned Draft Save RPC (P8-00.3 & P8-I) ────────────────────
CREATE OR REPLACE FUNCTION public.academics_save_attendance_draft_v2(
  p_school_id uuid,
  p_session_id uuid,
  p_expected_version integer,
  p_expected_roster_revision text,
  p_operation_id text,
  p_entries jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_sess public.attendance_sessions%ROWTYPE;
  v_req_hash text;
  v_prev public.attendance_operations%ROWTYPE;
  v_current_rev text;
  v_entry jsonb;
  v_enrol_id uuid;
  v_status text;
  v_reason text;
  v_saved integer := 0;
  v_new_version integer;
  v_resp jsonb;
  v_conflicts jsonb := '[]'::jsonb;
  v_enrol_valid boolean;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  IF p_operation_id IS NULL OR char_length(btrim(p_operation_id)) < 8 THEN
    RAISE EXCEPTION 'OPERATION_ID_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF p_expected_version IS NULL OR p_expected_version < 1 THEN
    RAISE EXCEPTION 'EXPECTED_VERSION_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF p_expected_roster_revision IS NULL OR char_length(btrim(p_expected_roster_revision)) <> 64 THEN
    RAISE EXCEPTION 'ROSTER_REVISION_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'INVALID_ENTRIES' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(extensions.digest(convert_to(
    'save_draft|' || p_session_id::text || '|' || p_expected_version::text || '|' || lower(btrim(p_expected_roster_revision)) || '|' || p_entries::text,
    'UTF8'
  ), 'sha256'), 'hex');

  SELECT * INTO v_sess
  FROM public.attendance_sessions
  WHERE id = p_session_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    app_private.has_capability(p_school_id, 'attendance.correct')
    OR (
      (app_private.has_capability(p_school_id, 'attendance.mark') OR app_private.has_capability(p_school_id, 'attendance.finalise'))
      AND app_private.is_teacher_for_section_date(p_school_id, v_sess.section_id, v_sess.session_date, v_sess.subject_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  -- Check operation idempotency inside the same row lock
  SELECT * INTO v_prev
  FROM public.attendance_operations
  WHERE school_id = p_school_id AND operation_id = btrim(p_operation_id);
  IF FOUND THEN
    IF v_prev.actor_profile_id <> v_actor OR v_prev.action <> 'save_draft' OR v_prev.request_hash <> v_req_hash THEN
      RAISE EXCEPTION 'OPERATION_ID_CONFLICT' USING ERRCODE = '40001';
    END IF;
    RETURN v_prev.response_json || jsonb_build_object('replayed', true);
  END IF;

  IF v_sess.state <> 'draft' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INVALID_STATE',
      'currentState', v_sess.state,
      'currentVersion', v_sess.version
    );
  END IF;

  v_current_rev := public.academics_roster_revision(p_school_id, v_sess.section_id, v_sess.session_date);
  IF lower(btrim(p_expected_roster_revision)) <> v_current_rev THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('enrolmentId', ae.enrolment_id, 'status', ae.status, 'version', ae.version)), '[]'::jsonb)
      INTO v_conflicts
    FROM public.attendance_entries ae
    WHERE ae.school_id = p_school_id AND ae.session_id = v_sess.id;
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'ROSTER_CHANGED',
      'currentVersion', v_sess.version,
      'currentRosterRevision', v_current_rev,
      'serverEntries', v_conflicts
    );
  END IF;

  IF v_sess.version <> p_expected_version THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('enrolmentId', ae.enrolment_id, 'status', ae.status, 'version', ae.version)), '[]'::jsonb)
      INTO v_conflicts
    FROM public.attendance_entries ae
    WHERE ae.school_id = p_school_id AND ae.session_id = v_sess.id;
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'STALE_VERSION',
      'currentVersion', v_sess.version,
      'currentRosterRevision', v_current_rev,
      'serverEntries', v_conflicts
    );
  END IF;

  -- Upsert entries strictly for active eligible enrolments in this section/date
  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    v_enrol_id := (v_entry->>'enrolmentId')::uuid;
    v_status := v_entry->>'status';
    v_reason := NULLIF(btrim(COALESCE(v_entry->>'reason', '')), '');
    IF v_status NOT IN ('present', 'absent', 'late', 'leave') THEN
      RAISE EXCEPTION 'INVALID_STATUS' USING ERRCODE = '22023';
    END IF;
    SELECT EXISTS (
      SELECT 1 FROM public.enrolments e
      WHERE e.id = v_enrol_id AND e.school_id = p_school_id AND e.section_id = v_sess.section_id
        AND e.status IN ('active', 'promoted', 'retained')
        AND e.effective_from <= v_sess.session_date
        AND (e.effective_to IS NULL OR e.effective_to >= v_sess.session_date)
    ) INTO v_enrol_valid;
    IF NOT v_enrol_valid THEN
      RAISE EXCEPTION 'ENROLMENT_NOT_IN_ROSTER' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.attendance_entries (school_id, session_id, enrolment_id, status, marked_by, reason, version, updated_at)
    VALUES (p_school_id, v_sess.id, v_enrol_id, v_status, v_actor, left(v_reason, 240), 1, now())
    ON CONFLICT (school_id, session_id, enrolment_id)
    DO UPDATE SET
      status = EXCLUDED.status,
      marked_by = EXCLUDED.marked_by,
      reason = EXCLUDED.reason,
      version = public.attendance_entries.version + 1,
      updated_at = now();
    v_saved := v_saved + 1;
  END LOOP;

  UPDATE public.attendance_sessions
  SET version = version + 1, updated_at = now()
  WHERE id = v_sess.id
  RETURNING version INTO v_new_version;

  v_resp := jsonb_build_object(
    'ok', true,
    'replayed', false,
    'sessionId', v_sess.id,
    'version', v_new_version,
    'rosterRevision', v_current_rev,
    'savedCount', v_saved,
    'state', 'draft'
  );

  INSERT INTO public.attendance_operations (school_id, session_id, actor_profile_id, operation_id, action, request_hash, accepted_version, response_json)
  VALUES (p_school_id, v_sess.id, v_actor, btrim(p_operation_id), 'save_draft', v_req_hash, v_new_version, v_resp);

  RETURN v_resp;
END;
$$;

REVOKE ALL ON FUNCTION public.academics_save_attendance_draft_v2(uuid, uuid, integer, text, text, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_save_attendance_draft_v2(uuid, uuid, integer, text, text, jsonb) TO authenticated;

-- ─── 4. Atomic Versioned Finalisation RPC v2 (P8-00.3) ─────────────────────
CREATE OR REPLACE FUNCTION public.academics_finalise_attendance_v2(
  p_school_id uuid,
  p_session_id uuid,
  p_expected_version integer,
  p_expected_roster_revision text,
  p_operation_id text,
  p_entries jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_sess public.attendance_sessions%ROWTYPE;
  v_req_hash text;
  v_prev public.attendance_operations%ROWTYPE;
  v_current_rev text;
  v_inner jsonb;
  v_new_ver integer;
  v_resp jsonb;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF p_operation_id IS NULL OR char_length(btrim(p_operation_id)) < 8 THEN
    RAISE EXCEPTION 'OPERATION_ID_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF p_expected_version IS NULL OR p_expected_version < 1 THEN
    RAISE EXCEPTION 'EXPECTED_VERSION_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF p_expected_roster_revision IS NULL OR char_length(btrim(p_expected_roster_revision)) <> 64 THEN
    RAISE EXCEPTION 'ROSTER_REVISION_REQUIRED' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(extensions.digest(convert_to(
    'finalise|' || p_session_id::text || '|' || p_expected_version::text || '|' || lower(btrim(p_expected_roster_revision)) || '|' || p_entries::text,
    'UTF8'
  ), 'sha256'), 'hex');

  SELECT * INTO v_sess
  FROM public.attendance_sessions
  WHERE id = p_session_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    app_private.has_capability(p_school_id, 'attendance.correct')
    OR (
      app_private.has_capability(p_school_id, 'attendance.finalise')
      AND app_private.is_teacher_for_section_date(p_school_id, v_sess.section_id, v_sess.session_date, v_sess.subject_id)
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_prev
  FROM public.attendance_operations
  WHERE school_id = p_school_id AND operation_id = btrim(p_operation_id);
  IF FOUND THEN
    IF v_prev.actor_profile_id <> v_actor OR v_prev.action <> 'finalise' OR v_prev.request_hash <> v_req_hash THEN
      RAISE EXCEPTION 'OPERATION_ID_CONFLICT' USING ERRCODE = '40001';
    END IF;
    RETURN v_prev.response_json || jsonb_build_object('replayed', true);
  END IF;

  IF v_sess.state <> 'draft' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_FINALISED', 'currentState', v_sess.state, 'currentVersion', v_sess.version);
  END IF;

  v_current_rev := public.academics_roster_revision(p_school_id, v_sess.section_id, v_sess.session_date);
  IF lower(btrim(p_expected_roster_revision)) <> v_current_rev THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ROSTER_CHANGED', 'currentVersion', v_sess.version, 'currentRosterRevision', v_current_rev);
  END IF;

  IF v_sess.version <> p_expected_version THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STALE_VERSION', 'currentVersion', v_sess.version, 'currentRosterRevision', v_current_rev);
  END IF;

  -- Delegate completeness check, upsert, state transition & single absence alert to proven v1 atomic RPC!
  v_inner := public.academics_finalise_attendance(p_school_id, p_session_id, p_expected_version, p_entries);
  SELECT version INTO v_new_ver FROM public.attendance_sessions WHERE id = p_session_id;

  v_resp := v_inner || jsonb_build_object('ok', true, 'version', v_new_ver, 'rosterRevision', v_current_rev);

  INSERT INTO public.attendance_operations (school_id, session_id, actor_profile_id, operation_id, action, request_hash, accepted_version, response_json)
  VALUES (p_school_id, p_session_id, v_actor, btrim(p_operation_id), 'finalise', v_req_hash, v_new_ver, v_resp);

  RETURN v_resp;
END;
$$;

REVOKE ALL ON FUNCTION public.academics_finalise_attendance_v2(uuid, uuid, integer, text, text, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_finalise_attendance_v2(uuid, uuid, integer, text, text, jsonb) TO authenticated;

-- ─── 5. Privacy-Safe Mobile Push & Device Registry (P8-J — DISABLED BY DEFAULT) ──
CREATE TABLE IF NOT EXISTS public.mobile_push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_kind text NOT NULL CHECK (app_kind IN ('family', 'staff')),
  platform text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  device_label text NOT NULL CHECK (char_length(device_label) BETWEEN 1 AND 80),
  device_key_hash text NOT NULL CHECK (char_length(device_key_hash) = 64),
  push_opt_in boolean NOT NULL DEFAULT false,
  push_token_hash text CHECK (push_token_hash IS NULL OR char_length(push_token_hash) = 64),
  app_version text NOT NULL DEFAULT '0.1.0',
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, profile_id, app_kind, device_key_hash)
);

CREATE INDEX IF NOT EXISTS idx_mobile_push_devices_profile ON public.mobile_push_devices (profile_id, revoked_at);
ALTER TABLE public.mobile_push_devices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.mobile_push_devices FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.mobile_push_devices TO authenticated, service_role;
REVOKE DELETE ON public.mobile_push_devices FROM authenticated, service_role;

DROP POLICY IF EXISTS "mobile_devices_own_rw" ON public.mobile_push_devices;
CREATE POLICY "mobile_devices_own_rw" ON public.mobile_push_devices
  FOR ALL TO authenticated
  USING (profile_id = app_private.current_profile_id())
  WITH CHECK (profile_id = app_private.current_profile_id());
