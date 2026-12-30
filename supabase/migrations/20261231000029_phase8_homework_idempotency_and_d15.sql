-- 20261231000029_phase8_homework_idempotency_and_d15.sql
-- SKP School OS 2.0 — Phase 8 v0.1.2 (Isolated CI Only until owner approves staging)
-- 1. Homework submission payload/attachment SHA-256 hashes for strict idempotency equivalence checks
-- 2. Atomic budget-locked Purchase Order approval, partial invoice recognition & commitment release RPCs (D15)
-- Strictly additive forward migration after 000028. Zero edits to deployed migrations. Zero fake rows.

-- ─── 1. Homework submission equivalence hashes ────────────────────────────────
ALTER TABLE public.assignment_submissions
  ADD COLUMN IF NOT EXISTS payload_hash text CHECK (payload_hash IS NULL OR char_length(payload_hash) = 64),
  ADD COLUMN IF NOT EXISTS file_sha256 text CHECK (file_sha256 IS NULL OR char_length(file_sha256) = 64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_asg_sub_idem
  ON public.assignment_submissions (school_id, assignment_id, student_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ─── 2. Atomic PO Approval with Budget Row Lock (D15) ────────────────────────
CREATE OR REPLACE FUNCTION public.p8_approve_po_atomic(
  p_school_id uuid,
  p_po_id uuid,
  p_actor_id uuid,
  p_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_po public.purchase_orders%ROWTYPE;
  v_budget public.budgets%ROWTYPE;
  v_used_paise bigint := 0;
  v_next_status text;
  v_updated public.purchase_orders%ROWTYPE;
BEGIN
  IF p_actor_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF p_decision NOT IN ('open', 'cancelled') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_DECISION');
  END IF;

  SELECT * INTO v_po
  FROM public.purchase_orders
  WHERE id = p_po_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF v_po.created_by = p_actor_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SELF_APPROVAL_PROHIBITED');
  END IF;

  IF v_po.status <> 'draft' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'currentStatus', v_po.status);
  END IF;

  IF p_decision = 'open' AND v_po.budget_id IS NOT NULL THEN
    -- Serialize all concurrent approvals competing for the exact same budget row!
    SELECT * INTO v_budget
    FROM public.budgets
    WHERE id = v_po.budget_id AND school_id = p_school_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BUDGET_NOT_FOUND');
    END IF;

    SELECT COALESCE(SUM(
      GREATEST(po.recognised_paise, GREATEST(0, po.committed_paise - po.released_commitment_paise))
    ), 0)::bigint
      INTO v_used_paise
    FROM public.purchase_orders po
    WHERE po.school_id = p_school_id
      AND po.budget_id = v_po.budget_id
      AND po.id <> v_po.id
      AND po.status IN ('open', 'partial_received', 'received', 'closed');

    IF (v_used_paise + v_po.committed_paise) > v_budget.allocated_paise THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'BUDGET_EXCEEDED',
        'allocatedPaise', v_budget.allocated_paise,
        'usedPaise', v_used_paise,
        'requestedPaise', v_po.committed_paise,
        'availablePaise', GREATEST(0, v_budget.allocated_paise - v_used_paise)
      );
    END IF;
  END IF;

  v_next_status := p_decision;
  UPDATE public.purchase_orders
  SET status = v_next_status,
      approved_by = CASE WHEN v_next_status = 'open' THEN p_actor_id ELSE NULL END,
      version = version + 1,
      updated_at = now()
  WHERE id = v_po.id
  RETURNING * INTO v_updated;

  RETURN jsonb_build_object(
    'ok', true,
    'purchaseOrder', to_jsonb(v_updated),
    'budgetAllocatedPaise', CASE WHEN v_po.budget_id IS NOT NULL THEN v_budget.allocated_paise ELSE NULL END,
    'budgetUsedBeforePaise', CASE WHEN v_po.budget_id IS NOT NULL THEN v_used_paise ELSE NULL END
  );
END;
$$;

-- ─── 3. Atomic PO Partial Invoice Recognition (NO premature commitment release!) ──
CREATE OR REPLACE FUNCTION public.p8_match_po_invoice_atomic(
  p_school_id uuid,
  p_invoice_id uuid,
  p_voucher_id uuid,
  p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inv public.vendor_invoices%ROWTYPE;
  v_po public.purchase_orders%ROWTYPE;
  v_next_status text := 'matched';
  v_new_rec bigint;
  v_upd_inv public.vendor_invoices%ROWTYPE;
  v_upd_po public.purchase_orders%ROWTYPE;
BEGIN
  IF p_actor_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;

  SELECT * INTO v_inv
  FROM public.vendor_invoices
  WHERE id = p_invoice_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_inv.status <> 'pending_match' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'currentStatus', v_inv.status);
  END IF;

  IF v_inv.po_id IS NOT NULL THEN
    SELECT * INTO v_po
    FROM public.purchase_orders
    WHERE id = v_inv.po_id AND school_id = p_school_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'PO_NOT_FOUND');
    END IF;
    IF (v_po.recognised_paise + v_inv.amount_paise) > GREATEST(0, v_po.committed_paise - v_po.released_commitment_paise) THEN
      v_next_status := 'variance_hold';
    ELSE
      v_new_rec := v_po.recognised_paise + v_inv.amount_paise;
      -- Open commitment decreases implicitly via (committed - recognised - released).
      -- Do NOT mutate released_commitment_paise until explicit release!
      UPDATE public.purchase_orders
      SET recognised_paise = v_new_rec,
          version = version + 1,
          updated_at = now()
      WHERE id = v_po.id
      RETURNING * INTO v_upd_po;
    END IF;
  END IF;

  IF p_voucher_id IS NOT NULL AND v_next_status = 'matched' THEN
    v_next_status := 'voucher_linked';
  END IF;

  UPDATE public.vendor_invoices
  SET voucher_id = p_voucher_id,
      status = v_next_status
  WHERE id = v_inv.id
  RETURNING * INTO v_upd_inv;

  RETURN jsonb_build_object(
    'ok', true,
    'invoice', to_jsonb(v_upd_inv),
    'purchaseOrder', CASE WHEN v_upd_po.id IS NOT NULL THEN to_jsonb(v_upd_po) ELSE NULL END
  );
