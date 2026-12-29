'use strict';

/**
 * Pure Phase 7 Operations, Department & Management Math Engine (SKP School OS 2.0).
 * Zero DB / HTTP / framework dependencies.
 * All money in integer paise; all dates in Asia/Kolkata (IST); zero guessed statutory rates.
 */

const { roundHalfUp } = require('./academics.js');
const { sanitizeCsvCell } = require('./finance.js');

/**
 * Ensures leading zeros are preserved on barcodes / accession numbers / employee codes.
 */
function normalizeIdentifierPreserveZeros(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (!/^[A-Za-z0-9\-_/.]{1,64}$/.test(s)) return null;
  return s;
}

/**
 * Exact integer-paise payroll item calculator (D07).
 * Never guesses statutory rates or deductions — caller passes explicit approved components.
 */
function computePayrollItem(input) {
  const {
    policyApproved = false,
    attendanceDecided = false,
    basePayPaise = 0,
    allowances = [],
    deductions = [],
    roundingUnitPaise = 1,
    supplementaryPaise = 0,
  } = input || {};

  if (!policyApproved) {
    return { ok: false, code: 'PAYROLL_POLICY_UNAPPROVED', error: 'Payroll policy must be approved by HR and Accounts before calculation.' };
  }
  if (!attendanceDecided) {
    return { ok: false, code: 'ATTENDANCE_DECISION_MISSING', error: 'Staff attendance cutoff must be finalised before payroll calculation.' };
  }
  const base = Number(basePayPaise);
  if (!Number.isInteger(base) || base < 0) {
    return { ok: false, code: 'INVALID_BASE_PAY', error: 'Base pay must be a non-negative integer paise amount.' };
  }
  const unit = Number.isInteger(roundingUnitPaise) && roundingUnitPaise > 0 ? roundingUnitPaise : 1;

  let allowanceTotal = 0;
  const earningLines = [{ code: 'BASE', label: 'Base Pay', amountPaise: base }];
  for (const a of allowances || []) {
    const amt = Number(a.amountPaise);
    if (!Number.isInteger(amt) || amt < 0) {
      return { ok: false, code: 'INVALID_ALLOWANCE', error: `Allowance "${a.label || a.code}" must be non-negative integer paise.` };
    }
    allowanceTotal += amt;
    earningLines.push({ code: String(a.code || 'ALLOWANCE'), label: String(a.label || 'Allowance'), amountPaise: amt });
  }

  let deductionTotal = 0;
  const deductionLines = [];
  for (const d of deductions || []) {
    const amt = Number(d.amountPaise);
    if (!Number.isInteger(amt) || amt < 0) {
      return { ok: false, code: 'INVALID_DEDUCTION', error: `Deduction "${d.label || d.code}" must be non-negative integer paise.` };
    }
    deductionTotal += amt;
    deductionLines.push({ code: String(d.code || 'DEDUCTION'), label: String(d.label || 'Deduction'), amountPaise: amt });
  }

  const grossPaise = base + allowanceTotal;
  const unroundedNet = grossPaise - deductionTotal;
  if (unroundedNet < 0) {
    return { ok: false, code: 'NEGATIVE_NET_PAY', error: 'Deductions exceed gross earnings.' };
  }
  const netPaise = Math.round(unroundedNet / unit) * unit;
  const roundingPaise = netPaise - unroundedNet;

  const supp = Number(supplementaryPaise || 0);
  if (!Number.isInteger(supp)) {
    return { ok: false, code: 'INVALID_SUPPLEMENTARY', error: 'Supplementary adjustment must be integer paise.' };
  }

  return {
    ok: true,
    basePayPaise: base,
    allowanceTotalPaise: allowanceTotal,
    grossPaise,
    deductionTotalPaise: deductionTotal,
    roundingPaise,
    netPaise,
    supplementaryPaise: supp,
    totalEntitlementPaise: netPaise + supp,
    earningLines,
    deductionLines,
  };
}

/**
 * Budget commitment & availability calculator (D15).
 * When expenditure is recognised against an order, the open commitment decreases by the recognised amount
 * so there is NEVER double counting!
 */
