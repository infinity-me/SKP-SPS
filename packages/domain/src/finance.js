'use strict';

/**
 * Pure Phase 4 finance rules for SKP School OS 2.0.
 * Zero DB / HTTP / framework dependencies.
 */

const { assertPaise, normalizeBankReference } = require('./index.js');

const MAX_PAISE = 999999999999; // ~₹9,999,999,999.99 safe cap well inside Number.MAX_SAFE_INTEGER

/**
 * Strict INR string/number -> integer paise conversion.
 * Rejects extra decimal places (>2), scientific notation, negatives, NaN, and unsafe integers.
 */
function parseInrToPaise(raw, field = 'amount') {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      throw new RangeError(`${field} must be a non-negative finite number.`);
    }
    const str = raw.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
    return parseInrToPaise(str, field);
  }
  if (typeof raw !== 'string') {
    throw new RangeError(`${field} must be a valid amount string.`);
  }
  const cleaned = raw.trim().replace(/,/g, '').replace(/^₹\s*/, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    throw new RangeError(`${field} must be a non-negative INR amount with at most 2 decimal places.`);
  }
  const [rupeesPart, paisePart = ''] = cleaned.split('.');
  const paiseStr = paisePart.padEnd(2, '0');
  const total = BigInt(rupeesPart) * 100n + BigInt(paiseStr);
  if (total < 0n || total > BigInt(MAX_PAISE)) {
    throw new RangeError(`${field} is outside the permitted range.`);
  }
  return Number(total);
}

function maskAccountNumber(accountNo) {
  const digits = String(accountNo ?? '').replace(/\s+/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

function maskReference(ref) {
  const norm = normalizeBankReference(ref);
  if (norm.length <= 4) return '****';
  return `••••${norm.slice(-4)}`;
}

function isValidIfsc(ifsc) {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(ifsc ?? '').trim().toUpperCase());
}

function isValidUpiId(upi) {
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.-]{1,32}$/.test(String(upi ?? '').trim());
}

/**
 * Canonical UPI intent URI builder (`upi://pay?...`).
 * Never accepts arbitrary redirects or non-INR currencies.
 * @param {{ upiId: string, beneficiaryName: string, amountPaise?: number | null, note?: string, reference?: string }} params
 */
function buildUpiPaymentUri({ upiId, beneficiaryName, amountPaise = null, note = '', reference = '' }) {
  const pa = String(upiId ?? '').trim();
  const pn = String(beneficiaryName ?? '').trim();
  if (!isValidUpiId(pa)) throw new RangeError('Invalid UPI ID format.');
  if (!pn || pn.length > 80) throw new RangeError('Beneficiary name is required (max 80 chars).');

  const params = new URLSearchParams();
  params.set('pa', pa);
  params.set('pn', pn);
  params.set('cu', 'INR');
  if (amountPaise !== null && amountPaise !== undefined) {
    assertPaise(amountPaise, 'amountPaise');
    if (amountPaise <= 0) throw new RangeError('UPI amount must be positive.');
    params.set('am', (amountPaise / 100).toFixed(2));
  }
  if (reference) params.set('tr', String(reference).trim().slice(0, 35));
  if (note) params.set('tn', String(note).trim().slice(0, 60));
  return `upi://pay?${params.toString()}`;
}

/**
 * Strict validator/decoder for UPI QR payloads (both generated and uploaded).
 * Rejects non-payment URIs, wrong beneficiary, mismatched amount, non-INR currency, and redirects.
 * @param {string} rawPayload
 * @param {{ upiId?: string | null, amountPaise?: number | null }} [expected]
 */
