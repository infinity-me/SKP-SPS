# Domain Events, Outbox & Notification Routing

All side-effect notifications are written atomically inside the business database transaction into `notification_outbox`. **No outbound external messaging runs in development/default mode** (`STRICT_OFFLINE_MODE` / disabled transports).

## Delivery Modes

1. **Strict / Disabled Mode (Default in Dev & Staging Dry Runs):**
   - In-app `inbox_messages` rows are always written.
   - Outbox rows are persisted with `status = 'suppressed'` or `'manual_required'`.
   - Staff UI displays `"Manual delivery required"` with copyable approved bilingual text and logs manual handoff separately — **never fakes a delivered state**.
2. **Configured Mode (Requires Owner Approval + Verified Credentials):**
   - Separate Supabase Auth SMTP vs. school-domain transactional SMTP.
   - Official WhatsApp Business Platform adapter behind feature flag with signature verification against raw webhook body and immediate `STOP` opt-out suppression.
   - Workers invoke bounded batches via Supabase Cron using `lease_until`, exponential backoff, max attempts, and dead-letter queue.

## Event Catalog

| Event Key | Trigger Transaction | Primary Audience | Default Channels | Deduplication Tuple |
| :--- | :--- | :--- | :--- | :--- |
| `application.submitted` | Public admission submission | Applicant + Admissions queue | In-app + Email (if configured) | `(event_id, recipient_id, channel, template_v)` |
| `application.status_changed` | Review / offer / waitlist / decline | Verified applicant | In-app + Email | Same |
| `student.enrolled` | Offer accepted + required payment verified | Family + Registrar | In-app + Activation invite (queued unsent until approved) | Same |
| `invoice.issued` | Fee plan billing batch | Eligible financial guardian | In-app | Same |
| `claim.submitted` | Payer submits bank transfer UTR/proof | Payer + Finance queue | In-app (+ Email/WA if opted in) | Same |
| `claim.clarification_requested` | Reviewer requests missing info | Payer | In-app + Email | Same |
| `payment.posted` | Atomic credit match + receipt issued | Authorised payer | In-app + Email/WA (no full bank ref) | Same |
| `payment.reversed` / `refund.posted` | Linked reversal / confirmed debit | Authorised payer + Principal | In-app + Email | Same |
| `destination.changed` / `approved` | Payment destination edit/approval | Management + Accounts lead | In-app + Email | Same |
| `attendance.absent` | Register **finalised** (never draft) | Active linked guardian | In-app (+ opted-in channel) | Same |
| `attendance.corrected` | Post-finalisation correction | Active linked guardian | In-app | Same |
| `results.released` | Exam controller publishes snapshot | Student + academic guardian | In-app | Same |
| `ptm.booked` / `cancelled` | Slot booked/rescheduled | Guardian + Teacher | In-app | Same |
| `incident.urgent` | Approved emergency alert | Scoped affected group | Approved channels (overrides quiet hours only if urgent) | Same |
| `bot.handoff_created` | User consents to office follow-up | Assigned office queue | In-app | Same |
| `guardian.link_revoked` | Registrar revokes link | Affected sessions + pending outbox | Cancel pending restricted sends at send-time | — |

## Worker Safety Rules

- Recheck recipient membership, active `guardian_student_links`, and consent/opt-out **at send time** before dispatching.
- Never include passwords, OTPs, full bank references, or sensitive report PDFs in email/WhatsApp bodies.
- Never replay old alerts in bulk when turning a channel on.

## Phase 6 Implementation Alignment (`000024` — 2026-12-29)