function computeBudgetSummary({ allocatedPaise, commitments = [], recognisedExpenditures = [], releasedCommitmentPaise = 0 }) {
  const allocated = Number(allocatedPaise || 0);
  const grossCommitted = (commitments || []).reduce((acc, c) => acc + Number(c.amountPaise || 0), 0);
  const recognised = (recognisedExpenditures || []).reduce((acc, e) => acc + Number(e.amountPaise || 0), 0);
  const recognisedAgainstCommitment = (recognisedExpenditures || []).reduce(
    (acc, e) => acc + Number(e.againstCommitmentPaise ?? e.amountPaise ?? 0),
    0
  );
  const released = Number(releasedCommitmentPaise || 0);
  const openCommitmentPaise = Math.max(0, grossCommitted - recognisedAgainstCommitment - released);
  const availablePaise = allocated - recognised - openCommitmentPaise;

  return {
    allocatedPaise: allocated,
    grossCommittedPaise: grossCommitted,
    recognisedPaise: recognised,
    releasedCommitmentPaise: released,
    openCommitmentPaise,
    availablePaise,
    overBudget: availablePaise < 0,
  };
}

/**
 * Append-only inventory movement ledger summarizer (D14).
 * Signed qty deltas:
 * - onHandDelta: opening (+), receipt (+), return_resellable (+), fulfil (-), issue (-), transfer_out (-), transfer_in (+), write_off (-), adjustment (+/-)
 * - reservedDelta: reserve (+), cancel_reserve (-), fulfil (-)
 */
function computeStockFromMovements(movements) {
  let onHand = 0;
  let reserved = 0;
  for (const m of movements || []) {
    const qty = Number(m.qty || 0);
    if (!Number.isInteger(qty) || qty === 0) continue;
    switch (m.movementType) {
      case 'opening':
      case 'receipt':
      case 'return_resellable':
      case 'transfer_in':
      case 'recovery':
        onHand += Math.abs(qty);
        break;
      case 'issue':
      case 'transfer_out':
      case 'write_off':
      case 'loss':
      case 'disposal':
        onHand -= Math.abs(qty);
        break;
      case 'reserve':
        reserved += Math.abs(qty);
        break;
      case 'cancel_reserve':
        reserved -= Math.abs(qty);
        break;
      case 'fulfil':
        onHand -= Math.abs(qty);
        reserved -= Math.abs(qty);
        break;
      case 'adjustment':
        onHand += qty;
        break;
      default:
        break;
    }
  }
  const available = onHand - reserved;
  return {
    ok: onHand >= 0 && reserved >= 0 && available >= 0,
    onHand,
    reserved,
    available,
  };
}

/**
 * Purchase Order goods receipt & over-receipt guard (D13).
 */
function evaluateGoodsReceipt({ orderedQty, previouslyAcceptedQty, deliveredQty, rejectedQty }) {
  const ordered = Number(orderedQty);
  const prevAcc = Number(previouslyAcceptedQty || 0);
  const delivered = Number(deliveredQty || 0);
  const rejected = Number(rejectedQty || 0);
  if (!Number.isInteger(ordered) || ordered <= 0) {
    return { ok: false, code: 'INVALID_ORDERED_QTY', error: 'Ordered quantity must be positive.' };
  }
  if (!Number.isInteger(delivered) || delivered < 0 || !Number.isInteger(rejected) || rejected < 0 || rejected > delivered) {
    return { ok: false, code: 'INVALID_RECEIPT_QTY', error: 'Rejected quantity cannot exceed delivered quantity.' };
  }
  const acceptedNow = delivered - rejected;
  const newAcceptedTotal = prevAcc + acceptedNow;
  if (newAcceptedTotal > ordered) {
    return {
      ok: false,
      code: 'OVER_RECEIPT_BLOCKED',
      error: `Accepted total (${newAcceptedTotal}) would exceed ordered quantity (${ordered}).`,
    };
  }
  return {
    ok: true,
    acceptedNow,
    rejectedNow: rejected,
    newAcceptedTotal,
    remainingQty: ordered - newAcceptedTotal,
    fullyReceived: newAcceptedTotal === ordered,
  };
}

