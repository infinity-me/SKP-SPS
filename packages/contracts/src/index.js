'use strict';

const ALLOWED_ATTENDANCE_STATUSES = Object.freeze(['present', 'absent', 'late', 'leave']);
const ALLOWED_ROLES = Object.freeze(['admin', 'teacher', 'student', 'guest']);

function createRequestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function errorEnvelope({ code, message, fieldErrors = null, requestId = null }) {
  return {
    success: false,
    code,
    message,
    ...(fieldErrors ? { fieldErrors } : {}),
    requestId: requestId || createRequestId(),
  };
}

function validatePaymentClaimPayload(body = {}) {
  const errors = {};
  if (!body.instructionId || typeof body.instructionId !== 'string') {
    errors.instructionId = 'instructionId is required.';
  }
  if (!body.reference || typeof body.reference !== 'string' || body.reference.trim().length < 4) {
    errors.reference = 'A valid bank reference / UTR (min 4 chars) is required.';
  }
  if (!Number.isSafeInteger(body.amountPaise) || body.amountPaise <= 0) {
    errors.amountPaise = 'amountPaise must be a positive integer.';
  }
  if (typeof body.transferDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.transferDate)) {
    errors.transferDate = 'transferDate must be YYYY-MM-DD.';
  }
  // Explicitly disallow client-supplied authority fields (13-FINANCE.md)
  for (const forbidden of ['status', 'verified', 'receiptNo', 'receipt_no', 'reviewerId', 'schoolId', 'studentId']) {
    if (forbidden in body && body[forbidden] !== undefined) {
      errors[forbidden] = `Field "${forbidden}" cannot be supplied by the client.`;
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

function validateAttendanceBulk(records) {
  if (!Array.isArray(records) || records.length === 0) {
    return { valid: false, errors: { records: 'Non-empty records array is required.' } };
  }
  const errors = {};
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const studentId = Number(r?.studentId);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      errors[`records[${i}].studentId`] = 'Valid positive studentId required.';
    }
    if (!r?.date || Number.isNaN(Date.parse(r.date))) {
      errors[`records[${i}].date`] = 'Valid date required.';
    }
    if (!ALLOWED_ATTENDANCE_STATUSES.includes(r?.status)) {
      errors[`records[${i}].status`] = `Status must be one of: ${ALLOWED_ATTENDANCE_STATUSES.join(', ')}.`;
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

function toSafeUser(user) {
  if (!user) return null;
  const { password, ...safe } = user;
  return safe;
}

module.exports = {
  ALLOWED_ATTENDANCE_STATUSES,
  ALLOWED_ROLES,
  createRequestId,
  errorEnvelope,
  validatePaymentClaimPayload,
  validateAttendanceBulk,
  toSafeUser,
};
