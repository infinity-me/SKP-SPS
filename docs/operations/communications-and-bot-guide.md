# SKP School OS 2.0 — Communications, School Assistant & Office Handoffs Guide

Last updated: 2026-12-29 · Branch: `phase6/communications-school-bot`

> [!IMPORTANT]
> **External sending is OFF in staging and by default.**
> All outbound channels (Email / SMTP, Official WhatsApp Business Platform, Push) remain disabled behind **four independent fail-closed gates**:
> 1. Deployment environment: `ENABLE_EXTERNAL_DELIVERY=false`
> 2. School private setting: `school_settings_private.external_delivery_enabled = false`
> 3. Strict mode: `school_settings_private.strict_offline_mode = true`
> 4. Channel flags: `feature_flags` (`smtp_enabled = false`, `whatsapp_enabled = false`)
>
> Copying, printing, or logging a manual action **never** creates a fake provider-delivered receipt.

---

## 1. Unified Staff Messaging Desk (`/staff/communications`)

Accessible inside the protected Office Workspace according to scoped permissions:

| Tab | Permission | What ordinary school staff do |
| --- | --- | --- |
| **Inbox** | Authenticated | View personal/scoped alerts, unread counts, and aggregate school in-app read rate with explicit denominator. |
| **Write notice** | `comms.author` | Draft EN/HI notices, pick an approved audience (Teachers can target **only** assigned sections; `urgent` requires `comms.approve`), see eligible vs excluded counts by reason, and submit for review. Editing invalidates prior approval. |
| **Awaiting approval** | `comms.approve` + MFA | Separate reviewer approves, schedules, rejects, or cancels. Self-approval is refused even with multiple roles. Audience is re-evaluated at approval and dispatch time. |
| **Office requests** | `handoffs.manage` | Claim, reassign, reply, resolve, release, or reopen visitor follow-up requests from the public assistant. Claiming pauses automation; resolving/releasing resumes it. Full phone numbers are masked (`********3210`). |
| **Manual delivery** | `comms.delivery.read` / `comms.author` | Copy approved EN/HI notice text or print for notice board / phone follow-up. Logs are append-only in `communication_manual_logs` and never mark external delivery as sent. |
| **Failed messages** | `comms.delivery.read` | Inspect retryable failures, unconfirmed outcomes (timeout after possible acceptance), bounces, and dead-letter rows. Reconcile before retrying. |
| **Templates** | `comms.author` / `comms.approve` | Author versioned bilingual subject/text/HTML templates with strict variable allowlists (credentials, OTPs, full UTRs, account numbers, balances, signed PDF links are blocked). |
| **Delivery settings** | `comms.preferences.manage` + MFA | View current multi-gate policy status and IST quiet hours (midnight crossover supported, e.g., `21:00–07:00`). |

---

## 2. Deterministic School Assistant (`/cms/assistant`)

The old `/admin/bot-rules` route (which previously referenced legacy external AI controls) redirects to **`/cms/assistant`**.

- **Zero external AI / LLM APIs:** Matching runs entirely in `packages/school-bot` using published school projections (settings, inclusive overlapping IST calendar ranges, integer-paise fee schedules with session disambiguation, notices, and approved `bot_answers`).
- **Draft → Review → Separate Approval → Revision History:**
  - `bot.draft` creates/edits drafts, checks trigger overlaps across same locale, verifies destinations against `APPROVED_DESTINATIONS`, and previews realistic conversations by date/locale/channel.
  - `bot.approve` (with MFA) approves, rejects, withdraws, or rolls back via a **new** immutable revision in `bot_answer_revisions`.
  - Self-approval is refused in both API and PostgreSQL RLS.
  - Drafts never leak into `/api/v1/bot/respond`.
- **Privacy rule:** Public and WhatsApp channels never reveal personal student/fee/result details. Queries such as *"Meri fees jama hui?"* redirect to secure sign-in (`/login`).
- **Aggregate unresolved metrics:** `bot_unresolved_stats` stores only date/locale/channel/outcome/category counts — **zero** raw visitor messages, phone numbers, or personal answers.

---

## 3. Scoped Family Inbox (`/student?tab=help` & `/parent?tab=help`)

