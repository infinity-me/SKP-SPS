# Data Map — Legacy Sources to Supabase PostgreSQL Schema

## Current Persistence Sources

| Source | Models / Tables / Columns | Active? | Target Disposition |
| :--- | :--- | :---: | :--- |
| `backend/prisma/schema.prisma` (Neon Postgres) | **24 models** (6 committed SQL migrations + later `db push` models) | Yes | Export read-only, map via UUID crosswalk into Supabase SQL migrations |
| `database_schema.sql` | 8 early tables (incl. Razorpay `transactions`) | No | Archive outside runtime after P9 |
| `backend/data/*.json` | 7 early JSON files | No | Archive outside runtime after P9 |
| `VIDYAOne/` (`(LocalDB)\v11.0` / `VIDYACOMM` + `VIDYA_SESS_*`) | 19 exported active-student columns (missing full fee ledger & historical enrolments) | Desktop source | Read-only extraction via `export-vidyaone-students.ps1`, staged dry-run import |

## Prisma Model → Supabase Table Mapping

| Legacy Prisma Model | Target Supabase Table(s) | Migration Notes |
| :--- | :--- | :--- |
| `User` | `auth.users` + `public.profiles` + `public.memberships` | Never copy `User.password` hashes/JWTs/default passwords; link `auth_user_id` explicitly; never use `User.id` as `Student.id` |
| `Student` | `public.students` + `public.enrolments` | Separate permanent student identity from year/section placement; keep `admission_no` unique per `school_id` |
| *(new)* | `public.guardians` + `public.guardian_student_links` | Extracted father/mother/phone/email become **unverified candidates** until registrar verifies |
| `Teacher` | `public.employees` + `public.memberships` | Separate employee HR record from login role & teaching assignments |
| `Fee` | `public.invoices` + `public.invoice_lines` (+ staged evidence) | Convert rupees to **integer paise**; legacy `status = 'paid'` requires reconciliation against real books because mock `/api/fees/pay/:id` existed |
| `FeeStructure` | `public.fee_plans` + `public.fee_plan_items` | Versioned per academic year/class |
| *(new)* | `public.payment_destinations`, `payment_instructions`, `payment_claims`, `bank_credits`, `payments`, `payment_allocations`, `receipts`, `reversals`, `refunds`, `journal_entries`, `journal_lines`, `close_periods` | Manual bank transfer verification & double-entry ledger (zero payment gateway) |
| `Attendance` | `public.attendance_sessions` + `public.attendance_entries` | One entry per `(session_id, enrolment_id)`; draft → finalised → corrected revision |
| `Result` | `public.examinations`, `papers`, `grading_versions`, `marks`, `report_snapshots` | Preserve `marks` and `total` denominator; distinguish missing vs. absent vs. exempt |
| `Admission` | `public.enquiries` + `public.applications` + `public.seat_quotas` + `public.offers` | Convert once only with row lock; link pre-enrolment debtor account |
| `TeacherApplication` | `public.vacancies` + `public.job_applications` | Private resume objects; restricted HR access |
| `Circular` | `public.circulars` | Separate school rules from general circulars |
| `Notice` | `public.notices` | Expiry dates + locale + published state |
| `CalendarEvent` | `public.calendar_events` | Explicit `Asia/Kolkata` date semantics |
| `Photo`, `PhotoCategory` | `public.media_assets`, `public.photo_categories` | Consent flag + private vs. public bucket split |
| `Stationery`, `Order` | `public.store_products`, `public.store_orders`, `public.stock_movements` | Separate from tuition ledger; transactional stock reservation |
| `Page` | `public.pages`, `public.page_revisions` | Versioned block JSON schema (`hero`, `features`, `content`, `cta`) |
| `PopupSetting` | `public.campaigns` | Frequency cap + effective dates |
| `SiteContent`, `SystemSetting`, `AdmissionSetting` | `public.school_settings` + `public.site_content_entries` | Split public projection from private security/notification config |
| `BoardTopper` | `public.achievements` | Consented publication; no startup auto-seed or auto-delete |
| `BotRule`, `ChatbotSetting` | `public.bot_intents`, `public.bot_aliases`, `public.bot_answers`, `public.bot_conversations` | Editorial draft → approved; zero LLM prompt settings |
| *(new)* | `private.audit_events`, `private.idempotency_keys`, `public.inbox_messages`, `public.notification_templates`, `public.notification_outbox`, `public.notification_preferences`, `public.webhook_events` | Append-only audit & durable outbox |
| *(new)* | `public.migration_batches`, `public.migration_staging_rows` | Batch checksum, row hash, disjoint counts |

