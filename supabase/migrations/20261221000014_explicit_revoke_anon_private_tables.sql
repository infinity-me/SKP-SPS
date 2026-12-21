-- 20261221000014_explicit_revoke_anon_private_tables.sql
-- SKP School OS 2.0 — Explicit Least-Privilege Lock for `anon` Across All Postgres Images
-- Caught by Isolated Supabase Integration Tests CI run 50742777415:
-- Supabase CLI local Docker image grants default SELECT to `anon` on tables in `public`,
-- whereas newer hosted Postgres 17.12 does not. Explicitly revokes ALL privileges from `anon`
-- across every table in `public`, then re-grants SELECT strictly on the 8 public projections.
-- Also sets default privileges so future migrations never leak `anon` access.
-- Zero data rows inserted or modified.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

GRANT SELECT ON TABLE
  public.school_settings_public,
  public.notices,
  public.calendar_events,
  public.fee_plans,
  public.fee_plan_items,
  public.pages,
  public.page_revisions,
  public.bot_answers
TO anon;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
