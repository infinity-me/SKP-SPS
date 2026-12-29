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
 * Minimal socket interface compatible with Cloudflare Workers `cloudflare:sockets` (`connect()`).
 * Test suites inject a loopback `node:net` socket wrapper implementing this exact interface.
 */
export interface SmtpSocketLike {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  startTls?: () => SmtpSocketLike;
  close: () => Promise<void> | void;
}

export type SmtpConnectFn = (
  address: { hostname: string; port: number },
  options?: { secureTransport?: "on" | "off" | "starttls"; allowHalfOpen?: boolean }
) => SmtpSocketLike | Promise<SmtpSocketLike>;

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  from: string;
  replyTo?: string;
  username?: string;
  password?: string;
  ehloDomain?: string;
  commandTimeoutMs?: number;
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

/** RFC 5321 §4.5.2 transparency dot-stuffing for DATA body lines. */
export function dotStuffSmtpBody(raw: string): string {
  return raw
    .replace(/\r?\n/g, "\r\n")
    .split("\r\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
}

function classifySmtpCode(code: number, stage: string, dataTerminated: boolean): EmailSendOutcome {
  if (stage === "DATA_FINAL" && dataTerminated) {
    if (code >= 400 && code < 500) return { status: "retryable_failure", errorCode: `SMTP_${code}_TEMP` };
    if (code >= 550 && code <= 559) return { status: "bounced", errorCode: `SMTP_${code}_BOUNCE` };
    if (code >= 500) return { status: "permanent_failure", errorCode: `SMTP_${code}_PERM` };
  }
  if (code >= 400 && code < 500) return { status: "retryable_failure", errorCode: `SMTP_${code}_${stage}` };
  if (code === 550 || code === 551 || code === 553) return { status: "bounced", errorCode: `SMTP_${code}_${stage}` };
  return { status: "permanent_failure", errorCode: `SMTP_${code}_${stage}` };
}

function toBase64Ascii(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

class SmtpLineReader {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private buffer = "";
  private decoder = new TextDecoder("utf-8", { fatal: false });

  constructor(stream: ReadableStream<Uint8Array>) {
    this.reader = stream.getReader();
  }

  async readReply(timeoutMs: number): Promise<{ code: number; lines: string[]; fullText: string }> {
    const deadline = Date.now() + timeoutMs;
    const lines: string[] = [];

    while (true) {
      const newlineIdx = this.buffer.indexOf("\n");
      if (newlineIdx >= 0) {
        const line = this.buffer.slice(0, newlineIdx).replace(/\r$/, "");
        this.buffer = this.buffer.slice(newlineIdx + 1);
        lines.push(line);
        // Multi-line replies use `NNN-`, final line uses `NNN ` or exact `NNN`
        if (/^\d{3}( |$)/.test(line)) {
          return { code: Number(line.slice(0, 3)), lines, fullText: lines.join("\n") };
        }
        continue;
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error("SMTP_TIMEOUT");
      }

      const readPromise = this.reader.read();
      readPromise.catch(() => {
        /* swallow post-timeout cancellation rejection */
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        const t = setTimeout(() => reject(new Error("SMTP_TIMEOUT")), remaining);
        readPromise.finally(() => clearTimeout(t)).catch(() => {});
      });
      const chunk = await Promise.race([readPromise, timeoutPromise]);
      if (chunk.done) {
        throw new Error("SMTP_CONNECTION_CLOSED");
      }
      this.buffer += this.decoder.decode(chunk.value, { stream: true });
    }
  }

  release(cancelStream = true) {
    if (cancelStream) {
      try {
        void this.reader.cancel().catch(() => {});
      } catch {
        /* ignore cancel error */
      }
    }
    try {
      this.reader.releaseLock();
    } catch {
      /* ignore already released / pending read */
    }
  }
}

/**
 * Pure Worker-compatible SMTP submission state machine over an injected socket factory.
 * - Never reads `process.env` secrets on its own.
 * - Used directly by isolated loopback TCP sink tests (C2) and by `WorkersSmtpAdapter` ONLY when all gates pass.
 */
export async function sendOverSmtpSocket(
  connectFn: SmtpConnectFn,
  cfg: SmtpConfig,
  input: EmailSendInput
): Promise<EmailSendOutcome> {
  const valid = validateSmtpConfig(cfg);
  if (!valid.ok) {
    return { status: "permanent_failure", errorCode: valid.reason || "SMTP_CONFIG_INVALID" };
  }

  let built;
  try {
    built = buildMultipartEmailMessage({
      ...input,
      from: cfg.from,
      replyTo: cfg.replyTo ?? input.replyTo,
    });
  } catch {
    return { status: "permanent_failure", errorCode: "INVALID_EMAIL_OR_HEADER" };
  }

  const timeoutMs = Math.max(250, Math.min(30000, Number(cfg.commandTimeoutMs ?? 10000)));
  const ehloHost = cfg.ehloDomain && /^[a-zA-Z0-9.-]+$/.test(cfg.ehloDomain) ? cfg.ehloDomain : "skpsps.in";
  const encoder = new TextEncoder();

  let socket: SmtpSocketLike | null = null;
  let reader: SmtpLineReader | null = null;
  let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  let dataTerminated = false;

  const writeRaw = async (text: string) => {
    if (!writer) throw new Error("SMTP_WRITER_MISSING");
    await writer.write(encoder.encode(text));
  };

  try {
    socket = await connectFn(
      { hostname: cfg.host, port: cfg.port },
      { secureTransport: cfg.secure ? "on" : "starttls", allowHalfOpen: false }
    );
    reader = new SmtpLineReader(socket.readable);
    writer = socket.writable.getWriter();

    const greet = await reader.readReply(timeoutMs);
    if (greet.code !== 220) return classifySmtpCode(greet.code, "GREETING", false);

    await writeRaw(`EHLO ${ehloHost}\r\n`);
    let ehlo = await reader.readReply(timeoutMs);
    if (ehlo.code !== 250) return classifySmtpCode(ehlo.code, "EHLO", false);

    // Upgrade via STARTTLS when not already implicitly TLS (e.g. port 587)
    if (!cfg.secure) {
      if (!/STARTTLS/i.test(ehlo.fullText) || typeof socket.startTls !== "function") {
        return { status: "permanent_failure", errorCode: "SMTP_STARTTLS_UNAVAILABLE" };
      }
      await writeRaw("STARTTLS\r\n");
      const tlsResp = await reader.readReply(timeoutMs);
      if (tlsResp.code !== 220) return classifySmtpCode(tlsResp.code, "STARTTLS", false);

      reader.release(false);
      try {
        writer.releaseLock();
      } catch {
        /* ignore */
      }
      socket = socket.startTls();
      reader = new SmtpLineReader(socket.readable);
      writer = socket.writable.getWriter();

      await writeRaw(`EHLO ${ehloHost}\r\n`);
      ehlo = await reader.readReply(timeoutMs);
      if (ehlo.code !== 250) return classifySmtpCode(ehlo.code, "EHLO_TLS", false);
    }

    // AUTH LOGIN if credentials are supplied
    if (cfg.username && cfg.password) {
      await writeRaw("AUTH LOGIN\r\n");
      const uChallenge = await reader.readReply(timeoutMs);
      if (uChallenge.code !== 334) return classifySmtpCode(uChallenge.code, "AUTH_INIT", false);

      await writeRaw(`${toBase64Ascii(cfg.username)}\r\n`);
      const pChallenge = await reader.readReply(timeoutMs);
      if (pChallenge.code !== 334) return classifySmtpCode(pChallenge.code, "AUTH_USER", false);

      await writeRaw(`${toBase64Ascii(cfg.password)}\r\n`);
      const authDone = await reader.readReply(timeoutMs);
      if (authDone.code !== 235) return classifySmtpCode(authDone.code, "AUTH_PASS", false);
    }

    await writeRaw(`MAIL FROM:<${built.from}>\r\n`);
    const mailResp = await reader.readReply(timeoutMs);
    if (mailResp.code !== 250) return classifySmtpCode(mailResp.code, "MAIL_FROM", false);

    await writeRaw(`RCPT TO:<${built.to}>\r\n`);
    const rcptResp = await reader.readReply(timeoutMs);
    if (rcptResp.code !== 250 && rcptResp.code !== 251) {
      return classifySmtpCode(rcptResp.code, "RCPT_TO", false);
    }

    await writeRaw("DATA\r\n");
    const dataInit = await reader.readReply(timeoutMs);
    if (dataInit.code !== 354) return classifySmtpCode(dataInit.code, "DATA", false);

    const stuffed = dotStuffSmtpBody(built.raw);
    await writeRaw(`${stuffed}\r\n.\r\n`);
    dataTerminated = true;

    const finalResp = await reader.readReply(timeoutMs);
    if (finalResp.code !== 250) {
      return classifySmtpCode(finalResp.code, "DATA_FINAL", true);
    }

    // Best-effort QUIT; acceptance is already confirmed by 250 after DATA `.`
    try {
      await writeRaw("QUIT\r\n");
    } catch {
      /* safe to ignore post-acceptance close */
    }
    return { status: "accepted", providerMessageId: built.messageId };
  } catch (err) {
    const code = err instanceof Error ? err.message : "SMTP_IO_ERROR";
    // Critical C2 guarantee: timeout or disconnect AFTER sending `\r\n.\r\n` may have already been accepted!
    if (dataTerminated) {
      return { status: "unconfirmed_outcome", errorCode: `POST_DATA_${code}` };
    }
    return { status: "retryable_failure", errorCode: code };
  } finally {
    reader?.release();
    try {
      writer?.releaseLock();
    } catch {
      /* ignore */
    }
    try {
      await socket?.close();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Default dynamic `cloudflare:sockets` loader (only called when live SMTP is explicitly enabled).
 * Kept dynamic so Node.js unit tests and Next.js builds never fail resolving `cloudflare:sockets`.
 */
async function loadCloudflareConnect(): Promise<SmtpConnectFn | null> {
  try {
    const spec = "cloudflare:sockets";
    const mod = (await import(/* webpackIgnore: true */ spec)) as { connect?: SmtpConnectFn };
    return typeof mod?.connect === "function" ? mod.connect : null;
  } catch {
    return null;
  }
}

/**
 * Fail-closed Cloudflare Workers SMTP adapter.
 * Always refuses outbound sockets while `ENABLE_EXTERNAL_DELIVERY !== 'true'`.
 * Live TLS submission requires owner SMTP approval, SPF/DKIM/DMARC verification, and
 * authenticated runtime secrets (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`).
 */
export class WorkersSmtpAdapter implements EmailTransportAdapter {
  readonly kind = "workers_smtp" as const;
  private readonly cfg: Partial<SmtpConfig>;
  private readonly connectFn?: SmtpConnectFn;

  constructor(cfg: Partial<SmtpConfig>, connectFn?: SmtpConnectFn) {
    this.cfg = cfg;
    this.connectFn = connectFn;
  }

  async send(input: EmailSendInput): Promise<EmailSendOutcome> {
    if (process.env.ENABLE_EXTERNAL_DELIVERY !== "true") {
      return { status: "permanent_failure", errorCode: "EXTERNAL_DELIVERY_DISABLED" };
    }
    const valid = validateSmtpConfig(this.cfg);
    if (!valid.ok) {
      return { status: "permanent_failure", errorCode: valid.reason || "SMTP_CONFIG_INVALID" };
    }
    const connector = this.connectFn ?? (await loadCloudflareConnect());
    if (!connector) {
      return { status: "permanent_failure", errorCode: "SMTP_SOCKET_RUNTIME_UNAVAILABLE" };
    }
    return sendOverSmtpSocket(connector, this.cfg as SmtpConfig, input);
  }
}