- Every student-linked alert carries structured `student_id`, `subject_type`, `required_scope`, and `event_id`.
- `GET/POST /api/v1/me/inbox` re-evaluates live student/guardian scope on **every** operation: list, unread badge, detail, single mark-read, and scoped mark-all-read.
- Revoking a guardian link immediately hides prior student-scoped messages across API and direct database RLS, cancels queued external outbox jobs for that child at send time, and leaves unaffected siblings working normally.
- Account-wide notices (`student_id IS NULL`) remain readable.
- Mandatory in-app service alerts always stay enabled.

---

## 4. Handling STOP, Opt-Outs & Consent Renewal

- `STOP`, `unsubscribe`, `opt out`, `roko`, `band karo`, `रोको`, `बंद करें` are checked **before** automation or staff takeover on WhatsApp.
- Matched senders trigger an immediate active row in `channel_suppressions` (partial unique index safe) and cancel pending optional deliveries.
- Resuming requires explicit renewed consent (`START`, `resume`, `shuru`, `शुरू`, `चालू`) recorded as a new append-only event in `notification_consents` and deactivating the suppression record.

---

## 5. Future SMTP Activation Checklist (Owner Only — NOT Active Yet)

1. Choose an authenticated TLS SMTP relay on port `465` (TLS) or `587` (STARTTLS). Outbound port `25` is blocked.
2. Verify `skpsps.in` sender mailbox and publish DNS records (`SPF`, `DKIM`, `DMARC`, optional bounce return-path) **without disturbing Google Workspace MX records**.
3. Verify Cloudflare Workers `cloudflare:sockets` runtime compatibility in an isolated preview Worker first.
4. Set encrypted Worker secrets (by name only, never commit values): `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_REPLY_TO`.
5. Keep **Supabase Auth** emails (signup/invite/password recovery) configured separately under Supabase Auth SMTP settings so business mail never duplicates Auth mail.
6. Set an explicit activation timestamp (`school_settings_private.external_activation_at`) so pre-activation backlog items (`pre_activation = true`) are **never** drained automatically.
7. Run a single owner-mailbox smoke test, confirm bounce handling and rate limits, then flip database and environment gates deliberately.

---

## 6. Future Official WhatsApp Activation Checklist (Owner Only — NOT Active Yet)

1. Provision an official Meta WhatsApp Business Account & Phone Number ID (no WhatsApp Web automation, personal sessions, or unofficial libraries).
2. Submit and obtain Meta approval for bilingual outside-24h templates before sending proactive alerts.
3. Configure encrypted Worker secrets (by name only): `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_SCHOOL_ID`.
4. Point the Meta webhook callback to `https://skpsps.in/api/v1/webhooks/whatsapp` (only after domain cutover!).
5. Verify challenge GET, HMAC-SHA256 signature verification, STOP handling, out-of-order status protection, and customer-service window enforcement (`24h`).
6. Keep `WHATSAPP_SCHOOL_ID` mapped strictly to SKP's institution ID so misdirected events fail closed.

---

## 7. Scheduler, Outbox Lease Safety & Dead-Letter Review

- **Single bounded processor:** `POST /api/v1/internal/outbox/process` (fail-closed `503` without `OUTBOX_SCHEDULER_SECRET`).
- **Atomic leasing:** `public.comms_claim_outbox_batch` (`SKIP LOCKED`, `service_role`-only) assigns a UUID `lease_token` and expiring `lease_until`.
- **Stale rejection:** `public.comms_complete_outbox_attempt` rejects completions with mismatched `lease_token`, preventing double-delivery or clobbered state after lease recovery.
- **Unconfirmed outcomes:** Network timeouts after possible SMTP/API acceptance move to `unconfirmed_outcome` so staff reconcile provider logs before deciding whether to retry.
- **Pre-activation barrier:** Flipping a channel ON later never replays historical `manual_required`, `suppressed`, `cancelled`, or `pre_activation` backlog rows.

---

## 8. Incident & Rollback Procedure

1. Pause affected sending immediately by setting `school_settings_private.external_delivery_enabled = false` or `strict_offline_mode = true` (or flipping `ENABLE_EXTERNAL_DELIVERY=false`).
2. Keep the in-app inbox, `notification_attempts`, `communication_manual_logs`, and audit trail intact (append-only).
3. If an application deployment regresses, roll back `skp-school-os-staging` to the previous compatible Worker Version ID recorded in [staging-deployment.md](staging-deployment.md).
4. Never perform bulk outbox replays or restore a stale database over newer audit/inbox records — repair forward.
