-- 20261221000012_revoke_excess_default_privileges.sql
-- SKP School OS 2.0 — Phase P1.6 Defense-in-Depth Privilege Audit Fix:
-- Supabase Postgres 17 default privileges left TRUNCATE, TRIGGER, and REFERENCES
-- granted to `anon` and `authenticated` on tables in `public`.
-- Revokes those unnecessary privileges on all existing and future tables in `public`
-- without altering intentional SELECT/INSERT/UPDATE RLS-guarded grants.
-- Zero data rows inserted or modified.

REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;