## VIDYAOne Active Student CSV Mapping

| CSV Column | Target Field | Transformation / Guard |
| :--- | :--- | :--- |
| `AdmissionNo` | `students.admission_no` | Preserve string & leading zeros; never auto-generate silent fake duplicates on conflict |
| `SrNo` | `students.external_refs.vidyaone_sr_no` | External traceability |
| `StudentName` | `students.full_name` | UTF-8, trim, preserve Hindi/Devanagari |
| `FatherName`, `MotherName` | Candidate guardian rows | Never activate login or link automatically |
| `DateOfBirth`, `AdmissionDate` | `date` (`YYYY-MM-DD`) | Date-only; quarantine ambiguous formats |
| `Gender` | `students.gender` (optional) | Controlled enum or null; verify school policy |
| `Mobile`, `Email` | Unverified contact candidates | Never use as unique student login identity or auto-merge key |
| `Address`, `City`, `State`, `Pincode` | `students.address_json` | Preserve raw source text in staging |
| `Category`, `Religion`, `AadharNo` | **Excluded by default** | Require explicit owner legal purpose/retention approval before ingesting |
| `ClassName`, `Section` | `enrolments` placement | Explicit mapping table; **no silent default to `Class I` / `A`** |

## Active Hosted Supabase Schema (`skpsps` — `pbabwsihoffmlujgykdp`, Postgres 17.12, `eu-west-1`)

- **Migrations applied (`000001`–`000012`):** `61/61` `public` tables + `2/2` `app_private` tables have RLS enabled (`0` security errors, `2` intentional `WARN` `0029` notices for `get_admin_audit_events` & `revoke_my_other_sessions`, `0` health issues, **`0` `unindexed_foreign_keys`**, **`excess_grants = 0`** after revoking `TRUNCATE`/`TRIGGER`/`REFERENCES`, `anon_select_tables = 8` public projections only, `anon_write_tables = 0`, `auth_delete_tables = 0`, `105` `unused_index` `INFO` expected on an empty DB).
- **Phase P1.6 additions (`000011` + `000012`):** `profiles.sessions_invalidated_at` (guarded against self-tampering), `app_private.session_not_revoked()`, `app_private.is_sensitive_action_allowed()`, `public.revoke_my_other_sessions()`, `app_private.audit_admin_table_change()` trigger on 10 admin config tables, `public.get_admin_audit_events()`, and AAL2-gated `INSERT`/`UPDATE` RLS policies (zero `DELETE` grants).
- **Generated TypeScript types:** `packages/database-types/src/index.ts` (`106,265` bytes, regenerated from live `skpsps` after `000011`).
- **Phase P1.4 public projection tables (`000006`):** `public.school_settings_public`, `public.notices`, `public.calendar_events`, `public.fee_plans`, `public.fee_plan_items` — **zero seed/demo rows inserted** (hosted DB strictly empty until owner-approved bootstrap/publish).
- **Phase 2 schema migration (`20261221000015_phase2_registry_and_migration.sql` — APPLIED to hosted `skpsps` as `20261221111155`):**
  - Additive columns on `students` (`sr_no`, `admission_date`, `admission_source`, `leaving_date`, `leaving_reason`, `previous_school`, `contacts_json`, `merged_into_student_id`), `guardians` (`relationship_hint`, `custody_restrictions`, `verified_by`, `verified_at`, `rejection_reason`), `guardian_student_links` (`revoked_by`, `revoke_reason`, `notes_private`), `enrolments` (`branch_id`, `class_id`, `exit_reason`, `source_enrolment_id` + integrity trigger checking class/section match & academic-year dates).
  - New tables: `student_documents`, `student_events` (append-only), `migration_mapping_versions`, `source_crosswalks` (unique per school/source/entity/session/id), `migration_merge_reviews` (maker-checker `proposed_by <> approved_by`).
  - Extended `migration_batches` & `migration_staging_rows` with mutually exclusive 8-label outcome invariant (`CREATE|LINK|UPDATE|UNCHANGED|DUPLICATE|CONFLICT|REJECT|EXCLUDED`).
  - RPCs: `public.registry_get_roster_as_of()` (`SECURITY INVOKER`), `public.registry_approve_student_merge()` (blocks self-approval & students w/ invoices).
  - Post-apply live verification (2026-12-21): `15/15` migrations, **`66/66`** public tables RLS ON (`0` off), `5/5` new Phase 2 tables RLS ON, `anon_select = 8`, `anon_write = 0`, `auth_delete = 0`, `p2_excess_grants = 0`, `0` health issues, `0` unindexed FKs, `2` minor `duplicate_index` warnings (`idx_mig_batches_created_by`/`idx_migration_batches_created_by`, `idx_students_branch`/`idx_students_school_branch` — queued for Phase 3 cleanup), `132` `unused_index` INFO (empty staging DB), `3` intentional `0029` `SECURITY DEFINER` RPC warnings, `1` Auth leaked-password-protection warning. Existing `223` bootstrap + G7 admin + `14` audit events intact; `students=0, enrolments=0, guardians=0, invoices=0, payments=0`.
  - Generated TypeScript types synced in `packages/database-types/src/index.ts` (`124,068` bytes, generated from live `pbabwsihoffmlujgykdp` after `000015`).
  - Full field-level lineage map & legacy parity matrix: [`docs/operations/phase2-field-mapping-and-parity.md`](../operations/phase2-field-mapping-and-parity.md).
