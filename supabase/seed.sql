-- supabase/seed.sql
-- Synthetic fixtures ONLY — NEVER commit real student records or credentials!
-- Intended solely for disposable local/staging databases.

INSERT INTO public.schools (id, slug, name, timezone)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'synthetic-school-a', 'Synthetic School A (Test)', 'Asia/Kolkata'),
  ('00000000-0000-0000-0000-000000000002', 'synthetic-school-b', 'Synthetic School B (Isolation Test)', 'Asia/Kolkata')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.roles (code, name, description)
VALUES
  ('student', 'Student', 'Self-service own published records'),
  ('guardian', 'Guardian', 'Scoped child access via verified links'),
  ('teacher', 'Teacher', 'Assigned classes, attendance, homework & marks draft'),
  ('admissions', 'Admissions Officer', 'Enquiries, review and enrolment conversion'),
  ('cashier', 'Cashier', 'Counter receipts and claim review'),
  ('accountant', 'Accountant', 'Reconciliation, close and bank credits'),
  ('principal', 'Principal', 'Aggregates, approvals and publications'),
  ('cms_editor', 'CMS Editor', 'Draft public website content'),
  ('cms_publisher', 'CMS Publisher', 'Approve and publish CMS content'),
  ('hr', 'HR Officer', 'Faculty recruitment and employee records'),
  ('it_admin', 'IT Admin', 'Account lifecycle without routine private data access')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, description)
VALUES
  ('records.read_all', 'Read registry records within school scope'),
  ('records.write_registry', 'Enrol, correct, promote and migrate records'),
  ('attendance.finalise', 'Finalise assigned attendance registers'),
  ('marks.publish', 'Lock and publish exam snapshots'),
  ('admission.review', 'Review admission applications and seat quotas'),
  ('finance.claim.review', 'Review submitted bank transfer claims and bank credits'),
  ('finance.destination.approve', 'Independently approve payment destination changes'),
  ('cms.publish', 'Review and publish public pages and approved bot answers'),
  ('permissions.grant', 'Manage scoped memberships and invitations')
ON CONFLICT (code) DO NOTHING;