END;
$$;

-- ─── 4. Atomic Explicit PO Commitment Release (D15: ₹5k release -> ₹43k avail) ──
CREATE OR REPLACE FUNCTION public.p8_release_po_commitment(
  p_school_id uuid,
  p_po_id uuid,
  p_amount_paise bigint,
  p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_po public.purchase_orders%ROWTYPE;
  v_open bigint;
  v_release bigint;
  v_upd public.purchase_orders%ROWTYPE;
BEGIN
  IF p_actor_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;

  SELECT * INTO v_po
  FROM public.purchase_orders
  WHERE id = p_po_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_po.status NOT IN ('open', 'partial_received', 'received') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'currentStatus', v_po.status);
  END IF;

  v_open := GREATEST(0, v_po.committed_paise - v_po.recognised_paise - v_po.released_commitment_paise);
  IF v_open <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NO_OPEN_COMMITMENT');
  END IF;

  v_release := COALESCE(p_amount_paise, v_open);
  IF v_release <= 0 OR v_release > v_open THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_RELEASE_AMOUNT', 'openCommitmentPaise', v_open);
  END IF;

  UPDATE public.purchase_orders
  SET released_commitment_paise = released_commitment_paise + v_release,
      status = CASE
        WHEN (committed_paise - recognised_paise - (released_commitment_paise + v_release)) = 0 AND recognised_paise > 0
          THEN 'closed'
        ELSE status
      END,
      version = version + 1,
      updated_at = now()
  WHERE id = v_po.id
  RETURNING * INTO v_upd;

  RETURN jsonb_build_object(
    'ok', true,
    'releasedPaise', v_release,
    'openCommitmentPaise', GREATEST(0, v_upd.committed_paise - v_upd.recognised_paise - v_upd.released_commitment_paise),
    'purchaseOrder', to_jsonb(v_upd)
  );
END;
$$;

-- Restrict all new SECURITY DEFINER RPCs strictly to service_role!
REVOKE ALL ON FUNCTION public.p8_approve_po_atomic(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_match_po_invoice_atomic(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p8_release_po_commitment(uuid, uuid, bigint, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.p8_approve_po_atomic(uuid, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_match_po_invoice_atomic(uuid, uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p8_release_po_commitment(uuid, uuid, bigint, uuid) TO service_role;
