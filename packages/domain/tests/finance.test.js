'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseInrToPaise,
  maskAccountNumber,
  maskReference,
  isValidIfsc,
  isValidUpiId,
  buildUpiPaymentUri,
  validateUpiQrPayload,
  sanitizeCsvCell,
  parseBankStatementCsv,
  computeAgeingBucket,
  computeIstDayBoundsUtc,
  computeTrialDaySummary,
  checkCashCloseEligibility,
  normalizeOccurrenceCode,
  isFeeHeadEligibleForPeriod,
  formatPaiseDecimal,
  formatJournalLineCsvRow,
} = require('../src/finance.js');

test('parseInrToPaise parses valid INR and rejects extra decimals / negatives / junk', () => {
  assert.equal(parseInrToPaise('1200'), 120000);
  assert.equal(parseInrToPaise('₹1,250.50'), 125050);
  assert.equal(parseInrToPaise('0.05'), 5);
  assert.equal(parseInrToPaise(550), 55000);
  assert.throws(() => parseInrToPaise('10.123'));
  assert.throws(() => parseInrToPaise('-50'));
  assert.throws(() => parseInrToPaise('1e5'));
  assert.throws(() => parseInrToPaise('abc'));
});

test('masking, IFSC, and UPI validators enforce strict formats', () => {
  assert.equal(maskAccountNumber('123456789012'), '********9012');
  assert.equal(maskReference('UTR-00012345'), '••••2345');
  assert.equal(isValidIfsc('SBIN0001234'), true);
  assert.equal(isValidIfsc('SBIN1001234'), false);
  assert.equal(isValidUpiId('skpschool@sbi'), true);
  assert.equal(isValidUpiId('not-a-upi'), false);
});

test('UPI QR URI builds canonically and rejects unsafe payloads', () => {
  const uri = buildUpiPaymentUri({
    upiId: 'skptest@upi',
    beneficiaryName: 'SKP Test School',
    amountPaise: 100000,
    reference: 'INS-ABC-123',
    note: 'SKP Fee INS-ABC-123',
  });
  const check = validateUpiQrPayload(uri, { upiId: 'skptest@upi', amountPaise: 100000 });
  assert.equal(check.ok, true);
  assert.equal(check.decoded.amountPaise, 100000);
  assert.equal(check.decoded.currency, 'INR');

  // Unsafe payloads rejected
  assert.equal(validateUpiQrPayload('https://evil.example/pay').ok, false);
  assert.equal(validateUpiQrPayload('upi://pay?pa=skptest@upi&cu=USD&am=10').ok, false);
  assert.equal(validateUpiQrPayload('upi://pay?pa=other@upi&cu=INR&am=1000', { upiId: 'skptest@upi' }).ok, false);
  assert.equal(validateUpiQrPayload('upi://pay?pa=skptest@upi&cu=INR&am=999', { upiId: 'skptest@upi', amountPaise: 100000 }).ok, false);
  assert.equal(validateUpiQrPayload('upi://pay?pa=skptest@upi&cu=INR&redirect=https://evil.test').ok, false);
});

test('Bank statement CSV parser handles quotes, splits credits/debits, flags errors, and prevents formula injection', () => {
  const csv = [
    'Date,Reference,Narration,Credit,Debit',
    '25/12/2026,UTR0001234,"Fee, Class 5",1000.00,',
    '25/12/2026,TXN999,"Stationery, vendor",,250.00',
    'bad-date,UTR0005,"Broken row",100.00,',
    '26/12/2026,UTR0009,"Both columns",100,50',
  ].join('\r\n');

  const res = parseBankStatementCsv(csv);
  assert.equal(res.summary.totalRows, 4);
  assert.equal(res.summary.creditRows, 1);
  assert.equal(res.summary.debitRows, 1);
  assert.equal(res.summary.errorRows, 2);
  assert.equal(res.summary.totalCreditPaise, 100000);
  assert.equal(res.staged[0].rowDate, '2026-12-25');
  assert.equal(res.staged[0].sourceKey, 'REF:2026-12-25:credit:100000:UTR0001234');
  assert.equal(res.staged[1].status, 'ignored_debit');

  // Formula-injection neutralization
  assert.equal(sanitizeCsvCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('@alert'), "'@alert");
  assert.equal(sanitizeCsvCell('Plain, note'), '"Plain, note"');
});

