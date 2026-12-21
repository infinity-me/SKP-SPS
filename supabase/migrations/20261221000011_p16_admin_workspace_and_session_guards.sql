-- 20261221000011_p16_admin_workspace_and_session_guards.sql
-- SKP School OS 2.0 — Phase P1.6:
--   1. Add profiles.sessions_invalidated_at (guarded against self-tampering) to block stale
--      JWT access tokens immediately after global logout / forced revocation on sensitive ops.
--   2. Add app_private.session_not_revoked() and app_private.is_sensitive_action_allowed().
--   3. Add public.revoke_my_other_sessions() RPC (called on global logout / lost-device revocation).
--   4. Add append-only audit trigger for admin configuration mutations + public.get_admin_audit_events() RPC.
--   5. Add least-privilege INSERT/UPDATE grants & AAL2-gated RLS policies for the Administrator Workspace:
--      school_settings_public, school_settings_private, branches, academic_years, terms,
--      classes, sections, subjects, feature_flags, notification_preferences.
--   NOTE: Zero data rows inserted! `anon` stays strictly denied on all private/admin tables.

-- ─── 1. Session invalidation timestamp on profiles ───────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS sessions_invalidated_at timestamptz;

CREATE OR REPLACE FUNCTION app_private.guard_profile_self_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.login_id IS DISTINCT FROM OLD.login_id
       OR NEW.sessions_invalidated_at IS DISTINCT FROM OLD.sessions_invalidated_at THEN
      RAISE EXCEPTION 'PROFILE_IMMUTABLE_FIELD' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ─── 2. Session-not-revoked & combined sensitive-action guard ────────────────
CREATE OR REPLACE FUNCTION app_private.session_not_revoked()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT p.sessions_invalidated_at IS NULL
      OR (
        NULLIF((SELECT auth.jwt())->>'iat', '') IS NOT NULL
        AND to_timestamp(((SELECT auth.jwt())->>'iat')::bigint) > date_trunc('second', p.sessions_invalidated_at)
      )
    FROM public.profiles p
    WHERE p.auth_user_id = (SELECT auth.uid()) AND p.status = 'active'
    LIMIT 1
  ), false);
$$;
REVOKE ALL ON FUNCTION app_private.session_not_revoked() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.session_not_revoked() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.is_sensitive_action_allowed(p_school_id uuid, p_permission_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.has_capability(p_school_id, p_permission_code)
    AND app_private.has_aal2()
    AND app_private.session_not_revoked();
$$;
REVOKE ALL ON FUNCTION app_private.is_sensitive_action_allowed(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_sensitive_action_allowed(uuid, text) TO authenticated, service_role;

-- ─── 3. Global session invalidation RPC (called on global logout) ────────────
CREATE OR REPLACE FUNCTION public.revoke_my_other_sessions()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile_id uuid;
BEGIN
  v_profile_id := app_private.current_profile_id();
  IF v_profile_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.profiles
  SET sessions_invalidated_at = now(),
      updated_at = now(),
      version = version + 1
  WHERE id = v_profile_id;

  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff
  ) VALUES (
    NULL, v_profile_id, 'auth.sessions_invalidated', 'profile', v_profile_id::text,
    'User initiated global logout / lost-device session revocation',
    jsonb_build_object('scope', 'global')
  );
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_my_other_sessions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_my_other_sessions() TO authenticated;

-- ─── 4. Append-only audit trigger for admin configuration tables ─────────────
CREATE OR REPLACE FUNCTION app_private.audit_admin_table_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_school_id uuid := NULLIF(v_row->>'school_id', '')::uuid;
  v_entity_id text := COALESCE(v_row->>'id', 'unknown');
  v_changed_keys text[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(k ORDER BY k)
    INTO v_changed_keys
    FROM (
      SELECT key AS k FROM jsonb_each(to_jsonb(NEW))
      WHERE to_jsonb(NEW)->key IS DISTINCT FROM to_jsonb(OLD)->key
        AND key NOT IN ('updated_at', 'version')
    ) diff;
  ELSE
    v_changed_keys := ARRAY[lower(TG_OP)];
  END IF;

  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, redacted_diff
  ) VALUES (
    v_school_id,
    v_actor,
    TG_TABLE_NAME || '.' || lower(TG_OP),
    TG_TABLE_NAME,
    v_entity_id,
    jsonb_build_object('changedFields', COALESCE(v_changed_keys, ARRAY[]::text[]))
  );

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
REVOKE ALL ON FUNCTION app_private.audit_admin_table_change() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'school_settings_public',
    'school_settings_private',
    'branches',
    'academic_years',
    'terms',
    'classes',
    'sections',
    'subjects',
    'feature_flags',
    'notification_preferences'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_audit_%I AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_private.audit_admin_table_change()',
      t, t
    );
  END LOOP;
END $$;

-- Read-only redacted audit trail RPC (strictly audit.read + AAL2 + non-revoked session)
CREATE OR REPLACE FUNCTION public.get_admin_audit_events(
  p_school_id uuid,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  school_id uuid,
  actor_profile_id uuid,
  actor_display_name text,
  role_code text,
  action text,
  entity_type text,
  entity_id text,
  reason text,
  request_id text,
  redacted_diff jsonb,
  occurred_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT app_private.is_sensitive_action_allowed(p_school_id, 'audit.read') THEN
    RAISE EXCEPTION 'FORBIDDEN_OR_MFA_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    ae.id,
    ae.school_id,
    ae.actor_profile_id,
    p.display_name,
    ae.role_code,
    ae.action,
    ae.entity_type,
    ae.entity_id,
    ae.reason,
    ae.request_id,
    ae.redacted_diff,
    ae.occurred_at
  FROM app_private.audit_events ae
  LEFT JOIN public.profiles p ON p.id = ae.actor_profile_id
  WHERE ae.school_id = p_school_id
  ORDER BY ae.occurred_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$$;
REVOKE ALL ON FUNCTION public.get_admin_audit_events(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_audit_events(uuid, integer, integer) TO authenticated;

-- ─── 5. Least-Privilege Admin Workspace Write Grants & AAL2 RLS Policies ─────
-- Zero DELETE grants (lifecycle statuses / archival only). Zero `anon` grants.
GRANT INSERT, UPDATE ON TABLE
  public.school_settings_public,
  public.school_settings_private,
  public.branches,
  public.academic_years,
  public.terms,
  public.classes,
  public.sections,
  public.subjects,
  public.feature_flags,
  public.notification_preferences
TO authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'school_settings_public',
    'school_settings_private',
    'branches',
    'academic_years',
    'terms',
    'classes',
    'sections',
    'subjects',
    'feature_flags',
    'notification_preferences'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert_admin_aal2', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (app_private.is_sensitive_action_allowed(school_id, ''settings.manage''))',
      t || '_insert_admin_aal2', t
    );
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update_admin_aal2', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (app_private.is_sensitive_action_allowed(school_id, ''settings.manage'')) WITH CHECK (app_private.is_sensitive_action_allowed(school_id, ''settings.manage''))',
      t || '_update_admin_aal2', t
    );
  END LOOP;
END $$;

-- Also let settings.manage holders inspect draft school_settings_public rows (not only cms.publish)
DROP POLICY IF EXISTS "school_settings_public_select_auth" ON public.school_settings_public;
CREATE POLICY "school_settings_public_select_auth" ON public.school_settings_public
  FOR SELECT TO authenticated
  USING (
    status = 'published'
    OR app_private.has_capability(school_id, 'cms.publish')
    OR app_private.has_capability(school_id, 'settings.manage')
  );
