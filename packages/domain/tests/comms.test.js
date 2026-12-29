'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  EVENT_CATALOG,
  isStopKeyword,
  isRenewConsentKeyword,
  renderTemplate,
  isInsideQuietHours,
  evaluateWhatsappWindow,
  computeRetryDelaySeconds,
  validateEmailAddress,
  buildMultipartEmailMessage,
  verifyWhatsappWebhookSignature,
  evaluateBroadcastAudience,
  maskPhone,
} = require('../src/comms');

test('EVENT_CATALOG includes every critical school event with valid categories', () => {
  for (const key of [
    'application.submitted',
    'student.enrolled',
    'invoice.issued',
    'payment.posted',
    'attendance.absent',
    'results.released',
    'results.reissued',
    'ptm.booked',
    'ptm.cancelled',
    'incident.urgent',
    'bot.handoff_created',
  ]) {
    assert.ok(EVENT_CATALOG[key], `Missing event ${key}`);
  }
});

test('M18: STOP and consent-renewal keywords match EN, Hinglish, and Hindi accurately', () => {
  for (const k of ['STOP', 'unsubscribe', 'opt out', 'roko', 'band karo', 'रोको', 'बंद करें']) {
    assert.equal(isStopKeyword(k), true, `Expected STOP match for ${k}`);
  }
  assert.equal(isStopKeyword('Please do not stop bus service'), false);
  for (const k of ['START', 'resume', 'shuru', 'शुरू', 'चालू']) {
    assert.equal(isRenewConsentKeyword(k), true, `Expected renew match for ${k}`);
  }
});

test('M16: renderTemplate escapes HTML, supports Hindi text, enforces allowlist & rejects forbidden variables', () => {
  const safe = renderTemplate({
    subjectTemplate: 'रिपोर्ट कार्ड: {{studentName}}',
    textTemplate: 'नमस्ते {{parentName}}, {{studentName}} का परिणाम जारी है। {{unknownVar}}',
    allowedVariables: ['studentName', 'parentName'],
    values: { studentName: 'Riya <script>alert(1)</script>', parentName: 'Meera' },
  });
  assert.equal(safe.ok, true);
  assert.ok(safe.text.includes('नमस्ते Meera'));
  assert.ok(!safe.html.includes('<script>'));
  assert.ok(safe.html.includes('&lt;script&gt;'));
  assert.deepEqual(safe.missingVariables, ['unknownVar']);

  const bad = renderTemplate({
    subjectTemplate: 'Receipt',
    textTemplate: 'UTR {{fullUtr}} OTP {{otp}}',
    allowedVariables: ['fullUtr', 'otp'],
    values: { fullUtr: '123456789012', otp: '999999' },
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.rejectedVariables.includes('fullUtr'));
  assert.ok(bad.rejectedVariables.includes('otp'));
  assert.ok(!bad.text.includes('123456789012'));
  assert.ok(!bad.text.includes('999999'));
});

test('M15: quiet hours handle midnight crossover in IST and urgent bypasses quiet hours', () => {
  const lateIst = new Date('2026-07-15T17:00:00Z'); // 22:30 IST
  const earlyIst = new Date('2026-07-15T01:00:00Z'); // 06:30 IST
  const noonIst = new Date('2026-07-15T06:30:00Z'); // 12:00 IST
  assert.equal(isInsideQuietHours(lateIst, '21:00', '07:00', 'service'), true);
  assert.equal(isInsideQuietHours(earlyIst, '21:00', '07:00', 'service'), true);
  assert.equal(isInsideQuietHours(noonIst, '21:00', '07:00', 'service'), false);
  assert.equal(isInsideQuietHours(lateIst, '21:00', '07:00', 'urgent'), false);
});

test('M18: WhatsApp customer-service window enforces before / at / after 24h boundary', () => {
  const inbound = new Date('2026-07-15T10:00:00Z');
  assert.equal(evaluateWhatsappWindow(inbound, new Date('2026-07-16T09:59:59Z'), 24).open, true);
  assert.equal(evaluateWhatsappWindow(inbound, new Date('2026-07-16T10:00:00Z'), 24).open, false);
  assert.equal(evaluateWhatsappWindow(inbound, new Date('2026-07-16T10:00:01Z'), 24).requiresApprovedTemplate, true);
  assert.equal(evaluateWhatsappWindow(null, inbound, 24).requiresApprovedTemplate, true);
});

test('M16: SMTP MIME builder rejects header injection and builds Unicode multipart message', () => {
  assert.equal(validateEmailAddress('office@skpsps.in'), 'office@skpsps.in');
  assert.equal(validateEmailAddress('bad\r\nBcc: evil@x.com'), null);
  assert.throws(() => buildMultipartEmailMessage({ from: 'office@skpsps.in', to: 'a@b.com', subject: 'Hi\r\nBcc: x@y.com', text: 'Body', html: '<p>Body</p>' }));
  const msg = buildMultipartEmailMessage({
    from: 'office@skpsps.in',
    replyTo: 'help@skpsps.in',
    to: 'parent@example.invalid',
    subject: 'विद्यालय सूचना — Holiday Notice',
    text: 'कल विद्यालय बंद रहेगा।',
    html: '<p>कल विद्यालय बंद रहेगा।</p>',
  });
  assert.match(msg.raw, /multipart\/alternative/);
  assert.match(msg.raw, /Message-ID: </);
  assert.match(msg.raw, /=\?UTF-8\?B\?/);
});

test('M17: Web Crypto HMAC-SHA256 verifies valid WhatsApp webhook signature and rejects tamper', async () => {
  const appSecret = 'test-webhook-secret-xyz';
  const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
  const crypto = require('node:crypto');
  const signatureHeader = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  assert.equal(await verifyWhatsappWebhookSignature({ rawBody, signatureHeader, appSecret }), true);
  assert.equal(await verifyWhatsappWebhookSignature({ rawBody: rawBody + ' ', signatureHeader, appSecret }), false);
  assert.equal(await verifyWhatsappWebhookSignature({ rawBody, signatureHeader: 'sha256=deadbeef', appSecret }), false);
});

test('M20: 500-recipient campaign yields 450 external eligible, 50 excluded, 500 in-app eligible', () => {
  const recipients = [];
  for (let i = 0; i < 500; i++) {
    recipients.push({
      profileId: `p-${i}`,
      optedOut: i < 30,
      destinationValid: i >= 30 && i < 50 ? false : true,
    });
  }
  const res = evaluateBroadcastAudience(recipients);
  assert.equal(res.inAppEligibleCount, 500);
  assert.equal(res.externalEligibleCount, 450);
  assert.equal(res.externalExcludedCount, 50);
  assert.equal(res.excludedReasons.opt_out, 30);
  assert.equal(res.excludedReasons.invalid_destination, 20);
});

test('retry backoff grows with cap and maskPhone hides full phone number', () => {
  const d1 = computeRetryDelaySeconds(1, 0.5);
  const d4 = computeRetryDelaySeconds(4, 0.5);
  const d9 = computeRetryDelaySeconds(9, 0.5);
  assert.ok(d4 > d1);
  assert.ok(d9 <= 3600 * 1.25);
  assert.equal(maskPhone('+91 98765 43210'), '********3210');
});