- **Phase P1.5 tables & hardening (`000009` + `000010`):**
  - `public.school_settings_public` extended with nullable `short_name`, `domain`.
  - `public.school_settings_private` (operational config: timezone, currency, locale, `mfa_enforced_for_staff`, `strict_offline_mode`, `external_delivery_enabled`).
  - `public.notification_preferences` (school-wide + per-profile channel defaults; email/whatsapp/push `false`).
  - `public.feature_flags` (manual payments, zero external AI, no public signup, multi-school off, SMTP/WA off).
  - `public.teaching_assignments` (class/section/subject & substitute teacher scope with `valid_from`/`valid_to`).
  - `public.delegations` (expiry-bounded temporary permission delegation; `grantor <> delegate` check; covering index `idx_delegations_delegate_profile` added in `000010`).
  - `public.reversal_allocations` (invoice-scoped partial multi-invoice reversal integrity, wired into `app_private.post_verified_payment_claim()`).
  - `app_private.has_aal2()` & `app_private.is_assigned_teacher()` helpers; DB-level `MFA_AAL2_REQUIRED` enforcement for `authenticated` callers in `app_private.post_verified_payment_claim()`.
- **Generated TypeScript types:** `packages/database-types/src/index.ts` (`105,540` bytes, regenerated from live `skpsps` after `000009`).
- **Phase 3 schema migration (`20261221000016_phase3_website_cms_admissions.sql` — APPLIED to hosted `skpsps` as `20261221141551`):**
  - Fixed `school_settings_public.updated_at` / `version` bump via `app_private.touch_updated_at_and_version()` trigger (also on `notices`, `calendar_events`, `applications`, `seat_quotas`, `fee_plans`, plus `touch_updated_at` on `bot_answers`), and added separate `draft_payload`, `draft_updated_at`, `draft_updated_by` columns so drafts never overwrite live published copy.
  - Dropped 2 proven-identical duplicate indexes (`idx_mig_batches_created_by`, `idx_students_branch`).
  - Extended `pages` (+SEO fields, `is_system`, `guard_reserved_page_slug` trigger), `page_revisions` (+`previous_revision_id`, `review_note`), `seat_quotas` (+`held_seats`, `enrolled_seats`, capacity CHECK), `applications` (+`intake_id`, `assigned_reviewer_id`, notes, `payment_required_paise`, `payment_verified_at`, states `assessment`/`withdrawn`).
  - Created **19 new tables:** `cms_media_assets`, `cms_campaigns`, `publications`, `achievements`, `faculty_profiles`, `admission_intakes`, `application_events`, `application_documents`, `application_offers`, `application_access_tokens` (SHA-256 only, zero `anon`/`authenticated` policies), `enquiries`, `visit_slots`, `visit_bookings`, `alumni_registrations`, `job_vacancies`, `job_applications`, `store_products`, `store_orders`, `store_order_items`.
  - Created **6 `service_role`-only atomic `FOR UPDATE` RPCs:** `offer_application_seat`, `release_application_hold`, `convert_application_to_student` (blocks unpaid payable apps with `PAYMENT_VERIFICATION_PENDING`; idempotent retry; `admission_source = 'application'`), `book_visit_slot`, `reserve_store_order`, `cancel_store_order`.
  - Post-apply live verification (2026-12-21): **`16/16`** migrations, **`85/85`** public tables RLS ON (`0` off), `anon_write = 0`, `auth_delete = 0`, `dup_indexes_left = 0`, `0` security errors (`19` intentional `INFO` `rls_enabled_no_policy`, `3` intentional `WARN` `0029`, `1` `auth_leaked_password_protection` `WARN`), `1` `unindexed_foreign_keys` `INFO` (`store_orders_profile_id_fkey`), `2` `multiple_permissive_policies` `WARN` (`pages`/`page_revisions` authenticated `SELECT`), `168` `unused_index` `INFO`. Existing `223` bootstrap + G7 admin (`mfa_verified=1`) + owner's published profile, `1` academic year, `2` classes, `18` audit events intact; `students=0, invoices=0, payments=0`.
  - Regenerated TypeScript types synced in `packages/database-types/src/index.ts` (`168,779` bytes, `+1521 / -25`).
