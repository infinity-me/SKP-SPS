-- SKP School OS 2.0 — Phase 7 Closeout Migration 000027
-- Strictly additive & forward-only after 000026. Zero fake seed rows. Zero table drops.
-- Closes R3 (atomic staff exit preserving guardian/other-school roles),
-- R5 (certificate PDF retry metadata + atomic approval execution w/ missing-policy denial),
-- R6 (atomic department flag toggle w/ wind-down + ledger-backed store stock/order RPCs),
-- and HR `job_applications` 'hired' status alignment.

BEGIN;

-- 1. Align job_applications.status to support 'hired' on employee conversion (D05)
ALTER TABLE public.job_applications DROP CONSTRAINT IF EXISTS job_applications_status_check;
ALTER TABLE public.job_applications
  ADD CONSTRAINT job_applications_status_check
  CHECK (status IN ('received','under_review','interview','offered','hired','declined','withdrawn'));

-- 2. Certificate PDF resumable retry metadata (R5 / D19) — NEVER stores raw verification codes!
ALTER TABLE public.issued_certificates
  ADD COLUMN IF NOT EXISTS pdf_error text,
  ADD COLUMN IF NOT EXISTS pdf_attempts integer NOT NULL DEFAULT 0 CHECK (pdf_attempts >= 0),
  ADD COLUMN IF NOT EXISTS pdf_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS template_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 3. Explicit department wind-down metadata on feature_flags (R6 / D02)
ALTER TABLE public.feature_flags
  ADD COLUMN IF NOT EXISTS wind_down_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS wind_down_reason text;

