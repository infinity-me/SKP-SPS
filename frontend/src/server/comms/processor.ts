import commsDomain from "../../../../packages/domain/src/comms.js";
import { getEffectiveDeliveryPolicy, type AnyDb } from "./db";
import type { EmailTransportAdapter } from "./smtp-adapter";

const { isInsideQuietHours, computeRetryDelaySeconds, renderTemplate } = commsDomain;

export interface ProcessOutboxOptions {
  schoolId: string;
  workerId: string;
  batchSize?: number;
  leaseSeconds?: number;
  now?: Date;
  emailAdapter?: EmailTransportAdapter | null;
  whatsappSender?: ((msg: { destinationHash: string | null; recipientPhoneE164?: string | null; text: string; templateName: string | null; category: string }) => Promise<{ status: "accepted" | "retryable_failure" | "unconfirmed_outcome" | "permanent_failure"; providerMessageId?: string; errorCode?: string }>) | null;
  /** Test-only flag used strictly inside isolated CI to prove activation boundary blocks pre_activation rows! */
  isolatedSimulateChannelEnabled?: boolean;
  /** Authorised contact email resolver (never falls back to unverified raw hash). */
  resolveEmail?: (recipientProfileId: string, expectedHash?: string | null) => Promise<string | null>;
  /** Authorised WhatsApp phone resolver (re-verifies suppression & latest consent). */
  resolveWhatsappPhone?: (recipientProfileId: string, expectedHash?: string | null) => Promise<string | null>;
}

/**
 * Single bounded outbox processor (shared by protected scheduler endpoint & isolated CI tests).
 * - Atomic SKIP LOCKED lease claim via `app_private.comms_claim_outbox_batch`
 * - Rejects stale worker completions via `lease_token` inside `app_private.comms_complete_outbox_attempt`
 * - Default strict mode writes `manual_required` with ZERO external network calls!
 * - Never drains `pre_activation` backlog rows when a channel is enabled later!
 */