- `public.comms_claim_outbox_batch` (`SKIP LOCKED`, `service_role`-only) & `public.comms_complete_outbox_attempt` (stale `lease_token` rejection, retry cap → `dead_letter`, append-only `notification_attempts`).
- `notification_outbox` carries `student_id`, `required_scope`, `pre_activation`, `lease_token`, `destination_hash`, and `provider_message_id`. Pre-activation backlog is never auto-drained when channels turn on later.
- `academics_finalise_attendance`, `academics_correct_attendance`, `academics_publish_exam_reports`, `decide_leave`, `cancel_ptm_slot`, `reschedule_ptm_slot`, and `publish_class_notice` all populate structured `event_id`, `student_id`, `subject_type`, and `required_scope` on `inbox_messages`.
- Four-gate strict mode keeps all external sends disabled (`ENABLE_EXTERNAL_DELIVERY=false`, `external_delivery_enabled=false`, `strict_offline_mode=true`, `smtp_enabled=false`, `whatsapp_enabled=false`).

## Phase P1.5 Database Alignment (`000009`)

- `public.notification_preferences` added (school-wide `profile_id IS NULL` + per-profile overrides; `channel IN ('in_app','email','whatsapp','push')`).
- Bootstrap defaults (`tools/bootstrap/institution-bootstrap.mjs`) keep `in_app = true`, **`email = false`**, **`whatsapp = false`**, **`push = false`**.
- `school_settings_private.external_delivery_enabled` defaults to `false`; Cloudflare Worker `ENABLE_EXTERNAL_DELIVERY` remains `"false"`.
- Cross-tab auth state notifications (`frontend/src/lib/auth/notify-tabs.ts`) emit **event types only** (`login`, `logout`, `mfa`, `password`) on `BroadcastChannel("skp-auth-state")` — zero tokens or PII.

## Phase 2 Student Registry Audit & Lifecycle Events (`000015`)

- Append-only `public.student_events` table tracks `enrolled`, `corrected`, `section_changed`, `roll_changed`, `promoted`, `retained`, `transferred_in`, `transferred_out`, `withdrawn`, `graduated`, `re_entered`, `archived`, `merged`, `guardian_added`, `guardian_verified`, `guardian_restricted`, `guardian_revoked`, `document_added`, `document_archived` with `idempotency_key` deduplication and **zero UPDATE/DELETE grants**.
- Trigger `app_private.audit_registry_change()` logs changed field **names only** (never raw student PII values) to `app_private.audit_events` for `students`, `guardians`, `guardian_student_links`, `enrolments`, `student_documents`, `migration_batches`, and `migration_merge_reviews`.

## Phase 4 Finance Audit & Posting Events (`000018`)

- Trigger `app_private.audit_finance_table_change()` logs changed field **names only** (omitting `account_number_ref`, `upi_qr_payload`, `proof_object_key`, `object_key`, `cheque_number_hash`) to `app_private.audit_events` across `payment_destinations`, `billing_batches`, `invoice_adjustments`, `statement_batches`, `cash_sessions`, `cash_handovers`, `cheque_instruments`, `expense_vouchers`, `vendor_payments`, and `budgets`.
- Atomic RPC audit events (masked last-4 references only, never full UTR/account numbers): `finance.claim.verified`, `finance.reversal.posted`, `finance.refund.confirmed`, `finance.period.closed`, `finance.period.reopened`, plus in-app `payment.posted` / `finance.destination.disabled` `inbox_messages` alerts (safe no-op for applicant claims without profile submitter).

## Phase 4 Corrections Audit & Immutable History Events (`000019`)

- Added `app_private.audit_finance_table_change()` triggers on `opening_balances`, `cash_bank_deposits`, and `close_period_revisions`.
- `public.close_period_revisions` records append-only `closed`, `reopened`, `reclosed`, `discrepancy_attempt`, and `recount` snapshots (shortage attempts commit a revision row even when closure returns HTTP `422`).
- `public.finance_apply_invoice_adjustment` emits `finance.invoice.adjusted` (w/ `creditNoteExcessPaise` when applicable); `POST /api/v1/payment-instructions/[id]/reveal-bank` writes redacted reveal audit metadata (never full account numbers).

