-- 20261220000007_role_table_grants.sql
-- SKP School OS 2.0 — Phase P1.4: Explicit Least-Privilege Table Grants for Postgres 17 / Supabase
-- Every granted table already enforces default-deny RLS policies.
-- Zero anon access is granted to private/member tables (schools, students, guardians, finance, profiles, etc.).

-- ─── 1. Public-projection read-only grants (RLS restricts to published/approved rows!) ─
GRANT SELECT ON TABLE
  public.school_settings_public,
  public.notices,
  public.calendar_events,
  public.fee_plans,
  public.fee_plan_items,
  public.pages,
  public.page_revisions,
  public.bot_answers
TO anon, authenticated;

-- ─── 2. Authenticated-only read grants (RLS strictly enforces school/self/guardian/capability!) ─
GRANT SELECT ON TABLE
  public.schools,
  public.branches,
  public.academic_years,
  public.terms,
  public.classes,
  public.sections,
  public.subjects,
  public.profiles,
  public.roles,
  public.permissions,
  public.role_permissions,
  public.memberships,
  public.invitations,
  public.students,
  public.guardians,
  public.guardian_student_links,
  public.enrolments,
  public.applications,
  public.migration_batches,
  public.migration_staging_rows,
  public.payment_destinations,
  public.invoices,
  public.bank_credits,
  public.payment_claims,
  public.payments,
  public.receipts,
  public.journal_entries,
  public.journal_lines,
  public.report_snapshots,
  public.inbox_messages
TO authenticated;

-- ─── 3. Narrow column-level self-service UPDATE grants (RLS + trigger enforce ownership & immutability) ─
GRANT UPDATE (display_name, locale) ON TABLE public.profiles TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.inbox_messages TO authenticated;

-- Ensure anon remains explicitly denied on private tables
REVOKE ALL ON TABLE
  public.schools,
  public.profiles,
  public.memberships,
  public.students,
  public.guardians,
  public.guardian_student_links,
  public.invoices,
  public.payments,
  public.payment_claims,
  public.bank_credits,
  public.receipts
FROM anon;