/**
 * Admissions conversion metric (D23). Zero denominator -> unavailable (never 0%!).
 */
function computeAdmissionsConversion({ eligibleSubmitted, enrolledInCohort }) {
  const denom = Math.max(0, Number(eligibleSubmitted || 0));
  const num = Math.max(0, Number(enrolledInCohort || 0));
  if (denom === 0) {
    return { status: 'unavailable', numerator: num, denominator: 0, ratePercent: null, display: 'Unavailable (0 eligible)' };
  }
  const ratePercent = roundHalfUp((num / denom) * 100, 2);
  return { status: 'ok', numerator: num, denominator: denom, ratePercent, display: `${ratePercent.toFixed(2)}%` };
}

/**
 * Policy-aware expected register instance counter (C5 / D24).
 * Supports daily (1 per section per instructional day) OR period-based (multiple periods per section).
 * Excludes holidays & cancelled sessions; counts each register key ONCE!
 */
function computePolicyRegisterCoverage(expectedRegisters, finalisedKeys, opts = {}) {
  if (opts.queryFailed) {
    return {
      status: 'unavailable',
      finalisedCount: null,
      expectedCount: null,
      missingKeys: [],
      coveragePercent: null,
      display: 'Unavailable (data source error)',
    };
  }
  const activeExpected = new Set();
  for (const r of expectedRegisters || []) {
    if (r.isHoliday || r.isCancelled) continue;
    activeExpected.add(r.key);
  }
  const finalisedSet = new Set();
  for (const k of finalisedKeys || []) {
    if (activeExpected.has(k)) finalisedSet.add(k);
  }
  const expectedCount = activeExpected.size;
  const finalisedCount = finalisedSet.size;
  const missingKeys = [...activeExpected].filter((k) => !finalisedSet.has(k));

  if (expectedCount === 0) {
    return {
      status: 'unavailable',
      finalisedCount: 0,
      expectedCount: 0,
      missingKeys: [],
      coveragePercent: null,
      display: 'Unavailable (no scheduled registers)',
    };
  }
  const pct = roundHalfUp((finalisedCount / expectedCount) * 100, 2);
  return {
    status: finalisedCount === 0 ? 'measured_zero' : 'ok',
    finalisedCount,
    expectedCount,
    missingKeys,
    coveragePercent: pct,
    display: `${pct.toFixed(2)}%`,
  };
}

/**
 * Net collections & positive dues reconciliation (D25).
 * Pending claims add ZERO; reversals & refunds are separated cleanly without double subtraction;
 * unapplied credits are reported separately and NEVER netted across unrelated debtors!
 */
function computeNetCollectionsAndDues({
  postedReceiptsPaise = 0,
  postedReversalsPaise = 0,
  postedRefundsPaise = 0,
  pendingClaimsPaise = 0,
  invoiceBalances = [],
  unappliedCreditsPaise = 0,
  unmatchedBankCreditsPaise = 0,
}) {
  const gross = Number(postedReceiptsPaise || 0);
  const rev = Number(postedReversalsPaise || 0);
  const ref = Number(postedRefundsPaise || 0);
  const netReceiptsPaise = gross - rev - ref;
  let positiveDuesPaise = 0;
  for (const bal of invoiceBalances || []) {
    const v = Number(bal || 0);
    if (v > 0) positiveDuesPaise += v;
  }
  return {
    grossReceiptsPaise: gross,
    postedReversalsPaise: rev,
    postedRefundsPaise: ref,
    netReceiptsPaise,
    pendingClaimsExcludedPaise: Number(pendingClaimsPaise || 0),
    positiveDuesPaise,
    unappliedCreditsPaise: Number(unappliedCreditsPaise || 0),
    unmatchedBankCreditsPaise: Number(unmatchedBankCreditsPaise || 0),
  };
}

/**
 * Governance & conflict-of-interest checker (D26).
 * Enforces self-approval prohibition across ALL roles & delegations of the same real person.
 */
