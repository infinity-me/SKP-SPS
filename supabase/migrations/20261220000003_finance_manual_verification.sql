-- 20261220000003_finance_manual_verification.sql
-- SKP School OS 2.0 — Phase 4: School-Controlled Manual Payment Verification & Ledger (Integer Paise)
-- Zero payment processor integration. Strict maker-checker separation of duties.

CREATE TABLE public.debtor_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  student_id uuid UNIQUE,
  application_id uuid UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((student_id IS NOT NULL) OR (application_id IS NOT NULL)),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, application_id) REFERENCES public.applications(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.payment_destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  version_no integer NOT NULL DEFAULT 1,
  beneficiary_name text NOT NULL,
  bank_name text NOT NULL,
  account_number_masked text NOT NULL,
  account_number_ref text NOT NULL, -- stored encrypted / vault reference
  ifsc_code text NOT NULL,
  upi_id text,
  allowed_modes text[] NOT NULL DEFAULT ARRAY['bank_transfer', 'upi'],
  reference_instructions text NOT NULL,
  help_contact text,
  effective_from date NOT NULL,
  effective_to date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'disabled', 'superseded')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  -- Maker-checker: creator can NEVER self-approve a payment destination!
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  debtor_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  billing_key text NOT NULL,
  due_date date NOT NULL,
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  concession_paise bigint NOT NULL DEFAULT 0 CHECK (concession_paise >= 0 AND concession_paise <= total_paise),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'partial', 'paid', 'void')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, billing_key),
  FOREIGN KEY (school_id, debtor_id) REFERENCES public.debtor_accounts(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  fee_head text NOT NULL,
  description text,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, invoice_id) REFERENCES public.invoices(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.payment_instructions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  debtor_id uuid NOT NULL,
  destination_id uuid NOT NULL,
  instruction_ref text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  proposed_allocations jsonb NOT NULL, -- [{ invoiceId, amountPaise }]
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, instruction_ref),
  FOREIGN KEY (school_id, debtor_id) REFERENCES public.debtor_accounts(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, destination_id) REFERENCES public.payment_destinations(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.bank_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  destination_id uuid NOT NULL,
  source_key text NOT NULL, -- unique per receiving account across imports
  original_ref text,
  normalized_ref text,
  settled_at date NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  imported_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, destination_id, source_key),
  FOREIGN KEY (school_id, destination_id) REFERENCES public.payment_destinations(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_bank_credits_norm_ref ON public.bank_credits (school_id, normalized_ref);

CREATE TABLE public.payment_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  instruction_id uuid NOT NULL,
  tracking_code text NOT NULL,
  original_ref text NOT NULL,
  normalized_ref text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  transfer_date date NOT NULL,
  proof_object_key text,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewing', 'clarification', 'verified', 'rejected', 'withdrawn')),
  submitted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  review_reason text,
  matched_credit_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  -- Maker-checker: submitter cannot verify their own claim
  CHECK (reviewed_by IS NULL OR reviewed_by <> submitted_by),
  UNIQUE (school_id, id),
  UNIQUE (school_id, tracking_code),
  FOREIGN KEY (school_id, instruction_id) REFERENCES public.payment_instructions(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, matched_credit_id) REFERENCES public.bank_credits(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_claims_norm_ref ON public.payment_claims (school_id, normalized_ref);
CREATE INDEX idx_claims_status_age ON public.payment_claims (school_id, status, created_at);

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  debtor_id uuid NOT NULL,
  claim_id uuid UNIQUE,
  credit_id uuid,
  mode text NOT NULL CHECK (mode IN ('bank_transfer', 'upi', 'cash', 'cheque')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  unapplied_credit_paise bigint NOT NULL DEFAULT 0 CHECK (unapplied_credit_paise >= 0),
  settled_at date NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  posted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, debtor_id) REFERENCES public.debtor_accounts(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, claim_id) REFERENCES public.payment_claims(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, credit_id) REFERENCES public.bank_credits(school_id, id) ON DELETE RESTRICT
);

-- One bank credit can be posted AT MOST ONCE!
CREATE UNIQUE INDEX uq_payments_credit_once ON public.payments (school_id, credit_id) WHERE credit_id IS NOT NULL;

CREATE TABLE public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, payment_id) REFERENCES public.payments(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, invoice_id) REFERENCES public.invoices(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  payment_id uuid NOT NULL UNIQUE,
  series text NOT NULL,
  serial bigint NOT NULL CHECK (serial > 0),
  snapshot jsonb NOT NULL, -- immutable issued receipt snapshot
  issued_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, series, serial),
  FOREIGN KEY (school_id, payment_id) REFERENCES public.payments(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  reason text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  posted_at timestamptz,
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  FOREIGN KEY (school_id, payment_id) REFERENCES public.payments(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'refunded', 'declined')),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  bank_debit_ref text,
  bank_debited_at date,
  CHECK (approved_by IS NULL OR approved_by <> requested_by),
  CHECK (status <> 'refunded' OR (bank_debit_ref IS NOT NULL AND bank_debited_at IS NOT NULL)),
  FOREIGN KEY (school_id, payment_id) REFERENCES public.payments(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.close_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  period_start date NOT NULL,
  period_end date NOT NULL,
  opening_paise bigint NOT NULL,
  closing_paise bigint NOT NULL,
  closed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  closed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, period_start, period_end)
);

-- ─── RLS Policies (Default-Deny; Claims NEVER writable to verified directly!) ─
ALTER TABLE public.debtor_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_instructions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.close_periods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invoices_select_scoped" ON public.invoices
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'finance.claim.review')
    OR EXISTS (
      SELECT 1 FROM public.debtor_accounts da
      JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
      WHERE da.id = invoices.debtor_id AND da.school_id = invoices.school_id
        AND (s.profile_id = app_private.current_profile_id()
             OR app_private.has_guardian_scope(da.school_id, s.id, 'finance'))
    )
  );

CREATE POLICY "destinations_select_approved_member" ON public.payment_destinations
  FOR SELECT TO authenticated
  USING (
    (status = 'approved' AND app_private.is_school_member(school_id))
    OR app_private.has_capability(school_id, 'finance.destination.approve')
    OR app_private.has_capability(school_id, 'finance.claim.review')
  );

CREATE POLICY "claims_select_scoped" ON public.payment_claims
  FOR SELECT TO authenticated
  USING (
    submitted_by = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'finance.claim.review')
  );

CREATE POLICY "bank_credits_select_accounts" ON public.bank_credits
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'finance.claim.review'));

CREATE POLICY "payments_select_scoped" ON public.payments
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'finance.claim.review')
    OR EXISTS (
      SELECT 1 FROM public.debtor_accounts da
      JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
      WHERE da.id = payments.debtor_id AND da.school_id = payments.school_id
        AND (s.profile_id = app_private.current_profile_id()
             OR app_private.has_guardian_scope(da.school_id, s.id, 'finance'))
    )
  );

CREATE POLICY "receipts_select_scoped" ON public.receipts
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'finance.claim.review')
    OR EXISTS (
      SELECT 1 FROM public.payments p
      JOIN public.debtor_accounts da ON da.id = p.debtor_id AND da.school_id = p.school_id
      JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
      WHERE p.id = receipts.payment_id AND p.school_id = receipts.school_id
        AND (s.profile_id = app_private.current_profile_id()
             OR app_private.has_guardian_scope(da.school_id, s.id, 'finance'))
    )
  );

-- Note: payment postings happen ONLY via server-side transactional RPC (app_private schema),
-- never by direct client UPDATE on payment_claims/invoices/receipts.
