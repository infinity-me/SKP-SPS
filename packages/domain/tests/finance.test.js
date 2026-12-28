'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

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
  computeTrialDaySummary,
} = require('../src/finance.js');

// Load frontend QR encoder + independent jsqr decoder
const frontendRequire = createRequire(path.join(__dirname, '../../../frontend/package.json'));
const QRCode = frontendRequire('qrcode');
const jsQR = frontendRequire('jsqr');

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

test('UPI QR URI builds canonically, rejects unsafe payloads, and round-trips via independent jsQR decoder', () => {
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

  // Independent matrix -> RGBA pixel buffer -> jsQR decode check!
  const qr = QRCode.create(uri, { errorCorrectionLevel: 'M' });
  const scale = 4;
  const margin = 4;
  const dim = (qr.modules.size + margin * 2) * scale;
  const rgba = new Uint8ClampedArray(dim * dim * 4);
  rgba.fill(255);
  for (let r = 0; r < qr.modules.size; r++) {
    for (let c = 0; c < qr.modules.size; c++) {
      if (!qr.modules.get(r, c)) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const px = (c + margin) * scale + dx;
          const py = (r + margin) * scale + dy;
          const idx = (py * dim + px) * 4;
          rgba[idx] = 0;
          rgba[idx + 1] = 0;
          rgba[idx + 2] = 0;
          rgba[idx + 3] = 255;
        }
      }
    }
  }
  const decoded = jsQR(rgba, dim, dim);
  assert.ok(decoded, 'jsQR failed to decode generated QR matrix');
  assert.equal(decoded.data, uri);
  assert.equal(validateUpiQrPayload(decoded.data, { upiId: 'skptest@upi', amountPaise: 100000 }).ok, true);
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

  // Worked example totals (in paise)
  const day = computeTrialDaySummary({
    openingPaise: 0,
    upiCollectionsPaise: 100000,
    bankCollectionsPaise: 55000,
    refundsDebitedPaise: 5000,
    countedClosingPaise: 150000,
  });
  assert.equal(day.grossCollectionsPaise, 155000);
  assert.equal(day.netCollectionsPaise, 150000);
  assert.equal(day.expectedClosingPaise, 150000);
  assert.equal(day.variancePaise, 0);
});
