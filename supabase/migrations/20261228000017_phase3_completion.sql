-- 20261228000017_phase3_completion.sql
-- SKP School OS 2.0 — Phase 3 Completion & Atomicity Hardening
--   1. Public read-only RPC `get_open_admission_intakes()` so Home and /admission share
--      one authoritative time/eligibility/capacity calculation without needing service_role.
--   2. Atomic `upsert_admission_intake_and_quota()` preventing partial updates or reducing
--      quota below committed (held + enrolled) seats.
--   3. `applications.client_request_id` (unique per school) + atomic `submit_admission_application()`,
--      `mutate_application_family_action()`, `replace_application_access_token()`.
--   4. Atomic `publish_page_revision()` with stale version guard.
--   5. Atomic `cancel_visit_booking()` and `fulfil_store_order()` RPCs.
--   6. Extend `cms_media_assets` with private-original/approval columns + `withdrawn` status.
--   7. Extend `job_applications` with private resume metadata & `store_orders` fulfilment stamps.
--   8. Ensure `store_orders(profile_id)` has covering index (`store_orders_profile_id_fkey` INFO cleanup).
--   Zero fake rows inserted. Zero anon writes. Zero DELETE grants on ordinary roles.

-- ─── 1. Additive columns ─────────────────────────────────────────────────────
ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS client_request_id text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_applications_school_client_req
  ON public.applications (school_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

DO $$
BEGIN
  ALTER TABLE public.cms_media_assets DROP CONSTRAINT IF EXISTS cms_media_assets_status_check;
  ALTER TABLE public.cms_media_assets ADD CONSTRAINT cms_media_assets_status_check
    CHECK (status IN ('draft', 'active', 'withdrawn', 'archived'));
END $$;

ALTER TABLE public.cms_media_assets
  ADD COLUMN IF NOT EXISTS original_bucket_id text CHECK (original_bucket_id IS NULL OR original_bucket_id IN ('staff-records', 'public-media')),
  ADD COLUMN IF NOT EXISTS original_object_key text,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_cms_media_approved_by
  ON public.cms_media_assets (approved_by) WHERE approved_by IS NOT NULL;

ALTER TABLE public.job_applications
  ADD COLUMN IF NOT EXISTS resume_mime text,
  ADD COLUMN IF NOT EXISTS resume_bytes integer CHECK (resume_bytes IS NULL OR resume_bytes > 0),
  ADD COLUMN IF NOT EXISTS resume_sha256 text;

ALTER TABLE public.store_orders
  ADD COLUMN IF NOT EXISTS fulfilled_at timestamptz,
  ADD COLUMN IF NOT EXISTS fulfilled_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_store_orders_profile_id
  ON public.store_orders (profile_id);
CREATE INDEX IF NOT EXISTS idx_store_orders_fulfilled_by
  ON public.store_orders (fulfilled_by) WHERE fulfilled_by IS NOT NULL;

-- ─── 2. Single Authoritative Public Open Intakes RPC (no service_role needed) ─
CREATE OR REPLACE FUNCTION public.get_open_admission_intakes()
RETURNS TABLE (
  id uuid,
  school_id uuid,
  academic_year_id uuid,
  academic_year_code text,
  class_id uuid,
  class_name text,
  opens_at timestamptz,
  closes_at timestamptz,
  eligibility text,
  required_docs jsonb,
  fee_summary text,
  payable_on_apply boolean,
  application_fee_paise bigint,
  waitlist_enabled boolean,
  capacity_state text,
  seats_available integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    i.id,
    i.school_id,
    i.academic_year_id,
    ay.code AS academic_year_code,
    i.class_id,
    c.name AS class_name,
    i.opens_at,
    i.closes_at,
    i.eligibility,
    i.required_docs,
    i.fee_summary,
    i.payable_on_apply,
    i.application_fee_paise,
    i.waitlist_enabled,
    CASE
      WHEN i.closes_at IS NOT NULL AND i.closes_at <= now() THEN 'closed'
      WHEN i.opens_at IS NOT NULL AND i.opens_at > now() THEN 'upcoming'
      WHEN q.id IS NULL THEN 'open'
      WHEN (q.total_seats - q.held_seats - q.enrolled_seats) > 0 THEN 'open'
      WHEN i.waitlist_enabled THEN 'waitlist'
      ELSE 'full'
    END AS capacity_state,
    CASE
      WHEN q.id IS NULL THEN NULL
      ELSE GREATEST(0, q.total_seats - q.held_seats - q.enrolled_seats)
    END AS seats_available
  FROM public.admission_intakes i
  JOIN public.academic_years ay ON ay.id = i.academic_year_id AND ay.school_id = i.school_id
  JOIN public.classes c ON c.id = i.class_id AND c.school_id = i.school_id
  LEFT JOIN public.seat_quotas q
    ON q.school_id = i.school_id
   AND q.academic_year_id = i.academic_year_id
   AND q.class_id = i.class_id
  WHERE i.status = 'open'
  ORDER BY c.sort_order ASC, i.opens_at ASC NULLS FIRST;
$$;
REVOKE ALL ON FUNCTION public.get_open_admission_intakes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_open_admission_intakes() TO anon, authenticated, service_role;

-- ─── 3. Atomic Intake + Seat Quota Upsert (service_role only) ─────────────────
CREATE OR REPLACE FUNCTION public.upsert_admission_intake_and_quota(
  p_school_id uuid,
  p_academic_year_id uuid,
  p_class_id uuid,
  p_total_seats integer,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_eligibility text,
  p_required_docs jsonb,
  p_fee_summary text,
  p_payable_on_apply boolean,
  p_application_fee_paise bigint,
  p_waitlist_enabled boolean,
  p_status text,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing_quota public.seat_quotas%ROWTYPE;
  v_existing_intake public.admission_intakes%ROWTYPE;
  v_intake_id uuid;
  v_quota_id uuid;
BEGIN
  IF p_total_seats < 0 OR p_total_seats > 500 THEN
    RAISE EXCEPTION 'INVALID_SEAT_COUNT' USING ERRCODE = '22023';
  END IF;
  IF p_status NOT IN ('draft', 'open', 'closed') THEN
    RAISE EXCEPTION 'INVALID_INTAKE_STATUS' USING ERRCODE = '22023';
  END IF;
  IF p_closes_at IS NOT NULL AND p_opens_at IS NOT NULL AND p_closes_at <= p_opens_at THEN
    RAISE EXCEPTION 'INVALID_WINDOW' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing_quota
  FROM public.seat_quotas
  WHERE school_id = p_school_id
    AND academic_year_id = p_academic_year_id
    AND class_id = p_class_id
  FOR UPDATE;

  IF FOUND THEN
    IF p_total_seats < (v_existing_quota.held_seats + v_existing_quota.enrolled_seats) THEN
      RAISE EXCEPTION 'QUOTA_BELOW_COMMITTED' USING ERRCODE = '23514';
    END IF;
    UPDATE public.seat_quotas
    SET total_seats = p_total_seats
    WHERE id = v_existing_quota.id
    RETURNING id INTO v_quota_id;
  ELSE
    INSERT INTO public.seat_quotas (school_id, academic_year_id, class_id, total_seats)
    VALUES (p_school_id, p_academic_year_id, p_class_id, p_total_seats)
    RETURNING id INTO v_quota_id;
  END IF;

  SELECT * INTO v_existing_intake
  FROM public.admission_intakes
  WHERE school_id = p_school_id
    AND academic_year_id = p_academic_year_id
    AND class_id = p_class_id
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.admission_intakes
    SET opens_at = COALESCE(p_opens_at, opens_at),
        closes_at = COALESCE(p_closes_at, closes_at),
        eligibility = COALESCE(p_eligibility, eligibility),
        required_docs = COALESCE(p_required_docs, required_docs),
        fee_summary = COALESCE(p_fee_summary, fee_summary),
        payable_on_apply = COALESCE(p_payable_on_apply, payable_on_apply),
        application_fee_paise = CASE
          WHEN COALESCE(p_payable_on_apply, payable_on_apply) THEN COALESCE(p_application_fee_paise, application_fee_paise)
          ELSE 0
        END,
        waitlist_enabled = COALESCE(p_waitlist_enabled, waitlist_enabled),
        status = p_status
    WHERE id = v_existing_intake.id
    RETURNING id INTO v_intake_id;
  ELSE
    INSERT INTO public.admission_intakes (
      school_id, academic_year_id, class_id, opens_at, closes_at, eligibility,
      required_docs, fee_summary, payable_on_apply, application_fee_paise,
      waitlist_enabled, status, created_by
    ) VALUES (
      p_school_id, p_academic_year_id, p_class_id, p_opens_at, p_closes_at, p_eligibility,
      COALESCE(p_required_docs, '[]'::jsonb), p_fee_summary, COALESCE(p_payable_on_apply, false),
      CASE WHEN COALESCE(p_payable_on_apply, false) THEN COALESCE(p_application_fee_paise, 0) ELSE 0 END,
      COALESCE(p_waitlist_enabled, true), p_status, p_actor_profile_id
    )
    RETURNING id INTO v_intake_id;
  END IF;

  RETURN jsonb_build_object('intakeId', v_intake_id, 'quotaId', v_quota_id, 'totalSeats', p_total_seats, 'status', p_status);
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_admission_intake_and_quota(uuid, uuid, uuid, integer, timestamptz, timestamptz, text, jsonb, text, boolean, bigint, boolean, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_admission_intake_and_quota(uuid, uuid, uuid, integer, timestamptz, timestamptz, text, jsonb, text, boolean, bigint, boolean, text, uuid) TO service_role;

-- ─── 4. Atomic Application Submission (app + event + hashed token) ──────────
CREATE OR REPLACE FUNCTION public.submit_admission_application(
  p_school_id uuid,
  p_intake_id uuid,
  p_client_request_id text,
  p_reference_code text,
  p_applicant_name text,
  p_applicant_dob date,
  p_guardian_name text,
  p_contact_phone text,
  p_contact_email text,
  p_payload jsonb,
  p_token_hash text,
  p_token_expires_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.applications%ROWTYPE;
  v_intake public.admission_intakes%ROWTYPE;
  v_quota public.seat_quotas%ROWTYPE;
  v_app_id uuid;
  v_fee_paise bigint := 0;
  v_now timestamptz := now();
BEGIN
  IF p_client_request_id IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.applications
    WHERE school_id = p_school_id AND client_request_id = p_client_request_id
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'applicationId', v_existing.id,
        'referenceCode', v_existing.reference_code,
        'status', v_existing.status,
        'submittedAt', v_existing.submitted_at,
        'paymentRequiredPaise', v_existing.payment_required_paise,
        'replayed', true
      );
    END IF;
  END IF;

  SELECT * INTO v_intake
  FROM public.admission_intakes
  WHERE id = p_intake_id AND school_id = p_school_id
  FOR SHARE;
  IF NOT FOUND OR v_intake.status <> 'open' THEN
    RAISE EXCEPTION 'INTAKE_CLOSED' USING ERRCODE = '22023';
  END IF;
  IF v_intake.opens_at IS NOT NULL AND v_intake.opens_at > v_now THEN
    RAISE EXCEPTION 'INTAKE_NOT_OPEN' USING ERRCODE = '22023';
  END IF;
  IF v_intake.closes_at IS NOT NULL AND v_intake.closes_at <= v_now THEN
    RAISE EXCEPTION 'DEADLINE_PASSED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_quota
  FROM public.seat_quotas
  WHERE school_id = p_school_id
    AND academic_year_id = v_intake.academic_year_id
    AND class_id = v_intake.class_id
  FOR SHARE;
  IF FOUND AND (v_quota.held_seats + v_quota.enrolled_seats) >= v_quota.total_seats AND NOT v_intake.waitlist_enabled THEN
    RAISE EXCEPTION 'INTAKE_FULL' USING ERRCODE = '23514';
  END IF;

  v_fee_paise := CASE WHEN v_intake.payable_on_apply THEN v_intake.application_fee_paise ELSE 0 END;

  INSERT INTO public.applications (
    school_id, intake_id, client_request_id, reference_code, academic_year_id, target_class_id,
    applicant_name, applicant_dob, guardian_name, contact_phone, contact_email,
    payload, status, payment_required_paise, submitted_at
  ) VALUES (
    p_school_id, v_intake.id, p_client_request_id, p_reference_code, v_intake.academic_year_id, v_intake.class_id,
    p_applicant_name, p_applicant_dob, p_guardian_name, p_contact_phone, p_contact_email,
    COALESCE(p_payload, '{}'::jsonb), 'submitted', v_fee_paise, v_now
  ) RETURNING id INTO v_app_id;

  INSERT INTO public.application_events (
    school_id, application_id, from_status, to_status, is_family_visible, reason
  ) VALUES (
    p_school_id, v_app_id, 'draft', 'submitted', true,
    'Application received by SKP Sainik Public School.'
  );

  INSERT INTO public.application_access_tokens (
    school_id, application_id, token_hash, scope, expires_at, max_attempts
  ) VALUES (
    p_school_id, v_app_id, p_token_hash, 'status', p_token_expires_at, 10
  );

  RETURN jsonb_build_object(
    'applicationId', v_app_id,
    'referenceCode', p_reference_code,
    'status', 'submitted',
    'submittedAt', v_now,
    'paymentRequiredPaise', v_fee_paise,
    'replayed', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.submit_admission_application(uuid, uuid, text, text, text, date, text, text, text, jsonb, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_admission_application(uuid, uuid, text, text, text, date, text, text, text, jsonb, text, timestamptz) TO service_role;

-- ─── 5. Atomic Family Action (accept/decline/resubmit + event + seat release)
CREATE OR REPLACE FUNCTION public.mutate_application_family_action(
  p_school_id uuid,
  p_reference_code text,
  p_token_hash text,
  p_action text,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_tok public.application_access_tokens%ROWTYPE;
  v_next text;
BEGIN
  IF p_action NOT IN ('accept_offer', 'decline_offer', 'resubmit') THEN
    RAISE EXCEPTION 'INVALID_ACTION' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_app
  FROM public.applications
  WHERE school_id = p_school_id AND reference_code = upper(trim(p_reference_code))
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_tok
  FROM public.application_access_tokens
  WHERE school_id = p_school_id
    AND application_id = v_app.id
    AND token_hash = p_token_hash
  FOR UPDATE;
  IF NOT FOUND OR v_tok.revoked_at IS NOT NULL OR v_tok.failed_attempts >= v_tok.max_attempts OR v_tok.expires_at <= now() THEN
    RAISE EXCEPTION 'ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'accept_offer' THEN
    IF v_app.status <> 'offered' THEN
      RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE = '22023';
    END IF;
    v_next := CASE WHEN v_app.payment_required_paise > 0 AND v_app.payment_verified_at IS NULL THEN 'payment_pending' ELSE 'accepted' END;
    UPDATE public.applications SET status = v_next WHERE id = v_app.id;
    INSERT INTO public.application_events (school_id, application_id, from_status, to_status, is_family_visible, reason)
    VALUES (
      p_school_id, v_app.id, 'offered', v_next, true,
      CASE WHEN v_next = 'payment_pending'
        THEN 'Offer accepted — waiting for school verification of any required admission fee.'
        ELSE 'Offer accepted by parent/guardian.'
      END
    );
  ELSIF p_action = 'decline_offer' THEN
    IF v_app.status <> 'offered' THEN
      RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE = '22023';
    END IF;
    PERFORM public.release_application_hold(
      p_school_id, v_app.id, 'declined',
      COALESCE(NULLIF(trim(p_note), ''), 'Offer declined by parent/guardian.'),
      NULL
    );
    v_next := 'declined';
  ELSIF p_action = 'resubmit' THEN
    IF v_app.status <> 'correction_requested' THEN
      RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE = '22023';
    END IF;
    v_next := 'under_review';
    UPDATE public.applications SET status = v_next WHERE id = v_app.id;
    INSERT INTO public.application_events (school_id, application_id, from_status, to_status, is_family_visible, reason)
    VALUES (
      p_school_id, v_app.id, 'correction_requested', v_next, true,
      COALESCE(NULLIF(trim(p_note), ''), 'Family submitted requested corrections.')
    );
  END IF;

  RETURN jsonb_build_object('applicationId', v_app.id, 'status', v_next);
END;
$$;
REVOKE ALL ON FUNCTION public.mutate_application_family_action(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mutate_application_family_action(uuid, text, text, text, text) TO service_role;

-- ─── 6. Atomic Tracking Code Replacement (revokes prior active codes!) ───────
CREATE OR REPLACE FUNCTION public.replace_application_access_token(
  p_school_id uuid,
  p_application_id uuid,
  p_new_token_hash text,
  p_expires_at timestamptz,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app public.applications%ROWTYPE;
  v_tok_id uuid;
  v_revoked_count integer := 0;
BEGIN
  SELECT * INTO v_app
  FROM public.applications
  WHERE id = p_application_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.application_access_tokens
  SET revoked_at = now()
  WHERE school_id = p_school_id
    AND application_id = p_application_id
    AND revoked_at IS NULL;
  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  INSERT INTO public.application_access_tokens (
    school_id, application_id, token_hash, scope, expires_at, max_attempts, issued_by_profile_id
  ) VALUES (
    p_school_id, p_application_id, p_new_token_hash, 'status', p_expires_at, 10, p_actor_profile_id
  ) RETURNING id INTO v_tok_id;

  INSERT INTO public.application_events (
    school_id, application_id, actor_profile_id, from_status, to_status, is_family_visible, reason
  ) VALUES (
    p_school_id, p_application_id, p_actor_profile_id, v_app.status, v_app.status, false,
    'Private tracking code replaced; previous codes revoked.'
  );

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, redacted_diff)
  VALUES (
    p_school_id, p_actor_profile_id, 'application.token_replaced', 'applications', p_application_id::text,
    jsonb_build_object('revokedCount', v_revoked_count)
  );

  RETURN jsonb_build_object('tokenId', v_tok_id, 'revokedCount', v_revoked_count, 'expiresAt', p_expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.replace_application_access_token(uuid, uuid, text, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_application_access_token(uuid, uuid, text, timestamptz, uuid) TO service_role;

-- ─── 7. Atomic Page Publish / Rollback with Optimistic Lock ──────────────────
CREATE OR REPLACE FUNCTION public.publish_page_revision(
  p_school_id uuid,
  p_page_id uuid,
  p_revision_id uuid,
  p_expected_page_version integer,
  p_publish_at timestamptz,
  p_expire_at timestamptz,
  p_review_note text,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_page public.pages%ROWTYPE;
  v_rev public.page_revisions%ROWTYPE;
BEGIN
  IF p_expire_at IS NOT NULL AND p_publish_at IS NOT NULL AND p_expire_at <= p_publish_at THEN
    RAISE EXCEPTION 'INVALID_SCHEDULE' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_page FROM public.pages
  WHERE id = p_page_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAGE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF p_expected_page_version IS NOT NULL AND v_page.version <> p_expected_page_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_rev FROM public.page_revisions
  WHERE id = p_revision_id AND page_id = p_page_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REVISION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.page_revisions
  SET status = 'published',
      reviewed_by = COALESCE(p_actor_profile_id, reviewed_by),
      review_note = COALESCE(p_review_note, review_note),
      publish_at = CASE WHEN p_publish_at IS NOT NULL THEN p_publish_at ELSE publish_at END,
      expire_at = CASE WHEN p_expire_at IS NOT NULL THEN p_expire_at ELSE expire_at END
  WHERE id = v_rev.id;

  -- If scheduled strictly in the future and an older live revision exists, keep the older pointer intact until active!
  IF p_publish_at IS NULL OR p_publish_at <= now() THEN
    UPDATE public.pages
    SET published_revision_id = v_rev.id
    WHERE id = v_page.id
    RETURNING * INTO v_page;
  END IF;

  RETURN jsonb_build_object(
    'pageId', v_page.id,
    'slug', v_page.slug,
    'publishedRevisionId', v_page.published_revision_id,
    'scheduledRevisionId', v_rev.id,
    'version', v_page.version
  );
END;
$$;
REVOKE ALL ON FUNCTION public.publish_page_revision(uuid, uuid, uuid, integer, timestamptz, timestamptz, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_page_revision(uuid, uuid, uuid, integer, timestamptz, timestamptz, text, uuid) TO service_role;

-- ─── 8. Atomic Campus Visit Cancellation & Store Order Fulfilment ────────────
CREATE OR REPLACE FUNCTION public.cancel_visit_booking(
  p_school_id uuid,
  p_reference_code text,
  p_cancel_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking public.visit_bookings%ROWTYPE;
BEGIN
  SELECT * INTO v_booking
  FROM public.visit_bookings
  WHERE school_id = p_school_id AND reference_code = upper(trim(p_reference_code))
  FOR UPDATE;
  IF NOT FOUND OR v_booking.cancel_token_hash <> p_cancel_token_hash THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_booking.status = 'cancelled' THEN
    RETURN jsonb_build_object('bookingId', v_booking.id, 'status', 'cancelled', 'replayed', true);
  END IF;
  IF v_booking.status <> 'confirmed' THEN
    RAISE EXCEPTION 'BOOKING_CANNOT_CANCEL' USING ERRCODE = '22023';
  END IF;

  UPDATE public.visit_bookings SET status = 'cancelled' WHERE id = v_booking.id;
  UPDATE public.visit_slots
  SET booked_count = GREATEST(booked_count - 1, 0)
  WHERE id = v_booking.slot_id AND school_id = p_school_id;

  RETURN jsonb_build_object('bookingId', v_booking.id, 'status', 'cancelled', 'replayed', false);
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_visit_booking(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_visit_booking(uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.fulfil_store_order(
  p_school_id uuid,
  p_order_id uuid,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ord public.store_orders%ROWTYPE;
  v_line public.store_order_items%ROWTYPE;
BEGIN
  SELECT * INTO v_ord
  FROM public.store_orders
  WHERE id = p_order_id AND school_id = p_school_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_ord.status = 'fulfilled' THEN
    RETURN jsonb_build_object('orderId', v_ord.id, 'status', 'fulfilled', 'replayed', true);
  END IF;
  IF v_ord.status <> 'reserved' THEN
    RAISE EXCEPTION 'ORDER_CANNOT_FULFIL' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN
    SELECT * FROM public.store_order_items
    WHERE order_id = p_order_id AND school_id = p_school_id
    ORDER BY product_id
  LOOP
    UPDATE public.store_products
    SET reserved_qty = GREATEST(reserved_qty - v_line.qty, 0),
        stock_qty = GREATEST(stock_qty - v_line.qty, 0)
    WHERE id = v_line.product_id AND school_id = p_school_id;
  END LOOP;

  UPDATE public.store_orders
  SET status = 'fulfilled',
      fulfilled_at = now(),
      fulfilled_by = p_actor_profile_id
  WHERE id = p_order_id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id)
  VALUES (p_school_id, p_actor_profile_id, 'store_order.fulfilled', 'store_orders', p_order_id::text);

  RETURN jsonb_build_object('orderId', v_ord.id, 'status', 'fulfilled', 'replayed', false);
END;
$$;
REVOKE ALL ON FUNCTION public.fulfil_store_order(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfil_store_order(uuid, uuid, uuid) TO service_role;

-- Update cancel_store_order to also stamp cancelled_at cleanly
CREATE OR REPLACE FUNCTION public.cancel_store_order(
  p_school_id uuid,
  p_order_id uuid,
  p_actor_profile_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ord public.store_orders%ROWTYPE;
  v_line public.store_order_items%ROWTYPE;
BEGIN
  SELECT * INTO v_ord FROM public.store_orders
  WHERE id = p_order_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_ord.status = 'cancelled' THEN
    RETURN jsonb_build_object('orderId', v_ord.id, 'status', 'cancelled', 'replayed', true);
  END IF;
  IF v_ord.status <> 'reserved' THEN
    RAISE EXCEPTION 'ORDER_CANNOT_CANCEL' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN
    SELECT * FROM public.store_order_items WHERE order_id = p_order_id AND school_id = p_school_id ORDER BY product_id
  LOOP
    UPDATE public.store_products SET reserved_qty = GREATEST(reserved_qty - v_line.qty, 0) WHERE id = v_line.product_id;
  END LOOP;

  UPDATE public.store_orders SET status = 'cancelled', cancelled_at = now() WHERE id = p_order_id;
  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id)
  VALUES (p_school_id, p_actor_profile_id, 'store_order.cancelled', 'store_orders', p_order_id::text);
  RETURN jsonb_build_object('orderId', v_ord.id, 'status', 'cancelled', 'replayed', false);
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_store_order(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_store_order(uuid, uuid, uuid) TO service_role;

-- Re-assert zero excess TRUNCATE/TRIGGER/REFERENCES/DELETE grants on public tables
REVOKE TRUNCATE, TRIGGER, REFERENCES, DELETE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
