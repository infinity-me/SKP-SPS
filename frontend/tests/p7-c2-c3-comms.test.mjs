import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { Readable, Writable } from "node:stream";
import {
  WorkersSmtpAdapter,
  dotStuffSmtpBody,
  sendOverSmtpSocket,
  validateSmtpConfig,
} from "../src/server/comms/smtp-adapter.ts";
import {
  createOfficialWhatsappSender,
  mapApprovedWhatsappTemplate,
} from "../src/server/comms/whatsapp-sender.ts";

/** Wraps a loopback `node:net.Socket` into the `cloudflare:sockets`-compatible `SmtpSocketLike` contract. */
function makeLoopbackConnect(opts = {}) {
  return async (address) => {
    assert.equal(address.hostname, "127.0.0.1", "Test sink must be strictly loopback");
    const rawSock = await new Promise((resolve, reject) => {
      const s = net.connect({ host: "127.0.0.1", port: address.port }, () => resolve(s));
      s.once("error", reject);
    });
    const toLike = (sock) => ({
      readable: Readable.toWeb(sock),
      writable: Writable.toWeb(sock),
      startTls: opts.simulateStartTls
        ? () => {
            // Mirror cloudflare:sockets startTls(): reuse stream on loopback test double
            return toLike(sock);
          }
        : undefined,
      close: () =>
        new Promise((resolve) => {
          if (sock.destroyed) return resolve();
          sock.once("close", resolve);
          sock.destroy();
        }),
    });
    return toLike(rawSock);
  };
}