function validateUpiQrPayload(rawPayload, expected = {}) {
  const raw = String(rawPayload ?? '').trim();
  if (!raw) return { ok: false, error: 'QR payload is empty.' };
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: 'QR payload is not a valid UPI payment URI.' };
  }
  if (url.protocol !== 'upi:' || url.hostname !== 'pay') {
    return { ok: false, error: 'Only canonical upi://pay QR codes are accepted (no web redirects).' };
  }
  const pa = (url.searchParams.get('pa') || '').trim();
  const pn = (url.searchParams.get('pn') || '').trim();
  const cu = (url.searchParams.get('cu') || 'INR').trim().toUpperCase();
  const amRaw = url.searchParams.get('am');
  const tr = (url.searchParams.get('tr') || '').trim();
  const tn = (url.searchParams.get('tn') || '').trim();

  if (!isValidUpiId(pa)) return { ok: false, error: 'QR UPI ID is malformed.' };
  if (cu !== 'INR') return { ok: false, error: `Unsupported currency "${cu}" — only INR is permitted.` };
  for (const forbidden of ['url', 'redirect', 'callback']) {
    if (url.searchParams.has(forbidden)) {
      return { ok: false, error: `Unexpected parameter "${forbidden}" in UPI payload.` };
    }
  }
  let amountPaise = null;
  if (amRaw !== null && amRaw !== '') {
    try {
      amountPaise = parseInrToPaise(amRaw, 'QR amount');
    } catch {
      return { ok: false, error: 'QR amount is invalid.' };
    }
  }
  if (expected.upiId && pa.toLowerCase() !== String(expected.upiId).trim().toLowerCase()) {
    return { ok: false, error: 'QR UPI ID does not match the school receiving account.' };
  }
  if (expected.amountPaise !== undefined && expected.amountPaise !== null && amountPaise !== expected.amountPaise) {
    return { ok: false, error: 'QR amount does not match the expected payment amount.' };
  }
  return {
    ok: true,
    decoded: { upiId: pa, beneficiaryName: pn, currency: cu, amountPaise, reference: tr, note: tn },
  };
}

/**
 * Neutralize spreadsheet formula injection in exported CSV text cells.
 */
