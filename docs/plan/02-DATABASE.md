# 02 · Database blueprint

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [01-ARCHITECTURE](01-ARCHITECTURE.md) · [03-SECURITY](03-SECURITY.md) · [09-FAMILY-ACCESS](09-FAMILY-ACCESS.md) · [13-FINANCE](13-FINANCE.md) · [17-MIGRATION](17-MIGRATION.md) · [19-TESTING](19-TESTING.md)

## Relational conventions

The following is a target contract, not SQL to paste into a live database. Generate reviewed SQL in small migrations. Unless stated otherwise use uuid PK, school_id, created_at, updated_at and version for mutable rows. Use composite foreign keys including school_id for school-owned references. Keep school and branch scopes distinct. Auth identities can span memberships. Index foreign keys and policy lookup columns. Use restricted deletion for posted and historical records.

| Relation | Required fields beyond defaults | Constraint or index |
|---|---|---|
| profiles | auth_user_id, display_name, locale, status | Unique Auth identity. No password field. |
| memberships | profile_id, role_id, branch_id, valid_from, valid_to, status | Prevent duplicate active grants per scope including null branch. |
| students | admission_no, name, dob, profile_id optional, status | Unique school admission number. Optional login distinct from record. |
| guardian_student_links | guardian_id, student_id, scopes, starts_at, ends_at, revoked_at, verified_by | No overlapping identical grant. Index active lookups both ways. |
| enrolments | student_id, year_id, section_id, roll_no, effective_from, effective_to | No overlapping active placement. Roll unique within active section/session. |
| attendance_entries | session_id, enrolment_id, status, marked_by | Unique pair, versioned correction history. |
| marks | paper_id, enrolment_id, score, outcome | Unique pair per revision. Reject invalid max, negative or absent-with-score. |
| invoices | debtor_id, billing_key, due_date, total_paise, state | Unique billing key per school. Derive balance from posted movements. |
| claims | instruction_id, original_ref, normalized_ref, amount_paise, submitted_by, status | Positive amount. Index normalized reference for review. |
| bank_credits | account_id, source_key, settled_at, amount_paise | Unique account and source key across imports. |
| payments | credit_id optional, mode, amount_paise, posted_at, actor_id | Unique non-null credit. Cash has separate counter sequence. |
| receipts | payment_id, series, serial, snapshot, issued_at | Unique payment and series/serial per school. |
| outbox | event_id, recipient_id, channel, template_version, status, next_attempt_at, lease_until | Unique delivery tuple. Index ready work. |

Use an auditable debtor account linked to a verified application or student to support pre-enrolment charges. Model allocations and reversals explicitly. Enforce cross-row sums inside a locked transaction. Store scoped object keys instead of permanent signed URLs. Never expose internal audit or statement tables through public projections.

Migration sequence is school and identity → registry → permissions and storage → admissions → finance → academics → communications and remaining departmental schemas. Introduce outbox and audit before first live transaction. Test a clean replay, upgrade from previous snapshot, school mismatch, duplicate keys and concurrent posting.

## 7. Phase 2 • Data model and migration rehearsal

Use version-controlled SQL migrations as the final schema authority. Compare live schema metadata with Prisma declarations and migration history. Never run db push blindly. Use additive changes, backfill, validate, switch reads, then retire old columns after rollback window. Define FKs, scoped unique constraints, indexes, checks and archive rules. Use stable UUIDs with source-ID mapping. Create modules when their workflows are implemented.

| Domain | Core relations and invariants |
|---|---|
| School | schools, branches, academic_years, terms, classes, sections, subjects, offerings, rooms, periods, holidays. One active year per scope, no schedule conflicts. |
| Identity | profiles, memberships, roles, permissions, grants, invitations, devices, consent_records, audit_events. Reference Auth ID explicitly. |
| Registry | students, guardians, guardian_student_links, enrolments, assignments, documents, transfer_events. Permanent student ID, scoped admission number, historical class and roll. |
| Admission | enquiries, applications, reviews, seat_quotas, offers, waitlist, enrolment_links. Conversion once only. |
| Teaching | attendance_sessions, attendance_entries, leave_requests, timetable_versions, substitutions, lesson_plans, assignments, submissions, materials, quizzes. One entry per enrolment/session. |
| Assessment | examinations, papers, grading_versions, marks, reviews, publications, report_snapshots, correction_events. Bound scores, distinguish zero and absent. |
| Finance | fee_plans, instalments, invoices, invoice_lines, concessions, payment_destinations, claims, bank_credits, payments, allocations, receipts, reversals, refunds, journals, close_periods. No destructive edits to posted records. |
| Content | school_settings, pages, revisions, blocks, assets, notices, circulars, events, achievements, vacancies, products, orders. Draft and published states. |
| Messaging | templates, preferences, outbox, attempts, inbox, webhook_events, bot_intents, aliases, answers, conversations, handoffs. Unique event and delivery keys. |
| Operations | employees, leave, payroll_runs, books, copies, loans, vehicles, stops, trips, assets, stock_movements, suppliers, approvals, incidents, certificates. Add dedicated restricted tables for health and counselling. |
