-- 20261231000023_phase6_index_and_policy_hygiene.sql
-- SKP School OS 2.0 — Phase 6 Advisor Hygiene (Separate from workflow schema changes)
-- 1. Removes ONLY proven byte-for-byte duplicate B-tree indexes (18 pairs verified against pg_indexes).
--    Rollback: each DROP includes its exact recreating DDL comment below.
-- 2. Adds 5 single-column leading FK indexes for cross-school profile FK lookups/cascades.
-- 3. Consolidates the 2 multiple_permissive_policies warnings on `pages` and `page_revisions`
--    with 100% identical effective access for anon and authenticated actors.
--
-- Lock note: All tables on staging are small/empty; on large production tables use CONCURRENTLY outside tx.

-- ─── 1. Drop 18 Proven-Identical Duplicate Indexes ──────────────────────────
DROP INDEX IF EXISTS public.idx_gv_approved_by;              -- duplicate of idx_grading_versions_approved_by
-- Rollback: CREATE INDEX idx_gv_approved_by ON public.grading_versions USING btree (approved_by) WHERE (approved_by IS NOT NULL);

DROP INDEX IF EXISTS public.idx_journal_lines_entry;         -- duplicate of idx_journal_lines_school_entry
-- Rollback: CREATE INDEX idx_journal_lines_entry ON public.journal_lines USING btree (school_id, journal_entry_id);

DROP INDEX IF EXISTS public.idx_papers_sec;                  -- duplicate of idx_papers_school_section
-- Rollback: CREATE INDEX idx_papers_sec ON public.papers USING btree (school_id, section_id);

DROP INDEX IF EXISTS public.idx_papers_sub;                  -- duplicate of idx_papers_school_subject
-- Rollback: CREATE INDEX idx_papers_sub ON public.papers USING btree (school_id, subject_id);

DROP INDEX IF EXISTS public.idx_payment_alloc_invoice;       -- duplicate of idx_payment_allocations_school_invoice
-- Rollback: CREATE INDEX idx_payment_alloc_invoice ON public.payment_allocations USING btree (school_id, invoice_id);

DROP INDEX IF EXISTS public.idx_payment_alloc_payment;       -- duplicate of idx_payment_allocations_school_payment
-- Rollback: CREATE INDEX idx_payment_alloc_payment ON public.payment_allocations USING btree (school_id, payment_id);

DROP INDEX IF EXISTS public.idx_claims_reviewed_by;          -- duplicate of idx_payment_claims_reviewed_by
-- Rollback: CREATE INDEX idx_claims_reviewed_by ON public.payment_claims USING btree (reviewed_by) WHERE (reviewed_by IS NOT NULL);

DROP INDEX IF EXISTS public.idx_claims_instruction;          -- duplicate of idx_payment_claims_school_instruction
-- Rollback: CREATE INDEX idx_claims_instruction ON public.payment_claims USING btree (school_id, instruction_id);

DROP INDEX IF EXISTS public.idx_claims_matched_credit;       -- duplicate of idx_payment_claims_school_credit
-- Rollback: CREATE INDEX idx_claims_matched_credit ON public.payment_claims USING btree (school_id, matched_credit_id) WHERE (matched_credit_id IS NOT NULL);

DROP INDEX IF EXISTS public.idx_pay_dest_approved_by;        -- duplicate of idx_payment_destinations_approved_by
-- Rollback: CREATE INDEX idx_pay_dest_approved_by ON public.payment_destinations USING btree (approved_by) WHERE (approved_by IS NOT NULL);

DROP INDEX IF EXISTS public.idx_pay_dest_created_by;         -- duplicate of idx_payment_destinations_created_by
-- Rollback: CREATE INDEX idx_pay_dest_created_by ON public.payment_destinations USING btree (created_by);

DROP INDEX IF EXISTS public.idx_pay_dest_branch;             -- duplicate of idx_payment_destinations_school_branch
-- Rollback: CREATE INDEX idx_pay_dest_branch ON public.payment_destinations USING btree (school_id, branch_id) WHERE (branch_id IS NOT NULL);

DROP INDEX IF EXISTS public.idx_pay_instr_debtor;            -- duplicate of idx_payment_instructions_school_debtor
-- Rollback: CREATE INDEX idx_pay_instr_debtor ON public.payment_instructions USING btree (school_id, debtor_id);

DROP INDEX IF EXISTS public.idx_pay_instr_dest;              -- duplicate of idx_payment_instructions_school_dest
-- Rollback: CREATE INDEX idx_pay_instr_dest ON public.payment_instructions USING btree (school_id, destination_id);

DROP INDEX IF EXISTS public.idx_payments_debtor;             -- duplicate of idx_payments_school_debtor
-- Rollback: CREATE INDEX idx_payments_debtor ON public.payments USING btree (school_id, debtor_id);

DROP INDEX IF EXISTS public.idx_refunds_payment;             -- duplicate of idx_refunds_school_payment
-- Rollback: CREATE INDEX idx_refunds_payment ON public.refunds USING btree (school_id, payment_id);

DROP INDEX IF EXISTS public.idx_rs_enrol;                    -- duplicate of idx_report_snapshots_school_enrolment
-- Rollback: CREATE INDEX idx_rs_enrol ON public.report_snapshots USING btree (school_id, enrolment_id);

DROP INDEX IF EXISTS public.idx_reversals_payment;           -- duplicate of idx_reversals_school_payment
-- Rollback: CREATE INDEX idx_reversals_payment ON public.reversals USING btree (school_id, payment_id);

-- ─── 2. Add 5 Leading-Column FK Indexes (Profile Lookups & Referential Checks) ─
CREATE INDEX IF NOT EXISTS idx_fc_opened_by_profile ON public.family_cases (opened_by);
CREATE INDEX IF NOT EXISTS idx_sub_substitute_profile ON public.substitutions (substitute_profile_id);
CREATE INDEX IF NOT EXISTS idx_ta_teacher_profile ON public.teacher_availability (teacher_profile_id);
CREATE INDEX IF NOT EXISTS idx_tlr_teacher_profile ON public.teacher_leave_requests (teacher_profile_id);
CREATE INDEX IF NOT EXISTS idx_tte_teacher_profile ON public.timetable_entries (teacher_profile_id);

-- ─── 3. Consolidate Duplicate Permissive SELECT Policies (`pages`, `page_revisions`) ─
-- Preserves exact anon and authenticated access without overlapping permissive rules.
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
