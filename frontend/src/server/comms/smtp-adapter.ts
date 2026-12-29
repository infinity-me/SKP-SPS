import commsDomain from "../../../../packages/domain/src/comms.js";

const { buildMultipartEmailMessage, validateEmailAddress } = commsDomain;

export type EmailSendOutcome =
  | { status: "accepted"; providerMessageId: string }
  | { status: "retryable_failure"; errorCode: string }
  | { status: "unconfirmed_outcome"; errorCode: string }
  | { status: "permanent_failure"; errorCode: string }
  | { status: "bounced"; errorCode: string };

export interface EmailSendInput {
  from: string;
  replyTo?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  messageId?: string;
  department?: string;
}

export interface EmailTransportAdapter {
  readonly kind: "recording" | "workers_smtp";
  send(input: EmailSendInput): Promise<EmailSendOutcome>;
}

/**
 * Isolated zero-network recording adapter (default in dev, CI, and staging when SMTP is disabled).
 * Validates headers/MIME exactly like production SMTP without ever opening a socket.
 */
export class RecordingEmailAdapter implements EmailTransportAdapter {
  readonly kind = "recording" as const;
  readonly sent: Array<{ to: string; from: string; messageId: string; rawLength: number }> = [];
  private readonly sink?: (msg: { to: string; raw: string; messageId: string }) => Promise<EmailSendOutcome>;

  constructor(sink?: (msg: { to: string; raw: string; messageId: string }) => Promise<EmailSendOutcome>) {
    this.sink = sink;
  }

  async send(input: EmailSendInput): Promise<EmailSendOutcome> {
    let built;
    try {
      built = buildMultipartEmailMessage(input);
    } catch {
      return { status: "permanent_failure", errorCode: "INVALID_EMAIL_OR_HEADER" };
    }
    this.sent.push({
      to: built.to,
      from: built.from,
      messageId: built.messageId,
      rawLength: built.raw.length,
    });
    if (this.sink) {
      return await this.sink({ to: built.to, raw: built.raw, messageId: built.messageId });
    }
    return { status: "accepted", providerMessageId: built.messageId };
  }
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  from: string;
  replyTo?: string;
  username?: string;
  password?: string;
}

/**
 * Validates SMTP configuration before any future live activation.
 * Explicitly blocks unencrypted/outbound port 25 and invalid sender addresses.
 */
export function validateSmtpConfig(cfg: Partial<SmtpConfig>): { ok: boolean; reason?: string } {
  if (!cfg.host || !/^[a-zA-Z0-9.-]+$/.test(cfg.host)) {
    return { ok: false, reason: "SMTP_HOST_INVALID" };
  }
  const port = Number(cfg.port);
  if (!Number.isInteger(port) || port === 25 || (port !== 465 && port !== 587)) {
    return { ok: false, reason: "SMTP_PORT_NOT_ALLOWED" };
  }
  if (!cfg.secure && port === 465) {
    return { ok: false, reason: "SMTP_TLS_REQUIRED" };
  }
  if (!cfg.from || !validateEmailAddress(cfg.from)) {
    return { ok: false, reason: "SMTP_FROM_INVALID" };
  }
  return { ok: true };
}

/**
 * Fail-closed Cloudflare Workers SMTP adapter placeholder (`cloudflare:sockets`).
 * Live TLS submission requires owner SMTP approval, SPF/DKIM/DMARC verification, and
 * authenticated runtime secrets (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`).
 * Refuses outbound network calls while `ENABLE_EXTERNAL_DELIVERY !== 'true'`.
 */
export class WorkersSmtpAdapter implements EmailTransportAdapter {
  readonly kind = "workers_smtp" as const;
  private readonly cfg: Partial<SmtpConfig>;

  constructor(cfg: Partial<SmtpConfig>) {
    this.cfg = cfg;
  }

  async send(input: EmailSendInput): Promise<EmailSendOutcome> {
    if (process.env.ENABLE_EXTERNAL_DELIVERY !== "true") {
      return { status: "permanent_failure", errorCode: "EXTERNAL_DELIVERY_DISABLED" };
    }
    const valid = validateSmtpConfig(this.cfg);
    if (!valid.ok) {
      return { status: "permanent_failure", errorCode: valid.reason || "SMTP_CONFIG_INVALID" };
    }
    try {
      buildMultipartEmailMessage({ ...input, from: this.cfg.from!, replyTo: this.cfg.replyTo });
    } catch {
      return { status: "permanent_failure", errorCode: "INVALID_EMAIL_OR_HEADER" };
    }
    // Live cloudflare:sockets EHLO/STARTTLS/AUTH submission intentionally deferred until owner activates SMTP.
    return { status: "permanent_failure", errorCode: "SMTP_ACTIVATION_PENDING_OWNER" };
  }
}