function evaluateApprovalEligibility({
  actorProfileId,
  requesterProfileId,
  expectedVersion,
  actualVersion,
  amountPaise = null,
  policyLimitPaise = null,
  delegationExpiresAt = null,
  now = new Date(),
  status = 'pending',
}) {
  if (status !== 'pending') {
    return { ok: false, code: 'ALREADY_DECIDED', error: 'This approval request has already been decided.' };
  }
  if (expectedVersion !== undefined && expectedVersion !== actualVersion) {
    return { ok: false, code: 'STALE_VERSION', error: 'This request changed since you opened it. Refresh and review again.' };
  }
  if (!actorProfileId || !requesterProfileId) {
    return { ok: false, code: 'MISSING_IDENTITY', error: 'Identity verification failed.' };
  }
  if (actorProfileId === requesterProfileId) {
    return { ok: false, code: 'SELF_APPROVAL_PROHIBITED', error: 'You cannot approve your own request, even under another role.' };
  }
  if (delegationExpiresAt && new Date(delegationExpiresAt).getTime() <= now.getTime()) {
    return { ok: false, code: 'DELEGATION_EXPIRED', error: 'Your delegated approval authority has expired.' };
  }
  if (amountPaise !== null && policyLimitPaise !== null && Number(amountPaise) > Number(policyLimitPaise)) {
    return { ok: false, code: 'OVER_POLICY_LIMIT', error: 'This amount exceeds your approval limit. Escalate to the next approver.' };
  }
  return { ok: true };
}

/**
 * Safe minimal public certificate verification projection (D19).
 * NEVER discloses student name, DOB, phone, student ID, PDF URL, or issuer name!
 */
function buildPublicCertificateProjection(cert) {
  if (!cert) {
    return { valid: false, status: 'not_found', message: 'No matching certificate record was found.' };
  }
  if (cert.revokedAt) {
    return {
      valid: false,
      status: 'revoked',
      certificateType: cert.certificateType,
      issuedOn: cert.issuedOn,
      revokedOn: String(cert.revokedAt).slice(0, 10),
      message: 'This certificate has been revoked and is no longer valid.',
    };
  }
  return {
    valid: true,
    status: 'valid',
    certificateType: cert.certificateType,
    issuedOn: cert.issuedOn,
    message: 'This certificate record is currently valid.',
  };
}

/**
 * Opaque, unguessable verification code generator (Web Crypto).
 */