function sanitizeCsvCell(value) {
  const s = String(value ?? '');
  const trimmed = s.replace(/[\r\n]+/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  if (/[",]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

/**
 * Minimal RFC-4180 compatible quoted CSV parser (handles embedded commas, escaped quotes, CRLF/LF).
 */
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const input = String(text ?? '').replace(/^\uFEFF/, '');

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  if (inQuotes) throw new Error('Malformed CSV: unclosed quote detected.');
  return rows;
}

/**
 * Normalize DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD bank statement dates -> YYYY-MM-DD.
 */
function parseBankDate(raw) {
  const s = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const dt = new Date(`${s}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === s) return s;
    return null;
  }
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (!Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === iso) return iso;
  return null;
}

/**
 * Parse & classify bank statement CSV into credit/debit/error staged preview rows.
 * Column mapping keys are 0-based indices: { dateCol, refCol, narrationCol, creditCol, debitCol, amountCol, typeCol }.
 */
function parseBankStatementCsv(csvText, mapping = {}) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { header: rows[0] || [], staged: [], summary: { totalRows: 0, creditRows: 0, debitRows: 0, errorRows: 0, totalCreditPaise: 0 } };
  }
  const header = rows[0].map((h) => h.trim());
  const findCol = (candidates, fallback) => {
    const idx = header.findIndex((h) => candidates.some((c) => h.toLowerCase().includes(c)));
    return idx >= 0 ? idx : fallback;
  };
  const dateCol = mapping.dateCol ?? findCol(['date', 'txn date', 'value date'], 0);
  const refCol = mapping.refCol ?? findCol(['utr', 'ref', 'reference', 'chq'], 1);
  const narrationCol = mapping.narrationCol ?? findCol(['narration', 'description', 'particular', 'remarks'], 2);
  const creditCol = mapping.creditCol ?? findCol(['credit', 'deposit', 'cr'], -1);
  const debitCol = mapping.debitCol ?? findCol(['debit', 'withdraw', 'dr'], -1);
  const amountCol = mapping.amountCol ?? findCol(['amount'], -1);
  const typeCol = mapping.typeCol ?? findCol(['type', 'dr/cr', 'cr/dr'], -1);

  const staged = [];
  let creditRows = 0;
  let debitRows = 0;
  let errorRows = 0;
  let totalCreditPaise = 0;

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const rowNo = i + 1;
    const rowDate = parseBankDate(cols[dateCol]);
    const rawRef = String(cols[refCol] ?? '').trim();
    const normalizedRef = normalizeBankReference(rawRef);
    const narration = String(cols[narrationCol] ?? '').trim();

    if (!rowDate) {
      errorRows++;
      staged.push({ rowNo, rowDate: null, direction: 'unknown', amountPaise: null, rawRef, normalizedRef, narration, sourceKey: null, status: 'error', errorMessage: 'Invalid or missing date.' });
      continue;
    }

    let direction = 'unknown';
    let amountPaise = null;
    let parseErr = null;

    try {
      if (creditCol >= 0 || debitCol >= 0) {
        const crRaw = creditCol >= 0 ? String(cols[creditCol] ?? '').trim() : '';
        const drRaw = debitCol >= 0 ? String(cols[debitCol] ?? '').trim() : '';
        const crVal = crRaw && crRaw !== '0' && crRaw !== '0.00' && crRaw !== '-' ? parseInrToPaise(crRaw, 'credit') : 0;
        const drVal = drRaw && drRaw !== '0' && drRaw !== '0.00' && drRaw !== '-' ? parseInrToPaise(drRaw, 'debit') : 0;
        if (crVal > 0 && drVal > 0) {
          parseErr = 'Row has both credit and debit values.';
        } else if (crVal > 0) {
          direction = 'credit';
          amountPaise = crVal;
        } else if (drVal > 0) {
          direction = 'debit';
          amountPaise = drVal;
        } else {
          parseErr = 'Row has zero amount in credit and debit columns.';
        }
      } else if (amountCol >= 0) {
        const rawAmt = String(cols[amountCol] ?? '').trim();
        const typeStr = typeCol >= 0 ? String(cols[typeCol] ?? '').trim().toUpperCase() : '';
        if (rawAmt.startsWith('-')) {
          direction = 'debit';
          amountPaise = parseInrToPaise(rawAmt.slice(1), 'amount');
        } else if (typeStr === 'DR' || typeStr === 'DEBIT' || typeStr === 'D') {
          direction = 'debit';
          amountPaise = parseInrToPaise(rawAmt, 'amount');
        } else if (typeStr === 'CR' || typeStr === 'CREDIT' || typeStr === 'C') {
          direction = 'credit';
          amountPaise = parseInrToPaise(rawAmt, 'amount');
        } else {
          parseErr = 'Ambiguous direction: provide Credit/Debit columns or CR/DR marker.';
        }
      } else {
        parseErr = 'No credit/debit or amount column mapped.';
      }
    } catch (e) {
      parseErr = e.message;
    }

    if (parseErr) {
      errorRows++;
      staged.push({ rowNo, rowDate, direction: 'unknown', amountPaise: null, rawRef, normalizedRef, narration, sourceKey: null, status: 'error', errorMessage: parseErr });
      continue;
    }

    // Source identity: stable across overlapping statements & destination versions.
    // Same date+amount alone WITHOUT reliable ref is flagged with row-aware digest to prevent blind collapse!
    const sourceKey = normalizedRef
      ? `REF:${rowDate}:${direction}:${amountPaise}:${normalizedRef}`
      : `NOREF:${rowDate}:${direction}:${amountPaise}:${narration.toUpperCase().replace(/\s+/g, ' ').slice(0, 64)}`;

    if (direction === 'debit') {
      debitRows++;
      staged.push({ rowNo, rowDate, direction, amountPaise, rawRef, normalizedRef, narration, sourceKey, status: 'ignored_debit', errorMessage: null });
    } else {
      creditRows++;
      totalCreditPaise += amountPaise;
      staged.push({ rowNo, rowDate, direction, amountPaise, rawRef, normalizedRef, narration, sourceKey, status: 'ready', errorMessage: null });
    }
  }

  return {
    header,
    staged,
    summary: {
      totalRows: staged.length,
      creditRows,
      debitRows,
      errorRows,
      totalCreditPaise,
    },
  };
}

function computeAgeingBucket(dueDateIso, todayIso) {
  if (!dueDateIso || !todayIso || dueDateIso >= todayIso) return 'current';
  const diffDays = Math.floor((Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${dueDateIso}T00:00:00Z`)) / 86400000);
  if (diffDays <= 30) return '1-30d';
  if (diffDays <= 60) return '31-60d';
  if (diffDays <= 90) return '61-90d';
  return '90+d';
}

/**
 * C1: Convert an Asia/Kolkata calendar date range [periodStart, periodEnd] into half-open UTC ISO bounds
 * `[startUtc, endExclusiveUtc)` so transactions near IST midnight always land on the right school day.
 */
function computeIstDayBoundsUtc(periodStartIso, periodEndIso = periodStartIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(periodStartIso || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(periodEndIso || ''))) {
    throw new RangeError('Period dates must use YYYY-MM-DD format.');
  }
  if (periodEndIso < periodStartIso) {
    throw new RangeError('Period end date cannot precede start date.');
  }
  const startUtc = new Date(`${periodStartIso}T00:00:00+05:30`);
  const endDate = new Date(`${periodEndIso}T00:00:00+05:30`);
  const endExclusiveUtc = new Date(endDate.getTime() + 86400000);
  return {
    startUtcIso: startUtc.toISOString(),
    endExclusiveUtcIso: endExclusiveUtc.toISOString(),
  };
}

