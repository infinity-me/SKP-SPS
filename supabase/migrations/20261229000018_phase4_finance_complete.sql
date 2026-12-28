-- 20261229000018_phase4_finance_complete.sql
-- SKP School OS 2.0 — Phase 4 Complete Manual Payment Verification & Accounting Schema
-- Forward-only additive migration after 20261228000017_phase3_completion.sql.
-- Zero seed/demo rows inserted. Zero real bank accounts or student records inserted.
-- Zero anon read/write access on finance tables or private buckets.

-- ─── 0. Shared Phase 4 Helpers ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION app_private.has_finance_verify(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.has_aal2()
    AND app_private.session_not_revoked()
    AND (
      app_private.has_capability(p_school_id, 'fees.verify')
      OR app_private.has_capability(p_school_id, 'finance.claim.review')
    );
$$;
REVOKE ALL ON FUNCTION app_private.has_finance_verify(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.has_finance_verify(uuid) TO authenticated, service_role;

-- Check idempotency key with canonical payload digest conflict detection
CREATE OR REPLACE FUNCTION app_private.assert_or_get_idempotency(
  p_school_id uuid,
  p_actor_profile_id uuid,
  p_operation text,
  p_idempotency_key text,
  p_payload_digest text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing app_private.idempotency_keys%ROWTYPE;
BEGIN
  IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_existing
  FROM app_private.idempotency_keys
  WHERE school_id = p_school_id
    AND actor_profile_id = p_actor_profile_id
    AND operation = p_operation
    AND idempotency_key = p_idempotency_key;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_existing.payload_digest IS DISTINCT FROM p_payload_digest THEN
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE = '23505';
  END IF;
  RETURN v_existing.response_body;
END;
$$;
REVOKE ALL ON FUNCTION app_private.assert_or_get_idempotency(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.assert_or_get_idempotency(uuid, uuid, text, text, text) TO service_role;

-- ─── 1. P4-B: Extend payment_destinations (maker-checker, stable account key) ─

ALTER TABLE public.payment_destinations
  ADD COLUMN IF NOT EXISTS receiving_account_key text,
  ADD COLUMN IF NOT EXISTS branch_label text,
  ADD COLUMN IF NOT EXISTS upi_qr_payload text,
  ADD COLUMN IF NOT EXISTS review_reason text,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS disabled_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS disabled_at timestamptz,
  ADD COLUMN IF NOT EXISTS disable_reason text,
  ADD COLUMN IF NOT EXISTS reauth_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS bank_confirmation_ref text,
  ADD COLUMN IF NOT EXISTS supersedes_id uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

UPDATE public.payment_destinations
SET receiving_account_key = 'acct-' || id::text
WHERE receiving_account_key IS NULL;

ALTER TABLE public.payment_destinations
  ALTER COLUMN receiving_account_key SET NOT NULL;

ALTER TABLE public.payment_destinations
  DROP CONSTRAINT IF EXISTS payment_destinations_status_check;
ALTER TABLE public.payment_destinations
  ADD CONSTRAINT payment_destinations_status_check
  CHECK (status IN ('draft', 'in_review', 'approved', 'returned', 'disabled', 'superseded'));

ALTER TABLE public.payment_destinations
  DROP CONSTRAINT IF EXISTS payment_destinations_supersedes_fk;
ALTER TABLE public.payment_destinations
  ADD CONSTRAINT payment_destinations_supersedes_fk
  FOREIGN KEY (school_id, supersedes_id) REFERENCES public.payment_destinations(school_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_pay_dest_account_key ON public.payment_destinations (school_id, receiving_account_key, status);
CREATE INDEX IF NOT EXISTS idx_pay_dest_reviewed_by ON public.payment_destinations (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_dest_disabled_by ON public.payment_destinations (disabled_by) WHERE disabled_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_dest_created_by ON public.payment_destinations (created_by);
CREATE INDEX IF NOT EXISTS idx_pay_dest_approved_by ON public.payment_destinations (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_dest_branch ON public.payment_destinations (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_dest_supersedes ON public.payment_destinations (school_id, supersedes_id) WHERE supersedes_id IS NOT NULL;

-- Prevent overlapping approved windows for same receiving_account_key + branch
DO $$
BEGIN
  PERFORM set_config('search_path', 'public, extensions', true);
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'excl_pay_dest_approved_window'
  ) THEN
    ALTER TABLE public.payment_destinations
      ADD CONSTRAINT excl_pay_dest_approved_window
      EXCLUDE USING gist (
        school_id WITH =,
        receiving_account_key WITH =,
        COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid) WITH =,
        daterange(effective_from, COALESCE(effective_to, '9999-12-31'::date), '[]') WITH &&
      ) WHERE (status = 'approved');
  END IF;
END $$;

-- Tighten destination RLS so payers cannot read raw vault ref directly from client PostgREST
DROP POLICY IF EXISTS "destinations_select_approved_member" ON public.payment_destinations;
CREATE POLICY "destinations_select_finance_staff" ON public.payment_destinations
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'finance.destination.change')
    OR app_private.has_capability(school_id, 'finance.destination.approve')
    OR app_private.has_capability(school_id, 'fees.verify')
    OR app_private.has_capability(school_id, 'finance.claim.review')
    OR app_private.has_capability(school_id, 'fees.read')
  );

-- ─── 2. P4-C: Extend fee_plans, invoices; add billing_batches & adjustments ───

ALTER TABLE public.fee_plans
  ADD COLUMN IF NOT EXISTS branch_id uuid,
  ADD COLUMN IF NOT EXISTS applicable_group text NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS allow_unapplied_credit boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS late_fee_rule jsonb,
  ADD COLUMN IF NOT EXISTS revision_no integer NOT NULL DEFAULT 1;

ALTER TABLE public.fee_plans
  DROP CONSTRAINT IF EXISTS fee_plans_branch_fk;
ALTER TABLE public.fee_plans
  ADD CONSTRAINT fee_plans_branch_fk
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT;

ALTER TABLE public.fee_plans
  DROP CONSTRAINT IF EXISTS fee_plans_status_check;
ALTER TABLE public.fee_plans
  ADD CONSTRAINT fee_plans_status_check
  CHECK (status IN ('draft', 'in_review', 'approved', 'returned', 'published', 'archived'));

CREATE INDEX IF NOT EXISTS idx_fee_plans_branch ON public.fee_plans (school_id, branch_id) WHERE branch_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.billing_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  academic_year_id uuid NOT NULL,
  class_id uuid,
  fee_plan_id uuid,
  batch_key text NOT NULL,
  label text NOT NULL,
  period_label text NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'running', 'completed', 'partial_failed')),
  total_targeted integer NOT NULL DEFAULT 0 CHECK (total_targeted >= 0),
  billed_count integer NOT NULL DEFAULT 0 CHECK (billed_count >= 0),
  excluded_count integer NOT NULL DEFAULT 0 CHECK (excluded_count >= 0),
  skipped_existing_count integer NOT NULL DEFAULT 0 CHECK (skipped_existing_count >= 0),
  total_paise bigint NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, batch_key),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, fee_plan_id) REFERENCES public.fee_plans(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_billing_batches_branch ON public.billing_batches (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_billing_batches_ay ON public.billing_batches (school_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_billing_batches_class ON public.billing_batches (school_id, class_id) WHERE class_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_billing_batches_plan ON public.billing_batches (school_id, fee_plan_id) WHERE fee_plan_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_billing_batches_created_by ON public.billing_batches (created_by);
CREATE INDEX IF NOT EXISTS idx_billing_batches_approved_by ON public.billing_batches (approved_by) WHERE approved_by IS NOT NULL;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS billing_batch_id uuid,
  ADD COLUMN IF NOT EXISTS fee_plan_id uuid,
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'manual'
    CHECK (source_type IN ('plan', 'admission', 'opening', 'manual')),
  ADD COLUMN IF NOT EXISTS period_label text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz;

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_batch_fk;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_batch_fk
  FOREIGN KEY (school_id, billing_batch_id) REFERENCES public.billing_batches(school_id, id) ON DELETE RESTRICT;
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_plan_fk;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_plan_fk
  FOREIGN KEY (school_id, fee_plan_id) REFERENCES public.fee_plans(school_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_invoices_batch ON public.invoices (school_id, billing_batch_id) WHERE billing_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_plan ON public.invoices (school_id, fee_plan_id) WHERE fee_plan_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_voided_by ON public.invoices (voided_by) WHERE voided_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_debtor_state ON public.invoices (school_id, debtor_id, state, due_date);

CREATE TABLE IF NOT EXISTS public.invoice_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('concession', 'waiver', 'scholarship', 'fine', 'credit_note', 'opening_adjustment')),
  sign text NOT NULL CHECK (sign IN ('debit', 'credit')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'applied', 'void')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  FOREIGN KEY (school_id, invoice_id) REFERENCES public.invoices(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_inv_adj_invoice ON public.invoice_adjustments (school_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_inv_adj_created_by ON public.invoice_adjustments (created_by);
CREATE INDEX IF NOT EXISTS idx_inv_adj_approved_by ON public.invoice_adjustments (approved_by) WHERE approved_by IS NOT NULL;

-- ─── 3. P4-D & P4-E: Constrained Applicant Payer Identity & Proof Intents ─────

ALTER TABLE public.payment_instructions
  ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE public.payment_instructions
  ADD COLUMN IF NOT EXISTS created_by_application_id uuid,
  ADD COLUMN IF NOT EXISTS allowed_modes text[] NOT NULL DEFAULT ARRAY['upi', 'bank_transfer']::text[],
  ADD COLUMN IF NOT EXISTS policy_version text NOT NULL DEFAULT 'p4-v1',
  ADD COLUMN IF NOT EXISTS destination_version_no integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired', 'superseded', 'cancelled', 'settled'));

ALTER TABLE public.payment_instructions DROP CONSTRAINT IF EXISTS payment_instructions_app_fk;
ALTER TABLE public.payment_instructions ADD CONSTRAINT payment_instructions_app_fk
  FOREIGN KEY (school_id, created_by_application_id) REFERENCES public.applications(school_id, id) ON DELETE RESTRICT;

ALTER TABLE public.payment_instructions DROP CONSTRAINT IF EXISTS payment_instructions_one_payer_chk;
ALTER TABLE public.payment_instructions ADD CONSTRAINT payment_instructions_one_payer_chk
  CHECK ((created_by IS NOT NULL)::int + (created_by_application_id IS NOT NULL)::int = 1);

CREATE INDEX IF NOT EXISTS idx_pay_instr_app ON public.payment_instructions (school_id, created_by_application_id) WHERE created_by_application_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_instr_created_by ON public.payment_instructions (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_instr_debtor ON public.payment_instructions (school_id, debtor_id);
CREATE INDEX IF NOT EXISTS idx_pay_instr_dest ON public.payment_instructions (school_id, destination_id);

CREATE TABLE IF NOT EXISTS public.payment_proof_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  instruction_id uuid NOT NULL,
  object_key text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  sha256_hex text NOT NULL,
  scan_status text NOT NULL DEFAULT 'quarantined' CHECK (scan_status IN ('quarantined', 'verified', 'rejected', 'orphaned')),
  uploader_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  uploader_application_id uuid,
  expires_at timestamptz NOT NULL,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((uploader_profile_id IS NOT NULL)::int + (uploader_application_id IS NOT NULL)::int = 1),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, instruction_id) REFERENCES public.payment_instructions(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, uploader_application_id) REFERENCES public.applications(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_proof_intents_instr ON public.payment_proof_intents (school_id, instruction_id);
CREATE INDEX IF NOT EXISTS idx_proof_intents_profile ON public.payment_proof_intents (uploader_profile_id) WHERE uploader_profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_proof_intents_app ON public.payment_proof_intents (school_id, uploader_application_id) WHERE uploader_application_id IS NOT NULL;

ALTER TABLE public.payment_claims
  ALTER COLUMN submitted_by DROP NOT NULL;

ALTER TABLE public.payment_claims
  ADD COLUMN IF NOT EXISTS submitted_by_application_id uuid,
  ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'upi'
    CHECK (method IN ('upi', 'bank_transfer', 'cash', 'cheque')),
  ADD COLUMN IF NOT EXISTS transaction_id text,
  ADD COLUMN IF NOT EXISTS proof_intent_id uuid,
  ADD COLUMN IF NOT EXISTS clarification_note text,
  ADD COLUMN IF NOT EXISTS clarification_response text,
  ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz,
  ADD COLUMN IF NOT EXISTS withdrawn_reason text,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

ALTER TABLE public.payment_claims DROP CONSTRAINT IF EXISTS payment_claims_app_fk;
ALTER TABLE public.payment_claims ADD CONSTRAINT payment_claims_app_fk
  FOREIGN KEY (school_id, submitted_by_application_id) REFERENCES public.applications(school_id, id) ON DELETE RESTRICT;

ALTER TABLE public.payment_claims DROP CONSTRAINT IF EXISTS payment_claims_proof_intent_fk;
ALTER TABLE public.payment_claims ADD CONSTRAINT payment_claims_proof_intent_fk
  FOREIGN KEY (school_id, proof_intent_id) REFERENCES public.payment_proof_intents(school_id, id) ON DELETE RESTRICT;

ALTER TABLE public.payment_claims DROP CONSTRAINT IF EXISTS payment_claims_one_payer_chk;
ALTER TABLE public.payment_claims ADD CONSTRAINT payment_claims_one_payer_chk
  CHECK ((submitted_by IS NOT NULL)::int + (submitted_by_application_id IS NOT NULL)::int = 1);

-- Replace maker-checker check so NULL submitted_by (applicant claim) still works cleanly
ALTER TABLE public.payment_claims DROP CONSTRAINT IF EXISTS payment_claims_check;
ALTER TABLE public.payment_claims ADD CONSTRAINT payment_claims_maker_checker_chk
  CHECK (reviewed_by IS NULL OR submitted_by IS NULL OR reviewed_by <> submitted_by);

CREATE UNIQUE INDEX IF NOT EXISTS uq_claims_payer_idem
  ON public.payment_claims (
    school_id,
    COALESCE(submitted_by, submitted_by_application_id),
    idempotency_key
  ) WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_claims_app ON public.payment_claims (school_id, submitted_by_application_id) WHERE submitted_by_application_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_claims_proof_intent ON public.payment_claims (school_id, proof_intent_id) WHERE proof_intent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_claims_submitted_by ON public.payment_claims (submitted_by) WHERE submitted_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_claims_reviewed_by ON public.payment_claims (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_claims_matched_credit ON public.payment_claims (school_id, matched_credit_id) WHERE matched_credit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_claims_instruction ON public.payment_claims (school_id, instruction_id);

-- ─── 4. P4-F: Statement Batches, Staged Rows & Stable Account Dedupe ─────────

CREATE TABLE IF NOT EXISTS public.statement_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  destination_id uuid NOT NULL,
  receiving_account_key text NOT NULL,
  filename_safe text NOT NULL,
  source_sha256 text NOT NULL,
  status text NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'committed', 'failed')),
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  credit_rows integer NOT NULL DEFAULT 0 CHECK (credit_rows >= 0),
  debit_rows integer NOT NULL DEFAULT 0 CHECK (debit_rows >= 0),
  duplicate_rows integer NOT NULL DEFAULT 0 CHECK (duplicate_rows >= 0),
  error_rows integer NOT NULL DEFAULT 0 CHECK (error_rows >= 0),
  total_credit_paise bigint NOT NULL DEFAULT 0 CHECK (total_credit_paise >= 0),
  imported_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  committed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  committed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, destination_id) REFERENCES public.payment_destinations(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_stmt_batches_dest ON public.statement_batches (school_id, destination_id);
CREATE INDEX IF NOT EXISTS idx_stmt_batches_imported_by ON public.statement_batches (imported_by);
CREATE INDEX IF NOT EXISTS idx_stmt_batches_committed_by ON public.statement_batches (committed_by) WHERE committed_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.statement_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  row_no integer NOT NULL CHECK (row_no > 0),
  row_date date,
  direction text NOT NULL CHECK (direction IN ('credit', 'debit', 'unknown')),
  amount_paise bigint CHECK (amount_paise IS NULL OR amount_paise >= 0),
  raw_ref text,
  normalized_ref text,
  narration text,
  source_key text,
  status text NOT NULL CHECK (status IN ('ready', 'duplicate', 'error', 'committed', 'ignored_debit')),
  error_message text,
  FOREIGN KEY (school_id, batch_id) REFERENCES public.statement_batches(school_id, id) ON DELETE RESTRICT,
  UNIQUE (school_id, batch_id, row_no)
);

CREATE INDEX IF NOT EXISTS idx_stmt_rows_batch ON public.statement_rows (school_id, batch_id, status);

ALTER TABLE public.bank_credits
  ADD COLUMN IF NOT EXISTS receiving_account_key text,
  ADD COLUMN IF NOT EXISTS statement_batch_id uuid,
  ADD COLUMN IF NOT EXISTS bank_narration text,
  ADD COLUMN IF NOT EXISTS reference_reliable boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'csv_import'
    CHECK (entry_source IN ('csv_import', 'manual_statement')),
  ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS confirm_note text,
  ADD COLUMN IF NOT EXISTS exception_state text NOT NULL DEFAULT 'none'
    CHECK (exception_state IN ('none', 'unmatched', 'delayed', 'duplicate_evidence', 'no_claim', 'dispute', 'resolved')),
  ADD COLUMN IF NOT EXISTS exception_resolution text,
  ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

UPDATE public.bank_credits bc
SET receiving_account_key = pd.receiving_account_key
FROM public.payment_destinations pd
WHERE pd.id = bc.destination_id AND bc.receiving_account_key IS NULL;

ALTER TABLE public.bank_credits
  ALTER COLUMN receiving_account_key SET NOT NULL;

ALTER TABLE public.bank_credits DROP CONSTRAINT IF EXISTS bank_credits_batch_fk;
ALTER TABLE public.bank_credits ADD CONSTRAINT bank_credits_batch_fk
  FOREIGN KEY (school_id, statement_batch_id) REFERENCES public.statement_batches(school_id, id) ON DELETE RESTRICT;

-- Deduplicate bank credits across destination version changes for the SAME receiving account!
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_credits_account_source_key
  ON public.bank_credits (school_id, receiving_account_key, source_key);

CREATE INDEX IF NOT EXISTS idx_bank_credits_batch ON public.bank_credits (school_id, statement_batch_id) WHERE statement_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bank_credits_confirmed_by ON public.bank_credits (confirmed_by) WHERE confirmed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bank_credits_resolved_by ON public.bank_credits (resolved_by) WHERE resolved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bank_credits_imported_by ON public.bank_credits (imported_by);
CREATE INDEX IF NOT EXISTS idx_bank_credits_dest ON public.bank_credits (school_id, destination_id);

-- ─── 5. P4-H: Cash Sessions, Cheques, Reversals, Refunds, Credits, Ops, Close ─

CREATE TABLE IF NOT EXISTS public.cash_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  session_date date NOT NULL,
  cashier_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  opening_paise bigint NOT NULL DEFAULT 0 CHECK (opening_paise >= 0),
  expected_closing_paise bigint NOT NULL DEFAULT 0,
  counted_closing_paise bigint CHECK (counted_closing_paise IS NULL OR counted_closing_paise >= 0),
  variance_paise bigint,
  variance_note text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'handover_pending', 'closed')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  handover_received_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  handover_received_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  CHECK (handover_received_by IS NULL OR handover_received_by <> cashier_profile_id),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);

-- At most one open cash session per cashier + school at a time
CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_session_one_open
  ON public.cash_sessions (school_id, cashier_profile_id)
  WHERE status IN ('open', 'handover_pending');

CREATE INDEX IF NOT EXISTS idx_cash_sessions_branch ON public.cash_sessions (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cash_sessions_cashier ON public.cash_sessions (cashier_profile_id);
CREATE INDEX IF NOT EXISTS idx_cash_sessions_handover_by ON public.cash_sessions (handover_received_by) WHERE handover_received_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.cash_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  cash_session_id uuid NOT NULL,
  handed_over_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  received_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  discrepancy_paise bigint NOT NULL DEFAULT 0,
  note text,
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  CHECK (received_by <> handed_over_by),
  FOREIGN KEY (school_id, cash_session_id) REFERENCES public.cash_sessions(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_cash_handovers_session ON public.cash_handovers (school_id, cash_session_id);
CREATE INDEX IF NOT EXISTS idx_cash_handovers_by ON public.cash_handovers (handed_over_by);
CREATE INDEX IF NOT EXISTS idx_cash_handovers_recv ON public.cash_handovers (received_by);

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS cash_session_id uuid,
  ADD COLUMN IF NOT EXISTS reference_masked text;

ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_cash_session_fk;
ALTER TABLE public.payments ADD CONSTRAINT payments_cash_session_fk
  FOREIGN KEY (school_id, cash_session_id) REFERENCES public.cash_sessions(school_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_payments_cash_session ON public.payments (school_id, cash_session_id) WHERE cash_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_debtor ON public.payments (school_id, debtor_id);
CREATE INDEX IF NOT EXISTS idx_payments_posted_by ON public.payments (posted_by);
CREATE INDEX IF NOT EXISTS idx_payment_alloc_payment ON public.payment_allocations (school_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_alloc_invoice ON public.payment_allocations (school_id, invoice_id);

ALTER TABLE public.receipts DROP CONSTRAINT IF EXISTS receipts_school_id_id_key;
ALTER TABLE public.receipts ADD CONSTRAINT receipts_school_id_id_key UNIQUE (school_id, id);

CREATE TABLE IF NOT EXISTS public.cheque_instruments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  debtor_id uuid NOT NULL,
  cheque_number_masked text NOT NULL,
  cheque_number_hash text NOT NULL,
  bank_name text NOT NULL,
  branch_name text,
  cheque_date date NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  proposed_allocations jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cleared', 'bounced', 'cancelled')),
  received_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  cleared_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  cleared_at timestamptz,
  bounced_at timestamptz,
  bounce_reason text,
  bank_credit_id uuid,
  payment_id uuid,
  receipt_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, cheque_number_hash),
  FOREIGN KEY (school_id, debtor_id) REFERENCES public.debtor_accounts(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, bank_credit_id) REFERENCES public.bank_credits(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, payment_id) REFERENCES public.payments(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, receipt_id) REFERENCES public.receipts(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_cheques_debtor ON public.cheque_instruments (school_id, debtor_id);
CREATE INDEX IF NOT EXISTS idx_cheques_received_by ON public.cheque_instruments (received_by);
CREATE INDEX IF NOT EXISTS idx_cheques_cleared_by ON public.cheque_instruments (cleared_by) WHERE cleared_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cheques_credit ON public.cheque_instruments (school_id, bank_credit_id) WHERE bank_credit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cheques_payment ON public.cheque_instruments (school_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cheques_receipt ON public.cheque_instruments (school_id, receipt_id) WHERE receipt_id IS NOT NULL;

ALTER TABLE public.reversals
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'approved', 'posted', 'declined')),
  ADD COLUMN IF NOT EXISTS replacement_payment_id uuid,
  ADD COLUMN IF NOT EXISTS requested_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS decline_reason text;

ALTER TABLE public.reversals DROP CONSTRAINT IF EXISTS reversals_replacement_fk;
ALTER TABLE public.reversals ADD CONSTRAINT reversals_replacement_fk
  FOREIGN KEY (school_id, replacement_payment_id) REFERENCES public.payments(school_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_reversals_payment ON public.reversals (school_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_reversals_created_by ON public.reversals (created_by);
CREATE INDEX IF NOT EXISTS idx_reversals_approved_by ON public.reversals (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reversals_replacement ON public.reversals (school_id, replacement_payment_id) WHERE replacement_payment_id IS NOT NULL;

ALTER TABLE public.refunds
  ADD COLUMN IF NOT EXISTS debtor_id uuid,
  ADD COLUMN IF NOT EXISTS reversal_id uuid,
  ADD COLUMN IF NOT EXISTS unapplied_credit_only boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS requested_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS debit_confirmed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS debit_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS decline_reason text,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

UPDATE public.refunds rf
SET debtor_id = p.debtor_id
FROM public.payments p
WHERE p.id = rf.payment_id AND rf.debtor_id IS NULL;

ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_debtor_fk;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_debtor_fk
  FOREIGN KEY (school_id, debtor_id) REFERENCES public.debtor_accounts(school_id, id) ON DELETE RESTRICT;
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_reversal_fk;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_reversal_fk
  FOREIGN KEY (school_id, reversal_id) REFERENCES public.reversals(school_id, id) ON DELETE RESTRICT;

-- Distinct-person enforcement across ALL 3 refund steps!
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_three_person_chk;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_three_person_chk
  CHECK (
    (approved_by IS NULL OR approved_by <> requested_by)
    AND (debit_confirmed_by IS NULL OR debit_confirmed_by <> requested_by)
    AND (debit_confirmed_by IS NULL OR approved_by IS NULL OR debit_confirmed_by <> approved_by)
  );

-- Unique bank debit reference per school (prevents reusing one debit across two refunds!)
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_bank_debit_ref
  ON public.refunds (school_id, upper(trim(bank_debit_ref)))
  WHERE bank_debit_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_refunds_payment ON public.refunds (school_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_refunds_debtor ON public.refunds (school_id, debtor_id) WHERE debtor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_refunds_reversal ON public.refunds (school_id, reversal_id) WHERE reversal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_refunds_requested_by ON public.refunds (requested_by);
CREATE INDEX IF NOT EXISTS idx_refunds_approved_by ON public.refunds (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_refunds_confirmed_by ON public.refunds (debit_confirmed_by) WHERE debit_confirmed_by IS NOT NULL;

-- Track unapplied credit consumption (so a credit cannot be both refunded AND applied to another invoice!)
CREATE TABLE IF NOT EXISTS public.debtor_credit_usages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  debtor_id uuid NOT NULL,
  source_payment_id uuid NOT NULL,
  usage_type text NOT NULL CHECK (usage_type IN ('applied_to_invoice', 'refunded')),
  invoice_id uuid,
  refund_id uuid,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((usage_type = 'applied_to_invoice' AND invoice_id IS NOT NULL AND refund_id IS NULL)
      OR (usage_type = 'refunded' AND refund_id IS NOT NULL AND invoice_id IS NULL)),
  FOREIGN KEY (school_id, debtor_id) REFERENCES public.debtor_accounts(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, source_payment_id) REFERENCES public.payments(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, invoice_id) REFERENCES public.invoices(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_credit_usages_debtor ON public.debtor_credit_usages (school_id, debtor_id);
CREATE INDEX IF NOT EXISTS idx_credit_usages_payment ON public.debtor_credit_usages (school_id, source_payment_id);
CREATE INDEX IF NOT EXISTS idx_credit_usages_invoice ON public.debtor_credit_usages (school_id, invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_credit_usages_refund ON public.debtor_credit_usages (refund_id) WHERE refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_credit_usages_created_by ON public.debtor_credit_usages (created_by);

CREATE TABLE IF NOT EXISTS public.expense_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  voucher_no text NOT NULL,
  budget_head text NOT NULL,
  payee_name text NOT NULL,
  description text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  expense_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'posted', 'rejected', 'void')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  UNIQUE (school_id, id),
  UNIQUE (school_id, voucher_no),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_vouchers_branch ON public.expense_vouchers (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_vouchers_created_by ON public.expense_vouchers (created_by);
CREATE INDEX IF NOT EXISTS idx_vouchers_approved_by ON public.expense_vouchers (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.vendor_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  voucher_id uuid NOT NULL,
  vendor_name text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('bank_transfer', 'upi', 'cheque', 'cash')),
  external_ref_masked text NOT NULL,
  paid_date date NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  recorded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, voucher_id) REFERENCES public.expense_vouchers(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_vendor_pay_voucher ON public.vendor_payments (school_id, voucher_id);
CREATE INDEX IF NOT EXISTS idx_vendor_pay_recorded_by ON public.vendor_payments (recorded_by);

CREATE TABLE IF NOT EXISTS public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  academic_year_id uuid NOT NULL,
  budget_head text NOT NULL,
  label text NOT NULL,
  allocated_paise bigint NOT NULL CHECK (allocated_paise >= 0),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  UNIQUE (school_id, academic_year_id, budget_head),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_budgets_branch ON public.budgets (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_budgets_ay ON public.budgets (school_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_budgets_created_by ON public.budgets (created_by);
CREATE INDEX IF NOT EXISTS idx_budgets_approved_by ON public.budgets (approved_by) WHERE approved_by IS NOT NULL;

ALTER TABLE public.close_periods
  ADD COLUMN IF NOT EXISTS branch_id uuid,
  ADD COLUMN IF NOT EXISTS period_type text NOT NULL DEFAULT 'day' CHECK (period_type IN ('day', 'month')),
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'reopened')),
  ADD COLUMN IF NOT EXISTS unexplained_variance_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS reopened_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reopened_at timestamptz,
  ADD COLUMN IF NOT EXISTS reopen_reason text,
  ADD COLUMN IF NOT EXISTS reclose_of_id uuid REFERENCES public.close_periods(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

ALTER TABLE public.close_periods DROP CONSTRAINT IF EXISTS close_periods_branch_fk;
ALTER TABLE public.close_periods ADD CONSTRAINT close_periods_branch_fk
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_close_periods_branch ON public.close_periods (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_close_periods_closed_by ON public.close_periods (closed_by);
CREATE INDEX IF NOT EXISTS idx_close_periods_reopened_by ON public.close_periods (reopened_by) WHERE reopened_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_close_periods_reclose ON public.close_periods (reclose_of_id) WHERE reclose_of_id IS NOT NULL;

-- Expand journal_entries source_type
ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'payment', 'reversal', 'refund', 'invoice', 'adjustment',
    'expense', 'vendor_payment', 'credit_applied', 'cheque_bounce', 'opening_balance'
  ));

CREATE INDEX IF NOT EXISTS idx_journal_entries_posted_by ON public.journal_entries (posted_by);
CREATE INDEX IF NOT EXISTS idx_journal_lines_entry ON public.journal_lines (school_id, journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_receipts_school_payment ON public.receipts (school_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_debtor_accounts_school_student ON public.debtor_accounts (school_id, student_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_debtor_accounts_school_app ON public.debtor_accounts (school_id, application_id) WHERE application_id IS NOT NULL;

-- ─── 6. P4-G: Authoritative Atomic Posting RPCs (v2, Real Auth Session!) ─────

-- Define SQL helper functions AFTER all referenced columns/tables (`close_periods.status`, `debtor_credit_usages`) exist!
CREATE OR REPLACE FUNCTION app_private.is_period_closed(p_school_id uuid, p_business_date date)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.close_periods cp
    WHERE cp.school_id = p_school_id
      AND cp.status = 'closed'
      AND p_business_date BETWEEN cp.period_start AND cp.period_end
  );
$$;
REVOKE ALL ON FUNCTION app_private.is_period_closed(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_period_closed(uuid, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.invoice_net_paid_paise(p_school_id uuid, p_invoice_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT GREATEST(
    0::bigint,
    COALESCE((
      SELECT SUM(pa.amount_paise)
      FROM public.payment_allocations pa
      WHERE pa.school_id = p_school_id AND pa.invoice_id = p_invoice_id
    ), 0::bigint)
    + COALESCE((
      SELECT SUM(cu.amount_paise)
      FROM public.debtor_credit_usages cu
      WHERE cu.school_id = p_school_id
        AND cu.invoice_id = p_invoice_id
        AND cu.usage_type = 'applied_to_invoice'
    ), 0::bigint)
    - COALESCE((
      SELECT SUM(ra.amount_paise)
      FROM public.reversal_allocations ra
      JOIN public.reversals r ON r.id = ra.reversal_id AND r.school_id = ra.school_id
      WHERE ra.school_id = p_school_id
        AND ra.invoice_id = p_invoice_id
        AND r.posted_at IS NOT NULL
    ), 0::bigint)
  );
$$;
REVOKE ALL ON FUNCTION app_private.invoice_net_paid_paise(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.invoice_net_paid_paise(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.debtor_available_credit_paise(p_school_id uuid, p_debtor_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT GREATEST(
    0::bigint,
    COALESCE((
      SELECT SUM(p.unapplied_credit_paise)
      FROM public.payments p
      WHERE p.school_id = p_school_id AND p.debtor_id = p_debtor_id
    ), 0::bigint)
    - COALESCE((
      SELECT SUM(u.amount_paise)
      FROM public.debtor_credit_usages u
      WHERE u.school_id = p_school_id AND u.debtor_id = p_debtor_id
    ), 0::bigint)
  );
$$;
REVOKE ALL ON FUNCTION app_private.debtor_available_credit_paise(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.debtor_available_credit_paise(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.post_verified_payment_claim_v2(
  p_school_id uuid,
  p_claim_id uuid,
  p_matched_credit_id uuid,
  p_expected_version integer,
  p_receipt_series text,
  p_review_reason text,
  p_allow_unapplied_credit boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL,
  p_request_id text DEFAULT NULL,
  p_payload_digest text DEFAULT NULL,
  p_manual_ref_confirm_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_claim public.payment_claims%ROWTYPE;
  v_instr public.payment_instructions%ROWTYPE;
  v_instr_dest public.payment_destinations%ROWTYPE;
  v_credit public.bank_credits%ROWTYPE;
  v_debtor public.debtor_accounts%ROWTYPE;
  v_existing_payment public.payments%ROWTYPE;
  v_existing_receipt public.receipts%ROWTYPE;
  v_idem jsonb;
  v_alloc jsonb;
  v_seen_invoices uuid[] := ARRAY[]::uuid[];
  v_inv public.invoices%ROWTYPE;
  v_inv_id uuid;
  v_alloc_amt bigint;
  v_allocated_sum bigint := 0;
  v_inv_paid bigint;
  v_inv_net bigint;
  v_unapplied bigint;
  v_payment_id uuid;
  v_serial bigint;
  v_receipt_id uuid;
  v_journal_id uuid;
  v_receipt_snapshot jsonb;
  v_event_id uuid := gen_random_uuid();
  v_student_profile_id uuid;
  v_student_name text;
  v_admission_no text;
  v_applicant_name text;
  v_app public.applications%ROWTYPE;
  v_app_paid bigint;
  v_posted_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_series text := COALESCE(NULLIF(trim(p_receipt_series), ''), 'SKP-REC-' || to_char(v_posted_date, 'YYYY'));
  v_result jsonb;
  v_mode text;
  v_j_dr bigint;
  v_j_cr bigint;
BEGIN
  -- 1. Verify active authenticated actor, non-revoked session, AAL2, and finance verification capability
  v_actor := app_private.current_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  IF current_setting('role', true) = 'authenticated' THEN
    IF NOT app_private.session_not_revoked() THEN
      RAISE EXCEPTION 'SESSION_REVOKED' USING ERRCODE = '28000';
    END IF;
    IF NOT app_private.has_aal2() THEN
      RAISE EXCEPTION 'MFA_AAL2_REQUIRED' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NOT (
    app_private.has_capability(p_school_id, 'fees.verify')
    OR app_private.has_capability(p_school_id, 'finance.claim.review')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  -- Check canonical idempotency conflict before mutating anything
  IF p_idempotency_key IS NOT NULL AND p_payload_digest IS NOT NULL THEN
    v_idem := app_private.assert_or_get_idempotency(
      p_school_id, v_actor, 'finance.verify_claim', p_idempotency_key, p_payload_digest
    );
    IF v_idem IS NOT NULL THEN
      RETURN v_idem || jsonb_build_object('replayed', true);
    END IF;
  END IF;

  -- 2. Lock claim first (deterministic lock order: claim -> instruction -> credit -> debtor -> invoices -> receipt_seq)
  SELECT * INTO v_claim
  FROM public.payment_claims
  WHERE id = p_claim_id AND school_id = p_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLAIM_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 3. Idempotent replay (even when a second reviewer retries after commit!)
  IF v_claim.status = 'verified' THEN
    SELECT * INTO v_existing_payment
    FROM public.payments
    WHERE school_id = p_school_id AND claim_id = v_claim.id;

    IF v_existing_payment.credit_id IS DISTINCT FROM p_matched_credit_id THEN
      RAISE EXCEPTION 'CREDIT_CONFLICT_ALREADY_VERIFIED' USING ERRCODE = '23505';
    END IF;

    SELECT * INTO v_existing_receipt
    FROM public.receipts
    WHERE school_id = p_school_id AND payment_id = v_existing_payment.id;

    RETURN jsonb_build_object(
      'replayed', true,
      'paymentId', v_existing_payment.id,
      'receiptId', v_existing_receipt.id,
      'series', v_existing_receipt.series,
      'serial', v_existing_receipt.serial,
      'mode', v_existing_payment.mode,
      'amountPaise', v_existing_payment.amount_paise,
      'unappliedCreditPaise', v_existing_payment.unapplied_credit_paise,
      'snapshot', v_existing_receipt.snapshot
    );
  END IF;

  -- 4. Closed period lock (posting date must be open!)
  IF app_private.is_period_closed(p_school_id, v_posted_date) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  -- 5. Optimistic version & state guard
  IF v_claim.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION' USING ERRCODE = '40001';
  END IF;

  IF v_claim.status NOT IN ('submitted', 'reviewing', 'clarification') THEN
    RAISE EXCEPTION 'INVALID_CLAIM_STATE' USING ERRCODE = '22023';
  END IF;

  -- 6. Maker-checker separation of duties across all roles
  IF v_claim.submitted_by IS NOT NULL AND v_claim.submitted_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

  -- 7. Lock instruction, bank credit, and debtor account
  SELECT * INTO v_instr
  FROM public.payment_instructions
  WHERE id = v_claim.instruction_id AND school_id = p_school_id
  FOR UPDATE;

  SELECT * INTO v_instr_dest
  FROM public.payment_destinations
  WHERE id = v_instr.destination_id AND school_id = p_school_id;

  SELECT * INTO v_credit
  FROM public.bank_credits
  WHERE id = p_matched_credit_id AND school_id = p_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BANK_CREDIT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- Match by STABLE receiving_account_key across destination version rotations!
  IF v_credit.receiving_account_key <> v_instr_dest.receiving_account_key THEN
    RAISE EXCEPTION 'DESTINATION_MISMATCH' USING ERRCODE = '22023';
  END IF;

  IF v_credit.amount_paise <> v_claim.amount_paise THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  -- Escalation required if bank credit lacks a reliable reference
  IF NOT v_credit.reference_reliable AND NULLIF(trim(COALESCE(p_manual_ref_confirm_note, '')), '') IS NULL THEN
    RAISE EXCEPTION 'REFERENCE_CONFIRMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;

  -- Credit-once check (also enforced by UNIQUE partial index uq_payments_credit_once)
  IF EXISTS (
    SELECT 1 FROM public.payments
    WHERE school_id = p_school_id AND credit_id = v_credit.id
  ) THEN
    RAISE EXCEPTION 'BANK_CREDIT_ALREADY_POSTED' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_debtor
  FROM public.debtor_accounts
  WHERE id = v_instr.debtor_id AND school_id = p_school_id
  FOR UPDATE;

  -- 8. Validate & lock invoices in sorted deterministic order; reject duplicate invoice lines
  FOR v_alloc IN
    SELECT value FROM jsonb_array_elements(v_instr.proposed_allocations)
    ORDER BY (value->>'invoiceId')
  LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_alloc_amt := (v_alloc->>'amountPaise')::bigint;

    IF v_inv_id = ANY(v_seen_invoices) THEN
      RAISE EXCEPTION 'DUPLICATE_INVOICE_ALLOCATION' USING ERRCODE = '22023';
    END IF;
    v_seen_invoices := array_append(v_seen_invoices, v_inv_id);

    IF v_alloc_amt IS NULL OR v_alloc_amt <= 0 THEN
      RAISE EXCEPTION 'INVALID_ALLOCATION_AMOUNT' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_inv
    FROM public.invoices
    WHERE id = v_inv_id AND school_id = p_school_id AND debtor_id = v_instr.debtor_id
    FOR UPDATE;

    IF NOT FOUND OR v_inv.state = 'void' THEN
      RAISE EXCEPTION 'INVOICE_NOT_ELIGIBLE' USING ERRCODE = '22023';
    END IF;

    v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, v_inv_id);
    v_inv_net := GREATEST(0::bigint, v_inv.total_paise - v_inv.concession_paise);

    IF v_inv_paid + v_alloc_amt > v_inv_net THEN
      RAISE EXCEPTION 'ALLOCATION_EXCEEDS_BALANCE' USING ERRCODE = '22023';
    END IF;

    v_allocated_sum := v_allocated_sum + v_alloc_amt;
  END LOOP;

  IF v_allocated_sum > v_credit.amount_paise THEN
    RAISE EXCEPTION 'ALLOCATIONS_EXCEED_PAYMENT' USING ERRCODE = '22023';
  END IF;

  v_unapplied := v_credit.amount_paise - v_allocated_sum;
  IF v_unapplied > 0 AND NOT COALESCE(p_allow_unapplied_credit, false) THEN
    RAISE EXCEPTION 'OVERPAYMENT_POLICY_REQUIRED' USING ERRCODE = '22023';
  END IF;

  -- Preserve actual payment method (upi vs bank_transfer) instead of hardcoding bank_transfer!
  v_mode := CASE WHEN v_claim.method IN ('upi', 'bank_transfer') THEN v_claim.method ELSE 'bank_transfer' END;

  -- 9. Insert single payment + allocations + update invoice states
  INSERT INTO public.payments (
    school_id, debtor_id, claim_id, credit_id, mode,
    amount_paise, unapplied_credit_paise, settled_at, posted_by, reference_masked
  )
  VALUES (
    p_school_id, v_instr.debtor_id, v_claim.id, v_credit.id, v_mode,
    v_credit.amount_paise, v_unapplied, v_credit.settled_at, v_actor, right(v_claim.normalized_ref, 4)
  )
  RETURNING id INTO v_payment_id;

  FOR v_alloc IN SELECT value FROM jsonb_array_elements(v_instr.proposed_allocations)
  LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_alloc_amt := (v_alloc->>'amountPaise')::bigint;

    INSERT INTO public.payment_allocations (school_id, payment_id, invoice_id, amount_paise)
    VALUES (p_school_id, v_payment_id, v_inv_id, v_alloc_amt);

    v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, v_inv_id);
    UPDATE public.invoices
    SET state = CASE
                  WHEN v_inv_paid >= GREATEST(0::bigint, total_paise - concession_paise) AND GREATEST(0::bigint, total_paise - concession_paise) > 0 THEN 'paid'
                  WHEN v_inv_paid > 0 THEN 'partial'
                  ELSE 'open'
                END,
        version = version + 1,
        updated_at = now()
    WHERE id = v_inv_id AND school_id = p_school_id;
  END LOOP;

  -- 10. Balanced double-entry journal (Dr BANK_CLEARING = Cr AR + Cr UNAPPLIED_CREDIT)
  INSERT INTO public.journal_entries (
    school_id, entry_ref, source_type, source_id, posted_date, settled_date, memo, posted_by
  ) VALUES (
    p_school_id, 'PAY-' || v_payment_id::text, 'payment', v_payment_id,
    v_posted_date, v_credit.settled_at,
    COALESCE(NULLIF(trim(p_review_reason), ''), 'Verified ' || upper(v_mode) || ' receipt'),
    v_actor
  ) RETURNING id INTO v_journal_id;

  INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
  VALUES (p_school_id, v_journal_id, 'BANK_CLEARING', v_credit.amount_paise, 0);

  IF v_allocated_sum > 0 THEN
    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES (p_school_id, v_journal_id, 'ACCOUNTS_RECEIVABLE', 0, v_allocated_sum);
  END IF;

  IF v_unapplied > 0 THEN
    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES (p_school_id, v_journal_id, 'UNAPPLIED_CREDIT', 0, v_unapplied);
  END IF;

  SELECT COALESCE(SUM(debit_paise), 0), COALESCE(SUM(credit_paise), 0)
  INTO v_j_dr, v_j_cr
  FROM public.journal_lines
  WHERE school_id = p_school_id AND journal_entry_id = v_journal_id;
  IF v_j_dr <> v_j_cr THEN
    RAISE EXCEPTION 'JOURNAL_UNBALANCED' USING ERRCODE = '23514';
  END IF;

  -- 11. Unique sequential receipt serial & immutable snapshot
  INSERT INTO public.receipt_sequences (school_id, series, last_serial)
  VALUES (p_school_id, v_series, 0)
  ON CONFLICT (school_id, series) DO NOTHING;

  UPDATE public.receipt_sequences
  SET last_serial = last_serial + 1
  WHERE school_id = p_school_id AND series = v_series
  RETURNING last_serial INTO v_serial;

  SELECT s.profile_id, s.full_name, s.admission_no
  INTO v_student_profile_id, v_student_name, v_admission_no
  FROM public.debtor_accounts da
  LEFT JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
  WHERE da.id = v_instr.debtor_id AND da.school_id = p_school_id;

  IF v_debtor.application_id IS NOT NULL THEN
    SELECT * INTO v_app FROM public.applications
    WHERE id = v_debtor.application_id AND school_id = p_school_id
    FOR UPDATE;
    v_applicant_name := v_app.applicant_name;
  END IF;

  v_receipt_snapshot := jsonb_build_object(
    'series', v_series,
    'serial', v_serial,
    'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'),
    'issuedAt', now(),
    'settledAt', v_credit.settled_at,
    'postedDate', v_posted_date,
    'mode', v_mode,
    'amountPaise', v_credit.amount_paise,
    'allocatedPaise', v_allocated_sum,
    'unappliedCreditPaise', v_unapplied,
    'allocations', v_instr.proposed_allocations,
    'studentName', v_student_name,
    'admissionNo', v_admission_no,
    'applicantName', v_applicant_name,
    'applicationRef', v_app.reference_code,
    'maskedRef', right(v_claim.normalized_ref, 4),
    'issuerProfileId', v_actor
  );

  INSERT INTO public.receipts (school_id, payment_id, series, serial, snapshot)
  VALUES (p_school_id, v_payment_id, v_series, v_serial, v_receipt_snapshot)
  RETURNING id INTO v_receipt_id;

  -- 12. Transition claim & instruction
  UPDATE public.payment_claims
  SET status = 'verified',
      reviewed_by = v_actor,
      review_reason = p_review_reason,
      matched_credit_id = v_credit.id,
      version = version + 1,
      updated_at = now()
  WHERE id = v_claim.id AND school_id = p_school_id;

  UPDATE public.payment_instructions
  SET status = 'settled'
  WHERE id = v_instr.id AND school_id = p_school_id;

  UPDATE public.bank_credits
  SET exception_state = 'resolved',
      exception_resolution = COALESCE(exception_resolution, 'Matched to claim ' || v_claim.tracking_code),
      resolved_by = v_actor,
      resolved_at = now()
  WHERE id = v_credit.id AND school_id = p_school_id;

  -- 13. Applicant fee gate: clear applications.payment_verified_at ONLY when exact required obligation is met!
  IF v_debtor.application_id IS NOT NULL AND v_app.id IS NOT NULL THEN
    SELECT COALESCE(SUM(app_private.invoice_net_paid_paise(p_school_id, i.id)), 0)
    INTO v_app_paid
    FROM public.invoices i
    WHERE i.school_id = p_school_id
      AND i.debtor_id = v_debtor.id
      AND i.source_type = 'admission'
      AND i.state <> 'void';

    IF v_app.payment_required_paise > 0 AND v_app_paid >= v_app.payment_required_paise AND v_app.payment_verified_at IS NULL THEN
      UPDATE public.applications
      SET payment_verified_at = now(),
          status = CASE WHEN status = 'payment_pending' THEN 'accepted' ELSE status END
      WHERE id = v_app.id AND school_id = p_school_id;

      INSERT INTO public.application_events (
        school_id, application_id, actor_profile_id, from_status, to_status, is_family_visible, reason, payload
      ) VALUES (
        p_school_id, v_app.id, v_actor, v_app.status,
        CASE WHEN v_app.status = 'payment_pending' THEN 'accepted' ELSE v_app.status END,
        true,
        'Admission fee verified by school accounts. Official receipt issued.',
        jsonb_build_object('receiptId', v_receipt_id, 'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'))
      );
    ELSE
      INSERT INTO public.application_events (
        school_id, application_id, actor_profile_id, from_status, to_status, is_family_visible, reason, payload
      ) VALUES (
        p_school_id, v_app.id, v_actor, v_app.status, v_app.status, true,
        'Payment verified and receipt issued.',
        jsonb_build_object('receiptId', v_receipt_id, 'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'))
      );
    END IF;
  END IF;

  -- 14. Append-only audit event (zero full references or bank details logged!)
  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, reason, request_id, redacted_diff
  ) VALUES (
    p_school_id, v_actor, 'finance.claim.verified', 'payment_claim', v_claim.id::text,
    p_review_reason, p_request_id,
    jsonb_build_object(
      'paymentId', v_payment_id,
      'receiptId', v_receipt_id,
      'receiptSerial', v_serial,
      'mode', v_mode,
      'amountPaise', v_credit.amount_paise,
      'unappliedCreditPaise', v_unapplied
    )
  );

  -- 15. Transactional in-app notification ONLY when a profile submitter exists (safe for applicant claims!)
  IF v_claim.submitted_by IS NOT NULL THEN
    INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
    VALUES (
      p_school_id, v_claim.submitted_by, 'payment.posted',
      'Payment verified — receipt issued',
      'Your payment for tracking code ' || v_claim.tracking_code || ' has been verified.',
      '/api/v1/receipts/' || v_receipt_id::text
    );

    INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, channel, template_key, payload, status)
    VALUES (
      p_school_id, v_event_id, v_claim.submitted_by, 'in_app', 'payment.posted',
      jsonb_build_object('trackingCode', v_claim.tracking_code, 'receiptId', v_receipt_id), 'delivered'
    );
  END IF;

  v_result := jsonb_build_object(
    'replayed', false,
    'paymentId', v_payment_id,
    'receiptId', v_receipt_id,
    'series', v_series,
    'serial', v_serial,
    'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'),
    'mode', v_mode,
    'amountPaise', v_credit.amount_paise,
    'unappliedCreditPaise', v_unapplied,
    'snapshot', v_receipt_snapshot
  );

  IF p_idempotency_key IS NOT NULL AND p_payload_digest IS NOT NULL THEN
    INSERT INTO app_private.idempotency_keys (
      school_id, actor_profile_id, operation, idempotency_key, payload_digest, response_status, response_body
    ) VALUES (
      p_school_id, v_actor, 'finance.verify_claim', p_idempotency_key, p_payload_digest, 200, v_result
    ) ON CONFLICT DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION app_private.post_verified_payment_claim_v2(uuid, uuid, uuid, integer, text, text, boolean, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.post_verified_payment_claim_v2(uuid, uuid, uuid, integer, text, text, boolean, text, text, text, text) TO service_role;

-- Backwards-compatible delegate for existing internal callers
CREATE OR REPLACE FUNCTION app_private.post_verified_payment_claim(
  p_school_id uuid,
  p_claim_id uuid,
  p_matched_credit_id uuid,
  p_expected_version integer,
  p_receipt_series text,
  p_review_reason text,
  p_allow_unapplied_credit boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.post_verified_payment_claim_v2(
    p_school_id, p_claim_id, p_matched_credit_id, p_expected_version,
    p_receipt_series, p_review_reason, p_allow_unapplied_credit,
    p_idempotency_key, p_request_id, NULL, NULL
  );
$$;

-- User-scoped entry point callable ONLY by `authenticated` (Postgres verifies real auth.uid(), AAL2 & session!)
CREATE OR REPLACE FUNCTION public.finance_post_verified_claim(
  p_school_id uuid,
  p_claim_id uuid,
  p_matched_credit_id uuid,
  p_expected_version integer,
  p_receipt_series text,
  p_review_reason text,
  p_allow_unapplied_credit boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL,
  p_request_id text DEFAULT NULL,
  p_payload_digest text DEFAULT NULL,
  p_manual_ref_confirm_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF app_private.current_profile_id() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'SESSION_REVOKED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() THEN
    RAISE EXCEPTION 'MFA_AAL2_REQUIRED' USING ERRCODE = '42501';
  END IF;
  RETURN app_private.post_verified_payment_claim_v2(
    p_school_id, p_claim_id, p_matched_credit_id, p_expected_version,
    p_receipt_series, p_review_reason, p_allow_unapplied_credit,
    p_idempotency_key, p_request_id, p_payload_digest, p_manual_ref_confirm_note
  );
END;
$$;
REVOKE ALL ON FUNCTION public.finance_post_verified_claim(uuid, uuid, uuid, integer, text, text, boolean, text, text, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_post_verified_claim(uuid, uuid, uuid, integer, text, text, boolean, text, text, text, text) TO authenticated;

-- ─── 7. Counter Cash, Cheque, Reversal, Refund, Credit Apply & Period Close RPCs ─

CREATE OR REPLACE FUNCTION public.finance_record_counter_cash(
  p_school_id uuid,
  p_cash_session_id uuid,
  p_debtor_id uuid,
  p_amount_paise bigint,
  p_allocations jsonb,
  p_allow_unapplied_credit boolean,
  p_receipt_series text,
  p_note text,
  p_idempotency_key text,
  p_payload_digest text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_sess public.cash_sessions%ROWTYPE;
  v_idem jsonb;
  v_alloc jsonb;
  v_inv public.invoices%ROWTYPE;
  v_inv_id uuid;
  v_amt bigint;
  v_sum bigint := 0;
  v_inv_paid bigint;
  v_inv_net bigint;
  v_unapplied bigint;
  v_seen uuid[] := ARRAY[]::uuid[];
  v_payment_id uuid;
  v_serial bigint;
  v_receipt_id uuid;
  v_journal_id uuid;
  v_posted_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_series text := COALESCE(NULLIF(trim(p_receipt_series), ''), 'SKP-CSH-' || to_char(v_posted_date, 'YYYY'));
  v_snap jsonb;
  v_res jsonb;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT app_private.has_capability(p_school_id, 'fees.collect') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
  END IF;
  IF app_private.is_period_closed(p_school_id, v_posted_date) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  v_idem := app_private.assert_or_get_idempotency(p_school_id, v_actor, 'finance.counter_cash', p_idempotency_key, p_payload_digest);
  IF v_idem IS NOT NULL THEN RETURN v_idem || jsonb_build_object('replayed', true); END IF;

  SELECT * INTO v_sess FROM public.cash_sessions
  WHERE id = p_cash_session_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND OR v_sess.status <> 'open' OR v_sess.cashier_profile_id <> v_actor THEN
    RAISE EXCEPTION 'CASH_SESSION_NOT_OPEN' USING ERRCODE = '22023';
  END IF;

  FOR v_alloc IN SELECT value FROM jsonb_array_elements(COALESCE(p_allocations, '[]'::jsonb)) ORDER BY (value->>'invoiceId') LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_amt := (v_alloc->>'amountPaise')::bigint;
    IF v_inv_id = ANY(v_seen) THEN RAISE EXCEPTION 'DUPLICATE_INVOICE_ALLOCATION' USING ERRCODE = '22023'; END IF;
    v_seen := array_append(v_seen, v_inv_id);
    IF v_amt IS NULL OR v_amt <= 0 THEN RAISE EXCEPTION 'INVALID_ALLOCATION_AMOUNT' USING ERRCODE = '22023'; END IF;
    SELECT * INTO v_inv FROM public.invoices WHERE id = v_inv_id AND school_id = p_school_id AND debtor_id = p_debtor_id FOR UPDATE;
    IF NOT FOUND OR v_inv.state = 'void' THEN RAISE EXCEPTION 'INVOICE_NOT_ELIGIBLE' USING ERRCODE = '22023'; END IF;
    v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, v_inv_id);
    v_inv_net := GREATEST(0::bigint, v_inv.total_paise - v_inv.concession_paise);
    IF v_inv_paid + v_amt > v_inv_net THEN RAISE EXCEPTION 'ALLOCATION_EXCEEDS_BALANCE' USING ERRCODE = '22023'; END IF;
    v_sum := v_sum + v_amt;
  END LOOP;

  IF v_sum > p_amount_paise THEN RAISE EXCEPTION 'ALLOCATIONS_EXCEED_PAYMENT' USING ERRCODE = '22023'; END IF;
  v_unapplied := p_amount_paise - v_sum;
  IF v_unapplied > 0 AND NOT COALESCE(p_allow_unapplied_credit, false) THEN
    RAISE EXCEPTION 'OVERPAYMENT_POLICY_REQUIRED' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.payments (
    school_id, debtor_id, mode, amount_paise, unapplied_credit_paise, settled_at, posted_by, cash_session_id, reference_masked
  ) VALUES (
    p_school_id, p_debtor_id, 'cash', p_amount_paise, v_unapplied, v_posted_date, v_actor, p_cash_session_id, 'CASH'
  ) RETURNING id INTO v_payment_id;

  FOR v_alloc IN SELECT value FROM jsonb_array_elements(COALESCE(p_allocations, '[]'::jsonb)) LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_amt := (v_alloc->>'amountPaise')::bigint;
    INSERT INTO public.payment_allocations (school_id, payment_id, invoice_id, amount_paise)
    VALUES (p_school_id, v_payment_id, v_inv_id, v_amt);
    v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, v_inv_id);
    UPDATE public.invoices
    SET state = CASE WHEN v_inv_paid >= GREATEST(0::bigint, total_paise - concession_paise) AND GREATEST(0::bigint, total_paise - concession_paise) > 0 THEN 'paid'
                     WHEN v_inv_paid > 0 THEN 'partial' ELSE 'open' END,
        version = version + 1, updated_at = now()
    WHERE id = v_inv_id AND school_id = p_school_id;
  END LOOP;

  UPDATE public.cash_sessions
  SET expected_closing_paise = expected_closing_paise + p_amount_paise, version = version + 1
  WHERE id = p_cash_session_id AND school_id = p_school_id;

  INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, settled_date, memo, posted_by)
  VALUES (p_school_id, 'CSH-' || v_payment_id::text, 'payment', v_payment_id, v_posted_date, v_posted_date, COALESCE(p_note, 'Counter cash receipt'), v_actor)
  RETURNING id INTO v_journal_id;
  INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
  VALUES (p_school_id, v_journal_id, 'CASH_ON_HAND', p_amount_paise, 0);
  IF v_sum > 0 THEN
    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES (p_school_id, v_journal_id, 'ACCOUNTS_RECEIVABLE', 0, v_sum);
  END IF;
  IF v_unapplied > 0 THEN
    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES (p_school_id, v_journal_id, 'UNAPPLIED_CREDIT', 0, v_unapplied);
  END IF;

  INSERT INTO public.receipt_sequences (school_id, series, last_serial) VALUES (p_school_id, v_series, 0)
  ON CONFLICT (school_id, series) DO NOTHING;
  UPDATE public.receipt_sequences SET last_serial = last_serial + 1
  WHERE school_id = p_school_id AND series = v_series RETURNING last_serial INTO v_serial;

  v_snap := jsonb_build_object(
    'series', v_series, 'serial', v_serial,
    'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'),
    'mode', 'cash', 'issuedAt', now(), 'settledAt', v_posted_date, 'postedDate', v_posted_date,
    'amountPaise', p_amount_paise, 'allocatedPaise', v_sum, 'unappliedCreditPaise', v_unapplied,
    'allocations', p_allocations, 'maskedRef', 'CASH', 'issuerProfileId', v_actor
  );
  INSERT INTO public.receipts (school_id, payment_id, series, serial, snapshot)
  VALUES (p_school_id, v_payment_id, v_series, v_serial, v_snap) RETURNING id INTO v_receipt_id;

  v_res := jsonb_build_object(
    'replayed', false, 'paymentId', v_payment_id, 'receiptId', v_receipt_id,
    'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'),
    'amountPaise', p_amount_paise, 'unappliedCreditPaise', v_unapplied, 'snapshot', v_snap
  );

  IF p_idempotency_key IS NOT NULL AND p_payload_digest IS NOT NULL THEN
    INSERT INTO app_private.idempotency_keys (school_id, actor_profile_id, operation, idempotency_key, payload_digest, response_status, response_body)
    VALUES (p_school_id, v_actor, 'finance.counter_cash', p_idempotency_key, p_payload_digest, 200, v_res)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN v_res;
END;
$$;
REVOKE ALL ON FUNCTION public.finance_record_counter_cash(uuid, uuid, uuid, bigint, jsonb, boolean, text, text, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_record_counter_cash(uuid, uuid, uuid, bigint, jsonb, boolean, text, text, text, text) TO authenticated;

-- Invoice-scoped partial multi-invoice reversal posting (maker-checker!)
CREATE OR REPLACE FUNCTION public.finance_approve_reversal(
  p_school_id uuid,
  p_reversal_id uuid,
  p_action text, -- 'approve_and_post' | 'decline'
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_rev public.reversals%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_ra RECORD;
  v_orig_alloc bigint;
  v_already_rev bigint;
  v_ra_sum bigint := 0;
  v_inv_paid bigint;
  v_journal_id uuid;
  v_posted_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT app_private.has_capability(p_school_id, 'fees.reverse') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_rev FROM public.reversals WHERE id = p_reversal_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REVERSAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_rev.status = 'posted' THEN
    RETURN jsonb_build_object('replayed', true, 'reversalId', v_rev.id, 'status', 'posted');
  END IF;
  IF v_rev.created_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'decline' THEN
    UPDATE public.reversals SET status = 'declined', approved_by = v_actor, approved_at = now(), decline_reason = p_note
    WHERE id = v_rev.id AND school_id = p_school_id;
    RETURN jsonb_build_object('reversalId', v_rev.id, 'status', 'declined');
  END IF;

  IF app_private.is_period_closed(p_school_id, v_posted_date) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = v_rev.payment_id AND school_id = p_school_id FOR UPDATE;

  -- Check cumulative limits per invoice in reversal_allocations!
  FOR v_ra IN SELECT * FROM public.reversal_allocations WHERE school_id = p_school_id AND reversal_id = v_rev.id ORDER BY invoice_id LOOP
    SELECT COALESCE(SUM(amount_paise), 0) INTO v_orig_alloc
    FROM public.payment_allocations
    WHERE school_id = p_school_id AND payment_id = v_pay.id AND invoice_id = v_ra.invoice_id;

    SELECT COALESCE(SUM(ra2.amount_paise), 0) INTO v_already_rev
    FROM public.reversal_allocations ra2
    JOIN public.reversals r2 ON r2.id = ra2.reversal_id AND r2.school_id = ra2.school_id
    WHERE ra2.school_id = p_school_id AND r2.payment_id = v_pay.id AND ra2.invoice_id = v_ra.invoice_id AND r2.posted_at IS NOT NULL;

    IF v_already_rev + v_ra.amount_paise > v_orig_alloc THEN
      RAISE EXCEPTION 'REVERSAL_EXCEEDS_ALLOCATION' USING ERRCODE = '22023';
    END IF;
    v_ra_sum := v_ra_sum + v_ra.amount_paise;
  END LOOP;

  IF v_ra_sum <> v_rev.amount_paise THEN
    RAISE EXCEPTION 'REVERSAL_ALLOCATION_SUM_MISMATCH' USING ERRCODE = '22023';
  END IF;

  UPDATE public.reversals SET status = 'posted', approved_by = v_actor, approved_at = now(), posted_at = now()
  WHERE id = v_rev.id AND school_id = p_school_id;

  FOR v_ra IN SELECT * FROM public.reversal_allocations WHERE school_id = p_school_id AND reversal_id = v_rev.id LOOP
    v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, v_ra.invoice_id);
    UPDATE public.invoices
    SET state = CASE WHEN v_inv_paid >= GREATEST(0::bigint, total_paise - concession_paise) AND GREATEST(0::bigint, total_paise - concession_paise) > 0 THEN 'paid'
                     WHEN v_inv_paid > 0 THEN 'partial' ELSE 'open' END,
        version = version + 1, updated_at = now()
    WHERE id = v_ra.invoice_id AND school_id = p_school_id;
  END LOOP;

  INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, memo, posted_by)
  VALUES (p_school_id, 'REV-' || v_rev.id::text, 'reversal', v_rev.id, v_posted_date, v_rev.reason, v_actor)
  RETURNING id INTO v_journal_id;
  INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
  VALUES (p_school_id, v_journal_id, 'ACCOUNTS_RECEIVABLE', v_rev.amount_paise, 0),
         (p_school_id, v_journal_id, CASE WHEN v_pay.mode = 'cash' THEN 'CASH_ON_HAND' ELSE 'BANK_CLEARING' END, 0, v_rev.amount_paise);

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'finance.reversal.posted', 'reversal', v_rev.id::text, v_rev.reason,
          jsonb_build_object('paymentId', v_pay.id, 'amountPaise', v_rev.amount_paise));

  RETURN jsonb_build_object('replayed', false, 'reversalId', v_rev.id, 'status', 'posted');
END;
$$;
REVOKE ALL ON FUNCTION public.finance_approve_reversal(uuid, uuid, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_approve_reversal(uuid, uuid, text, text) TO authenticated;

-- 3-step distinct-person refund lifecycle (request -> approve -> confirm unique bank debit!)
CREATE OR REPLACE FUNCTION public.finance_advance_refund(
  p_school_id uuid,
  p_refund_id uuid,
  p_action text, -- 'approve' | 'decline' | 'confirm_debit'
  p_bank_debit_ref text DEFAULT NULL,
  p_bank_debited_at date DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_rf public.refunds%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_avail bigint;
  v_journal_id uuid;
  v_posted_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'fees.refund')
    OR app_private.has_capability(p_school_id, 'fees.verify')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_rf FROM public.refunds WHERE id = p_refund_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REFUND_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  IF p_action = 'decline' THEN
    IF v_rf.requested_by = v_actor THEN RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501'; END IF;
    UPDATE public.refunds SET status = 'declined', decline_reason = p_note, approved_by = v_actor, approved_at = now(), version = version + 1
    WHERE id = v_rf.id AND school_id = p_school_id;
    RETURN jsonb_build_object('refundId', v_rf.id, 'status', 'declined');
  END IF;

  IF p_action = 'approve' THEN
    IF v_rf.status = 'approved' THEN RETURN jsonb_build_object('replayed', true, 'refundId', v_rf.id, 'status', 'approved'); END IF;
    IF v_rf.status <> 'requested' THEN RAISE EXCEPTION 'INVALID_REFUND_STATE' USING ERRCODE = '22023'; END IF;
    IF NOT app_private.has_capability(p_school_id, 'fees.refund') THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501'; END IF;
    IF v_rf.requested_by = v_actor THEN RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501'; END IF;

    -- Lock debtor & payment to verify available balance (no over-refunds!)
    SELECT * INTO v_pay FROM public.payments WHERE id = v_rf.payment_id AND school_id = p_school_id FOR UPDATE;
    IF v_rf.unapplied_credit_only THEN
      v_avail := app_private.debtor_available_credit_paise(p_school_id, v_pay.debtor_id);
      IF v_rf.amount_paise > v_avail THEN
        RAISE EXCEPTION 'INSUFFICIENT_UNAPPLIED_CREDIT' USING ERRCODE = '22023';
      END IF;
    END IF;

    -- Approval alone MUST NOT reduce cash/bank totals or create a journal!
    UPDATE public.refunds SET status = 'approved', approved_by = v_actor, approved_at = now(), version = version + 1
    WHERE id = v_rf.id AND school_id = p_school_id;
    RETURN jsonb_build_object('replayed', false, 'refundId', v_rf.id, 'status', 'approved');
  END IF;

  IF p_action = 'confirm_debit' THEN
    IF v_rf.status = 'refunded' THEN
      IF upper(trim(v_rf.bank_debit_ref)) = upper(trim(COALESCE(p_bank_debit_ref, ''))) THEN
        RETURN jsonb_build_object('replayed', true, 'refundId', v_rf.id, 'status', 'refunded');
      END IF;
      RAISE EXCEPTION 'REFUND_ALREADY_COMPLETED' USING ERRCODE = '23505';
    END IF;
    IF v_rf.status <> 'approved' THEN RAISE EXCEPTION 'REFUND_NOT_APPROVED' USING ERRCODE = '22023'; END IF;
    IF v_rf.requested_by = v_actor OR v_rf.approved_by = v_actor THEN
      RAISE EXCEPTION 'DISTINCT_REFUND_PERSON_REQUIRED' USING ERRCODE = '42501';
    END IF;
    IF NULLIF(trim(COALESCE(p_bank_debit_ref, '')), '') IS NULL OR p_bank_debited_at IS NULL THEN
      RAISE EXCEPTION 'BANK_DEBIT_DETAILS_REQUIRED' USING ERRCODE = '22023';
    END IF;
    IF app_private.is_period_closed(p_school_id, v_posted_date) THEN
      RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_pay FROM public.payments WHERE id = v_rf.payment_id AND school_id = p_school_id FOR UPDATE;
    IF v_rf.unapplied_credit_only THEN
      v_avail := app_private.debtor_available_credit_paise(p_school_id, v_pay.debtor_id);
      IF v_rf.amount_paise > v_avail THEN
        RAISE EXCEPTION 'INSUFFICIENT_UNAPPLIED_CREDIT' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.debtor_credit_usages (
        school_id, debtor_id, source_payment_id, usage_type, refund_id, amount_paise, created_by
      ) VALUES (
        p_school_id, v_pay.debtor_id, v_pay.id, 'refunded', v_rf.id, v_rf.amount_paise, v_actor
      );
    END IF;

    UPDATE public.refunds
    SET status = 'refunded',
        bank_debit_ref = upper(trim(p_bank_debit_ref)),
        bank_debited_at = p_bank_debited_at,
        debit_confirmed_by = v_actor,
        debit_confirmed_at = now(),
        version = version + 1
    WHERE id = v_rf.id AND school_id = p_school_id;

    -- Balanced refund journal posted ONLY upon confirmed bank debit!
    INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, settled_date, memo, posted_by)
    VALUES (p_school_id, 'RFD-' || v_rf.id::text, 'refund', v_rf.id, v_posted_date, p_bank_debited_at, v_rf.reason, v_actor)
    RETURNING id INTO v_journal_id;
    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES (p_school_id, v_journal_id, CASE WHEN v_rf.unapplied_credit_only THEN 'UNAPPLIED_CREDIT' ELSE 'ACCOUNTS_RECEIVABLE' END, v_rf.amount_paise, 0),
           (p_school_id, v_journal_id, 'BANK_CLEARING', 0, v_rf.amount_paise);

    INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
    VALUES (p_school_id, v_actor, 'finance.refund.confirmed', 'refund', v_rf.id::text, v_rf.reason,
            jsonb_build_object('paymentId', v_pay.id, 'amountPaise', v_rf.amount_paise, 'maskedDebitRef', right(upper(trim(p_bank_debit_ref)), 4)));

    RETURN jsonb_build_object('replayed', false, 'refundId', v_rf.id, 'status', 'refunded');
  END IF;

  RAISE EXCEPTION 'INVALID_REFUND_ACTION' USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION public.finance_advance_refund(uuid, uuid, text, text, date, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_advance_refund(uuid, uuid, text, text, date, text) TO authenticated;

-- Close or reopen period atomically
CREATE OR REPLACE FUNCTION public.finance_close_or_reopen_period(
  p_school_id uuid,
  p_action text, -- 'close' | 'reopen'
  p_period_start date,
  p_period_end date,
  p_period_type text,
  p_opening_paise bigint,
  p_closing_paise bigint,
  p_unexplained_variance_paise bigint,
  p_snapshot jsonb,
  p_reopen_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_id uuid;
  v_cp public.close_periods%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT app_private.has_capability(p_school_id, 'fees.close_period') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'reopen' THEN
    IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'REOPEN_REASON_REQUIRED' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_cp FROM public.close_periods WHERE id = p_reopen_id AND school_id = p_school_id FOR UPDATE;
    IF NOT FOUND OR v_cp.status <> 'closed' THEN RAISE EXCEPTION 'PERIOD_NOT_CLOSED' USING ERRCODE = '22023'; END IF;
    UPDATE public.close_periods
    SET status = 'reopened', reopened_by = v_actor, reopened_at = now(), reopen_reason = trim(p_reason), version = version + 1, updated_at = now()
    WHERE id = v_cp.id AND school_id = p_school_id;
    INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason)
    VALUES (p_school_id, v_actor, 'finance.period.reopened', 'close_period', v_cp.id::text, trim(p_reason));
    RETURN jsonb_build_object('periodId', v_cp.id, 'status', 'reopened');
  END IF;

  IF p_period_end < p_period_start THEN RAISE EXCEPTION 'INVALID_PERIOD_RANGE' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.close_periods (
    school_id, period_start, period_end, period_type, opening_paise, closing_paise,
    unexplained_variance_paise, snapshot, status, closed_by
  ) VALUES (
    p_school_id, p_period_start, p_period_end, COALESCE(p_period_type, 'day'),
    COALESCE(p_opening_paise, 0), COALESCE(p_closing_paise, 0),
    COALESCE(p_unexplained_variance_paise, 0), COALESCE(p_snapshot, '{}'::jsonb), 'closed', v_actor
  )
  ON CONFLICT (school_id, period_start, period_end) DO UPDATE
    SET status = 'closed',
        opening_paise = EXCLUDED.opening_paise,
        closing_paise = EXCLUDED.closing_paise,
        unexplained_variance_paise = EXCLUDED.unexplained_variance_paise,
        snapshot = EXCLUDED.snapshot,
        closed_by = v_actor,
        closed_at = now(),
        version = public.close_periods.version + 1,
        updated_at = now()
  RETURNING id INTO v_id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason)
  VALUES (p_school_id, v_actor, 'finance.period.closed', 'close_period', v_id::text, COALESCE(p_reason, 'Accounting period closed'));
  RETURN jsonb_build_object('periodId', v_id, 'status', 'closed');
END;
$$;
REVOKE ALL ON FUNCTION public.finance_close_or_reopen_period(uuid, text, date, date, text, bigint, bigint, bigint, jsonb, uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_close_or_reopen_period(uuid, text, date, date, text, bigint, bigint, bigint, jsonb, uuid, text) TO authenticated;

-- ─── 8. Narrow Applicant Admission Invoice Provisioner (service_role only!) ──

CREATE OR REPLACE FUNCTION public.applicant_ensure_admission_invoice(
  p_school_id uuid,
  p_reference_code text,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_tok public.application_access_tokens%ROWTYPE;
  v_debtor_id uuid;
  v_inv public.invoices%ROWTYPE;
  v_bkey text;
  v_due date;
BEGIN
  SELECT * INTO v_app FROM public.applications
  WHERE school_id = p_school_id AND reference_code = upper(trim(p_reference_code)) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCESS_DENIED' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_tok FROM public.application_access_tokens
  WHERE school_id = p_school_id AND application_id = v_app.id AND token_hash = p_token_hash FOR SHARE;
  IF NOT FOUND OR v_tok.revoked_at IS NOT NULL OR v_tok.failed_attempts >= v_tok.max_attempts OR v_tok.expires_at <= now() THEN
    RAISE EXCEPTION 'ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_app.payment_required_paise, 0) <= 0 THEN
    RETURN jsonb_build_object('applicationId', v_app.id, 'requiredPaise', 0, 'invoice', NULL);
  END IF;

  SELECT id INTO v_debtor_id FROM public.debtor_accounts
  WHERE school_id = p_school_id AND application_id = v_app.id;
  IF NOT FOUND THEN
    INSERT INTO public.debtor_accounts (school_id, application_id)
    VALUES (p_school_id, v_app.id) RETURNING id INTO v_debtor_id;
  END IF;

  v_bkey := 'ADM-APP-' || v_app.id::text;
  v_due := COALESCE((v_app.submitted_at AT TIME ZONE 'Asia/Kolkata')::date, (now() AT TIME ZONE 'Asia/Kolkata')::date) + 14;

  SELECT * INTO v_inv FROM public.invoices
  WHERE school_id = p_school_id AND billing_key = v_bkey;
  IF NOT FOUND THEN
    INSERT INTO public.invoices (
      school_id, debtor_id, academic_year_id, billing_key, due_date,
      total_paise, concession_paise, state, source_type, period_label, description
    ) VALUES (
      p_school_id, v_debtor_id, v_app.academic_year_id, v_bkey, v_due,
      v_app.payment_required_paise, 0, 'open', 'admission', 'Admission', 'Admission application fee'
    ) RETURNING * INTO v_inv;

    INSERT INTO public.invoice_lines (school_id, invoice_id, fee_head, description, amount_paise)
    VALUES (p_school_id, v_inv.id, 'Admission Fee', 'Required admission fee snapshot (' || v_app.reference_code || ')', v_app.payment_required_paise);
  END IF;

  RETURN jsonb_build_object(
    'applicationId', v_app.id,
    'debtorId', v_debtor_id,
    'requiredPaise', v_app.payment_required_paise,
    'paymentVerifiedAt', v_app.payment_verified_at,
    'invoiceId', v_inv.id,
    'dueDate', v_inv.due_date,
    'totalPaise', v_inv.total_paise,
    'netPaidPaise', app_private.invoice_net_paid_paise(p_school_id, v_inv.id),
    'state', v_inv.state
  );
END;
$$;
REVOKE ALL ON FUNCTION public.applicant_ensure_admission_invoice(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.applicant_ensure_admission_invoice(uuid, text, text) TO service_role;

-- ─── 9. RLS Policies & Least-Privilege Grants on All New Finance Tables ───────

ALTER TABLE public.billing_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_proof_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statement_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statement_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cheque_instruments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debtor_credit_usages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "billing_batches_select_finance" ON public.billing_batches
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.read') OR app_private.has_capability(school_id, 'fees.generate'));

CREATE POLICY "invoice_adjustments_select_finance" ON public.invoice_adjustments
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.read') OR app_private.has_capability(school_id, 'fees.generate'));

CREATE POLICY "proof_intents_select_scoped" ON public.payment_proof_intents
  FOR SELECT TO authenticated
  USING (
    uploader_profile_id = app_private.current_profile_id()
    OR app_private.has_finance_verify(school_id)
  );

CREATE POLICY "statement_batches_select_finance" ON public.statement_batches
  FOR SELECT TO authenticated
  USING (app_private.has_finance_verify(school_id) OR app_private.has_capability(school_id, 'fees.collect'));

CREATE POLICY "statement_rows_select_finance" ON public.statement_rows
  FOR SELECT TO authenticated
  USING (app_private.has_finance_verify(school_id) OR app_private.has_capability(school_id, 'fees.collect'));

CREATE POLICY "cash_sessions_select_finance" ON public.cash_sessions
  FOR SELECT TO authenticated
  USING (
    cashier_profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'fees.close_period')
    OR app_private.has_capability(school_id, 'reports.management')
  );

CREATE POLICY "cash_handovers_select_finance" ON public.cash_handovers
  FOR SELECT TO authenticated
  USING (
    handed_over_by = app_private.current_profile_id()
    OR received_by = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'fees.close_period')
  );

CREATE POLICY "cheques_select_finance" ON public.cheque_instruments
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.collect') OR app_private.has_finance_verify(school_id));

CREATE POLICY "credit_usages_select_finance" ON public.debtor_credit_usages
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'fees.read')
    AND (
      app_private.has_capability(school_id, 'fees.verify')
      OR app_private.has_capability(school_id, 'reports.management')
      OR EXISTS (
        SELECT 1 FROM public.debtor_accounts da
        JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
        WHERE da.id = debtor_credit_usages.debtor_id AND da.school_id = debtor_credit_usages.school_id
          AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(da.school_id, s.id, 'finance'))
      )
    )
  );

CREATE POLICY "expense_vouchers_select_finance" ON public.expense_vouchers
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.read') OR app_private.has_capability(school_id, 'reports.management'));

CREATE POLICY "vendor_payments_select_finance" ON public.vendor_payments
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.read') OR app_private.has_capability(school_id, 'reports.management'));

CREATE POLICY "budgets_select_finance" ON public.budgets
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.read') OR app_private.has_capability(school_id, 'reports.management'));

-- Also add missing SELECT policies for earlier finance tables that only had RLS ON with zero policies
DROP POLICY IF EXISTS "debtor_accounts_select_scoped" ON public.debtor_accounts;
CREATE POLICY "debtor_accounts_select_scoped" ON public.debtor_accounts
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'fees.read')
    AND (
      app_private.has_capability(school_id, 'fees.verify')
      OR app_private.has_capability(school_id, 'fees.collect')
      OR app_private.has_capability(school_id, 'reports.management')
      OR EXISTS (
        SELECT 1 FROM public.students s
        WHERE s.id = debtor_accounts.student_id AND s.school_id = debtor_accounts.school_id
          AND (s.profile_id = app_private.current_profile_id() OR app_private.has_guardian_scope(debtor_accounts.school_id, s.id, 'finance'))
      )
    )
  );

DROP POLICY IF EXISTS "invoice_lines_select_scoped" ON public.invoice_lines;
CREATE POLICY "invoice_lines_select_scoped" ON public.invoice_lines
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_lines.invoice_id AND i.school_id = invoice_lines.school_id
    )
  );

DROP POLICY IF EXISTS "payment_instructions_select_scoped" ON public.payment_instructions;
CREATE POLICY "payment_instructions_select_scoped" ON public.payment_instructions
  FOR SELECT TO authenticated
  USING (
    created_by = app_private.current_profile_id()
    OR app_private.has_finance_verify(school_id)
  );

DROP POLICY IF EXISTS "payment_allocations_select_scoped" ON public.payment_allocations;
CREATE POLICY "payment_allocations_select_scoped" ON public.payment_allocations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.id = payment_allocations.payment_id AND p.school_id = payment_allocations.school_id
    )
  );

DROP POLICY IF EXISTS "reversals_select_finance" ON public.reversals;
CREATE POLICY "reversals_select_finance" ON public.reversals
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.reverse') OR app_private.has_capability(school_id, 'fees.read'));

DROP POLICY IF EXISTS "refunds_select_finance" ON public.refunds;
CREATE POLICY "refunds_select_finance" ON public.refunds
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.refund') OR app_private.has_capability(school_id, 'fees.read'));

DROP POLICY IF EXISTS "close_periods_select_finance" ON public.close_periods;
CREATE POLICY "close_periods_select_finance" ON public.close_periods
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.close_period') OR app_private.has_capability(school_id, 'reports.management'));

-- Strict default-deny Postgres 17 grants (zero anon, zero authenticated DELETE/TRUNCATE!)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'billing_batches',
    'invoice_adjustments',
    'payment_proof_intents',
    'statement_batches',
    'statement_rows',
    'cash_sessions',
    'cash_handovers',
    'cheque_instruments',
    'debtor_credit_usages',
    'expense_vouchers',
    'vendor_payments',
    'budgets',
    'debtor_accounts',
    'payment_destinations',
    'invoices',
    'invoice_lines',
    'payment_instructions',
    'bank_credits',
    'payment_claims',
    'payments',
    'payment_allocations',
    'receipts',
    'receipt_sequences',
    'reversals',
    'reversal_allocations',
    'refunds',
    'close_periods',
    'journal_entries',
    'journal_lines'
  ] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I FROM authenticated', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
  END LOOP;
END $$;

-- Redacted audit trigger for sensitive finance tables (never logs vault account_number_ref or proof keys!)
CREATE OR REPLACE FUNCTION app_private.audit_finance_table_change()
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
  v_changed text[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(k ORDER BY k) INTO v_changed
    FROM (
      SELECT key AS k FROM jsonb_each(to_jsonb(NEW))
      WHERE to_jsonb(NEW)->key IS DISTINCT FROM to_jsonb(OLD)->key
        AND key NOT IN ('updated_at', 'version', 'account_number_ref', 'upi_qr_payload', 'proof_object_key', 'object_key', 'cheque_number_hash')
    ) diff;
  ELSE
    v_changed := ARRAY[lower(TG_OP)];
  END IF;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, redacted_diff)
  VALUES (v_school_id, v_actor, TG_TABLE_NAME || '.' || lower(TG_OP), TG_TABLE_NAME, v_entity_id,
          jsonb_build_object('changedFields', COALESCE(v_changed, ARRAY[]::text[])));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.audit_finance_table_change() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'payment_destinations',
    'billing_batches',
    'invoice_adjustments',
    'statement_batches',
    'cash_sessions',
    'cash_handovers',
    'cheque_instruments',
    'expense_vouchers',
    'vendor_payments',
    'budgets'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_fin_audit_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_fin_audit_%I AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_private.audit_finance_table_change()',
      t, t
    );
  END LOOP;
END $$;

-- ─── 10. Additional Finance RPCs (Destination Approve, Cheque, Credit Apply, Policies) ─

-- Fix RLS read visibility for fees.read / reports.management on earlier finance tables
DROP POLICY IF EXISTS "invoices_select_scoped" ON public.invoices;
CREATE POLICY "invoices_select_scoped" ON public.invoices
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'finance.claim.review')
    OR app_private.has_capability(school_id, 'fees.verify')
    OR app_private.has_capability(school_id, 'fees.read')
    AND (
      app_private.has_capability(school_id, 'fees.generate')
      OR app_private.has_capability(school_id, 'fees.collect')
      OR app_private.has_capability(school_id, 'reports.management')
      OR EXISTS (
        SELECT 1 FROM public.debtor_accounts da
        JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
        WHERE da.id = invoices.debtor_id AND da.school_id = invoices.school_id
          AND (s.profile_id = app_private.current_profile_id()
               OR app_private.has_guardian_scope(da.school_id, s.id, 'finance'))
      )
    )
  );

DROP POLICY IF EXISTS "payments_select_scoped" ON public.payments;
CREATE POLICY "payments_select_scoped" ON public.payments
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'finance.claim.review')
    OR app_private.has_capability(school_id, 'fees.verify')
    OR app_private.has_capability(school_id, 'fees.collect')
    OR app_private.has_capability(school_id, 'reports.management')
    OR EXISTS (
      SELECT 1 FROM public.debtor_accounts da
      JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
      WHERE da.id = payments.debtor_id AND da.school_id = payments.school_id
        AND (s.profile_id = app_private.current_profile_id()
             OR app_private.has_guardian_scope(da.school_id, s.id, 'finance'))
    )
  );

DROP POLICY IF EXISTS "receipts_select_scoped" ON public.receipts;
CREATE POLICY "receipts_select_scoped" ON public.receipts
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'finance.claim.review')
    OR app_private.has_capability(school_id, 'fees.verify')
    OR app_private.has_capability(school_id, 'fees.collect')
    OR app_private.has_capability(school_id, 'reports.management')
    OR EXISTS (
      SELECT 1 FROM public.payments p
      JOIN public.debtor_accounts da ON da.id = p.debtor_id AND da.school_id = p.school_id
      JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
      WHERE p.id = receipts.payment_id AND p.school_id = receipts.school_id
        AND (s.profile_id = app_private.current_profile_id()
             OR app_private.has_guardian_scope(da.school_id, s.id, 'finance'))
    )
  );

