-- 20261231000024_phase6_communications_and_bot.sql
-- SKP School OS 2.0 — Phase 6: Deterministic Assistant Editorial Workflow, Office Handoffs,
-- Scoped Inbox, Bilingual Versioned Templates, Consent/Suppression/STOP, Outbox Leases/Attempts,
-- Broadcasts, Manual Delivery Logs, School-Scoped Webhooks & Granular RBAC.
-- Strictly forward-only additive migration ordered after 20261231000023.
-- Zero seed/demo rows. Zero external sends. Zero wildcard admin grants.

-- ─── 1. Granular Phase 6 RBAC Permissions (Maker-Checker Separated!) ──────────
INSERT INTO public.permissions (code, description) VALUES
  ('bot.draft', 'Draft and edit school assistant answers and phrases'),
  ('bot.approve', 'Review, approve, publish, withdraw and roll back assistant answers'),
  ('comms.author', 'Draft notices, templates and scoped communication broadcasts'),
  ('comms.approve', 'Approve, schedule or cancel broadcasts and templates (distinct approver)'),
  ('comms.delivery.read', 'Inspect outbox status, manual queue, failures, retries and aggregate metrics'),
  ('comms.preferences.manage', 'Manage school-wide quiet hours and communication preferences'),
  ('handoffs.manage', 'Claim, reassign, reply, resolve and release assistant office handoffs')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  ('cms_editor', 'bot.draft'),
  ('cms_editor', 'comms.author'),
  ('cms_publisher', 'bot.draft'),
  ('cms_publisher', 'bot.approve'),
  ('cms_publisher', 'comms.author'),
  ('cms_publisher', 'comms.approve'),
  ('admin', 'bot.draft'),
  ('admin', 'comms.author'),
  ('admin', 'comms.delivery.read'),
  ('admin', 'comms.preferences.manage'),
  ('admin', 'handoffs.manage'),
  ('principal', 'bot.approve'),
  ('principal', 'comms.approve'),
  ('principal', 'comms.delivery.read'),
  ('principal', 'comms.preferences.manage'),
  ('principal', 'handoffs.manage'),
  ('director', 'comms.approve'),
  ('director', 'comms.delivery.read'),
  ('it_admin', 'comms.delivery.read'),
  ('it_admin', 'comms.preferences.manage'),
  ('teacher', 'comms.author'),
  ('academic_coordinator', 'comms.author'),
  ('academic_coordinator', 'comms.approve'),
  ('accountant', 'comms.author'),
  ('admissions', 'comms.author'),
  ('admissions', 'handoffs.manage'),
  ('receptionist', 'handoffs.manage')
) AS m(role_code, perm_code)
JOIN public.roles r ON r.code = m.role_code
JOIN public.permissions p ON p.code = m.perm_code
ON CONFLICT DO NOTHING;

-- ─── 2. School Settings Extensions (Quiet Hours, Activation Boundary, WA Window) ─
ALTER TABLE public.school_settings_private
  ADD COLUMN IF NOT EXISTS external_activation_at timestamptz,
  ADD COLUMN IF NOT EXISTS quiet_hours_start time DEFAULT '21:00',
  ADD COLUMN IF NOT EXISTS quiet_hours_end time DEFAULT '07:00',
  ADD COLUMN IF NOT EXISTS whatsapp_window_hours integer NOT NULL DEFAULT 24 CHECK (whatsapp_window_hours BETWEEN 1 AND 72),
  ADD COLUMN IF NOT EXISTS smtp_sender_label text,
  ADD COLUMN IF NOT EXISTS smtp_reply_department text;

-- ─── 3. Assistant Editorial Workflow, Revisions, Aggregated Stats & Handoffs ──
ALTER TABLE public.bot_answers
  ADD COLUMN IF NOT EXISTS topic_label text,
  ADD COLUMN IF NOT EXISTS revision_no integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'editorial' CHECK (source_type IN ('editorial', 'school_settings', 'calendar', 'fee_plans', 'notices', 'admissions', 'policy')),
  ADD COLUMN IF NOT EXISTS source_ref text,
  ADD COLUMN IF NOT EXISTS action_label text,
  ADD COLUMN IF NOT EXISTS review_note text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS superseded_by_id uuid REFERENCES public.bot_answers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS publish_at timestamptz;