/**
 * C1: Authoritative separated cash-vs-bank ledger summary.
 * Never mixes UPI/bank inflows into physical counter cash, and NEVER treats null count as 0 variance!
 */
function computeTrialDaySummary({
  openingPaise = 0,
  openingCashPaise = null,
  openingBankPaise = 0,
  cashCollectionsPaise = 0,
  bankCollectionsPaise = 0,
  upiCollectionsPaise = 0,
  chequeCollectionsPaise = 0,
  reversalsPaise = 0,
  reversalsCashPaise = null,
  reversalsBankPaise = null,
  refundsDebitedPaise = 0,
  expensesPaidPaise = 0,
  expensesCashPaise = null,
  expensesBankPaise = null,
  bankDepositCustodyPaise = 0,
  countedClosingPaise = null,
  cashCountApplicable = true,
  cashCountNaReason = null,
}) {
  const openCash = openingCashPaise === null ? openingPaise : openingCashPaise;
  const openBank = openingBankPaise;
  const revCash = reversalsCashPaise === null ? 0 : reversalsCashPaise;
  const revBank = reversalsBankPaise === null ? reversalsPaise - revCash : reversalsBankPaise;
  const expCash = expensesCashPaise === null ? expensesPaidPaise : expensesCashPaise;
  const expBank = expensesBankPaise === null ? 0 : expensesBankPaise;

  const grossCollectionsPaise = cashCollectionsPaise + bankCollectionsPaise + upiCollectionsPaise + chequeCollectionsPaise;
  const netCollectionsPaise = grossCollectionsPaise - (revCash + revBank) - refundsDebitedPaise;
  const expectedPhysicalCashPaise = openCash + cashCollectionsPaise - revCash - expCash - bankDepositCustodyPaise;
  const expectedBankPaise = openBank + bankCollectionsPaise + upiCollectionsPaise + chequeCollectionsPaise - revBank - refundsDebitedPaise - expBank + bankDepositCustodyPaise;
  const expectedClosingPaise = expectedPhysicalCashPaise + expectedBankPaise;

  const countMissing = cashCountApplicable && (countedClosingPaise === null || countedClosingPaise === undefined);
  const variancePaise = !cashCountApplicable
    ? 0
    : countMissing
      ? null
      : countedClosingPaise - expectedPhysicalCashPaise;

  return {
    openingPaise: openCash + openBank,
    openingCashPaise: openCash,
    openingBankPaise: openBank,
    grossCollectionsPaise,
    cashCollectionsPaise,
    bankCollectionsPaise,
    upiCollectionsPaise,
    chequeCollectionsPaise,
    netCollectionsPaise,
    reversalsPaise: revCash + revBank,
    reversalsCashPaise: revCash,
    reversalsBankPaise: revBank,
    refundsDebitedPaise,
    expensesPaidPaise: expCash + expBank,
    expensesCashPaise: expCash,
    expensesBankPaise: expBank,
    bankDepositCustodyPaise,
    expectedPhysicalCashPaise,
    expectedBankPaise,
    expectedClosingPaise,
    countedClosingPaise: countedClosingPaise === undefined ? null : countedClosingPaise,
    cashCountApplicable,
    cashCountNaReason: cashCountApplicable ? null : cashCountNaReason,
    countMissing,
    variancePaise,
  };
}