test('Ageing buckets and trial-day summary match accounting formulas', () => {
  assert.equal(computeAgeingBucket('2026-12-28', '2026-12-28'), 'current');
  assert.equal(computeAgeingBucket('2026-12-10', '2026-12-28'), '1-30d');
  assert.equal(computeAgeingBucket('2026-11-10', '2026-12-28'), '31-60d');
  assert.equal(computeAgeingBucket('2026-10-10', '2026-12-28'), '61-90d');
  assert.equal(computeAgeingBucket('2026-08-01', '2026-12-28'), '90+d');

  // Worked example totals (bank/UPI only — physical cash is ₹0, bank is ₹1,500)
  const day = computeTrialDaySummary({
    openingCashPaise: 0,
    openingBankPaise: 0,
    upiCollectionsPaise: 100000,
    bankCollectionsPaise: 55000,
    refundsDebitedPaise: 5000,
    countedClosingPaise: 0,
    cashCountApplicable: false,
    cashCountNaReason: 'No physical cash collected on bank-only trial day',
  });
  assert.equal(day.grossCollectionsPaise, 155000);
  assert.equal(day.netCollectionsPaise, 150000);
  assert.equal(day.expectedPhysicalCashPaise, 0);
  assert.equal(day.expectedBankPaise, 150000);
  assert.equal(day.expectedClosingPaise, 150000);
  assert.equal(day.variancePaise, 0);
});

test('C1 two-day cash-vs-bank separation, omitted count rejection, shortage & IST midnight bounds', () => {
  // Day 1: ₹200 opening cash + ₹800 cash + ₹1,200 UPI - ₹100 cash expense
  const omitted = computeTrialDaySummary({
    openingCashPaise: 20000,
    openingBankPaise: 0,
    cashCollectionsPaise: 80000,
    upiCollectionsPaise: 120000,
    expensesCashPaise: 10000,
    countedClosingPaise: null,
  });
  assert.equal(omitted.grossCollectionsPaise, 200000);
  assert.equal(omitted.expectedPhysicalCashPaise, 90000);
  assert.equal(omitted.expectedBankPaise, 120000);
  assert.equal(omitted.countMissing, true);
  assert.equal(omitted.variancePaise, null);

  assert.equal(checkCashCloseEligibility({ expectedCashPaise: 90000, countedCashPaise: null, hasCashActivity: true }).code, 'CASH_COUNT_REQUIRED');
  assert.equal(checkCashCloseEligibility({ expectedCashPaise: 90000, countedCashPaise: 88000, hasCashActivity: true }).code, 'CASH_VARIANCE_UNEXPLAINED');
  assert.equal(checkCashCloseEligibility({ expectedCashPaise: 90000, countedCashPaise: 88000, hasCashActivity: true, explanation: 'Counted twice, short ₹20' }).code, 'CASH_VARIANCE_BLOCKED');
  assert.equal(checkCashCloseEligibility({ expectedCashPaise: 90000, countedCashPaise: 90000, hasCashActivity: true, explanation: 'Recounted exact ₹900' }).ok, true);
  assert.equal(checkCashCloseEligibility({ expectedCashPaise: 0, countedCashPaise: null, hasCashActivity: false, cashCountNaReason: 'Holiday' }).ok, true);

  // Day 2: ₹900 opening cash, ₹1,200 bank + ₹300 cash - ₹50 bank refund
  const day2 = computeTrialDaySummary({
    openingCashPaise: 90000,
    openingBankPaise: 120000,
    cashCollectionsPaise: 30000,
    refundsDebitedPaise: 5000,
    countedClosingPaise: 120000,
  });
  assert.equal(day2.grossCollectionsPaise, 30000);
  assert.equal(day2.netCollectionsPaise, 25000);
  assert.equal(day2.expectedPhysicalCashPaise, 120000);
  assert.equal(day2.expectedBankPaise, 115000);
  assert.equal(day2.expectedClosingPaise, 235000);
  assert.equal(day2.variancePaise, 0);

  // Combined two days: gross ₹2,300, net ₹2,250, expense ₹100, total funds ₹2,350
  const both = computeTrialDaySummary({
    openingCashPaise: 20000,
    openingBankPaise: 0,
    cashCollectionsPaise: 110000,
    upiCollectionsPaise: 120000,
    refundsDebitedPaise: 5000,
    expensesCashPaise: 10000,
    countedClosingPaise: 120000,
  });
  assert.equal(both.grossCollectionsPaise, 230000);
  assert.equal(both.netCollectionsPaise, 225000);
  assert.equal(both.expensesPaidPaise, 10000);
  assert.equal(both.expectedClosingPaise, 235000);

  // IST midnight half-open UTC bounds
  const b = computeIstDayBoundsUtc('2026-12-28', '2026-12-28');
  assert.equal(b.startUtcIso, '2026-12-27T18:30:00.000Z');
  assert.equal(b.endExclusiveUtcIso, '2026-12-28T18:30:00.000Z');
});

