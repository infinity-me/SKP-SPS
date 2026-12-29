'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ops = require('../src/operations.js');

test('D07: payroll calculator matches ₹28,000 + ₹2,000 - ₹1,200 - ₹300 = ₹28,500 + ₹500 supp = ₹29,000', () => {
  const blocked = ops.computePayrollItem({ policyApproved: false, attendanceDecided: true, basePayPaise: 2800000 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'PAYROLL_POLICY_UNAPPROVED');

  const noAtt = ops.computePayrollItem({ policyApproved: true, attendanceDecided: false, basePayPaise: 2800000 });
  assert.equal(noAtt.ok, false);
  assert.equal(noAtt.code, 'ATTENDANCE_DECISION_MISSING');

  const ok = ops.computePayrollItem({
    policyApproved: true,
    attendanceDecided: true,
    basePayPaise: 2800000,
    allowances: [{ code: 'HRA', label: 'Allowance', amountPaise: 200000 }],
    deductions: [
      { code: 'PF', label: 'Deduction A', amountPaise: 120000 },
      { code: 'PT', label: 'Deduction B', amountPaise: 30000 },
    ],
    supplementaryPaise: 50000,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.grossPaise, 3000000);
  assert.equal(ok.deductionTotalPaise, 150000);
  assert.equal(ok.netPaise, 2850000);
  assert.equal(ok.totalEntitlementPaise, 2900000);
});

test('D09: normalizeIdentifierPreserveZeros keeps leading zeros intact', () => {
  assert.equal(ops.normalizeIdentifierPreserveZeros('000412'), '000412');
  assert.equal(ops.normalizeIdentifierPreserveZeros('  0098-A '), '0098-A');
  assert.equal(ops.normalizeIdentifierPreserveZeros(''), null);
});

test('D13: goods receipt partial delivery, rejection, replacement, and over-receipt block', () => {
  const r1 = ops.evaluateGoodsReceipt({ orderedQty: 10, previouslyAcceptedQty: 0, deliveredQty: 6, rejectedQty: 0 });
  assert.deepEqual(r1, { ok: true, acceptedNow: 6, rejectedNow: 0, newAcceptedTotal: 6, remainingQty: 4, fullyReceived: false });

  const r2 = ops.evaluateGoodsReceipt({ orderedQty: 10, previouslyAcceptedQty: 6, deliveredQty: 4, rejectedQty: 1 });
  assert.deepEqual(r2, { ok: true, acceptedNow: 3, rejectedNow: 1, newAcceptedTotal: 9, remainingQty: 1, fullyReceived: false });

  const over = ops.evaluateGoodsReceipt({ orderedQty: 10, previouslyAcceptedQty: 9, deliveredQty: 2, rejectedQty: 0 });
  assert.equal(over.ok, false);
  assert.equal(over.code, 'OVER_RECEIPT_BLOCKED');

  const r3 = ops.evaluateGoodsReceipt({ orderedQty: 10, previouslyAcceptedQty: 9, deliveredQty: 1, rejectedQty: 0 });
  assert.deepEqual(r3, { ok: true, acceptedNow: 1, rejectedNow: 0, newAcceptedTotal: 10, remainingQty: 0, fullyReceived: true });
});

test('D14: stock ledger 20 -> reserve 6 -> cancel 2 -> fulfil 4 -> return 1 = 17 on hand, 0 reserved, 17 available', () => {
  const res = ops.computeStockFromMovements([
    { movementType: 'opening', qty: 20 },
    { movementType: 'reserve', qty: 6 },
    { movementType: 'cancel_reserve', qty: 2 },
    { movementType: 'fulfil', qty: 4 },
    { movementType: 'return_resellable', qty: 1 },
  ]);
  assert.deepEqual(res, { ok: true, onHand: 17, reserved: 0, available: 17 });
});

test('D15: budget ₹50k, commit ₹12k, recognise ₹7k -> open ₹5k, avail ₹38k; release ₹5k -> avail ₹43k', () => {
  const mid = ops.computeBudgetSummary({
    allocatedPaise: 5000000,
    commitments: [{ amountPaise: 1200000 }],
    recognisedExpenditures: [{ amountPaise: 700000, againstCommitmentPaise: 700000 }],
  });
  assert.equal(mid.openCommitmentPaise, 500000);
  assert.equal(mid.availablePaise, 3800000);

  const after = ops.computeBudgetSummary({
    allocatedPaise: 5000000,
    commitments: [{ amountPaise: 1200000 }],
    recognisedExpenditures: [{ amountPaise: 700000, againstCommitmentPaise: 700000 }],
    releasedCommitmentPaise: 500000,
  });
  assert.equal(after.openCommitmentPaise, 0);
  assert.equal(after.availablePaise, 4300000);
});

test('D23, D24, D25: management metrics match exact formulas and zero-denominator handling', () => {
  assert.equal(ops.computeAdmissionsConversion({ eligibleSubmitted: 24, enrolledInCohort: 6 }).ratePercent, 25);
  assert.equal(ops.computeAdmissionsConversion({ eligibleSubmitted: 0, enrolledInCohort: 0 }).status, 'unavailable');

  // 14 scheduled - 1 holiday - 1 cancelled = 12 expected; 10 finalised = 83.33%; 11 = 91.67%
  const expected = Array.from({ length: 14 }, (_, i) => ({
    key: `sec:${Math.floor(i / 2)}:p${(i % 2) + 1}`,
    isHoliday: i === 12,
    isCancelled: i === 13,
  }));
  const cov10 = ops.computePolicyRegisterCoverage(expected, expected.slice(0, 10).map((e) => e.key));
  assert.equal(cov10.expectedCount, 12);
  assert.equal(cov10.coveragePercent, 83.33);
  const cov11 = ops.computePolicyRegisterCoverage(expected, expected.slice(0, 11).map((e) => e.key));
  assert.equal(cov11.coveragePercent, 91.67);
  assert.equal(ops.computePolicyRegisterCoverage(expected, [], { queryFailed: true }).status, 'unavailable');

  // D25 collections & dues
  const fin = ops.computeNetCollectionsAndDues({
    postedReceiptsPaise: 1200000,
    postedReversalsPaise: 100000,
    postedRefundsPaise: 50000,
    pendingClaimsPaise: 999900,
    invoiceBalances: [45000, 30000, -20000],
    unappliedCreditsPaise: 20000,
  });
  assert.equal(fin.netReceiptsPaise, 1050000);
  assert.equal(fin.positiveDuesPaise, 75000);
  assert.equal(fin.unappliedCreditsPaise, 20000);
});

test('D19, D26, D22, D04, D32: approval guards, certificate projection, conflict routing, custody, CSV safety', () => {
  assert.equal(ops.evaluateApprovalEligibility({ actorProfileId: 'a', requesterProfileId: 'a', expectedVersion: 1, actualVersion: 1 }).code, 'SELF_APPROVAL_PROHIBITED');
  assert.equal(ops.evaluateApprovalEligibility({ actorProfileId: 'b', requesterProfileId: 'a', expectedVersion: 1, actualVersion: 2 }).code, 'STALE_VERSION');
  assert.equal(ops.evaluateApprovalEligibility({ actorProfileId: 'b', requesterProfileId: 'a', expectedVersion: 1, actualVersion: 1, amountPaise: 5000, policyLimitPaise: 4000 }).code, 'OVER_POLICY_LIMIT');
  assert.equal(ops.evaluateApprovalEligibility({ actorProfileId: 'b', requesterProfileId: 'a', expectedVersion: 1, actualVersion: 1, delegationExpiresAt: '2020-01-01T00:00:00Z' }).code, 'DELEGATION_EXPIRED');

  const pub = ops.buildPublicCertificateProjection({ certificateType: 'bonafide', issuedOn: '2026-12-01', studentName: 'SECRET', revokedAt: null });
  assert.equal(pub.valid, true);
  assert.equal('studentName' in pub, false);
  const rev = ops.buildPublicCertificateProjection({ certificateType: 'bonafide', issuedOn: '2026-12-01', revokedAt: '2026-12-10T00:00:00Z' });
  assert.equal(rev.valid, false);
  assert.equal(rev.status, 'revoked');

  assert.equal(ops.generateOpaqueVerificationCode().length, 48);
  assert.deepEqual(ops.detectCustodyConflict({ activeTripState: 'boarded', hostelOutActive: false, existingHandoverCompleted: false }), { ok: false, conflicts: ['STUDENT_ABOARD_TRANSPORT'] });
  assert.deepEqual(ops.pickComplaintAssignee({ candidateProfileIds: ['u1', 'u2'], implicatedProfileIds: ['u1'] }), { assigneeProfileId: 'u2', usedRestrictedFallback: false });
  assert.deepEqual(ops.pickComplaintAssignee({ candidateProfileIds: ['u1'], implicatedProfileIds: ['u1'], restrictedQueueFallback: 'rq' }), { assigneeProfileId: 'rq', usedRestrictedFallback: true });
  assert.ok(ops.formatSafeCsvRow(['=SUM(A1)', 'देवनागरी']).startsWith("'=SUM(A1)"));
});

test('R1: selectCurrentApplicationOffer picks latest active offer by offered_at', () => {
  const future = '2099-01-01T00:00:00Z';
  const picked = ops.selectCurrentApplicationOffer([
    { id: 'old', status: 'expired', offered_at: '2026-12-01T10:00:00Z', expires_at: future },
    { id: 'a1', status: 'active', offered_at: '2026-12-05T10:00:00Z', expires_at: future },
    { id: 'a2', status: 'active', offered_at: '2026-12-06T10:00:00Z', expires_at: future },
    { id: 'rel', status: 'released', offered_at: '2026-12-07T10:00:00Z', expires_at: future },
  ]);
  assert.equal(picked?.id, 'a2');
  assert.equal(ops.selectCurrentApplicationOffer([{ id: 'x', status: 'declined', offered_at: '2026-12-07T10:00:00Z', expires_at: future }]), null);
});

test('R2: computeAuthoritativeInvoiceLedger reconciles ₹1,500−₹100−₹600−₹200+₹50=₹650 + ₹300 = ₹950', () => {
  const ledger = ops.computeAuthoritativeInvoiceLedger({
    invoices: [
      { id: 'inv1', total_paise: 155000, concession_paise: 10000, state: 'partial', created_at: '2026-12-01T05:00:00Z' },
      { id: 'inv2', total_paise: 30000, concession_paise: 0, state: 'open', created_at: '2026-12-02T05:00:00Z' },
    ],
    allocations: [{ invoice_id: 'inv1', amount_paise: 60000, posted_at: '2026-12-03T05:00:00Z' }],
    creditUsages: [{ usage_type: 'applied_to_invoice', invoice_id: 'inv1', amount_paise: 20000, created_at: '2026-12-04T05:00:00Z' }],
    reversalAllocations: [],
    payments: [{ id: 'p1', amount_paise: 80000, unapplied_credit_paise: 40000, posted_at: '2026-12-03T05:00:00Z' }],
    pendingClaims: [{ status: 'submitted', amount_paise: 40000, created_at: '2026-12-05T05:00:00Z' }],
    asOfDateIst: '2026-12-10',
    todayIst: '2026-12-10',
  });
  assert.equal(ledger.status, 'ok');
  assert.equal(ledger.positiveDuesPaise, 95000);
  assert.equal(ledger.unappliedCreditsPaise, 20000);
  assert.equal(ledger.pendingClaimsExcludedPaise, 40000);

  // Settle ₹650 on inv1 -> ₹300 remains!
  const settled = ops.computeAuthoritativeInvoiceLedger({
    invoices: [
      { id: 'inv1', total_paise: 155000, concession_paise: 10000, state: 'paid', created_at: '2026-12-01T05:00:00Z' },
      { id: 'inv2', total_paise: 30000, concession_paise: 0, state: 'open', created_at: '2026-12-02T05:00:00Z' },
    ],
    allocations: [
      { invoice_id: 'inv1', amount_paise: 60000, posted_at: '2026-12-03T05:00:00Z' },
      { invoice_id: 'inv1', amount_paise: 65000, posted_at: '2026-12-06T05:00:00Z' },
    ],
    creditUsages: [{ usage_type: 'applied_to_invoice', invoice_id: 'inv1', amount_paise: 20000, created_at: '2026-12-04T05:00:00Z' }],
    reversalAllocations: [],
    payments: [],
    pendingClaims: [],
    asOfDateIst: '2026-12-10',
    todayIst: '2026-12-10',
  });
  assert.equal(settled.positiveDuesPaise, 30000);

  // Historical cutoff with missing timestamp returns unavailable (never guesses!)
  const histMissing = ops.computeAuthoritativeInvoiceLedger({
    invoices: [{ id: 'inv1', total_paise: 10000, concession_paise: 0, state: 'open', created_at: '2026-12-01T05:00:00Z' }],
    allocations: [{ invoice_id: 'inv1', amount_paise: 5000, posted_at: null, created_at: null }],
    creditUsages: [],
    reversalAllocations: [],
    payments: [],
    pendingClaims: [],
    asOfDateIst: '2026-12-05',
    todayIst: '2026-12-10',
  });
  assert.equal(histMissing.status, 'unavailable');
});

test('R3: classifyExitMemberships preserves guardian, student, other-school & flags ambiguous', () => {
  const res = ops.classifyExitMemberships(
    [
      { id: 'm1', status: 'active', school_id: 's1', branch_id: 'b1', role_code: 'teacher' },
      { id: 'm2', status: 'active', school_id: 's1', branch_id: 'b1', role_code: 'guardian' },
      { id: 'm3', status: 'active', school_id: 's1', branch_id: 'b2', role_code: 'teacher' },
      { id: 'm4', status: 'active', school_id: 's2', branch_id: 'b9', role_code: 'principal' },
      { id: 'm5', status: 'active', school_id: 's1', branch_id: null, role_code: 'coordinator' },
    ],
    { schoolId: 's1', branchId: 'b1' }
  );
  assert.deepEqual(res.revoke.map((m) => m.id), ['m1']);
  assert.deepEqual(res.preserve.map((m) => m.id), ['m2', 'm3', 'm4']);
  assert.deepEqual(res.ambiguous.map((m) => m.id), ['m5']);
});

test('R4: evaluateFamilyModuleAccess is default-DENY per explicit scope', () => {
  const none = ops.evaluateFamilyModuleAccess({
    isOwnStudent: false,
    scopes: ['academic'],
    enabledFlags: { library: true, transport: true, certificates: true, activities: true, healthSummaries: true },
  });
  assert.deepEqual(none, { library: false, transport: false, transportLocation: false, certificates: false, activities: false, healthSummaries: false });

  const scoped = ops.evaluateFamilyModuleAccess({
    isOwnStudent: false,
    scopes: ['library', 'certificates'],
    enabledFlags: { library: true, transport: true, certificates: true, activities: true, healthSummaries: true },
  });
  assert.equal(scoped.library, true);
  assert.equal(scoped.certificates, true);
  assert.equal(scoped.transport, false);
  assert.equal(scoped.healthSummaries, false);
});
