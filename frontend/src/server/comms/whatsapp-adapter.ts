import commsDomain from "../../../../packages/domain/src/comms.js";
import type { AnyDb } from "./db";

const { isStopKeyword, isRenewConsentKeyword, sha256Hex, evaluateWhatsappWindow } = commsDomain;

export interface WhatsappWebhookConfig {
  verifyToken?: string;
  appSecret?: string;
  phoneNumberId?: string;
  businessAccountId?: string;
  schoolId?: string;
}

export function getEnvWhatsappConfig(): WhatsappWebhookConfig {
  return {
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || undefined,
    appSecret: process.env.WHATSAPP_APP_SECRET || undefined,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || undefined,
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || undefined,
    schoolId: process.env.WHATSAPP_SCHOOL_ID || undefined,
  };
}

export function verifyWhatsappChallenge(
  params: { mode: string | null; token: string | null; challenge: string | null },
  cfg: WhatsappWebhookConfig
): { ok: boolean; status: number; body: string } {
  if (!cfg.verifyToken || !cfg.schoolId) {
    return { ok: false, status: 503, body: "WHATSAPP_NOT_CONFIGURED" };
  }
  if (params.mode === "subscribe" && params.token === cfg.verifyToken && params.challenge) {
    return { ok: true, status: 200, body: params.challenge };
  }
  return { ok: false, status: 403, body: "CHALLENGE_REJECTED" };
}

export interface NormalizedWaEvent {
  providerEventId: string;
  eventKind: "inbound_message" | "status_update";
  businessAccountId: string | null;
  phoneNumberId: string | null;
  senderHash: string | null;
  providerMessageId: string | null;
  textBody: string | null;
  statusValue: "sent" | "delivered" | "read" | "failed" | null;
  eventTs: string;
}

/**
 * Extracts validated minimal metadata from a Meta WhatsApp Business webhook payload.
 * Never retains raw full phone numbers in logs or analytics.
 */
export async function parseWhatsappPayload(rawJson: unknown): Promise<NormalizedWaEvent[]> {
  const out: NormalizedWaEvent[] = [];
  const root = rawJson as {
    object?: string;
    entry?: Array<{
      id?: string;
      changes?: Array<{
        value?: {
          metadata?: { phone_number_id?: string };
          messages?: Array<{ id?: string; from?: string; timestamp?: string; type?: string; text?: { body?: string } }>;
          statuses?: Array<{ id?: string; recipient_id?: string; status?: string; timestamp?: string }>;
        };
      }>;
    }>;
  };
  if (!root || root.object !== "whatsapp_business_account" || !Array.isArray(root.entry)) return out;

  for (const entry of root.entry) {
    const bizId = typeof entry?.id === "string" ? entry.id : null;
    for (const ch of entry?.changes ?? []) {
      const val = ch?.value;
      const phoneId = typeof val?.metadata?.phone_number_id === "string" ? val.metadata.phone_number_id : null;
      for (const m of val?.messages ?? []) {
        if (!m?.id) continue;
        const tsNum = Number(m.timestamp || Math.floor(Date.now() / 1000));
        out.push({
          providerEventId: `msg:${m.id}`,
          eventKind: "inbound_message",
          businessAccountId: bizId,
          phoneNumberId: phoneId,
          senderHash: m.from ? await sha256Hex(`wa:${m.from}`) : null,
          providerMessageId: m.id,
          textBody: m.type === "text" && typeof m.text?.body === "string" ? m.text.body.slice(0, 500) : null,
          statusValue: null,
          eventTs: new Date(tsNum * 1000).toISOString(),
        });
      }
      for (const st of val?.statuses ?? []) {
        if (!st?.id || !st?.status) continue;
        const mapped = (["sent", "delivered", "read", "failed"].includes(st.status) ? st.status : null) as NormalizedWaEvent["statusValue"];
        if (!mapped) continue;
        const tsNum = Number(st.timestamp || Math.floor(Date.now() / 1000));
        out.push({
          providerEventId: `st:${st.id}:${mapped}`,
          eventKind: "status_update",
          businessAccountId: bizId,
          phoneNumberId: phoneId,
          senderHash: st.recipient_id ? await sha256Hex(`wa:${st.recipient_id}`) : null,
          providerMessageId: st.id,
          textBody: null,
          statusValue: mapped,
          eventTs: new Date(tsNum * 1000).toISOString(),
        });
      }
    }
  }
  return out;
}

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 2 };

/**
 * Processes normalized WhatsApp events with:
 * - Idempotent webhook_events insert scoped to school_id
 * - STOP-first immediate suppression & pending optional outbox cancellation
 * - Out-of-order status protection (never downgrades `read` back to `sent`!)
 * - Injectable clock for customer-service window check
 */
