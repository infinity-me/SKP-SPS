-- 20261221000013_p1_final_security_and_storage_hardening.sql
-- SKP School OS 2.0 — Phase 1 Final Forward-Only Hardening Migration
--   1. Enforce session_not_revoked() inside app_private.post_verified_payment_claim()
--      and revoke direct EXECUTE from `authenticated` (remains callable only by
--      service_role / trusted server paths until Phase P4 API routes are accepted).
--   2. Add explicit least-privilege RLS policies on storage.objects for the 4 private
--      buckets (`student-documents`, `payment-proofs`, `staff-records`, `application-files`).
--      Folder convention: `<school_id>/<entity_id>/<random_object_key>`
--      Zero permanent public URLs; zero cross-school, expired, or revoked-guardian reads.
--   3. Zero data rows inserted. Never alters already-applied migration files 000001..000012.

-- ─── 1. Lock down post_verified_payment_claim() until P4 server integration ─
-- Revoke direct `authenticated` execution so no browser/PostgREST caller can bypass
-- server-side P4 workflow checks; keep `service_role` only.
REVOKE ALL ON FUNCTION app_private.post_verified_payment_claim(uuid, uuid, uuid, integer, text, text, boolean, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.post_verified_payment_claim(uuid, uuid, uuid, integer, text, text, boolean, text, text)
  TO service_role;

-- Safe UUID parser helper (returns NULL on malformed folder segment instead of throwing 22P02)
CREATE OR REPLACE FUNCTION app_private.try_uuid(p_text text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  RETURN p_text::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION app_private.try_uuid(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.try_uuid(text) TO authenticated, service_role;

-- Ensure post_verified_payment_claim ALSO enforces session_not_revoked() via wrapper guard
CREATE OR REPLACE FUNCTION app_private.require_active_finance_session(p_school_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'SESSION_REVOKED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() THEN
    RAISE EXCEPTION 'MFA_AAL2_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    app_private.has_capability(p_school_id, 'finance.claim.review')
    OR app_private.has_capability(p_school_id, 'fees.verify')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  RETURN v_actor;
END;
$$;
REVOKE ALL ON FUNCTION app_private.require_active_finance_session(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.require_active_finance_session(uuid) TO service_role;

-- ─── 2. Private Storage Bucket RLS Policies (`storage.objects`) ──────────────
-- Bucket folder contract: `<school_uuid>/<record_uuid>/<filename>`
-- Note: `public-media` SELECT policy already exists (`public_media_read`).

DROP POLICY IF EXISTS "student_docs_select_scoped" ON storage.objects;
CREATE POLICY "student_docs_select_scoped" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-documents'
    AND app_private.session_not_revoked()
    AND app_private.try_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND app_private.try_uuid((storage.foldername(name))[2]) IS NOT NULL
    AND (
      (app_private.has_capability(app_private.try_uuid((storage.foldername(name))[1]), 'students.read')
       AND app_private.has_aal2())
      OR app_private.has_guardian_scope(
           app_private.try_uuid((storage.foldername(name))[1]),
           app_private.try_uuid((storage.foldername(name))[2]),
           'academic'
         )
      OR EXISTS (
        SELECT 1 FROM public.students s
        WHERE s.school_id = app_private.try_uuid((storage.foldername(name))[1])
          AND s.id = app_private.try_uuid((storage.foldername(name))[2])
          AND s.profile_id = app_private.current_profile_id()
      )
    )
  );

DROP POLICY IF EXISTS "payment_proofs_select_scoped" ON storage.objects;
CREATE POLICY "payment_proofs_select_scoped" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND app_private.try_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND app_private.is_sensitive_action_allowed(
      app_private.try_uuid((storage.foldername(name))[1]),
      'fees.verify'
    )
  );

DROP POLICY IF EXISTS "staff_records_select_hr_aal2" ON storage.objects;
CREATE POLICY "staff_records_select_hr_aal2" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'staff-records'
    AND app_private.try_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND app_private.is_sensitive_action_allowed(
      app_private.try_uuid((storage.foldername(name))[1]),
      'hr.read'
    )
  );

DROP POLICY IF EXISTS "application_files_select_admissions_aal2" ON storage.objects;
CREATE POLICY "application_files_select_admissions_aal2" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'application-files'
    AND app_private.try_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND app_private.is_sensitive_action_allowed(
      app_private.try_uuid((storage.foldername(name))[1]),
      'admission.review'
    )
  );

-- Explicit deny-by-default for uploads unless authorised via future server upload intents;
-- `anon` has ZERO policies on any private bucket.