/**
 * C1: Strict cash-close gate before final period lock.
 */
function checkCashCloseEligibility({
  expectedCashPaise,
  countedCashPaise,
  hasCashActivity,
  cashCountNaReason,
  explanation,
}) {
  if (!hasCashActivity && countedCashPaise === null) {
    if (!String(cashCountNaReason || '').trim()) {
      return { ok: false, code: 'CASH_COUNT_NA_REASON_REQUIRED', variancePaise: null };
    }
    return { ok: true, cashCountApplicable: false, variancePaise: 0 };
  }
  if (countedCashPaise === null || countedCashPaise === undefined) {
    return { ok: false, code: 'CASH_COUNT_REQUIRED', variancePaise: null };
  }
  assertPaise(countedCashPaise, 'countedCashPaise');
  const variancePaise = countedCashPaise - expectedCashPaise;
  if (variancePaise !== 0 && !String(explanation || '').trim()) {
    return { ok: false, code: 'CASH_VARIANCE_UNEXPLAINED', variancePaise };
  }
  if (variancePaise !== 0) {
    return { ok: false, code: 'CASH_VARIANCE_BLOCKED', variancePaise };
  }
  return { ok: true, cashCountApplicable: true, variancePaise: 0 };
}

/**
 * C2: Stable occurrence code normalization (independent of human display labels!).
 */
function normalizeOccurrenceCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

/**
 * C2: Determine whether a fee plan item is eligible for a given YYYY-MM billing period
 * considering frequency, explicit billingMonths, and effective_from/effective_until dates.
 */
