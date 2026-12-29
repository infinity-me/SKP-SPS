export interface WhatsappSendInput {
  destinationHash: string | null;
  recipientPhoneE164?: string | null;
  text: string;
  templateName: string | null;
  templateLanguage?: "en" | "hi";
  templateParameters?: string[];
  category: string;
}

export interface WhatsappSendOutcome {
  status: "accepted" | "retryable_failure" | "unconfirmed_outcome" | "permanent_failure";
  providerMessageId?: string;
  errorCode?: string;
}

export type WhatsappSenderFn = (msg: WhatsappSendInput) => Promise<WhatsappSendOutcome>;

/**
 * Approved Meta template mapping (zero raw user-freeform messages outside the 24h customer window!).
 */
const APPROVED_WHATSAPP_TEMPLATES: Record<string, { metaName: string; lang: "en" | "hi" }> = {
  "attendance.absent": { metaName: "skp_attendance_notice_v1", lang: "en" },
  "fee.reminder": { metaName: "skp_fee_reminder_v1", lang: "en" },
  "notice.general": { metaName: "skp_school_notice_v1", lang: "en" },
  "library.overdue": { metaName: "skp_library_reminder_v1", lang: "en" },
  "transport.exception": { metaName: "skp_transport_alert_v1", lang: "en" },
  "certificate.ready": { metaName: "skp_certificate_ready_v1", lang: "en" },
};

export function mapApprovedWhatsappTemplate(templateKey: string | null): { metaName: string; lang: "en" | "hi" } | null {
  if (!templateKey) return null;
  return APPROVED_WHATSAPP_TEMPLATES[templateKey] ?? null;
}

export interface OfficialWhatsappConfig {
  phoneNumberId: string;
  businessAccountId: string;
  accessToken: string;
  graphVersion?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Official Meta WhatsApp Business Cloud API sender.
 * Fail-closed unless `ENABLE_EXTERNAL_DELIVERY === 'true'` OR an injected test `fetchImpl`
 * is explicitly passed inside an isolated unit/integration test.
 */
export function createOfficialWhatsappSender(
  cfg: Partial<OfficialWhatsappConfig>,
  opts: { allowInjectedFetchForTests?: boolean } = {}
): WhatsappSenderFn {
  return async (msg: WhatsappSendInput): Promise<WhatsappSendOutcome> => {
    const useInjected = opts.allowInjectedFetchForTests === true && typeof cfg.fetchImpl === "function";
    if (!useInjected && process.env.ENABLE_EXTERNAL_DELIVERY !== "true") {
      return { status: "permanent_failure", errorCode: "EXTERNAL_DELIVERY_DISABLED" };
    }
    if (!cfg.phoneNumberId || !cfg.accessToken) {
      return { status: "permanent_failure", errorCode: "WHATSAPP_CREDENTIALS_MISSING" };
    }
    const phone = (msg.recipientPhoneE164 || "").replace(/[^\d+]/g, "");
    if (!/^\+?\d{10,15}$/.test(phone)) {
      return { status: "permanent_failure", errorCode: "WHATSAPP_DESTINATION_MISSING" };
    }
    const mapped = mapApprovedWhatsappTemplate(msg.templateName);
    if (msg.category !== "service_reply" && !mapped) {
      return { status: "permanent_failure", errorCode: "WHATSAPP_TEMPLATE_UNAPPROVED" };
    }

    const version = cfg.graphVersion || "v21.0";
    const endpoint = `https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(cfg.phoneNumberId)}/messages`;
    const body = mapped
      ? {
          messaging_product: "whatsapp",
          to: phone.replace(/^\+/, ""),
          type: "template",
          template: {
            name: mapped.metaName,
            language: { code: msg.templateLanguage || mapped.lang },
            components: msg.templateParameters?.length
              ? [{ type: "body", parameters: msg.templateParameters.slice(0, 4).map((p) => ({ type: "text", text: String(p).slice(0, 120) })) }]
              : [],
          },
        }
      : {
          messaging_product: "whatsapp",
          to: phone.replace(/^\+/, ""),
          type: "text",
          text: { preview_url: false, body: msg.text.slice(0, 1000) },
        };

    const fetcher = cfg.fetchImpl ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(500, Math.min(15000, Number(cfg.timeoutMs ?? 8000))));
    try {
      const resp = await fetcher(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (resp.ok) {
        const json = (await resp.json().catch(() => null)) as { messages?: Array<{ id?: string }> } | null;
        const msgId = json?.messages?.[0]?.id;
        return msgId
          ? { status: "accepted", providerMessageId: msgId }
          : { status: "unconfirmed_outcome", errorCode: "WHATSAPP_NO_MESSAGE_ID" };
      }
      if (resp.status === 429 || resp.status >= 500) {
        return { status: "retryable_failure", errorCode: `WHATSAPP_HTTP_${resp.status}` };
      }
      return { status: "permanent_failure", errorCode: `WHATSAPP_HTTP_${resp.status}` };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return { status: "unconfirmed_outcome", errorCode: "WHATSAPP_TIMEOUT_POST_SEND" };
      }
      return { status: "retryable_failure", errorCode: "WHATSAPP_NETWORK_ERROR" };
    } finally {
      clearTimeout(timer);
    }
  };
}