ALTER TABLE public.bot_answers DROP CONSTRAINT IF EXISTS bot_answers_status_check;
ALTER TABLE public.bot_answers ADD CONSTRAINT bot_answers_status_check
  CHECK (status IN ('draft', 'in_review', 'approved', 'rejected', 'withdrawn', 'superseded', 'archived'));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bot_answers_school_id_id_key') THEN
    ALTER TABLE public.bot_answers ADD CONSTRAINT bot_answers_school_id_id_key UNIQUE (school_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bot_answers_maker_checker') THEN
    ALTER TABLE public.bot_answers ADD CONSTRAINT bot_answers_maker_checker
      CHECK (approved_by IS NULL OR created_by IS NULL OR approved_by <> created_by);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ba_created_by ON public.bot_answers (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ba_reviewed_by ON public.bot_answers (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ba_superseded_by ON public.bot_answers (superseded_by_id) WHERE superseded_by_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ba_lookup ON public.bot_answers (school_id, status, locale, intent_key);

CREATE TABLE IF NOT EXISTS public.bot_answer_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  bot_answer_id uuid NOT NULL,
  revision_no integer NOT NULL CHECK (revision_no > 0),
  intent_key text NOT NULL,
  locale text NOT NULL CHECK (locale IN ('en', 'hi', 'hinglish')),
  trigger_phrases text[] NOT NULL DEFAULT ARRAY[]::text[],
  answer_text text NOT NULL,
  action_link text,
  action_label text,
  source_type text NOT NULL,
  status text NOT NULL,
  review_note text,
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, bot_answer_id, revision_no),
  FOREIGN KEY (school_id, bot_answer_id) REFERENCES public.bot_answers(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_bar_answer ON public.bot_answer_revisions (school_id, bot_answer_id, revision_no DESC);
CREATE INDEX IF NOT EXISTS idx_bar_actor ON public.bot_answer_revisions (actor_profile_id) WHERE actor_profile_id IS NOT NULL;

-- Aggregated unresolved categories ONLY (ZERO raw user queries, phones, or PII!)
CREATE TABLE IF NOT EXISTS public.bot_unresolved_stats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  stat_date date NOT NULL,
  locale text NOT NULL CHECK (locale IN ('en', 'hi', 'hinglish')),
  channel text NOT NULL CHECK (channel IN ('public', 'family', 'whatsapp', 'staff')),
  outcome text NOT NULL CHECK (outcome IN ('fallback', 'clarify', 'unconfirmed_calendar', 'unconfirmed_fee', 'privacy_redirect', 'handoff_suggested')),
  category text NOT NULL DEFAULT 'general',
  hit_count integer NOT NULL DEFAULT 1 CHECK (hit_count > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, stat_date, locale, channel, outcome, category)
);
CREATE INDEX IF NOT EXISTS idx_bus_school_date ON public.bot_unresolved_stats (school_id, stat_date DESC);

-- Public Assistant Office Handoffs (minimal consented data, non-enumerable ref, separate from confidential family cases!)
CREATE TABLE IF NOT EXISTS public.bot_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  handoff_ref text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('public', 'whatsapp', 'family')),
  locale text NOT NULL CHECK (locale IN ('en', 'hi', 'hinglish')),
  topic text NOT NULL DEFAULT 'general',
  department text NOT NULL DEFAULT 'office' CHECK (department IN ('office', 'admissions', 'finance', 'transport', 'academics')),
  consent_recorded boolean NOT NULL CHECK (consent_recorded = true),
  consent_at timestamptz NOT NULL DEFAULT now(),
  contact_name text,
  contact_phone_masked text,
  contact_ref_hash text,
  summary text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'waiting', 'resolved', 'released', 'expired', 'closed')),
  automation_paused boolean NOT NULL DEFAULT true,
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, handoff_ref)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bh_idem ON public.bot_handoffs (school_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bh_queue ON public.bot_handoffs (school_id, status, department, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bh_assigned ON public.bot_handoffs (assigned_to) WHERE assigned_to IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.bot_handoff_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  handoff_id uuid NOT NULL,
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('created', 'claimed', 'reassigned', 'noted', 'resolved', 'released', 'reopened', 'closed')),
  note text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, handoff_id) REFERENCES public.bot_handoffs(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_bha_handoff ON public.bot_handoff_actions (school_id, handoff_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_bha_actor ON public.bot_handoff_actions (actor_profile_id) WHERE actor_profile_id IS NOT NULL;

-- ─── 4. Structured Child-Scoped Inbox (Closes M08 / M09!) ────────────────────
ALTER TABLE public.inbox_messages
  ADD COLUMN IF NOT EXISTS event_id uuid,
  ADD COLUMN IF NOT EXISTS student_id uuid,
  ADD COLUMN IF NOT EXISTS subject_type text NOT NULL DEFAULT 'account' CHECK (subject_type IN ('account', 'student', 'application', 'staff', 'broadcast')),
  ADD COLUMN IF NOT EXISTS required_scope text CHECK (required_scope IS NULL OR required_scope IN ('academic', 'finance', 'ptm', 'consent', 'transport', 'staff_assigned', 'case_handler')),
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'service' CHECK (category IN ('service', 'urgent', 'optional', 'promotional')),
  ADD COLUMN IF NOT EXISTS quarantined boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inbox_messages_student_fk') THEN
    ALTER TABLE public.inbox_messages ADD CONSTRAINT inbox_messages_student_fk
      FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_inbox_recipient_date ON public.inbox_messages (recipient_profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbox_student ON public.inbox_messages (school_id, student_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inbox_event ON public.inbox_messages (event_id) WHERE event_id IS NOT NULL;

-- ─── 5. Bilingual Versioned Templates, Consents & Channel Suppressions ───────
CREATE TABLE IF NOT EXISTS public.notification_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  template_key text NOT NULL,
  version_no integer NOT NULL DEFAULT 1 CHECK (version_no > 0),
  locale text NOT NULL CHECK (locale IN ('en', 'hi')),
  channel text NOT NULL CHECK (channel IN ('in_app', 'email', 'whatsapp', 'push')),
  category text NOT NULL DEFAULT 'service' CHECK (category IN ('service', 'urgent', 'optional', 'promotional')),
  subject_template text,
  text_template text NOT NULL,
  html_template text,
  allowed_variables text[] NOT NULL DEFAULT ARRAY[]::text[],
  provider_template_name text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'rejected', 'superseded', 'archived')),
  effective_from date,
  effective_until date,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR created_by IS NULL OR approved_by <> created_by),
  UNIQUE (school_id, template_key, version_no, locale, channel)
);
CREATE INDEX IF NOT EXISTS idx_nt_lookup ON public.notification_templates (school_id, template_key, channel, locale, status);
CREATE INDEX IF NOT EXISTS idx_nt_created_by ON public.notification_templates (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nt_approved_by ON public.notification_templates (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.notification_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  contact_hash text,
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'push')),
  purpose text NOT NULL CHECK (purpose IN ('service', 'optional', 'promotional', 'urgent')),
  consented boolean NOT NULL,
  source text NOT NULL,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_nc_profile ON public.notification_consents (school_id, profile_id, channel, purpose, recorded_at DESC) WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nc_profile_fk ON public.notification_consents (profile_id) WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nc_hash ON public.notification_consents (school_id, contact_hash, channel, recorded_at DESC) WHERE contact_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nc_recorded_by ON public.notification_consents (recorded_by) WHERE recorded_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.channel_suppressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'push')),
  destination_hash text NOT NULL,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (reason IN ('stop_keyword', 'user_opt_out', 'hard_bounce', 'invalid_destination', 'complaint', 'admin_hold')),
  source text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  suppressed_at timestamptz NOT NULL DEFAULT now(),
  cleared_at timestamptz,
  cleared_reason text,
  cleared_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cs_active ON public.channel_suppressions (school_id, channel, destination_hash) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_cs_profile ON public.channel_suppressions (profile_id) WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cs_cleared_by ON public.channel_suppressions (cleared_by) WHERE cleared_by IS NOT NULL;

