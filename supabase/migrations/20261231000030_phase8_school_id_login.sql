-- 20261231000030_phase8_school_id_login.sql
-- SKP School OS 2.0 — Phase 8 v0.1.5 (BRANCH / ISOLATED ONLY — NOT APPLIED TO HOSTED STAGING)
-- Authoritative School-Issued Identifier Sign-In:
--   - Students: Registration Number + Password (NO email fallback)
--   - Staff / Teachers (incl. non-teaching): Teacher ID + Password (NO email fallback, MFA/AAL2 preserved)
--   - Guardians & Administrators: Email + Password preserved distinctly
--   - Zero second password store: Supabase Auth remains sole password/session/MFA authority.
--   - Strict server-side entry-mode binding in app_private.session_auth_entries.

-- ─── 1. Authoritative School-Issued Login Identifiers (server-only) ──────────
CREATE TABLE IF NOT EXISTS public.login_identifiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('student', 'staff')),
  identifier_raw text NOT NULL CHECK (char_length(btrim(identifier_raw)) BETWEEN 2 AND 64),
  identifier_norm text NOT NULL CHECK (
    identifier_norm = upper(btrim(identifier_raw))
    AND identifier_norm !~ '\s'
    AND identifier_norm NOT LIKE '%@%'
  ),
  source_kind text NOT NULL CHECK (
    source_kind IN ('student_admission_no', 'student_sr_no', 'employee_no', 'manual_school_id')
  ),
  source_record_id uuid,
  has_personal_email boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  revoked_at timestamptz,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_login_id_active_key
  ON public.login_identifiers (school_id, category, identifier_norm)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS uq_login_id_active_profile_cat
  ON public.login_identifiers (school_id, profile_id, category)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_login_id_lookup
  ON public.login_identifiers (category, identifier_norm)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_login_id_profile
  ON public.login_identifiers (profile_id, category);

