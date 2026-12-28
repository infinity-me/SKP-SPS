-- 20261230000019_phase4_corrections_and_hardening.sql
-- SKP School OS 2.0 — Phase 4 Corrections & Acceptance (C1, C2, C4, C5)
-- Forward-only additive migration sorting strictly AFTER both:
--   - Repository: 20261229000018_phase4_finance_complete.sql
--   - Hosted:     20261228171058 (phase4_finance_rls_and_ops_rpcs)
-- Zero seed/demo rows inserted. Zero destructive drops of posted ledger rows.
-- Zero anon grants. All public.finance_* RPCs granted strictly to `authenticated`.

-- ─── 1. C1 Schema: Opening Balances, Custody Deposits & Immutable Close Revisions ─

CREATE TABLE IF NOT EXISTS public.opening_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  effective_date date NOT NULL,
  opening_cash_paise bigint NOT NULL DEFAULT 0 CHECK (opening_cash_paise >= 0),
  opening_bank_paise bigint NOT NULL DEFAULT 0 CHECK (opening_bank_paise >= 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_opening_balances_school_date ON public.opening_balances (school_id, effective_date DESC);
CREATE INDEX IF NOT EXISTS idx_opening_balances_branch ON public.opening_balances (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_opening_balances_created_by ON public.opening_balances (created_by);
CREATE INDEX IF NOT EXISTS idx_opening_balances_approved_by ON public.opening_balances (approved_by) WHERE approved_by IS NOT NULL;

-- Custody transfer from physical cash counter to school bank (changes custody, NOT income!)
CREATE TABLE IF NOT EXISTS public.cash_bank_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  cash_session_id uuid,
  deposit_date date NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  bank_slip_ref_masked text NOT NULL,
  bank_slip_ref_hash text NOT NULL,
  note text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  deposited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  verified_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (verified_by IS NULL OR verified_by <> deposited_by),
  UNIQUE (school_id, id),
  UNIQUE (school_id, bank_slip_ref_hash),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, cash_session_id) REFERENCES public.cash_sessions(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cash_bank_deposits_date ON public.cash_bank_deposits (school_id, deposit_date);
CREATE INDEX IF NOT EXISTS idx_cash_bank_deposits_branch ON public.cash_bank_deposits (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cash_bank_deposits_session ON public.cash_bank_deposits (school_id, cash_session_id) WHERE cash_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cash_bank_deposits_dep_by ON public.cash_bank_deposits (deposited_by);
CREATE INDEX IF NOT EXISTS idx_cash_bank_deposits_ver_by ON public.cash_bank_deposits (verified_by) WHERE verified_by IS NOT NULL;

-- Extend close_periods with explicit cash-vs-bank columns & revision counter
ALTER TABLE public.close_periods
  ADD COLUMN IF NOT EXISTS revision_no integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS cash_count_applicable boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cash_count_na_reason text,
  ADD COLUMN IF NOT EXISTS opening_cash_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opening_bank_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expected_cash_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS counted_cash_paise bigint,
  ADD COLUMN IF NOT EXISTS closing_cash_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS closing_bank_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bank_reconciliation_ref text,
  ADD COLUMN IF NOT EXISTS reopen_requested_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reopen_approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reopen_approved_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_close_periods_reopen_req ON public.close_periods (reopen_requested_by) WHERE reopen_requested_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_close_periods_reopen_app ON public.close_periods (reopen_approved_by) WHERE reopen_approved_by IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'close_periods_school_id_id_key') THEN
    ALTER TABLE public.close_periods ADD CONSTRAINT close_periods_school_id_id_key UNIQUE (school_id, id);
  END IF;
END $$;

-- Append-only immutable close snapshot / discrepancy / reopen / reclose history!
CREATE TABLE IF NOT EXISTS public.close_period_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  close_period_id uuid,
  period_start date NOT NULL,
  period_end date NOT NULL,
  period_type text NOT NULL CHECK (period_type IN ('day', 'month')),
  revision_no integer NOT NULL CHECK (revision_no > 0),
  action text NOT NULL CHECK (action IN ('closed', 'reopened', 'reclosed', 'discrepancy_attempt', 'recount')),
  cash_count_applicable boolean NOT NULL DEFAULT true,
  cash_count_na_reason text,
  opening_cash_paise bigint NOT NULL DEFAULT 0,
  opening_bank_paise bigint NOT NULL DEFAULT 0,
  expected_cash_paise bigint NOT NULL DEFAULT 0,
  counted_cash_paise bigint,
  cash_variance_paise bigint,
  closing_cash_paise bigint NOT NULL DEFAULT 0,
  closing_bank_paise bigint NOT NULL DEFAULT 0,
  bank_reconciliation_ref text,
  explanation text,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, close_period_id) REFERENCES public.close_periods(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cpr_period ON public.close_period_revisions (school_id, period_start, period_end, revision_no DESC);
CREATE INDEX IF NOT EXISTS idx_cpr_cp_id ON public.close_period_revisions (school_id, close_period_id) WHERE close_period_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cpr_branch ON public.close_period_revisions (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cpr_actor ON public.close_period_revisions (actor_profile_id);

-- Expand journal_entries source_type for custody transfers, billing accrual & adjustments
ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'payment', 'reversal', 'refund', 'invoice', 'adjustment',
    'expense', 'vendor_payment', 'credit_applied', 'cheque_bounce',
    'opening_balance', 'custody_transfer', 'credit_note', 'fee_adjustment'
  ));

-- ─── 2. C2 Schema: Fee Plan Versioning, Stable Occurrence Keys & Batch Items ─

ALTER TABLE public.fee_plans
  ADD COLUMN IF NOT EXISTS review_reason text,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_fee_plans_reviewed_by ON public.fee_plans (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fee_plans_approved_by ON public.fee_plans (approved_by) WHERE approved_by IS NOT NULL;

ALTER TABLE public.fee_plan_items
  ADD COLUMN IF NOT EXISTS occurrence_code text,
  ADD COLUMN IF NOT EXISTS billing_months integer[],
  ADD COLUMN IF NOT EXISTS effective_from date,
  ADD COLUMN IF NOT EXISTS effective_until date;

UPDATE public.fee_plan_items
SET occurrence_code = upper(regexp_replace(trim(fee_head), '[^A-Za-z0-9]+', '_', 'g'))
WHERE occurrence_code IS NULL;

ALTER TABLE public.invoice_lines
  ADD COLUMN IF NOT EXISTS occurrence_key text;

-- Stable per-pupil per-session occurrence deduplication (immune to label edits & period aliases!)
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_lines_student_occurrence
  ON public.invoice_lines (school_id, occurrence_key)
  WHERE occurrence_key IS NOT NULL;

-- Add credit_note_excess_paise so over-adjusted paid invoices credit debtor_available_credit_paise honestly!
ALTER TABLE public.invoice_adjustments
  ADD COLUMN IF NOT EXISTS credit_note_excess_paise bigint NOT NULL DEFAULT 0 CHECK (credit_note_excess_paise >= 0);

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
    + COALESCE((
      SELECT SUM(ia.credit_note_excess_paise)
      FROM public.invoice_adjustments ia
      JOIN public.invoices i ON i.id = ia.invoice_id AND i.school_id = ia.school_id
      WHERE ia.school_id = p_school_id
        AND i.debtor_id = p_debtor_id
        AND ia.status = 'applied'
        AND ia.credit_note_excess_paise > 0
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

-- Track per-student per-occurrence billing outcomes so failed items resume without duplicating issued rows!
CREATE TABLE IF NOT EXISTS public.billing_batch_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  student_id uuid NOT NULL,
  occurrence_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'issued', 'skipped_existing', 'excluded', 'failed')),
  invoice_id uuid,
  amount_paise bigint NOT NULL DEFAULT 0 CHECK (amount_paise >= 0),
  error_code text,
  error_message text,
  attempt_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, batch_id, student_id, occurrence_key),
  FOREIGN KEY (school_id, batch_id) REFERENCES public.billing_batches(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, invoice_id) REFERENCES public.invoices(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_bbi_batch ON public.billing_batch_items (school_id, batch_id, status);
CREATE INDEX IF NOT EXISTS idx_bbi_student ON public.billing_batch_items (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_bbi_invoice ON public.billing_batch_items (school_id, invoice_id) WHERE invoice_id IS NOT NULL;

-- Ensure vendor_payments links cleanly to journal entries & close dates
CREATE INDEX IF NOT EXISTS idx_vendor_payments_paid_date ON public.vendor_payments (school_id, paid_date);
CREATE INDEX IF NOT EXISTS idx_expense_vouchers_date ON public.expense_vouchers (school_id, expense_date, status);

-- ─── 3. C1 Helpers: Branch-Aware Period Lock & Advisory Lock ─────────────────

CREATE OR REPLACE FUNCTION app_private.lock_finance_period(p_school_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('skp_fin_period:' || p_school_id::text));
$$;
REVOKE ALL ON FUNCTION app_private.lock_finance_period(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.lock_finance_period(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.is_period_closed(p_school_id uuid, p_business_date date, p_branch_id uuid)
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
      AND (cp.branch_id IS NULL OR p_branch_id IS NULL OR cp.branch_id = p_branch_id)
      AND p_business_date BETWEEN cp.period_start AND cp.period_end
  );
$$;
REVOKE ALL ON FUNCTION app_private.is_period_closed(uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_period_closed(uuid, date, uuid) TO authenticated, service_role;

-- ─── 4. C1 Authoritative PostgreSQL Period Summary RPC ───────────────────────

CREATE OR REPLACE FUNCTION public.finance_period_summary(
  p_school_id uuid,
  p_period_start date,
  p_period_end date,
  p_branch_id uuid DEFAULT NULL,
  p_academic_year_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_start_utc timestamptz;
  v_end_excl_utc timestamptz;
  v_open_cash bigint := 0;
  v_open_bank bigint := 0;
  v_open_source text := 'none';
  v_gross_cash bigint := 0;
  v_gross_upi bigint := 0;
  v_gross_bank bigint := 0;
  v_gross_cheque bigint := 0;
  v_rev_cash bigint := 0;
  v_rev_bank bigint := 0;
  v_refunds_debited bigint := 0;
  v_exp_cash bigint := 0;
  v_exp_bank bigint := 0;
  v_custody_deposit bigint := 0;
  v_credit_applied bigint := 0;
  v_credit_available bigint := 0;
  v_unsettled_claims bigint := 0;
  v_unsettled_cheques bigint := 0;
  v_journal_dr bigint := 0;
  v_journal_cr bigint := 0;
  v_has_cash_activity boolean := false;
  v_has_bank_activity boolean := false;
  v_prev_cp RECORD;
  v_ob RECORD;
  v_has_prev_cp boolean := false;
  v_has_ob boolean := false;
  v_expected_cash bigint;
  v_expected_bank bigint;
  v_gross_total bigint;
  v_net_collections bigint;
  v_active_close RECORD;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'fees.read')
    OR app_private.has_capability(p_school_id, 'fees.collect')
    OR app_private.has_capability(p_school_id, 'fees.verify')
    OR app_private.has_capability(p_school_id, 'fees.close_period')
    OR app_private.has_capability(p_school_id, 'reports.management')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_period_start IS NULL OR p_period_end IS NULL OR p_period_end < p_period_start THEN
    RAISE EXCEPTION 'INVALID_PERIOD_RANGE' USING ERRCODE = '22023';
  END IF;

  -- Half-open UTC bounds derived strictly from Asia/Kolkata calendar dates
  v_start_utc := (p_period_start::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_end_excl_utc := ((p_period_end + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');

  -- Opening cash & bank: compare latest prior CLOSED period vs latest approved opening_balances
  -- (an approved opening balance with effective_date > prior close's period_end supersedes an earlier empty/prior close!)
  SELECT cp.closing_cash_paise, cp.closing_bank_paise, cp.period_end, cp.id
  INTO v_prev_cp
  FROM public.close_periods cp
  WHERE cp.school_id = p_school_id
    AND cp.status = 'closed'
    AND (p_branch_id IS NULL OR cp.branch_id IS NULL OR cp.branch_id = p_branch_id)
    AND cp.period_end < p_period_start
  ORDER BY cp.period_end DESC, cp.revision_no DESC
  LIMIT 1;
  v_has_prev_cp := FOUND;

  SELECT ob.opening_cash_paise, ob.opening_bank_paise, ob.effective_date
  INTO v_ob
  FROM public.opening_balances ob
  WHERE ob.school_id = p_school_id
    AND ob.status = 'approved'
    AND (p_branch_id IS NULL OR ob.branch_id IS NULL OR ob.branch_id = p_branch_id)
    AND ob.effective_date <= p_period_start
  ORDER BY ob.effective_date DESC, ob.approved_at DESC NULLS LAST
  LIMIT 1;
  v_has_ob := FOUND;

  IF v_has_ob AND (NOT v_has_prev_cp OR v_ob.effective_date > v_prev_cp.period_end) THEN
    v_open_cash := v_ob.opening_cash_paise;
    v_open_bank := v_ob.opening_bank_paise;
    v_open_source := 'opening_balance:' || v_ob.effective_date::text;
  ELSIF v_has_prev_cp THEN
    v_open_cash := v_prev_cp.closing_cash_paise;
    v_open_bank := v_prev_cp.closing_bank_paise;
    v_open_source := 'prior_close:' || v_prev_cp.period_end::text;
  END IF;

  -- Gross receipts by posting timestamp in IST half-open UTC interval (NEVER bounded by 50 rows!)
  SELECT
    COALESCE(SUM(CASE WHEN p.mode = 'cash' THEN p.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.mode = 'upi' THEN p.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.mode = 'bank_transfer' THEN p.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.mode = 'cheque' THEN p.amount_paise ELSE 0 END), 0)
  INTO v_gross_cash, v_gross_upi, v_gross_bank, v_gross_cheque
  FROM public.payments p
  WHERE p.school_id = p_school_id
    AND p.posted_at >= v_start_utc
    AND p.posted_at < v_end_excl_utc
    AND (
      p_academic_year_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.payment_allocations pa
        JOIN public.invoices i ON i.id = pa.invoice_id AND i.school_id = pa.school_id
        WHERE pa.payment_id = p.id AND i.academic_year_id = p_academic_year_id
      )
    );

  -- Posted reversals split by cash vs bank
  SELECT
    COALESCE(SUM(CASE WHEN p.mode = 'cash' THEN r.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.mode <> 'cash' THEN r.amount_paise ELSE 0 END), 0)
  INTO v_rev_cash, v_rev_bank
  FROM public.reversals r
  JOIN public.payments p ON p.id = r.payment_id AND p.school_id = r.school_id
  WHERE r.school_id = p_school_id
    AND r.status = 'posted'
    AND r.posted_at IS NOT NULL
    AND r.posted_at >= v_start_utc
    AND r.posted_at < v_end_excl_utc;

  -- Confirmed actual bank refund debits (strictly debit_confirmed_at in IST window!)
  SELECT COALESCE(SUM(rf.amount_paise), 0)
  INTO v_refunds_debited
  FROM public.refunds rf
  WHERE rf.school_id = p_school_id
    AND rf.status = 'refunded'
    AND rf.debit_confirmed_at IS NOT NULL
    AND rf.debit_confirmed_at >= v_start_utc
    AND rf.debit_confirmed_at < v_end_excl_utc;

  -- Paid vendor expenses split by cash vs bank (strictly calendar paid_date in range!)
  SELECT
    COALESCE(SUM(CASE WHEN vp.mode = 'cash' THEN vp.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN vp.mode <> 'cash' THEN vp.amount_paise ELSE 0 END), 0)
  INTO v_exp_cash, v_exp_bank
  FROM public.vendor_payments vp
  WHERE vp.school_id = p_school_id
    AND vp.paid_date BETWEEN p_period_start AND p_period_end;

  -- Custody transfers (cash counter -> bank; zero new income!)
  SELECT COALESCE(SUM(cd.amount_paise), 0)
  INTO v_custody_deposit
  FROM public.cash_bank_deposits cd
  WHERE cd.school_id = p_school_id
    AND cd.status = 'verified'
    AND cd.deposit_date BETWEEN p_period_start AND p_period_end
    AND (p_branch_id IS NULL OR cd.branch_id IS NULL OR cd.branch_id = p_branch_id);

  -- Applied & school-wide available unapplied credit (as of period end)
  SELECT COALESCE(SUM(u.amount_paise), 0)
  INTO v_credit_applied
  FROM public.debtor_credit_usages u
  WHERE u.school_id = p_school_id
    AND u.usage_type = 'applied_to_invoice'
    AND u.created_at >= v_start_utc
    AND u.created_at < v_end_excl_utc;

  SELECT GREATEST(
    0::bigint,
    COALESCE((SELECT SUM(p.unapplied_credit_paise) FROM public.payments p WHERE p.school_id = p_school_id AND p.posted_at < v_end_excl_utc), 0::bigint)
    - COALESCE((SELECT SUM(u.amount_paise) FROM public.debtor_credit_usages u WHERE u.school_id = p_school_id AND u.created_at < v_end_excl_utc), 0::bigint)
  ) INTO v_credit_available;

  -- Unsettled claims & pending cheques
  SELECT COALESCE(SUM(cl.amount_paise), 0)
  INTO v_unsettled_claims
  FROM public.payment_claims cl
  WHERE cl.school_id = p_school_id
    AND cl.status IN ('submitted', 'reviewing', 'clarification')
    AND cl.created_at < v_end_excl_utc;

  SELECT COALESCE(SUM(ch.amount_paise), 0)
  INTO v_unsettled_cheques
  FROM public.cheque_instruments ch
  WHERE ch.school_id = p_school_id
    AND ch.status = 'pending'
    AND ch.cheque_date <= p_period_end;

  -- Complete journal balance across the period (ZERO row truncation!)
  SELECT COALESCE(SUM(jl.debit_paise), 0), COALESCE(SUM(jl.credit_paise), 0)
  INTO v_journal_dr, v_journal_cr
  FROM public.journal_lines jl
  JOIN public.journal_entries je ON je.id = jl.journal_entry_id AND je.school_id = jl.school_id
  WHERE jl.school_id = p_school_id
    AND je.posted_date BETWEEN p_period_start AND p_period_end;

  v_gross_total := v_gross_cash + v_gross_upi + v_gross_bank + v_gross_cheque;
  v_net_collections := v_gross_total - (v_rev_cash + v_rev_bank) - v_refunds_debited;
  v_expected_cash := v_open_cash + v_gross_cash - v_rev_cash - v_exp_cash - v_custody_deposit;
  v_expected_bank := v_open_bank + v_gross_upi + v_gross_bank + v_gross_cheque - v_rev_bank - v_refunds_debited - v_exp_bank + v_custody_deposit;

  v_has_cash_activity := (v_gross_cash > 0 OR v_rev_cash > 0 OR v_exp_cash > 0 OR v_custody_deposit > 0
    OR EXISTS (
      SELECT 1 FROM public.cash_sessions cs
      WHERE cs.school_id = p_school_id AND cs.session_date BETWEEN p_period_start AND p_period_end
    ));
  v_has_bank_activity := (v_gross_upi > 0 OR v_gross_bank > 0 OR v_gross_cheque > 0 OR v_rev_bank > 0 OR v_refunds_debited > 0 OR v_exp_bank > 0 OR v_custody_deposit > 0);

  SELECT id, status, revision_no, counted_cash_paise, unexplained_variance_paise, bank_reconciliation_ref, closed_at
  INTO v_active_close
  FROM public.close_periods cp
  WHERE cp.school_id = p_school_id
    AND cp.period_start = p_period_start
    AND cp.period_end = p_period_end
  LIMIT 1;

  RETURN jsonb_build_object(
    'periodStart', p_period_start,
    'periodEnd', p_period_end,
    'utcStartInclusive', v_start_utc,
    'utcEndExclusive', v_end_excl_utc,
    'openingSource', v_open_source,
    'openingCashPaise', v_open_cash,
    'openingBankPaise', v_open_bank,
    'openingTotalPaise', v_open_cash + v_open_bank,
    'grossByMethodPaise', jsonb_build_object(
      'cash', v_gross_cash,
      'upi', v_gross_upi,
      'bank_transfer', v_gross_bank,
      'cheque', v_gross_cheque
    ),
    'grossCollectionsPaise', v_gross_total,
    'reversalsCashPaise', v_rev_cash,
    'reversalsBankPaise', v_rev_bank,
    'reversalsPaise', v_rev_cash + v_rev_bank,
    'refundsDebitedPaise', v_refunds_debited,
    'expensesCashPaise', v_exp_cash,
    'expensesBankPaise', v_exp_bank,
    'expensesPaidPaise', v_exp_cash + v_exp_bank,
    'bankDepositCustodyPaise', v_custody_deposit,
    'netCollectionsPaise', v_net_collections,
    'expectedCashPaise', v_expected_cash,
    'expectedBankPaise', v_expected_bank,
    'expectedTotalFundsPaise', v_expected_cash + v_expected_bank,
    'unappliedCreditAppliedPaise', v_credit_applied,
    'unappliedCreditAvailablePaise', v_credit_available,
    'unsettledClaimsPaise', v_unsettled_claims,
    'unsettledChequesPaise', v_unsettled_cheques,
    'journalTotalDebitPaise', v_journal_dr,
    'journalTotalCreditPaise', v_journal_cr,
    'journalImbalancePaise', v_journal_dr - v_journal_cr,
    'hasCashActivity', v_has_cash_activity,
    'hasBankActivity', v_has_bank_activity,
    'existingClose', CASE WHEN v_active_close.id IS NOT NULL THEN to_jsonb(v_active_close) ELSE NULL END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.finance_period_summary(uuid, date, date, uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_period_summary(uuid, date, date, uuid, uuid) TO authenticated;

-- ─── 5. C1 DB-Authoritative Close / Discrepancy Logging / Reopen RPCs ────────

CREATE OR REPLACE FUNCTION public.finance_close_period_v2(
  p_school_id uuid,
  p_period_start date,
  p_period_end date,
  p_period_type text DEFAULT 'day',
  p_branch_id uuid DEFAULT NULL,
  p_cash_count_applicable boolean DEFAULT true,
  p_cash_count_na_reason text DEFAULT NULL,
  p_counted_cash_paise bigint DEFAULT NULL,
  p_bank_reconciliation_ref text DEFAULT NULL,
  p_explanation text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_summary jsonb;
  v_exp_cash bigint;
  v_exp_bank bigint;
  v_has_cash boolean;
  v_has_bank boolean;
  v_j_imbalance bigint;
  v_variance bigint;
  v_existing public.close_periods%ROWTYPE;
  v_next_rev integer := 1;
  v_cp_id uuid;
  v_action text := 'closed';
  v_rev_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT app_private.has_capability(p_school_id, 'fees.close_period') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_period_type NOT IN ('day', 'month') THEN
    RAISE EXCEPTION 'INVALID_PERIOD_TYPE' USING ERRCODE = '22023';
  END IF;
  IF p_period_end < p_period_start THEN
    RAISE EXCEPTION 'INVALID_PERIOD_RANGE' USING ERRCODE = '22023';
  END IF;

  -- Serialize simultaneous postings & closes!
  PERFORM app_private.lock_finance_period(p_school_id);

  -- Compute authoritative figures from locked DB rows (IGNORE any caller-supplied totals!)
  v_summary := public.finance_period_summary(p_school_id, p_period_start, p_period_end, p_branch_id, NULL);
  v_exp_cash := (v_summary->>'expectedCashPaise')::bigint;
  v_exp_bank := (v_summary->>'expectedBankPaise')::bigint;
  v_has_cash := (v_summary->>'hasCashActivity')::boolean;
  v_has_bank := (v_summary->>'hasBankActivity')::boolean;
  v_j_imbalance := (v_summary->>'journalImbalancePaise')::bigint;

  IF v_j_imbalance <> 0 THEN
    RAISE EXCEPTION 'JOURNAL_UNBALANCED' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_existing
  FROM public.close_periods
  WHERE school_id = p_school_id AND period_start = p_period_start AND period_end = p_period_end
  FOR UPDATE;

  IF FOUND AND v_existing.status = 'closed' THEN
    -- Idempotent retry vs conflicting repeat close
    IF v_existing.counted_cash_paise IS NOT DISTINCT FROM p_counted_cash_paise
       AND v_existing.cash_count_applicable = COALESCE(p_cash_count_applicable, true)
       AND v_existing.expected_cash_paise = v_exp_cash THEN
      RETURN jsonb_build_object('replayed', true, 'periodId', v_existing.id, 'status', 'closed', 'revisionNo', v_existing.revision_no, 'summary', v_summary);
    END IF;
    RAISE EXCEPTION 'PERIOD_ALREADY_CLOSED_CONFLICT' USING ERRCODE = '23505';
  END IF;

  -- Block overlapping DIFFERENT closed period (e.g. closing month when a conflicting closed day overlaps)
  IF EXISTS (
    SELECT 1 FROM public.close_periods cp
    WHERE cp.school_id = p_school_id
      AND cp.status = 'closed'
      AND (cp.period_start <> p_period_start OR cp.period_end <> p_period_end)
      AND (p_branch_id IS NULL OR cp.branch_id IS NULL OR cp.branch_id = p_branch_id)
      AND daterange(cp.period_start, cp.period_end, '[]') && daterange(p_period_start, p_period_end, '[]')
      AND cp.period_type = p_period_type
  ) THEN
    RAISE EXCEPTION 'OVERLAPPING_CLOSED_PERIOD' USING ERRCODE = '23505';
  END IF;

  IF v_existing.id IS NOT NULL THEN
    SELECT COALESCE(MAX(revision_no), 0) + 1 INTO v_next_rev
    FROM public.close_period_revisions
    WHERE school_id = p_school_id AND period_start = p_period_start AND period_end = p_period_end;
    v_action := CASE WHEN v_existing.status = 'reopened' THEN 'reclosed' ELSE 'closed' END;
  ELSE
    SELECT COALESCE(MAX(revision_no), 0) + 1 INTO v_next_rev
    FROM public.close_period_revisions
    WHERE school_id = p_school_id AND period_start = p_period_start AND period_end = p_period_end;
  END IF;

  -- Validate explicit cash count rules
  IF NOT COALESCE(p_cash_count_applicable, true) THEN
    IF v_has_cash THEN
      RAISE EXCEPTION 'CASH_COUNT_REQUIRED_FOR_ACTIVE_COUNTER' USING ERRCODE = '22023';
    END IF;
    IF NULLIF(trim(COALESCE(p_cash_count_na_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'CASH_COUNT_NA_REASON_REQUIRED' USING ERRCODE = '22023';
    END IF;
    v_variance := 0;
  ELSE
    IF p_counted_cash_paise IS NULL THEN
      RAISE EXCEPTION 'CASH_COUNT_REQUIRED' USING ERRCODE = '22023';
    END IF;
    IF p_counted_cash_paise < 0 THEN
      RAISE EXCEPTION 'INVALID_CASH_COUNT' USING ERRCODE = '22023';
    END IF;
    v_variance := p_counted_cash_paise - v_exp_cash;

    -- Record shortage/overage attempt persistently & refuse unexplained/unapproved final closure!
    IF v_variance <> 0 THEN
      INSERT INTO public.close_period_revisions (
        school_id, branch_id, close_period_id, period_start, period_end, period_type, revision_no,
        action, cash_count_applicable, opening_cash_paise, opening_bank_paise,
        expected_cash_paise, counted_cash_paise, cash_variance_paise,
        closing_cash_paise, closing_bank_paise, bank_reconciliation_ref,
        explanation, snapshot, actor_profile_id
      ) VALUES (
        p_school_id, p_branch_id, v_existing.id, p_period_start, p_period_end, p_period_type, v_next_rev,
        'discrepancy_attempt', true,
        (v_summary->>'openingCashPaise')::bigint, (v_summary->>'openingBankPaise')::bigint,
        v_exp_cash, p_counted_cash_paise, v_variance,
        p_counted_cash_paise, v_exp_bank, NULLIF(trim(COALESCE(p_bank_reconciliation_ref, '')), ''),
        NULLIF(trim(COALESCE(p_explanation, '')), ''), v_summary, v_actor
      ) RETURNING id INTO v_rev_id;

      RETURN jsonb_build_object(
        'closed', false,
        'code', CASE WHEN NULLIF(trim(COALESCE(p_explanation, '')), '') IS NULL THEN 'CASH_VARIANCE_UNEXPLAINED' ELSE 'CASH_VARIANCE_BLOCKED' END,
        'discrepancyRevisionId', v_rev_id,
        'expectedCashPaise', v_exp_cash,
        'countedCashPaise', p_counted_cash_paise,
        'variancePaise', v_variance,
        'summary', v_summary
      );
    END IF;
  END IF;

  -- Require explicit independent bank reconciliation ref when bank movements occurred!
  IF v_has_bank AND NULLIF(trim(COALESCE(p_bank_reconciliation_ref, '')), '') IS NULL THEN
    RAISE EXCEPTION 'BANK_RECONCILIATION_REF_REQUIRED' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.close_periods (
    school_id, branch_id, period_start, period_end, period_type,
    opening_paise, closing_paise, unexplained_variance_paise,
    opening_cash_paise, opening_bank_paise, expected_cash_paise, counted_cash_paise,
    closing_cash_paise, closing_bank_paise, cash_count_applicable, cash_count_na_reason,
    bank_reconciliation_ref, snapshot, status, revision_no, closed_by
  ) VALUES (
    p_school_id, p_branch_id, p_period_start, p_period_end, p_period_type,
    (v_summary->>'openingTotalPaise')::bigint,
    (v_summary->>'expectedTotalFundsPaise')::bigint,
    0,
    (v_summary->>'openingCashPaise')::bigint,
    (v_summary->>'openingBankPaise')::bigint,
    v_exp_cash,
    CASE WHEN COALESCE(p_cash_count_applicable, true) THEN p_counted_cash_paise ELSE NULL END,
    v_exp_cash,
    v_exp_bank,
    COALESCE(p_cash_count_applicable, true),
    CASE WHEN COALESCE(p_cash_count_applicable, true) THEN NULL ELSE trim(p_cash_count_na_reason) END,
    NULLIF(trim(COALESCE(p_bank_reconciliation_ref, '')), ''),
    v_summary,
    'closed',
    v_next_rev,
    v_actor
  )
  ON CONFLICT (school_id, period_start, period_end) DO UPDATE
    SET status = 'closed',
        revision_no = v_next_rev,
        opening_paise = EXCLUDED.opening_paise,
        closing_paise = EXCLUDED.closing_paise,
        unexplained_variance_paise = 0,
        opening_cash_paise = EXCLUDED.opening_cash_paise,
        opening_bank_paise = EXCLUDED.opening_bank_paise,
        expected_cash_paise = EXCLUDED.expected_cash_paise,
        counted_cash_paise = EXCLUDED.counted_cash_paise,
        closing_cash_paise = EXCLUDED.closing_cash_paise,
        closing_bank_paise = EXCLUDED.closing_bank_paise,
        cash_count_applicable = EXCLUDED.cash_count_applicable,
        cash_count_na_reason = EXCLUDED.cash_count_na_reason,
        bank_reconciliation_ref = EXCLUDED.bank_reconciliation_ref,
        snapshot = EXCLUDED.snapshot,
        closed_by = v_actor,
        closed_at = now(),
        version = public.close_periods.version + 1,
        updated_at = now()
  RETURNING id INTO v_cp_id;

  -- Append immutable revision snapshot (NEVER overwrites prior close history!)
  INSERT INTO public.close_period_revisions (
    school_id, branch_id, close_period_id, period_start, period_end, period_type, revision_no,
    action, cash_count_applicable, cash_count_na_reason, opening_cash_paise, opening_bank_paise,
    expected_cash_paise, counted_cash_paise, cash_variance_paise,
    closing_cash_paise, closing_bank_paise, bank_reconciliation_ref,
    explanation, snapshot, actor_profile_id
  ) VALUES (
    p_school_id, p_branch_id, v_cp_id, p_period_start, p_period_end, p_period_type, v_next_rev,
    v_action,
    COALESCE(p_cash_count_applicable, true),
    CASE WHEN COALESCE(p_cash_count_applicable, true) THEN NULL ELSE trim(p_cash_count_na_reason) END,
    (v_summary->>'openingCashPaise')::bigint, (v_summary->>'openingBankPaise')::bigint,
    v_exp_cash,
    CASE WHEN COALESCE(p_cash_count_applicable, true) THEN p_counted_cash_paise ELSE NULL END,
    0,
    v_exp_cash, v_exp_bank,
    NULLIF(trim(COALESCE(p_bank_reconciliation_ref, '')), ''),
    NULLIF(trim(COALESCE(p_explanation, '')), ''),
    v_summary, v_actor
  );

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (
    p_school_id, v_actor, 'finance.period.' || v_action, 'close_period', v_cp_id::text,
    COALESCE(NULLIF(trim(COALESCE(p_explanation, '')), ''), 'Authoritative period close'),
    jsonb_build_object('revisionNo', v_next_rev, 'expectedCashPaise', v_exp_cash, 'closingBankPaise', v_exp_bank)
  );

  RETURN jsonb_build_object(
    'closed', true,
    'replayed', false,
    'periodId', v_cp_id,
    'status', 'closed',
    'revisionNo', v_next_rev,
    'action', v_action,
    'summary', v_summary
  );
END;
$$;
REVOKE ALL ON FUNCTION public.finance_close_period_v2(uuid, date, date, text, uuid, boolean, text, bigint, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_close_period_v2(uuid, date, date, text, uuid, boolean, text, bigint, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.finance_reopen_period_v2(
  p_school_id uuid,
  p_period_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_cp public.close_periods%ROWTYPE;
  v_next_rev integer;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT app_private.has_capability(p_school_id, 'fees.close_period') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'REOPEN_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  PERFORM app_private.lock_finance_period(p_school_id);

  SELECT * INTO v_cp FROM public.close_periods
  WHERE id = p_period_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND OR v_cp.status <> 'closed' THEN
    RAISE EXCEPTION 'PERIOD_NOT_CLOSED' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(MAX(revision_no), 0) + 1 INTO v_next_rev
  FROM public.close_period_revisions
  WHERE school_id = p_school_id AND period_start = v_cp.period_start AND period_end = v_cp.period_end;

  UPDATE public.close_periods
  SET status = 'reopened',
      reopened_by = v_actor,
      reopened_at = now(),
      reopen_reason = trim(p_reason),
      revision_no = v_next_rev,
      version = version + 1,
      updated_at = now()
  WHERE id = v_cp.id AND school_id = p_school_id;

  -- Preserve the prior closed snapshot untouched & append reopened revision!
  INSERT INTO public.close_period_revisions (
    school_id, branch_id, close_period_id, period_start, period_end, period_type, revision_no,
    action, cash_count_applicable, opening_cash_paise, opening_bank_paise,
    expected_cash_paise, counted_cash_paise, cash_variance_paise,
    closing_cash_paise, closing_bank_paise, bank_reconciliation_ref,
    explanation, snapshot, actor_profile_id
  ) VALUES (
    p_school_id, v_cp.branch_id, v_cp.id, v_cp.period_start, v_cp.period_end, v_cp.period_type, v_next_rev,
    'reopened', v_cp.cash_count_applicable, v_cp.opening_cash_paise, v_cp.opening_bank_paise,
    v_cp.expected_cash_paise, v_cp.counted_cash_paise, v_cp.unexplained_variance_paise,
    v_cp.closing_cash_paise, v_cp.closing_bank_paise, v_cp.bank_reconciliation_ref,
    trim(p_reason), v_cp.snapshot, v_actor
  );

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason)
  VALUES (p_school_id, v_actor, 'finance.period.reopened', 'close_period', v_cp.id::text, trim(p_reason));

  RETURN jsonb_build_object('periodId', v_cp.id, 'status', 'reopened', 'revisionNo', v_next_rev);
END;
$$;
REVOKE ALL ON FUNCTION public.finance_reopen_period_v2(uuid, uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_reopen_period_v2(uuid, uuid, text) TO authenticated;

-- ─── 6. C1 Guarded Vendor Payment & Cash-to-Bank Custody Deposit RPCs ─────────

CREATE OR REPLACE FUNCTION public.finance_record_vendor_payment(
  p_school_id uuid,
  p_voucher_id uuid,
  p_mode text,
  p_external_ref_masked text,
  p_paid_date date,
  p_amount_paise bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_v public.expense_vouchers%ROWTYPE;
  v_vp_id uuid;
  v_j_id uuid;
  v_posted_date date := COALESCE(p_paid_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'fees.verify')
    OR app_private.has_capability(p_school_id, 'fees.close_period')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_mode NOT IN ('bank_transfer', 'upi', 'cheque', 'cash') THEN
    RAISE EXCEPTION 'INVALID_MODE' USING ERRCODE = '22023';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
  END IF;

  PERFORM app_private.lock_finance_period(p_school_id);
  IF app_private.is_period_closed(p_school_id, v_posted_date, NULL) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_v FROM public.expense_vouchers
  WHERE id = p_voucher_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND OR v_v.status <> 'approved' THEN
    RAISE EXCEPTION 'VOUCHER_NOT_APPROVED' USING ERRCODE = '22023';
  END IF;
  IF p_amount_paise > v_v.amount_paise THEN
    RAISE EXCEPTION 'AMOUNT_EXCEEDS_VOUCHER' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.vendor_payments (
    school_id, voucher_id, vendor_name, mode, external_ref_masked, paid_date, amount_paise, recorded_by
  ) VALUES (
    p_school_id, v_v.id, v_v.payee_name, p_mode, p_external_ref_masked, v_posted_date, p_amount_paise, v_actor
  ) RETURNING id INTO v_vp_id;

  UPDATE public.expense_vouchers SET status = 'posted', posted_at = now()
  WHERE id = v_v.id AND school_id = p_school_id;

  INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, settled_date, memo, posted_by)
  VALUES (p_school_id, 'EXP-' || v_vp_id::text, 'vendor_payment', v_vp_id, v_posted_date, v_posted_date, 'Vendor payment ' || v_v.payee_name, v_actor)
  RETURNING id INTO v_j_id;

  INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
  VALUES
    (p_school_id, v_j_id, 'OPERATING_EXPENSE', p_amount_paise, 0),
    (p_school_id, v_j_id, CASE WHEN p_mode = 'cash' THEN 'CASH_ON_HAND' ELSE 'BANK_CLEARING' END, 0, p_amount_paise);

  RETURN jsonb_build_object('vendorPaymentId', v_vp_id, 'journalEntryId', v_j_id, 'status', 'posted');
END;
$$;
REVOKE ALL ON FUNCTION public.finance_record_vendor_payment(uuid, uuid, text, text, date, bigint) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_record_vendor_payment(uuid, uuid, text, text, date, bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.finance_verify_cash_deposit(
  p_school_id uuid,
  p_deposit_id uuid,
  p_action text -- 'verify' | 'reject'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_dep public.cash_bank_deposits%ROWTYPE;
  v_j_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT app_private.has_finance_verify(p_school_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  PERFORM app_private.lock_finance_period(p_school_id);

  SELECT * INTO v_dep FROM public.cash_bank_deposits
  WHERE id = p_deposit_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DEPOSIT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_dep.status = 'verified' THEN
    RETURN jsonb_build_object('replayed', true, 'depositId', v_dep.id, 'status', 'verified');
  END IF;
  IF v_dep.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_DEPOSIT_STATE' USING ERRCODE = '22023'; END IF;
  IF v_dep.deposited_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'reject' THEN
    UPDATE public.cash_bank_deposits SET status = 'rejected', verified_by = v_actor, verified_at = now()
    WHERE id = v_dep.id;
    RETURN jsonb_build_object('depositId', v_dep.id, 'status', 'rejected');
  END IF;

  IF app_private.is_period_closed(p_school_id, v_dep.deposit_date, v_dep.branch_id) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  UPDATE public.cash_bank_deposits SET status = 'verified', verified_by = v_actor, verified_at = now()
  WHERE id = v_dep.id;

  -- Custody transfer ONLY: Dr BANK_CLEARING, Cr CASH_ON_HAND (zero new revenue!)
  INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, settled_date, memo, posted_by)
  VALUES (p_school_id, 'DEP-' || v_dep.id::text, 'custody_transfer', v_dep.id, v_dep.deposit_date, v_dep.deposit_date, 'Cash deposited to school bank', v_actor)
  RETURNING id INTO v_j_id;

  INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
  VALUES
    (p_school_id, v_j_id, 'BANK_CLEARING', v_dep.amount_paise, 0),
    (p_school_id, v_j_id, 'CASH_ON_HAND', 0, v_dep.amount_paise);

  RETURN jsonb_build_object('replayed', false, 'depositId', v_dep.id, 'journalEntryId', v_j_id, 'status', 'verified');
END;
$$;
REVOKE ALL ON FUNCTION public.finance_verify_cash_deposit(uuid, uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_verify_cash_deposit(uuid, uuid, text) TO authenticated;

-- ─── 7. C2 Transactional Invoice Issue & Adjustment RPCs ─────────────────────

CREATE OR REPLACE FUNCTION public.finance_issue_single_invoice(
  p_school_id uuid,
  p_batch_id uuid,
  p_student_id uuid,
  p_academic_year_id uuid,
  p_fee_plan_id uuid,
  p_period_label text,
  p_due_date date,
  p_lines jsonb -- [{ feeHead, occurrenceKey, description, amountPaise }]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_debtor_id uuid;
  v_total bigint := 0;
  v_line jsonb;
  v_inv_id uuid;
  v_j_id uuid;
  v_occ_key text;
  v_line_count integer := 0;
  v_bkey text;
  v_first_occ text;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'fees.generate')
    OR app_private.has_capability(p_school_id, 'finance.plan.manage')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF p_lines IS NULL OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'EMPTY_INVOICE_LINES' USING ERRCODE = '22023';
  END IF;

  -- Check if ANY line occurrence was already billed for this school
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    v_occ_key := NULLIF(trim(COALESCE(v_line->>'occurrenceKey', '')), '');
    IF v_occ_key IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.invoice_lines il
      JOIN public.invoices i ON i.id = il.invoice_id AND i.school_id = il.school_id
      WHERE il.school_id = p_school_id AND il.occurrence_key = v_occ_key AND i.state <> 'void'
    ) THEN
      RETURN jsonb_build_object('status', 'skipped_existing', 'occurrenceKey', v_occ_key);
    END IF;
    v_total := v_total + COALESCE((v_line->>'amountPaise')::bigint, 0);
    IF v_first_occ IS NULL THEN v_first_occ := v_occ_key; END IF;
  END LOOP;

  IF v_total < 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
  END IF;

  PERFORM app_private.lock_finance_period(p_school_id);
  IF app_private.is_period_closed(p_school_id, (now() AT TIME ZONE 'Asia/Kolkata')::date, NULL) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_debtor_id FROM public.debtor_accounts
  WHERE school_id = p_school_id AND student_id = p_student_id;
  IF NOT FOUND THEN
    INSERT INTO public.debtor_accounts (school_id, student_id)
    VALUES (p_school_id, p_student_id) RETURNING id INTO v_debtor_id;
  END IF;

  v_bkey := 'OCC-' || COALESCE(v_first_occ, p_student_id::text || '-' || p_due_date::text) || '-' || substr(md5(p_lines::text), 1, 8);

  INSERT INTO public.invoices (
    school_id, debtor_id, academic_year_id, billing_batch_id, fee_plan_id,
    source_type, billing_key, period_label, description, due_date, total_paise, concession_paise, state
  ) VALUES (
    p_school_id, v_debtor_id, p_academic_year_id, p_batch_id, p_fee_plan_id,
    'plan', v_bkey, p_period_label, 'Fee bill (' || p_period_label || ')', p_due_date, v_total, 0,
    CASE WHEN v_total = 0 THEN 'paid' ELSE 'open' END
  ) RETURNING id INTO v_inv_id;

  -- Atomic line inserts inside same transaction (if any line fails, entire invoice rolls back!)
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    INSERT INTO public.invoice_lines (school_id, invoice_id, fee_head, description, amount_paise, occurrence_key)
    VALUES (
      p_school_id, v_inv_id,
      v_line->>'feeHead',
      NULLIF(v_line->>'description', ''),
      (v_line->>'amountPaise')::bigint,
      NULLIF(trim(COALESCE(v_line->>'occurrenceKey', '')), '')
    );
    v_line_count := v_line_count + 1;
  END LOOP;

  IF v_line_count = 0 THEN
    RAISE EXCEPTION 'EMPTY_INVOICE_LINES' USING ERRCODE = '22023';
  END IF;

  IF v_total > 0 THEN
    INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, memo, posted_by)
    VALUES (p_school_id, 'INV-' || v_inv_id::text, 'invoice', v_inv_id, (now() AT TIME ZONE 'Asia/Kolkata')::date, 'Fee bill issued (' || p_period_label || ')', v_actor)
    RETURNING id INTO v_j_id;

    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES
      (p_school_id, v_j_id, 'ACCOUNTS_RECEIVABLE', v_total, 0),
      (p_school_id, v_j_id, 'FEE_REVENUE', 0, v_total);
  END IF;

  RETURN jsonb_build_object('status', 'issued', 'invoiceId', v_inv_id, 'totalPaise', v_total, 'lineCount', v_line_count);
END;
$$;
REVOKE ALL ON FUNCTION public.finance_issue_single_invoice(uuid, uuid, uuid, uuid, uuid, text, date, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_issue_single_invoice(uuid, uuid, uuid, uuid, uuid, text, date, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.finance_apply_invoice_adjustment(
  p_school_id uuid,
  p_invoice_id uuid,
  p_kind text, -- 'concession'|'waiver'|'scholarship'|'fine'|'credit_note'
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
  v_inv public.invoices%ROWTYPE;
  v_sign text;
  v_net_paid bigint;
  v_new_net bigint;
  v_over_paid bigint := 0;
  v_adj_id uuid;
  v_j_id uuid;
  v_posted_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'fees.generate')
    OR app_private.has_capability(p_school_id, 'fees.refund')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('concession', 'waiver', 'scholarship', 'fine', 'credit_note') THEN
    RAISE EXCEPTION 'INVALID_ADJUSTMENT_KIND' USING ERRCODE = '22023';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  PERFORM app_private.lock_finance_period(p_school_id);
  IF app_private.is_period_closed(p_school_id, v_posted_date, NULL) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_inv FROM public.invoices
  WHERE id = p_invoice_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND OR v_inv.state = 'void' THEN
    RAISE EXCEPTION 'INVOICE_NOT_ELIGIBLE' USING ERRCODE = '22023';
  END IF;

  v_sign := CASE WHEN p_kind = 'fine' THEN 'debit' ELSE 'credit' END;
  v_net_paid := app_private.invoice_net_paid_paise(p_school_id, v_inv.id);

  IF v_sign = 'credit' THEN
    -- NEVER silently clamp an over-adjustment!
    IF v_inv.concession_paise + p_amount_paise > v_inv.total_paise THEN
      RAISE EXCEPTION 'OVER_ADJUSTMENT_EXCEEDS_INVOICE_TOTAL' USING ERRCODE = '22023';
    END IF;
    v_new_net := v_inv.total_paise - (v_inv.concession_paise + p_amount_paise);
    IF v_new_net < v_net_paid THEN
      IF p_kind <> 'credit_note' THEN
        RAISE EXCEPTION 'OVER_ADJUSTMENT_REQUIRES_CREDIT_NOTE' USING ERRCODE = '22023';
      END IF;
      v_over_paid := v_net_paid - v_new_net;
    END IF;
    UPDATE public.invoices
    SET concession_paise = concession_paise + p_amount_paise,
        state = CASE WHEN v_net_paid >= v_new_net THEN 'paid' WHEN v_net_paid > 0 THEN 'partial' ELSE 'open' END,
        version = version + 1,
        updated_at = now()
    WHERE id = v_inv.id AND school_id = p_school_id;
  ELSE
    v_new_net := (v_inv.total_paise + p_amount_paise) - v_inv.concession_paise;
    UPDATE public.invoices
    SET total_paise = total_paise + p_amount_paise,
        state = CASE WHEN v_net_paid >= v_new_net THEN 'paid' WHEN v_net_paid > 0 THEN 'partial' ELSE 'open' END,
        version = version + 1,
        updated_at = now()
    WHERE id = v_inv.id AND school_id = p_school_id;
  END IF;

  INSERT INTO public.invoice_adjustments (
    school_id, invoice_id, kind, sign, amount_paise, credit_note_excess_paise, reason, status, created_by, applied_at
  ) VALUES (
    p_school_id, v_inv.id, p_kind, v_sign, p_amount_paise, v_over_paid, trim(p_reason), 'applied', v_actor, now()
  ) RETURNING id INTO v_adj_id;

  -- Balanced double-entry journal for every adjustment
  INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, memo, posted_by)
  VALUES (
    p_school_id,
    'ADJ-' || v_adj_id::text,
    CASE WHEN p_kind = 'credit_note' THEN 'credit_note' ELSE 'fee_adjustment' END,
    v_adj_id,
    v_posted_date,
    p_kind || ': ' || trim(p_reason),
    v_actor
  ) RETURNING id INTO v_j_id;

  IF v_sign = 'debit' THEN
    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES
      (p_school_id, v_j_id, 'ACCOUNTS_RECEIVABLE', p_amount_paise, 0),
      (p_school_id, v_j_id, 'FEE_REVENUE', 0, p_amount_paise);
  ELSE
    INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
    VALUES
      (p_school_id, v_j_id, 'FEE_CONCESSION', p_amount_paise, 0),
      (p_school_id, v_j_id, CASE WHEN v_over_paid > 0 THEN 'UNAPPLIED_CREDIT' ELSE 'ACCOUNTS_RECEIVABLE' END, 0,
       CASE WHEN v_over_paid > 0 THEN v_over_paid ELSE p_amount_paise END);
    IF v_over_paid > 0 AND p_amount_paise > v_over_paid THEN
      INSERT INTO public.journal_lines (school_id, journal_entry_id, account_code, debit_paise, credit_paise)
      VALUES (p_school_id, v_j_id, 'ACCOUNTS_RECEIVABLE', 0, p_amount_paise - v_over_paid);
    END IF;
  END IF;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (
    p_school_id, v_actor, 'finance.invoice.adjusted', 'invoice', v_inv.id::text, trim(p_reason),
    jsonb_build_object('adjustmentId', v_adj_id, 'kind', p_kind, 'amountPaise', p_amount_paise, 'creditNoteExcessPaise', v_over_paid)
  );

  RETURN jsonb_build_object('adjustmentId', v_adj_id, 'kind', p_kind, 'sign', v_sign, 'amountPaise', p_amount_paise, 'creditNoteExcessPaise', v_over_paid, 'journalEntryId', v_j_id);
END;
$$;
REVOKE ALL ON FUNCTION public.finance_apply_invoice_adjustment(uuid, uuid, text, bigint, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_apply_invoice_adjustment(uuid, uuid, text, bigint, text) TO authenticated;

-- ─── 8. C1/C5: Add Advisory Period Lock + School Snapshot Trigger on Receipts ──

-- Ensure every financial write path coordinates with period close via shared transaction lock
CREATE OR REPLACE FUNCTION app_private.guard_receipt_school_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_school jsonb;
BEGIN
  IF NOT (NEW.snapshot ? 'schoolSnapshot') THEN
    SELECT jsonb_build_object(
      'school_name', sp.school_name,
      'village', sp.village,
      'road', sp.road,
      'block_city', sp.block_city,
      'district', sp.district,
      'state', sp.state,
      'pin_code', sp.pin_code,
      'phone', sp.phone,
      'email', sp.email
    ) INTO v_school
    FROM public.school_settings_public sp
    WHERE sp.school_id = NEW.school_id
    LIMIT 1;
    IF v_school IS NOT NULL THEN
      NEW.snapshot := NEW.snapshot || jsonb_build_object('schoolSnapshot', v_school);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.guard_receipt_school_snapshot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_receipts_freeze_school ON public.receipts;
CREATE TRIGGER trg_receipts_freeze_school
  BEFORE INSERT ON public.receipts
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_receipt_school_snapshot();

-- Prevent direct posting into closed period inside payments / reversals / refunds / journal_entries
CREATE OR REPLACE FUNCTION app_private.guard_payment_open_period()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ist_date date := (COALESCE(NEW.posted_at, now()) AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  PERFORM app_private.lock_finance_period(NEW.school_id);
  IF app_private.is_period_closed(NEW.school_id, v_ist_date, NULL) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.guard_payment_open_period() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_payments_open_period ON public.payments;
CREATE TRIGGER trg_payments_open_period
  BEFORE INSERT ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_payment_open_period();

-- Guard journal_entries across ALL posting types against racing/backdated writes into closed periods
CREATE OR REPLACE FUNCTION app_private.guard_journal_open_period()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM app_private.lock_finance_period(NEW.school_id);
  IF app_private.is_period_closed(NEW.school_id, NEW.posted_date, NULL) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.guard_journal_open_period() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_je_open_period ON public.journal_entries;
CREATE TRIGGER trg_je_open_period
  BEFORE INSERT ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_journal_open_period();

-- Maker-checker approval RPC for opening balances
CREATE OR REPLACE FUNCTION public.finance_approve_opening_balance(
  p_school_id uuid,
  p_opening_balance_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_ob public.opening_balances%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'fees.close_period')
    OR app_private.has_capability(p_school_id, 'finance.destination.approve')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_ob FROM public.opening_balances
  WHERE id = p_opening_balance_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_ob.status = 'approved' THEN
    RETURN jsonb_build_object('replayed', true, 'openingBalanceId', v_ob.id, 'status', 'approved');
  END IF;
  IF v_ob.created_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;
  UPDATE public.opening_balances
  SET status = 'approved', approved_by = v_actor, approved_at = now()
  WHERE id = v_ob.id;
  RETURN jsonb_build_object('replayed', false, 'openingBalanceId', v_ob.id, 'status', 'approved');
END;
$$;
REVOKE ALL ON FUNCTION public.finance_approve_opening_balance(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_approve_opening_balance(uuid, uuid) TO authenticated;

-- C2: Fee plan draft -> in_review -> approved / returned lifecycle RPC (maker-checker!)
CREATE OR REPLACE FUNCTION public.finance_decide_fee_plan(
  p_school_id uuid,
  p_fee_plan_id uuid,
  p_action text, -- 'submit' | 'approve' | 'return' | 'archive'
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_fp public.fee_plans%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() THEN
    RAISE EXCEPTION 'MFA_AAL2_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_fp FROM public.fee_plans WHERE id = p_fee_plan_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  IF p_action = 'submit' THEN
    IF NOT (app_private.has_capability(p_school_id, 'finance.plan.manage') OR app_private.has_capability(p_school_id, 'fees.generate')) THEN
      RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
    END IF;
    IF v_fp.status NOT IN ('draft', 'returned') THEN RAISE EXCEPTION 'INVALID_PLAN_STATE' USING ERRCODE = '22023'; END IF;
    UPDATE public.fee_plans SET status = 'in_review', updated_at = now(), version = version + 1 WHERE id = v_fp.id;
    RETURN jsonb_build_object('feePlanId', v_fp.id, 'status', 'in_review');
  END IF;

  IF p_action IN ('approve', 'return') THEN
    IF NOT (
      app_private.has_capability(p_school_id, 'finance.destination.approve')
      OR app_private.has_capability(p_school_id, 'fees.close_period')
      OR app_private.has_capability(p_school_id, 'finance.plan.manage')
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
    END IF;
    IF v_fp.status <> 'in_review' THEN RAISE EXCEPTION 'INVALID_PLAN_STATE' USING ERRCODE = '22023'; END IF;
    IF v_fp.created_by = v_actor THEN
      RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
    END IF;
    UPDATE public.fee_plans
    SET status = CASE WHEN p_action = 'approve' THEN 'approved' ELSE 'returned' END,
        reviewed_by = v_actor,
        reviewed_at = now(),
        approved_by = CASE WHEN p_action = 'approve' THEN v_actor ELSE NULL END,
        approved_at = CASE WHEN p_action = 'approve' THEN now() ELSE NULL END,
        review_reason = NULLIF(trim(COALESCE(p_reason, '')), ''),
        updated_at = now(),
        version = version + 1
    WHERE id = v_fp.id;
    RETURN jsonb_build_object('feePlanId', v_fp.id, 'status', CASE WHEN p_action = 'approve' THEN 'approved' ELSE 'returned' END);
  END IF;

  IF p_action = 'archive' THEN
    IF NOT (app_private.has_capability(p_school_id, 'finance.plan.manage') OR app_private.has_capability(p_school_id, 'fees.generate')) THEN
      RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
    END IF;
    UPDATE public.fee_plans SET status = 'archived', updated_at = now(), version = version + 1 WHERE id = v_fp.id;
    RETURN jsonb_build_object('feePlanId', v_fp.id, 'status', 'archived');
  END IF;

  RAISE EXCEPTION 'INVALID_ACTION' USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION public.finance_decide_fee_plan(uuid, uuid, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_decide_fee_plan(uuid, uuid, text, text) TO authenticated;

-- ─── 9. RLS & Least-Privilege Grants on All New Tables ────────────────────────

ALTER TABLE public.opening_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_bank_deposits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.close_period_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_batch_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "opening_balances_select_finance" ON public.opening_balances
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.close_period') OR app_private.has_capability(school_id, 'reports.management') OR app_private.has_capability(school_id, 'fees.read'));

CREATE POLICY "cash_bank_deposits_select_finance" ON public.cash_bank_deposits
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.collect') OR app_private.has_finance_verify(school_id) OR app_private.has_capability(school_id, 'fees.close_period'));

CREATE POLICY "close_period_revisions_select_finance" ON public.close_period_revisions
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.close_period') OR app_private.has_capability(school_id, 'reports.management'));

CREATE POLICY "billing_batch_items_select_finance" ON public.billing_batch_items
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'fees.read') OR app_private.has_capability(school_id, 'fees.generate'));

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'opening_balances',
    'cash_bank_deposits',
    'close_period_revisions',
    'billing_batch_items'
  ] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I FROM authenticated', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
  END LOOP;
END $$;

-- Redacted audit triggers for new tables
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['opening_balances', 'cash_bank_deposits', 'close_period_revisions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_fin_audit_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_fin_audit_%I AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_private.audit_finance_table_change()',
      t, t
    );
  END LOOP;
END $$;

-- Lock down legacy caller-calculated close RPC so ALL period closes flow through authoritative v2 RPCs!
REVOKE ALL ON FUNCTION public.finance_close_or_reopen_period(uuid, text, date, date, text, bigint, bigint, bigint, jsonb, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- Performance indexes for IST half-open UTC period aggregation
CREATE INDEX IF NOT EXISTS idx_payments_school_posted_at ON public.payments (school_id, posted_at);
CREATE INDEX IF NOT EXISTS idx_reversals_school_posted_at ON public.reversals (school_id, posted_at) WHERE posted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_refunds_school_debit_at ON public.refunds (school_id, debit_confirmed_at) WHERE debit_confirmed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_credit_usages_school_created ON public.debtor_credit_usages (school_id, created_at);