function generateOpaqueVerificationCode() {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Formula-safe CSV row formatter (D32).
 */
function formatSafeCsvRow(cells) {
  return (cells || [])
    .map((c) => {
      const safe = sanitizeCsvCell(String(c ?? ''));
      if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
      return safe;
    })
    .join(',');
}

/**
 * Checks whether a pickup handover conflicts with active transport boarding or hostel checkout.
 */
function detectCustodyConflict({ activeTripState, hostelOutActive, existingHandoverCompleted }) {
  const conflicts = [];
  if (existingHandoverCompleted) conflicts.push('DUPLICATE_HANDOVER');
  if (activeTripState === 'boarded') conflicts.push('STUDENT_ABOARD_TRANSPORT');
  if (hostelOutActive) conflicts.push('HOSTEL_GATE_CONFLICT');
  return { ok: conflicts.length === 0, conflicts };
}

/**
 * Reconciles complaint routing avoiding implicated staff across ALL active roles.
 */
function pickComplaintAssignee({ candidateProfileIds = [], implicatedProfileIds = [], restrictedQueueFallback = null }) {
  const blocked = new Set(implicatedProfileIds || []);
  const eligible = (candidateProfileIds || []).filter((id) => id && !blocked.has(id));
  if (eligible.length > 0) return { assigneeProfileId: eligible[0], usedRestrictedFallback: false };
  return { assigneeProfileId: restrictedQueueFallback, usedRestrictedFallback: true };
}

/**
 * R1: Authoritative current-offer resolver shared by staff & applicant views.
 * Never exposes internal notes; ignores expired/released offers; deterministic ordering.
 */
function selectCurrentApplicationOffer(offers, nowMs = Date.now()) {
  const list = Array.isArray(offers) ? [...offers] : [];
  list.sort((a, b) => {
    const ta = new Date(a.offered_at || 0).getTime();
    const tb = new Date(b.offered_at || 0).getTime();
    if (tb !== ta) return tb - ta;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });
  const active = list.find(
    (o) => o && o.status === 'active' && new Date(o.expires_at || 0).getTime() > nowMs
  );
  return active
    ? {
        id: active.id,
        status: 'active',
        offeredAt: active.offered_at,
        expiresAt: active.expires_at,
      }
    : null;
}

/**
 * R2: Single authoritative per-invoice balance computation shared across Management, Family,
 * Accounts, Exit Checks & Reports.
 * - `finance_apply_invoice_adjustment` already updates stored `total_paise` (fines) and
 *   `concession_paise` (concessions/waivers/credit notes), so adjustments are NOT double-counted.
 * - Subtracts valid `payment_allocations` + `debtor_credit_usages (applied_to_invoice)`,
 *   and restores ONLY posted `reversal_allocations`.
 * - Pending claims are excluded from dues and receipts; unapplied credits are reported separately.
 * - Excludes void obligations; sums positive per-invoice balances.
 * - When `asOfDateIst` is supplied before today, verifies required timestamps exist; if historical
 *   reconstruction lacks timestamps, returns `status: 'unavailable'`.
 */
function computeAuthoritativeInvoiceLedger({
  invoices = [],
  allocations = [],
  creditUsages = [],
  reversalAllocations = [],
  payments = [],
  pendingClaims = [],
  asOfDateIst = null,
  todayIst = null,
}) {
  const historical = Boolean(asOfDateIst && todayIst && asOfDateIst < todayIst);
  if (historical) {
    const missingTs =
      allocations.some((a) => !a.posted_at && !a.created_at) ||
      creditUsages.some((u) => !u.created_at) ||
      reversalAllocations.some((ra) => !ra.reversal_posted_at);
    if (missingTs) {
      return {
        status: 'unavailable',
        reason: 'Historical cutoff reconstruction lacks complete posting timestamps.',
        positiveDuesPaise: null,
        unappliedCreditsPaise: null,
        pendingClaimsExcludedPaise: null,
        invoices: [],
      };
    }
  }

  const endCutoffMs = asOfDateIst ? new Date(`${asOfDateIst}T23:59:59.999+05:30`).getTime() : null;
  const inWindow = (iso) => {
    if (endCutoffMs === null) return true;
    if (!iso) return false;
    return new Date(iso).getTime() <= endCutoffMs;
  };

  const validInvIds = new Set();
  for (const inv of invoices) {
    if (endCutoffMs !== null && inv.created_at && !inWindow(inv.created_at)) continue;
    validInvIds.add(inv.id);
  }

  const paidByInv = new Map();
  for (const a of allocations) {
    if (!validInvIds.has(a.invoice_id)) continue;
    if (!inWindow(a.posted_at || a.created_at)) continue;
    paidByInv.set(a.invoice_id, (paidByInv.get(a.invoice_id) ?? 0) + Number(a.amount_paise ?? 0));
  }
  for (const cu of creditUsages) {
    if (cu.usage_type !== 'applied_to_invoice' || !cu.invoice_id || !validInvIds.has(cu.invoice_id)) continue;
    if (!inWindow(cu.created_at)) continue;
    paidByInv.set(cu.invoice_id, (paidByInv.get(cu.invoice_id) ?? 0) + Number(cu.amount_paise ?? 0));
  }
  for (const ra of reversalAllocations) {
    if (!validInvIds.has(ra.invoice_id) || !ra.reversal_posted_at) continue;
    if (!inWindow(ra.reversal_posted_at)) continue;
    paidByInv.set(ra.invoice_id, (paidByInv.get(ra.invoice_id) ?? 0) - Number(ra.amount_paise ?? 0));
  }

  let positiveDuesPaise = 0;
  const computedInvoices = [];
  for (const inv of invoices) {
    if (!validInvIds.has(inv.id)) continue;
    const effectiveChargePaise = Math.max(0, Number(inv.total_paise ?? 0) - Number(inv.concession_paise ?? 0));
    const netPaidPaise = Math.max(0, paidByInv.get(inv.id) ?? 0);
    const balancePaise = inv.state === 'void' ? 0 : Math.max(0, effectiveChargePaise - netPaidPaise);
    if (balancePaise > 0) positiveDuesPaise += balancePaise;
    computedInvoices.push({
      id: inv.id,
      state: inv.state,
      effectiveChargePaise,
      netPaidPaise,
      balancePaise,
    });
  }

  const grossUnapplied = (payments || [])
    .filter((p) => inWindow(p.posted_at || p.created_at))
    .reduce((acc, p) => acc + Number(p.unapplied_credit_paise ?? 0), 0);
  const usedUnapplied = (creditUsages || [])
    .filter((u) => inWindow(u.created_at))
    .reduce((acc, u) => acc + Number(u.amount_paise ?? 0), 0);
  const unappliedCreditsPaise = Math.max(0, grossUnapplied - usedUnapplied);

  const pendingClaimsExcludedPaise = (pendingClaims || [])
    .filter((c) => ['submitted', 'reviewing', 'clarification'].includes(c.status) && inWindow(c.created_at))
    .reduce((acc, c) => acc + Number(c.amount_paise ?? 0), 0);

  return {
    status: 'ok',
    reason: null,
    positiveDuesPaise,
    unappliedCreditsPaise,
    pendingClaimsExcludedPaise,
    invoices: computedInvoices,
  };
}

/**
 * R3: Classifies active memberships during staff exit so guardian/student/other-school/other-branch
 * memberships are strictly preserved and ambiguous links require explicit HR review.
 */
function classifyExitMemberships(memberships, { schoolId, branchId = null }) {
  const revoke = [];
  const preserve = [];
  const ambiguous = [];
  const PROTECTED = new Set(['guardian', 'student']);
  for (const m of memberships || []) {
    if (m.status !== 'active') continue;
    if (m.school_id !== schoolId || PROTECTED.has(m.role_code)) {
      preserve.push(m);
      continue;
    }
    if (branchId && m.branch_id && m.branch_id !== branchId) {
      preserve.push(m);
      continue;
    }
    if (branchId && !m.branch_id) {
      ambiguous.push(m);
      continue;
    }
    revoke.push(m);
  }
  return { revoke, preserve, ambiguous };
}

/**
 * R4: Action-specific Family module access resolver. Default DENY when scope is missing!
 * Students reading their own record get self-service modules (except guardian-only consents/finance decisions).
 */
function evaluateFamilyModuleAccess({ isOwnStudent = false, scopes = [], enabledFlags = {} }) {
  const s = new Set(Array.isArray(scopes) ? scopes : []);
  const has = (k) => isOwnStudent || s.has(k);
  return {
    library: Boolean(enabledFlags.library) && has('library'),
    transport: Boolean(enabledFlags.transport) && has('transport'),
    transportLocation: Boolean(enabledFlags.transportLocation) && has('transport'),
    certificates: Boolean(enabledFlags.certificates) && has('certificates'),
    activities: Boolean(enabledFlags.activities) && has('activities'),
    healthSummaries: Boolean(enabledFlags.healthSummaries) && has('health_summary'),
  };
}

module.exports = {
  normalizeIdentifierPreserveZeros,
  computePayrollItem,
  computeBudgetSummary,
  computeStockFromMovements,
  evaluateGoodsReceipt,
  computeAdmissionsConversion,
  computePolicyRegisterCoverage,
  computeNetCollectionsAndDues,
  evaluateApprovalEligibility,
  buildPublicCertificateProjection,
  generateOpaqueVerificationCode,
  formatSafeCsvRow,
  detectCustodyConflict,
  pickComplaintAssignee,
  selectCurrentApplicationOffer,
  computeAuthoritativeInvoiceLedger,
  classifyExitMemberships,
  evaluateFamilyModuleAccess,
};
