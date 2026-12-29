-- SKP School OS 2.0 — Phase 7 Migration 000025
-- Department Tables (P7-B Front Office/Gate, P7-C HR, P7-D Payroll, P7-E Library, P7-F Transport, P7-G Inventory/Purchasing/Assets)
-- Strictly additive & forward-only after 000024. Zero destructive DROP statements. Zero fake seed rows.

BEGIN;

-- =====================================================================
-- P7-B: Front Office, Visitors, Badges & Gate Pickup Verification
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.visitor_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  enquiry_id uuid REFERENCES public.enquiries(id) ON DELETE SET NULL,
  visit_booking_id uuid REFERENCES public.visit_bookings(id) ON DELETE SET NULL,
  badge_code text,
  visitor_name text NOT NULL,
  contact_phone_masked text,
  purpose text NOT NULL,
  entry_kind text NOT NULL DEFAULT 'walk_in' CHECK (entry_kind IN ('appointment','walk_in','vendor','official')),
  id_evidence_type text,
  id_evidence_ref_masked text,
  host_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  host_location text,
  host_decision text NOT NULL DEFAULT 'pending' CHECK (host_decision IN ('pending','approved','denied')),
  host_decided_at timestamptz,
  status text NOT NULL DEFAULT 'expected' CHECK (status IN ('expected','awaiting_host','checked_in','checked_out','denied','cancelled','no_show')),
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  checked_in_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  checked_out_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  badge_expires_at timestamptz,
  notes_safe text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_visitor_active_badge
  ON public.visitor_entries (school_id, badge_code)
  WHERE badge_code IS NOT NULL AND status IN ('checked_in','awaiting_host');