## Phase 4 `F-B` & Phase 5 Academic / Family Events (`000021` + `000022`)

- `finance.cash_handover.acknowledged`: logged atomically inside `finance_acknowledge_cash_handover()` with discrepancy paise.
- `academics.attendance.finalised`: writes deterministic `notification_outbox` (`app_private.deterministic_uuid('att.absent:' || session_id || ':' || enrolment_id)`) + single `inbox_messages` alert strictly to active `academic`-scoped guardians (idempotent replay emits `0` duplicate alerts).
- `academics.attendance.corrected`: appends to immutable `attendance_corrections` and notifies active `academic`-scoped guardians.
- `academics.exam.published`: emits deterministic `results.released` outbox/inbox notifications to student and active `academic`-scoped guardians (`report_snapshots` rev 1 frozen).
- `academics.report.reissued`: retains rev 1 (`superseded`), inserts rev 2 (`is_current = true`), and audits both IDs + new percentage.
- `ptm.booked`: `family_book_ptm_slot()` notifies both guardian and teacher atomically on single winning booking.

## Phase 7 Operations, Audit & Department Events (`000025` + `000026` — 2026-12-29)

- Append-only operational ledgers (zero `UPDATE`/`DELETE` grants for `service_role`, `anon`, or `authenticated`): `transport_trip_events`, `transport_location_pings` (gated strictly OFF via `transport_location_enabled`), `stock_movements`, `asset_custody_events`, `hostel_roll_calls` (gated strictly OFF via `hostel_enabled`), `restricted_access_logs` (records `health`/`counselling`/`payroll`/`pickup`/`complaint` views & writes without note text), `idempotency_keys`.
- `department_flag.updated`: logged on every `/api/v1/staff/flags` toggle (requires `settings.manage` + AAL2; surfaces active open obligations before wind-down).
- `approval.{approved,rejected,returned}`: logged on every `/api/v1/management/academics` decision (enforces `requester_profile_id <> actor_profile_id` across all roles, policy limit, and optimistic `version`).
- `C2`/`C3` outbound comms adapters (`smtp-adapter.ts`, `whatsapp-sender.ts`, `transport-factory.ts`) remain strictly fail-closed while `ENABLE_EXTERNAL_DELIVERY !== 'true'`; post-DATA-dot timeout and `AbortError` map strictly to `unconfirmed_outcome` (never silent resend or fake `sent`).
- **Phase 7 Closeout (`000027`):** `writeAuditEvent()` routes through `public.p7_write_audit_event()` (`service_role`-only RPC inserting `app_private.audit_events.redacted_diff`, replacing broken PostgREST `.schema("app_private")` writes). Atomic events emitted for `p7_complete_staff_exit_atomic`, `p7_decide_approval_atomic` (incl. delegation grantor reference), `p7_toggle_department_flag` (w/ obligation count & version), and `p7_store_*_v2` / `p7_store_product_adjust_stock`.
- **Phase 8 Mobile Events (`000028` / `P8-J`):** `public.attendance_operations` persists idempotent `operation_id` + SHA-256 `request_hash` outcomes for `save_draft` and `finalise` (`OPERATION_ID_CONFLICT` on body mismatch). `buildGenericPushPreview()` strips student names, marks, fee balances, diagnoses, and bank references; `pushDeliveryEnabled` stays `false` with zero outbound push sends.
- **Phase 8 `v0.1.2` Isolated Events (`000029`, NOT on hosted staging):** `assignment_submissions` binds `(school_id, assignment_id, student_id, idempotency_key)` to `payload_hash` + `file_sha256` (`200 replayed: true` on identical retry; `409 IDEMPOTENCY_KEY_CONFLICT` on changed content incl. legacy `v0.1.1` `mobhw-*` keys; orphan Storage object cleanup on `23505`). `p8_approve_po_atomic` / `p8_release_po_commitment` emit atomic budget-locked state transitions without premature release.