-- Expand notification_preferences for category opt-in & digest
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'service' CHECK (category IN ('service', 'urgent', 'optional', 'promotional')),
  ADD COLUMN IF NOT EXISTS digest_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS preferred_locale text CHECK (preferred_locale IS NULL OR preferred_locale IN ('en', 'hi'));

-- ─── 6. Outbox Lifecycle, Leases, Attempts & Delivery Events ─────────────────
ALTER TABLE public.notification_outbox
  ADD COLUMN IF NOT EXISTS student_id uuid,
  ADD COLUMN IF NOT EXISTS required_scope text,
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'service' CHECK (category IN ('service', 'urgent', 'optional', 'promotional')),
  ADD COLUMN IF NOT EXISTS lease_owner text,
  ADD COLUMN IF NOT EXISTS lease_token uuid,
  ADD COLUMN IF NOT EXISTS destination_hash text,
  ADD COLUMN IF NOT EXISTS provider_message_id text,
  ADD COLUMN IF NOT EXISTS pre_activation boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_outbox_student_fk') THEN
    ALTER TABLE public.notification_outbox ADD CONSTRAINT notification_outbox_student_fk
      FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_outbox_school_id_id_key') THEN
    ALTER TABLE public.notification_outbox ADD CONSTRAINT notification_outbox_school_id_id_key UNIQUE (school_id, id);
  END IF;
END $$;

ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_status_check;
ALTER TABLE public.notification_outbox ADD CONSTRAINT notification_outbox_status_check
  CHECK (status IN (
    'queued', 'leased', 'sent', 'accepted', 'delivered',
    'retryable_failure', 'unconfirmed_outcome', 'permanent_failure',
    'bounced', 'suppressed', 'manual_required', 'cancelled', 'dead_letter'
  ));

