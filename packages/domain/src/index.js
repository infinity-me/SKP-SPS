'use strict';

/**
 * Pure domain rules for SKP School OS 2.0.
 * Zero DB, HTTP, or framework dependencies.
 */

const SCHOOL_TIMEZONE = 'Asia/Kolkata';

// ── Money (Integer Paise) ────────────────────────────────────────────────────

function assertPaise(value, field = 'amountPaise') {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${field} must be a non-negative integer in paise.`);
  }
  return value;
}

function rupeesToPaise(rupees) {
  const num = typeof rupees === 'string' ? Number(rupees.trim()) : rupees;
  if (!Number.isFinite(num) || num < 0) {
    throw new RangeError('rupees must be a finite non-negative number.');
  }
  return Math.round(num * 100);
}

function formatINR(paise) {
  assertPaise(paise);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function normalizeBankReference(ref) {
  return String(ref ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-_/]+/g, '');
}

/**
 * Compute authoritative invoice balance & derived state from posted movements.
 * Claims alone NEVER affect balance.
 */
function computeInvoiceState({ totalPaise, concessionPaise = 0, allocatedPaise = 0, reversedPaise = 0, voided = false, dueDate, todayIso }) {
  assertPaise(totalPaise, 'totalPaise');
  assertPaise(concessionPaise, 'concessionPaise');
  assertPaise(allocatedPaise, 'allocatedPaise');
  assertPaise(reversedPaise, 'reversedPaise');

  const netChargePaise = Math.max(0, totalPaise - concessionPaise);
  const netPaidPaise = Math.max(0, allocatedPaise - reversedPaise);
  const balancePaise = voided ? 0 : Math.max(0, netChargePaise - netPaidPaise);
  const unappliedCreditPaise = voided ? netPaidPaise : Math.max(0, netPaidPaise - netChargePaise);

  let state = 'open';
  if (voided) {
    state = 'void';
  } else if (balancePaise === 0 && netChargePaise > 0) {
    state = 'paid';
  } else if (netPaidPaise > 0 && balancePaise > 0) {
    state = 'partial';
  }

  const overdue = !voided && balancePaise > 0 && Boolean(dueDate && todayIso && dueDate < todayIso);
  return { netChargePaise, netPaidPaise, balancePaise, unappliedCreditPaise, state, overdue };
}

/**
 * Verify balanced manual payment posting invariants (13-FINANCE.md).
 */
function validatePostingAllocations({ paymentAmountPaise, allocations, allowUnappliedCredit = false }) {
  assertPaise(paymentAmountPaise, 'paymentAmountPaise');
  if (paymentAmountPaise <= 0) throw new RangeError('paymentAmountPaise must be > 0.');

  let allocatedSum = 0;
  for (const alloc of allocations) {
    assertPaise(alloc.amountPaise, 'allocation.amountPaise');
    if (alloc.amountPaise <= 0) throw new RangeError('Each allocation must be positive.');
    if (alloc.amountPaise > alloc.invoiceBalancePaise) {
      throw new RangeError(`Allocation exceeds invoice balance for ${alloc.invoiceId}.`);
    }
    allocatedSum += alloc.amountPaise;
  }

  if (allocatedSum > paymentAmountPaise) {
    throw new RangeError('Sum of allocations cannot exceed payment amount.');
  }

  const unappliedCreditPaise = paymentAmountPaise - allocatedSum;
  if (unappliedCreditPaise > 0 && !allowUnappliedCredit) {
    throw new RangeError('Overpayment requires an approved unapplied credit policy.');
  }

  return { allocatedSum, unappliedCreditPaise };
}

/**
 * Maker-checker invariant across ALL roles of the same actor.
 */
function assertDistinctApprover(creatorProfileId, approverProfileId, action = 'approval') {
  if (!creatorProfileId || !approverProfileId) {
    throw new Error(`Both creator and approver identities are required for ${action}.`);
  }
  if (creatorProfileId === approverProfileId) {
    throw new Error(`Self-${action} is prohibited (separation of duties).`);
  }
}

// ── Dates (Asia/Kolkata) ─────────────────────────────────────────────────────

function toSchoolDateIso(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SCHOOL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const m = {};
  for (const p of parts) m[p.type] = p.value;
  return `${m.year}-${m.month}-${m.day}`;
}

function isValidDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// ── Weighted Academic Scoring (14-ACADEMICS.md) ──────────────────────────────

/**
 * Compute weighted percentage from components: [{ earned, max, weight, outcome }]
 * Distinguishes missing vs absent vs exempt vs scored.
 * Never coerces missing marks to 0!
 */
function computeWeightedScore(components, roundDecimals = 2) {
  if (!Array.isArray(components) || components.length === 0) {
    return { complete: false, percentage: null, missingCount: 0 };
  }

  let totalWeight = 0;
  let weightedRatio = 0;
  let missingCount = 0;

  for (const c of components) {
    const outcome = c.outcome || 'scored';
    if (outcome === 'exempt') continue;
    if (!Number.isFinite(c.max) || c.max <= 0) {
      throw new RangeError('Component max score must be > 0.');
    }
    if (!Number.isFinite(c.weight) || c.weight <= 0) {
      throw new RangeError('Component weight must be > 0.');
    }
    if (outcome === 'missing') {
      missingCount++;
      totalWeight += c.weight;
      continue;
    }
    if (outcome === 'absent') {
      if (c.earned !== null && c.earned !== undefined) {
        throw new RangeError('Absent outcome must not carry a numeric score.');
      }
      totalWeight += c.weight;
      continue; // contributes 0 to numerator, stays in denominator
    }
    if (!Number.isFinite(c.earned) || c.earned < 0 || c.earned > c.max) {
      throw new RangeError(`Earned score must be between 0 and ${c.max}.`);
    }
    totalWeight += c.weight;
    weightedRatio += (c.earned / c.max) * c.weight;
  }

  if (missingCount > 0 || totalWeight === 0) {
    return { complete: false, percentage: null, missingCount };
  }

  const rawPct = (weightedRatio / totalWeight) * 100;
  const factor = 10 ** roundDecimals;
  return { complete: true, percentage: Math.round(rawPct * factor) / factor, missingCount: 0 };
}

// ── State Machines ───────────────────────────────────────────────────────────

const TRANSITIONS = {
  register: {
    draft: ['finalised'],
    finalised: ['corrected'],
    corrected: ['corrected'],
  },
  assignment: {
    draft: ['scheduled', 'published'],
    scheduled: ['published', 'draft'],
    published: ['closed'],
    closed: ['published'],
  },
  submission: {
    draft: ['submitted'],
    submitted: ['reviewed', 'returned'],
    reviewed: ['returned'],
    returned: ['resubmitted'],
    resubmitted: ['reviewed', 'returned'],
  },
  exam: {
    planned: ['scheduled'],
    scheduled: ['marks_open'],
    marks_open: ['review'],
    review: ['marks_open', 'locked'],
    locked: ['published'],
    published: [],
  },
  report: {
    draft: ['approved'],
    approved: ['released', 'draft'],
    released: ['superseded'],
    superseded: [],
  },
  claim: {
    submitted: ['reviewing', 'clarification', 'rejected', 'withdrawn'],
    reviewing: ['clarification', 'verified', 'rejected'],
    clarification: ['reviewing', 'withdrawn'],
    verified: [],
    rejected: [],
    withdrawn: [],
  },
  admission: {
    draft: ['submitted'],
    submitted: ['under_review', 'correction_requested'],
    correction_requested: ['submitted'],
    under_review: ['offered', 'waitlisted', 'declined'],
    waitlisted: ['offered', 'declined'],
    offered: ['accepted', 'expired', 'declined'],
    accepted: ['payment_pending', 'enrolled'],
    payment_pending: ['enrolled', 'expired'],
    enrolled: [],
    expired: [],
    declined: [],
  },
};

function canTransition(machine, from, to) {
  const table = TRANSITIONS[machine];
  if (!table) throw new Error(`Unknown state machine: ${machine}`);
  return Array.isArray(table[from]) && table[from].includes(to);
}

function assertTransition(machine, from, to) {
  if (!canTransition(machine, from, to)) {
    throw new Error(`Invalid ${machine} transition: ${from} -> ${to}`);
  }
}

module.exports = {
  SCHOOL_TIMEZONE,
  assertPaise,
  rupeesToPaise,
  formatINR,
  normalizeBankReference,
  computeInvoiceState,
  validatePostingAllocations,
  assertDistinctApprover,
  toSchoolDateIso,
  isValidDateOnly,
  computeWeightedScore,
  TRANSITIONS,
  canTransition,
  assertTransition,
};