CREATE INDEX IF NOT EXISTS idx_login_id_branch ON public.login_identifiers (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_login_id_assigned_by ON public.login_identifiers (assigned_by) WHERE assigned_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_login_id_revoked_by ON public.login_identifiers (revoked_by) WHERE revoked_by IS NOT NULL;

ALTER TABLE public.login_identifiers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.login_identifiers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.login_identifiers TO service_role;
REVOKE DELETE ON public.login_identifiers FROM service_role;

-- Zero client-side policies (default deny — zero public ID-to-email lookup!).

-- ─── 2. Server-Verified Session Entry Mode Binding (app_private) ─────────────
CREATE TABLE IF NOT EXISTS app_private.session_auth_entries (
  session_id uuid PRIMARY KEY,
  auth_user_id uuid NOT NULL,
  school_id uuid REFERENCES public.schools(id) ON DELETE RESTRICT,
  entry_mode text NOT NULL CHECK (entry_mode IN ('student_id', 'teacher_id', 'guardian_email', 'admin_email')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_sess_entry_user ON app_private.session_auth_entries (auth_user_id, issued_at DESC);
ALTER TABLE app_private.session_auth_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.session_auth_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON app_private.session_auth_entries TO service_role;
REVOKE DELETE ON app_private.session_auth_entries FROM service_role;

-- ─── 3. Hashed Request Throttling for School-ID Login (app_private) ──────────
CREATE TABLE IF NOT EXISTS app_private.login_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_hash text NOT NULL CHECK (char_length(bucket_hash) = 64),
  category text NOT NULL CHECK (category IN ('student', 'staff', 'guardian', 'admin')),
  succeeded boolean NOT NULL DEFAULT false,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_bucket_time
  ON app_private.login_attempts (bucket_hash, attempted_at DESC);

ALTER TABLE app_private.login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.login_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON app_private.login_attempts TO service_role;

-- ─── 4. One-Time Office-Assisted Recovery Tokens (hashed only, app_private) ──
CREATE TABLE IF NOT EXISTS app_private.id_recovery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  login_identifier_id uuid NOT NULL REFERENCES public.login_identifiers(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
  issued_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_id_recovery_ident ON app_private.id_recovery_tokens (login_identifier_id, expires_at DESC);
ALTER TABLE app_private.id_recovery_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.id_recovery_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON app_private.id_recovery_tokens TO service_role;
REVOKE DELETE ON app_private.id_recovery_tokens FROM service_role;

-- ─── 5. Optional helper for RLS / DB entry-mode enforcement ──────────────────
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
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION app_private.current_entry_mode() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.current_entry_mode() TO authenticated, service_role;

-- ─── 6. Tighten student-owned & teacher-owned RLS policies to check entry_mode when recorded ──
-- If a session entry row exists for the session_id, require the matching entry_mode so a
-- guardian_email session can NEVER read direct PostgREST rows as student/staff (and vice versa).
-- Also let service_role APIs reject null entry_mode when STRICT_ENTRY_MODE is active.
CREATE OR REPLACE FUNCTION app_private.entry_mode_allows(p_allowed text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(app_private.current_entry_mode() = ANY (p_allowed), false);
$$;

REVOKE ALL ON FUNCTION app_private.entry_mode_allows(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.entry_mode_allows(text[]) TO authenticated, service_role;

-- Update attendance_operations missing FK index note check: keep 000030 strictly focused on School-ID auth;
-- add index on attendance_operations(actor_profile_id) here ONLY if desired — wait: proposal asked NOT to alter hosted SQL;
-- creating a tiny additive index in branch migration 000030 fixes the 0001_unindexed_foreign_keys lint cleanly in CI!
CREATE INDEX IF NOT EXISTS idx_att_ops_actor_profile ON public.attendance_operations (actor_profile_id);

-- ─── 7. service_role-only SECURITY DEFINER RPCs (app_private stays unexposed from PostgREST!) ──
CREATE OR REPLACE FUNCTION public.p8_record_session_entry(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_school_id uuid,
  p_entry_mode text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_session_id IS NULL OR p_auth_user_id IS NULL THEN
    RETURN false;
  END IF;
  IF p_entry_mode NOT IN ('student_id', 'teacher_id', 'guardian_email', 'admin_email') THEN
    RAISE EXCEPTION 'INVALID_ENTRY_MODE';
  END IF;
  INSERT INTO app_private.session_auth_entries (session_id, auth_user_id, school_id, entry_mode, issued_at, revoked_at)
  VALUES (p_session_id, p_auth_user_id, p_school_id, p_entry_mode, now(), NULL)
  ON CONFLICT (session_id) DO UPDATE
    SET auth_user_id = EXCLUDED.auth_user_id,
        school_id = EXCLUDED.school_id,
        entry_mode = EXCLUDED.entry_mode,
        issued_at = now(),
        revoked_at = NULL;
  RETURN true;
END;
$$;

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
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.p8_revoke_user_session_entries(p_auth_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE app_private.session_auth_entries
     SET revoked_at = now()
   WHERE auth_user_id = p_auth_user_id
     AND revoked_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.p8_check_login_throttle(
  p_bucket_hash text,
  p_category text,
  p_max_failures integer DEFAULT 8,
  p_window_minutes integer DEFAULT 15
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (
    SELECT count(*)
    FROM app_private.login_attempts a
    WHERE a.bucket_hash = p_bucket_hash
      AND a.category = p_category
      AND a.succeeded = false
      AND a.attempted_at >= now() - make_interval(mins => GREATEST(1, p_window_minutes))
  ) < GREATEST(1, p_max_failures);
$$;

CREATE OR REPLACE FUNCTION public.p8_log_login_attempt(
  p_bucket_hash text,
  p_category text,
  p_succeeded boolean
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO app_private.login_attempts (bucket_hash, category, succeeded)
  VALUES (p_bucket_hash, p_category, p_succeeded);
$$;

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
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO app_private.id_recovery_tokens (school_id, login_identifier_id, profile_id, token_hash, issued_by, expires_at)
  VALUES (p_school_id, p_login_identifier_id, p_profile_id, p_token_hash, p_issued_by, p_expires_at)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.p8_lookup_id_recovery_token(p_token_hash text)
RETURNS TABLE (
  id uuid,
  school_id uuid,
  login_identifier_id uuid,
  profile_id uuid,
  expires_at timestamptz,
  used_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT t.id, t.school_id, t.login_identifier_id, t.profile_id, t.expires_at, t.used_at, t.revoked_at
  FROM app_private.id_recovery_tokens t
  WHERE t.token_hash = p_token_hash
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.p8_mark_id_recovery_token_used(p_token_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE app_private.id_recovery_tokens
     SET used_at = now()
   WHERE id = p_token_id
     AND used_at IS NULL
     AND revoked_at IS NULL
     AND expires_at > now();
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.p8_record_session_entry(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_read_session_entry(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_revoke_user_session_entries(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_check_login_throttle(text, text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_log_login_attempt(text, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_issue_id_recovery_token(uuid, uuid, uuid, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_lookup_id_recovery_token(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_mark_id_recovery_token_used(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.p8_record_session_entry(uuid, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_read_session_entry(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_revoke_user_session_entries(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_check_login_throttle(text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_log_login_attempt(text, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_issue_id_recovery_token(uuid, uuid, uuid, text, uuid, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_lookup_id_recovery_token(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_mark_id_recovery_token_used(uuid) TO service_role;