export async function processWhatsappEvents(
  admin: AnyDb,
  schoolId: string,
  events: NormalizedWaEvent[],
  cfg: WhatsappWebhookConfig,
  opts: { now?: Date; windowHours?: number } = {}
) {
  const now = opts.now ?? new Date();
  let inserted = 0;
  let duplicates = 0;
  let stopApplied = 0;
  let consentsRenewed = 0;
  let statusRecorded = 0;
  let rejected = 0;

  for (const ev of events) {
    // Reject misdirected business account or phone number ID!
    if (cfg.businessAccountId && ev.businessAccountId !== cfg.businessAccountId) {
      rejected++;
      continue;
    }
    if (cfg.phoneNumberId && ev.phoneNumberId !== cfg.phoneNumberId) {
      rejected++;
      continue;
    }

    // Durable idempotency check
    const { error: insErr } = await admin.from("webhook_events").insert({
      school_id: schoolId,
      provider: "whatsapp",
      provider_event_id: ev.providerEventId,
      event_kind: ev.eventKind,
      provider_message_id: ev.providerMessageId,
      event_ts: ev.eventTs,
      processing_status: "received",
      payload: {
        kind: ev.eventKind,
        status: ev.statusValue,
        senderHash: ev.senderHash,
        isStop: ev.textBody ? isStopKeyword(ev.textBody) : false,
      },
    });

    if (insErr?.code === "23505") {
      duplicates++;
      continue;
    }
    if (insErr) {
      rejected++;
      continue;
    }
    inserted++;

    if (ev.eventKind === "inbound_message" && ev.senderHash) {
      if (ev.textBody && isStopKeyword(ev.textBody)) {
        // Immediate suppression BEFORE ordinary automation or handoff (safe against partial unique index!)
        const { data: existingSup } = await admin
          .from("channel_suppressions")
          .select("id")
          .eq("school_id", schoolId)
          .eq("channel", "whatsapp")
          .eq("destination_hash", ev.senderHash)
          .eq("active", true)
          .limit(1)
          .maybeSingle();
        if (!existingSup) {
          await admin.from("channel_suppressions").insert({
            school_id: schoolId,
            channel: "whatsapp",
            destination_hash: ev.senderHash,
            reason: "stop_keyword",
            source: "whatsapp_inbound",
            active: true,
            suppressed_at: now.toISOString(),
            cleared_at: null,
          });
        }
        await admin.from("notification_consents").insert({
          school_id: schoolId,
          contact_hash: ev.senderHash,
          channel: "whatsapp",
          purpose: "optional",
          consented: false,
          source: "whatsapp_stop_keyword",
          recorded_at: now.toISOString(),
        });
        // Cancel pending optional WhatsApp sends for this destination hash
        await admin
          .from("notification_outbox")
          .update({ status: "cancelled", last_error: "STOP_SUPPRESSED", updated_at: now.toISOString() })
          .eq("school_id", schoolId)
          .eq("channel", "whatsapp")
          .eq("destination_hash", ev.senderHash)
          .in("category", ["optional", "promotional"])
          .in("status", ["queued", "retryable_failure"]);
        stopApplied++;
      } else if (ev.textBody && isRenewConsentKeyword(ev.textBody)) {
        await admin
          .from("channel_suppressions")
          .update({ active: false, cleared_at: now.toISOString(), cleared_reason: "user_renewed_consent" })
          .eq("school_id", schoolId)
          .eq("channel", "whatsapp")
          .eq("destination_hash", ev.senderHash)
          .eq("active", true);
        await admin.from("notification_consents").insert({
          school_id: schoolId,
          contact_hash: ev.senderHash,
          channel: "whatsapp",
          purpose: "optional",
          consented: true,
          source: "whatsapp_start_keyword",
          recorded_at: now.toISOString(),
        });
        consentsRenewed++;
      }
    }

    if (ev.eventKind === "status_update" && ev.providerMessageId && ev.statusValue) {
      const { data: outbox } = await admin
        .from("notification_outbox")
        .select("id, status")
        .eq("school_id", schoolId)
        .eq("provider_message_id", ev.providerMessageId)
        .maybeSingle();

      await admin.from("notification_delivery_events").insert({
        school_id: schoolId,
        outbox_id: outbox?.id ?? null,
        provider: "whatsapp",
        provider_message_id: ev.providerMessageId,
        event_status: ev.statusValue,
        event_ts: ev.eventTs,
      });

      // Prevent out-of-order status downgrades (e.g. `read` -> `sent`!)
      if (outbox) {
        const curRank = STATUS_RANK[outbox.status] ?? 0;
        const nextRank = STATUS_RANK[ev.statusValue] ?? 0;
        if (ev.statusValue === "failed" && outbox.status !== "read" && outbox.status !== "delivered") {
          await admin.from("notification_outbox").update({ status: "bounced", updated_at: now.toISOString() }).eq("id", outbox.id);
        } else if (nextRank > curRank && (ev.statusValue === "delivered" || ev.statusValue === "sent")) {
          await admin.from("notification_outbox").update({ status: ev.statusValue, updated_at: now.toISOString() }).eq("id", outbox.id);
        }
      }
      statusRecorded++;
    }

    await admin
      .from("webhook_events")
      .update({ processing_status: "processed", processed_at: now.toISOString() })
      .eq("provider", "whatsapp")
      .eq("provider_event_id", ev.providerEventId);
  }

  return { inserted, duplicates, stopApplied, consentsRenewed, statusRecorded, rejected };
}

export function checkCustomerServiceWindow(lastInboundAt: string | null, now = new Date(), windowHours = 24) {
  return evaluateWhatsappWindow(lastInboundAt, now, windowHours);
}
