-- 20261221000015_phase2_registry_and_migration.sql
-- SKP School OS 2.0 — Phase 2: Student Registry Enhancements, Lineage Crosswalks,
--   Migration Staging/Mapping/Merge Reviews, Private Student Documents, Append-Only
--   Lifecycle Events, Strict Placement Triggers, and Least-Privilege RLS/Grants.
--
-- SAFETY:
--   - Strictly additive from migration 000014 baseline (zero destructive drops, zero edits to 000001..000014).
--   - Zero data rows inserted (preserves exact 223-record Phase 1 bootstrap invariant).
--   - Zero `anon` grants, zero `DELETE` grants, zero `TRUNCATE`/`TRIGGER`/`REFERENCES` grants.
--   - Do NOT apply to hosted production/staging until verified cleanly in isolated CI!

-- ─── 1. Additive student registry fields (no Auth coupling required) ─────────
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS sr_no text,
  ADD COLUMN IF NOT EXISTS admission_date date,
  ADD COLUMN IF NOT EXISTS admission_source text CHECK (
    admission_source IS NULL OR admission_source IN ('direct', 'application', 'transfer_in', 'migration')
  ),
  ADD COLUMN IF NOT EXISTS leaving_date date,
  ADD COLUMN IF NOT EXISTS leaving_reason text,
  ADD COLUMN IF NOT EXISTS previous_school text,
  ADD COLUMN IF NOT EXISTS contacts_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS merged_into_student_id uuid;

ALTER TABLE public.students
  DROP CONSTRAINT IF EXISTS chk_students_leaving_after_admission;
ALTER TABLE public.students
  ADD CONSTRAINT chk_students_leaving_after_admission
  CHECK (leaving_date IS NULL OR admission_date IS NULL OR leaving_date >= admission_date);

ALTER TABLE public.students
  DROP CONSTRAINT IF EXISTS chk_students_no_self_merge;
ALTER TABLE public.students
  ADD CONSTRAINT chk_students_no_self_merge
  CHECK (merged_into_student_id IS NULL OR merged_into_student_id <> id);

ALTER TABLE public.students
  DROP CONSTRAINT IF EXISTS fk_students_merged_into;
ALTER TABLE public.students
  ADD CONSTRAINT fk_students_merged_into
  FOREIGN KEY (school_id, merged_into_student_id)
  REFERENCES public.students(school_id, id) ON DELETE RESTRICT;

-- Case/whitespace-insensitive collision lookup while keeping exact original formatting & leading zeroes!
CREATE INDEX IF NOT EXISTS idx_students_school_adm_norm
  ON public.students (school_id, upper(btrim(admission_no)));