DROP POLICY IF EXISTS "journal_entries_select_accounts" ON public.journal_entries;
CREATE POLICY "journal_entries_select_accounts" ON public.journal_entries
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'finance.claim.review') OR app_private.has_capability(school_id, 'reports.management'));

DROP POLICY IF EXISTS "journal_lines_select_accounts" ON public.journal_lines;
CREATE POLICY "journal_lines_select_accounts" ON public.journal_lines
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'finance.claim.review') OR app_private.has_capability(school_id, 'reports.management'));

-- Independent destination approval / return / emergency disable (maker-checker + AAL2!)
CREATE OR REPLACE FUNCTION public.finance_decide_destination(
  p_school_id uuid,
  p_destination_id uuid,
  p_action text, -- 'approve' | 'return' | 'disable'
  p_expected_version integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_dest public.payment_destinations%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() THEN
    RAISE EXCEPTION 'MFA_AAL2_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_dest FROM public.payment_destinations
  WHERE id = p_destination_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DESTINATION_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_dest.version <> p_expected_version THEN RAISE EXCEPTION 'STALE_VERSION' USING ERRCODE = '40001'; END IF;

  IF p_action = 'disable' THEN
    IF NOT (app_private.has_capability(p_school_id, 'finance.destination.approve') OR app_private.has_capability(p_school_id, 'finance.destination.change')) THEN
      RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
    END IF;
    UPDATE public.payment_destinations
    SET status = 'disabled', disabled_by = v_actor, disabled_at = now(),
        disable_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Emergency disable'),
        version = version + 1, updated_at = now()
    WHERE id = v_dest.id AND school_id = p_school_id;

    -- Alert principal / director / accountant in-app
    INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
    SELECT DISTINCT p_school_id, m.profile_id, 'finance.destination.disabled',
           'Receiving account disabled',
           'Payment destination ' || v_dest.beneficiary_name || ' was disabled: ' || COALESCE(NULLIF(trim(p_reason), ''), 'Emergency action'),
           '/admin/settings/finance/destinations'
    FROM public.memberships m
    JOIN public.roles r ON r.id = m.role_id
    WHERE m.school_id = p_school_id AND m.status = 'active'
      AND r.code IN ('principal', 'director', 'accountant');

    RETURN jsonb_build_object('destinationId', v_dest.id, 'status', 'disabled');
  END IF;

  IF NOT app_private.has_capability(p_school_id, 'finance.destination.approve') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF v_dest.created_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'return' THEN
    IF v_dest.status NOT IN ('in_review', 'draft') THEN RAISE EXCEPTION 'INVALID_DESTINATION_STATE' USING ERRCODE = '22023'; END IF;
    UPDATE public.payment_destinations
    SET status = 'returned', reviewed_by = v_actor, reviewed_at = now(), review_reason = p_reason,
        version = version + 1, updated_at = now()
    WHERE id = v_dest.id AND school_id = p_school_id;
    RETURN jsonb_build_object('destinationId', v_dest.id, 'status', 'returned');
  END IF;

  IF p_action = 'approve' THEN
    IF v_dest.status <> 'in_review' THEN RAISE EXCEPTION 'INVALID_DESTINATION_STATE' USING ERRCODE = '22023'; END IF;
    -- Supersede any prior approved version for same receiving_account_key + branch cleanly
    UPDATE public.payment_destinations
    SET status = 'superseded',
        effective_to = COALESCE(effective_to, v_dest.effective_from - 1),
        version = version + 1, updated_at = now()
    WHERE school_id = p_school_id
      AND receiving_account_key = v_dest.receiving_account_key
      AND COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(v_dest.branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
      AND status = 'approved'
      AND id <> v_dest.id;

    UPDATE public.payment_destinations
    SET status = 'approved', reviewed_by = v_actor, reviewed_at = now(),
        approved_by = v_actor, approved_at = now(), review_reason = p_reason,
        version = version + 1, updated_at = now()
    WHERE id = v_dest.id AND school_id = p_school_id;
    RETURN jsonb_build_object('destinationId', v_dest.id, 'status', 'approved');
  END IF;

  RAISE EXCEPTION 'INVALID_ACTION' USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION public.finance_decide_destination(uuid, uuid, text, integer, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_decide_destination(uuid, uuid, text, integer, text) TO authenticated;

-- Cheque clearance (posts once!) or bounce (leaves zero false paid balance!)
CREATE OR REPLACE FUNCTION public.finance_clear_or_bounce_cheque(
  p_school_id uuid,
  p_cheque_id uuid,
  p_action text, -- 'clear' | 'bounce' | 'cancel'
  p_bank_credit_id uuid DEFAULT NULL,
  p_receipt_series text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_chq public.cheque_instruments%ROWTYPE;
  v_credit public.bank_credits%ROWTYPE;
  v_alloc jsonb;
  v_inv public.invoices%ROWTYPE;
  v_inv_id uuid;
  v_amt bigint;
  v_sum bigint := 0;
  v_inv_paid bigint;
  v_payment_id uuid;
  v_serial bigint;
  v_receipt_id uuid;
  v_journal_id uuid;
  v_posted_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_series text := COALESCE(NULLIF(trim(p_receipt_series), ''), 'SKP-CHQ-' || to_char(v_posted_date, 'YYYY'));
  v_snap jsonb;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000'; END IF;
  IF NOT app_private.has_finance_verify(p_school_id) THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_chq FROM public.cheque_instruments WHERE id = p_cheque_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CHEQUE_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  IF p_action = 'bounce' OR p_action = 'cancel' THEN
    IF v_chq.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_CHEQUE_STATE' USING ERRCODE = '22023'; END IF;
    UPDATE public.cheque_instruments
    SET status = CASE WHEN p_action = 'bounce' THEN 'bounced' ELSE 'cancelled' END,
        bounced_at = now(), bounce_reason = p_reason, version = version + 1, updated_at = now()
    WHERE id = v_chq.id AND school_id = p_school_id;
    RETURN jsonb_build_object('chequeId', v_chq.id, 'status', CASE WHEN p_action = 'bounce' THEN 'bounced' ELSE 'cancelled' END);
  END IF;

  IF v_chq.status = 'cleared' THEN
    RETURN jsonb_build_object('replayed', true, 'chequeId', v_chq.id, 'paymentId', v_chq.payment_id, 'receiptId', v_chq.receipt_id);
  END IF;
  IF v_chq.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_CHEQUE_STATE' USING ERRCODE = '22023'; END IF;
  IF app_private.is_period_closed(p_school_id, v_posted_date) THEN RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_credit FROM public.bank_credits WHERE id = p_bank_credit_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BANK_CREDIT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_credit.amount_paise <> v_chq.amount_paise THEN RAISE EXCEPTION 'AMOUNT_MISMATCH' USING ERRCODE = '22023'; END IF;

  FOR v_alloc IN SELECT value FROM jsonb_array_elements(v_chq.proposed_allocations) ORDER BY (value->>'invoiceId') LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_amt := (v_alloc->>'amountPaise')::bigint;
    SELECT * INTO v_inv FROM public.invoices WHERE id = v_inv_id AND school_id = p_school_id AND debtor_id = v_chq.debtor_id FOR UPDATE;
    IF NOT FOUND OR v_inv.state = 'void' THEN RAISE EXCEPTION 'INVOICE_NOT_ELIGIBLE' USING ERRCODE = '22023'; END IF;
    v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, v_inv_id);
    IF v_inv_paid + v_amt > GREATEST(0::bigint, v_inv.total_paise - v_inv.concession_paise) THEN
      RAISE EXCEPTION 'ALLOCATION_EXCEEDS_BALANCE' USING ERRCODE = '22023';
    END IF;
    v_sum := v_sum + v_amt;
  END LOOP;

  INSERT INTO public.payments (school_id, debtor_id, credit_id, mode, amount_paise, unapplied_credit_paise, settled_at, posted_by, reference_masked)
  VALUES (p_school_id, v_chq.debtor_id, v_credit.id, 'cheque', v_credit.amount_paise, v_credit.amount_paise - v_sum, v_credit.settled_at, v_actor, v_chq.cheque_number_masked)
  RETURNING id INTO v_payment_id;

  FOR v_alloc IN SELECT value FROM jsonb_array_elements(v_chq.proposed_allocations) LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_amt := (v_alloc->>'amountPaise')::bigint;
    INSERT INTO public.payment_allocations (school_id, payment_id, invoice_id, amount_paise)
    VALUES (p_school_id, v_payment_id, v_inv_id, v_amt);
    v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, v_inv_id);
    UPDATE public.invoices
    SET state = CASE WHEN v_inv_paid >= GREATEST(0::bigint, total_paise - concession_paise) AND GREATEST(0::bigint, total_paise - concession_paise) > 0 THEN 'paid'
                     WHEN v_inv_paid > 0 THEN 'partial' ELSE 'open' END,
        version = version + 1, updated_at = now()
    WHERE id = v_inv_id AND school_id = p_school_id;
  END LOOP;

  INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, settled_date, memo, posted_by)
  VALUES (p_school_id, 'CHQ-' || v_payment_id::text, 'payment', v_payment_id, v_posted_date, v_credit.settled_at, COALESCE(p_reason, 'Cleared cheque'), v_actor)
  RETURNING id INTO v_journal_id;
  INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
  VALUES (p_school_id, v_journal_id, 'BANK_CLEARING', v_credit.amount_paise, 0),
         (p_school_id, v_journal_id, 'ACCOUNTS_RECEIVABLE', 0, v_sum);
  IF v_credit.amount_paise > v_sum THEN
    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES (p_school_id, v_journal_id, 'UNAPPLIED_CREDIT', 0, v_credit.amount_paise - v_sum);
  END IF;

  INSERT INTO public.receipt_sequences (school_id, series, last_serial) VALUES (p_school_id, v_series, 0) ON CONFLICT DO NOTHING;
  UPDATE public.receipt_sequences SET last_serial = last_serial + 1 WHERE school_id = p_school_id AND series = v_series RETURNING last_serial INTO v_serial;
  v_snap := jsonb_build_object(
    'series', v_series, 'serial', v_serial, 'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'),
    'mode', 'cheque', 'issuedAt', now(), 'settledAt', v_credit.settled_at, 'postedDate', v_posted_date,
    'amountPaise', v_credit.amount_paise, 'allocatedPaise', v_sum, 'unappliedCreditPaise', v_credit.amount_paise - v_sum,
    'maskedRef', v_chq.cheque_number_masked, 'issuerProfileId', v_actor
  );
  INSERT INTO public.receipts (school_id, payment_id, series, serial, snapshot)
  VALUES (p_school_id, v_payment_id, v_series, v_serial, v_snap) RETURNING id INTO v_receipt_id;

  UPDATE public.cheque_instruments
  SET status = 'cleared', cleared_by = v_actor, cleared_at = now(), bank_credit_id = v_credit.id,
      payment_id = v_payment_id, receipt_id = v_receipt_id, version = version + 1, updated_at = now()
  WHERE id = v_chq.id AND school_id = p_school_id;

  RETURN jsonb_build_object('replayed', false, 'chequeId', v_chq.id, 'paymentId', v_payment_id, 'receiptId', v_receipt_id, 'status', 'cleared');
