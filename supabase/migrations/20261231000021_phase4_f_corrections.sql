-- 20261231000021_phase4_f_corrections.sql
-- SKP School OS 2.0 — Phase 4 Carry-Forward Corrections (F-B, F-C, F-D, F-E)
-- Forward-only additive migration ordered strictly after 20261231000020.
-- Preserves all existing posted ledger rows, RLS boundaries, and user-JWT posting RPC rules.

-- ─── F-B: Atomic Cash Handover Acknowledgement (one tx, row lock, version check) ─

CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_handovers_session
  ON public.cash_handovers (school_id, cash_session_id);

CREATE OR REPLACE FUNCTION public.finance_acknowledge_cash_handover(
  p_school_id uuid,
  p_cash_session_id uuid,
  p_expected_version integer,
  p_amount_paise bigint,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_sess public.cash_sessions%ROWTYPE;
  v_disc bigint;
  v_ho_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'fees.verify')
    OR app_private.has_capability(p_school_id, 'fees.close_period')
    OR app_private.has_capability(p_school_id, 'fees.collect')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise < 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
  END IF;

  -- Deterministic lock on cash_sessions row prevents simultaneous double-handover
  SELECT * INTO v_sess
  FROM public.cash_sessions
  WHERE id = p_cash_session_id AND school_id = p_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CASH_SESSION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_sess.status = 'closed' THEN
    RAISE EXCEPTION 'HANDOVER_ALREADY_ACKNOWLEDGED' USING ERRCODE = '23505';
  END IF;
  IF v_sess.status <> 'handover_pending' THEN
    RAISE EXCEPTION 'INVALID_SESSION_STATE' USING ERRCODE = '22023';
  END IF;
  IF p_expected_version IS NOT NULL AND v_sess.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION' USING ERRCODE = '40001';
  END IF;
  IF v_sess.cashier_profile_id = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

  v_disc := p_amount_paise - COALESCE(v_sess.counted_closing_paise, 0);

  INSERT INTO public.cash_handovers (
    school_id, cash_session_id, handed_over_by, received_by,
    amount_paise, discrepancy_paise, note
  ) VALUES (
    p_school_id, v_sess.id, v_sess.cashier_profile_id, v_actor,
    p_amount_paise, v_disc, NULLIF(trim(COALESCE(p_note, '')), '')
  ) RETURNING id INTO v_ho_id;

  UPDATE public.cash_sessions
  SET status = 'closed',
      handover_received_by = v_actor,
      handover_received_at = now(),
      version = version + 1
  WHERE id = v_sess.id AND school_id = p_school_id;

  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff
  ) VALUES (
    p_school_id, v_actor, 'finance.cash_handover.acknowledged', 'cash_session', v_sess.id::text,
    COALESCE(NULLIF(trim(COALESCE(p_note, '')), ''), 'Cash handover acknowledged'),
    jsonb_build_object('handoverId', v_ho_id, 'amountPaise', p_amount_paise, 'discrepancyPaise', v_disc)
  );

  RETURN jsonb_build_object(
    'handoverId', v_ho_id,
    'cashSessionId', v_sess.id,
    'discrepancyPaise', v_disc,
    'status', 'closed',
    'version', v_sess.version + 1
  );
