-- 20261220000002_registry_and_admissions.sql
-- SKP School OS 2.0 — Phase 2/3: Students, Guardians, Links, Enrolments, Admissions, Migration Staging

CREATE TABLE public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  admission_no text NOT NULL,
  full_name text NOT NULL,
  dob date,
  gender text CHECK (gender IS NULL OR gender IN ('male', 'female', 'other', 'prefer_not_to_say')),
  address_json jsonb,
  external_refs jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn', 'graduated', 'transferred', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, admission_no),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_students_school_name ON public.students (school_id, full_name);

CREATE TABLE public.guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  phone_candidate text,
  email_candidate text,
  verification_status text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id)
);

CREATE TABLE public.guardian_student_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  guardian_id uuid NOT NULL,
  student_id uuid NOT NULL,
  relationship text NOT NULL, -- mother, father, legal_guardian
  scopes text[] NOT NULL DEFAULT ARRAY[]::text[], -- academic, finance, leave, consent, ptm, emergency
  starts_at date NOT NULL DEFAULT CURRENT_DATE,
  ends_at date,
  revoked_at timestamptz,
  verified_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  evidence_object_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (ends_at IS NULL OR ends_at >= starts_at),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, guardian_id) REFERENCES public.guardians(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_gsl_guardian_active ON public.guardian_student_links (guardian_id, student_id, school_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_gsl_student_active ON public.guardian_student_links (student_id, guardian_id, school_id) WHERE revoked_at IS NULL;

-- Prevent overlapping active identical guardian-student links
ALTER TABLE public.guardian_student_links
  ADD CONSTRAINT excl_gsl_no_overlap
  EXCLUDE USING gist (
    school_id WITH =,
    guardian_id WITH =,
    student_id WITH =,
    daterange(starts_at, COALESCE(ends_at, 'infinity'::date), '[]') WITH &&
  ) WHERE (revoked_at IS NULL);

CREATE TABLE public.enrolments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  student_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  section_id uuid NOT NULL,
  roll_no integer CHECK (roll_no IS NULL OR roll_no > 0),
  effective_from date NOT NULL,
  effective_to date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'promoted', 'retained', 'withdrawn', 'transferred')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT
);

-- No overlapping active placements for the same student in a school
ALTER TABLE public.enrolments
  ADD CONSTRAINT excl_enrolment_no_overlap
  EXCLUDE USING gist (
    school_id WITH =,
    student_id WITH =,
    daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&
  ) WHERE (status = 'active');

CREATE UNIQUE INDEX uq_active_section_roll
  ON public.enrolments (school_id, academic_year_id, section_id, roll_no)
  WHERE status = 'active' AND roll_no IS NOT NULL;

-- ─── Admissions ─────────────────────────────────────────────────────────────
CREATE TABLE public.seat_quotas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  class_id uuid NOT NULL,
  total_seats integer NOT NULL CHECK (total_seats >= 0),
  reserved_seats integer NOT NULL DEFAULT 0 CHECK (reserved_seats >= 0 AND reserved_seats <= total_seats),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, academic_year_id, class_id),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  reference_code text NOT NULL, -- opaque non-sequential reference
  academic_year_id uuid NOT NULL,
  target_class_id uuid NOT NULL,
  applicant_name text NOT NULL,
  applicant_dob date,
  guardian_name text,
  contact_phone text NOT NULL,
  contact_email text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'under_review', 'correction_requested', 'offered', 'waitlisted', 'accepted', 'payment_pending', 'enrolled', 'expired', 'declined')),
  enrolled_student_id uuid UNIQUE,
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, reference_code),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, target_class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, enrolled_student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);

-- ─── Migration Staging (VIDYAOne / Neon) ────────────────────────────────────
CREATE TABLE public.migration_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('vidyaone_csv', 'neon_export', 'manual_csv')),
  checksum_sha256 text NOT NULL,
  status text NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'dry_run_complete', 'committed', 'failed', 'rolled_back')),
  total_rows integer NOT NULL DEFAULT 0,
  created_count integer NOT NULL DEFAULT 0,
  matched_count integer NOT NULL DEFAULT 0,
  unresolved_count integer NOT NULL DEFAULT 0,
  rejected_count integer NOT NULL DEFAULT 0,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz,
  CHECK (total_rows = 0 OR total_rows = created_count + matched_count + unresolved_count + rejected_count)
);

CREATE TABLE public.migration_staging_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  batch_id uuid NOT NULL REFERENCES public.migration_batches(id) ON DELETE RESTRICT,
  source_key text NOT NULL,
  row_hash text NOT NULL,
  raw_data jsonb NOT NULL,
  validation_status text NOT NULL CHECK (validation_status IN ('ready', 'matched', 'conflict', 'unresolved', 'rejected', 'imported')),
  reason text,
  UNIQUE (batch_id, source_key)
);

-- ─── Guardian Scope Helper ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app_private.has_guardian_scope(p_school_id uuid, p_student_id uuid, p_scope text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.guardian_student_links gsl
    JOIN public.guardians g ON g.id = gsl.guardian_id AND g.school_id = gsl.school_id
    JOIN public.profiles p ON p.id = g.profile_id
    WHERE p.auth_user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND g.verification_status = 'verified'
      AND gsl.school_id = p_school_id
      AND gsl.student_id = p_student_id
      AND gsl.revoked_at IS NULL
      AND gsl.starts_at <= (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (gsl.ends_at IS NULL OR gsl.ends_at >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
      AND p_scope = ANY(gsl.scopes)
  );
$$;

REVOKE ALL ON FUNCTION app_private.has_guardian_scope(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.has_guardian_scope(uuid, uuid, text) TO authenticated, service_role;

-- ─── RLS Policies (Default-Deny) ────────────────────────────────────────────
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_student_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seat_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_staging_rows ENABLE ROW LEVEL SECURITY;

-- Students: self, verified linked guardian, or staff with registry capability
CREATE POLICY "students_select_scoped" ON public.students
  FOR SELECT TO authenticated
  USING (
    profile_id = app_private.current_profile_id()
    OR app_private.has_guardian_scope(school_id, id, 'academic')
    OR app_private.has_guardian_scope(school_id, id, 'finance')
    OR app_private.has_capability(school_id, 'records.read_all')
    OR app_private.has_capability(school_id, 'records.write_registry')
  );

CREATE POLICY "guardians_select_self_or_registrar" ON public.guardians
  FOR SELECT TO authenticated
  USING (
    profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'records.write_registry')
  );

CREATE POLICY "gsl_select_scoped" ON public.guardian_student_links
  FOR SELECT TO authenticated
  USING (
    guardian_id IN (SELECT id FROM public.guardians WHERE profile_id = app_private.current_profile_id())
    OR app_private.has_capability(school_id, 'records.write_registry')
  );

CREATE POLICY "enrolments_select_scoped" ON public.enrolments
  FOR SELECT TO authenticated
  USING (
    student_id IN (SELECT id FROM public.students WHERE profile_id = app_private.current_profile_id())
    OR app_private.has_guardian_scope(school_id, student_id, 'academic')
    OR app_private.has_capability(school_id, 'records.read_all')
    OR app_private.has_capability(school_id, 'records.write_registry')
  );

CREATE POLICY "applications_select_admissions" ON public.applications
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'admission.review'));

CREATE POLICY "migration_batches_select_admin" ON public.migration_batches
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'records.write_registry'));

CREATE POLICY "migration_rows_select_admin" ON public.migration_staging_rows
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'records.write_registry'));