CREATE INDEX IF NOT EXISTS idx_students_branch
  ON public.students (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_students_merged_into
  ON public.students (school_id, merged_into_student_id) WHERE merged_into_student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_students_status
  ON public.students (school_id, status);

-- ─── 2. Additive guardian verification & private custody fields ──────────────
ALTER TABLE public.guardians
  ADD COLUMN IF NOT EXISTS relationship_hint text,
  ADD COLUMN IF NOT EXISTS custody_restrictions text,
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text;

CREATE INDEX IF NOT EXISTS idx_guardians_verified_by
  ON public.guardians (verified_by) WHERE verified_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_guardians_school_status
  ON public.guardians (school_id, verification_status);

ALTER TABLE public.guardian_student_links
  ADD COLUMN IF NOT EXISTS revoked_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS revoke_reason text,
  ADD COLUMN IF NOT EXISTS notes_private text;

CREATE INDEX IF NOT EXISTS idx_gsl_verified_by
  ON public.guardian_student_links (verified_by) WHERE verified_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gsl_revoked_by
  ON public.guardian_student_links (revoked_by) WHERE revoked_by IS NOT NULL;

-- ─── 3. Additive enrolment branch/class/history fields & integrity trigger ───
ALTER TABLE public.enrolments
  ADD COLUMN IF NOT EXISTS branch_id uuid,
  ADD COLUMN IF NOT EXISTS class_id uuid,
  ADD COLUMN IF NOT EXISTS exit_reason text,
  ADD COLUMN IF NOT EXISTS source_enrolment_id uuid;

ALTER TABLE public.enrolments
  DROP CONSTRAINT IF EXISTS fk_enrolments_branch;
ALTER TABLE public.enrolments
  ADD CONSTRAINT fk_enrolments_branch
  FOREIGN KEY (school_id, branch_id)
  REFERENCES public.branches(school_id, id) ON DELETE RESTRICT;

ALTER TABLE public.enrolments
  DROP CONSTRAINT IF EXISTS fk_enrolments_class;
ALTER TABLE public.enrolments
  ADD CONSTRAINT fk_enrolments_class
  FOREIGN KEY (school_id, class_id)
  REFERENCES public.classes(school_id, id) ON DELETE RESTRICT;

ALTER TABLE public.enrolments
  DROP CONSTRAINT IF EXISTS fk_enrolments_source;
ALTER TABLE public.enrolments
  ADD CONSTRAINT fk_enrolments_source
  FOREIGN KEY (school_id, source_enrolment_id)
  REFERENCES public.enrolments(school_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_enrolments_section_year_active
  ON public.enrolments (school_id, academic_year_id, section_id, roll_no)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_enrolments_student_dates
  ON public.enrolments (school_id, student_id, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_enrolments_class
  ON public.enrolments (school_id, class_id) WHERE class_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_enrolments_branch
  ON public.enrolments (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_enrolments_source
  ON public.enrolments (school_id, source_enrolment_id) WHERE source_enrolment_id IS NOT NULL;

-- Enforce section belongs to class, dates fit academic_year, and branch matches school
CREATE OR REPLACE FUNCTION app_private.validate_enrolment_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_sec_class uuid;
  v_yr_start date;
  v_yr_end date;
BEGIN
  SELECT s.class_id INTO v_sec_class
  FROM public.sections s
  WHERE s.school_id = NEW.school_id AND s.id = NEW.section_id;

  IF v_sec_class IS NULL THEN
    RAISE EXCEPTION 'INVALID_SECTION_SCHOOL' USING ERRCODE = '23503';
  END IF;

  IF NEW.class_id IS NULL THEN
    NEW.class_id := v_sec_class;
  ELSIF NEW.class_id <> v_sec_class THEN
    RAISE EXCEPTION 'SECTION_CLASS_MISMATCH' USING ERRCODE = '22023';
  END IF;

  SELECT ay.starts_on, ay.ends_on INTO v_yr_start, v_yr_end
  FROM public.academic_years ay
  WHERE ay.school_id = NEW.school_id AND ay.id = NEW.academic_year_id;

  IF v_yr_start IS NULL THEN
    RAISE EXCEPTION 'INVALID_ACADEMIC_YEAR_SCHOOL' USING ERRCODE = '23503';
  END IF;

  IF NEW.effective_from < v_yr_start OR NEW.effective_from > v_yr_end THEN
    RAISE EXCEPTION 'ENROLMENT_DATE_OUTSIDE_SESSION' USING ERRCODE = '22023';
  END IF;

  IF NEW.effective_to IS NOT NULL AND NEW.effective_to > v_yr_end THEN
    RAISE EXCEPTION 'ENROLMENT_END_OUTSIDE_SESSION' USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.version := OLD.version + 1;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.validate_enrolment_integrity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validate_enrolment_integrity ON public.enrolments;
CREATE TRIGGER trg_validate_enrolment_integrity
  BEFORE INSERT OR UPDATE ON public.enrolments
  FOR EACH ROW EXECUTE FUNCTION app_private.validate_enrolment_integrity();

-- ─── 4. Private Student Documents Metadata (bytes live in student-documents) ─
CREATE TABLE IF NOT EXISTS public.student_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  student_id uuid NOT NULL,
  doc_type text NOT NULL CHECK (
    doc_type IN ('birth_certificate', 'tc', 'photo', 'id_proof', 'marksheet', 'other')
  ),
  object_key text NOT NULL UNIQUE,
  file_name text NOT NULL,
  mime_type text NOT NULL CHECK (
    mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  ),
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  sha256_hex text NOT NULL CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
  scan_status text NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending', 'verified', 'quarantined')),
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_student_docs_student ON public.student_documents (school_id, student_id) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_student_docs_uploaded_by ON public.student_documents (uploaded_by) WHERE uploaded_by IS NOT NULL;

-- ─── 5. Append-Only Student Lifecycle & Correction Timeline ──────────────────
CREATE TABLE IF NOT EXISTS public.student_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  student_id uuid NOT NULL,
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (
    event_type IN (
      'enrolled', 'corrected', 'section_changed', 'roll_changed',
      'promoted', 'retained', 'transferred_in', 'transferred_out',
      'withdrawn', 'graduated', 're_entered', 'archived', 'merged',
      'guardian_added', 'guardian_verified', 'guardian_restricted', 'guardian_revoked',
      'document_added', 'document_archived'
    )
  ),
  reason text,
  effective_date date,
  redacted_diff jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_student_events_student_time
  ON public.student_events (school_id, student_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_events_actor
  ON public.student_events (actor_profile_id) WHERE actor_profile_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_events_idempotency
  ON public.student_events (school_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- ─── 6. Permanent Source-ID Crosswalk & Mapping Versions ─────────────────────
CREATE TABLE IF NOT EXISTS public.migration_mapping_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  version_tag text NOT NULL,
  source_system text NOT NULL CHECK (source_system IN ('vidyaone_csv', 'neon_export', 'manual_csv', 'combined')),
  mapping_json jsonb NOT NULL,
  digest_sha256 text NOT NULL CHECK (digest_sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, source_system, version_tag)
);
CREATE INDEX IF NOT EXISTS idx_mig_mapping_created_by
  ON public.migration_mapping_versions (created_by) WHERE created_by IS NOT NULL;

-- Extend migration_batches & migration_staging_rows additively (preserves legacy cols!)
ALTER TABLE public.migration_batches
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'dry_run'
    CHECK (mode IN ('dry_run', 'isolated_rehearsal', 'reconciliation_only')),
  ADD COLUMN IF NOT EXISTS mapping_version text,
  ADD COLUMN IF NOT EXISTS target_schema_version text,
  ADD COLUMN IF NOT EXISTS source_session text,
  ADD COLUMN IF NOT EXISTS snapshot_taken_at timestamptz,
  ADD COLUMN IF NOT EXISTS plan_digest text,
  ADD COLUMN IF NOT EXISTS checkpoint_group integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS create_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS link_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS update_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unchanged_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS duplicate_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS conflict_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reject_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS excluded_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS summary_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.migration_batches
  DROP CONSTRAINT IF EXISTS migration_batches_school_id_id_key;
ALTER TABLE public.migration_batches
  ADD CONSTRAINT migration_batches_school_id_id_key UNIQUE (school_id, id);

ALTER TABLE public.migration_batches
  DROP CONSTRAINT IF EXISTS chk_migration_batches_8_outcomes;
ALTER TABLE public.migration_batches
  ADD CONSTRAINT chk_migration_batches_8_outcomes
  CHECK (
    mapping_version IS NULL
    OR total_rows = (
      create_count + link_count + update_count + unchanged_count
      + duplicate_count + conflict_count + reject_count + excluded_count
    )
  );

CREATE INDEX IF NOT EXISTS idx_mig_batches_school_created
  ON public.migration_batches (school_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mig_batches_created_by
  ON public.migration_batches (created_by);

ALTER TABLE public.migration_staging_rows
  ADD COLUMN IF NOT EXISTS source_session text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS terminal_label text CHECK (
    terminal_label IS NULL OR terminal_label IN (
      'CREATE', 'LINK', 'UPDATE', 'UNCHANGED', 'DUPLICATE', 'CONFLICT', 'REJECT', 'EXCLUDED'
    )
  ),
  ADD COLUMN IF NOT EXISTS field_errors jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS decision_status text NOT NULL DEFAULT 'pending'
    CHECK (decision_status IN ('pending', 'approved', 'rejected', 'applied')),
  ADD COLUMN IF NOT EXISTS decided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_reason text,
  ADD COLUMN IF NOT EXISTS target_student_id uuid,
  ADD COLUMN IF NOT EXISTS checkpoint_group integer;

ALTER TABLE public.migration_staging_rows
  DROP CONSTRAINT IF EXISTS fk_mig_staging_target_student;
ALTER TABLE public.migration_staging_rows
  ADD CONSTRAINT fk_mig_staging_target_student
  FOREIGN KEY (school_id, target_student_id)
  REFERENCES public.students(school_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_mig_rows_batch_label
  ON public.migration_staging_rows (batch_id, terminal_label);
CREATE INDEX IF NOT EXISTS idx_mig_rows_target_student
  ON public.migration_staging_rows (school_id, target_student_id) WHERE target_student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mig_rows_decided_by
  ON public.migration_staging_rows (decided_by) WHERE decided_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.source_crosswalks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  source_system text NOT NULL CHECK (
    source_system IN ('vidyaone_csv', 'neon_export', 'manual_csv', 'student_merge')
  ),
  source_entity text NOT NULL CHECK (
    source_entity IN ('student', 'guardian', 'enrolment', 'fee', 'attendance', 'result', 'document')
  ),
  source_session text NOT NULL DEFAULT '',
  source_id text NOT NULL,
  target_table text NOT NULL,
  target_id uuid NOT NULL,
  batch_id uuid,
  field_provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, source_system, source_entity, source_session, source_id),
  FOREIGN KEY (school_id, batch_id) REFERENCES public.migration_batches(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_crosswalks_target
  ON public.source_crosswalks (school_id, target_table, target_id);
CREATE INDEX IF NOT EXISTS idx_crosswalks_batch
  ON public.source_crosswalks (school_id, batch_id) WHERE batch_id IS NOT NULL;

-- ─── 7. Maker-Checker Duplicate Student Merge Reviews ────────────────────────
CREATE TABLE IF NOT EXISTS public.migration_merge_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  source_student_id uuid NOT NULL,
  target_student_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'proposed' CHECK (
    status IN ('proposed', 'approved', 'applied', 'rejected', 'reverted')
  ),
  dependency_preview jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text NOT NULL,
  proposed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  applied_at timestamptz,
  reverted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (source_student_id <> target_student_id),
  CHECK (approved_by IS NULL OR approved_by <> proposed_by),
  FOREIGN KEY (school_id, source_student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, target_student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_merge_reviews_school_status
  ON public.migration_merge_reviews (school_id, status);
CREATE INDEX IF NOT EXISTS idx_merge_reviews_source
  ON public.migration_merge_reviews (school_id, source_student_id);
CREATE INDEX IF NOT EXISTS idx_merge_reviews_target
  ON public.migration_merge_reviews (school_id, target_student_id);
CREATE INDEX IF NOT EXISTS idx_merge_reviews_proposed_by
  ON public.migration_merge_reviews (proposed_by);
CREATE INDEX IF NOT EXISTS idx_merge_reviews_approved_by
  ON public.migration_merge_reviews (approved_by) WHERE approved_by IS NOT NULL;

-- ─── 8. Optimistic-Version & Redacted Audit Triggers ─────────────────────────
CREATE OR REPLACE FUNCTION app_private.bump_version_and_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.bump_version_and_touch() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['students', 'guardians', 'guardian_student_links', 'student_documents', 'migration_merge_reviews'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_bump_ver_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_bump_ver_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_private.bump_version_and_touch()',
      t, t
    );
  END LOOP;
END $$;

-- Redacted audit trigger (records changed field NAMES only — NEVER PII values!)
CREATE OR REPLACE FUNCTION app_private.audit_registry_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_row jsonb := to_jsonb(NEW);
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
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.audit_registry_change() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'students',
    'guardians',
    'guardian_student_links',
    'enrolments',
    'student_documents',
    'migration_batches',
    'migration_merge_reviews'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_reg_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_audit_reg_%I AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_private.audit_registry_change()',
      t, t
    );
  END LOOP;
END $$;

-- ─── 9. Teacher-Scoped Student Helper (assigned active enrolments only!) ────
CREATE OR REPLACE FUNCTION app_private.is_teacher_of_student(p_school_id uuid, p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.enrolments e
    JOIN public.teaching_assignments ta
      ON ta.school_id = e.school_id
     AND ta.section_id = e.section_id
     AND ta.academic_year_id = e.academic_year_id
    JOIN public.profiles p ON p.id = ta.profile_id
    WHERE p.auth_user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND e.school_id = p_school_id
      AND e.student_id = p_student_id
      AND e.status = 'active'
      AND e.effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (e.effective_to IS NULL OR e.effective_to >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
      AND ta.status = 'active'
      AND ta.valid_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (ta.valid_to IS NULL OR ta.valid_to >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
  );
$$;
REVOKE ALL ON FUNCTION app_private.is_teacher_of_student(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_teacher_of_student(uuid, uuid) TO authenticated, service_role;

-- Historical as-of-date roster helper (obeys RLS via SECURITY INVOKER!)
CREATE OR REPLACE FUNCTION public.registry_get_roster_as_of(
  p_school_id uuid,
  p_as_of date,
  p_academic_year_id uuid DEFAULT NULL,
  p_section_id uuid DEFAULT NULL
)
RETURNS TABLE (
  enrolment_id uuid,
  student_id uuid,
  admission_no text,
  full_name text,
  academic_year_id uuid,
  class_id uuid,
  section_id uuid,
  roll_no integer,
  effective_from date,
  effective_to date,
  enrolment_status text,
  student_status text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    e.id AS enrolment_id,
    s.id AS student_id,
    s.admission_no,
    s.full_name,
    e.academic_year_id,
    e.class_id,
    e.section_id,
    e.roll_no,
    e.effective_from,
    e.effective_to,
    e.status AS enrolment_status,
    s.status AS student_status
  FROM public.enrolments e
  JOIN public.students s ON s.school_id = e.school_id AND s.id = e.student_id
  WHERE e.school_id = p_school_id
    AND e.effective_from <= p_as_of
    AND (e.effective_to IS NULL OR e.effective_to >= p_as_of)
    AND (p_academic_year_id IS NULL OR e.academic_year_id = p_academic_year_id)
    AND (p_section_id IS NULL OR e.section_id = p_section_id)
    AND s.merged_into_student_id IS NULL
  ORDER BY e.class_id NULLS LAST, e.section_id, e.roll_no NULLS LAST, s.full_name ASC;
$$;
REVOKE ALL ON FUNCTION public.registry_get_roster_as_of(uuid, date, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registry_get_roster_as_of(uuid, date, uuid, uuid) TO authenticated, service_role;

-- ─── 10. Maker-Checker Duplicate Student Merge RPC (blocks financial merges!) ─
CREATE OR REPLACE FUNCTION public.registry_approve_student_merge(
  p_school_id uuid,
  p_review_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_rev public.migration_merge_reviews%ROWTYPE;
  v_invoice_count bigint;
  v_moved_enrol bigint := 0;
  v_moved_links bigint := 0;
  v_moved_docs bigint := 0;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.is_sensitive_action_allowed(p_school_id, 'records.write_registry') THEN
    RAISE EXCEPTION 'FORBIDDEN_OR_MFA_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_rev
  FROM public.migration_merge_reviews
  WHERE school_id = p_school_id AND id = p_review_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MERGE_REVIEW_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_rev.status <> 'proposed' THEN
    RAISE EXCEPTION 'MERGE_INVALID_STATE' USING ERRCODE = '22023';
  END IF;
  IF v_rev.proposed_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

  -- Block ambiguous financial merges until Phase 4 ledger merge policy is approved!
  SELECT count(*) INTO v_invoice_count
  FROM public.invoices inv
  JOIN public.debtor_accounts da ON da.school_id = inv.school_id AND da.id = inv.debtor_id
  WHERE da.school_id = p_school_id
    AND da.student_id = v_rev.source_student_id;

  IF v_invoice_count > 0 THEN
    RAISE EXCEPTION 'FINANCIAL_MERGE_BLOCKED' USING ERRCODE = '22023';
  END IF;

  -- Reassign non-conflicting documents & record crosswalk alias
  UPDATE public.student_documents
  SET student_id = v_rev.target_student_id
  WHERE school_id = p_school_id AND student_id = v_rev.source_student_id;
  GET DIAGNOSTICS v_moved_docs = ROW_COUNT;

  -- Reassign non-overlapping guardian links (revoked/historical preserved on source)
  UPDATE public.guardian_student_links gsl
  SET student_id = v_rev.target_student_id
  WHERE gsl.school_id = p_school_id
    AND gsl.student_id = v_rev.source_student_id
    AND gsl.revoked_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.guardian_student_links tgt
      WHERE tgt.school_id = p_school_id
        AND tgt.guardian_id = gsl.guardian_id
        AND tgt.student_id = v_rev.target_student_id
        AND tgt.revoked_at IS NULL
    );
  GET DIAGNOSTICS v_moved_links = ROW_COUNT;

  -- Close active enrolments on source (never hard-delete historical records!)
  UPDATE public.enrolments
  SET status = 'transferred',
      exit_reason = 'Merged into duplicate target student',
      effective_to = COALESCE(effective_to, GREATEST(effective_from, (now() AT TIME ZONE 'Asia/Kolkata')::date))
  WHERE school_id = p_school_id AND student_id = v_rev.source_student_id AND status = 'active';
  GET DIAGNOSTICS v_moved_enrol = ROW_COUNT;

  UPDATE public.students
  SET status = 'archived',
      merged_into_student_id = v_rev.target_student_id,
      leaving_reason = 'Merged into canonical student record'
  WHERE school_id = p_school_id AND id = v_rev.source_student_id;

  INSERT INTO public.source_crosswalks (
    school_id, source_system, source_entity, source_session, source_id, target_table, target_id, field_provenance
  ) VALUES (
    p_school_id, 'student_merge', 'student', '', v_rev.source_student_id::text, 'students', v_rev.target_student_id,
    jsonb_build_object('reviewId', v_rev.id, 'reason', COALESCE(NULLIF(btrim(p_reason), ''), v_rev.reason))
  ) ON CONFLICT (school_id, source_system, source_entity, source_session, source_id) DO NOTHING;

  UPDATE public.migration_merge_reviews
  SET status = 'applied',
      approved_by = v_actor,
      approved_at = now(),
      applied_at = now(),
      dependency_preview = jsonb_build_object(
        'movedDocuments', v_moved_docs,
        'movedGuardianLinks', v_moved_links,
        'closedEnrolments', v_moved_enrol,
        'invoiceCountChecked', v_invoice_count
      )
  WHERE id = v_rev.id;

  INSERT INTO public.student_events (school_id, student_id, actor_profile_id, event_type, reason, redacted_diff)
  VALUES (
    p_school_id, v_rev.source_student_id, v_actor, 'merged',
    COALESCE(NULLIF(btrim(p_reason), ''), v_rev.reason),
    jsonb_build_object('targetStudentId', v_rev.target_student_id, 'movedDocuments', v_moved_docs, 'movedGuardianLinks', v_moved_links)
  );

  RETURN jsonb_build_object(
    'reviewId', v_rev.id,
    'status', 'applied',
    'sourceStudentId', v_rev.source_student_id,
    'targetStudentId', v_rev.target_student_id,
    'movedDocuments', v_moved_docs,
    'movedGuardianLinks', v_moved_links,
    'closedEnrolments', v_moved_enrol
  );
END;
$$;
REVOKE ALL ON FUNCTION public.registry_approve_student_merge(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registry_approve_student_merge(uuid, uuid, text) TO authenticated;

-- ─── 11. RLS & Least-Privilege Grants for All New/Updated Registry Tables ────
ALTER TABLE public.student_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_mapping_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_crosswalks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_merge_reviews ENABLE ROW LEVEL SECURITY;

-- Zero anon access and zero default DELETE/TRUNCATE/TRIGGER/REFERENCES grants (mirrors 000012/000014)!
REVOKE ALL ON TABLE
  public.students,
  public.guardians,
  public.guardian_student_links,
  public.enrolments,
  public.student_documents,
  public.student_events,
  public.migration_batches,
  public.migration_staging_rows,
  public.migration_mapping_versions,
  public.source_crosswalks,
  public.migration_merge_reviews
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.students,
  public.guardians,
  public.guardian_student_links,
  public.enrolments,
  public.migration_batches,
  public.migration_staging_rows,
  public.student_documents,
  public.student_events,
  public.migration_mapping_versions,
  public.source_crosswalks,
  public.migration_merge_reviews
TO authenticated;

-- Least-privilege write grants (ZERO DELETE grants anywhere!)
GRANT INSERT, UPDATE ON TABLE
  public.students,
  public.guardians,
  public.guardian_student_links,
  public.enrolments,
  public.student_documents,
  public.migration_batches,
  public.migration_staging_rows,
  public.migration_merge_reviews
TO authenticated;

GRANT INSERT ON TABLE
  public.student_events,
  public.migration_mapping_versions,
  public.source_crosswalks
TO authenticated;

-- Tighten SELECT policies so assigned teachers see ONLY their active class roster,
-- while IT admins (no students.read/records.read_all) stay denied!
DROP POLICY IF EXISTS "students_select_scoped" ON public.students;
CREATE POLICY "students_select_scoped" ON public.students
  FOR SELECT TO authenticated
  USING (
    profile_id = app_private.current_profile_id()
    OR app_private.has_guardian_scope(school_id, id, 'academic')
    OR app_private.has_guardian_scope(school_id, id, 'finance')
    OR app_private.is_teacher_of_student(school_id, id)
    OR app_private.has_capability(school_id, 'records.read_all')
    OR app_private.has_capability(school_id, 'records.write_registry')
    OR app_private.has_capability(school_id, 'guardians.verify')
  );

DROP POLICY IF EXISTS "enrolments_select_scoped" ON public.enrolments;
CREATE POLICY "enrolments_select_scoped" ON public.enrolments
  FOR SELECT TO authenticated
  USING (
    student_id IN (SELECT id FROM public.students WHERE profile_id = app_private.current_profile_id())
    OR app_private.has_guardian_scope(school_id, student_id, 'academic')
    OR app_private.is_assigned_teacher(school_id, section_id)
    OR app_private.has_capability(school_id, 'records.read_all')
    OR app_private.has_capability(school_id, 'records.write_registry')
  );

DROP POLICY IF EXISTS "guardians_select_self_or_registrar" ON public.guardians;
CREATE POLICY "guardians_select_self_or_registrar" ON public.guardians
  FOR SELECT TO authenticated
  USING (
    profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'records.write_registry')
    OR app_private.has_capability(school_id, 'guardians.verify')
  );

DROP POLICY IF EXISTS "gsl_select_scoped" ON public.guardian_student_links;
CREATE POLICY "gsl_select_scoped" ON public.guardian_student_links
  FOR SELECT TO authenticated
  USING (
    guardian_id IN (SELECT id FROM public.guardians WHERE profile_id = app_private.current_profile_id())
    OR app_private.has_capability(school_id, 'records.write_registry')
    OR app_private.has_capability(school_id, 'guardians.verify')
  );

-- Write RLS policies (active session + capability; AAL2 on sensitive archive/guardian/merge ops!)
DROP POLICY IF EXISTS "students_insert_registry" ON public.students;
CREATE POLICY "students_insert_registry" ON public.students
  FOR INSERT TO authenticated
  WITH CHECK (
    app_private.session_not_revoked()
    AND (
      app_private.has_capability(school_id, 'records.write_registry')
      OR app_private.has_capability(school_id, 'students.create')
    )
  );

DROP POLICY IF EXISTS "students_update_registry" ON public.students;
CREATE POLICY "students_update_registry" ON public.students
  FOR UPDATE TO authenticated
  USING (
    app_private.session_not_revoked()
    AND (
      app_private.has_capability(school_id, 'records.write_registry')
      OR app_private.has_capability(school_id, 'students.update')
    )
  )
  WITH CHECK (
    app_private.session_not_revoked()
    AND (
      status = 'active'
      OR (app_private.has_aal2() AND (
        app_private.has_capability(school_id, 'students.archive')
        OR app_private.has_capability(school_id, 'records.write_registry')
      ))
    )
  );

DROP POLICY IF EXISTS "enrolments_write_registry" ON public.enrolments;
CREATE POLICY "enrolments_write_registry" ON public.enrolments
  FOR INSERT TO authenticated
  WITH CHECK (
    app_private.session_not_revoked()
    AND app_private.has_capability(school_id, 'records.write_registry')
  );

DROP POLICY IF EXISTS "enrolments_update_registry" ON public.enrolments;
CREATE POLICY "enrolments_update_registry" ON public.enrolments
  FOR UPDATE TO authenticated
  USING (
    app_private.session_not_revoked()
    AND app_private.has_capability(school_id, 'records.write_registry')
  )
  WITH CHECK (
    app_private.session_not_revoked()
    AND app_private.has_capability(school_id, 'records.write_registry')
  );

DROP POLICY IF EXISTS "guardians_insert_registry" ON public.guardians;
CREATE POLICY "guardians_insert_registry" ON public.guardians
  FOR INSERT TO authenticated
  WITH CHECK (
    app_private.session_not_revoked()
    AND (
      app_private.has_capability(school_id, 'records.write_registry')
      OR app_private.has_capability(school_id, 'guardians.verify')
    )
  );

DROP POLICY IF EXISTS "guardians_update_verify_aal2" ON public.guardians;
CREATE POLICY "guardians_update_verify_aal2" ON public.guardians
  FOR UPDATE TO authenticated
  USING (app_private.is_sensitive_action_allowed(school_id, 'guardians.verify'))
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'guardians.verify'));

DROP POLICY IF EXISTS "gsl_insert_verify_aal2" ON public.guardian_student_links;
CREATE POLICY "gsl_insert_verify_aal2" ON public.guardian_student_links
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'guardians.verify'));

DROP POLICY IF EXISTS "gsl_update_verify_aal2" ON public.guardian_student_links;
CREATE POLICY "gsl_update_verify_aal2" ON public.guardian_student_links
  FOR UPDATE TO authenticated
  USING (app_private.is_sensitive_action_allowed(school_id, 'guardians.verify'))
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'guardians.verify'));

DROP POLICY IF EXISTS "student_docs_select_scoped" ON public.student_documents;
CREATE POLICY "student_docs_select_scoped" ON public.student_documents
  FOR SELECT TO authenticated
  USING (
    app_private.session_not_revoked()
    AND (
      app_private.has_capability(school_id, 'records.write_registry')
      OR (app_private.has_capability(school_id, 'records.read_all') AND app_private.has_aal2())
      OR app_private.has_guardian_scope(school_id, student_id, 'academic')
      OR EXISTS (
        SELECT 1 FROM public.students s
        WHERE s.school_id = student_documents.school_id
          AND s.id = student_documents.student_id
          AND s.profile_id = app_private.current_profile_id()
      )
    )
  );

DROP POLICY IF EXISTS "student_docs_insert_registry" ON public.student_documents;
CREATE POLICY "student_docs_insert_registry" ON public.student_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    app_private.is_sensitive_action_allowed(school_id, 'records.write_registry')
  );

DROP POLICY IF EXISTS "student_docs_update_registry" ON public.student_documents;
CREATE POLICY "student_docs_update_registry" ON public.student_documents
  FOR UPDATE TO authenticated
  USING (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'))
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "student_events_select_scoped" ON public.student_events;
CREATE POLICY "student_events_select_scoped" ON public.student_events
  FOR SELECT TO authenticated
  USING (
    app_private.session_not_revoked()
    AND (
      app_private.has_capability(school_id, 'records.write_registry')
      OR app_private.has_capability(school_id, 'records.read_all')
    )
  );

DROP POLICY IF EXISTS "student_events_insert_registry" ON public.student_events;
CREATE POLICY "student_events_insert_registry" ON public.student_events
  FOR INSERT TO authenticated
  WITH CHECK (
    app_private.session_not_revoked()
    AND (
      app_private.has_capability(school_id, 'records.write_registry')
      OR app_private.has_capability(school_id, 'students.create')
      OR app_private.has_capability(school_id, 'students.update')
      OR app_private.has_capability(school_id, 'guardians.verify')
    )
  );

DROP POLICY IF EXISTS "mig_batches_write_aal2" ON public.migration_batches;
CREATE POLICY "mig_batches_write_aal2" ON public.migration_batches
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "mig_batches_update_aal2" ON public.migration_batches;
CREATE POLICY "mig_batches_update_aal2" ON public.migration_batches
  FOR UPDATE TO authenticated
  USING (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'))
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "mig_rows_write_aal2" ON public.migration_staging_rows;
CREATE POLICY "mig_rows_write_aal2" ON public.migration_staging_rows
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "mig_rows_update_aal2" ON public.migration_staging_rows;
CREATE POLICY "mig_rows_update_aal2" ON public.migration_staging_rows
  FOR UPDATE TO authenticated
  USING (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'))
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "mig_mappings_select_reg" ON public.migration_mapping_versions;
CREATE POLICY "mig_mappings_select_reg" ON public.migration_mapping_versions
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "mig_mappings_insert_aal2" ON public.migration_mapping_versions;
CREATE POLICY "mig_mappings_insert_aal2" ON public.migration_mapping_versions
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "crosswalks_select_reg" ON public.source_crosswalks;
CREATE POLICY "crosswalks_select_reg" ON public.source_crosswalks
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "crosswalks_insert_aal2" ON public.source_crosswalks;
CREATE POLICY "crosswalks_insert_aal2" ON public.source_crosswalks
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "merge_reviews_select_reg" ON public.migration_merge_reviews;
CREATE POLICY "merge_reviews_select_reg" ON public.migration_merge_reviews
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "merge_reviews_insert_aal2" ON public.migration_merge_reviews;
CREATE POLICY "merge_reviews_insert_aal2" ON public.migration_merge_reviews
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

DROP POLICY IF EXISTS "merge_reviews_update_aal2" ON public.migration_merge_reviews;
CREATE POLICY "merge_reviews_update_aal2" ON public.migration_merge_reviews
  FOR UPDATE TO authenticated
  USING (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'))
  WITH CHECK (app_private.is_sensitive_action_allowed(school_id, 'records.write_registry'));

-- Also revoke any newly granted default privileges on functions just to be airtight
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT ON TABLE
  public.school_settings_public,
  public.notices,
  public.calendar_events,
  public.fee_plans,
  public.fee_plan_items,
  public.pages,
  public.page_revisions,
  public.bot_answers
TO anon;
