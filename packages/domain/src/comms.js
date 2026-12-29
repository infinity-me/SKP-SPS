'use strict';

/**
 * Shared pure communication domain utilities for SKP School OS 2.0 (Phase 6).
 * Zero network I/O, zero Node-only SMTP deps — 100% compatible with Node & Cloudflare Workers.
 */

const EVENT_CATALOG = Object.freeze({
  'application.submitted': { category: 'service', requiredScope: null, defaultChannels: ['in_app'], allowExternal: true },
  'application.status_changed': { category: 'service', requiredScope: null, defaultChannels: ['in_app'], allowExternal: true },
  'student.enrolled': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: true },
  'guardian.link_revoked': { category: 'service', requiredScope: null, defaultChannels: ['in_app'], allowExternal: false },
  'invoice.issued': { category: 'service', requiredScope: 'finance', defaultChannels: ['in_app'], allowExternal: true },
  'claim.submitted': { category: 'service', requiredScope: 'finance', defaultChannels: ['in_app'], allowExternal: true },
  'claim.clarification_requested': { category: 'service', requiredScope: 'finance', defaultChannels: ['in_app'], allowExternal: true },
  'payment.posted': { category: 'service', requiredScope: 'finance', defaultChannels: ['in_app'], allowExternal: true },
  'payment.reversed': { category: 'service', requiredScope: 'finance', defaultChannels: ['in_app'], allowExternal: true },
  'refund.posted': { category: 'service', requiredScope: 'finance', defaultChannels: ['in_app'], allowExternal: true },
  'destination.changed': { category: 'urgent', requiredScope: null, defaultChannels: ['in_app'], allowExternal: true },
  'attendance.absent': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: true },
  'attendance.corrected': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: true },
  'assignment.published': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: false },
  'assignment.returned': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: false },
  'results.released': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: true },
  'results.reissued': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: true },
  'ptm.booked': { category: 'service', requiredScope: 'ptm', defaultChannels: ['in_app'], allowExternal: true },
  'ptm.rescheduled': { category: 'service', requiredScope: 'ptm', defaultChannels: ['in_app'], allowExternal: true },
  'ptm.cancelled': { category: 'service', requiredScope: 'ptm', defaultChannels: ['in_app'], allowExternal: true },
  'leave.decided': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: false },
  'consent.published': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: false },
  'class.notice': { category: 'service', requiredScope: 'academic', defaultChannels: ['in_app'], allowExternal: true },
  'incident.urgent': { category: 'urgent', requiredScope: null, defaultChannels: ['in_app'], allowExternal: true },
  'bot.handoff_created': { category: 'service', requiredScope: null, defaultChannels: ['in_app'], allowExternal: false },
});

const FORBIDDEN_TEMPLATE_VARS = new Set([
  'password', 'otp', 'token', 'secret', 'utr', 'fullutr', 'full_utr',
  'accountnumber', 'account_number', 'bankref', 'bank_ref', 'balance', 'balancepaise',
  'pdfurl', 'pdf_url', 'signedurl', 'signed_url', 'aadhaar',
]);

const STOP_KEYWORDS_EXACT = new Set([
  'stop', 'unsubscribe', 'optout', 'opt out', 'cancel', 'end', 'quit',
  'roko', 'roken', 'band', 'band karo', 'message band',
  'रोकें', 'रोको', 'बंद', 'बंद करें', 'संदेश बंद',
]);

const RENEW_CONSENT_EXACT = new Set([
  'start', 'subscribe', 'resume', 'unstop', 'shuru', 'chalu', 'शुरू', 'चालू',
]);