- **Generated TypeScript types:** `packages/database-types/src/index.ts` (`238,269` bytes, regenerated from live `pbabwsihoffmlujgykdp` after `000019`; `npx next typegen && npx tsc --noEmit` exit `0`).
- **Hosted `service_role` table grants migration (`20261231000020_grant_service_role_table_privileges.sql` — APPLIED to hosted `skpsps` as `migration_count=24`):**
  - Root cause found by owner's private AAL2 `/api/v1/admin/server-status` check (`serverKeyConfigured: true`, `keySlot: "secret_key"`, **`serverDbReachable: false`**, `privateStorageReachable: true`): on hosted Postgres `17.12`, `postgres`'s default ACL was `service_role=Dxtm/postgres` (missing `SELECT/INSERT/UPDATE/DELETE` on all 101 `public` tables and both `app_private` tables).
  - Grants `SELECT, INSERT, UPDATE, DELETE` (without `TRUNCATE/TRIGGER/REFERENCES`) on `public` tables and fixes `ALTER DEFAULT PRIVILEGES IN SCHEMA public` for `service_role`; revokes `UPDATE/DELETE` on 10 append-only ledger/event tables + `app_private.audit_events` and revokes `DELETE` on 23 protected financial/history tables. `finance_*` RPCs remain strictly `authenticated`-only (`finance_rpcs_sr_exec=0`); `anon_write_tables=0`.
- **Phase 4 finance corrections migration (`20261230000019_phase4_corrections_and_hardening.sql` — APPLIED to hosted `skpsps` in 3 forward entries: `20261228182043` `phase4_c1_c2_schema_and_period_summary`, `20261228182119` `phase4_c1_close_vendor_and_deposit_rpcs`, `20261228182233` `phase4_c2_billing_guards_and_rls_hardening`):**
  - **4 new tables:** `opening_balances`, `cash_bank_deposits`, `close_period_revisions`, `billing_batch_items` (all RLS ON, zero `anon` privileges, zero `authenticated` write grants).
  - **Extended tables & triggers:** `close_periods` (`UNIQUE (school_id, id)` `close_periods_school_id_id_key`, cash/bank split columns, `revision_no`), `fee_plans` (`review_reason`, `reviewed_by`, `reviewed_at`, `approved_at`), `fee_plan_items` (`occurrence_code`, `billing_months`, `effective_from`/`until`), `invoice_lines` (`occurrence_key`, unique `uq_invoice_lines_student_occurrence`), `invoice_adjustments` (`credit_note_excess_paise` wired into `app_private.debtor_available_credit_paise()`), `trg_receipts_freeze_school`, `trg_payments_open_period`, `trg_je_open_period`.
  - **9 new `authenticated`-only `SECURITY DEFINER` RPCs (`search_path = ''`, revoked from `PUBLIC`/`anon`/`service_role`):** `finance_period_summary`, `finance_close_period_v2`, `finance_reopen_period_v2`, `finance_record_vendor_payment`, `finance_verify_cash_deposit`, `finance_issue_single_invoice`, `finance_apply_invoice_adjustment`, `finance_approve_opening_balance`, `finance_decide_fee_plan`. Legacy `finance_close_or_reopen_period` revoked from all roles.
  - **Post-apply hosted verification (2026-12-28):** `23` migration entries, **`101/101`** public tables RLS ON (`0` off), `0` `anon` privileges on 27 private finance tables (`SELECT` strictly on published `fee_plans`/`fee_plan_items` within IST effective window), `0` `authenticated` write grants on 4 new tables, `9/9` new RPCs `authenticated`-only (`new_rpcs_anon_exec=0`), `legacy_close_exec_grants=0`, **`0` unindexed FKs** on new tables, `0` Perf/Sec advisor errors (`2` Perf WARN, `3` Sec WARN — intentional `SECURITY DEFINER` RPCs + `get_open_admission_intakes` + `auth_leaked_password_protection`), `students=0, invoices=0, payments=0, destinations=0, claims=0, opening_balances=0, cash_bank_deposits=0, close_period_revisions=0, billing_batch_items=0, auth_users=1, audit_events=18`.