test('C2 frequency eligibility, stable occurrence keys & C5 journal line CSV formatting', () => {
  const tuition = { feeHead: 'Tuition Fee', occurrenceCode: 'TUITION', frequency: 'monthly', amountPaise: 120000 };
  const oneTime = { feeHead: 'Admission Fee', occurrenceCode: 'ADM_ONETIME', frequency: 'one_time', amountPaise: 50000 };
  const billed = new Set();

  // Month 1 totals ₹1,700
  const m1T = isFeeHeadEligibleForPeriod(tuition, '2026-04', { alreadyBilledOccurrences: billed, isFirstEligibleMonth: true });
  const m1O = isFeeHeadEligibleForPeriod(oneTime, '2026-04', { alreadyBilledOccurrences: billed, isFirstEligibleMonth: true });
  assert.equal(m1T.eligible && m1O.eligible, true);
  billed.add(m1T.occurrenceKey);
  billed.add(m1O.occurrenceKey);

  // Label edit cannot bill Month 1 tuition twice!
  assert.equal(isFeeHeadEligibleForPeriod({ ...tuition, feeHead: 'Renamed Monthly Tuition' }, '2026-04', { alreadyBilledOccurrences: billed }).eligible, false);
  // Month 2 totals ₹1,200 (one-time excluded!)
  assert.equal(isFeeHeadEligibleForPeriod(tuition, '2026-05', { alreadyBilledOccurrences: billed }).eligible, true);
  assert.equal(isFeeHeadEligibleForPeriod(oneTime, '2026-05', { alreadyBilledOccurrences: billed }).eligible, false);
  assert.equal(normalizeOccurrenceCode(' Exam Fee (Term 1) '), 'EXAM_FEE_TERM_1');

  // C5 decimal + formula-safe journal line row
  assert.equal(formatPaiseDecimal(125050), '1250.50');
  const csvRow = formatJournalLineCsvRow({
    accountCode: 'BANK_CLEARING',
    entryRef: 'PAY-1',
    sourceType: 'payment',
    postedDate: '2026-12-28',
    settledDate: '2026-12-28',
    debitPaise: 120000,
    creditPaise: 0,
    memo: '=SUM(A1:A2), "quoted"',
  });
  assert.ok(csvRow.includes('1200.00,0.00,120000,0,INR,'));
  assert.ok(csvRow.includes("'=SUM(A1:A2)"));
});
