# SKP School OS 2.0 — Sanitized Pre-`000030` Staging Inventory (2026-12-31)

> **One-Time Backup Waiver Recorded (2026-12-31):** Owner explicitly waived the pre-`000030` backup requirement **exclusively** for Supabase project `pbabwsihoffmlujgykdp` (Free plan, no managed backups/PITR), migration `20261231000030_phase8_school_id_login.sql` (`sha256: e60b2787a3e9230b10f74abe9b7a9719bd86e1f10a5bb751abc89f4345ff45b8`), Worker `skp-school-os-staging`, and backend SHA `3dd42ac37cb6d5da51dede242d697cbcda54d327`. **Does NOT apply to production, future migrations, real student onboarding, or live finance.**

## 1. Snapshot Baseline (`2026-12-31 09:28:52.855873+00`, ZERO Secrets / PII)

| Field | Observed Value |
| --- | --- |
| Supabase Project | `skpsps` (`pbabwsihoffmlujgykdp`, `eu-west-1`, Postgres `17.12.0.010`, `ACTIVE_HEALTHY`) |
| Supabase Plan / Backups | **Free plan** — NO managed daily backups / PITR; owner-controlled encrypted export still required before real onboarding |
| Public Tables / RLS Enabled | **`207` / `207`** |
| Migration Entries | **`41`** (latest: `20261230163739 phase8_homework_idempotency_and_d15`) |
| Pre-`000030` New Tables | `public.login_identifiers=null`, `app_private.session_auth_entries=null`, `app_private.login_attempts=null`, `app_private.id_recovery_tokens=null` |
| Existing `p8_%` RPCs | `p8_approve_po_atomic`, `p8_match_po_invoice_atomic`, `p8_release_po_commitment` |
| Application Counts | `students=0`, `storage_objects=0`, `auth_users=1`, `profiles=1`, `memberships=1`, `verified_mfa_factors=1`, `roles=24`, `permissions=117`, `role_permissions=303`, `audit_events=35` |
| Active Feature Flags (`5` ON) | `external_ai_disabled`, `hr_enabled`, `manual_payments_only`, `public_self_signup_disabled`, `transport_enabled` |
| Inactive Feature Flags (`14` OFF) | All remaining dept/finance/delivery/import flags `false` |
| Pre-Rollout Worker | `skp-school-os-staging` Version **`f8670956-cfe4-478b-82d4-f865aee31567`** (Deployment `7cbbac1a-1929-4296-9042-70a2b963d6ec`, SHA `c925617101544b2ef7b80b925582583e02850918`, `SUPABASE_SECRET_KEY` `secret_text`, `domains: []`) |
| Prior Rollback References | `a6799908-f39c-4ddb-9fdc-79c079224287` (`acd7e19` — DO NOT auto-rollback, leaks unreleased note), `ddf8f63c-c2a9-4476-b3c8-68de68e73cdb` (Phase 7 closeout) |
| Advisor Baseline (Security) | `rls_enabled_no_policy=75 INFO`, `anon_security_definer_function_executable=1 WARN`, `authenticated_security_definer_function_executable=29 WARN`, `auth_leaked_password_protection=1 WARN` |
| Pre-Rollout `.staging` APKs | `in.skpsps.{family,staff}.staging` `v0.1.1` (`versionCode: 2`, CI `52681681119`) |

## 2. Recorded Migration History (`41` Entries Through `000029`)

`20261220150041` `school_and_identity` · `20261220150109` `registry_and_admissions` · `20261220150133` `finance_manual_verification` · `20261220150152` `academics_cms_messaging` · `20261220150219` `finance_posting_rpc` · `20261220154724` `public_projections_and_indexes` · `20261220160144` `role_table_grants` · `20261220160326` `split_anon_public_policies` · `20261220161523` `p15_schema_permissions_and_reversals` · `20261220161900` `delegations_delegate_fk_index` · `20261221053124` `p16_admin_workspace_and_session_guards` · `20261221053725` `revoke_excess_default_privileges` · `20261221062313` `p1_final_security_and_storage_hardening` · `20261221062848` `explicit_revoke_anon_private_tables` · `20261221111155` `phase2_registry_and_migration` · `20261221141551` `phase3_website_cms_admissions` · `20261228142333` `phase3_completion` · `20261228170504` `phase4_finance_schema` · `20261228170800` `phase4_finance_posting_rpcs` · `20261228171058` `phase4_finance_rls_and_ops_rpcs` · `20261228182043` `phase4_c1_c2_schema_and_period_summary` · `20261228182119` `phase4_c1_close_vendor_and_deposit_rpcs` · `20261228182233` `phase4_c2_billing_guards_and_rls_hardening` · `20261229063041` `grant_service_role_table_privileges` · `20261229103730` `phase4_f_b_d_e_handover_credit_and_groups` · `20261229103809` `phase4_f_c_carry_forward_period_summary` · `20261229103857` `phase5_a_permissions_setup_timetable` · `20261229103948` `phase5_b_attendance_learning_exams` · `20261229104020` `phase5_c_family_bucket_and_rls` · `20261229123155` `phase6_index_hygiene_indexes` · `20261229123550` `phase6_a_rbac_and_settings` · `20261229123623` `phase6_b_tables_and_columns` · `20261229123718` `phase6_c_rpcs_grants_and_policies` · `20261229143551` `phase7_rbac_flags_and_departments` · `20261229143728` `phase7_hostel_health_certs_activities_approvals_rpcs` · `20261229143821` `phase7_rbac_roles_perms_and_flags` · `20261229143942` `phase7_rbac_grants` · `20261229165239` `phase7_closeout_hardening` · `20261230055907` `phase8_mobile_tables_and_rev` · `20261230055928` `phase8_mobile_attendance_v2_rpcs` · `20261230163739` `phase8_homework_idempotency_and_d15`
