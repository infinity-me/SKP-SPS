'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeTerminalLabelCounts,
  dateRangesOverlapInclusive,
  escapeSpreadsheetCell,
  mapClassStrict,
  mapSectionStrict,
  maskEmail,
  maskPhone,
  parseCsvStrict,
  parseDateOnlyStrict,
  preserveStringIdentifier,
  serializeCsvRow,
} = require('../src/registry.js');

test('R03: preserves Hindi Unicode, leading zeroes, and strict Roman/numeric class aliases', () => {
  assert.equal(preserveStringIdentifier('00105'), '00105');
  assert.equal(mapClassStrict('nursery'), 'Nursery');
  assert.equal(mapClassStrict('l.k.g.'), 'LKG');
  assert.equal(mapClassStrict('ukg'), 'UKG');
  assert.equal(mapClassStrict('X'), 'Class X');
  assert.equal(mapClassStrict('10'), 'Class X');
  assert.equal(mapClassStrict('Class 1'), 'Class I');
  assert.equal(mapClassStrict(''), null); // NEVER default to Class I
  assert.equal(mapClassStrict('Unknown Grade'), null);

  assert.equal(mapSectionStrict('Section SCI-A'), 'SCI-A');
  assert.equal(mapSectionStrict('Rose'), 'ROSE');
  assert.equal(mapSectionStrict(''), null); // NEVER default to A
  assert.equal(mapSectionStrict('   '), null);
});

test('R10: RFC 4180 CSV parser handles BOM, CRLF, quoted commas, escaped quotes, multiline, Hindi & strips sensitive cols', () => {
  const csv = [
    '\uFEFFAdmissionNo,StudentName,Address,ClassName,Section,Category,Religion,AadharNo,DateOfBirth',
    '00101,"आरव ""छोटू"" शर्मा","Line 1, Block B\r\nSalempur",Class V,A,OBC,Hindu,1234-5678-9012,2014-05-12',
    '00102,Priya Singh,"Vill: Manihari, Deoria",X,SCI-A,GEN,Hindu,9999-8888-7777,2010-08-21',
  ].join('\r\n');

  const res = parseCsvStrict(csv);
  assert.equal(res.ok, true);
  assert.equal(res.totalRows, 2);
  assert.deepEqual(res.excludedHeaders, ['Category', 'Religion', 'AadharNo']);
  assert.equal(res.records[0].data.AdmissionNo, '00101');
  assert.equal(res.records[0].data.StudentName, 'आरव "छोटू" शर्मा');
  assert.equal(res.records[0].data.Address, 'Line 1, Block B\r\nSalempur');
  assert.equal('Category' in res.records[0].data, false);
  assert.equal('AadharNo' in res.records[0].data, false);
  assert.equal('Religion' in res.records[0].data, false);
});

test('R10: rejects duplicate headers, blank headers, and unclosed quotes', () => {
  assert.equal(parseCsvStrict('AdmissionNo,admissionno,StudentName\n1,2,A').ok, false);
  assert.equal(parseCsvStrict('AdmissionNo,,StudentName\n1,2,A').ok, false);
  assert.equal(parseCsvStrict('AdmissionNo,StudentName\n1,"Unclosed').ok, false);
  assert.equal(parseCsvStrict('').ok, false);
});

test('R10: strict YYYY-MM-DD rejects ambiguous DD/MM/YYYY and invalid calendar dates', () => {
  assert.deepEqual(parseDateOnlyStrict('2015-04-12'), { ok: true, value: '2015-04-12' });
  assert.equal(parseDateOnlyStrict('12/05/2015').ok, false);
  assert.equal(parseDateOnlyStrict('2025-02-29').ok, false);
  assert.deepEqual(parseDateOnlyStrict(''), { ok: true, value: null });
});

test('R15: spreadsheet formula injection neutralized and contacts masked', () => {
  assert.equal(escapeSpreadsheetCell('=CMD|\' /C calc\'!A0'), '\'=CMD|\' /C calc\'!A0');
  assert.equal(escapeSpreadsheetCell('+919454331861'), '\'+919454331861');
  assert.equal(escapeSpreadsheetCell('@SUM(A1:A2)'), '\'@SUM(A1:A2)');
  assert.equal(escapeSpreadsheetCell('Normal Name'), 'Normal Name');
  assert.equal(serializeCsvRow(['=1+1', 'Hello, World']), `'=1+1,"Hello, World"`);
  assert.equal(maskPhone('9454331861'), '******1861');
  assert.equal(maskEmail('parent@example.com'), 'p***@example.com');
});

test('R04: inclusive enrolment overlap detection matches Postgres daterange []', () => {
  assert.equal(dateRangesOverlapInclusive('2026-04-01', '2026-07-31', '2026-07-31', null), true);
  assert.equal(dateRangesOverlapInclusive('2026-04-01', '2026-07-30', '2026-07-31', null), false);
});

test('E3: 8-label outcome accounting is exact and mutually exclusive', () => {
  const counts = computeTerminalLabelCounts([
    { terminalLabel: 'CREATE' },
    { terminalLabel: 'LINK' },
    { terminalLabel: 'CONFLICT' },
    { terminalLabel: 'REJECT' },
    { terminalLabel: 'DUPLICATE' },
    { terminalLabel: 'EXCLUDED' },
    { terminalLabel: 'UPDATE' },
    { terminalLabel: 'UNCHANGED' },
  ]);
  assert.equal(counts.balanced, true);
  assert.equal(counts.total, 8);
  assert.throws(() => computeTerminalLabelCounts([{ terminalLabel: 'BOGUS' }]));
});
