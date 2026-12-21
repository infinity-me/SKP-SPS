-- 20261220000005_finance_posting_rpc.sql
-- SKP School OS 2.0 — Phase 4: Atomic Manual Payment Verification RPC, Receipt Sequencing & Journal Ledger
-- Enforces: row locking, maker-checker (no self-approve), credit-once, balanced allocations, idempotency replay,
--           immutable receipt snapshot, append-only audit event, and transactional inbox/outbox rows.

-- ─── Receipt Serial Counter (race-free per school+series) ───────────────────
CREATE TABLE public.receipt_sequences (
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  series text NOT NULL,
  last_serial bigint NOT NULL DEFAULT 0 CHECK (last_serial >= 0),
  PRIMARY KEY (school_id, series)
);
ALTER TABLE public.receipt_sequences ENABLE ROW LEVEL SECURITY;

-- ─── Double-Entry Journal Ledger ────────────────────────────────────────────
CREATE TABLE public.journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  entry_ref text NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('payment', 'reversal', 'refund', 'invoice', 'adjustment')),
  source_id uuid NOT NULL,
  posted_date date NOT NULL,
  settled_date date,
  memo text,
  posted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  posted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, entry_ref)
);

CREATE TABLE public.journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  journal_entry_id uuid NOT NULL,
  account_code text NOT NULL, -- e.g., BANK_CLEARING, ACCOUNTS_RECEIVABLE, UNAPPLIED_CREDIT, REFUND_PAYABLE
  debit_paise bigint NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise bigint NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  CHECK ((debit_paise > 0 AND credit_paise = 0) OR (credit_paise > 0 AND debit_paise = 0)),
  FOREIGN KEY (school_id, journal_entry_id) REFERENCES public.journal_entries(school_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY "journal_entries_select_accounts" ON public.journal_entries
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'finance.claim.review'));

CREATE POLICY "journal_lines_select_accounts" ON public.journal_lines
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'finance.claim.review'));

