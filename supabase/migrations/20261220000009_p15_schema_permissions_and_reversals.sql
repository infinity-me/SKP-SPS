-- 20261220000009_p15_schema_permissions_and_reversals.sql
-- SKP School OS 2.0 — Phase P1.5:
--   1. Add remaining 7 FK covering indexes (brings advisor unindexed_foreign_keys -> 0).
--   2. Add short_name & domain columns to school_settings_public.
--   3. Add institution operational config tables (school_settings_private, notification_preferences, feature_flags).
--   4. Add teaching_assignments (class/subject scope) and delegations (temporary expiry-bounded grants).
--   5. Add invoice-scoped reversal_allocations for partial multi-invoice reversal integrity.
--   6. Add app_private.has_aal2() & DB-level AAL2 enforcement for authenticated callers in post_verified_payment_claim().
--   7. Explicit least-privilege table grants & default-deny RLS policies (zero anon access to app_private).
--   NOTE: Zero seed/demo rows are inserted by this migration!

-- ─── 1. Remaining 7 FK covering indexes ──────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_calendar_events_created_by ON public.calendar_events (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_calendar_events_reviewed_by ON public.calendar_events (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fee_plans_approved_by ON public.fee_plans (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fee_plans_created_by ON public.fee_plans (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notices_created_by ON public.notices (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notices_reviewed_by ON public.notices (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_school_settings_public_updated_by ON public.school_settings_public (updated_by) WHERE updated_by IS NOT NULL;

-- ─── 2. Extend public school settings metadata (nullable, unpopulated) ──────
ALTER TABLE public.school_settings_public
  ADD COLUMN IF NOT EXISTS short_name text,
  ADD COLUMN IF NOT EXISTS domain text;

-- ─── 3. Private Institution Config, Notification Preferences & Feature Flags ─
CREATE TABLE IF NOT EXISTS public.school_settings_private (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL UNIQUE REFERENCES public.schools(id) ON DELETE RESTRICT,
  short_name text NOT NULL,
  domain text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  currency text NOT NULL DEFAULT 'INR',
  default_locale text NOT NULL DEFAULT 'en-IN',
  additional_locales text[] NOT NULL DEFAULT ARRAY['hi']::text[],
  mfa_enforced_for_staff boolean NOT NULL DEFAULT true,
  strict_offline_mode boolean NOT NULL DEFAULT true,
  external_delivery_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_school_settings_private_updated_by ON public.school_settings_private (updated_by) WHERE updated_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT, -- NULL = school-wide default
  channel text NOT NULL CHECK (channel IN ('in_app', 'email', 'whatsapp', 'push')),
  enabled boolean NOT NULL DEFAULT false,
  quiet_hours_start time,
  quiet_hours_end time,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_notif_pref_scope
  ON public.notification_preferences (
    school_id,
    COALESCE(profile_id, '00000000-0000-0000-0000-000000000000'::uuid),
    channel
  );
CREATE INDEX IF NOT EXISTS idx_notif_pref_profile ON public.notification_preferences (profile_id) WHERE profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.feature_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  key text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  description text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, key)
);
CREATE INDEX IF NOT EXISTS idx_feature_flags_updated_by ON public.feature_flags (updated_by) WHERE updated_by IS NOT NULL;

-- ─── 4. Assigned Class/Subject Scope & Temporary Delegations ─────────────────
CREATE TABLE IF NOT EXISTS public.teaching_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL,
  section_id uuid NOT NULL,
  subject_id uuid,
  is_class_teacher boolean NOT NULL DEFAULT false,
  is_substitute boolean NOT NULL DEFAULT false,
  valid_from date NOT NULL DEFAULT CURRENT_DATE,
  valid_to date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (valid_to IS NULL OR valid_to >= valid_from),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_teaching_assign_lookup ON public.teaching_assignments (school_id, profile_id, section_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_teaching_assign_year ON public.teaching_assignments (school_id, academic_year_id);
CREATE INDEX IF NOT EXISTS idx_teaching_assign_section ON public.teaching_assignments (school_id, section_id);
CREATE INDEX IF NOT EXISTS idx_teaching_assign_subject ON public.teaching_assignments (school_id, subject_id) WHERE subject_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_teaching_assign_profile ON public.teaching_assignments (profile_id);

CREATE TABLE IF NOT EXISTS public.delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  branch_id uuid,
  grantor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  delegate_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  permission_code text NOT NULL,
  reason text NOT NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (grantor_profile_id <> delegate_profile_id),
  CHECK (expires_at > starts_at),
  FOREIGN KEY (school_id, branch_id) REFERENCES public.branches(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_delegations_delegate_active ON public.delegations (school_id, delegate_profile_id, permission_code) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_delegations_branch ON public.delegations (school_id, branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_delegations_grantor ON public.delegations (grantor_profile_id);

-- ─── 5. Invoice-Scoped Reversal Allocations ──────────────────────────────────
ALTER TABLE public.reversals DROP CONSTRAINT IF EXISTS reversals_school_id_id_key;
ALTER TABLE public.reversals ADD CONSTRAINT reversals_school_id_id_key UNIQUE (school_id, id);

CREATE TABLE IF NOT EXISTS public.reversal_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  reversal_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, reversal_id) REFERENCES public.reversals(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, invoice_id) REFERENCES public.invoices(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_reversal_alloc_school_reversal ON public.reversal_allocations (school_id, reversal_id);
CREATE INDEX IF NOT EXISTS idx_reversal_alloc_school_invoice ON public.reversal_allocations (school_id, invoice_id);

-- ─── 6. DB-Level AAL2 Helper & Hardened Payment Posting RPC ──────────────────
CREATE OR REPLACE FUNCTION app_private.has_aal2()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt())->>'aal', '') = 'aal2';
$$;
REVOKE ALL ON FUNCTION app_private.has_aal2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.has_aal2() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.is_assigned_teacher(p_school_id uuid, p_section_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.teaching_assignments ta
    JOIN public.profiles p ON p.id = ta.profile_id
    WHERE p.auth_user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND ta.school_id = p_school_id
      AND ta.section_id = p_section_id
      AND ta.status = 'active'
      AND ta.valid_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (ta.valid_to IS NULL OR ta.valid_to >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
  );
$$;
REVOKE ALL ON FUNCTION app_private.is_assigned_teacher(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_assigned_teacher(uuid, uuid) TO authenticated, service_role;

-- Upgrade post_verified_payment_claim to require AAL2 for authenticated callers & use reversal_allocations!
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
  v_actor := app_private.current_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  IF current_setting('role', true) = 'authenticated' AND NOT app_private.has_aal2() THEN
    RAISE EXCEPTION 'MFA_AAL2_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    app_private.has_capability(p_school_id, 'finance.claim.review')
    OR app_private.has_capability(p_school_id, 'fees.verify')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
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

  IF v_claim.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION' USING ERRCODE = '40001';
  END IF;

  IF v_claim.status NOT IN ('submitted', 'reviewing', 'clarification') THEN
    RAISE EXCEPTION 'INVALID_CLAIM_STATE' USING ERRCODE = '22023';
  END IF;

  IF v_claim.submitted_by = v_actor THEN
    RAISE EXCEPTION 'SELF_APPROVAL_PROHIBITED' USING ERRCODE = '42501';
  END IF;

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

  IF EXISTS (
    SELECT 1 FROM public.payments
    WHERE school_id = p_school_id AND credit_id = v_credit.id
  ) THEN
    RAISE EXCEPTION 'BANK_CREDIT_ALREADY_POSTED' USING ERRCODE = '23505';
  END IF;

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

    -- Invoice-scoped reversal accounting (fixes multi-invoice partial reversal double-subtraction)
    SELECT COALESCE(SUM(pa.amount_paise), 0)
      - COALESCE((
          SELECT SUM(ra.amount_paise)
          FROM public.reversal_allocations ra
          JOIN public.reversals r ON r.id = ra.reversal_id AND r.school_id = ra.school_id
          WHERE ra.school_id = p_school_id
            AND ra.invoice_id = v_inv_id
            AND r.posted_at IS NOT NULL
        ), 0)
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

    SELECT COALESCE(SUM(pa.amount_paise), 0)
      - COALESCE((
          SELECT SUM(ra.amount_paise)
          FROM public.reversal_allocations ra
          JOIN public.reversals r ON r.id = ra.reversal_id AND r.school_id = ra.school_id
          WHERE ra.school_id = p_school_id
            AND ra.invoice_id = v_inv_id
            AND r.posted_at IS NOT NULL
        ), 0)
    INTO v_inv_paid
    FROM public.payment_allocations pa
    WHERE pa.school_id = p_school_id AND pa.invoice_id = v_inv_id;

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

  UPDATE public.payment_claims
  SET status = 'verified',
      reviewed_by = v_actor,
      review_reason = p_review_reason,
      matched_credit_id = v_credit.id,
      version = version + 1,
      updated_at = now()
  WHERE id = v_claim.id AND school_id = p_school_id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, request_id, redacted_diff)
  VALUES (
    p_school_id, v_actor, 'finance.claim.verified', 'payment_claim', v_claim.id::text,
    p_review_reason, p_request_id,
    jsonb_build_object('paymentId', v_payment_id, 'receiptSerial', v_serial, 'amountPaise', v_credit.amount_paise)
  );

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

-- ─── 7. Default-Deny RLS & Least-Privilege Grants for New Tables ─────────────
ALTER TABLE public.school_settings_private ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teaching_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reversal_allocations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "school_settings_private_select_admin" ON public.school_settings_private
  FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'settings.manage'));

CREATE POLICY "notif_pref_select_self_or_admin" ON public.notification_preferences
  FOR SELECT TO authenticated
  USING (
    profile_id = app_private.current_profile_id()
    OR (profile_id IS NULL AND app_private.is_school_member(school_id))
    OR app_private.has_capability(school_id, 'settings.manage')
  );

CREATE POLICY "feature_flags_select_member" ON public.feature_flags
  FOR SELECT TO authenticated
  USING (app_private.is_school_member(school_id));

CREATE POLICY "teaching_assignments_select_self_or_admin" ON public.teaching_assignments
  FOR SELECT TO authenticated
  USING (
    profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'records.read_all')
    OR app_private.has_capability(school_id, 'roles.assign')
  );

CREATE POLICY "delegations_select_party_or_admin" ON public.delegations
  FOR SELECT TO authenticated
  USING (
    grantor_profile_id = app_private.current_profile_id()
    OR delegate_profile_id = app_private.current_profile_id()
    OR app_private.has_capability(school_id, 'roles.assign')
    OR app_private.has_capability(school_id, 'permissions.grant')
  );

CREATE POLICY "reversal_alloc_select_accounts" ON public.reversal_allocations
  FOR SELECT TO authenticated
  USING (
    app_private.has_capability(school_id, 'finance.claim.review')
    OR app_private.has_capability(school_id, 'fees.verify')
  );

-- Explicit Postgres 17 grants (authenticated ONLY; anon strictly denied!)
GRANT SELECT ON TABLE
  public.school_settings_private,
  public.notification_preferences,
  public.feature_flags,
  public.teaching_assignments,
  public.delegations,
  public.reversal_allocations
TO authenticated;

REVOKE ALL ON TABLE
  public.school_settings_private,
  public.notification_preferences,
  public.feature_flags,
  public.teaching_assignments,
  public.delegations,
  public.reversal_allocations
FROM anon;