CREATE INDEX IF NOT EXISTS idx_no_claim ON public.notification_outbox (school_id, status, next_attempt_at, lease_until);
CREATE INDEX IF NOT EXISTS idx_no_student ON public.notification_outbox (school_id, student_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_no_provider_msg ON public.notification_outbox (provider_message_id) WHERE provider_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.notification_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  outbox_id uuid NOT NULL,
  attempt_no integer NOT NULL CHECK (attempt_no > 0),
  worker_id text NOT NULL,
  lease_token uuid,
  outcome text NOT NULL CHECK (outcome IN ('accepted', 'delivered', 'retryable_failure', 'unconfirmed_outcome', 'permanent_failure', 'bounced', 'suppressed', 'manual_required', 'cancelled')),
  provider_message_id text,
  error_code text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, outbox_id) REFERENCES public.notification_outbox(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_na_outbox ON public.notification_attempts (school_id, outbox_id, attempt_no DESC);

CREATE TABLE IF NOT EXISTS public.notification_delivery_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  outbox_id uuid,
  provider text NOT NULL,
  provider_message_id text NOT NULL,
  event_status text NOT NULL CHECK (event_status IN ('accepted', 'sent', 'delivered', 'read', 'failed', 'bounced')),
  event_ts timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, outbox_id) REFERENCES public.notification_outbox(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_nde_outbox ON public.notification_delivery_events (school_id, outbox_id) WHERE outbox_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nde_provider_msg ON public.notification_delivery_events (school_id, provider, provider_message_id, event_ts DESC);

-- ─── 7. Staff Broadcasts & Manual Delivery Logs ──────────────────────────────
CREATE TABLE IF NOT EXISTS public.communication_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  title_en text NOT NULL,
  body_en text NOT NULL,
  title_hi text,
  body_hi text,
  category text NOT NULL DEFAULT 'service' CHECK (category IN ('service', 'urgent', 'optional', 'promotional')),
  audience_kind text NOT NULL CHECK (audience_kind IN ('school_all', 'section', 'guardians_section', 'staff_role')),
  target_section_id uuid,
  target_role_code text,
  channels text[] NOT NULL DEFAULT ARRAY['in_app']::text[],
  action_link text,
  scheduled_for timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'rejected', 'scheduled', 'sent', 'cancelled')),
  audience_eligible_count integer NOT NULL DEFAULT 0,
  audience_excluded_count integer NOT NULL DEFAULT 0,
  exclusion_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_version integer NOT NULL DEFAULT 1,
  idempotency_key text,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  review_note text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, target_section_id) REFERENCES public.sections(school_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cb_idem ON public.communication_broadcasts (school_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cb_school_status ON public.communication_broadcasts (school_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cb_section ON public.communication_broadcasts (school_id, target_section_id) WHERE target_section_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cb_created_by ON public.communication_broadcasts (created_by);
CREATE INDEX IF NOT EXISTS idx_cb_approved_by ON public.communication_broadcasts (approved_by) WHERE approved_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.communication_manual_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  outbox_id uuid,
  broadcast_id uuid,
  action text NOT NULL CHECK (action IN ('copied', 'printed', 'manual_call_noted', 'manual_notice_posted')),
  locale text NOT NULL CHECK (locale IN ('en', 'hi')),
  note text,
  actor_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, outbox_id) REFERENCES public.notification_outbox(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, broadcast_id) REFERENCES public.communication_broadcasts(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cml_school ON public.communication_manual_logs (school_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_cml_outbox ON public.communication_manual_logs (school_id, outbox_id) WHERE outbox_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cml_broadcast ON public.communication_manual_logs (school_id, broadcast_id) WHERE broadcast_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cml_actor ON public.communication_manual_logs (actor_profile_id);

-- ─── 8. Scope webhook_events to school_id + message/status discrimination ────
ALTER TABLE public.webhook_events
  ADD COLUMN IF NOT EXISTS school_id uuid REFERENCES public.schools(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS event_kind text NOT NULL DEFAULT 'unknown' CHECK (event_kind IN ('inbound_message', 'status_update', 'unknown')),
  ADD COLUMN IF NOT EXISTS provider_message_id text,
  ADD COLUMN IF NOT EXISTS event_ts timestamptz,
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processed', 'ignored', 'rejected', 'error'));
CREATE INDEX IF NOT EXISTS idx_we_school ON public.webhook_events (school_id, received_at DESC) WHERE school_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_we_provider_msg ON public.webhook_events (provider, provider_message_id) WHERE provider_message_id IS NOT NULL;

-- ─── 9. Atomic RPCs: Outbox Lease Claim & Stale-Safe Complete (service_role only in public for PostgREST!) ─
CREATE OR REPLACE FUNCTION public.comms_claim_outbox_batch(
  p_school_id uuid,
  p_worker_id text,
  p_batch_size integer DEFAULT 20,
  p_lease_seconds integer DEFAULT 60,
  p_channels text[] DEFAULT ARRAY['email','whatsapp','push']::text[]
)
RETURNS TABLE (
  id uuid,
  event_id uuid,
  recipient_id uuid,
  student_id uuid,
  required_scope text,
  channel text,
  category text,
  template_key text,
  template_version integer,
  payload jsonb,
  attempts integer,
  max_attempts integer,
  lease_token uuid,
  destination_hash text,
  pre_activation boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_batch_size, 20), 1), 100);
  v_lease_secs integer := LEAST(GREATEST(COALESCE(p_lease_seconds, 60), 10), 600);
BEGIN
  RETURN QUERY
  WITH candidate AS (
    SELECT o.id
    FROM public.notification_outbox o
    WHERE o.school_id = p_school_id
      AND o.channel = ANY(p_channels)
      AND (
        (o.status IN ('queued', 'retryable_failure') AND o.next_attempt_at <= now())
        OR (o.status = 'leased' AND o.lease_until IS NOT NULL AND o.lease_until < now())
      )
    ORDER BY o.next_attempt_at ASC, o.created_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.notification_outbox o
    SET status = 'leased',
        lease_owner = p_worker_id,
        lease_token = gen_random_uuid(),
        lease_until = now() + make_interval(secs => v_lease_secs),
        attempts = o.attempts + 1,
        updated_at = now()
    FROM candidate c
    WHERE o.id = c.id
    RETURNING o.*
  )
  SELECT
    cl.id, cl.event_id, cl.recipient_id, cl.student_id, cl.required_scope,
    cl.channel, cl.category, cl.template_key, cl.template_version, cl.payload,
    cl.attempts, cl.max_attempts, cl.lease_token, cl.destination_hash,
    cl.pre_activation, cl.created_at
  FROM claimed cl;
END;
$$;
REVOKE ALL ON FUNCTION public.comms_claim_outbox_batch(uuid, text, integer, integer, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.comms_claim_outbox_batch(uuid, text, integer, integer, text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.comms_complete_outbox_attempt(
  p_school_id uuid,
  p_outbox_id uuid,
  p_lease_token uuid,
  p_worker_id text,
  p_outcome text,
  p_provider_message_id text DEFAULT NULL,
  p_error_code text DEFAULT NULL,
  p_retry_after_seconds integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.notification_outbox%ROWTYPE;
  v_next_status text;
  v_next_attempt timestamptz := now();
BEGIN
  SELECT * INTO v_row FROM public.notification_outbox
  WHERE id = p_outbox_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('accepted', false, 'reason', 'NOT_FOUND');
  END IF;
  -- Reject stale worker completion after lease reclaim!
  IF v_row.status <> 'leased' OR v_row.lease_token IS DISTINCT FROM p_lease_token THEN
    RETURN jsonb_build_object('accepted', false, 'reason', 'STALE_LEASE');
  END IF;

  IF p_outcome = 'retryable_failure' AND v_row.attempts >= v_row.max_attempts THEN
    v_next_status := 'dead_letter';
  ELSE
    v_next_status := p_outcome;
  END IF;

  IF v_next_status = 'retryable_failure' THEN
    v_next_attempt := now() + make_interval(secs => LEAST(GREATEST(COALESCE(p_retry_after_seconds, 60), 5), 86400));
  END IF;

  INSERT INTO public.notification_attempts (
    school_id, outbox_id, attempt_no, worker_id, lease_token, outcome, provider_message_id, error_code
  ) VALUES (
    p_school_id, p_outbox_id, v_row.attempts, p_worker_id, p_lease_token, p_outcome, p_provider_message_id, p_error_code
  );

  UPDATE public.notification_outbox
  SET status = v_next_status,
      provider_message_id = COALESCE(p_provider_message_id, provider_message_id),
      last_error = p_error_code,
      next_attempt_at = v_next_attempt,
      lease_owner = NULL,
      lease_token = NULL,
      lease_until = NULL,
      updated_at = now()
  WHERE id = p_outbox_id AND school_id = p_school_id;

  RETURN jsonb_build_object('accepted', true, 'status', v_next_status, 'attemptNo', v_row.attempts);
END;
$$;
REVOKE ALL ON FUNCTION public.comms_complete_outbox_attempt(uuid, uuid, uuid, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.comms_complete_outbox_attempt(uuid, uuid, uuid, text, text, text, text, integer) TO service_role;

-- ─── 10. RLS & Least-Privilege Grants Across ALL New Phase 6 Tables ──────────
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'bot_answer_revisions', 'bot_unresolved_stats', 'bot_handoffs', 'bot_handoff_actions',
    'notification_templates', 'notification_consents', 'channel_suppressions',
    'notification_attempts', 'notification_delivery_events',
    'communication_broadcasts', 'communication_manual_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I FROM authenticated', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO service_role', t);
    EXECUTE format('REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I FROM service_role', t);
  END LOOP;
END $$;

-- Append-only logs: revoke UPDATE even from service_role!
REVOKE UPDATE ON TABLE
  public.bot_answer_revisions,
  public.bot_handoff_actions,
  public.notification_consents,
  public.notification_attempts,
  public.notification_delivery_events,
  public.communication_manual_logs
FROM service_role;

-- Scoped SELECT policies
CREATE POLICY "bar_read_editors" ON public.bot_answer_revisions FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'bot.draft') OR app_private.has_capability(school_id, 'bot.approve'));
CREATE POLICY "bus_read_editors" ON public.bot_unresolved_stats FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'bot.draft') OR app_private.has_capability(school_id, 'bot.approve') OR app_private.has_capability(school_id, 'reports.management'));
CREATE POLICY "bh_read_handlers" ON public.bot_handoffs FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'handoffs.manage') OR assigned_to = app_private.current_profile_id());
CREATE POLICY "bha_read_handlers" ON public.bot_handoff_actions FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'handoffs.manage'));
CREATE POLICY "nt_read_comms" ON public.notification_templates FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'comms.author') OR app_private.has_capability(school_id, 'comms.approve') OR app_private.has_capability(school_id, 'comms.delivery.read'));
CREATE POLICY "nc_read_self_or_delivery" ON public.notification_consents FOR SELECT TO authenticated
  USING (profile_id = app_private.current_profile_id() OR app_private.has_capability(school_id, 'comms.delivery.read'));