export async function processOutboxBatch(admin: AnyDb, opts: ProcessOutboxOptions) {
  const now = opts.now ?? new Date();
  const policy = await getEffectiveDeliveryPolicy(admin, opts.schoolId);

  const { data: claimed, error: claimErr } = await admin.rpc("comms_claim_outbox_batch", {
    p_school_id: opts.schoolId,
    p_worker_id: opts.workerId,
    p_batch_size: opts.batchSize ?? 20,
    p_lease_seconds: opts.leaseSeconds ?? 60,
    p_channels: ["email", "whatsapp", "push"],
  });

  if (claimErr) {
    throw new Error(`CLAIM_FAILED:${claimErr.message}`);
  }

  const rows = (claimed ?? []) as Array<{
    id: string;
    event_id: string;
    recipient_id: string;
    student_id: string | null;
    required_scope: string | null;
    channel: string;
    category: string;
    template_key: string;
    template_version: number;
    payload: Record<string, unknown>;
    attempts: number;
    max_attempts: number;
    lease_token: string;
    destination_hash: string | null;
    pre_activation: boolean;
    created_at: string;
  }>;

  const summary = {
    claimed: rows.length,
    accepted: 0,
    manualRequired: 0,
    suppressed: 0,
    cancelled: 0,
    deferredQuietHours: 0,
    retryableFailure: 0,
    deadLetter: 0,
    staleRejected: 0,
    networkAttempts: 0,
  };

  for (const job of rows) {
    // 1. Re-verify student/guardian access at send time (M08 / T12)!
    if (job.student_id) {
      const { data: activeLinks } = await admin
        .from("guardian_student_links")
        .select("scopes, revoked_at, ends_at, guardians!inner(profile_id, verification_status)")
        .eq("school_id", opts.schoolId)
        .eq("student_id", job.student_id)
        .is("revoked_at", null);

      const reqScope = job.required_scope || "academic";
      const stillAuthorized = (activeLinks ?? []).some((l: { scopes?: string[]; ends_at?: string | null; guardians?: { profile_id?: string; verification_status?: string } | Array<{ profile_id?: string; verification_status?: string }> }) => {
        const g = Array.isArray(l.guardians) ? l.guardians[0] : l.guardians;
        if (g?.profile_id !== job.recipient_id) return false;
        if (g?.verification_status !== "verified") return false;
        if (l.ends_at && l.ends_at < now.toISOString().slice(0, 10)) return false;
        return Array.isArray(l.scopes) && l.scopes.includes(reqScope);
      });

      if (!stillAuthorized) {
        const res = await admin.rpc("comms_complete_outbox_attempt", {
          p_school_id: opts.schoolId,
          p_outbox_id: job.id,
          p_lease_token: job.lease_token,
          p_worker_id: opts.workerId,
          p_outcome: "cancelled",
          p_error_code: "RECIPIENT_ACCESS_REVOKED",
        });
        if (res.data?.accepted) summary.cancelled++;
        else summary.staleRejected++;
        continue;
      }
    }

    // 2. Check active channel suppression (STOP / hard bounce / opt-out)
    if (job.destination_hash) {
      const { data: sup } = await admin
        .from("channel_suppressions")
        .select("id")
        .eq("school_id", opts.schoolId)
        .eq("channel", job.channel)
        .eq("destination_hash", job.destination_hash)
        .eq("active", true)
        .limit(1)
        .maybeSingle();
      if (sup) {
        const res = await admin.rpc("comms_complete_outbox_attempt", {
          p_school_id: opts.schoolId,
          p_outbox_id: job.id,
          p_lease_token: job.lease_token,
          p_worker_id: opts.workerId,
          p_outcome: "suppressed",
          p_error_code: "CHANNEL_SUPPRESSED",
        });
        if (res.data?.accepted) summary.suppressed++;
        else summary.staleRejected++;
        continue;
      }
    }

    // 3. Activation boundary: NEVER drain pre-activation backlog items automatically!
    const channelOpen =
      opts.isolatedSimulateChannelEnabled === true ||
      (job.channel === "email" ? policy.smtpAllowed : job.channel === "whatsapp" ? policy.whatsappAllowed : false);

    if (
      job.pre_activation ||
      (policy.externalActivationAt && new Date(job.created_at) < new Date(policy.externalActivationAt))
    ) {
      const res = await admin.rpc("comms_complete_outbox_attempt", {
        p_school_id: opts.schoolId,
        p_outbox_id: job.id,
        p_lease_token: job.lease_token,
        p_worker_id: opts.workerId,
        p_outcome: "manual_required",
        p_error_code: "PRE_ACTIVATION_BACKLOG",
      });
      if (res.data?.accepted) summary.manualRequired++;
      else summary.staleRejected++;
      continue;
    }

    // 4. Default strict mode / disabled channel -> ZERO provider calls!
    if (!channelOpen) {
      const res = await admin.rpc("comms_complete_outbox_attempt", {
        p_school_id: opts.schoolId,
        p_outbox_id: job.id,
        p_lease_token: job.lease_token,
        p_worker_id: opts.workerId,
        p_outcome: "manual_required",
        p_error_code: "CHANNEL_DISABLED_STRICT_MODE",
      });
      if (res.data?.accepted) summary.manualRequired++;
      else summary.staleRejected++;
      continue;
    }

    // 5. Quiet hours (midnight crossover respected; urgent bypasses within policy)
    if (isInsideQuietHours(now, policy.quietHoursStart, policy.quietHoursEnd, job.category)) {
      const res = await admin.rpc("comms_complete_outbox_attempt", {
        p_school_id: opts.schoolId,
        p_outbox_id: job.id,
        p_lease_token: job.lease_token,
        p_worker_id: opts.workerId,
        p_outcome: "retryable_failure",
        p_error_code: "DEFERRED_QUIET_HOURS",
        p_retry_after_seconds: 1800,
      });
      if (res.data?.accepted) summary.deferredQuietHours++;
      else summary.staleRejected++;
      continue;
    }

    // 6. Execute approved adapter (email recording/sink OR official WhatsApp sender)
    if (job.channel === "email" && opts.emailAdapter && opts.resolveEmail) {
      const recipientEmail = await opts.resolveEmail(job.recipient_id, job.destination_hash);
      if (!recipientEmail) {
        const res = await admin.rpc("comms_complete_outbox_attempt", {
          p_school_id: opts.schoolId,
          p_outbox_id: job.id,
          p_lease_token: job.lease_token,
          p_worker_id: opts.workerId,
          p_outcome: "permanent_failure",
          p_error_code: "MISSING_EMAIL",
        });
        if (!res.data?.accepted) summary.staleRejected++;
        continue;
      }

      const rendered = renderTemplate({
        subjectTemplate: String(job.payload?.subject || "SKP School Notification"),
        textTemplate: String(job.payload?.body || "Please sign in to the SKP portal."),
        allowedVariables: ["reference"],
        values: { reference: String(job.payload?.reference || "") },
      });
      summary.networkAttempts++;
      const sendRes = await opts.emailAdapter.send({
        from: policy.smtpSenderLabel || "noreply@skpsps.in",
        to: recipientEmail,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        department: policy.smtpReplyDepartment || "office",
      });
      const retrySec = computeRetryDelaySeconds(job.attempts);
      const fin = await admin.rpc("comms_complete_outbox_attempt", {
        p_school_id: opts.schoolId,
        p_outbox_id: job.id,
        p_lease_token: job.lease_token,
        p_worker_id: opts.workerId,
        p_outcome: sendRes.status,
        p_provider_message_id: sendRes.status === "accepted" ? sendRes.providerMessageId : null,
        p_error_code: sendRes.status === "accepted" ? null : sendRes.errorCode,
        p_retry_after_seconds: sendRes.status === "retryable_failure" ? retrySec : null,
      });
      if (!fin.data?.accepted) {
        summary.staleRejected++;
      } else if (fin.data.status === "dead_letter") {
        summary.deadLetter++;
      } else if (sendRes.status === "accepted") {
        summary.accepted++;
      } else if (sendRes.status === "retryable_failure") {
        summary.retryableFailure++;
      }
      continue;
    }

    if (job.channel === "whatsapp" && opts.whatsappSender) {
      const recipientPhoneE164 = opts.resolveWhatsappPhone
        ? await opts.resolveWhatsappPhone(job.recipient_id, job.destination_hash)
        : null;
      if (opts.resolveWhatsappPhone && !recipientPhoneE164) {
        const res = await admin.rpc("comms_complete_outbox_attempt", {
          p_school_id: opts.schoolId,
          p_outbox_id: job.id,
          p_lease_token: job.lease_token,
          p_worker_id: opts.workerId,
          p_outcome: "suppressed",
          p_error_code: "CONTACT_UNVERIFIED_OR_OPTED_OUT",
        });
        if (!res.data?.accepted) summary.staleRejected++;
        else summary.suppressed++;
        continue;
      }
      summary.networkAttempts++;
      const waRes = await opts.whatsappSender({
        destinationHash: job.destination_hash,
        recipientPhoneE164,
        text: String(job.payload?.body || "Please sign in to the SKP portal."),
        templateName: job.payload?.templateName ? String(job.payload.templateName) : null,
        category: job.category,
      });
      const fin = await admin.rpc("comms_complete_outbox_attempt", {
        p_school_id: opts.schoolId,
        p_outbox_id: job.id,
        p_lease_token: job.lease_token,
        p_worker_id: opts.workerId,
        p_outcome: waRes.status,
        p_provider_message_id: waRes.providerMessageId ?? null,
        p_error_code: waRes.errorCode ?? null,
        p_retry_after_seconds: waRes.status === "retryable_failure" ? computeRetryDelaySeconds(job.attempts) : null,
      });
      if (!fin.data?.accepted) summary.staleRejected++;
      else if (fin.data.status === "dead_letter") summary.deadLetter++;
      else if (waRes.status === "accepted") summary.accepted++;
      else if (waRes.status === "retryable_failure") summary.retryableFailure++;
      continue;
    }

    // Fallback: no adapter configured -> safe manual_required
    const fb = await admin.rpc("comms_complete_outbox_attempt", {
      p_school_id: opts.schoolId,
      p_outbox_id: job.id,
      p_lease_token: job.lease_token,
      p_worker_id: opts.workerId,
      p_outcome: "manual_required",
      p_error_code: "ADAPTER_NOT_CONFIGURED",
    });
    if (fb.data?.accepted) summary.manualRequired++;
    else summary.staleRejected++;
  }

  return summary;
}