CREATE INDEX IF NOT EXISTS idx_visitor_school_status ON public.visitor_entries (school_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_branch ON public.visitor_entries (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_visitor_enquiry ON public.visitor_entries (enquiry_id) WHERE enquiry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_visitor_booking ON public.visitor_entries (visit_booking_id) WHERE visit_booking_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_visitor_host ON public.visitor_entries (host_profile_id) WHERE host_profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_visitor_ci_by ON public.visitor_entries (checked_in_by) WHERE checked_in_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_visitor_co_by ON public.visitor_entries (checked_out_by) WHERE checked_out_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.pickup_authorisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  guardian_id uuid REFERENCES public.guardians(id) ON DELETE SET NULL,
  collector_name text NOT NULL,
  relationship text NOT NULL,
  contact_phone_masked text,
  id_evidence_type text NOT NULL,
  id_evidence_ref_masked text,
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  is_restricted boolean NOT NULL DEFAULT false,
  restriction_instruction_safe text,
  requires_second_review boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked','expired')),
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_reason text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until > valid_from)
);
CREATE INDEX IF NOT EXISTS idx_pickup_auth_stu ON public.pickup_authorisations (student_id, status);
CREATE INDEX IF NOT EXISTS idx_pickup_auth_school ON public.pickup_authorisations (school_id, status);
CREATE INDEX IF NOT EXISTS idx_pickup_auth_guard ON public.pickup_authorisations (guardian_id) WHERE guardian_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pickup_auth_app ON public.pickup_authorisations (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pickup_auth_rev ON public.pickup_authorisations (revoked_by) WHERE revoked_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.pickup_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  authorisation_id uuid REFERENCES public.pickup_authorisations(id) ON DELETE SET NULL,
  handover_date date NOT NULL,
  collector_name text NOT NULL,
  verification_method text NOT NULL,
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held','completed','denied','cancelled')),
  hold_reason text,
  conflict_flags text[] NOT NULL DEFAULT '{}',
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_note text,
  completed_at timestamptz,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pickup_handover_completed_day
  ON public.pickup_handovers (school_id, student_id, handover_date)
  WHERE status = 'completed';
CREATE UNIQUE INDEX IF NOT EXISTS uq_pickup_handover_idem
  ON public.pickup_handovers (school_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pickup_ho_stu ON public.pickup_handovers (student_id, handover_date DESC);
CREATE INDEX IF NOT EXISTS idx_pickup_ho_auth ON public.pickup_handovers (authorisation_id) WHERE authorisation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pickup_ho_vby ON public.pickup_handovers (verified_by) WHERE verified_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pickup_ho_rby ON public.pickup_handovers (resolved_by) WHERE resolved_by IS NOT NULL;

-- =====================================================================
-- P7-C: HR, Staffing, Shifts, Attendance, Leave & Exit Checklists
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.hr_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  head_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, code)
);
CREATE INDEX IF NOT EXISTS idx_hr_dept_branch ON public.hr_departments (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hr_dept_head ON public.hr_departments (head_profile_id) WHERE head_profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.hr_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  starts_time time NOT NULL,
  ends_time time NOT NULL,
  weekly_off_days integer[] NOT NULL DEFAULT '{0}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  employee_no text NOT NULL,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  source_application_id uuid REFERENCES public.job_applications(id) ON DELETE SET NULL,
  department_id uuid REFERENCES public.hr_departments(id) ON DELETE SET NULL,
  shift_id uuid REFERENCES public.hr_shifts(id) ON DELETE SET NULL,
  reporting_to_employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  designation text NOT NULL,
  employment_type text NOT NULL DEFAULT 'full_time' CHECK (employment_type IN ('full_time','part_time','contract','visiting')),
  joined_on date,
  exited_on date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('onboarding','active','notice_period','transferred','exited','suspended')),
  appointment_terms_safe text,
  credential_expires_on date,
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, employee_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_emp_source_app
  ON public.employees (school_id, source_application_id)
  WHERE source_application_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_emp_profile_school
  ON public.employees (school_id, profile_id)
  WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emp_profile_fk ON public.employees (profile_id) WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emp_src_app_fk ON public.employees (source_application_id) WHERE source_application_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emp_branch ON public.employees (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emp_dept ON public.employees (department_id) WHERE department_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emp_shift ON public.employees (shift_id) WHERE shift_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emp_rep ON public.employees (reporting_to_employee_id) WHERE reporting_to_employee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emp_cby ON public.employees (created_by) WHERE created_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.employee_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  doc_type text NOT NULL,
  file_name text NOT NULL,
  object_key text NOT NULL,
  mime_type text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  sha256_hex text NOT NULL,
  expires_on date,
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_emp_doc_emp ON public.employee_documents (employee_id);
CREATE INDEX IF NOT EXISTS idx_emp_doc_school ON public.employee_documents (school_id);
CREATE INDEX IF NOT EXISTS idx_emp_doc_up ON public.employee_documents (uploaded_by) WHERE uploaded_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.staff_attendance_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('present','absent','half_day','late','leave','holiday','weekly_off','missing_punch')),
  check_in_at timestamptz,
  check_out_at timestamptz,
  source_leave_id uuid REFERENCES public.teacher_leave_requests(id) ON DELETE SET NULL,
  correction_reason text,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, employee_id, work_date)
);
CREATE INDEX IF NOT EXISTS idx_staff_att_emp ON public.staff_attendance_entries (employee_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_staff_att_leave ON public.staff_attendance_entries (source_leave_id) WHERE source_leave_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_staff_att_rec ON public.staff_attendance_entries (recorded_by) WHERE recorded_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_staff_att_app ON public.staff_attendance_entries (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.staff_leave_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  is_paid boolean NOT NULL DEFAULT true,
  annual_quota_days numeric(5,2) NOT NULL DEFAULT 0 CHECK (annual_quota_days >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS public.staff_leave_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  leave_type_id uuid NOT NULL REFERENCES public.staff_leave_types(id) ON DELETE RESTRICT,
  period_year integer NOT NULL,
  allocated_days numeric(5,2) NOT NULL DEFAULT 0,
  used_days numeric(5,2) NOT NULL DEFAULT 0 CHECK (used_days >= 0),
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, employee_id, leave_type_id, period_year)
);
CREATE INDEX IF NOT EXISTS idx_slb_emp ON public.staff_leave_balances (employee_id);
CREATE INDEX IF NOT EXISTS idx_slb_type ON public.staff_leave_balances (leave_type_id);

CREATE TABLE IF NOT EXISTS public.staff_exit_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  exit_reason text NOT NULL,
  effective_on date NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed','cancelled')),
  items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  open_classes_count integer NOT NULL DEFAULT 0,
  open_loans_count integer NOT NULL DEFAULT 0,
  open_assets_count integer NOT NULL DEFAULT 0,
  open_cases_count integer NOT NULL DEFAULT 0,
  open_approvals_count integer NOT NULL DEFAULT 0,
  access_revoked_at timestamptz,
  initiated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exit_emp ON public.staff_exit_checklists (employee_id);
CREATE INDEX IF NOT EXISTS idx_exit_school ON public.staff_exit_checklists (school_id, status);
CREATE INDEX IF NOT EXISTS idx_exit_init ON public.staff_exit_checklists (initiated_by) WHERE initiated_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_exit_comp ON public.staff_exit_checklists (completed_by) WHERE completed_by IS NOT NULL;

-- =====================================================================
-- P7-D: Payroll & Payslips (Unapproved defaults; ZERO real disbursement)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.payroll_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  version_code text NOT NULL,
  attendance_cutoff_day integer NOT NULL DEFAULT 25 CHECK (attendance_cutoff_day BETWEEN 1 AND 31),
  rounding_unit_paise integer NOT NULL DEFAULT 1 CHECK (rounding_unit_paise IN (1,100)),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','superseded')),
  approved_by_hr uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by_accounts uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  notes_safe text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, version_code)
);
CREATE INDEX IF NOT EXISTS idx_pp_hr ON public.payroll_policies (approved_by_hr) WHERE approved_by_hr IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pp_acc ON public.payroll_policies (approved_by_accounts) WHERE approved_by_accounts IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.salary_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('earning','deduction')),
  default_amount_paise bigint NOT NULL DEFAULT 0 CHECK (default_amount_paise >= 0),
  effective_from date NOT NULL,
  effective_until date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  UNIQUE (school_id, code, effective_from)
);