CREATE POLICY "cs_read_delivery" ON public.channel_suppressions FOR SELECT TO authenticated
  USING (profile_id = app_private.current_profile_id() OR app_private.has_capability(school_id, 'comms.delivery.read'));
CREATE POLICY "na_read_delivery" ON public.notification_attempts FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'comms.delivery.read'));
CREATE POLICY "nde_read_delivery" ON public.notification_delivery_events FOR SELECT TO authenticated
  USING (app_private.has_capability(school_id, 'comms.delivery.read'));
CREATE POLICY "cb_read_comms" ON public.communication_broadcasts FOR SELECT TO authenticated
  USING (created_by = app_private.current_profile_id() OR app_private.has_capability(school_id, 'comms.approve') OR app_private.has_capability(school_id, 'comms.delivery.read'));
CREATE POLICY "cml_read_delivery" ON public.communication_manual_logs FOR SELECT TO authenticated
  USING (actor_profile_id = app_private.current_profile_id() OR app_private.has_capability(school_id, 'comms.delivery.read'));

-- Tighten inbox_messages RLS directly in Postgres so revoked guardian grants CANNOT read old child-scoped rows!
DROP POLICY IF EXISTS "inbox_select_self" ON public.inbox_messages;
CREATE POLICY "inbox_select_self_scoped" ON public.inbox_messages FOR SELECT TO authenticated
  USING (
    recipient_profile_id = app_private.current_profile_id()
    AND quarantined = false
    AND (
      student_id IS NULL
      OR EXISTS (SELECT 1 FROM public.students s WHERE s.id = inbox_messages.student_id AND s.school_id = inbox_messages.school_id AND s.profile_id = app_private.current_profile_id())
      OR app_private.has_guardian_scope(inbox_messages.school_id, inbox_messages.student_id, COALESCE(NULLIF(inbox_messages.required_scope, 'staff_assigned'), 'academic'))
      OR app_private.has_capability(inbox_messages.school_id, 'records.read_all')
    )
  );

DROP POLICY IF EXISTS "inbox_update_mark_read" ON public.inbox_messages;
CREATE POLICY "inbox_update_mark_read_scoped" ON public.inbox_messages FOR UPDATE TO authenticated
  USING (
    recipient_profile_id = app_private.current_profile_id()
    AND quarantined = false
    AND (
      student_id IS NULL
      OR EXISTS (SELECT 1 FROM public.students s WHERE s.id = inbox_messages.student_id AND s.school_id = inbox_messages.school_id AND s.profile_id = app_private.current_profile_id())
      OR app_private.has_guardian_scope(inbox_messages.school_id, inbox_messages.student_id, COALESCE(NULLIF(inbox_messages.required_scope, 'staff_assigned'), 'academic'))
      OR app_private.has_capability(inbox_messages.school_id, 'records.read_all')
    )
  )
  WITH CHECK (recipient_profile_id = app_private.current_profile_id());

-- Re-tighten bot_answers policies so drafts NEVER leak & bot.draft cannot self-approve!
DROP POLICY IF EXISTS "bot_answers_select_auth" ON public.bot_answers;
CREATE POLICY "bot_answers_select_auth" ON public.bot_answers FOR SELECT TO authenticated
  USING (
    ((status = 'approved'::text)
      AND ((effective_from IS NULL) OR (effective_from <= ((now() AT TIME ZONE 'Asia/Kolkata'::text))::date))
      AND ((effective_until IS NULL) OR (effective_until >= ((now() AT TIME ZONE 'Asia/Kolkata'::text))::date)))
    OR app_private.has_capability(school_id, 'bot.draft'::text)
    OR app_private.has_capability(school_id, 'bot.approve'::text)
  );

DROP POLICY IF EXISTS "bot_answers_insert_cms" ON public.bot_answers;
CREATE POLICY "bot_answers_insert_cms" ON public.bot_answers FOR INSERT TO authenticated
  WITH CHECK (
    (app_private.has_capability(school_id, 'bot.draft'::text) AND status IN ('draft', 'in_review'))
    OR (app_private.has_capability(school_id, 'bot.approve'::text) AND app_private.has_aal2())
  );

DROP POLICY IF EXISTS "bot_answers_update_cms" ON public.bot_answers;
CREATE POLICY "bot_answers_update_cms" ON public.bot_answers FOR UPDATE TO authenticated
  USING (
    app_private.has_capability(school_id, 'bot.draft'::text)
    OR app_private.has_capability(school_id, 'bot.approve'::text)
  )
  WITH CHECK (
    (app_private.has_capability(school_id, 'bot.draft'::text) AND status IN ('draft', 'in_review'))
    OR (app_private.has_capability(school_id, 'bot.approve'::text) AND app_private.has_aal2())
  );

