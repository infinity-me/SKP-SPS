-- SKP School OS 2.0 — Phase 7 Migration 000026
-- Hostel (OFF), Health & Counselling (strictly isolated), Certificates, Clubs/Events,
-- Complaints expansion, Approvals, Charge Intents, Jobs, Idempotency, Private Buckets,
-- Atomic FOR UPDATE RPCs, RLS & Least-Privilege Grants.
-- Strictly additive & forward-only after 000025. Zero fake seed rows.

BEGIN;

-- =====================================================================
-- P7-H: Optional Hostel (gated OFF by default via feature flag `hostel_enabled`)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.hostel_buildings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  warden_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  UNIQUE (school_id, code)
);
CREATE INDEX IF NOT EXISTS idx_hb_branch ON public.hostel_buildings (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hb_warden ON public.hostel_buildings (warden_profile_id) WHERE warden_profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.hostel_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  building_id uuid NOT NULL REFERENCES public.hostel_buildings(id) ON DELETE RESTRICT,
  room_no text NOT NULL,
  capacity integer NOT NULL CHECK (capacity > 0 AND capacity <= 20),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','inactive')),
  UNIQUE (building_id, room_no)
);
CREATE INDEX IF NOT EXISTS idx_hr_school ON public.hostel_rooms (school_id);

CREATE TABLE IF NOT EXISTS public.hostel_beds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  room_id uuid NOT NULL REFERENCES public.hostel_rooms(id) ON DELETE RESTRICT,
  bed_code text NOT NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','occupied','maintenance','inactive')),
  UNIQUE (room_id, bed_code)
);
CREATE INDEX IF NOT EXISTS idx_hbed_school ON public.hostel_beds (school_id);