END;
$$;
REVOKE ALL ON FUNCTION public.finance_clear_or_bounce_cheque(uuid, uuid, text, uuid, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_clear_or_bounce_cheque(uuid, uuid, text, uuid, text, text) TO authenticated;

-- Apply debtor unapplied credit to an open invoice (balanced journal + prevents double-spending!)
CREATE OR REPLACE FUNCTION public.finance_apply_unapplied_credit(
  p_school_id uuid,
  p_debtor_id uuid,
  p_source_payment_id uuid,
  p_invoice_id uuid,
  p_amount_paise bigint,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_pay public.payments%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_avail bigint;
  v_inv_paid bigint;
  v_inv_net bigint;
  v_usage_id uuid;
  v_journal_id uuid;
  v_posted_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000'; END IF;
  IF NOT app_private.has_finance_verify(p_school_id) THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023'; END IF;
  IF app_private.is_period_closed(p_school_id, v_posted_date) THEN RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_source_payment_id AND school_id = p_school_id AND debtor_id = p_debtor_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id AND school_id = p_school_id AND debtor_id = p_debtor_id FOR UPDATE;
  IF NOT FOUND OR v_inv.state = 'void' THEN RAISE EXCEPTION 'INVOICE_NOT_ELIGIBLE' USING ERRCODE = '22023'; END IF;

  v_avail := app_private.debtor_available_credit_paise(p_school_id, p_debtor_id);
  IF p_amount_paise > v_avail THEN RAISE EXCEPTION 'INSUFFICIENT_UNAPPLIED_CREDIT' USING ERRCODE = '22023'; END IF;

  v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, p_invoice_id);
  v_inv_net := GREATEST(0::bigint, v_inv.total_paise - v_inv.concession_paise);
  IF v_inv_paid + p_amount_paise > v_inv_net THEN RAISE EXCEPTION 'ALLOCATION_EXCEEDS_BALANCE' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.debtor_credit_usages (
    school_id, debtor_id, source_payment_id, usage_type, invoice_id, amount_paise, created_by
  ) VALUES (
    p_school_id, p_debtor_id, p_source_payment_id, 'applied_to_invoice', p_invoice_id, p_amount_paise, v_actor
  ) RETURNING id INTO v_usage_id;

  v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, p_invoice_id);
  UPDATE public.invoices
  SET state = CASE WHEN v_inv_paid >= v_inv_net AND v_inv_net > 0 THEN 'paid'
                   WHEN v_inv_paid > 0 THEN 'partial' ELSE 'open' END,
      version = version + 1, updated_at = now()
  WHERE id = p_invoice_id AND school_id = p_school_id;

  INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, memo, posted_by)
  VALUES (p_school_id, 'CRD-' || v_usage_id::text, 'credit_applied', v_usage_id, v_posted_date, COALESCE(p_reason, 'Unapplied credit applied'), v_actor)
  RETURNING id INTO v_journal_id;
  INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
  VALUES (p_school_id, v_journal_id, 'UNAPPLIED_CREDIT', p_amount_paise, 0),
         (p_school_id, v_journal_id, 'ACCOUNTS_RECEIVABLE', 0, p_amount_paise);

  RETURN jsonb_build_object('usageId', v_usage_id, 'remainingCreditPaise', v_avail - p_amount_paise);
END;
$$;
REVOKE ALL ON FUNCTION public.finance_apply_unapplied_credit(uuid, uuid, uuid, uuid, bigint, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_apply_unapplied_credit(uuid, uuid, uuid, uuid, bigint, text) TO authenticated;