-- ─── Atomic Verify & Post Claim RPC (Non-Exposed app_private Schema!) ────────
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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_claim public.payment_claims%ROWTYPE;
  v_instr public.payment_instructions%ROWTYPE;
  v_credit public.bank_credits%ROWTYPE;
  v_existing_payment public.payments%ROWTYPE;
  v_existing_receipt public.receipts%ROWTYPE;
  v_alloc jsonb;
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
  v_posted_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  -- 1. Verify authenticated caller & finance.claim.review capability
  v_actor := app_private.current_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  IF NOT app_private.has_capability(p_school_id, 'finance.claim.review') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  -- 2. Lock claim row first
  SELECT * INTO v_claim
  FROM public.payment_claims
  WHERE id = p_claim_id AND school_id = p_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLAIM_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 3. Idempotent replay: if already verified, return the existing immutable receipt!
  IF v_claim.status = 'verified' THEN
    SELECT * INTO v_existing_payment
    FROM public.payments
    WHERE school_id = p_school_id AND claim_id = v_claim.id;

    SELECT * INTO v_existing_receipt
    FROM public.receipts
    WHERE school_id = p_school_id AND payment_id = v_existing_payment.id;

    RETURN jsonb_build_object(
      'replayed', true,
      'paymentId', v_existing_payment.id,
      'receiptId', v_existing_receipt.id,
      'series', v_existing_receipt.series,
      'serial', v_existing_receipt.serial,
      'snapshot', v_existing_receipt.snapshot
    );
  END IF;

  -- 4. Optimistic version & state guard
  IF v_claim.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION' USING ERRCODE = '40001';
  END IF;

  IF v_claim.status NOT IN ('submitted', 'reviewing', 'clarification') THEN
    RAISE EXCEPTION 'INVALID_CLAIM_STATE' USING ERRCODE = '22023';
  END IF;

  -- 5. Maker-checker separation of duties (submitter can NEVER verify own claim!)
  IF v_claim.submitted_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

  -- 6. Load & lock payment instruction and matched settled bank credit
  SELECT * INTO v_instr
  FROM public.payment_instructions
  WHERE id = v_claim.instruction_id AND school_id = p_school_id
  FOR UPDATE;

  SELECT * INTO v_credit
  FROM public.bank_credits
  WHERE id = p_matched_credit_id AND school_id = p_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BANK_CREDIT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_credit.destination_id <> v_instr.destination_id THEN
    RAISE EXCEPTION 'DESTINATION_MISMATCH' USING ERRCODE = '22023';
  END IF;

  IF v_credit.amount_paise <> v_claim.amount_paise THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  -- Credit-once check (also guarded by UNIQUE index uq_payments_credit_once)
  IF EXISTS (
    SELECT 1 FROM public.payments
    WHERE school_id = p_school_id AND credit_id = v_credit.id
  ) THEN
    RAISE EXCEPTION 'BANK_CREDIT_ALREADY_POSTED' USING ERRCODE = '23505';
  END IF;

  -- 7. Lock each invoice in deterministic order & validate allocations
  FOR v_alloc IN
    SELECT value FROM jsonb_array_elements(v_instr.proposed_allocations)
    ORDER BY (value->>'invoiceId')
  LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_alloc_amt := (v_alloc->>'amountPaise')::bigint;

    IF v_alloc_amt <= 0 THEN
      RAISE EXCEPTION 'INVALID_ALLOCATION_AMOUNT' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_inv
    FROM public.invoices
    WHERE id = v_inv_id AND school_id = p_school_id AND debtor_id = v_instr.debtor_id
    FOR UPDATE;

    IF NOT FOUND OR v_inv.state = 'void' THEN
      RAISE EXCEPTION 'INVOICE_NOT_ELIGIBLE' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(SUM(pa.amount_paise), 0)
      - COALESCE((SELECT SUM(r.amount_paise) FROM public.reversals r
                  JOIN public.payments p2 ON p2.id = r.payment_id AND p2.school_id = r.school_id
                  WHERE r.school_id = p_school_id AND r.posted_at IS NOT NULL
                    AND p2.id IN (SELECT payment_id FROM public.payment_allocations WHERE invoice_id = v_inv_id)), 0)
    INTO v_inv_paid
    FROM public.payment_allocations pa
    WHERE pa.school_id = p_school_id AND pa.invoice_id = v_inv_id;

    v_inv_net := GREATEST(0, v_inv.total_paise - v_inv.concession_paise);
    IF v_inv_paid + v_alloc_amt > v_inv_net THEN
      RAISE EXCEPTION 'ALLOCATION_EXCEEDS_BALANCE' USING ERRCODE = '22023';
    END IF;

    v_allocated_sum := v_allocated_sum + v_alloc_amt;
  END LOOP;

  IF v_allocated_sum > v_credit.amount_paise THEN
    RAISE EXCEPTION 'ALLOCATIONS_EXCEED_PAYMENT' USING ERRCODE = '22023';
  END IF;

  v_unapplied := v_credit.amount_paise - v_allocated_sum;
  IF v_unapplied > 0 AND NOT p_allow_unapplied_credit THEN
    RAISE EXCEPTION 'OVERPAYMENT_POLICY_REQUIRED' USING ERRCODE = '22023';
  END IF;

  -- 8. Post payment, allocations, and recompute invoice states
  INSERT INTO public.payments (
    school_id, debtor_id, claim_id, credit_id, mode,
    amount_paise, unapplied_credit_paise, settled_at, posted_by
  )
  VALUES (
    p_school_id, v_instr.debtor_id, v_claim.id, v_credit.id, 'bank_transfer',
    v_credit.amount_paise, v_unapplied, v_credit.settled_at, v_actor
  )
  RETURNING id INTO v_payment_id;

  FOR v_alloc IN SELECT value FROM jsonb_array_elements(v_instr.proposed_allocations)
  LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_alloc_amt := (v_alloc->>'amountPaise')::bigint;

    INSERT INTO public.payment_allocations (school_id, payment_id, invoice_id, amount_paise)
    VALUES (p_school_id, v_payment_id, v_inv_id, v_alloc_amt);

    SELECT COALESCE(SUM(amount_paise), 0) INTO v_inv_paid
    FROM public.payment_allocations
    WHERE school_id = p_school_id AND invoice_id = v_inv_id;

    UPDATE public.invoices
    SET state = CASE
                  WHEN v_inv_paid >= GREATEST(0, total_paise - concession_paise) THEN 'paid'
                  WHEN v_inv_paid > 0 THEN 'partial'
                  ELSE 'open'
                END,
        version = version + 1,
        updated_at = now()
    WHERE id = v_inv_id AND school_id = p_school_id;
  END LOOP;

  -- 9. Balanced double-entry journal (Dr Bank Clearing = Cr AR + Cr Unapplied Credit)
  INSERT INTO public.journal_entries (school_id, entry_ref, source_type, source_id, posted_date, settled_date, memo, posted_by)
  VALUES (
    p_school_id, 'PAY-' || v_payment_id::text, 'payment', v_payment_id,
    v_posted_date, v_credit.settled_at, COALESCE(p_review_reason, 'Verified bank credit'), v_actor
  )
  RETURNING id INTO v_journal_id;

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

  -- 10. Allocate unique sequential receipt serial & store immutable snapshot
  INSERT INTO public.receipt_sequences (school_id, series, last_serial)
  VALUES (p_school_id, p_receipt_series, 0)
  ON CONFLICT (school_id, series) DO NOTHING;

  UPDATE public.receipt_sequences
  SET last_serial = last_serial + 1
  WHERE school_id = p_school_id AND series = p_receipt_series
  RETURNING last_serial INTO v_serial;

  SELECT s.profile_id, s.full_name
  INTO v_student_profile_id, v_student_name
  FROM public.debtor_accounts da
  LEFT JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
  WHERE da.id = v_instr.debtor_id AND da.school_id = p_school_id;

  v_receipt_snapshot := jsonb_build_object(
    'series', p_receipt_series,
    'serial', v_serial,
    'issuedAt', now(),
    'settledAt', v_credit.settled_at,
    'postedDate', v_posted_date,
    'amountPaise', v_credit.amount_paise,
    'allocatedPaise', v_allocated_sum,
    'unappliedCreditPaise', v_unapplied,
    'allocations', v_instr.proposed_allocations,
    'studentName', v_student_name,
    'maskedRef', right(v_claim.normalized_ref, 4),
    'issuerProfileId', v_actor
  );

  INSERT INTO public.receipts (school_id, payment_id, series, serial, snapshot)
  VALUES (p_school_id, v_payment_id, p_receipt_series, v_serial, v_receipt_snapshot)
  RETURNING id INTO v_receipt_id;

  -- 11. Transition claim to verified
  UPDATE public.payment_claims
  SET status = 'verified',
      reviewed_by = v_actor,
      review_reason = p_review_reason,
      matched_credit_id = v_credit.id,
      version = version + 1,
      updated_at = now()
  WHERE id = v_claim.id AND school_id = p_school_id;

  -- 12. Append-only audit event
  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, request_id, redacted_diff)
  VALUES (
    p_school_id, v_actor, 'finance.claim.verified', 'payment_claim', v_claim.id::text,
    p_review_reason, p_request_id,
    jsonb_build_object('paymentId', v_payment_id, 'receiptSerial', v_serial, 'amountPaise', v_credit.amount_paise)
  );

  -- 13. Transactional inbox + outbox rows (external delivery stays disabled/suppressed in strict mode)
  INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
  VALUES (
    p_school_id, v_claim.submitted_by, 'payment.posted',
    'Payment verified — receipt issued',
    'Your payment for tracking code ' || v_claim.tracking_code || ' has been verified.',
    '/parent'
  );

  INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, channel, template_key, payload, status)
  VALUES (
    p_school_id, v_event_id, v_claim.submitted_by, 'in_app', 'payment.posted',
    jsonb_build_object('trackingCode', v_claim.tracking_code, 'receiptId', v_receipt_id), 'delivered'
  );

  RETURN jsonb_build_object(
    'replayed', false,
    'paymentId', v_payment_id,
    'receiptId', v_receipt_id,
    'series', p_receipt_series,
    'serial', v_serial,
    'snapshot', v_receipt_snapshot
  );
END;
$$;

REVOKE ALL ON FUNCTION app_private.post_verified_payment_claim(uuid, uuid, uuid, integer, text, text, boolean, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.post_verified_payment_claim(uuid, uuid, uuid, integer, text, text, boolean, text, text) TO authenticated, service_role;