-- Check school_id invariant on inbox_messages for account-level updates, too
-- Also upgrade academics_correct_attendance to populate student_id, event_id & required_scope='academic'!
CREATE OR REPLACE FUNCTION public.academics_correct_attendance(
  p_school_id uuid,
  p_entry_id uuid,
  p_new_status text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_entry public.attendance_entries%ROWTYPE;
  v_sess public.attendance_sessions%ROWTYPE;
  v_corr_id uuid;
  v_student_id uuid;
  v_student_name text;
  v_event_id uuid;
  v_g RECORD;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_capability(p_school_id, 'attendance.correct') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_new_status NOT IN ('present', 'absent', 'late', 'leave') THEN
    RAISE EXCEPTION 'INVALID_ATTENDANCE_STATUS' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_entry FROM public.attendance_entries
  WHERE id = p_entry_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ENTRY_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_sess FROM public.attendance_sessions
  WHERE id = v_entry.session_id AND school_id = p_school_id FOR UPDATE;

  INSERT INTO public.attendance_corrections (
    school_id, session_id, entry_id, enrolment_id, prior_status, new_status, reason, requested_by, approved_by, status
  ) VALUES (
    p_school_id, v_entry.session_id, v_entry.id, v_entry.enrolment_id, v_entry.status, p_new_status, trim(p_reason), v_actor, v_actor, 'approved'
  ) RETURNING id INTO v_corr_id;

  v_event_id := app_private.deterministic_uuid('att.corr:' || v_corr_id::text);

  UPDATE public.attendance_entries
  SET status = p_new_status, reason = trim(p_reason), version = version + 1, updated_at = now()
  WHERE id = v_entry.id;

  UPDATE public.attendance_sessions
  SET state = 'corrected', version = version + 1, updated_at = now()
  WHERE id = v_sess.id;

  SELECT e.student_id, s.full_name INTO v_student_id, v_student_name
  FROM public.enrolments e JOIN public.students s ON s.id = e.student_id AND s.school_id = e.school_id
  WHERE e.id = v_entry.enrolment_id AND e.school_id = p_school_id;

  FOR v_g IN
    SELECT g.profile_id FROM public.guardian_student_links gsl
    JOIN public.guardians g ON g.id = gsl.guardian_id AND g.school_id = gsl.school_id
    WHERE gsl.school_id = p_school_id AND gsl.student_id = v_student_id
      AND gsl.revoked_at IS NULL AND 'academic' = ANY(gsl.scopes) AND g.profile_id IS NOT NULL
  LOOP
    INSERT INTO public.inbox_messages (
      school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category,
      event_key, title, body, action_link
    ) VALUES (
      p_school_id, v_event_id, v_g.profile_id, v_student_id, 'student', 'academic', 'service',
      'attendance.corrected',
      'Attendance updated for ' || COALESCE(v_student_name, 'your child'),
      'Attendance on ' || v_sess.session_date::text || ' changed from ' || v_entry.status || ' to ' || p_new_status || '.',
      '/parent?tab=academics&child=' || v_student_id::text
    );
  END LOOP;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'academics.attendance.corrected', 'attendance_entry', v_entry.id::text, trim(p_reason), jsonb_build_object('priorStatus', v_entry.status, 'newStatus', p_new_status, 'correctionId', v_corr_id));

  RETURN jsonb_build_object('correctionId', v_corr_id, 'priorStatus', v_entry.status, 'newStatus', p_new_status, 'sessionState', 'corrected');
