-- SKP School OS 2.0 — Optional Hosted SQL Editor Completion Block for Phase 6
-- Run ONCE in Supabase Dashboard -> SQL Editor on project `skpsps` (pbabwsihoffmlujgykdp).
-- Why separate: all additive Phase 6 schema, tables, RBAC (22/72/183), 5 FK indexes,
-- RPCs, RLS enablement, and append-only grants are ALREADY applied via MCP (33 migrations).
-- The remote MCP proxy timed out on statements containing `DROP`, so these exact
-- CI-verified replacements (already passing replay, upgrade, and RLS suites on d59d4d8)
-- are provided here cleanly for owner execution.

-- 1. Drop 18 proven byte-for-byte duplicate B-tree indexes (000023)
DROP INDEX IF EXISTS public.idx_gv_approved_by;
DROP INDEX IF EXISTS public.idx_journal_lines_entry;
DROP INDEX IF EXISTS public.idx_papers_sec;
DROP INDEX IF EXISTS public.idx_papers_sub;
DROP INDEX IF EXISTS public.idx_payment_alloc_invoice;
DROP INDEX IF EXISTS public.idx_payment_alloc_payment;
DROP INDEX IF EXISTS public.idx_claims_reviewed_by;
DROP INDEX IF EXISTS public.idx_claims_instruction;
DROP INDEX IF EXISTS public.idx_claims_matched_credit;
DROP INDEX IF EXISTS public.idx_pay_dest_approved_by;
DROP INDEX IF EXISTS public.idx_pay_dest_created_by;
DROP INDEX IF EXISTS public.idx_pay_dest_branch;
DROP INDEX IF EXISTS public.idx_pay_instr_debtor;
DROP INDEX IF EXISTS public.idx_pay_instr_dest;
DROP INDEX IF EXISTS public.idx_payments_debtor;
DROP INDEX IF EXISTS public.idx_refunds_payment;
DROP INDEX IF EXISTS public.idx_rs_enrol;
DROP INDEX IF EXISTS public.idx_reversals_payment;

-- 2. Consolidate 2 multiple_permissive_policies on pages / page_revisions (000023)
DROP POLICY IF EXISTS "pages_select_published" ON public.pages;
CREATE POLICY "pages_select_published" ON public.pages
  FOR SELECT TO anon
  USING (published_revision_id IS NOT NULL);

DROP POLICY IF EXISTS "page_revisions_select_cms_editors" ON public.page_revisions;
DROP POLICY IF EXISTS "page_revisions_select_auth" ON public.page_revisions;
CREATE POLICY "page_revisions_select_auth" ON public.page_revisions
  FOR SELECT TO authenticated
  USING (
    ((status = 'published'::text)
      AND ((publish_at IS NULL) OR (publish_at <= now()))
      AND ((expire_at IS NULL) OR (expire_at > now())))
    OR app_private.has_capability(school_id, 'cms.edit'::text)
    OR app_private.has_capability(school_id, 'cms.review'::text)
    OR app_private.has_capability(school_id, 'cms.publish'::text)
  );

-- 3. Upgrade status CHECK constraints for editorial workflow & outbox lifecycle (000024)
ALTER TABLE public.bot_answers DROP CONSTRAINT IF EXISTS bot_answers_status_check;
ALTER TABLE public.bot_answers ADD CONSTRAINT bot_answers_status_check
  CHECK (status IN ('draft', 'in_review', 'approved', 'rejected', 'withdrawn', 'superseded', 'archived'));

ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_status_check;
ALTER TABLE public.notification_outbox ADD CONSTRAINT notification_outbox_status_check
  CHECK (status IN (
    'queued', 'leased', 'sent', 'accepted', 'delivered',
    'retryable_failure', 'unconfirmed_outcome', 'permanent_failure',
    'bounced', 'suppressed', 'manual_required', 'cancelled', 'dead_letter'
  ));

-- 4. Tighten direct-DB RLS policies on inbox_messages & bot_answers (000024)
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
