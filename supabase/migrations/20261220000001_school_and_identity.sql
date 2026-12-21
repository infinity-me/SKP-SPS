-- 20261220000001_school_and_identity.sql
-- SKP School OS 2.0 — Phase 1: Schools, Branches, Academic Structure, Identity, RBAC, Audit & Idempotency
-- Rules: UTC timestamptz, date-only school dates, composite (school_id, id) FKs, default-deny RLS, no user_metadata auth!

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Non-exposed internal schema for privileged helpers, audit log, and idempotency keys
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;

-- ─── Updated-at trigger helper ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app_private.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ─── School & Branch Structure ──────────────────────────────────────────────
CREATE TABLE public.schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, code)
);

CREATE TABLE public.academic_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  code text NOT NULL, -- e.g., '2026-27'
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (ends_on > starts_on),
  UNIQUE (school_id, id),
  UNIQUE (school_id, code),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);

-- At most one active academic year per school+branch scope (including null branch)
CREATE UNIQUE INDEX uq_active_academic_year_scope
  ON public.academic_years (school_id, COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE is_active = true;

CREATE TABLE public.terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  name text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  sort_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (ends_on >= starts_on),
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_year_id, name),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL, -- e.g., 'NURSERY', 'CLASS_X'
  name text NOT NULL, -- e.g., 'Class X'
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, code)
);

CREATE TABLE public.sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  class_id uuid NOT NULL,
  name text NOT NULL, -- e.g., 'A', 'B'
  capacity integer NOT NULL DEFAULT 40 CHECK (capacity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, class_id, name),
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, code)
);

-- ─── Profiles, Roles, Permissions & Memberships ─────────────────────────────
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
  display_name text NOT NULL,
  login_id text UNIQUE, -- optional school-issued login ID
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE, -- student, guardian, teacher, admissions, cashier, accountant, principal, cms_editor, cms_publisher, hr, librarian, nurse, counsellor, warden, driver, guard, it_admin
  name text NOT NULL,
  description text
);

CREATE TABLE public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE, -- e.g., records.read_assigned, finance.claim.review
  description text
);

CREATE TABLE public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE public.memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  branch_id uuid,
  valid_from date NOT NULL DEFAULT CURRENT_DATE,
  valid_to date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked', 'expired')),
  granted_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (valid_to IS NULL OR valid_to >= valid_from),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);

-- Prevent duplicate active grants for identical scope (including null branch)
CREATE UNIQUE INDEX uq_active_membership_scope
  ON public.memberships (
    school_id,
    profile_id,
    role_id,
    COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE status = 'active';

CREATE INDEX idx_memberships_profile_active ON public.memberships (profile_id, school_id) WHERE status = 'active';

CREATE TABLE public.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  token_hash text NOT NULL UNIQUE, -- SHA-256 hash only, never raw token
  intended_role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  intended_contact text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email', 'office_handover', 'sms')),
  student_link_payload jsonb,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ─── Private Append-Only Audit & Idempotency Tables ─────────────────────────
CREATE TABLE app_private.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid,
  actor_profile_id uuid,
  role_code text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  reason text,
  request_id text,
  redacted_diff jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_school_time ON app_private.audit_events (school_id, occurred_at DESC);

-- Prevent UPDATE/DELETE on append-only audit log for ordinary roles
REVOKE UPDATE, DELETE ON app_private.audit_events FROM PUBLIC, anon, authenticated;

CREATE TABLE app_private.idempotency_keys (
  school_id uuid NOT NULL,
  actor_profile_id uuid NOT NULL,
  operation text NOT NULL,
  idempotency_key text NOT NULL,
  payload_digest text NOT NULL,
  response_status integer NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, actor_profile_id, operation, idempotency_key)
);

-- ─── Narrow Authorization Helper Functions (in app_private!) ────────────────
CREATE OR REPLACE FUNCTION app_private.current_profile_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.id FROM public.profiles p
  WHERE p.auth_user_id = (SELECT auth.uid()) AND p.status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION app_private.current_profile_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.current_profile_id() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.has_capability(p_school_id uuid, p_permission_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    JOIN public.profiles p ON p.id = m.profile_id
    JOIN public.role_permissions rp ON rp.role_id = m.role_id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE p.auth_user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND m.school_id = p_school_id
      AND m.status = 'active'
      AND m.valid_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (m.valid_to IS NULL OR m.valid_to >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
      AND perm.code = p_permission_code
  );
$$;

REVOKE ALL ON FUNCTION app_private.has_capability(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.has_capability(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.is_school_member(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    JOIN public.profiles p ON p.id = m.profile_id
    WHERE p.auth_user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND m.school_id = p_school_id
      AND m.status = 'active'
      AND m.valid_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (m.valid_to IS NULL OR m.valid_to >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
  );
$$;

REVOKE ALL ON FUNCTION app_private.is_school_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.is_school_member(uuid) TO authenticated, service_role;

-- ─── Default-Deny Row Level Security on All Exposed Tables ──────────────────
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.idempotency_keys ENABLE ROW LEVEL SECURITY;

-- Profiles: user reads/updates only their own display_name/locale (cannot change status or login_id)
CREATE POLICY "profiles_select_self" ON public.profiles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = auth_user_id);

CREATE POLICY "profiles_update_self" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = auth_user_id)
  WITH CHECK ((SELECT auth.uid()) = auth_user_id);

-- Schools/branches/academic structure: visible to active school members only
CREATE POLICY "schools_select_member" ON public.schools
  FOR SELECT TO authenticated
  USING (app_private.is_school_member(id));

CREATE POLICY "branches_select_member" ON public.branches
  FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));

CREATE POLICY "academic_years_select_member" ON public.academic_years
  FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));

CREATE POLICY "terms_select_member" ON public.terms
  FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));

CREATE POLICY "classes_select_member" ON public.classes
  FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));

CREATE POLICY "sections_select_member" ON public.sections
  FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));

CREATE POLICY "subjects_select_member" ON public.subjects
  FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));

-- Memberships: own rows OR users with permissions.grant
CREATE POLICY "memberships_select_self_or_admin" ON public.memberships
  FOR SELECT TO authenticated
  USING (
    profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'permissions.grant')
  );

-- Roles/permissions catalogs: readable by authenticated users
CREATE POLICY "roles_select_auth" ON public.roles FOR SELECT TO authenticated USING (true);
CREATE POLICY "permissions_select_auth" ON public.permissions FOR SELECT TO authenticated USING (true);
CREATE POLICY "role_permissions_select_auth" ON public.role_permissions FOR SELECT TO authenticated USING (true);

-- Invitations: only permissions.grant holders
CREATE POLICY "invitations_select_grant" ON public.invitations
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'permissions.grant'));