END;
$$;
REVOKE ALL ON FUNCTION public.academics_correct_attendance(uuid, uuid, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_correct_attendance(uuid, uuid, text, text) TO authenticated;

-- Mark academics_publish_exam_reports inbox inserts with explicit student_id + required_scope='academic' + event_id!
CREATE OR REPLACE FUNCTION public.academics_publish_exam_reports(
  p_school_id uuid,
  p_examination_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_exam public.examinations%ROWTYPE;
  v_gv public.grading_versions%ROWTYPE;
  v_school jsonb;
  v_enrol RECORD;
  v_paper RECORD;
  v_mark public.marks%ROWTYPE;
  v_w_sum numeric;
  v_wr_sum numeric;
  v_pct numeric;
  v_grade text;
  v_band jsonb;
  v_comp_json jsonb;
  v_snap jsonb;
  v_count integer := 0;
  v_rs_id uuid;
  v_absent_zero boolean;
  v_g RECORD;
  v_ev_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  IF NOT app_private.has_aal2() OR NOT (
    app_private.has_capability(p_school_id, 'results.publish')
    OR app_private.has_capability(p_school_id, 'marks.publish')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_exam FROM public.examinations WHERE id = p_examination_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXAM_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_exam.state = 'published' THEN
    SELECT count(*) INTO v_count FROM public.report_snapshots
    WHERE school_id = p_school_id AND examination_id = v_exam.id AND is_current = true AND state = 'released';
    RETURN jsonb_build_object('replayed', true, 'examinationId', v_exam.id, 'releasedCount', v_count);
  END IF;
  IF v_exam.state NOT IN ('locked', 'review') THEN
    RAISE EXCEPTION 'EXAM_NOT_READY_FOR_PUBLISH' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_gv FROM public.grading_versions WHERE id = v_exam.grading_version_id AND school_id = p_school_id;
  v_absent_zero := COALESCE((v_gv.rules->>'absentCountsAsZero')::boolean, true);

  SELECT jsonb_build_object(
    'school_name', sp.school_name, 'village', sp.village, 'road', sp.road,
    'block_city', sp.block_city, 'district', sp.district, 'state', sp.state, 'pin_code', sp.pin_code
  ) INTO v_school
  FROM public.school_settings_public sp WHERE sp.school_id = p_school_id LIMIT 1;

  FOR v_enrol IN
    SELECT DISTINCT e.id AS enrolment_id, e.student_id, e.section_id, e.roll_no, s.full_name, s.admission_no, s.profile_id, c.name AS class_name, sec.name AS section_name
    FROM public.enrolments e
    JOIN public.students s ON s.id = e.student_id AND s.school_id = e.school_id
    JOIN public.sections sec ON sec.id = e.section_id AND sec.school_id = e.school_id
    JOIN public.classes c ON c.id = e.class_id AND c.school_id = e.school_id
    WHERE e.school_id = p_school_id
      AND e.academic_year_id = v_exam.academic_year_id
      AND e.status IN ('active', 'promoted', 'retained')
      AND (e.effective_to IS NULL OR e.effective_to >= (SELECT t.starts_on FROM public.terms t WHERE t.id = v_exam.term_id))
      AND EXISTS (SELECT 1 FROM public.papers p WHERE p.school_id = p_school_id AND p.examination_id = v_exam.id AND p.section_id = e.section_id)
  LOOP
    v_w_sum := 0; v_wr_sum := 0; v_comp_json := '[]'::jsonb;
    FOR v_paper IN
      SELECT p.*, sub.name AS subject_name FROM public.papers p
      JOIN public.subjects sub ON sub.id = p.subject_id AND sub.school_id = p.school_id
      WHERE p.school_id = p_school_id AND p.examination_id = v_exam.id AND p.section_id = v_enrol.section_id
      ORDER BY sub.name, p.component_code
    LOOP
      SELECT * INTO v_mark FROM public.marks m
      WHERE m.school_id = p_school_id AND m.paper_id = v_paper.id AND m.enrolment_id = v_enrol.enrolment_id
      ORDER BY m.revision DESC LIMIT 1;
      IF NOT FOUND OR v_mark.outcome = 'missing' THEN RAISE EXCEPTION 'INCOMPLETE_MARKS' USING ERRCODE = '22023'; END IF;
      IF v_mark.outcome = 'scored' THEN
        v_w_sum := v_w_sum + v_paper.weight;
        v_wr_sum := v_wr_sum + (v_mark.score / v_paper.max_score) * v_paper.weight;
      ELSIF v_mark.outcome = 'absent' AND v_absent_zero THEN
        v_w_sum := v_w_sum + v_paper.weight;
      END IF;
      v_comp_json := v_comp_json || jsonb_build_array(jsonb_build_object(
        'paperId', v_paper.id, 'subjectName', v_paper.subject_name, 'componentCode', v_paper.component_code,
        'componentType', v_paper.component_type, 'maxScore', v_paper.max_score, 'weight', v_paper.weight,
        'outcome', v_mark.outcome, 'score', v_mark.score, 'revision', v_mark.revision
      ));
    END LOOP;
    IF v_w_sum <= 0 THEN RAISE EXCEPTION 'ZERO_ACTIVE_WEIGHT' USING ERRCODE = '22023'; END IF;
    v_pct := round(((v_wr_sum / v_w_sum) * 100)::numeric, COALESCE((v_gv.rules->>'roundingDecimals')::integer, 2));
    v_grade := NULL;
    FOR v_band IN SELECT value FROM jsonb_array_elements(COALESCE(v_gv.rules->'gradeBands', '[]'::jsonb)) ORDER BY (value->>'minPercent')::numeric DESC LOOP
      IF v_pct >= (v_band->>'minPercent')::numeric THEN v_grade := v_band->>'grade'; EXIT; END IF;
    END LOOP;
    v_snap := jsonb_build_object(
      'examinationName', v_exam.name, 'studentName', v_enrol.full_name, 'admissionNo', v_enrol.admission_no,
      'className', v_enrol.class_name, 'sectionName', v_enrol.section_name, 'rollNo', v_enrol.roll_no,
      'percentage', v_pct, 'grade', v_grade, 'components', v_comp_json, 'revision', 1, 'issuedAt', now()
    );
    INSERT INTO public.report_snapshots (
      school_id, examination_id, enrolment_id, revision, state, snapshot,
      school_snapshot, policy_snapshot, approved_by, approved_at, released_by, released_at, is_current
    ) VALUES (
      p_school_id, v_exam.id, v_enrol.enrolment_id, 1, 'released', v_snap,
      COALESCE(v_school, '{}'::jsonb), v_gv.rules, v_actor, now(), v_actor, now(), true
    ) RETURNING id INTO v_rs_id;
    v_count := v_count + 1;
    v_ev_id := app_private.deterministic_uuid('res.rel:' || v_rs_id::text);
    IF v_enrol.profile_id IS NOT NULL THEN
      INSERT INTO public.inbox_messages (
        school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category,
        event_key, title, body, action_link
      ) VALUES (
        p_school_id, v_ev_id, v_enrol.profile_id, v_enrol.student_id, 'student', 'academic', 'service',
        'results.released', 'Report card published — ' || v_exam.name, 'Your term report card is now available.', '/student/results'
      );
    END IF;
    FOR v_g IN
      SELECT g.profile_id FROM public.guardian_student_links gsl
      JOIN public.guardians g ON g.id = gsl.guardian_id AND g.school_id = gsl.school_id
      WHERE gsl.school_id = p_school_id AND gsl.student_id = v_enrol.student_id
        AND gsl.revoked_at IS NULL AND 'academic' = ANY(gsl.scopes) AND g.profile_id IS NOT NULL
    LOOP
      INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, student_id, required_scope, channel, template_key, payload, status, pre_activation)
      VALUES (p_school_id, v_ev_id, v_g.profile_id, v_enrol.student_id, 'academic', 'in_app', 'results.released', jsonb_build_object('reportId', v_rs_id, 'studentId', v_enrol.student_id), 'delivered', true)
      ON CONFLICT DO NOTHING;
      IF FOUND THEN
        INSERT INTO public.inbox_messages (
          school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category,
          event_key, title, body, action_link
        ) VALUES (
          p_school_id, v_ev_id, v_g.profile_id, v_enrol.student_id, 'student', 'academic', 'service',
          'results.released', 'Report published for ' || v_enrol.full_name, v_exam.name || ' report card is ready to view.', '/parent?tab=academics&child=' || v_enrol.student_id::text
        );
      END IF;
    END LOOP;
  END LOOP;

  UPDATE public.examinations SET state = 'published', published_at = now(), version = version + 1, updated_at = now() WHERE id = v_exam.id;
  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'academics.exam.published', 'examination', v_exam.id::text, 'Reports published', jsonb_build_object('releasedCount', v_count));
  RETURN jsonb_build_object('replayed', false, 'examinationId', v_exam.id, 'releasedCount', v_count);
END;
$$;
REVOKE ALL ON FUNCTION public.academics_publish_exam_reports(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_publish_exam_reports(uuid, uuid) TO authenticated;

-- Update existing 000022 Phase 5 attendance/exam inbox inserts to carry explicit student_id + required_scope + event_id!
CREATE OR REPLACE FUNCTION public.academics_finalise_attendance(
  p_school_id uuid,
  p_session_id uuid,
  p_expected_version integer,
  p_entries jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := app_private.current_profile_id();
  v_sess public.attendance_sessions%ROWTYPE;
  v_entry jsonb;
  v_enrol_id uuid;
  v_status text;
  v_reason text;
  v_req_count integer;
  v_marked_count integer := 0;
  v_student_id uuid;
  v_student_name text;
  v_g RECORD;
  v_event_id uuid;
  v_alerts integer := 0;
BEGIN
  IF v_actor IS NULL OR NOT app_private.session_not_revoked() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_sess FROM public.attendance_sessions
  WHERE id = p_session_id AND school_id = p_school_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  IF NOT (
    app_private.has_capability(p_school_id, 'attendance.correct')
    OR (app_private.has_capability(p_school_id, 'attendance.finalise')
        AND app_private.is_teacher_for_section_date(p_school_id, v_sess.section_id, v_sess.session_date, v_sess.subject_id))
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF v_sess.state IN ('finalised', 'corrected') THEN
    SELECT count(*) INTO v_marked_count FROM public.attendance_entries
    WHERE school_id = p_school_id AND session_id = v_sess.id;
    RETURN jsonb_build_object('replayed', true, 'sessionId', v_sess.id, 'state', v_sess.state, 'markedCount', v_marked_count, 'alertsQueued', 0);
  END IF;

  IF v_sess.is_cancelled THEN RAISE EXCEPTION 'SESSION_CANCELLED' USING ERRCODE = '22023'; END IF;
  IF p_expected_version IS NOT NULL AND v_sess.version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_VERSION' USING ERRCODE = '40001';
  END IF;

  SELECT count(*) INTO v_req_count FROM public.enrolments e
  WHERE e.school_id = p_school_id AND e.section_id = v_sess.section_id
    AND e.status IN ('active', 'promoted')
    AND e.effective_from <= v_sess.session_date
    AND (e.effective_to IS NULL OR e.effective_to >= v_sess.session_date);

  IF p_entries IS NULL OR jsonb_array_length(p_entries) < v_req_count THEN
    RAISE EXCEPTION 'INCOMPLETE_REGISTER' USING ERRCODE = '22023';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries) LOOP
    v_enrol_id := (v_entry->>'enrolmentId')::uuid;
    v_status := v_entry->>'status';
    v_reason := NULLIF(trim(COALESCE(v_entry->>'reason', '')), '');
    IF v_status NOT IN ('present', 'absent', 'late', 'leave') THEN
      RAISE EXCEPTION 'INVALID_ATTENDANCE_STATUS' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.attendance_entries (school_id, session_id, enrolment_id, status, marked_by, reason)
    VALUES (p_school_id, v_sess.id, v_enrol_id, v_status, v_actor, v_reason)
    ON CONFLICT (school_id, session_id, enrolment_id) DO UPDATE
      SET status = EXCLUDED.status, marked_by = v_actor, reason = EXCLUDED.reason, version = public.attendance_entries.version + 1, updated_at = now();
    v_marked_count := v_marked_count + 1;

    IF v_status = 'absent' THEN
      SELECT e.student_id, s.full_name INTO v_student_id, v_student_name
      FROM public.enrolments e JOIN public.students s ON s.id = e.student_id AND s.school_id = e.school_id
      WHERE e.id = v_enrol_id AND e.school_id = p_school_id;

      v_event_id := app_private.deterministic_uuid('att.absent:' || v_sess.id::text || ':' || v_enrol_id::text);
      FOR v_g IN
        SELECT g.profile_id
        FROM public.guardian_student_links gsl
        JOIN public.guardians g ON g.id = gsl.guardian_id AND g.school_id = gsl.school_id
        WHERE gsl.school_id = p_school_id AND gsl.student_id = v_student_id
          AND gsl.revoked_at IS NULL
          AND gsl.starts_at <= v_sess.session_date
          AND (gsl.ends_at IS NULL OR gsl.ends_at >= v_sess.session_date)
          AND 'academic' = ANY(gsl.scopes)
          AND g.profile_id IS NOT NULL
      LOOP
        INSERT INTO public.notification_outbox (school_id, event_id, recipient_id, student_id, required_scope, channel, template_key, payload, status, pre_activation)
        VALUES (
          p_school_id, v_event_id, v_g.profile_id, v_student_id, 'academic', 'in_app', 'attendance.absent',
          jsonb_build_object('studentId', v_student_id, 'sessionId', v_sess.id, 'sessionDate', v_sess.session_date),
          'delivered', true
        ) ON CONFLICT DO NOTHING;

        IF FOUND THEN
          INSERT INTO public.inbox_messages (
            school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category,
            event_key, title, body, action_link
          ) VALUES (
            p_school_id, v_event_id, v_g.profile_id, v_student_id, 'student', 'academic', 'service',
            'attendance.absent',
            'Absence recorded for ' || COALESCE(v_student_name, 'your child'),
            'Marked absent on ' || v_sess.session_date::text || '. Open Academics to view details or request a correction.',
            '/parent?tab=academics&child=' || v_student_id::text
          );
          v_alerts := v_alerts + 1;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  UPDATE public.attendance_sessions
  SET state = 'finalised', finalised_by = v_actor, finalised_at = now(), version = version + 1, updated_at = now()
  WHERE id = v_sess.id;

  INSERT INTO app_private.audit_events (school_id, actor_profile_id, action, entity_type, entity_id, reason, redacted_diff)
  VALUES (p_school_id, v_actor, 'academics.attendance.finalised', 'attendance_session', v_sess.id::text, 'Register finalised', jsonb_build_object('markedCount', v_marked_count, 'alertsQueued', v_alerts));

  RETURN jsonb_build_object('replayed', false, 'sessionId', v_sess.id, 'state', 'finalised', 'markedCount', v_marked_count, 'alertsQueued', v_alerts, 'version', v_sess.version + 1);
END;
$$;
REVOKE ALL ON FUNCTION public.academics_finalise_attendance(uuid, uuid, integer, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.academics_finalise_attendance(uuid, uuid, integer, jsonb) TO authenticated;