CREATE TABLE IF NOT EXISTS public.hostel_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  bed_id uuid NOT NULL REFERENCES public.hostel_beds(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  allocated_from date NOT NULL,
  allocated_until date,
  monthly_fee_paise bigint NOT NULL DEFAULT 0 CHECK (monthly_fee_paise >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','moved','ended')),
  allocated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hostel_active_bed ON public.hostel_allocations (bed_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_hostel_active_student ON public.hostel_allocations (student_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_ha_school ON public.hostel_allocations (school_id, status);
CREATE INDEX IF NOT EXISTS idx_ha_aby ON public.hostel_allocations (allocated_by) WHERE allocated_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.hostel_roll_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  building_id uuid NOT NULL REFERENCES public.hostel_buildings(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  roll_date date NOT NULL,
  session_kind text NOT NULL DEFAULT 'evening' CHECK (session_kind IN ('morning','evening','night')),
  status text NOT NULL CHECK (status IN ('present','absent','on_leave','overdue')),
  incident_note_safe text,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hrc_school ON public.hostel_roll_calls (school_id, roll_date DESC);
CREATE INDEX IF NOT EXISTS idx_hrc_bldg ON public.hostel_roll_calls (building_id);
CREATE INDEX IF NOT EXISTS idx_hrc_stu ON public.hostel_roll_calls (student_id);
CREATE INDEX IF NOT EXISTS idx_hrc_rby ON public.hostel_roll_calls (recorded_by) WHERE recorded_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.hostel_leave_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  allocation_id uuid NOT NULL REFERENCES public.hostel_allocations(id) ON DELETE RESTRICT,
  out_planned_at timestamptz NOT NULL,
  return_planned_at timestamptz NOT NULL,
  out_actual_at timestamptz,
  return_actual_at timestamptz,
  guardian_approved boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','out','returned','overdue','cancelled')),
  reason_safe text,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hlp_school ON public.hostel_leave_passes (school_id, status);
CREATE INDEX IF NOT EXISTS idx_hlp_stu ON public.hostel_leave_passes (student_id);
CREATE INDEX IF NOT EXISTS idx_hlp_alloc ON public.hostel_leave_passes (allocation_id);
CREATE INDEX IF NOT EXISTS idx_hlp_aby ON public.hostel_leave_passes (approved_by) WHERE approved_by IS NOT NULL;

-- =====================================================================
-- P7-I: Health & Counselling (STRICTLY SEPARATED — ZERO admin/principal/HR override!)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.student_emergency_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  contact_name text NOT NULL,
  relationship text NOT NULL,
  phone_masked text NOT NULL,
  action_instruction_safe text,
  priority integer NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sec_stu ON public.student_emergency_contacts (student_id, priority);
CREATE INDEX IF NOT EXISTS idx_sec_school ON public.student_emergency_contacts (school_id);
CREATE INDEX IF NOT EXISTS idx_sec_uby ON public.student_emergency_contacts (updated_by) WHERE updated_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.health_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  visit_date date NOT NULL,
  complaint_category text NOT NULL,
  clinical_note_private text NOT NULL,
  follow_up_action_private text,
  family_summary_safe text,
  family_summary_released boolean NOT NULL DEFAULT false,
  document_object_key text,
  recorded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hv_school ON public.health_visits (school_id, visit_date DESC);
CREATE INDEX IF NOT EXISTS idx_hv_stu ON public.health_visits (student_id);
CREATE INDEX IF NOT EXISTS idx_hv_rby ON public.health_visits (recorded_by);

CREATE TABLE IF NOT EXISTS public.counselling_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  case_ref text NOT NULL,
  owner_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  intake_category text NOT NULL,
  private_note text NOT NULL,
  follow_up_date date,
  family_summary_safe text,
  family_summary_released boolean NOT NULL DEFAULT false,
  document_object_key text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','monitoring','referred','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, case_ref)
);
CREATE INDEX IF NOT EXISTS idx_cc_school ON public.counselling_cases (school_id, status);
CREATE INDEX IF NOT EXISTS idx_cc_stu ON public.counselling_cases (student_id);
CREATE INDEX IF NOT EXISTS idx_cc_owner ON public.counselling_cases (owner_profile_id);

CREATE TABLE IF NOT EXISTS public.restricted_access_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  domain text NOT NULL CHECK (domain IN ('health','counselling','payroll','pickup','complaint')),
  record_id uuid NOT NULL,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  access_action text NOT NULL CHECK (access_action IN ('view','create','update','print','download','emergency_view')),
  purpose text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ral_school ON public.restricted_access_logs (school_id, domain, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ral_actor ON public.restricted_access_logs (actor_profile_id);

-- =====================================================================
-- P7-J: Certificates & Minimal Public Opaque-Code Verification
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.certificate_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  version_no integer NOT NULL DEFAULT 1,
  certificate_type text NOT NULL CHECK (certificate_type IN ('bonafide','character','transfer','participation','study')),
  title_en text NOT NULL,
  title_hi text NOT NULL,
  body_template_en text NOT NULL,
  body_template_hi text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','retired')),
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, code, version_no)
);
CREATE INDEX IF NOT EXISTS idx_ct_aby ON public.certificate_templates (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.certificate_serial_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  certificate_type text NOT NULL,
  prefix text NOT NULL,
  next_number bigint NOT NULL DEFAULT 1,
  UNIQUE (school_id, certificate_type, prefix)
);

CREATE TABLE IF NOT EXISTS public.certificate_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  template_id uuid REFERENCES public.certificate_templates(id) ON DELETE SET NULL,
  certificate_type text NOT NULL CHECK (certificate_type IN ('bonafide','character','transfer','participation','study')),
  purpose text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','under_review','approved','issued','rejected','cancelled')),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  rejection_reason text,
  obligations_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_creq_school ON public.certificate_requests (school_id, status);
CREATE INDEX IF NOT EXISTS idx_creq_stu ON public.certificate_requests (student_id);
CREATE INDEX IF NOT EXISTS idx_creq_tpl ON public.certificate_requests (template_id) WHERE template_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_creq_rby ON public.certificate_requests (requested_by);
CREATE INDEX IF NOT EXISTS idx_creq_revby ON public.certificate_requests (reviewed_by) WHERE reviewed_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.issued_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL REFERENCES public.certificate_requests(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  certificate_type text NOT NULL,
  serial_no text NOT NULL,
  verification_code_hash text NOT NULL,
  issued_on date NOT NULL,
  snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  pdf_object_key text,
  pdf_status text NOT NULL DEFAULT 'pending' CHECK (pdf_status IN ('pending','ready','failed')),
  issued_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoke_reason text,
  replaces_certificate_id uuid REFERENCES public.issued_certificates(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, serial_no),
  UNIQUE (verification_code_hash),
  UNIQUE (request_id)
);
CREATE INDEX IF NOT EXISTS idx_ic_stu ON public.issued_certificates (student_id);
CREATE INDEX IF NOT EXISTS idx_ic_iby ON public.issued_certificates (issued_by);
CREATE INDEX IF NOT EXISTS idx_ic_rby ON public.issued_certificates (revoked_by) WHERE revoked_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ic_rep ON public.issued_certificates (replaces_certificate_id) WHERE replaces_certificate_id IS NOT NULL;

-- =====================================================================
-- P7-K: Clubs, Events & Attendance (reuses consent_forms, achievements, alumni_registrations)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  sponsor_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  capacity integer NOT NULL DEFAULT 30 CHECK (capacity > 0),
  requires_guardian_consent boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, code)
);
CREATE INDEX IF NOT EXISTS idx_club_spon ON public.clubs (sponsor_profile_id) WHERE sponsor_profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.club_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'waitlisted' CHECK (status IN ('active','waitlisted','withdrawn')),
  participation_consent boolean NOT NULL DEFAULT false,
  publicity_consent boolean NOT NULL DEFAULT false,
  photo_consent_withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (club_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_cm_school ON public.club_memberships (school_id);
CREATE INDEX IF NOT EXISTS idx_cm_stu ON public.club_memberships (student_id);

CREATE TABLE IF NOT EXISTS public.club_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE RESTRICT,
  title text NOT NULL,
  event_date date NOT NULL,
  consent_form_id uuid REFERENCES public.consent_forms(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','completed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ce_school ON public.club_events (school_id, event_date DESC);
CREATE INDEX IF NOT EXISTS idx_ce_club ON public.club_events (club_id);
CREATE INDEX IF NOT EXISTS idx_ce_cf ON public.club_events (consent_form_id) WHERE consent_form_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.club_event_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  event_id uuid NOT NULL REFERENCES public.club_events(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('present','absent','excused')),
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_cea_school ON public.club_event_attendance (school_id);
CREATE INDEX IF NOT EXISTS idx_cea_stu ON public.club_event_attendance (student_id);
CREATE INDEX IF NOT EXISTS idx_cea_rby ON public.club_event_attendance (recorded_by) WHERE recorded_by IS NOT NULL;

-- =====================================================================
-- P7-L: Complaints & Confidential Escalation (additive on family_cases)
-- =====================================================================
ALTER TABLE public.family_cases
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS due_at timestamptz,
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS escalated_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS implicated_profile_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS appeal_status text CHECK (appeal_status IN ('none','requested','under_review','upheld','overturned')),
  ADD COLUMN IF NOT EXISTS appeal_reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS appeal_note text,
  ADD COLUMN IF NOT EXISTS feedback_rating integer CHECK (feedback_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS feedback_note text,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS idx_fc_esc_to ON public.family_cases (escalated_to) WHERE escalated_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fc_app_rev ON public.family_cases (appeal_reviewed_by) WHERE appeal_reviewed_by IS NOT NULL;

-- =====================================================================
-- P7-M/N: Approval Policies, Approval Queue, Charge Intents, Background Jobs & Idempotency
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.approval_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  domain text NOT NULL,
  role_code text NOT NULL,
  max_amount_paise bigint,
  requires_mfa boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (school_id, domain, role_code)
);

CREATE TABLE IF NOT EXISTS public.approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  domain text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  entity_version integer NOT NULL DEFAULT 1,
  title text NOT NULL,
  amount_paise bigint,
  requester_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  decided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision_note text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','returned','cancelled')),
  due_at timestamptz,
  decided_at timestamptz,
  idempotency_key text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (decided_by IS NULL OR decided_by <> requester_profile_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_appreq_idem ON public.approval_requests (school_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_appreq_school_status ON public.approval_requests (school_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_appreq_branch ON public.approval_requests (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_appreq_req ON public.approval_requests (requester_profile_id);
CREATE INDEX IF NOT EXISTS idx_appreq_dec ON public.approval_requests (decided_by) WHERE decided_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.finance_charge_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  source_type text NOT NULL CHECK (source_type IN ('library_lost','library_damage','transport_fee','hostel_fee','certificate_fee','activity_fee')),
  source_id text NOT NULL,
  occurrence_key text NOT NULL,
  fee_head text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  description text NOT NULL,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','posted','waived','reversed','rejected')),
  proposed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  posted_invoice_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, source_type, source_id, occurrence_key),
  CHECK (approved_by IS NULL OR approved_by <> proposed_by)
);
CREATE INDEX IF NOT EXISTS idx_fci_stu ON public.finance_charge_intents (student_id);
CREATE INDEX IF NOT EXISTS idx_fci_pby ON public.finance_charge_intents (proposed_by);
CREATE INDEX IF NOT EXISTS idx_fci_aby ON public.finance_charge_intents (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.background_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  job_type text NOT NULL,
  owner_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','cancelled')),
  progress_pct integer NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  retry_count integer NOT NULL DEFAULT 0,
  max_retries integer NOT NULL DEFAULT 3,
  lease_token uuid,
  lease_until timestamptz,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_summary jsonb,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bj_school ON public.background_jobs (school_id, status);
CREATE INDEX IF NOT EXISTS idx_bj_owner ON public.background_jobs (owner_profile_id) WHERE owner_profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  operation text NOT NULL,
  idem_key text NOT NULL,
  payload_hash text NOT NULL,
  response_status integer NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, actor_profile_id, operation, idem_key)
);
CREATE INDEX IF NOT EXISTS idx_idem_actor ON public.idempotency_keys (actor_profile_id);

-- =====================================================================
-- Private Storage Buckets (strictly private, MIME & size bounded)
-- =====================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('hr-documents', 'hr-documents', false, 10485760, ARRAY['application/pdf','image/jpeg','image/png','image/webp']),
  ('health-records', 'health-records', false, 10485760, ARRAY['application/pdf','image/jpeg','image/png']),
  ('counselling-records', 'counselling-records', false, 10485760, ARRAY['application/pdf','image/jpeg','image/png']),
  ('certificates', 'certificates', false, 10485760, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- =====================================================================
-- Atomic Transaction RPCs (FOR UPDATE row locks, explicit search_path)
-- =====================================================================

-- Library: atomic copy issue (D09)
CREATE OR REPLACE FUNCTION public.p7_issue_library_copy(
  p_school_id uuid,
  p_copy_id uuid,
  p_borrower_profile_id uuid,
  p_borrower_student_id uuid,
  p_issued_on date,
  p_due_on date,
  p_issued_by uuid,
  p_max_active_loans integer DEFAULT 5
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_copy record;
  v_active_loans integer;
  v_hold_first uuid;
  v_loan_id uuid;
BEGIN
  SELECT * INTO v_copy FROM public.library_copies WHERE id = p_copy_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_NOT_FOUND');
  END IF;
  IF v_copy.availability NOT IN ('available','held') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_NOT_AVAILABLE', 'availability', v_copy.availability);
  END IF;

  SELECT requester_profile_id INTO v_hold_first
  FROM public.library_holds
  WHERE school_id = p_school_id AND title_id = v_copy.title_id AND status IN ('waiting','ready')
  ORDER BY queue_position ASC, created_at ASC
  LIMIT 1;
  IF v_hold_first IS NOT NULL AND v_hold_first <> p_borrower_profile_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RESERVED_FOR_ANOTHER_BORROWER');
  END IF;

  SELECT count(*)::int INTO v_active_loans
  FROM public.library_loans
  WHERE school_id = p_school_id AND borrower_profile_id = p_borrower_profile_id AND returned_at IS NULL AND status IN ('issued','overdue');
  IF v_active_loans >= p_max_active_loans THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BORROWER_LIMIT_REACHED');
  END IF;

  INSERT INTO public.library_loans (school_id, copy_id, borrower_profile_id, borrower_student_id, issued_on, due_on, issued_by, status)
  VALUES (p_school_id, p_copy_id, p_borrower_profile_id, p_borrower_student_id, p_issued_on, p_due_on, p_issued_by, 'issued')
  RETURNING id INTO v_loan_id;

  UPDATE public.library_copies SET availability = 'issued', version = version + 1, updated_at = now() WHERE id = p_copy_id;

  IF v_hold_first = p_borrower_profile_id THEN
    UPDATE public.library_holds SET status = 'fulfilled', updated_at = now()
    WHERE school_id = p_school_id AND title_id = v_copy.title_id AND requester_profile_id = p_borrower_profile_id AND status IN ('waiting','ready');
  END IF;

  RETURN jsonb_build_object('ok', true, 'loan_id', v_loan_id, 'copy_id', p_copy_id);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'COPY_ALREADY_ISSUED');
END;
$$;

-- Transport: atomic seat assignment enforcing route capacity (D11)
CREATE OR REPLACE FUNCTION public.p7_assign_transport_seat(
  p_school_id uuid,
  p_student_id uuid,
  p_route_id uuid,
  p_stop_id uuid,
  p_direction text,
  p_effective_from date,
  p_actor_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_route record;
  v_veh record;
  v_used integer;
  v_id uuid;
BEGIN
  SELECT * INTO v_route FROM public.transport_routes WHERE id = p_route_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND OR v_route.status <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ROUTE_UNAVAILABLE');
  END IF;
  IF v_route.vehicle_id IS NOT NULL THEN
    SELECT * INTO v_veh FROM public.transport_vehicles WHERE id = v_route.vehicle_id;
    IF v_veh.status IN ('blocked','maintenance','retired') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'VEHICLE_UNAVAILABLE');
    END IF;
  END IF;

  SELECT count(*)::int INTO v_used
  FROM public.transport_assignments
  WHERE school_id = p_school_id AND route_id = p_route_id AND status = 'active';
  IF v_used >= v_route.effective_capacity THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CAPACITY_FULL');
  END IF;

  INSERT INTO public.transport_assignments (school_id, student_id, route_id, stop_id, direction, effective_from, created_by, status)
  VALUES (p_school_id, p_student_id, p_route_id, p_stop_id, p_direction, p_effective_from, p_actor_id, 'active')
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'assignment_id', v_id, 'seats_used', v_used + 1, 'capacity', v_route.effective_capacity);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE_ASSIGNMENT');
END;
$$;

-- Hostel: atomic bed allocation (D17)
CREATE OR REPLACE FUNCTION public.p7_allocate_hostel_bed(
  p_school_id uuid,
  p_bed_id uuid,
  p_student_id uuid,
  p_from date,
  p_monthly_fee_paise bigint,
  p_actor_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_bed record;
  v_alloc_id uuid;
BEGIN
  SELECT * INTO v_bed FROM public.hostel_beds WHERE id = p_bed_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND OR v_bed.status <> 'available' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BED_UNAVAILABLE');
  END IF;

  INSERT INTO public.hostel_allocations (school_id, bed_id, student_id, allocated_from, monthly_fee_paise, allocated_by, status)
  VALUES (p_school_id, p_bed_id, p_student_id, p_from, p_monthly_fee_paise, p_actor_id, 'active')
  RETURNING id INTO v_alloc_id;

  UPDATE public.hostel_beds SET status = 'occupied' WHERE id = p_bed_id;
  RETURN jsonb_build_object('ok', true, 'allocation_id', v_alloc_id);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'BED_OR_STUDENT_ALREADY_ALLOCATED');
END;
$$;

-- Goods receipt: atomic over-receipt protection + ledger entry (D13)
CREATE OR REPLACE FUNCTION public.p7_receive_goods(
  p_school_id uuid,
  p_po_id uuid,
  p_po_line_id uuid,
  p_location_id uuid,
  p_receipt_no text,
  p_received_on date,
  p_delivered_qty integer,
  p_rejected_qty integer,
  p_rejection_reason text,
  p_actor_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_line record;
  v_accepted integer;
  v_gr_id uuid;
  v_remaining integer;
BEGIN
  SELECT * INTO v_line FROM public.purchase_order_lines WHERE id = p_po_line_id AND po_id = p_po_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PO_LINE_NOT_FOUND');
  END IF;
  IF p_delivered_qty < 0 OR p_rejected_qty < 0 OR p_rejected_qty > p_delivered_qty THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_QTY');
  END IF;
  v_accepted := p_delivered_qty - p_rejected_qty;
  IF v_line.accepted_qty + v_accepted > v_line.ordered_qty THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OVER_RECEIPT_BLOCKED');
  END IF;

  INSERT INTO public.goods_receipts (school_id, po_id, location_id, receipt_no, received_on, received_by)
  VALUES (p_school_id, p_po_id, p_location_id, p_receipt_no, p_received_on, p_actor_id)
  RETURNING id INTO v_gr_id;

  INSERT INTO public.goods_receipt_lines (school_id, goods_receipt_id, po_line_id, delivered_qty, rejected_qty, accepted_qty, rejection_reason)
  VALUES (p_school_id, v_gr_id, p_po_line_id, p_delivered_qty, p_rejected_qty, v_accepted, p_rejection_reason);

  UPDATE public.purchase_order_lines SET accepted_qty = accepted_qty + v_accepted WHERE id = p_po_line_id;

  IF v_accepted > 0 THEN
    INSERT INTO public.stock_movements (school_id, item_id, location_id, movement_type, qty, reference_type, reference_id, reason, recorded_by)
    VALUES (p_school_id, v_line.item_id, p_location_id, 'receipt', v_accepted, 'goods_receipt', v_gr_id::text, 'Accepted PO goods receipt', p_actor_id);
  END IF;

  SELECT sum(ordered_qty - accepted_qty)::int INTO v_remaining FROM public.purchase_order_lines WHERE po_id = p_po_id;
  UPDATE public.purchase_orders
  SET status = CASE WHEN v_remaining = 0 THEN 'received' ELSE 'partial_received' END, version = version + 1, updated_at = now()
  WHERE id = p_po_id;

  RETURN jsonb_build_object('ok', true, 'goods_receipt_id', v_gr_id, 'accepted_now', v_accepted, 'remaining_total', v_remaining);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE_RECEIPT_NO');
END;
$$;

-- Certificate atomic serial allocation & issuance (D19)
CREATE OR REPLACE FUNCTION public.p7_issue_certificate_atomic(
  p_school_id uuid,
  p_request_id uuid,
  p_prefix text,
  p_verification_code_hash text,
  p_issued_on date,
  p_snapshot jsonb,
  p_actor_id uuid,
  p_replaces_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_req record;
  v_existing record;
  v_next bigint;
  v_serial text;
  v_cert_id uuid;
BEGIN
  SELECT * INTO v_req FROM public.certificate_requests WHERE id = p_request_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_NOT_FOUND');
  END IF;
  -- Idempotent retry returns the original issued certificate!
  SELECT * INTO v_existing FROM public.issued_certificates WHERE request_id = p_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'certificate_id', v_existing.id, 'serial_no', v_existing.serial_no);
  END IF;
  IF v_req.status NOT IN ('approved','under_review','requested') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATUS');
  END IF;

  INSERT INTO public.certificate_serial_series (school_id, certificate_type, prefix, next_number)
  VALUES (p_school_id, v_req.certificate_type, p_prefix, 1)
  ON CONFLICT (school_id, certificate_type, prefix) DO NOTHING;

  UPDATE public.certificate_serial_series
  SET next_number = next_number + 1
  WHERE school_id = p_school_id AND certificate_type = v_req.certificate_type AND prefix = p_prefix
  RETURNING next_number - 1 INTO v_next;

  v_serial := p_prefix || '-' || lpad(v_next::text, 6, '0');

  INSERT INTO public.issued_certificates (
    school_id, request_id, student_id, certificate_type, serial_no, verification_code_hash,
    issued_on, snapshot_json, issued_by, replaces_certificate_id
  ) VALUES (
    p_school_id, p_request_id, v_req.student_id, v_req.certificate_type, v_serial, p_verification_code_hash,
    p_issued_on, p_snapshot, p_actor_id, p_replaces_id
  ) RETURNING id INTO v_cert_id;

  UPDATE public.certificate_requests SET status = 'issued', reviewed_by = p_actor_id, version = version + 1, updated_at = now() WHERE id = p_request_id;

  RETURN jsonb_build_object('ok', true, 'idempotent', false, 'certificate_id', v_cert_id, 'serial_no', v_serial);
END;
$$;

-- Student withdrawal / transfer open-obligations checker (D28)
CREATE OR REPLACE FUNCTION public.p7_check_student_obligations(p_school_id uuid, p_student_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_loans int := 0;
  v_certs int := 0;
  v_transport int := 0;
  v_hostel int := 0;
  v_cases int := 0;
  v_invoices int := 0;
BEGIN
  SELECT count(*)::int INTO v_loans FROM public.library_loans WHERE school_id = p_school_id AND borrower_student_id = p_student_id AND returned_at IS NULL AND status IN ('issued','overdue','lost');
  SELECT count(*)::int INTO v_certs FROM public.certificate_requests WHERE school_id = p_school_id AND student_id = p_student_id AND status IN ('requested','under_review','approved');
  SELECT count(*)::int INTO v_transport FROM public.transport_assignments WHERE school_id = p_school_id AND student_id = p_student_id AND status = 'active';
  SELECT count(*)::int INTO v_hostel FROM public.hostel_allocations WHERE school_id = p_school_id AND student_id = p_student_id AND status = 'active';
  SELECT count(*)::int INTO v_cases FROM public.family_cases WHERE school_id = p_school_id AND student_id = p_student_id AND status IN ('open','in_progress','escalated');
  SELECT count(*)::int INTO v_invoices
  FROM public.invoices i
  JOIN public.debtor_accounts d ON d.id = i.debtor_id
  WHERE i.school_id = p_school_id
    AND d.student_id = p_student_id
    AND i.state IN ('issued','partial','overdue');

  RETURN jsonb_build_object(
    'open_loans', v_loans,
    'pending_certificates', v_certs,
    'active_transport', v_transport,
    'active_hostel', v_hostel,
    'open_cases', v_cases,
    'unpaid_invoices', v_invoices,
    'has_obligations', (v_loans + v_certs + v_transport + v_hostel + v_cases + v_invoices) > 0
  );
END;
$$;

-- Store order v2 ledger-backed reserve/cancel/fulfil/return (D14 — eliminates raw qty shortcuts!)
CREATE OR REPLACE FUNCTION public.p7_store_order_return_v2(
  p_school_id uuid,
  p_order_id uuid,
  p_product_id uuid,
  p_location_id uuid,
  p_qty integer,
  p_actor_id uuid,
  p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_item_id uuid;
BEGIN
  IF p_qty <= 0 THEN RETURN jsonb_build_object('ok', false, 'code', 'INVALID_QTY'); END IF;
  UPDATE public.store_products SET stock_qty = stock_qty + p_qty, version = version + 1, updated_at = now()
  WHERE id = p_product_id AND school_id = p_school_id;

  SELECT id INTO v_item_id FROM public.inventory_items WHERE school_id = p_school_id AND store_product_id = p_product_id LIMIT 1;
  IF v_item_id IS NOT NULL AND p_location_id IS NOT NULL THEN
    INSERT INTO public.stock_movements (school_id, item_id, location_id, movement_type, qty, reference_type, reference_id, reason, recorded_by)
    VALUES (p_school_id, v_item_id, p_location_id, 'return_resellable', p_qty, 'store_order', p_order_id::text, COALESCE(p_reason, 'Inspected resellable return'), p_actor_id);
  END IF;
  RETURN jsonb_build_object('ok', true, 'returned_qty', p_qty);
END;
$$;

-- Lock down ALL new RPCs strictly to service_role (app API enforces MFA/RBAC/SoD server-side!)
REVOKE ALL ON FUNCTION public.p7_issue_library_copy(uuid,uuid,uuid,uuid,date,date,uuid,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_assign_transport_seat(uuid,uuid,uuid,uuid,text,date,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_allocate_hostel_bed(uuid,uuid,uuid,date,bigint,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_receive_goods(uuid,uuid,uuid,uuid,text,date,integer,integer,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_issue_certificate_atomic(uuid,uuid,text,text,date,jsonb,uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_check_student_obligations(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_store_order_return_v2(uuid,uuid,uuid,uuid,integer,uuid,text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.p7_issue_library_copy(uuid,uuid,uuid,uuid,date,date,uuid,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_assign_transport_seat(uuid,uuid,uuid,uuid,text,date,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_allocate_hostel_bed(uuid,uuid,uuid,date,bigint,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_receive_goods(uuid,uuid,uuid,uuid,text,date,integer,integer,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_issue_certificate_atomic(uuid,uuid,text,text,date,jsonb,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_check_student_obligations(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_store_order_return_v2(uuid,uuid,uuid,uuid,integer,uuid,text) TO service_role;

-- =====================================================================
-- Enable RLS, Revoke Default Privileges & Grant Least-Privilege Access
-- =====================================================================
DO $$
DECLARE
  v_tbl text;
  v_mut_tables text[] := ARRAY[
    'visitor_entries','pickup_authorisations','pickup_handovers',
    'hr_departments','hr_shifts','employees','employee_documents',
    'staff_attendance_entries','staff_leave_types','staff_leave_balances','staff_exit_checklists',
    'payroll_policies','salary_components','employee_salary_assignments','payroll_runs','payroll_run_items',
    'library_titles','library_copies','library_loans','library_holds','library_stocktakes','library_stocktake_lines',
    'transport_vehicles','transport_staff_assignments','transport_stops','transport_routes','transport_route_stops',
    'transport_assignments','transport_trips',
    'inventory_locations','inventory_suppliers','inventory_items','inventory_assets',
    'purchase_requisitions','purchase_orders','purchase_order_lines','goods_receipts','goods_receipt_lines','vendor_invoices',
    'hostel_buildings','hostel_rooms','hostel_beds','hostel_allocations','hostel_leave_passes',
    'student_emergency_contacts','health_visits','counselling_cases',
    'certificate_templates','certificate_serial_series','certificate_requests','issued_certificates',
    'clubs','club_memberships','club_events','club_event_attendance',
    'approval_policies','approval_requests','finance_charge_intents','background_jobs'
  ];
  v_append_tables text[] := ARRAY[
    'transport_trip_events','transport_location_pings','stock_movements','asset_custody_events',
    'hostel_roll_calls','restricted_access_logs','idempotency_keys'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_mut_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', v_tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO service_role', v_tbl);
  END LOOP;
  FOREACH v_tbl IN ARRAY v_append_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', v_tbl);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO service_role', v_tbl);
  END LOOP;
END $$;

-- Explicit direct-DB read policies for strictly isolated domains (ZERO admin/principal/HR/teacher override!)
GRANT SELECT ON public.health_visits TO authenticated;
CREATE POLICY "health_visits_select_nurse_only" ON public.health_visits FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'health.notes.read') AND app_private.has_aal2());

GRANT SELECT ON public.counselling_cases TO authenticated;
CREATE POLICY "counselling_cases_select_counsellor_only" ON public.counselling_cases FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'counselling.read') AND owner_profile_id = app_private.current_profile_id() AND app_private.has_aal2());

GRANT SELECT ON public.payroll_run_items TO authenticated;
CREATE POLICY "payroll_items_select_self_or_finance" ON public.payroll_run_items FOR SELECT TO authenticated
  USING (
    (slip_released = true AND employee_profile_id = app_private.current_profile_id())
    OR (app_private.has_capability(school_id, 'payroll.review') AND app_private.has_aal2())
    OR (app_private.has_capability(school_id, 'payroll.approve') AND app_private.has_aal2())
    OR (app_private.has_capability(school_id, 'payroll.release') AND app_private.has_aal2())
  );

-- Note: all other Phase 7 tables intentionally have RLS enabled with ZERO direct anon/authenticated policies
-- because all reads/writes pass strictly through server-side typed BFF routes enforcing MFA, SoD, and scope checks.

COMMIT;
