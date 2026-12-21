-- 20261220000010_delegations_delegate_fk_index.sql
-- SKP School OS 2.0 — Phase P1.5:
-- Adds single-column covering index for public.delegations.delegate_profile_id FK
-- (the existing composite index idx_delegations_delegate_active leads with school_id).
-- Brings Supabase advisor unindexed_foreign_keys to 0.
-- Zero data rows inserted or modified.

CREATE INDEX IF NOT EXISTS idx_delegations_delegate_profile
  ON public.delegations (delegate_profile_id);