END;
$$;
REVOKE ALL ON FUNCTION public.finance_acknowledge_cash_handover(uuid, uuid, integer, bigint, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_acknowledge_cash_handover(uuid, uuid, integer, bigint, text) TO authenticated;

-- ─── F-D: Policy-Driven Excess Credit & Server-Controlled Receipt Series ───────

ALTER TABLE public.school_settings_private
  ADD COLUMN IF NOT EXISTS allow_unapplied_credit boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS excess_credit_policy_approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS excess_credit_policy_approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS excess_credit_policy_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS receipt_series_bank text,
  ADD COLUMN IF NOT EXISTS receipt_series_cash text;
CREATE INDEX IF NOT EXISTS idx_ssp_credit_approver ON public.school_settings_private (excess_credit_policy_approved_by)
  WHERE excess_credit_policy_approved_by IS NOT NULL;

CREATE OR REPLACE FUNCTION app_private.is_unapplied_credit_allowed(
  p_school_id uuid,
  p_invoice_ids uuid[]
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_school_ok boolean := false;
  v_plan_ok boolean := false;
BEGIN
  SELECT (allow_unapplied_credit AND excess_credit_policy_approved)
  INTO v_school_ok
  FROM public.school_settings_private
  WHERE school_id = p_school_id
  LIMIT 1;

  IF COALESCE(v_school_ok, false) THEN
    RETURN true;
  END IF;

  IF p_invoice_ids IS NULL OR array_length(p_invoice_ids, 1) IS NULL THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.invoices i
    JOIN public.fee_plans fp ON fp.id = i.fee_plan_id AND fp.school_id = i.school_id
    WHERE i.school_id = p_school_id
      AND i.id = ANY(p_invoice_ids)
      AND fp.status IN ('approved', 'published')
      AND fp.allow_unapplied_credit = true
      AND (fp.effective_from IS NULL OR fp.effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
      AND (fp.effective_until IS NULL OR fp.effective_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
  ) INTO v_plan_ok;

  RETURN COALESCE(v_plan_ok, false);
END;
$$;
REVOKE ALL ON FUNCTION app_private.is_unapplied_credit_allowed(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_unapplied_credit_allowed(uuid, uuid[]) TO authenticated, service_role;

-- Update bank/UPI claim posting to ignore caller allow-credit checkbox and resolve policy from DB!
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
  v_cfg_series text;
  v_series text;
  v_result jsonb;
  v_mode text;
  v_j_dr bigint;
  v_j_cr bigint;
BEGIN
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

  -- Server-controlled receipt series (never trust arbitrary caller prefix!)
  SELECT NULLIF(trim(receipt_series_bank), '') INTO v_cfg_series
  FROM public.school_settings_private
  WHERE school_id = p_school_id LIMIT 1;
  v_series := COALESCE(v_cfg_series, 'SKP-REC-' || to_char(v_posted_date, 'YYYY'));

  IF p_idempotency_key IS NOT NULL AND p_payload_digest IS NOT NULL THEN
    v_idem := app_private.assert_or_get_idempotency(
      p_school_id, v_actor, 'finance.verify_claim', p_idempotency_key, p_payload_digest
    );
    IF v_idem IS NOT NULL THEN
      RETURN v_idem || jsonb_build_object('replayed', true);
    END IF;
  END IF;

  SELECT * INTO v_claim
  FROM public.payment_claims
  WHERE id = p_claim_id AND school_id = p_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLAIM_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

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

  PERFORM app_private.lock_finance_period(p_school_id);
  IF app_private.is_period_closed(p_school_id, v_posted_date, NULL) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  IF v_claim.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION' USING ERRCODE = '40001';
  END IF;

  IF v_claim.status NOT IN ('submitted', 'reviewing', 'clarification') THEN
    RAISE EXCEPTION 'INVALID_CLAIM_STATE' USING ERRCODE = '22023';
  END IF;

  IF v_claim.submitted_by IS NOT NULL AND v_claim.submitted_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_instr FROM public.payment_instructions
  WHERE id = v_claim.instruction_id AND school_id = p_school_id FOR UPDATE;
  SELECT * INTO v_instr_dest FROM public.payment_destinations
  WHERE id = v_instr.destination_id AND school_id = p_school_id;
  SELECT * INTO v_credit FROM public.bank_credits
  WHERE id = p_matched_credit_id AND school_id = p_school_id FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'BANK_CREDIT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_credit.receiving_account_key <> v_instr_dest.receiving_account_key THEN
    RAISE EXCEPTION 'DESTINATION_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF v_credit.amount_paise <> v_claim.amount_paise THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF NOT v_credit.reference_reliable AND NULLIF(trim(COALESCE(p_manual_ref_confirm_note, '')), '') IS NULL THEN
    RAISE EXCEPTION 'REFERENCE_CONFIRMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payments WHERE school_id = p_school_id AND credit_id = v_credit.id) THEN
    RAISE EXCEPTION 'BANK_CREDIT_ALREADY_POSTED' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_debtor FROM public.debtor_accounts
  WHERE id = v_instr.debtor_id AND school_id = p_school_id FOR UPDATE;

  FOR v_alloc IN
    SELECT value FROM jsonb_array_elements(v_instr.proposed_allocations)
    ORDER BY (value->>'invoiceId')
  LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_alloc_amt := (v_alloc->>'amountPaise')::bigint;

    IF v_inv_id = ANY(v_seen_invoices) THEN RAISE EXCEPTION 'DUPLICATE_INVOICE_ALLOCATION' USING ERRCODE = '22023'; END IF;
    v_seen_invoices := array_append(v_seen_invoices, v_inv_id);
    IF v_alloc_amt IS NULL OR v_alloc_amt <= 0 THEN RAISE EXCEPTION 'INVALID_ALLOCATION_AMOUNT' USING ERRCODE = '22023'; END IF;

    SELECT * INTO v_inv FROM public.invoices
    WHERE id = v_inv_id AND school_id = p_school_id AND debtor_id = v_instr.debtor_id FOR UPDATE;
    IF NOT FOUND OR v_inv.state = 'void' THEN RAISE EXCEPTION 'INVOICE_NOT_ELIGIBLE' USING ERRCODE = '22023'; END IF;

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
  -- F-D: IGNORE reviewer checkbox! Require effective approved plan or school policy in DB!
  IF v_unapplied > 0 AND NOT app_private.is_unapplied_credit_allowed(p_school_id, v_seen_invoices) THEN
    RAISE EXCEPTION 'OVERPAYMENT_POLICY_DISABLED' USING ERRCODE = '22023';
  END IF;

  v_mode := CASE WHEN v_claim.method IN ('upi', 'bank_transfer') THEN v_claim.method ELSE 'bank_transfer' END;

  INSERT INTO public.payments (
    school_id, debtor_id, claim_id, credit_id, mode,
    amount_paise, unapplied_credit_paise, settled_at, posted_by, reference_masked
  ) VALUES (
    p_school_id, v_instr.debtor_id, v_claim.id, v_credit.id, v_mode,
    v_credit.amount_paise, v_unapplied, v_credit.settled_at, v_actor, right(v_claim.normalized_ref, 4)
  ) RETURNING id INTO v_payment_id;

  FOR v_alloc IN SELECT value FROM jsonb_array_elements(v_instr.proposed_allocations) LOOP
    v_inv_id := (v_alloc->>'invoiceId')::uuid;
    v_alloc_amt := (v_alloc->>'amountPaise')::bigint;
    INSERT INTO public.payment_allocations (school_id, payment_id, invoice_id, amount_paise)
    VALUES (p_school_id, v_payment_id, v_inv_id, v_alloc_amt);
    v_inv_paid := app_private.invoice_net_paid_paise(p_school_id, v_inv_id);
    UPDATE public.invoices
    SET state = CASE
                  WHEN v_inv_paid >= GREATEST(0::bigint, total_paise - concession_paise) AND GREATEST(0::bigint, total_paise - concession_paise) > 0 THEN 'paid'
                  WHEN v_inv_paid > 0 THEN 'partial' ELSE 'open' END,
        version = version + 1, updated_at = now()
    WHERE id = v_inv_id AND school_id = p_school_id;
  END LOOP;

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
  INTO v_j_dr, v_j_cr FROM public.journal_lines
  WHERE school_id = p_school_id AND journal_entry_id = v_journal_id;
  IF v_j_dr <> v_j_cr THEN RAISE EXCEPTION 'JOURNAL_UNBALANCED' USING ERRCODE = '23514'; END IF;

  INSERT INTO public.receipt_sequences (school_id, series, last_serial)
  VALUES (p_school_id, v_series, 0) ON CONFLICT (school_id, series) DO NOTHING;
  UPDATE public.receipt_sequences SET last_serial = last_serial + 1
  WHERE school_id = p_school_id AND series = v_series RETURNING last_serial INTO v_serial;

  SELECT s.profile_id, s.full_name, s.admission_no
  INTO v_student_profile_id, v_student_name, v_admission_no
  FROM public.debtor_accounts da
  LEFT JOIN public.students s ON s.id = da.student_id AND s.school_id = da.school_id
  WHERE da.id = v_instr.debtor_id AND da.school_id = p_school_id;

  IF v_debtor.application_id IS NOT NULL THEN
    SELECT * INTO v_app FROM public.applications
    WHERE id = v_debtor.application_id AND school_id = p_school_id FOR UPDATE;
    v_applicant_name := v_app.applicant_name;
  END IF;

  v_receipt_snapshot := jsonb_build_object(
    'series', v_series, 'serial', v_serial,
    'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'),
    'issuedAt', now(), 'settledAt', v_credit.settled_at, 'postedDate', v_posted_date,
    'mode', v_mode, 'amountPaise', v_credit.amount_paise,
    'allocatedPaise', v_allocated_sum, 'unappliedCreditPaise', v_unapplied,
    'allocations', v_instr.proposed_allocations,
    'studentName', v_student_name, 'admissionNo', v_admission_no,
    'applicantName', v_applicant_name, 'applicationRef', v_app.reference_code,
    'maskedRef', right(v_claim.normalized_ref, 4), 'issuerProfileId', v_actor
  );

  INSERT INTO public.receipts (school_id, payment_id, series, serial, snapshot)
  VALUES (p_school_id, v_payment_id, v_series, v_serial, v_receipt_snapshot)
  RETURNING id INTO v_receipt_id;

  UPDATE public.payment_claims
  SET status = 'verified', reviewed_by = v_actor, review_reason = p_review_reason,
      matched_credit_id = v_credit.id, version = version + 1, updated_at = now()
  WHERE id = v_claim.id AND school_id = p_school_id;

  UPDATE public.payment_instructions SET status = 'settled'
  WHERE id = v_instr.id AND school_id = p_school_id;

  UPDATE public.bank_credits
  SET exception_state = 'resolved',
      exception_resolution = COALESCE(exception_resolution, 'Matched to claim ' || v_claim.tracking_code),
      resolved_by = v_actor, resolved_at = now()
  WHERE id = v_credit.id AND school_id = p_school_id;

  IF v_debtor.application_id IS NOT NULL AND v_app.id IS NOT NULL THEN
    SELECT COALESCE(SUM(app_private.invoice_net_paid_paise(p_school_id, i.id)), 0)
    INTO v_app_paid FROM public.invoices i
    WHERE i.school_id = p_school_id AND i.debtor_id = v_debtor.id AND i.source_type = 'admission' AND i.state <> 'void';
    IF v_app.payment_required_paise > 0 AND v_app_paid >= v_app.payment_required_paise AND v_app.payment_verified_at IS NULL THEN
      UPDATE public.applications
      SET payment_verified_at = now(),
          status = CASE WHEN status = 'payment_pending' THEN 'accepted' ELSE status END
      WHERE id = v_app.id AND school_id = p_school_id;
      INSERT INTO public.application_events (school_id, application_id, actor_profile_id, from_status, to_status, is_family_visible, reason, payload)
      VALUES (p_school_id, v_app.id, v_actor, v_app.status,
              CASE WHEN v_app.status = 'payment_pending' THEN 'accepted' ELSE v_app.status END, true,
              'Admission fee verified by school accounts. Official receipt issued.',
              jsonb_build_object('receiptId', v_receipt_id, 'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0')));
    ELSE
      INSERT INTO public.application_events (school_id, application_id, actor_profile_id, from_status, to_status, is_family_visible, reason, payload)
      VALUES (p_school_id, v_app.id, v_actor, v_app.status, v_app.status, true,
              'Payment verified and receipt issued.',
              jsonb_build_object('receiptId', v_receipt_id, 'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0')));
    END IF;
  END IF;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, request_id, redacted_diff)
  VALUES (p_school_id, v_actor, 'finance.claim.verified', 'payment_claim', v_claim.id::text, p_review_reason, p_request_id,
          jsonb_build_object('paymentId', v_payment_id, 'receiptId', v_receipt_id, 'receiptSerial', v_serial, 'mode', v_mode, 'amountPaise', v_credit.amount_paise, 'unappliedCreditPaise', v_unapplied));

  IF v_claim.submitted_by IS NOT NULL THEN
    INSERT INTO public.inbox_messages (school_id, recipient_profile_id, event_key, title, body, action_link)
    VALUES (p_school_id, v_claim.submitted_by, 'payment.posted',
            'Payment verified — receipt issued',
            'Your payment for tracking code ' || v_claim.tracking_code || ' has been verified.',
            '/api/v1/receipts/' || v_receipt_id::text);
    INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, channel, template_key, payload, status)
    VALUES (p_school_id, v_event_id, v_claim.submitted_by, 'in_app', 'payment.posted',
            jsonb_build_object('trackingCode', v_claim.tracking_code, 'receiptId', v_receipt_id), 'delivered');
  END IF;

  v_result := jsonb_build_object(
    'replayed', false, 'paymentId', v_payment_id, 'receiptId', v_receipt_id,
    'series', v_series, 'serial', v_serial,
    'receiptNumber', v_series || '-' || lpad(v_serial::text, 6, '0'),
    'mode', v_mode, 'amountPaise', v_credit.amount_paise, 'unappliedCreditPaise', v_unapplied,
    'snapshot', v_receipt_snapshot
  );

  IF p_idempotency_key IS NOT NULL AND p_payload_digest IS NOT NULL THEN
    INSERT INTO app_private.idempotency_keys (school_id, actor_profile_id, operation, idempotency_key, payload_digest, response_status, response_body)
    VALUES (p_school_id, v_actor, 'finance.verify_claim', p_idempotency_key, p_payload_digest, 200, v_result)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION app_private.post_verified_payment_claim_v2(uuid, uuid, uuid, integer, text, text, boolean, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.post_verified_payment_claim_v2(uuid, uuid, uuid, integer, text, text, boolean, text, text, text, text) TO service_role;

-- Update counter cash to use the exact same DB-resolved excess-credit & receipt series policy!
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
  v_cfg_series text;
  v_series text;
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

  PERFORM app_private.lock_finance_period(p_school_id);
  IF app_private.is_period_closed(p_school_id, v_posted_date, NULL) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE = '22023';
  END IF;

  SELECT NULLIF(trim(receipt_series_cash), '') INTO v_cfg_series
  FROM public.school_settings_private
  WHERE school_id = p_school_id LIMIT 1;
  v_series := COALESCE(v_cfg_series, 'SKP-CSH-' || to_char(v_posted_date, 'YYYY'));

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
  -- F-D: IGNORE caller checkbox! Require effective approved plan or school policy in DB!
  IF v_unapplied > 0 AND NOT app_private.is_unapplied_credit_allowed(p_school_id, v_seen) THEN
    RAISE EXCEPTION 'OVERPAYMENT_POLICY_DISABLED' USING ERRCODE = '22023';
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

-- ─── F-E: Scoped Student Group Memberships (no silent billing of non-members!) ─

CREATE TABLE IF NOT EXISTS public.student_group_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  academic_year_id uuid NOT NULL,
  student_id uuid NOT NULL,
  group_code text NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_sgm_lookup ON public.student_group_memberships (school_id, academic_year_id, group_code, status);
CREATE INDEX IF NOT EXISTS idx_sgm_student ON public.student_group_memberships (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_sgm_branch ON public.student_group_memberships (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sgm_created_by ON public.student_group_memberships (created_by) WHERE created_by IS NOT NULL;

ALTER TABLE public.student_group_memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY "sgm_select_scoped" ON public.student_group_memberships
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'fees.read')
    OR app_private.has_capability(school_id, 'fees.generate')
    OR app_private.has_capability(school_id, 'records.read_all')
    OR app_private.has_capability(school_id, 'records.write_registry')
  );
REVOKE ALL ON TABLE public.student_group_memberships FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE public.student_group_memberships FROM authenticated;
GRANT SELECT ON TABLE public.student_group_memberships TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.student_group_memberships TO service_role;

-- ─── F-C: Carry-Forward Intervening Unclosed Days in finance_period_summary ───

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
  v_base_date date := NULL;
  v_base_utc timestamptz := NULL;
  v_open_base_cash bigint := 0;
  v_open_base_bank bigint := 0;
  v_cf_cash bigint := 0;
  v_cf_bank bigint := 0;
  v_open_cash bigint := 0;
  v_open_bank bigint := 0;
  v_open_source text := 'none';
  v_unclosed_dates jsonb := '[]'::jsonb;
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

  v_start_utc := (p_period_start::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_end_excl_utc := ((p_period_end + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');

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
    v_open_base_cash := v_ob.opening_cash_paise;
    v_open_base_bank := v_ob.opening_bank_paise;
    v_open_source := 'opening_balance:' || v_ob.effective_date::text;
    v_base_date := v_ob.effective_date;
    v_base_utc := (v_ob.effective_date::timestamp AT TIME ZONE 'Asia/Kolkata');
  ELSIF v_has_prev_cp THEN
    v_open_base_cash := v_prev_cp.closing_cash_paise;
    v_open_base_bank := v_prev_cp.closing_bank_paise;
    v_open_source := 'prior_close:' || v_prev_cp.period_end::text;
    v_base_date := v_prev_cp.period_end + 1;
    v_base_utc := ((v_prev_cp.period_end + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');
  END IF;

  -- F-C: Roll forward ANY intervening unclosed/reopened activity in [v_base_utc, v_start_utc)!
  IF v_base_utc IS NOT NULL AND v_base_utc < v_start_utc THEN
    SELECT
      COALESCE(SUM(CASE WHEN p.mode = 'cash' THEN p.amount_paise ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN p.mode <> 'cash' THEN p.amount_paise ELSE 0 END), 0)
    INTO v_cf_cash, v_cf_bank
    FROM public.payments p
    WHERE p.school_id = p_school_id
      AND p.posted_at >= v_base_utc AND p.posted_at < v_start_utc
      AND (p_academic_year_id IS NULL OR EXISTS (
        SELECT 1 FROM public.payment_allocations pa
        JOIN public.invoices i ON i.id = pa.invoice_id AND i.school_id = pa.school_id
        WHERE pa.payment_id = p.id AND i.academic_year_id = p_academic_year_id
      ));

    SELECT
      v_cf_cash - COALESCE(SUM(CASE WHEN p.mode = 'cash' THEN r.amount_paise ELSE 0 END), 0),
      v_cf_bank - COALESCE(SUM(CASE WHEN p.mode <> 'cash' THEN r.amount_paise ELSE 0 END), 0)
    INTO v_cf_cash, v_cf_bank
    FROM public.reversals r
    JOIN public.payments p ON p.id = r.payment_id AND p.school_id = r.school_id
    WHERE r.school_id = p_school_id AND r.status = 'posted'
      AND r.posted_at >= v_base_utc AND r.posted_at < v_start_utc;

    SELECT v_cf_bank - COALESCE(SUM(rf.amount_paise), 0)
    INTO v_cf_bank
    FROM public.refunds rf
    WHERE rf.school_id = p_school_id AND rf.status = 'refunded'
      AND rf.debit_confirmed_at >= v_base_utc AND rf.debit_confirmed_at < v_start_utc;

    SELECT
      v_cf_cash - COALESCE(SUM(CASE WHEN vp.mode = 'cash' THEN vp.amount_paise ELSE 0 END), 0),
      v_cf_bank - COALESCE(SUM(CASE WHEN vp.mode <> 'cash' THEN vp.amount_paise ELSE 0 END), 0)
    INTO v_cf_cash, v_cf_bank
    FROM public.vendor_payments vp
    WHERE vp.school_id = p_school_id
      AND vp.paid_date >= v_base_date AND vp.paid_date < p_period_start;

    SELECT
      v_cf_cash - COALESCE(SUM(cd.amount_paise), 0),
      v_cf_bank + COALESCE(SUM(cd.amount_paise), 0)
    INTO v_cf_cash, v_cf_bank
    FROM public.cash_bank_deposits cd
    WHERE cd.school_id = p_school_id AND cd.status = 'verified'
      AND cd.deposit_date >= v_base_date AND cd.deposit_date < p_period_start
      AND (p_branch_id IS NULL OR cd.branch_id IS NULL OR cd.branch_id = p_branch_id);

    SELECT COALESCE(jsonb_agg(DISTINCT d ORDER BY d), '[]'::jsonb)
    INTO v_unclosed_dates
    FROM (
      SELECT (p.posted_at AT TIME ZONE 'Asia/Kolkata')::date AS d
      FROM public.payments p
      WHERE p.school_id = p_school_id AND p.posted_at >= v_base_utc AND p.posted_at < v_start_utc
      UNION
      SELECT (r.posted_at AT TIME ZONE 'Asia/Kolkata')::date AS d
      FROM public.reversals r
      WHERE r.school_id = p_school_id AND r.status = 'posted' AND r.posted_at >= v_base_utc AND r.posted_at < v_start_utc
      UNION
      SELECT (rf.debit_confirmed_at AT TIME ZONE 'Asia/Kolkata')::date AS d
      FROM public.refunds rf
      WHERE rf.school_id = p_school_id AND rf.status = 'refunded' AND rf.debit_confirmed_at >= v_base_utc AND rf.debit_confirmed_at < v_start_utc
      UNION
      SELECT vp.paid_date AS d
      FROM public.vendor_payments vp
      WHERE vp.school_id = p_school_id AND vp.paid_date >= v_base_date AND vp.paid_date < p_period_start
      UNION
      SELECT cd.deposit_date AS d
      FROM public.cash_bank_deposits cd
      WHERE cd.school_id = p_school_id AND cd.status = 'verified' AND cd.deposit_date >= v_base_date AND cd.deposit_date < p_period_start
    ) act
    WHERE NOT app_private.is_period_closed(p_school_id, act.d, p_branch_id);
  END IF;

  v_open_cash := v_open_base_cash + v_cf_cash;
  v_open_bank := v_open_base_bank + v_cf_bank;

  SELECT
    COALESCE(SUM(CASE WHEN p.mode = 'cash' THEN p.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.mode = 'upi' THEN p.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.mode = 'bank_transfer' THEN p.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.mode = 'cheque' THEN p.amount_paise ELSE 0 END), 0)
  INTO v_gross_cash, v_gross_upi, v_gross_bank, v_gross_cheque
  FROM public.payments p
  WHERE p.school_id = p_school_id
    AND p.posted_at >= v_start_utc AND p.posted_at < v_end_excl_utc
    AND (p_academic_year_id IS NULL OR EXISTS (
      SELECT 1 FROM public.payment_allocations pa
      JOIN public.invoices i ON i.id = pa.invoice_id AND i.school_id = pa.school_id
      WHERE pa.payment_id = p.id AND i.academic_year_id = p_academic_year_id
    ));

  SELECT
    COALESCE(SUM(CASE WHEN p.mode = 'cash' THEN r.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.mode <> 'cash' THEN r.amount_paise ELSE 0 END), 0)
  INTO v_rev_cash, v_rev_bank
  FROM public.reversals r
  JOIN public.payments p ON p.id = r.payment_id AND p.school_id = r.school_id
  WHERE r.school_id = p_school_id AND r.status = 'posted'
    AND r.posted_at IS NOT NULL AND r.posted_at >= v_start_utc AND r.posted_at < v_end_excl_utc;

  SELECT COALESCE(SUM(rf.amount_paise), 0)
  INTO v_refunds_debited
  FROM public.refunds rf
  WHERE rf.school_id = p_school_id AND rf.status = 'refunded'
    AND rf.debit_confirmed_at IS NOT NULL AND rf.debit_confirmed_at >= v_start_utc AND rf.debit_confirmed_at < v_end_excl_utc;

  SELECT
    COALESCE(SUM(CASE WHEN vp.mode = 'cash' THEN vp.amount_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN vp.mode <> 'cash' THEN vp.amount_paise ELSE 0 END), 0)
  INTO v_exp_cash, v_exp_bank
  FROM public.vendor_payments vp
  WHERE vp.school_id = p_school_id AND vp.paid_date BETWEEN p_period_start AND p_period_end;

  SELECT COALESCE(SUM(cd.amount_paise), 0)
  INTO v_custody_deposit
  FROM public.cash_bank_deposits cd
  WHERE cd.school_id = p_school_id AND cd.status = 'verified'
    AND cd.deposit_date BETWEEN p_period_start AND p_period_end
    AND (p_branch_id IS NULL OR cd.branch_id IS NULL OR cd.branch_id = p_branch_id);

  SELECT COALESCE(SUM(u.amount_paise), 0)
  INTO v_credit_applied
  FROM public.debtor_credit_usages u
  WHERE u.school_id = p_school_id AND u.usage_type = 'applied_to_invoice'
    AND u.created_at >= v_start_utc AND u.created_at < v_end_excl_utc;

  SELECT GREATEST(
    0::bigint,
    COALESCE((SELECT SUM(p.unapplied_credit_paise) FROM public.payments p WHERE p.school_id = p_school_id AND p.posted_at < v_end_excl_utc), 0::bigint)
    + COALESCE((SELECT SUM(ia.credit_note_excess_paise) FROM public.invoice_adjustments ia WHERE ia.school_id = p_school_id AND ia.status = 'applied' AND ia.applied_at < v_end_excl_utc), 0::bigint)
    - COALESCE((SELECT SUM(u.amount_paise) FROM public.debtor_credit_usages u WHERE u.school_id = p_school_id AND u.created_at < v_end_excl_utc), 0::bigint)
  ) INTO v_credit_available;

  SELECT COALESCE(SUM(cl.amount_paise), 0)
  INTO v_unsettled_claims
  FROM public.payment_claims cl
  WHERE cl.school_id = p_school_id AND cl.status IN ('submitted', 'reviewing', 'clarification') AND cl.created_at < v_end_excl_utc;

  SELECT COALESCE(SUM(ch.amount_paise), 0)
  INTO v_unsettled_cheques
  FROM public.cheque_instruments ch
  WHERE ch.school_id = p_school_id AND ch.status = 'pending' AND ch.cheque_date <= p_period_end;

  SELECT COALESCE(SUM(jl.debit_paise), 0), COALESCE(SUM(jl.credit_paise), 0)
  INTO v_journal_dr, v_journal_cr
  FROM public.journal_lines jl
  JOIN public.journal_entries je ON je.id = jl.journal_entry_id AND je.school_id = jl.school_id
  WHERE jl.school_id = p_school_id AND je.posted_date BETWEEN p_period_start AND p_period_end;

  v_gross_total := v_gross_cash + v_gross_upi + v_gross_bank + v_gross_cheque;
  v_net_collections := v_gross_total - (v_rev_cash + v_rev_bank) - v_refunds_debited;
  v_expected_cash := v_open_cash + v_gross_cash - v_rev_cash - v_exp_cash - v_custody_deposit;
  v_expected_bank := v_open_bank + v_gross_upi + v_gross_bank + v_gross_cheque - v_rev_bank - v_refunds_debited - v_exp_bank + v_custody_deposit;

  v_has_cash_activity := (v_gross_cash > 0 OR v_rev_cash > 0 OR v_exp_cash > 0 OR v_custody_deposit > 0
    OR EXISTS (SELECT 1 FROM public.cash_sessions cs WHERE cs.school_id = p_school_id AND cs.session_date BETWEEN p_period_start AND p_period_end));
  v_has_bank_activity := (v_gross_upi > 0 OR v_gross_bank > 0 OR v_gross_cheque > 0 OR v_rev_bank > 0 OR v_refunds_debited > 0 OR v_exp_bank > 0 OR v_custody_deposit > 0);

  SELECT id, status, revision_no, counted_cash_paise, unexplained_variance_paise, bank_reconciliation_ref, closed_at
  INTO v_active_close
  FROM public.close_periods cp
  WHERE cp.school_id = p_school_id AND cp.period_start = p_period_start AND cp.period_end = p_period_end
  LIMIT 1;

  RETURN jsonb_build_object(
    'periodStart', p_period_start,
    'periodEnd', p_period_end,
    'utcStartInclusive', v_start_utc,
    'utcEndExclusive', v_end_excl_utc,
    'openingSource', v_open_source,
    'openingBaseCashPaise', v_open_base_cash,
    'openingBaseBankPaise', v_open_base_bank,
    'carriedForwardCashPaise', v_cf_cash,
    'carriedForwardBankPaise', v_cf_bank,
    'carriedForwardFromUnclosedDays', (jsonb_array_length(v_unclosed_dates) > 0),
    'unclosedPriorDates', v_unclosed_dates,
    'openingCashPaise', v_open_cash,
    'openingBankPaise', v_open_bank,
    'openingTotalPaise', v_open_cash + v_open_bank,
    'grossByMethodPaise', jsonb_build_object('cash', v_gross_cash, 'upi', v_gross_upi, 'bank_transfer', v_gross_bank, 'cheque', v_gross_cheque),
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

-- Also block finance_close_period_v2 when unresolved/reopened prior active days sit between
-- the previous closed period and p_period_start (unless those earlier days are closed first!)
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

  PERFORM app_private.lock_finance_period(p_school_id);

  v_summary := public.finance_period_summary(p_school_id, p_period_start, p_period_end, p_branch_id, NULL);
  v_exp_cash := (v_summary->>'expectedCashPaise')::bigint;
  v_exp_bank := (v_summary->>'expectedBankPaise')::bigint;
  v_has_cash := (v_summary->>'hasCashActivity')::boolean;
  v_has_bank := (v_summary->>'hasBankActivity')::boolean;
  v_j_imbalance := (v_summary->>'journalImbalancePaise')::bigint;

  -- F-C: Refuse closing over unclosed/reopened intervening days unless explicitly reconciled & noted!
  IF jsonb_array_length(COALESCE(v_summary->'unclosedPriorDates', '[]'::jsonb)) > 0 THEN
    RAISE EXCEPTION 'UNRESOLVED_PRIOR_PERIOD' USING ERRCODE = '22023';
  END IF;

  IF v_j_imbalance <> 0 THEN
    RAISE EXCEPTION 'JOURNAL_UNBALANCED' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_existing
  FROM public.close_periods
  WHERE school_id = p_school_id AND period_start = p_period_start AND period_end = p_period_end
  FOR UPDATE;

  IF FOUND AND v_existing.status = 'closed' THEN
    IF v_existing.counted_cash_paise IS NOT DISTINCT FROM p_counted_cash_paise
       AND v_existing.cash_count_applicable = COALESCE(p_cash_count_applicable, true)
       AND v_existing.expected_cash_paise = v_exp_cash THEN
      RETURN jsonb_build_object('replayed', true, 'periodId', v_existing.id, 'status', 'closed', 'revisionNo', v_existing.revision_no, 'summary', v_summary);
    END IF;
    RAISE EXCEPTION 'PERIOD_ALREADY_CLOSED_CONFLICT' USING ERRCODE = '23505';
  END IF;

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

  SELECT COALESCE(MAX(revision_no), 0) + 1 INTO v_next_rev
  FROM public.close_period_revisions
  WHERE school_id = p_school_id AND period_start = p_period_start AND period_end = p_period_end;
  IF v_existing.id IS NOT NULL AND v_existing.status = 'reopened' THEN
    v_action := 'reclosed';
  END IF;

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
    v_summary, 'closed', v_next_rev, v_actor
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
        closed_by = v_actor, closed_at = now(),
        version = public.close_periods.version + 1, updated_at = now()
  RETURNING id INTO v_cp_id;

  INSERT INTO public.close_period_revisions (
    school_id, branch_id, close_period_id, period_start, period_end, period_type, revision_no,
    action, cash_count_applicable, cash_count_na_reason, opening_cash_paise, opening_bank_paise,
    expected_cash_paise, counted_cash_paise, cash_variance_paise,
    closing_cash_paise, closing_bank_paise, bank_reconciliation_ref,
    explanation, snapshot, actor_profile_id
  ) VALUES (
    p_school_id, p_branch_id, v_cp_id, p_period_start, p_period_end, p_period_type, v_next_rev,
    v_action, COALESCE(p_cash_count_applicable, true),
    CASE WHEN COALESCE(p_cash_count_applicable, true) THEN NULL ELSE trim(p_cash_count_na_reason) END,
    (v_summary->>'openingCashPaise')::bigint, (v_summary->>'openingBankPaise')::bigint,
    v_exp_cash, CASE WHEN COALESCE(p_cash_count_applicable, true) THEN p_counted_cash_paise ELSE NULL END, 0,
    v_exp_cash, v_exp_bank, NULLIF(trim(COALESCE(p_bank_reconciliation_ref, '')), ''),
    NULLIF(trim(COALESCE(p_explanation, '')), ''), v_summary, v_actor
  );

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'finance.period.' || v_action, 'close_period', v_cp_id::text,
          COALESCE(NULLIF(trim(COALESCE(p_explanation, '')), ''), 'Authoritative period close'),
          jsonb_build_object('revisionNo', v_next_rev, 'expectedCashPaise', v_exp_cash, 'closingBankPaise', v_exp_bank));

  RETURN jsonb_build_object('closed', true, 'replayed', false, 'periodId', v_cp_id, 'status', 'closed', 'revisionNo', v_next_rev, 'action', v_action, 'summary', v_summary);
END;
$$;
REVOKE ALL ON FUNCTION public.finance_close_period_v2(uuid, date, date, text, uuid, boolean, text, bigint, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.finance_close_period_v2(uuid, date, date, text, uuid, boolean, text, bigint, text, text) TO authenticated;
