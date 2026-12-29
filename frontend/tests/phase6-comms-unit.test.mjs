import test from "node:test";
import assert from "node:assert/strict";
import { RecordingEmailAdapter, validateSmtpConfig, WorkersSmtpAdapter } from "../src/server/comms/smtp-adapter.ts";
import { verifyWhatsappChallenge, parseWhatsappPayload } from "../src/server/comms/whatsapp-adapter.ts";

test("SMTP config validator blocks outbound port 25 and unencrypted 465", () => {
  assert.equal(validateSmtpConfig({ host: "smtp.example.invalid", port: 25, secure: false, from: "office@skpsps.in" }).ok, false);
  assert.equal(validateSmtpConfig({ host: "smtp.example.invalid", port: 465, secure: false, from: "office@skpsps.in" }).ok, false);
  assert.equal(validateSmtpConfig({ host: "smtp.example.invalid", port: 465, secure: true, from: "bad addr" }).ok, false);
  assert.equal(validateSmtpConfig({ host: "smtp.example.invalid", port: 587, secure: true, from: "office@skpsps.in" }).ok, true);
});

test("RecordingEmailAdapter records valid MIME with zero network and rejects CRLF header injection", async () => {
  const adapter = new RecordingEmailAdapter();
  const okRes = await adapter.send({
    from: "office@skpsps.in",
    to: "parent@example.invalid",
    subject: "स्कूल सूचना",
    text: "नमस्ते",
    html: "<p>नमस्ते</p>",
  });
  assert.equal(okRes.status, "accepted");
  assert.equal(adapter.sent.length, 1);

  const badRes = await adapter.send({
    from: "office@skpsps.in",
    to: "parent@example.invalid",
    subject: "Bad\r\nBcc: x@y.com",
    text: "Hi",
    html: "<p>Hi</p>",
  });
  assert.equal(badRes.status, "permanent_failure");
  assert.equal(adapter.sent.length, 1);
});

test("WorkersSmtpAdapter fails closed when ENABLE_EXTERNAL_DELIVERY is not true", async () => {
  const prev = process.env.ENABLE_EXTERNAL_DELIVERY;
  process.env.ENABLE_EXTERNAL_DELIVERY = "false";
  try {
    const adapter = new WorkersSmtpAdapter({ host: "smtp.example.invalid", port: 587, secure: true, from: "office@skpsps.in" });
    const res = await adapter.send({
      from: "office@skpsps.in",
      to: "parent@example.invalid",
      subject: "Test",
      text: "Body",
      html: "<p>Body</p>",
    });
    assert.equal(res.status, "permanent_failure");
    assert.equal(res.errorCode, "EXTERNAL_DELIVERY_DISABLED");
  } finally {
    if (prev === undefined) delete process.env.ENABLE_EXTERNAL_DELIVERY;
    else process.env.ENABLE_EXTERNAL_DELIVERY = prev;
  }
});

test("WhatsApp challenge fails closed when unconfigured and validates configured token", () => {
  assert.equal(verifyWhatsappChallenge({ mode: "subscribe", token: "x", challenge: "c" }, {}).status, 503);
  const cfg = { verifyToken: "tok-123", schoolId: "sch-1" };
  assert.equal(verifyWhatsappChallenge({ mode: "subscribe", token: "wrong", challenge: "c" }, cfg).status, 403);
  const ok = verifyWhatsappChallenge({ mode: "subscribe", token: "tok-123", challenge: "12345" }, cfg);
  assert.equal(ok.status, 200);
  assert.equal(ok.body, "12345");
});

test("WhatsApp payload parser extracts inbound message + status updates without keeping raw phone numbers", async () => {
  const events = await parseWhatsappPayload({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "biz-1",
        changes: [
          {
            value: {
              metadata: { phone_number_id: "phone-1" },
              messages: [{ id: "wamid.1", from: "919876543210", timestamp: "1784110000", type: "text", text: { body: "STOP" } }],
              statuses: [{ id: "wamid.1", recipient_id: "919876543210", status: "read", timestamp: "1784110010" }],
            },
          },
        ],
      },
    ],
  });
  assert.equal(events.length, 2);
  assert.equal(events[0].eventKind, "inbound_message");
  assert.equal(events[0].textBody, "STOP");
  assert.ok(!JSON.stringify(events).includes("9876543210"), "Raw phone must never persist in normalized events");
  assert.equal(events[1].eventKind, "status_update");
  assert.equal(events[1].statusValue, "read");
});
