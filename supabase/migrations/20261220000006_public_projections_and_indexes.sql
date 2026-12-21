-- 20261220000006_public_projections_and_indexes.sql
-- SKP School OS 2.0 — Phase P1.4:
--   1. Public projection tables (school settings, notices, calendar events, public fee plans) — ZERO seed/demo rows!
--   2. Harden profiles self-update (block changing status/login_id/auth_user_id) & touch_updated_at execute grant.
--   3. Move btree_gist extension out of public -> extensions schema (resolves Supabase lint 0014 cleanly).
--   4. Add justified covering indexes for foreign keys flagged by Postgres/Supabase advisor (lint 0001).

-- ─── 1. Move btree_gist out of public schema ────────────────────────────────
CREATE SCHEMA IF NOT EXISTS extensions;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'btree_gist' AND n.nspname = 'public'
  ) THEN
    ALTER EXTENSION btree_gist SET SCHEMA extensions;
  END IF;
END $$;

-- ─── 2. Harden app_private.touch_updated_at & profiles self-update ──────────
REVOKE EXECUTE ON FUNCTION app_private.touch_updated_at() FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION app_private.guard_profile_self_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Ordinary authenticated callers cannot escalate/alter identity or lifecycle fields.
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.login_id IS DISTINCT FROM OLD.login_id THEN
      RAISE EXCEPTION 'PROFILE_IMMUTABLE_FIELD' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_profile_self_update() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_profile_self_update ON public.profiles;
CREATE TRIGGER trg_guard_profile_self_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_profile_self_update();

-- ─── 3. Public Projection Tables (no secrets, no personal records!) ──────────
CREATE TABLE IF NOT EXISTS public.school_settings_public (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL UNIQUE REFERENCES public.schools(id) ON DELETE RESTRICT,
  school_name text NOT NULL,
  village text,
  road text,
  block_city text,
  district text,
  state text,
  pin_code text,
  country text NOT NULL DEFAULT 'India',
  phone text,
  email text,
  office_hours text,
  principal_name text,
  affiliation_code text,
  academic_session text,
  social_links jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS public.notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  title text NOT NULL,
  body text NOT NULL,
  category text NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'academic', 'admission', 'exam', 'holiday', 'urgent')),
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  action_link text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  publish_at timestamptz,
  expire_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (expire_at IS NULL OR publish_at IS NULL OR expire_at > publish_at)
);

CREATE INDEX IF NOT EXISTS idx_notices_public_lookup
  ON public.notices (school_id, status, publish_at DESC)
  WHERE status = 'published';

CREATE TABLE IF NOT EXISTS public.calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  academic_year_id uuid,
  title text NOT NULL,
  description text,
  event_type text NOT NULL DEFAULT 'event' CHECK (event_type IN ('holiday', 'exam', 'event', 'meeting', 'vacation', 'other')),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  is_school_closed boolean NOT NULL DEFAULT false,
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (ends_on >= starts_on),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_calendar_public_dates
  ON public.calendar_events (school_id, starts_on, ends_on)
  WHERE status = 'published';

CREATE TABLE IF NOT EXISTS public.fee_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL,
  class_id uuid NOT NULL,
  label text NOT NULL,
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  effective_from date,
  effective_until date,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  CHECK (effective_until IS NULL OR effective_from IS NULL OR effective_until >= effective_from),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.fee_plan_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  fee_plan_id uuid NOT NULL,
  fee_head text NOT NULL,
  frequency text NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('one_time', 'monthly', 'quarterly', 'annual')),
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  due_note text,
  sort_order integer NOT NULL DEFAULT 0,
  FOREIGN KEY (school_id, fee_plan_id) REFERENCES public.fee_plans(school_id, id) ON DELETE RESTRICT
);