function normalizeKeyword(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/[?!.,;:()[\]{}"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isStopKeyword(text) {
  const norm = normalizeKeyword(text);
  return STOP_KEYWORDS_EXACT.has(norm);
}

function isRenewConsentKeyword(text) {
  const norm = normalizeKeyword(text);
  return RENEW_CONSENT_EXACT.has(norm);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripControlChars(value) {
  return String(value ?? '').replace(/[\r\n\u0000-\u001F\u007F]/g, ' ').trim();
}

/**
 * Renders a bilingual template safely with strict variable allowlist + HTML escaping.
 * Never embeds credentials, OTPs, full UTRs, account numbers, balances, or signed URLs.
 */
function renderTemplate({ subjectTemplate = '', textTemplate = '', htmlTemplate = '', allowedVariables = [], values = {}, fallbackText = 'Please sign in to the SKP school portal for details.' }) {
  const allow = new Set((allowedVariables || []).map((v) => String(v).trim()));
  const missing = [];
  const rejected = [];

  for (const key of Object.keys(values || {})) {
    if (FORBIDDEN_TEMPLATE_VARS.has(key.toLowerCase())) {
      rejected.push(key);
    }
  }

  const resolveVar = (rawKey, forHtml) => {
    const key = String(rawKey).trim();
    if (FORBIDDEN_TEMPLATE_VARS.has(key.toLowerCase())) {
      if (!rejected.includes(key)) rejected.push(key);
      return '';
    }
    if (!allow.has(key)) {
      if (!missing.includes(key)) missing.push(key);
      return '';
    }
    const rawVal = values?.[key];
    if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
      if (!missing.includes(key)) missing.push(key);
      return '';
    }
    const clean = String(rawVal).slice(0, 600);
    return forHtml ? escapeHtml(clean) : clean.replace(/[\r\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  };

  const replaceTokens = (tpl, forHtml) =>
    String(tpl ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => resolveVar(k, forHtml));

  const subject = stripControlChars(replaceTokens(subjectTemplate, false)).slice(0, 180);
  const rawText = replaceTokens(textTemplate || fallbackText, false).trim();
  const text = rawText || fallbackText;
  const html = htmlTemplate
    ? replaceTokens(htmlTemplate, true)
    : `<div style="font-family:sans-serif;line-height:1.5;color:#172B40"><p>${escapeHtml(text).replace(/\n/g, '<br>')}</p></div>`;

  return {
    subject,
    text,
    html,
    missingVariables: missing,
    rejectedVariables: rejected,
    ok: rejected.length === 0,
  };
}

function parseHhMmToMinutes(hhmm) {
  const m = String(hhmm || '').match(/^(\d{2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Checks whether `now` in Asia/Kolkata falls inside quiet hours (supports midnight crossover, e.g. 21:00 -> 07:00).
 */
function isInsideQuietHours(now = new Date(), startHhMm = '21:00', endHhMm = '07:00', category = 'service') {
  if (category === 'urgent') return false;
  const start = parseHhMmToMinutes(startHhMm);
  const end = parseHhMmToMinutes(endHhMm);
  if (start === null || end === null || start === end) return false;

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const cur = (hh % 24) * 60 + mm;

  if (start < end) return cur >= start && cur < end;
  // Midnight crossover: e.g. 21:00..07:00
  return cur >= start || cur < end;
}

/**
 * Evaluates official WhatsApp Business customer-service reply window with injectable clock.
 */
function evaluateWhatsappWindow(lastInboundAt, now = new Date(), windowHours = 24) {
  if (!lastInboundAt) {
    return { open: false, requiresApprovedTemplate: true, expiresAt: null, remainingMs: 0 };
  }
  const inboundMs = new Date(lastInboundAt).getTime();
  if (!Number.isFinite(inboundMs)) {
    return { open: false, requiresApprovedTemplate: true, expiresAt: null, remainingMs: 0 };
  }
  const expiresMs = inboundMs + Math.max(1, windowHours) * 3600_000;
  const remainingMs = expiresMs - now.getTime();
  const open = remainingMs > 0;
  return {
    open,
    requiresApprovedTemplate: !open,
    expiresAt: new Date(expiresMs).toISOString(),
    remainingMs: Math.max(0, remainingMs),
  };
}

function computeRetryDelaySeconds(attemptNo, { baseSeconds = 30, capSeconds = 3600, jitterRatio = 0.2, randomValue = 0.5 } = {}) {
  const exp = Math.min(capSeconds, baseSeconds * Math.pow(2, Math.max(0, attemptNo - 1)));
  const clampedRand = Math.min(1, Math.max(0, randomValue));
  const factor = 1 + (clampedRand * 2 - 1) * jitterRatio;
  return Math.max(5, Math.min(capSeconds, Math.round(exp * factor)));
}

const SIMPLE_EMAIL_RE = /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/;

function validateEmailAddress(raw) {
  const val = String(raw ?? '').trim();
  if (!val || val.length > 254 || /[\r\n]/.test(val)) return null;
  if (!SIMPLE_EMAIL_RE.test(val)) return null;
  return val.toLowerCase();
}

function encodeMimeHeaderUtf8(value) {
  const clean = stripControlChars(value);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const b64 = typeof Buffer !== 'undefined'
    ? Buffer.from(clean, 'utf8').toString('base64')
    : btoa(String.fromCharCode(...new TextEncoder().encode(clean)));
  return `=?UTF-8?B?${b64}?=`;
}

/**
 * Builds a single-recipient RFC 5322 multipart/alternative email payload with injection guards.
 * Never allows recipient lists, BCC leakage, or CRLF injection.
 */
function buildMultipartEmailMessage({ from, replyTo, to, subject, text, html, messageId, department }) {
  const safeFrom = validateEmailAddress(from);
  const safeTo = validateEmailAddress(to);
  const safeReplyTo = replyTo ? validateEmailAddress(replyTo) : safeFrom;
  if (!safeFrom || !safeTo || !safeReplyTo) {
    throw new Error('INVALID_EMAIL_ADDRESS');
  }
  if (/[\r\n\u0000]/.test(String(subject ?? '')) || /[\r\n\u0000]/.test(String(department ?? '')) || /[\r\n\u0000]/.test(String(messageId ?? ''))) {
    throw new Error('HEADER_INJECTION_REJECTED');
  }
  const safeMsgId = stripControlChars(messageId || `<${crypto.randomUUID()}@skpsps.in>`).replace(/[^a-zA-Z0-9.@<>_-]/g, '');
  const boundary = `skp_alt_${crypto.randomUUID().replace(/-/g, '')}`;
  const encodedSubject = encodeMimeHeaderUtf8(subject || 'SKP Sainik Public School Notification');
  const deptHeader = department ? `X-SKP-Department: ${stripControlChars(department).slice(0, 48)}\r\n` : '';

  const headers = [
    `From: ${safeFrom}`,
    `To: ${safeTo}`,
    `Reply-To: ${safeReplyTo}`,
    `Subject: ${encodedSubject}`,
    `Message-ID: ${safeMsgId.startsWith('<') ? safeMsgId : `<${safeMsgId}>`}`,
    `MIME-Version: 1.0`,
    `Auto-Submitted: auto-generated`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].join('\r\n') + '\r\n' + deptHeader;

  const safeText = String(text ?? '').replace(/\r?\n/g, '\r\n');
  const safeHtml = String(html ?? '').replace(/\r?\n/g, '\r\n');

  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    safeText,
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    safeHtml,
    `--${boundary}--`,
    '',
  ].join('\r\n');

  return { to: safeTo, from: safeFrom, replyTo: safeReplyTo, messageId: safeMsgId, raw: `${headers}\r\n${body}` };
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verifies Meta WhatsApp `X-Hub-Signature-256: sha256=<hex>` against the exact raw request bytes
 * using Web Crypto (works identically in Node 24 and Cloudflare Workers).
 */
async function verifyWhatsappWebhookSignature({ rawBody, signatureHeader, appSecret }) {
  if (!appSecret || typeof appSecret !== 'string' || !signatureHeader || typeof signatureHeader !== 'string') {
    return false;
  }
  const m = signatureHeader.trim().match(/^sha256=([0-9a-fA-F]{64})$/);
  if (!m) return false;
  const expectedHex = m[1].toLowerCase();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const bytes = typeof rawBody === 'string' ? enc.encode(rawBody) : rawBody;
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes));
  const actualHex = Array.from(sig).map((b) => b.toString(16).padStart(2, '0')).join('');
  return timingSafeEqualHex(actualHex, expectedHex);
}

/**
 * Evaluates a broadcast audience into in-app eligible vs external eligible & excluded reasons.
 * Guarantees M20 exact arithmetic (e.g. 500 total -> 30 opt-outs + 20 invalid = 450 ext, 50 excluded, 500 in-app).
 */
function evaluateBroadcastAudience(recipients = []) {
  const seen = new Set();
  const inAppEligible = [];
  const externalEligible = [];
  const excludedReasons = { opt_out: 0, invalid_destination: 0, suppressed: 0, revoked_access: 0, duplicate: 0 };

  for (const r of recipients) {
    if (!r || !r.profileId) continue;
    if (seen.has(r.profileId)) {
      excludedReasons.duplicate++;
      continue;
    }
    seen.add(r.profileId);

    if (r.accessRevoked) {
      excludedReasons.revoked_access++;
      continue;
    }
    inAppEligible.push(r.profileId);

    if (r.suppressed) {
      excludedReasons.suppressed++;
      continue;
    }
    if (r.optedOut) {
      excludedReasons.opt_out++;
      continue;
    }
    if (r.destinationValid === false) {
      excludedReasons.invalid_destination++;
      continue;
    }
    externalEligible.push(r.profileId);
  }

  const externalExcludedCount =
    excludedReasons.opt_out + excludedReasons.suppressed + excludedReasons.invalid_destination;

  return {
    inAppEligibleCount: inAppEligible.length,
    externalEligibleCount: externalEligible.length,
    externalExcludedCount,
    excludedReasons,
    inAppRecipients: inAppEligible,
    externalRecipients: externalEligible,
  };
}

/**
 * Masks sensitive contact values before storage in logs / handoff queues (never logs full phone/email!).
 */
function maskPhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value ?? ''));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest).map((b) => b.toString(16).padStart(2, '0')).join('');
}

module.exports = {
  EVENT_CATALOG,
  FORBIDDEN_TEMPLATE_VARS,
  isStopKeyword,
  isRenewConsentKeyword,
  escapeHtml,
  renderTemplate,
  isInsideQuietHours,
  evaluateWhatsappWindow,
  computeRetryDelaySeconds,
  validateEmailAddress,
  encodeMimeHeaderUtf8,
  buildMultipartEmailMessage,
  verifyWhatsappWebhookSignature,
  evaluateBroadcastAudience,
  maskPhone,
  sha256Hex,
};