CREATE TABLE IF NOT EXISTS public.employee_salary_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  component_id uuid NOT NULL REFERENCES public.salary_components(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  effective_from date NOT NULL,
  effective_until date,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_until IS NULL OR effective_until >= effective_from)
);
CREATE INDEX IF NOT EXISTS idx_esa_emp ON public.employee_salary_assignments (employee_id, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_esa_comp ON public.employee_salary_assignments (component_id);
CREATE INDEX IF NOT EXISTS idx_esa_app ON public.employee_salary_assignments (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_esa_school ON public.employee_salary_assignments (school_id);

CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  policy_id uuid NOT NULL REFERENCES public.payroll_policies(id) ON DELETE RESTRICT,
  period_month text NOT NULL CHECK (period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  run_kind text NOT NULL DEFAULT 'regular' CHECK (run_kind IN ('regular','supplementary','reversal')),
  revision_no integer NOT NULL DEFAULT 1,
  replaces_run_id uuid REFERENCES public.payroll_runs(id) ON DELETE RESTRICT,
  attendance_cutoff_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','approved','locked','released','returned','cancelled')),
  total_gross_paise bigint NOT NULL DEFAULT 0,
  total_deductions_paise bigint NOT NULL DEFAULT 0,
  total_net_paise bigint NOT NULL DEFAULT 0,
  prepared_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  released_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  approved_at timestamptz,
  locked_at timestamptz,
  released_at timestamptz,
  return_reason text,
  bank_export_test_only boolean NOT NULL DEFAULT true,
  bank_settled boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, period_month, run_kind, revision_no),
  CHECK (prepared_by IS NULL OR reviewed_by IS NULL OR prepared_by <> reviewed_by),
  CHECK (prepared_by IS NULL OR released_by IS NULL OR prepared_by <> released_by)
);
CREATE INDEX IF NOT EXISTS idx_pr_branch ON public.payroll_runs (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pr_policy ON public.payroll_runs (policy_id);
CREATE INDEX IF NOT EXISTS idx_pr_rep ON public.payroll_runs (replaces_run_id) WHERE replaces_run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pr_prep ON public.payroll_runs (prepared_by) WHERE prepared_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pr_rev ON public.payroll_runs (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pr_app ON public.payroll_runs (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pr_rel ON public.payroll_runs (released_by) WHERE released_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.payroll_run_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  employee_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  base_pay_paise bigint NOT NULL DEFAULT 0,
  allowance_total_paise bigint NOT NULL DEFAULT 0,
  gross_paise bigint NOT NULL DEFAULT 0,
  deduction_total_paise bigint NOT NULL DEFAULT 0,
  rounding_paise bigint NOT NULL DEFAULT 0,
  net_paise bigint NOT NULL DEFAULT 0,
  earning_lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  deduction_lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  related_item_id uuid REFERENCES public.payroll_run_items(id) ON DELETE RESTRICT,
  slip_released boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, employee_id)
);
CREATE INDEX IF NOT EXISTS idx_pri_school ON public.payroll_run_items (school_id);
CREATE INDEX IF NOT EXISTS idx_pri_emp ON public.payroll_run_items (employee_id);
CREATE INDEX IF NOT EXISTS idx_pri_prof ON public.payroll_run_items (employee_profile_id) WHERE employee_profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pri_rel ON public.payroll_run_items (related_item_id) WHERE related_item_id IS NOT NULL;

-- =====================================================================
-- P7-E: Library (Titles, Physical Copies w/ leading-zero barcodes, Loans, Holds, Stocktake)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.library_titles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  title text NOT NULL,
  authors text NOT NULL,
  edition text,
  isbn text,
  language text NOT NULL DEFAULT 'en',
  category text,
  publisher text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lib_title_school ON public.library_titles (school_id, status);

CREATE TABLE IF NOT EXISTS public.library_copies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  title_id uuid NOT NULL REFERENCES public.library_titles(id) ON DELETE RESTRICT,
  accession_no text NOT NULL,
  barcode text NOT NULL,
  shelf_location text,
  acquisition_source text,
  replacement_cost_paise bigint NOT NULL DEFAULT 0 CHECK (replacement_cost_paise >= 0),
  condition text NOT NULL DEFAULT 'good' CHECK (condition IN ('new','good','worn','damaged','lost','withdrawn')),
  availability text NOT NULL DEFAULT 'available' CHECK (availability IN ('available','issued','held','lost','damaged','withdrawn')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, accession_no),
  UNIQUE (school_id, barcode)
);
CREATE INDEX IF NOT EXISTS idx_lib_copy_title ON public.library_copies (title_id);
CREATE INDEX IF NOT EXISTS idx_lib_copy_avail ON public.library_copies (school_id, availability);

CREATE TABLE IF NOT EXISTS public.library_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  copy_id uuid NOT NULL REFERENCES public.library_copies(id) ON DELETE RESTRICT,
  borrower_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  borrower_student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  issued_on date NOT NULL,
  due_on date NOT NULL,
  returned_at timestamptz,
  renewal_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','returned','overdue','lost','recovered')),
  issued_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  returned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  charge_intent_id uuid,
  note text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lib_active_copy_loan
  ON public.library_loans (copy_id)
  WHERE status IN ('issued','overdue','lost') AND returned_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_lib_loan_school ON public.library_loans (school_id, status);
CREATE INDEX IF NOT EXISTS idx_lib_loan_borrower ON public.library_loans (borrower_profile_id, status);
CREATE INDEX IF NOT EXISTS idx_lib_loan_stu ON public.library_loans (borrower_student_id) WHERE borrower_student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lib_loan_iby ON public.library_loans (issued_by) WHERE issued_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lib_loan_rby ON public.library_loans (returned_by) WHERE returned_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.library_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  title_id uuid NOT NULL REFERENCES public.library_titles(id) ON DELETE RESTRICT,
  copy_id uuid REFERENCES public.library_copies(id) ON DELETE SET NULL,
  requester_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  requester_student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  queue_position integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','ready','fulfilled','cancelled','expired')),
  expires_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lib_hold_title ON public.library_holds (title_id, status, queue_position);
CREATE INDEX IF NOT EXISTS idx_lib_hold_school ON public.library_holds (school_id);
CREATE INDEX IF NOT EXISTS idx_lib_hold_copy ON public.library_holds (copy_id) WHERE copy_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lib_hold_req ON public.library_holds (requester_profile_id);
CREATE INDEX IF NOT EXISTS idx_lib_hold_stu ON public.library_holds (requester_student_id) WHERE requester_student_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.library_stocktakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  label text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','cancelled')),
  started_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_lib_st_school ON public.library_stocktakes (school_id);
CREATE INDEX IF NOT EXISTS idx_lib_st_sby ON public.library_stocktakes (started_by) WHERE started_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lib_st_cby ON public.library_stocktakes (completed_by) WHERE completed_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.library_stocktake_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  stocktake_id uuid NOT NULL REFERENCES public.library_stocktakes(id) ON DELETE RESTRICT,
  copy_id uuid NOT NULL REFERENCES public.library_copies(id) ON DELETE RESTRICT,
  observed_status text NOT NULL CHECK (observed_status IN ('found','missing','damaged')),
  note text,
  scanned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stocktake_id, copy_id)
);
CREATE INDEX IF NOT EXISTS idx_lib_stl_school ON public.library_stocktake_lines (school_id);
CREATE INDEX IF NOT EXISTS idx_lib_stl_copy ON public.library_stocktake_lines (copy_id);