-- 4. Store/Inventory atomic stock adjustment w/ negative-availability guard & movement ledger (R6 / D14)
CREATE OR REPLACE FUNCTION public.p7_store_product_adjust_stock(
  p_school_id uuid,
  p_product_id uuid,
  p_delta integer,
  p_expected_version integer,
  p_movement_type text,
  p_location_id uuid,
  p_reason text,
  p_actor_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_prod public.store_products%ROWTYPE;
  v_new_stock integer;
  v_item_id uuid;
  v_loc_id uuid;
  v_mv_id uuid;
BEGIN
  IF p_delta = 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ZERO_DELTA');
  END IF;
  IF p_movement_type NOT IN ('opening','receipt','return_resellable','write_off','loss','disposal','recovery','adjustment') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MOVEMENT_TYPE');
  END IF;

  SELECT * INTO v_prod
  FROM public.store_products
  WHERE id = p_product_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PRODUCT_NOT_FOUND');
  END IF;
  IF p_expected_version IS NOT NULL AND v_prod.version <> p_expected_version THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT');
  END IF;

  v_new_stock := v_prod.stock_qty + p_delta;
  IF v_new_stock < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NEGATIVE_STOCK_BLOCKED');
  END IF;
  IF v_new_stock < v_prod.reserved_qty THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STOCK_BELOW_RESERVED', 'reserved_qty', v_prod.reserved_qty);
  END IF;

  -- Locate linked inventory item; auto-resolve default location when supplied or single active store exists.
  SELECT id INTO v_item_id
  FROM public.inventory_items
  WHERE school_id = p_school_id AND store_product_id = p_product_id
  LIMIT 1;
  v_loc_id := p_location_id;
  IF v_loc_id IS NULL THEN
    SELECT id INTO v_loc_id
    FROM public.inventory_locations
    WHERE school_id = p_school_id AND status = 'active'
    ORDER BY code ASC
    LIMIT 1;
  END IF;

  IF v_item_id IS NOT NULL AND v_loc_id IS NOT NULL THEN
    INSERT INTO public.stock_movements (
      school_id, item_id, location_id, movement_type, qty, reference_type, reference_id, reason, recorded_by
    ) VALUES (
      p_school_id, v_item_id, v_loc_id, p_movement_type, p_delta, 'store_product_adjustment', p_product_id::text, COALESCE(trim(p_reason), 'Store stock adjustment'), p_actor_id
    ) RETURNING id INTO v_mv_id;
  END IF;

  UPDATE public.store_products
  SET stock_qty = v_new_stock,
      version = version + 1,
      updated_at = now()
  WHERE id = p_product_id AND school_id = p_school_id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (
    p_school_id, p_actor_id, 'store_product.stock_adjusted', 'store_products', p_product_id::text,
    COALESCE(trim(p_reason), 'Stock adjustment'),
    jsonb_build_object('delta', p_delta, 'movementType', p_movement_type, 'newStockQty', v_new_stock, 'movementId', v_mv_id)
  );

  RETURN jsonb_build_object('ok', true, 'product_id', p_product_id, 'stock_qty', v_new_stock, 'reserved_qty', v_prod.reserved_qty, 'version', v_prod.version + 1, 'movement_id', v_mv_id);
END;
$$;

-- 5. Ledger-backed store order wrappers (reserve / fulfil / cancel — R6 / D14)
CREATE OR REPLACE FUNCTION public.p7_store_order_reserve_v2(
  p_school_id uuid,
  p_profile_id uuid,
  p_order_ref text,
  p_idempotency_key text,
  p_note text,
  p_items jsonb,
  p_location_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_res jsonb;
  v_ord_id uuid;
  v_replayed boolean;
  v_line record;
  v_item_id uuid;
  v_loc_id uuid;
BEGIN
  v_res := public.reserve_store_order(p_school_id, p_profile_id, p_order_ref, p_idempotency_key, p_note, p_items);
  v_ord_id := (v_res->>'orderId')::uuid;
  v_replayed := COALESCE((v_res->>'replayed')::boolean, false);
  IF NOT v_replayed AND v_ord_id IS NOT NULL THEN
    v_loc_id := COALESCE(p_location_id, (SELECT id FROM public.inventory_locations WHERE school_id = p_school_id AND status = 'active' ORDER BY code ASC LIMIT 1));
    IF v_loc_id IS NOT NULL THEN
      FOR v_line IN SELECT product_id, qty FROM public.store_order_items WHERE school_id = p_school_id AND order_id = v_ord_id LOOP
        SELECT id INTO v_item_id FROM public.inventory_items WHERE school_id = p_school_id AND store_product_id = v_line.product_id LIMIT 1;
        IF v_item_id IS NOT NULL THEN
          INSERT INTO public.stock_movements (school_id, item_id, location_id, movement_type, qty, reference_type, reference_id, reason, recorded_by)
          VALUES (p_school_id, v_item_id, v_loc_id, 'reserve', v_line.qty, 'store_order', v_ord_id::text, 'Order reservation', p_profile_id);
        END IF;
      END LOOP;
    END IF;
  END IF;
  RETURN v_res;
END;
$$;

CREATE OR REPLACE FUNCTION public.p7_store_order_fulfil_v2(
  p_school_id uuid,
  p_order_id uuid,
  p_actor_id uuid,
  p_location_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_res jsonb;
  v_replayed boolean;
  v_line record;
  v_item_id uuid;
  v_loc_id uuid;
BEGIN
  v_res := public.fulfil_store_order(p_school_id, p_order_id, p_actor_id);
  v_replayed := COALESCE((v_res->>'replayed')::boolean, false);
  IF NOT v_replayed THEN
    v_loc_id := COALESCE(p_location_id, (SELECT id FROM public.inventory_locations WHERE school_id = p_school_id AND status = 'active' ORDER BY code ASC LIMIT 1));
    IF v_loc_id IS NOT NULL THEN
      FOR v_line IN SELECT product_id, qty FROM public.store_order_items WHERE school_id = p_school_id AND order_id = p_order_id LOOP
        SELECT id INTO v_item_id FROM public.inventory_items WHERE school_id = p_school_id AND store_product_id = v_line.product_id LIMIT 1;
        IF v_item_id IS NOT NULL THEN
          INSERT INTO public.stock_movements (school_id, item_id, location_id, movement_type, qty, reference_type, reference_id, reason, recorded_by)
          VALUES (p_school_id, v_item_id, v_loc_id, 'fulfil', v_line.qty, 'store_order', p_order_id::text, 'Order fulfilled', p_actor_id);
        END IF;
      END LOOP;
    END IF;
  END IF;
  RETURN v_res;
END;
$$;

CREATE OR REPLACE FUNCTION public.p7_store_order_cancel_v2(
  p_school_id uuid,
  p_order_id uuid,
  p_actor_id uuid,
  p_location_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_res jsonb;
  v_replayed boolean;
  v_line record;
  v_item_id uuid;
  v_loc_id uuid;
BEGIN
  v_res := public.cancel_store_order(p_school_id, p_order_id, p_actor_id);
  v_replayed := COALESCE((v_res->>'replayed')::boolean, false);
  IF NOT v_replayed THEN
    v_loc_id := COALESCE(p_location_id, (SELECT id FROM public.inventory_locations WHERE school_id = p_school_id AND status = 'active' ORDER BY code ASC LIMIT 1));
    IF v_loc_id IS NOT NULL THEN
      FOR v_line IN SELECT product_id, qty FROM public.store_order_items WHERE school_id = p_school_id AND order_id = p_order_id LOOP
        SELECT id INTO v_item_id FROM public.inventory_items WHERE school_id = p_school_id AND store_product_id = v_line.product_id LIMIT 1;
        IF v_item_id IS NOT NULL THEN
          INSERT INTO public.stock_movements (school_id, item_id, location_id, movement_type, qty, reference_type, reference_id, reason, recorded_by)
          VALUES (p_school_id, v_item_id, v_loc_id, 'cancel_reserve', v_line.qty, 'store_order', p_order_id::text, 'Order reservation cancelled', p_actor_id);
        END IF;
      END LOOP;
    END IF;
  END IF;
  RETURN v_res;
END;
$$;

-- 6. Atomic Staff Exit RPC (R3 / D08) — strictly preserves guardian, student & other-school/branch roles!
CREATE OR REPLACE FUNCTION public.p7_complete_staff_exit_atomic(
  p_school_id uuid,
  p_employee_id uuid,
  p_actor_id uuid,
  p_effective_on date,
  p_staff_membership_ids uuid[],
  p_allow_with_open_obligations boolean DEFAULT false,
  p_exit_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_revoked_count integer := 0;
  v_preserved_count integer := 0;
  v_del_count integer := 0;
  v_ta_count integer := 0;
  v_open_loans integer := 0;
  v_open_assets integer := 0;
  v_open_cases integer := 0;
  v_open_approvals integer := 0;
  v_open_classes integer := 0;
  v_cl_id uuid;
  v_non_staff_bad integer := 0;
BEGIN
  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EMPLOYEE_NOT_FOUND');
  END IF;
  IF v_emp.status = 'exited' THEN
    SELECT id INTO v_cl_id FROM public.staff_exit_checklists WHERE school_id = p_school_id AND employee_id = p_employee_id AND status = 'completed' ORDER BY completed_at DESC LIMIT 1;
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'employee_id', p_employee_id, 'checklist_id', v_cl_id);
  END IF;

  IF v_emp.profile_id IS NOT NULL THEN
    -- Block accidental revocation of guardian or student roles even if caller passed their IDs!
    SELECT count(*)::int INTO v_non_staff_bad
    FROM public.memberships m
    JOIN public.roles r ON r.id = m.role_id
    WHERE m.id = ANY(COALESCE(p_staff_membership_ids, ARRAY[]::uuid[]))
      AND (m.school_id <> p_school_id OR m.profile_id <> v_emp.profile_id OR r.code IN ('guardian','student'));
    IF v_non_staff_bad > 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'PROTECTED_MEMBERSHIP_INCLUDED');
    END IF;

    SELECT count(*)::int INTO v_open_loans FROM public.library_loans WHERE school_id = p_school_id AND borrower_profile_id = v_emp.profile_id AND returned_at IS NULL AND status IN ('issued','overdue','lost');
    SELECT count(*)::int INTO v_open_assets FROM public.inventory_assets WHERE school_id = p_school_id AND custodian_profile_id = v_emp.profile_id AND status = 'issued';
    SELECT count(*)::int INTO v_open_cases FROM public.family_cases WHERE school_id = p_school_id AND assigned_to = v_emp.profile_id AND status IN ('open','in_progress','escalated');
    SELECT count(*)::int INTO v_open_approvals FROM public.approval_requests WHERE school_id = p_school_id AND requester_profile_id = v_emp.profile_id AND status = 'pending';
    SELECT count(*)::int INTO v_open_classes FROM public.teaching_assignments WHERE school_id = p_school_id AND profile_id = v_emp.profile_id AND status = 'active';
  END IF;

  IF NOT p_allow_with_open_obligations AND (v_open_loans + v_open_assets + v_open_cases + v_open_approvals + v_open_classes) > 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'OPEN_OBLIGATIONS_BLOCK_EXIT',
      'open_loans', v_open_loans,
      'open_assets', v_open_assets,
      'open_cases', v_open_cases,
      'open_approvals', v_open_approvals,
      'open_classes', v_open_classes
    );
  END IF;

  IF v_emp.profile_id IS NOT NULL THEN
    -- Revoke ONLY explicitly identified employment-linked staff memberships in this school.
    UPDATE public.memberships m
    SET status = 'revoked', valid_to = p_effective_on, version = m.version + 1, updated_at = now()
    FROM public.roles r
    WHERE m.role_id = r.id
      AND m.school_id = p_school_id
      AND m.profile_id = v_emp.profile_id
      AND m.status = 'active'
      AND r.code NOT IN ('guardian','student')
      AND m.id = ANY(COALESCE(p_staff_membership_ids, ARRAY[]::uuid[]));
    GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

    -- Count preserved memberships (guardian, student, other-branch/other-school roles).
    SELECT count(*)::int INTO v_preserved_count
    FROM public.memberships
    WHERE profile_id = v_emp.profile_id AND status = 'active';

    -- Revoke active delegations granted to/by this profile inside this school.
    UPDATE public.delegations
    SET revoked_at = now()
    WHERE school_id = p_school_id
      AND revoked_at IS NULL
      AND (delegate_profile_id = v_emp.profile_id OR grantor_profile_id = v_emp.profile_id);
    GET DIAGNOSTICS v_del_count = ROW_COUNT;

    -- End active teaching assignments in this school (preserves historical authorship!).
    UPDATE public.teaching_assignments
    SET status = 'ended', valid_to = p_effective_on, version = version + 1, updated_at = now()
    WHERE school_id = p_school_id AND profile_id = v_emp.profile_id AND status = 'active';
    GET DIAGNOSTICS v_ta_count = ROW_COUNT;

    -- Force immediate server-side revalidation of existing JWT sessions so staff powers drop NOW.
    UPDATE public.profiles
    SET sessions_invalidated_at = now(), updated_at = now()
    WHERE id = v_emp.profile_id;
  END IF;

  UPDATE public.employees
  SET status = 'exited', exited_on = p_effective_on, version = version + 1, updated_at = now()
  WHERE id = p_employee_id AND school_id = p_school_id;

  SELECT id INTO v_cl_id
  FROM public.staff_exit_checklists
  WHERE school_id = p_school_id AND employee_id = p_employee_id AND status = 'in_progress'
  ORDER BY created_at DESC LIMIT 1;

  IF v_cl_id IS NOT NULL THEN
    UPDATE public.staff_exit_checklists
    SET status = 'completed',
        access_revoked_at = now(),
        completed_by = p_actor_id,
        completed_at = now(),
        open_loans_count = v_open_loans,
        open_assets_count = v_open_assets,
        open_cases_count = v_open_cases,
        open_approvals_count = v_open_approvals,
        open_classes_count = v_open_classes,
        items_json = jsonb_build_object(
          'revokedStaffMemberships', v_revoked_count,
          'preservedMemberships', v_preserved_count,
          'revokedDelegations', v_del_count,
          'endedTeachingAssignments', v_ta_count,
          'note', COALESCE(p_exit_note, '')
        ),
        updated_at = now()
    WHERE id = v_cl_id;
  ELSE
    INSERT INTO public.staff_exit_checklists (
      school_id, employee_id, exit_reason, effective_on, status,
      open_loans_count, open_assets_count, open_cases_count, open_approvals_count, open_classes_count,
      access_revoked_at, initiated_by, completed_by, completed_at, items_json
    ) VALUES (
      p_school_id, p_employee_id, COALESCE(p_exit_note, 'exit'), p_effective_on, 'completed',
      v_open_loans, v_open_assets, v_open_cases, v_open_approvals, v_open_classes,
      now(), p_actor_id, p_actor_id, now(),
      jsonb_build_object(
        'revokedStaffMemberships', v_revoked_count,
        'preservedMemberships', v_preserved_count,
        'revokedDelegations', v_del_count,
        'endedTeachingAssignments', v_ta_count
      )
    ) RETURNING id INTO v_cl_id;
  END IF;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, redacted_diff)
  VALUES (
    p_school_id, p_actor_id, 'hr.exit_completed_atomic', 'employees', p_employee_id::text,
    jsonb_build_object('revokedStaffMemberships', v_revoked_count, 'preservedMemberships', v_preserved_count, 'revokedDelegations', v_del_count, 'endedTeachingAssignments', v_ta_count)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'employee_id', p_employee_id,
    'checklist_id', v_cl_id,
    'revoked_memberships', v_revoked_count,
    'preserved_memberships', v_preserved_count,
    'revoked_delegations', v_del_count,
    'ended_teaching_assignments', v_ta_count
  );
END;
$$;

-- 7. Atomic Management Approval Decision RPC (R5 / D26)
-- Denies missing policy (never treats missing policy as unlimited!), validates SoD, version,
-- delegation expiry, amount threshold, AND updates supported underlying entities in one txn!
CREATE OR REPLACE FUNCTION public.p7_decide_approval_atomic(
  p_school_id uuid,
  p_approval_id uuid,
  p_actor_id uuid,
  p_actor_roles text[],
  p_decision text,
  p_expected_version integer,
  p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_req public.approval_requests%ROWTYPE;
  v_has_policy boolean := false;
  v_unlimited boolean := false;
  v_max_limit bigint := NULL;
  v_pol record;
  v_entity_status text := NULL;
  v_del_valid boolean := false;
BEGIN
  IF p_decision NOT IN ('approved','rejected','returned') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_DECISION');
  END IF;

  SELECT * INTO v_req FROM public.approval_requests
  WHERE id = p_approval_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_DECIDED');
  END IF;
  IF p_expected_version IS NOT NULL AND v_req.version <> p_expected_version THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STALE_VERSION');
  END IF;
  IF v_req.requester_profile_id = p_actor_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SELF_APPROVAL_PROHIBITED');
  END IF;

  -- Check matching active approval policies for caller's roles (fail-closed if NONE exists!).
  FOR v_pol IN
    SELECT max_amount_paise FROM public.approval_policies
    WHERE school_id = p_school_id AND domain = v_req.domain AND active = true
      AND role_code = ANY(COALESCE(p_actor_roles, ARRAY[]::text[]))
  LOOP
    v_has_policy := true;
    IF v_pol.max_amount_paise IS NULL THEN
      v_unlimited := true;
    ELSIF v_max_limit IS NULL OR v_pol.max_amount_paise > v_max_limit THEN
      v_max_limit := v_pol.max_amount_paise;
    END IF;
  END LOOP;

  -- Check active unexpired delegation if caller holds no direct role policy.
  -- Inherit the GRANTOR's active approval policy (still fail-closed if grantor has no policy either!).
  IF NOT v_has_policy THEN
    FOR v_pol IN
      SELECT ap.max_amount_paise
      FROM public.delegations d
      JOIN public.memberships gm
        ON gm.school_id = d.school_id
       AND gm.profile_id = d.grantor_profile_id
       AND gm.status = 'active'
      JOIN public.roles gr ON gr.id = gm.role_id
      JOIN public.approval_policies ap
        ON ap.school_id = d.school_id
       AND ap.domain = v_req.domain
       AND ap.role_code = gr.code
       AND ap.active = true
      WHERE d.school_id = p_school_id
        AND d.delegate_profile_id = p_actor_id
        AND d.permission_code = 'approvals.decide'
        AND d.revoked_at IS NULL
        AND d.starts_at <= now()
        AND d.expires_at > now()
    LOOP
      v_del_valid := true;
      v_has_policy := true;
      IF v_pol.max_amount_paise IS NULL THEN
        v_unlimited := true;
      ELSIF v_max_limit IS NULL OR v_pol.max_amount_paise > v_max_limit THEN
        v_max_limit := v_pol.max_amount_paise;
      END IF;
    END LOOP;
    IF NOT v_has_policy THEN
      RETURN jsonb_build_object('ok', false, 'code', 'NO_APPROVAL_POLICY');
    END IF;
  END IF;

  IF NOT v_unlimited AND v_req.amount_paise IS NOT NULL AND v_max_limit IS NOT NULL AND v_req.amount_paise > v_max_limit THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OVER_POLICY_LIMIT', 'policy_limit_paise', v_max_limit);
  END IF;

  UPDATE public.approval_requests
  SET status = p_decision,
      decided_by = p_actor_id,
      decision_note = left(COALESCE(p_note, ''), 500),
      decided_at = now(),
      version = version + 1,
      updated_at = now()
  WHERE id = v_req.id;

  -- Propagate decision atomically to supported underlying entities!
  IF v_req.entity_type = 'purchase_requisition' THEN
    v_entity_status := CASE WHEN p_decision = 'approved' THEN 'approved' WHEN p_decision = 'rejected' THEN 'rejected' ELSE 'draft' END;
    UPDATE public.purchase_requisitions
    SET status = v_entity_status,
        approved_by = CASE WHEN p_decision = 'approved' THEN p_actor_id ELSE approved_by END,
        version = version + 1,
        updated_at = now()
    WHERE id = v_req.entity_id AND school_id = p_school_id AND requested_by <> p_actor_id;
  ELSIF v_req.entity_type = 'purchase_order' THEN
    v_entity_status := CASE WHEN p_decision = 'approved' THEN 'open' WHEN p_decision = 'rejected' THEN 'cancelled' ELSE 'draft' END;
    UPDATE public.purchase_orders
    SET status = v_entity_status,
        approved_by = CASE WHEN p_decision = 'approved' THEN p_actor_id ELSE approved_by END,
        version = version + 1,
        updated_at = now()
    WHERE id = v_req.entity_id AND school_id = p_school_id AND created_by <> p_actor_id;
  ELSIF v_req.entity_type = 'finance_charge_intent' THEN
    v_entity_status := CASE WHEN p_decision = 'approved' THEN 'approved' WHEN p_decision = 'rejected' THEN 'rejected' ELSE 'proposed' END;
    UPDATE public.finance_charge_intents
    SET status = v_entity_status,
        approved_by = CASE WHEN p_decision = 'approved' THEN p_actor_id ELSE approved_by END,
        updated_at = now()
    WHERE id = v_req.entity_id AND school_id = p_school_id AND proposed_by <> p_actor_id;
  END IF;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (
    p_school_id, p_actor_id, 'approval.' || p_decision, v_req.entity_type, v_req.entity_id::text,
    left(COALESCE(p_note, ''), 300),
    jsonb_build_object('approvalId', v_req.id, 'domain', v_req.domain, 'amountPaise', v_req.amount_paise, 'entityStatus', v_entity_status)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'approval_id', v_req.id,
    'status', p_decision,
    'version', v_req.version + 1,
    'entity_type', v_req.entity_type,
    'entity_status', v_entity_status
  );
END;
$$;

-- 8. Atomic Department Flag Toggle w/ Live Obligation Recheck & Wind-Down (R6 / D02)
CREATE OR REPLACE FUNCTION public.p7_toggle_department_flag(
  p_school_id uuid,
  p_key text,
  p_enabled boolean,
  p_expected_version integer,
  p_wind_down boolean DEFAULT false,
  p_reason text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_flag public.feature_flags%ROWTYPE;
  v_obligations integer := 0;
BEGIN
  SELECT * INTO v_flag FROM public.feature_flags
  WHERE school_id = p_school_id AND key = p_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FLAG_NOT_FOUND');
  END IF;
  IF p_expected_version IS NOT NULL AND v_flag.version <> p_expected_version THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT', 'current_version', v_flag.version);
  END IF;

  IF NOT p_enabled AND v_flag.enabled THEN
    IF p_key = 'library_enabled' THEN
      SELECT count(*)::int INTO v_obligations FROM public.library_loans WHERE school_id = p_school_id AND returned_at IS NULL AND status IN ('issued','overdue','lost');
    ELSIF p_key = 'transport_enabled' THEN
      SELECT count(*)::int INTO v_obligations FROM public.transport_trips WHERE school_id = p_school_id AND status IN ('scheduled','active','breakdown');
    ELSIF p_key = 'hostel_enabled' THEN
      SELECT count(*)::int INTO v_obligations FROM public.hostel_allocations WHERE school_id = p_school_id AND status = 'active';
    ELSIF p_key = 'front_office_enabled' THEN
      SELECT (
        (SELECT count(*) FROM public.visitor_entries WHERE school_id = p_school_id AND status = 'checked_in') +
        (SELECT count(*) FROM public.pickup_handovers WHERE school_id = p_school_id AND status = 'held')
      )::int INTO v_obligations;
    ELSIF p_key = 'payroll_enabled' THEN
      SELECT count(*)::int INTO v_obligations FROM public.payroll_runs WHERE school_id = p_school_id AND status IN ('draft','reviewed','approved','locked');
    END IF;

    IF v_obligations > 0 AND NOT p_wind_down THEN
      RETURN jsonb_build_object('ok', false, 'code', 'ACTIVE_OBLIGATIONS_EXIST', 'obligations', v_obligations);
    END IF;
  END IF;

  UPDATE public.feature_flags
  SET enabled = p_enabled,
      wind_down_started_at = CASE WHEN NOT p_enabled AND v_obligations > 0 THEN now() ELSE NULL END,
      wind_down_reason = CASE WHEN NOT p_enabled AND v_obligations > 0 THEN left(COALESCE(p_reason, 'Safe wind-down'), 240) ELSE NULL END,
      updated_by = p_actor_id,
      version = version + 1,
      updated_at = now()
  WHERE id = v_flag.id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (
    p_school_id, p_actor_id, 'department_flag.updated', 'feature_flags', v_flag.id::text,
    left(COALESCE(p_reason, ''), 240),
    jsonb_build_object('key', p_key, 'enabled', p_enabled, 'windDown', (NOT p_enabled AND v_obligations > 0), 'obligations', v_obligations)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'key', p_key,
    'enabled', p_enabled,
    'version', v_flag.version + 1,
    'wind_down', (NOT p_enabled AND v_obligations > 0),
    'obligations', v_obligations
  );
END;
$$;

-- 8b. Secure audit writer RPC so backend routes never depend on exposing app_private in PostgREST.
CREATE OR REPLACE FUNCTION public.p7_write_audit_event(
  p_school_id uuid,
  p_actor_profile_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_reason text DEFAULT NULL,
  p_redacted_diff jsonb DEFAULT '{}'::jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO app_private.audit_events (
    school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff
  ) VALUES (
    p_school_id,
    p_actor_profile_id,
    left(COALESCE(p_action, 'unknown'), 120),
    left(COALESCE(p_entity_type, 'record'), 80),
    left(COALESCE(p_entity_id, 'unknown'), 120),
    CASE WHEN p_reason IS NULL THEN NULL ELSE left(p_reason, 300) END,
    COALESCE(p_redacted_diff, '{}'::jsonb)
  );
END;
$$;

-- 9. Update students_select_scoped so guardians holding Phase 7 module-specific scopes
-- (e.g. library, transport, certificates, activities, health_summary) can resolve the linked
-- child row without requiring broad academic/finance scope! Module data remains strictly scoped.
DROP POLICY IF EXISTS "students_select_scoped" ON public.students;
CREATE POLICY "students_select_scoped" ON public.students
  FOR SELECT TO authenticated
  USING (
    profile_id = app_private.current_profile_id()
    OR app_private.has_guardian_scope(school_id, id, 'academic')
    OR app_private.has_guardian_scope(school_id, id, 'finance')
    OR app_private.has_guardian_scope(school_id, id, 'library')
    OR app_private.has_guardian_scope(school_id, id, 'transport')
    OR app_private.has_guardian_scope(school_id, id, 'certificates')
    OR app_private.has_guardian_scope(school_id, id, 'activities')
    OR app_private.has_guardian_scope(school_id, id, 'health_summary')
    OR app_private.has_guardian_scope(school_id, id, 'ptm')
    OR app_private.has_guardian_scope(school_id, id, 'emergency')
    OR app_private.has_guardian_scope(school_id, id, 'leave')
    OR app_private.has_guardian_scope(school_id, id, 'consent')
    OR app_private.is_teacher_of_student(school_id, id)
    OR app_private.has_capability(school_id, 'records.read_all')
    OR app_private.has_capability(school_id, 'records.write_registry')
    OR app_private.has_capability(school_id, 'guardians.verify')
  );

-- 10. Lock all new closeout RPCs strictly to service_role!
REVOKE ALL ON FUNCTION public.p7_store_product_adjust_stock(uuid,uuid,integer,integer,text,uuid,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_store_order_reserve_v2(uuid,uuid,text,text,text,jsonb,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_store_order_fulfil_v2(uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_store_order_cancel_v2(uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_complete_staff_exit_atomic(uuid,uuid,uuid,date,uuid[],boolean,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_decide_approval_atomic(uuid,uuid,uuid,text[],text,integer,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_toggle_department_flag(uuid,text,boolean,integer,boolean,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7_write_audit_event(uuid,uuid,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.p7_store_product_adjust_stock(uuid,uuid,integer,integer,text,uuid,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_store_order_reserve_v2(uuid,uuid,text,text,text,jsonb,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_store_order_fulfil_v2(uuid,uuid,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_store_order_cancel_v2(uuid,uuid,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_complete_staff_exit_atomic(uuid,uuid,uuid,date,uuid[],boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_decide_approval_atomic(uuid,uuid,uuid,text[],text,integer,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_toggle_department_flag(uuid,text,boolean,integer,boolean,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.p7_write_audit_event(uuid,uuid,text,text,text,text,jsonb) TO service_role;

COMMIT;