- **Phase 4 finance migration (`20261229000018_phase4_finance_complete.sql` — APPLIED to hosted `skpsps` in 3 forward entries: `20261228170504` `phase4_finance_schema`, `20261228170800` `phase4_finance_posting_rpcs`, `20261228171058` `phase4_finance_rls_and_ops_rpcs`):**
  - **12 new tables:** `billing_batches`, `invoice_adjustments`, `payment_proof_intents`, `statement_batches`, `statement_rows`, `cash_sessions`, `cash_handovers`, `cheque_instruments`, `debtor_credit_usages`, `expense_vouchers`, `vendor_payments`, `budgets`.
  - **Extended tables & integrity:** `payment_destinations` (`excl_pay_dest_approved_window`, `receiving_account_key`), `receipts` (`UNIQUE (school_id, id)` `receipts_school_id_id_key` for composite FK), `close_periods` (`status`, `branch_id`, `reopened_by`, `snapshot`), expanded `journal_entries.source_type` CHECK.
  - **8 `authenticated`-only `SECURITY DEFINER` RPCs (pinned `search_path = ''`, revoked from `PUBLIC`/`anon`/`service_role`):** `finance_post_verified_claim`, `finance_record_counter_cash`, `finance_approve_reversal`, `finance_advance_refund`, `finance_close_or_reopen_period`, `finance_decide_destination`, `finance_clear_or_bounce_cheque`, `finance_apply_unapplied_credit`; plus `service_role`-only `applicant_ensure_admission_invoice`.
  - **Post-apply hosted verification (2026-12-28):** `20` migration entries, **`97/97`** public tables RLS ON (`0` off), `0` `anon` privileges on all 29 finance tables, `0` `authenticated` write grants on all 29 finance tables, `8/8` RPCs executable by `authenticated` only (`rpc_bad_grants = 0`), **`0` `unindexed_foreign_keys`**, `12` intentional `rls_enabled_no_policy` INFO, `1` `anon_security_definer_function_executable` WARN (`get_open_admission_intakes`), `12` guarded `authenticated_security_definer_function_executable` WARN, `1` `auth_leaked_password_protection` WARN, `14` `duplicate_index` WARN, `2` `multiple_permissive_policies` WARN (`pages`/`page_revisions`), `243` `unused_index` INFO (empty staging DB). Zero fake data (`students=0, invoices=0, payments=0, destinations=0, claims=0, auth_users=1, audit_events=18`).
- **Institution bootstrap vs synthetic seed:** Legitimate institution config lives in `tools/bootstrap/institution-bootstrap.mjs` (dry-run verified, zero writes executed yet); synthetic fixtures live solely in `supabase/seed.sql` and `supabase/tests/auth_rls_20_scenarios.sql` (forbidden on hosted `skpsps`).

## Data Discrepancies Pending Owner Confirmation

1. Official address: **CONFIRMED (2026-12-20)** as `SKP Sainik Public School, Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509, India` (reconcile any stale Kannauj/Indore/`274001` rows during migration).
2. Principal name: `Mrs. Shobha Sharma` vs `Dr. Rajendra Prasad Maurya` vs `Dr. Ravi Kumar`.
3. CBSE Affiliation No.: `2131950` vs `1031234` vs `2260123`.
4. Existing `User.profilePic` base64 Data URIs → migrate bytes to private/public Supabase Storage buckets with hash verification.