-- =====================================================================
-- P7-F: Transport (Vehicles, Staff, Stops, Routes, Assignments, Trips, Events, Opt-In Pings)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.transport_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  vehicle_no text NOT NULL,
  label text NOT NULL,
  capacity integer NOT NULL CHECK (capacity > 0 AND capacity <= 100),
  insurance_expires_on date,
  fitness_expires_on date,
  permit_expires_on date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','blocked','retired')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, vehicle_no)
);

CREATE TABLE IF NOT EXISTS public.transport_staff_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  vehicle_id uuid NOT NULL REFERENCES public.transport_vehicles(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  duty_role text NOT NULL CHECK (duty_role IN ('driver','attendant')),
  licence_no_masked text,
  licence_expires_on date,
  valid_from date NOT NULL,
  valid_until date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tsa_veh ON public.transport_staff_assignments (vehicle_id, status);
CREATE INDEX IF NOT EXISTS idx_tsa_prof ON public.transport_staff_assignments (profile_id, status);
CREATE INDEX IF NOT EXISTS idx_tsa_school ON public.transport_staff_assignments (school_id);

CREATE TABLE IF NOT EXISTS public.transport_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  landmark text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS public.transport_routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  route_code text NOT NULL,
  version_no integer NOT NULL DEFAULT 1,
  name text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('morning','return')),
  vehicle_id uuid REFERENCES public.transport_vehicles(id) ON DELETE RESTRICT,
  driver_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  attendant_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  effective_capacity integer NOT NULL CHECK (effective_capacity > 0),
  monthly_fee_paise bigint NOT NULL DEFAULT 0 CHECK (monthly_fee_paise >= 0),
  effective_from date NOT NULL,
  effective_until date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, route_code, direction, version_no)
);
CREATE INDEX IF NOT EXISTS idx_tr_veh ON public.transport_routes (vehicle_id) WHERE vehicle_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tr_drv ON public.transport_routes (driver_profile_id) WHERE driver_profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tr_att ON public.transport_routes (attendant_profile_id) WHERE attendant_profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.transport_route_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  route_id uuid NOT NULL REFERENCES public.transport_routes(id) ON DELETE RESTRICT,
  stop_id uuid NOT NULL REFERENCES public.transport_stops(id) ON DELETE RESTRICT,
  stop_order integer NOT NULL,
  eta_time time,
  UNIQUE (route_id, stop_id),
  UNIQUE (route_id, stop_order)
);
CREATE INDEX IF NOT EXISTS idx_trs_school ON public.transport_route_stops (school_id);
CREATE INDEX IF NOT EXISTS idx_trs_stop ON public.transport_route_stops (stop_id);