/** Spawns a tiny scripted SMTP sink on 127.0.0.1:0 */
async function startSmtpSink(mode) {
  const captured = { commands: [], data: "" };
  const server = net.createServer((sock) => {
    sock.on("error", () => {});
    sock.write("220 skp-sink.local ESMTP ready\r\n");
    let inData = false;
    let buf = "";
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      while (true) {
        const idx = buf.indexOf("\r\n");
        if (idx === -1) break;
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            if (mode === "post_data_timeout") {
              // Silent stall after DATA `.` to prove unconfirmed_outcome!
              return;
            }
            if (mode === "data_451") {
              sock.write("451 Temporary local problem\r\n");
              return;
            }
            if (mode === "data_550") {
              sock.write("550 Mailbox unavailable\r\n");
              return;
            }
            sock.write("250 2.0.0 OK queued\r\n");
            return;
          }
          captured.data += `${line}\r\n`;
          continue;
        }
        captured.commands.push(line);
        if (line.startsWith("EHLO")) {
          if (mode === "starttls") sock.write("250-skp-sink.local\r\n250 STARTTLS\r\n");
          else sock.write("250-skp-sink.local\r\n250 AUTH LOGIN\r\n");
        } else if (line === "STARTTLS") {
          sock.write("220 Go ahead\r\n");
        } else if (line === "AUTH LOGIN") {
          sock.write("334 VXNlcm5hbWU6\r\n");
        } else if (captured.commands.includes("AUTH LOGIN") && !captured.commands.some((c) => c === "MAIL FROM:" || c.startsWith("MAIL FROM:"))) {
          if (line === Buffer.from("user@skp.local").toString("base64")) sock.write("334 UGFzc3dvcmQ6\r\n");
          else sock.write("235 Authentication successful\r\n");
        } else if (line.startsWith("MAIL FROM:")) {
          sock.write("250 OK\r\n");
        } else if (line.startsWith("RCPT TO:")) {
          if (mode === "rcpt_550") sock.write("550 User unknown\r\n");
          else if (mode === "rcpt_450") sock.write("450 Try again later\r\n");
          else sock.write("250 OK\r\n");
        } else if (line === "DATA") {
          inData = true;
          sock.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (line === "QUIT") {
          sock.write("221 Bye\r\n");
          sock.end();
        }
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return { server, port, captured, close: () => new Promise((r) => server.close(r)) };
}

test("C2: dot-stuffing escapes leading periods per RFC 5321", () => {
  const out = dotStuffSmtpBody("Hello\n.leading\r\n..double\nnormal");
  assert.equal(out, "Hello\r\n..leading\r\n...double\r\nnormal");
});

test("C2: WorkersSmtpAdapter stays strictly fail-closed when ENABLE_EXTERNAL_DELIVERY != true", async () => {
  const prev = process.env.ENABLE_EXTERNAL_DELIVERY;
  delete process.env.ENABLE_EXTERNAL_DELIVERY;
  try {
    let called = false;
    const adapter = new WorkersSmtpAdapter(
      { host: "smtp.example.com", port: 587, secure: false, from: "noreply@skpsps.in" },
      async () => {
        called = true;
        throw new Error("Should never open socket");
      }
    );
    const res = await adapter.send({
      from: "noreply@skpsps.in",
      to: "parent@example.com",
      subject: "Test",
      text: "Hello",
      html: "<p>Hello</p>",
    });
    assert.deepEqual(res, { status: "permanent_failure", errorCode: "EXTERNAL_DELIVERY_DISABLED" });
    assert.equal(called, false);
  } finally {
    if (prev !== undefined) process.env.ENABLE_EXTERNAL_DELIVERY = prev;
  }
});

test("C2: validateSmtpConfig rejects port 25 and non-TLS port 465", () => {
  assert.equal(validateSmtpConfig({ host: "smtp.skp.in", port: 25, secure: false, from: "a@skp.in" }).ok, false);
  assert.equal(validateSmtpConfig({ host: "smtp.skp.in", port: 465, secure: false, from: "a@skp.in" }).ok, false);
  assert.equal(validateSmtpConfig({ host: "smtp.skp.in", port: 465, secure: true, from: "a@skp.in" }).ok, true);
  assert.equal(validateSmtpConfig({ host: "smtp.skp.in", port: 587, secure: false, from: "a@skp.in" }).ok, true);
});

test("C2: loopback SMTP sink exercises happy path, AUTH LOGIN, STARTTLS, 4xx, 5xx, CRLF injection, and post-DATA timeout", async () => {
  // Note: Node validates port 587/465 in validateSmtpConfig, so pass port 587 and map connectFn to sink.port!
  const mapConnect = (sinkPort, opts) => async (addr) => {
    return makeLoopbackConnect(opts)({ hostname: "127.0.0.1", port: sinkPort });
  };
  const baseCfg = { host: "127.0.0.1", port: 587, secure: false, from: "noreply@skpsps.in", username: "user@skp.local", password: "test-password", commandTimeoutMs: 400 };
  const baseMsg = { from: "noreply@skpsps.in", to: "family@example.com", subject: "Notice", text: "Line 1\n.dotline", html: "<p>Line 1</p>" };

  // 1. Happy path w/ STARTTLS + AUTH LOGIN + dot-stuffing
  const okSink = await startSmtpSink("starttls");
  try {
    const res = await sendOverSmtpSocket(mapConnect(okSink.port, { simulateStartTls: true }), baseCfg, baseMsg);
    assert.equal(res.status, "accepted");
    assert.ok(okSink.captured.commands.includes("STARTTLS"));
    assert.ok(okSink.captured.commands.includes("AUTH LOGIN"));
    assert.ok(okSink.captured.data.includes("\r\n..dotline\r\n"), "Leading dot must be stuffed");
  } finally {
    await okSink.close();
  }

  // 2. CRLF header injection rejected before socket opens
  let socketOpened = false;
  const injRes = await sendOverSmtpSocket(
    async () => {
      socketOpened = true;
      throw new Error("boom");
    },
    baseCfg,
    { ...baseMsg, subject: "Bad\r\nBcc: evil@attacker.com" }
  );
  assert.deepEqual(injRes, { status: "permanent_failure", errorCode: "INVALID_EMAIL_OR_HEADER" });
  assert.equal(socketOpened, false);

  // 3. Temporary 451 -> retryable_failure
  const s451 = await startSmtpSink("data_451");
  try {
    const res = await sendOverSmtpSocket(mapConnect(s451.port), { ...baseCfg, secure: true, port: 465 }, baseMsg);
    assert.equal(res.status, "retryable_failure");
    assert.equal(res.errorCode, "SMTP_451_TEMP");
  } finally {
    await s451.close();
  }

  // 4. Hard 550 -> bounced
  const s550 = await startSmtpSink("data_550");
  try {
    const res = await sendOverSmtpSocket(mapConnect(s550.port), { ...baseCfg, secure: true, port: 465 }, baseMsg);
    assert.equal(res.status, "bounced");
    assert.equal(res.errorCode, "SMTP_550_BOUNCE");
  } finally {
    await s550.close();
  }

  // 5. Post-DATA-dot silent timeout -> unconfirmed_outcome (critical anti-double-send safety!)
  const sTo = await startSmtpSink("post_data_timeout");
  try {
    const res = await sendOverSmtpSocket(mapConnect(sTo.port), { ...baseCfg, secure: true, port: 465, commandTimeoutMs: 300 }, baseMsg);
    assert.equal(res.status, "unconfirmed_outcome");
    assert.match(res.errorCode, /^POST_DATA_/);
  } finally {
    await sTo.close();
  }
});

test("C3: Official Meta WhatsApp sender maps approved templates, rejects unapproved proactive templates, and handles AbortError as unconfirmed_outcome", async () => {
  assert.equal(mapApprovedWhatsappTemplate("attendance.absent")?.metaName, "skp_attendance_notice_v1");
  assert.equal(mapApprovedWhatsappTemplate("unknown.freeform"), null);

  // Disabled without injected test fetch
  const closed = createOfficialWhatsappSender({ phoneNumberId: "123", accessToken: "tok" });
  const closedRes = await closed({ destinationHash: null, recipientPhoneE164: "+919876543210", text: "Hi", templateName: "notice.general", category: "transactional" });
  assert.deepEqual(closedRes, { status: "permanent_failure", errorCode: "EXTERNAL_DELIVERY_DISABLED" });

  // Reject unapproved template for non-service reply
  const calls = [];
  const sender = createOfficialWhatsappSender(
    {
      phoneNumberId: "999",
      businessAccountId: "biz1",
      accessToken: "test-tok",
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) });
        return new Response(JSON.stringify({ messages: [{ id: "wamid.TEST1" }] }), { status: 200 });
      },
    },
    { allowInjectedFetchForTests: true }
  );
  const badTpl = await sender({ destinationHash: null, recipientPhoneE164: "+919876543210", text: "Hi", templateName: "unapproved.key", category: "transactional" });
  assert.equal(badTpl.errorCode, "WHATSAPP_TEMPLATE_UNAPPROVED");
  assert.equal(calls.length, 0);

  // Valid approved template
  const okRes = await sender({ destinationHash: null, recipientPhoneE164: "+919876543210", text: "Hi", templateName: "attendance.absent", templateLanguage: "hi", templateParameters: ["12 May"], category: "transactional" });
  assert.deepEqual(okRes, { status: "accepted", providerMessageId: "wamid.TEST1" });
  assert.equal(calls[0].body.type, "template");
  assert.equal(calls[0].body.template.name, "skp_attendance_notice_v1");

  // Post-dispatch timeout -> unconfirmed_outcome
  const timeoutSender = createOfficialWhatsappSender(
    {
      phoneNumberId: "999",
      accessToken: "test-tok",
      fetchImpl: async () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      },
    },
    { allowInjectedFetchForTests: true }
  );
  const toRes = await timeoutSender({ destinationHash: null, recipientPhoneE164: "+919876543210", text: "Hi", templateName: "notice.general", category: "transactional" });
  assert.equal(toRes.status, "unconfirmed_outcome");
});