-- RLS (Default-Deny; only published projections visible publicly!)
ALTER TABLE public.school_settings_public ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_plan_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "school_settings_public_select" ON public.school_settings_public
  FOR SELECT TO anon, authenticated
  USING (status = 'published' OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "notices_select_published_or_cms" ON public.notices
  FOR SELECT TO anon, authenticated
  USING (
    (status = 'published'
     AND (publish_at IS NULL OR publish_at <= now())
     AND (expire_at IS NULL OR expire_at > now()))
    OR app_private.has_capability(school_id, 'cms.publish')
  );

CREATE POLICY "calendar_select_published_or_cms" ON public.calendar_events
  FOR SELECT TO anon, authenticated
  USING (status = 'published' OR app_private.has_capability(school_id, 'cms.publish'));

CREATE POLICY "fee_plans_select_published_or_finance" ON public.fee_plans
  FOR SELECT TO anon, authenticated
  USING (
    (status = 'published'
     AND (effective_from IS NULL OR effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
     AND (effective_until IS NULL OR effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date))
    OR app_private.has_capability(school_id, 'finance.plan.manage')
    OR app_private.has_capability(school_id, 'finance.claim.review')
  );

CREATE POLICY "fee_plan_items_select_published_or_finance" ON public.fee_plan_items
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.fee_plans fp
      WHERE fp.id = fee_plan_items.fee_plan_id AND fp.school_id = fee_plan_items.school_id
        AND (
          (fp.status = 'published'
           AND (fp.effective_from IS NULL OR fp.effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
           AND (fp.effective_until IS NULL OR fp.effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date))
          OR app_private.has_capability(fp.school_id, 'finance.plan.manage')
          OR app_private.has_capability(fp.school_id, 'finance.claim.review')
        )
    )
  );

-- ─── 4. Justified Covering Indexes for Foreign Keys (lint 0001) ─────────────
-- Prioritized for RLS policy lookups, composite school_id joins, and hot paths.
CREATE INDEX IF NOT EXISTS idx_academic_years_school_branch ON public.academic_years (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_applications_school_year ON public.applications (school_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_applications_school_class ON public.applications (school_id, target_class_id);
CREATE INDEX IF NOT EXISTS idx_applications_school_enrolled_student ON public.applications (school_id, enrolled_student_id) WHERE enrolled_student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_entries_school_enrolment ON public.attendance_entries (school_id, enrolment_id);
CREATE INDEX IF NOT EXISTS idx_attendance_entries_marked_by ON public.attendance_entries (marked_by);
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_finalised_by ON public.attendance_sessions (finalised_by) WHERE finalised_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bank_credits_imported_by ON public.bank_credits (imported_by);
CREATE INDEX IF NOT EXISTS idx_bot_answers_school ON public.bot_answers (school_id);
CREATE INDEX IF NOT EXISTS idx_bot_answers_approved_by ON public.bot_answers (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_calendar_events_school_year ON public.calendar_events (school_id, academic_year_id) WHERE academic_year_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_close_periods_closed_by ON public.close_periods (closed_by);
CREATE INDEX IF NOT EXISTS idx_debtor_accounts_school_student ON public.debtor_accounts (school_id, student_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_debtor_accounts_school_app ON public.debtor_accounts (school_id, application_id) WHERE application_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_enrolments_school_section ON public.enrolments (school_id, section_id);
CREATE INDEX IF NOT EXISTS idx_examinations_school_year ON public.examinations (school_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_examinations_school_term ON public.examinations (school_id, term_id);
CREATE INDEX IF NOT EXISTS idx_examinations_school_grading ON public.examinations (school_id, grading_version_id);
CREATE INDEX IF NOT EXISTS idx_fee_plans_school_year ON public.fee_plans (school_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_fee_plans_school_class ON public.fee_plans (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_fee_plan_items_school_plan ON public.fee_plan_items (school_id, fee_plan_id);
CREATE INDEX IF NOT EXISTS idx_grading_versions_approved_by ON public.grading_versions (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gsl_school_student ON public.guardian_student_links (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_gsl_verified_by ON public.guardian_student_links (verified_by) WHERE verified_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inbox_messages_school ON public.inbox_messages (school_id);
CREATE INDEX IF NOT EXISTS idx_invitations_school ON public.invitations (school_id);
CREATE INDEX IF NOT EXISTS idx_invitations_role ON public.invitations (intended_role_id);
CREATE INDEX IF NOT EXISTS idx_invitations_created_by ON public.invitations (created_by);
CREATE INDEX IF NOT EXISTS idx_invoice_lines_school_invoice ON public.invoice_lines (school_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoices_school_debtor ON public.invoices (school_id, debtor_id);
CREATE INDEX IF NOT EXISTS idx_invoices_school_year ON public.invoices (school_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_journal_entries_posted_by ON public.journal_entries (posted_by);
CREATE INDEX IF NOT EXISTS idx_journal_lines_school_entry ON public.journal_lines (school_id, journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_marks_school_enrolment ON public.marks (school_id, enrolment_id);
CREATE INDEX IF NOT EXISTS idx_marks_entered_by ON public.marks (entered_by);
CREATE INDEX IF NOT EXISTS idx_memberships_school_branch ON public.memberships (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_memberships_role ON public.memberships (role_id);
CREATE INDEX IF NOT EXISTS idx_memberships_granted_by ON public.memberships (granted_by) WHERE granted_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_migration_batches_school ON public.migration_batches (school_id);
CREATE INDEX IF NOT EXISTS idx_migration_batches_created_by ON public.migration_batches (created_by);
CREATE INDEX IF NOT EXISTS idx_notification_outbox_school ON public.notification_outbox (school_id);
CREATE INDEX IF NOT EXISTS idx_notification_outbox_recipient ON public.notification_outbox (recipient_id);
CREATE INDEX IF NOT EXISTS idx_page_revisions_author ON public.page_revisions (author_id);
CREATE INDEX IF NOT EXISTS idx_page_revisions_reviewer ON public.page_revisions (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_papers_school_section ON public.papers (school_id, section_id);
CREATE INDEX IF NOT EXISTS idx_papers_school_subject ON public.papers (school_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_school_payment ON public.payment_allocations (school_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_school_invoice ON public.payment_allocations (school_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_payment_claims_school_instruction ON public.payment_claims (school_id, instruction_id);
CREATE INDEX IF NOT EXISTS idx_payment_claims_school_credit ON public.payment_claims (school_id, matched_credit_id) WHERE matched_credit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_claims_submitted_by ON public.payment_claims (submitted_by);
CREATE INDEX IF NOT EXISTS idx_payment_claims_reviewed_by ON public.payment_claims (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_destinations_school_branch ON public.payment_destinations (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_destinations_created_by ON public.payment_destinations (created_by);
CREATE INDEX IF NOT EXISTS idx_payment_destinations_approved_by ON public.payment_destinations (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_instructions_school_debtor ON public.payment_instructions (school_id, debtor_id);
CREATE INDEX IF NOT EXISTS idx_payment_instructions_school_dest ON public.payment_instructions (school_id, destination_id);
CREATE INDEX IF NOT EXISTS idx_payment_instructions_created_by ON public.payment_instructions (created_by);
CREATE INDEX IF NOT EXISTS idx_payments_school_debtor ON public.payments (school_id, debtor_id);
CREATE INDEX IF NOT EXISTS idx_payments_school_claim ON public.payments (school_id, claim_id) WHERE claim_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_posted_by ON public.payments (posted_by);
CREATE INDEX IF NOT EXISTS idx_receipts_school_payment ON public.receipts (school_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_refunds_school_payment ON public.refunds (school_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_refunds_requested_by ON public.refunds (requested_by);
CREATE INDEX IF NOT EXISTS idx_refunds_approved_by ON public.refunds (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_report_snapshots_school_enrolment ON public.report_snapshots (school_id, enrolment_id);
CREATE INDEX IF NOT EXISTS idx_reversals_school_payment ON public.reversals (school_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_reversals_created_by ON public.reversals (created_by);
CREATE INDEX IF NOT EXISTS idx_reversals_approved_by ON public.reversals (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_role_permissions_perm ON public.role_permissions (permission_id);
CREATE INDEX IF NOT EXISTS idx_seat_quotas_school_class ON public.seat_quotas (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_students_school_branch ON public.students (school_id, branch_id) WHERE branch_id IS NOT NULL;