CREATE TABLE IF NOT EXISTS public.transport_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  route_id uuid NOT NULL REFERENCES public.transport_routes(id) ON DELETE RESTRICT,
  stop_id uuid NOT NULL REFERENCES public.transport_stops(id) ON DELETE RESTRICT,
  direction text NOT NULL CHECK (direction IN ('morning','return')),
  effective_from date NOT NULL,
  effective_until date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended','suspended')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_transport_active_rider
  ON public.transport_assignments (school_id, student_id, direction)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_ta_student_fk ON public.transport_assignments (student_id);
CREATE INDEX IF NOT EXISTS idx_ta_route ON public.transport_assignments (route_id, status);
CREATE INDEX IF NOT EXISTS idx_ta_stop ON public.transport_assignments (stop_id);
CREATE INDEX IF NOT EXISTS idx_ta_cby ON public.transport_assignments (created_by) WHERE created_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.transport_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  route_id uuid NOT NULL REFERENCES public.transport_routes(id) ON DELETE RESTRICT,
  vehicle_id uuid NOT NULL REFERENCES public.transport_vehicles(id) ON DELETE RESTRICT,
  driver_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  replacement_vehicle_id uuid REFERENCES public.transport_vehicles(id) ON DELETE SET NULL,
  trip_date date NOT NULL,
  direction text NOT NULL CHECK (direction IN ('morning','return')),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','active','breakdown','reassigned','closed','cancelled')),
  roster_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  roster_expires_at timestamptz NOT NULL,
  started_at timestamptz,
  closed_at timestamptz,
  exception_note text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_transport_trip_veh_day_dir
  ON public.transport_trips (vehicle_id, trip_date, direction)
  WHERE status IN ('scheduled','active');
