'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  rupeesToPaise,
  formatINR,
  normalizeBankReference,
  computeInvoiceState,
  validatePostingAllocations,
  assertDistinctApprover,
  isValidDateOnly,
  computeWeightedScore,
  canTransition,
  assertTransition,
} = require('../src/index');

test('worked finance acceptance example from 13-FINANCE.md', () => {
  const tuition = rupeesToPaise(1200);   // 120000
  const transport = rupeesToPaise(300);  // 30000
  assert.equal(tuition, 120000);
  assert.equal(transport, 30000);

  // Before verification (submitted claim does NOT reduce balance)
  const initialTuition = computeInvoiceState({ totalPaise: tuition, allocatedPaise: 0, dueDate: '2026-07-10', todayIso: '2026-07-15' });
  const initialTransport = computeInvoiceState({ totalPaise: transport, allocatedPaise: 0, dueDate: '2026-07-20', todayIso: '2026-07-15' });
  assert.equal(initialTuition.balancePaise + initialTransport.balancePaise, 150000);
  assert.equal(initialTuition.overdue, true);
  assert.equal(initialTransport.overdue, false);

  // Accounts confirms ₹1,000 against tuition
  const post1 = validatePostingAllocations({
    paymentAmountPaise: 100000,
    allocations: [{ invoiceId: 'tuition', amountPaise: 100000, invoiceBalancePaise: 120000 }],
  });
  assert.equal(post1.unappliedCreditPaise, 0);
  const after1Tuition = computeInvoiceState({ totalPaise: tuition, allocatedPaise: 100000 });
  assert.equal(after1Tuition.balancePaise, 20000);
  assert.equal(after1Tuition.state, 'partial');

  // ₹550 credit closes both remaining lines (₹200 + ₹300) and leaves ₹50 unapplied under policy
  assert.throws(() => validatePostingAllocations({
    paymentAmountPaise: 55000,
    allocations: [
      { invoiceId: 'tuition', amountPaise: 20000, invoiceBalancePaise: 20000 },
      { invoiceId: 'transport', amountPaise: 30000, invoiceBalancePaise: 30000 },
    ],
    allowUnappliedCredit: false,
  }));
  const post2 = validatePostingAllocations({
    paymentAmountPaise: 55000,
    allocations: [
      { invoiceId: 'tuition', amountPaise: 20000, invoiceBalancePaise: 20000 },
      { invoiceId: 'transport', amountPaise: 30000, invoiceBalancePaise: 30000 },
    ],
    allowUnappliedCredit: true,
  });
  assert.equal(post2.allocatedSum, 50000);
  assert.equal(post2.unappliedCreditPaise, 5000);

  const finalTuition = computeInvoiceState({ totalPaise: tuition, allocatedPaise: 120000 });
  const finalTransport = computeInvoiceState({ totalPaise: transport, allocatedPaise: 30000 });
  assert.equal(finalTuition.state, 'paid');
  assert.equal(finalTransport.state, 'paid');
  assert.equal(finalTuition.balancePaise + finalTransport.balancePaise, 0);
  assert.equal(formatINR(150000), '₹1,500');
});

test('normalizes bank reference cleanly', () => {
  assert.equal(normalizeBankReference('  demo-1001 / ab  '), 'DEMO1001AB');
});

test('maker-checker blocks self-approval (T18)', () => {
  assert.throws(() => assertDistinctApprover('u1', 'u1', 'approval'));
  assert.doesNotThrow(() => assertDistinctApprover('u1', 'u2', 'approval'));
});

test('date-only validation rejects impossible calendar dates', () => {
  assert.equal(isValidDateOnly('2026-07-15'), true);
  assert.equal(isValidDateOnly('2026-02-30'), false);
  assert.equal(isValidDateOnly('15-07-2026'), false);
});

test('weighted scoring matches 14-ACADEMICS.md example (40/50 @ 40% + 45/50 @ 60% = 86%)', () => {
  const res = computeWeightedScore([
    { earned: 40, max: 50, weight: 40, outcome: 'scored' },
    { earned: 45, max: 50, weight: 60, outcome: 'scored' },
  ]);
  assert.deepEqual(res, { complete: true, percentage: 86, missingCount: 0 });
});

test('missing marks remain incomplete; absent with score throws', () => {
  const res = computeWeightedScore([
    { earned: 40, max: 50, weight: 40, outcome: 'scored' },
    { earned: null, max: 50, weight: 60, outcome: 'missing' },
  ]);
  assert.equal(res.complete, false);
  assert.equal(res.percentage, null);
  assert.equal(res.missingCount, 1);

  assert.throws(() => computeWeightedScore([
    { earned: 0, max: 50, weight: 100, outcome: 'absent' },
  ]));
});

test('state machine rejects illegal transitions', () => {
  assert.equal(canTransition('claim', 'submitted', 'verified'), false);
  assert.equal(canTransition('claim', 'reviewing', 'verified'), true);
  assert.throws(() => assertTransition('report', 'released', 'draft'));
  assert.doesNotThrow(() => assertTransition('report', 'released', 'superseded'));
});