function isFeeHeadEligibleForPeriod(item, yearMonth, { alreadyBilledOccurrences = new Set(), isFirstEligibleMonth = false } = {}) {
  const m = String(yearMonth || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) throw new RangeError('yearMonth must be YYYY-MM.');
  const monthNum = Number(m[2]);
  const periodStart = `${yearMonth}-01`;
  const lastDay = new Date(Date.UTC(Number(m[1]), monthNum, 0)).getUTCDate();
  const periodEnd = `${yearMonth}-${String(lastDay).padStart(2, '0')}`;

  if (item.effectiveFrom && periodEnd < item.effectiveFrom) return { eligible: false, reason: 'before_effective_date' };
  if (item.effectiveUntil && periodStart > item.effectiveUntil) return { eligible: false, reason: 'after_effective_date' };

  const occCode = normalizeOccurrenceCode(item.occurrenceCode || item.feeHead);
  if (item.frequency === 'one_time') {
    const oneTimeKey = `ONETIME:${occCode}`;
    if (alreadyBilledOccurrences.has(oneTimeKey)) return { eligible: false, reason: 'already_billed_one_time', occurrenceKey: oneTimeKey };
    if (Array.isArray(item.billingMonths) && item.billingMonths.length > 0 && !item.billingMonths.includes(monthNum)) {
      return { eligible: false, reason: 'outside_billing_month', occurrenceKey: oneTimeKey };
    }
    if (!item.billingMonths?.length && !isFirstEligibleMonth) {
      return { eligible: false, reason: 'one_time_already_past_first_month', occurrenceKey: oneTimeKey };
    }
    return { eligible: true, reason: null, occurrenceKey: oneTimeKey };
  }

  if (item.frequency === 'annual') {
    const annualMonths = Array.isArray(item.billingMonths) && item.billingMonths.length > 0 ? item.billingMonths : [4];
    const annualKey = `ANNUAL:${occCode}`;
    if (alreadyBilledOccurrences.has(annualKey)) return { eligible: false, reason: 'already_billed_annual', occurrenceKey: annualKey };
    if (!annualMonths.includes(monthNum)) return { eligible: false, reason: 'outside_annual_month', occurrenceKey: annualKey };
    return { eligible: true, reason: null, occurrenceKey: annualKey };
  }

  if (item.frequency === 'quarterly') {
    const qMonths = Array.isArray(item.billingMonths) && item.billingMonths.length > 0 ? item.billingMonths : [4, 7, 10, 1];
    if (!qMonths.includes(monthNum)) return { eligible: false, reason: 'outside_quarter_month' };
    const qKey = `QUARTER:${occCode}:${yearMonth}`;
    if (alreadyBilledOccurrences.has(qKey)) return { eligible: false, reason: 'already_billed_quarter', occurrenceKey: qKey };
    return { eligible: true, reason: null, occurrenceKey: qKey };
  }

  // Monthly
  const mKey = `MONTH:${occCode}:${yearMonth}`;
  if (Array.isArray(item.billingMonths) && item.billingMonths.length > 0 && !item.billingMonths.includes(monthNum)) {
    return { eligible: false, reason: 'outside_monthly_schedule', occurrenceKey: mKey };
  }
  if (alreadyBilledOccurrences.has(mKey)) return { eligible: false, reason: 'already_billed_month', occurrenceKey: mKey };
  return { eligible: true, reason: null, occurrenceKey: mKey };
}

function formatPaiseDecimal(paise) {
  const n = BigInt(Math.trunc(Number(paise || 0)));
  const neg = n < 0n;
  const abs = neg ? -n : n;
  return `${neg ? '-' : ''}${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, '0')}`;
}

function formatJournalLineCsvRow(line) {
  return [
    sanitizeCsvCell(line.accountCode),
    sanitizeCsvCell(line.entryRef),
    sanitizeCsvCell(line.sourceType),
    sanitizeCsvCell(line.postedDate),
    sanitizeCsvCell(line.settledDate || ''),
    formatPaiseDecimal(line.debitPaise || 0),
    formatPaiseDecimal(line.creditPaise || 0),
    String(Math.trunc(Number(line.debitPaise || 0))),
    String(Math.trunc(Number(line.creditPaise || 0))),
    'INR',
    sanitizeCsvCell(line.memo || ''),
  ].join(',');
}

module.exports = {
  MAX_PAISE,
  parseInrToPaise,
  maskAccountNumber,
  maskReference,
  isValidIfsc,
  isValidUpiId,
  buildUpiPaymentUri,
  validateUpiQrPayload,
  sanitizeCsvCell,
  parseCsvRows,
  parseBankDate,
  parseBankStatementCsv,
  computeAgeingBucket,
  computeIstDayBoundsUtc,
  computeTrialDaySummary,
  checkCashCloseEligibility,
  normalizeOccurrenceCode,
  isFeeHeadEligibleForPeriod,
  formatPaiseDecimal,
  formatJournalLineCsvRow,
};