CREATE UNIQUE INDEX IF NOT EXISTS uq_transport_trip_drv_day_dir
  ON public.transport_trips (driver_profile_id, trip_date, direction)
  WHERE driver_profile_id IS NOT NULL AND status IN ('scheduled','active');
CREATE INDEX IF NOT EXISTS idx_tt_school ON public.transport_trips (school_id, trip_date DESC);
CREATE INDEX IF NOT EXISTS idx_tt_route ON public.transport_trips (route_id);
CREATE INDEX IF NOT EXISTS idx_tt_repv ON public.transport_trips (replacement_vehicle_id) WHERE replacement_vehicle_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.transport_trip_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  trip_id uuid NOT NULL REFERENCES public.transport_trips(id) ON DELETE RESTRICT,
  student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  stop_id uuid REFERENCES public.transport_stops(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('boarded','dropped','absent','stop_changed','exception','breakdown','reassigned','resolved')),
  note_safe text,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tte_once_per_rider_event
  ON public.transport_trip_events (trip_id, student_id, event_type)
  WHERE student_id IS NOT NULL AND event_type IN ('boarded','dropped');
CREATE INDEX IF NOT EXISTS idx_tte_school ON public.transport_trip_events (school_id);
CREATE INDEX IF NOT EXISTS idx_tte_stu ON public.transport_trip_events (student_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tte_stop ON public.transport_trip_events (stop_id) WHERE stop_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tte_rby ON public.transport_trip_events (recorded_by) WHERE recorded_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.transport_location_pings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  trip_id uuid NOT NULL REFERENCES public.transport_trips(id) ON DELETE RESTRICT,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tlp_trip ON public.transport_location_pings (trip_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_tlp_school ON public.transport_location_pings (school_id);

-- =====================================================================
-- P7-G: Inventory, Purchasing, Assets & Store Ledger Reconciliation
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.inventory_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES public.branches(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  UNIQUE (school_id, code)
);
CREATE INDEX IF NOT EXISTS idx_inv_loc_branch ON public.inventory_locations (branch_id) WHERE branch_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inventory_suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  contact_phone_masked text,
  gstin_masked text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked','inactive')),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  sku text NOT NULL,
  name text NOT NULL,
  item_kind text NOT NULL DEFAULT 'consumable' CHECK (item_kind IN ('consumable','asset','stationery')),
  unit text NOT NULL DEFAULT 'pcs',
  reorder_level integer NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  store_product_id uuid REFERENCES public.store_products(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_inv_item_sp ON public.inventory_items (store_product_id) WHERE store_product_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inventory_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  location_id uuid REFERENCES public.inventory_locations(id) ON DELETE SET NULL,
  asset_tag text NOT NULL,
  serial_no text,
  custodian_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'in_store' CHECK (status IN ('in_store','issued','in_repair','retired','disposed','lost')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, asset_tag)
);
CREATE INDEX IF NOT EXISTS idx_ia_item ON public.inventory_assets (item_id);
CREATE INDEX IF NOT EXISTS idx_ia_loc ON public.inventory_assets (location_id) WHERE location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ia_cust ON public.inventory_assets (custodian_profile_id) WHERE custodian_profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES public.inventory_locations(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK (movement_type IN ('opening','receipt','transfer_out','transfer_in','reserve','cancel_reserve','fulfil','issue','return_resellable','write_off','loss','disposal','recovery','adjustment')),
  qty integer NOT NULL CHECK (qty <> 0),
  reference_type text NOT NULL,
  reference_id text NOT NULL,
  reason text,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sm_school_item_loc ON public.stock_movements (school_id, item_id, location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sm_item_fk ON public.stock_movements (item_id);
CREATE INDEX IF NOT EXISTS idx_sm_location_fk ON public.stock_movements (location_id);
CREATE INDEX IF NOT EXISTS idx_sm_rby ON public.stock_movements (recorded_by) WHERE recorded_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sm_revby ON public.stock_movements (reviewed_by) WHERE reviewed_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.asset_custody_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  asset_id uuid NOT NULL REFERENCES public.inventory_assets(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('received','transferred','issued','returned','sent_repair','repaired','retired','disposed','lost')),
  from_location_id uuid REFERENCES public.inventory_locations(id) ON DELETE SET NULL,
  to_location_id uuid REFERENCES public.inventory_locations(id) ON DELETE SET NULL,
  custodian_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text,
  evidence_ref text,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ace_asset ON public.asset_custody_events (asset_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ace_school ON public.asset_custody_events (school_id);
CREATE INDEX IF NOT EXISTS idx_ace_floc ON public.asset_custody_events (from_location_id) WHERE from_location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ace_tloc ON public.asset_custody_events (to_location_id) WHERE to_location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ace_cust ON public.asset_custody_events (custodian_profile_id) WHERE custodian_profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ace_rby ON public.asset_custody_events (recorded_by) WHERE recorded_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.purchase_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  budget_id uuid REFERENCES public.budgets(id) ON DELETE RESTRICT,
  req_no text NOT NULL,
  purpose text NOT NULL,
  estimated_paise bigint NOT NULL DEFAULT 0 CHECK (estimated_paise >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected','cancelled','ordered')),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, req_no),
  CHECK (approved_by IS NULL OR approved_by <> requested_by)
);
CREATE INDEX IF NOT EXISTS idx_preq_bud ON public.purchase_requisitions (budget_id) WHERE budget_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_preq_rby ON public.purchase_requisitions (requested_by);
CREATE INDEX IF NOT EXISTS idx_preq_aby ON public.purchase_requisitions (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  requisition_id uuid REFERENCES public.purchase_requisitions(id) ON DELETE SET NULL,
  budget_id uuid REFERENCES public.budgets(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL REFERENCES public.inventory_suppliers(id) ON DELETE RESTRICT,
  po_no text NOT NULL,
  committed_paise bigint NOT NULL CHECK (committed_paise >= 0),
  recognised_paise bigint NOT NULL DEFAULT 0 CHECK (recognised_paise >= 0),
  released_commitment_paise bigint NOT NULL DEFAULT 0 CHECK (released_commitment_paise >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('draft','open','partial_received','received','closed','cancelled')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, po_no),
  CHECK (approved_by IS NULL OR approved_by <> created_by)
);
CREATE INDEX IF NOT EXISTS idx_po_req ON public.purchase_orders (requisition_id) WHERE requisition_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_po_bud ON public.purchase_orders (budget_id) WHERE budget_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_po_sup ON public.purchase_orders (supplier_id);
CREATE INDEX IF NOT EXISTS idx_po_cby ON public.purchase_orders (created_by);
CREATE INDEX IF NOT EXISTS idx_po_aby ON public.purchase_orders (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  po_id uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  ordered_qty integer NOT NULL CHECK (ordered_qty > 0),
  accepted_qty integer NOT NULL DEFAULT 0 CHECK (accepted_qty >= 0 AND accepted_qty <= ordered_qty),
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0),
  UNIQUE (po_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_pol_school ON public.purchase_order_lines (school_id);
CREATE INDEX IF NOT EXISTS idx_pol_item ON public.purchase_order_lines (item_id);

CREATE TABLE IF NOT EXISTS public.goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  po_id uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES public.inventory_locations(id) ON DELETE RESTRICT,
  receipt_no text NOT NULL,
  received_on date NOT NULL,
  received_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, receipt_no)
);
CREATE INDEX IF NOT EXISTS idx_gr_po ON public.goods_receipts (po_id);
CREATE INDEX IF NOT EXISTS idx_gr_loc ON public.goods_receipts (location_id);
CREATE INDEX IF NOT EXISTS idx_gr_rby ON public.goods_receipts (received_by);

CREATE TABLE IF NOT EXISTS public.goods_receipt_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  goods_receipt_id uuid NOT NULL REFERENCES public.goods_receipts(id) ON DELETE RESTRICT,
  po_line_id uuid NOT NULL REFERENCES public.purchase_order_lines(id) ON DELETE RESTRICT,
  delivered_qty integer NOT NULL CHECK (delivered_qty >= 0),
  rejected_qty integer NOT NULL DEFAULT 0 CHECK (rejected_qty >= 0 AND rejected_qty <= delivered_qty),
  accepted_qty integer NOT NULL CHECK (accepted_qty = delivered_qty - rejected_qty),
  rejection_reason text
);
CREATE INDEX IF NOT EXISTS idx_grl_school ON public.goods_receipt_lines (school_id);
CREATE INDEX IF NOT EXISTS idx_grl_gr ON public.goods_receipt_lines (goods_receipt_id);
CREATE INDEX IF NOT EXISTS idx_grl_pol ON public.goods_receipt_lines (po_line_id);

CREATE TABLE IF NOT EXISTS public.vendor_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL REFERENCES public.inventory_suppliers(id) ON DELETE RESTRICT,
  po_id uuid REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  voucher_id uuid REFERENCES public.expense_vouchers(id) ON DELETE SET NULL,
  invoice_no text NOT NULL,
  invoice_date date NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  status text NOT NULL DEFAULT 'pending_match' CHECK (status IN ('pending_match','matched','variance_hold','voucher_linked','cancelled')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, supplier_id, invoice_no)
);
CREATE INDEX IF NOT EXISTS idx_vi_sup ON public.vendor_invoices (supplier_id);
CREATE INDEX IF NOT EXISTS idx_vi_po ON public.vendor_invoices (po_id) WHERE po_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_vi_vouch ON public.vendor_invoices (voucher_id) WHERE voucher_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_vi_cby ON public.vendor_invoices (created_by);

COMMIT;
