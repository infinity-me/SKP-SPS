'use strict';

/**
 * Pure Phase 5 Academic Rules Engine for SKP School OS 2.0.
 * Zero DB / HTTP / framework dependencies so unit tests and Workers/Next routes share ONE source of truth.
 */

const { parseCsvRows, sanitizeCsvCell } = require('./finance.js');

function roundHalfUp(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

/**
 * Attendance rate & register coverage calculator (never turns zero denominator into 0%!).
 * @param {Array<{ status: 'present'|'absent'|'late'|'leave' }>} entries
 * @param {{ lateCountsAsPresent?: boolean, excludeApprovedLeave?: boolean, roundingDecimals?: number }} policy
 */
function computeAttendanceMetrics(entries, policy = {}) {
  const lateCountsAsPresent = policy.lateCountsAsPresent !== false;
  const excludeApprovedLeave = policy.excludeApprovedLeave !== false;
  const decimals = Number.isInteger(policy.roundingDecimals) ? policy.roundingDecimals : 2;

  let present = 0;
  let late = 0;
  let absent = 0;
  let approvedLeave = 0;

  for (const e of entries || []) {
    if (e.status === 'present') present++;
    else if (e.status === 'late') late++;
    else if (e.status === 'absent') absent++;
    else if (e.status === 'leave') approvedLeave++;
  }

  const numerator = present + (lateCountsAsPresent ? late : 0);
  const denominator = present + late + absent + (excludeApprovedLeave ? 0 : approvedLeave);

  if (denominator === 0) {
    return {
      present,
      late,
      absent,
      approvedLeave,
      numerator: 0,
      denominator: 0,
      ratePercent: null,
      displayRate: 'No recorded sessions yet',
    };
  }

  const ratePercent = roundHalfUp((numerator / denominator) * 100, decimals);
  return {
    present,
    late,
    absent,
    approvedLeave,
    numerator,
    denominator,
    ratePercent,
    displayRate: `${ratePercent.toFixed(decimals)}%`,
  };
}

function computeRegisterCoverage(finalisedCount, expectedCount, decimals = 2) {
  const fin = Math.max(0, Number(finalisedCount || 0));
  const exp = Math.max(0, Number(expectedCount || 0));
  if (exp === 0) {
    return { finalisedCount: fin, expectedCount: exp, coveragePercent: null, displayCoverage: 'No scheduled registers yet' };
  }
  const pct = roundHalfUp((fin / exp) * 100, decimals);
  return { finalisedCount: fin, expectedCount: exp, coveragePercent: pct, displayCoverage: `${pct.toFixed(decimals)}%` };
}

/**
 * Exact weighted examination/report score calculation.
 * Guarantees 40/50@40% + 45/50@60% = 86% and 40/50@40% + 40/50@60% = 80%.
 * Rejects zero maxima, negative scores, over-maximum scores, missing marks, and inconsistent weights.
 */
function computeWeightedResult(components, policy = {}) {
  const decimals = Number.isInteger(policy.roundingDecimals) ? policy.roundingDecimals : 2;
  const absentCountsAsZero = policy.absentCountsAsZero !== false;
  const exemptPolicy = policy.exemptPolicy || 'exclude_and_reweight'; // 'exclude_and_reweight' | 'reject'
  const bands = Array.isArray(policy.gradeBands) ? policy.gradeBands : [];

  if (!Array.isArray(components) || components.length === 0) {
    return { ok: false, code: 'NO_COMPONENTS', error: 'At least one paper/component is required.' };
  }

  let activeWeightSum = 0;
  let weightedRatioSum = 0;
  let hasMissing = false;
  let rawObtainedTotal = 0;
  let rawMaxTotal = 0;
  const lines = [];

  for (const c of components) {
    const maxScore = Number(c.maxScore);
    const weight = Number(c.weight);
    if (!Number.isFinite(maxScore) || maxScore <= 0) {
      return { ok: false, code: 'INVALID_MAX_SCORE', error: `Paper "${c.label || ''}" must have a positive maximum score.` };
    }
    if (!Number.isFinite(weight) || weight <= 0) {
      return { ok: false, code: 'INVALID_WEIGHT', error: `Paper "${c.label || ''}" must have a positive weight.` };
    }

    if (c.outcome === 'missing') {
      hasMissing = true;
      lines.push({ ...c, included: false, weightedPercent: null });
      continue;
    }

    if (c.outcome === 'exempt') {
      if (exemptPolicy === 'reject') {
        return { ok: false, code: 'EXEMPT_RULE_MISSING', error: `No exemption rule approved for "${c.label || ''}".` };
      }
      lines.push({ ...c, included: false, weightedPercent: null });
      continue;
    }

    if (c.outcome === 'absent') {
      if (absentCountsAsZero) {
        activeWeightSum += weight;
        rawMaxTotal += maxScore;
        lines.push({ ...c, included: true, weightedPercent: 0 });
      } else {
        lines.push({ ...c, included: false, weightedPercent: null });
      }
      continue;
    }

    if (c.outcome !== 'scored') {
      return { ok: false, code: 'INVALID_OUTCOME', error: `Unknown outcome "${c.outcome}".` };
    }

    const score = Number(c.score);
    if (!Number.isFinite(score) || score < 0) {
      return { ok: false, code: 'NEGATIVE_SCORE', error: `Score for "${c.label || ''}" cannot be negative.` };
    }
    if (score > maxScore) {
      return { ok: false, code: 'OVER_MAX_SCORE', error: `Score ${score} exceeds maximum ${maxScore} for "${c.label || ''}".` };
    }
    const maxDec = Number.isInteger(policy.scorePrecision) ? policy.scorePrecision : 2;
    const scoreStr = String(c.score ?? '').trim();
    if (scoreStr.includes('.') && scoreStr.split('.')[1].length > maxDec) {
      return { ok: false, code: 'INVALID_PRECISION', error: `Score "${scoreStr}" exceeds allowed ${maxDec} decimal places.` };
    }

    const ratio = score / maxScore;
    activeWeightSum += weight;
    weightedRatioSum += ratio * weight;
    rawObtainedTotal += score;
    rawMaxTotal += maxScore;
    lines.push({ ...c, included: true, weightedPercent: roundHalfUp(ratio * 100, decimals) });
  }

  if (hasMissing) {
    return { ok: false, code: 'MISSING_MARKS', error: 'One or more paper scores are still missing.', lines };
  }
  if (activeWeightSum <= 0) {
    return { ok: false, code: 'ZERO_ACTIVE_WEIGHT', error: 'No gradable papers remain after exclusions.' };
  }

  const percentage = roundHalfUp((weightedRatioSum / activeWeightSum) * 100, decimals);
  let grade = null;
  let gradeLabel = null;
  if (bands.length > 0) {
    const sorted = [...bands].sort((a, b) => Number(b.minPercent) - Number(a.minPercent));
    const hit = sorted.find((b) => percentage >= Number(b.minPercent));
    if (hit) {
      grade = hit.grade;
      gradeLabel = hit.label || hit.grade;
    }
  }
  const passPercent = policy.passPercent !== undefined && policy.passPercent !== null ? Number(policy.passPercent) : null;
  const passed = passPercent === null ? null : percentage >= passPercent;

  return {
    ok: true,
    rawObtainedTotal: roundHalfUp(rawObtainedTotal, 2),
    rawMaxTotal: roundHalfUp(rawMaxTotal, 2),
    activeWeightSum: roundHalfUp(activeWeightSum, 2),
    percentage,
    grade,
    gradeLabel,
    passed,
    lines,
  };
}

/**
 * Consistent marks CSV parser for BOTH preview and commit.
 * Preserves leading zeros on admission numbers! Never turns blank cells into scored zero!
 */
function parseMarksCsv(csvText, { maxScore, rosterByAdmissionNo, allowedDecimals = 2 }) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { ok: false, error: 'CSV must include a header row and at least one student row.', entries: [], errors: [] };
  }
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const admIdx = header.findIndex((h) => ['admission_no', 'admissionno', 'admission no', 'student_id'].includes(h));
  const outIdx = header.findIndex((h) => ['outcome', 'status'].includes(h));
  const scoreIdx = header.findIndex((h) => ['score', 'marks', 'obtained'].includes(h));
  const reasonIdx = header.findIndex((h) => ['reason', 'note', 'remarks'].includes(h));
  if (admIdx < 0 || scoreIdx < 0) {
    return { ok: false, error: 'CSV must contain admission_no and score columns.', entries: [], errors: [] };
  }

  const seenAdm = new Set();
  const entries = [];
  const errors = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const rowNo = i + 1;
    const admNo = String(r[admIdx] ?? '').trim(); // Preserve leading zeros!
    const rawOutcome = outIdx >= 0 ? String(r[outIdx] ?? '').trim().toLowerCase() : '';
    const rawScore = String(r[scoreIdx] ?? '').trim();
    const reason = reasonIdx >= 0 ? String(r[reasonIdx] ?? '').trim() : '';

    if (!admNo) {
      errors.push({ rowNo, code: 'EMPTY_ADMISSION_NO', message: `Row ${rowNo}: admission number is missing.` });
      continue;
    }
    if (seenAdm.has(admNo)) {
      errors.push({ rowNo, code: 'DUPLICATE_ROW', message: `Row ${rowNo}: duplicate admission number "${admNo}".` });
      continue;
    }
    seenAdm.add(admNo);

    const rosterEntry = rosterByAdmissionNo instanceof Map ? rosterByAdmissionNo.get(admNo) : rosterByAdmissionNo?.[admNo];
    if (!rosterEntry) {
      errors.push({ rowNo, code: 'UNMATCHED_ROSTER', message: `Row ${rowNo}: admission number "${admNo}" is not in this paper's roster.` });
      continue;
    }

    // Empty score with no explicit outcome => 'missing' (NEVER scored 0!)
    if (!rawScore && (!rawOutcome || rawOutcome === 'missing')) {
      entries.push({ rowNo, admissionNo: admNo, enrolmentId: rosterEntry.enrolmentId, outcome: 'missing', score: null, reason: reason || null });
      continue;
    }
    if (rawOutcome === 'absent' || rawOutcome === 'exempt') {
      if (rawScore !== '') {
        errors.push({ rowNo, code: 'SCORE_WITH_NON_SCORED_OUTCOME', message: `Row ${rowNo}: "${rawOutcome}" must leave the score blank.` });
        continue;
      }
      entries.push({ rowNo, admissionNo: admNo, enrolmentId: rosterEntry.enrolmentId, outcome: rawOutcome, score: null, reason: reason || null });
      continue;
    }
    if (rawOutcome && rawOutcome !== 'scored') {
      errors.push({ rowNo, code: 'INVALID_OUTCOME', message: `Row ${rowNo}: outcome "${rawOutcome}" must be scored, absent, exempt, or missing.` });
      continue;
    }
    if (!/^\d+(?:\.\d+)?$/.test(rawScore)) {
      errors.push({ rowNo, code: 'INVALID_SCORE', message: `Row ${rowNo}: score "${rawScore}" is not a valid non-negative number.` });
      continue;
    }
    if (rawScore.includes('.') && rawScore.split('.')[1].length > allowedDecimals) {
      errors.push({ rowNo, code: 'INVALID_PRECISION', message: `Row ${rowNo}: score "${rawScore}" exceeds ${allowedDecimals} decimal places.` });
      continue;
    }
    const score = Number(rawScore);
    if (score > maxScore) {
      errors.push({ rowNo, code: 'OVER_MAX_SCORE', message: `Row ${rowNo}: score ${score} exceeds maximum ${maxScore}.` });
      continue;
    }
    entries.push({ rowNo, admissionNo: admNo, enrolmentId: rosterEntry.enrolmentId, outcome: 'scored', score, reason: reason || null });
  }

  return { ok: errors.length === 0, entries, errors };
}

function buildMarksExportCsv(rows) {
  const lines = ['admission_no,student_name,outcome,score,reason'];
  for (const r of rows || []) {
    lines.push([
      sanitizeCsvCell(String(r.admissionNo ?? '')),
      sanitizeCsvCell(String(r.studentName ?? '')),
      sanitizeCsvCell(String(r.outcome ?? 'missing')),
      r.outcome === 'scored' && r.score !== null && r.score !== undefined ? String(r.score) : '',
      sanitizeCsvCell(String(r.reason ?? '')),
    ].join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Deterministic timetable conflict validator & bounded local scheduler.
 * Hard conflicts NEVER allowed in a published schedule: teacher, section, room, unavailable slot,
 * closed day, or room capacity < section size.
 */
function detectTimetableConflicts(entries, { rooms = new Map(), sectionSizes = new Map(), unavailable = new Set(), closedDays = new Set() } = {}) {
  const conflicts = [];
  const byTeacher = new Map();
  const bySection = new Map();
  const byRoom = new Map();

  for (const e of entries || []) {
    const slotKey = `${e.dayOfWeek}:${e.periodSlotId}`;
    if (closedDays.has(Number(e.dayOfWeek))) {
      conflicts.push({ code: 'CLOSED_DAY', message: `Day ${e.dayOfWeek} is closed.`, entry: e });
    }
    if (unavailable.has(`${e.teacherProfileId}:${slotKey}`)) {
      conflicts.push({ code: 'TEACHER_UNAVAILABLE', message: `Teacher unavailable at slot ${slotKey}.`, entry: e });
    }
    const room = rooms instanceof Map ? rooms.get(e.roomId) : rooms[e.roomId];
    const secSize = sectionSizes instanceof Map ? (sectionSizes.get(e.sectionId) || 0) : (sectionSizes[e.sectionId] || 0);
    if (e.roomId && room && room.capacity < secSize) {
      conflicts.push({ code: 'ROOM_CAPACITY_EXCEEDED', message: `Room capacity (${room.capacity}) < section size (${secSize}).`, entry: e });
    }
    if (e.roomId && e.requiresLab && room && room.kind !== 'lab') {
      conflicts.push({ code: 'LAB_REQUIRED', message: `Subject requires a lab room.`, entry: e });
    }

    const tKey = `${e.teacherProfileId}:${slotKey}`;
    if (byTeacher.has(tKey)) conflicts.push({ code: 'TEACHER_CONFLICT', message: `Teacher double-booked at ${slotKey}.`, entry: e, other: byTeacher.get(tKey) });
    else byTeacher.set(tKey, e);

    const sKey = `${e.sectionId}:${slotKey}`;
    if (bySection.has(sKey)) conflicts.push({ code: 'SECTION_CONFLICT', message: `Section double-booked at ${slotKey}.`, entry: e, other: bySection.get(sKey) });
    else bySection.set(sKey, e);

    if (e.roomId) {
      const rKey = `${e.roomId}:${slotKey}`;
      if (byRoom.has(rKey)) conflicts.push({ code: 'ROOM_CONFLICT', message: `Room double-booked at ${slotKey}.`, entry: e, other: byRoom.get(rKey) });
      else byRoom.set(rKey, e);
    }
  }
  return conflicts;
}

function generateCandidateTimetable({ requirements, slots, rooms, fixedEntries = [], unavailable = new Set(), closedDays = new Set(), sectionSizes = new Map(), maxIterations = 5000 }) {
  const placed = [...fixedEntries];
  const unresolved = [];
  const usedTeacher = new Set();
  const usedSection = new Set();
  const usedRoom = new Set();

  const key = (id, s) => `${id}:${s.dayOfWeek}:${s.periodSlotId}`;
  for (const e of placed) {
    usedTeacher.add(`${e.teacherProfileId}:${e.dayOfWeek}:${e.periodSlotId}`);
    usedSection.add(`${e.sectionId}:${e.dayOfWeek}:${e.periodSlotId}`);
    if (e.roomId) usedRoom.add(`${e.roomId}:${e.dayOfWeek}:${e.periodSlotId}`);
  }

  const teachingSlots = slots
    .filter((s) => s.kind === 'period' && !closedDays.has(Number(s.dayOfWeek)))
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.slotOrder - b.slotOrder);

  // Place constrained / lab / higher-load requirements first (deterministic order!)
  const expanded = [];
  for (const req of requirements || []) {
    const count = Math.max(0, Number(req.weeklyPeriods || 0));
    for (let i = 0; i < count; i++) expanded.push({ ...req, occurrence: i + 1 });
  }
  expanded.sort((a, b) => Number(Boolean(b.requiresLab)) - Number(Boolean(a.requiresLab)) || (b.weeklyPeriods - a.weeklyPeriods) || String(a.sectionId).localeCompare(String(b.sectionId)));

  let iterations = 0;
  for (const item of expanded) {
    let assigned = null;
    const secSize = sectionSizes instanceof Map ? (sectionSizes.get(item.sectionId) || 0) : (sectionSizes[item.sectionId] || 0);
    // Spread across distinct days where possible
    const usedDaysForSubject = new Set(
      placed.filter((p) => p.sectionId === item.sectionId && p.subjectId === item.subjectId).map((p) => p.dayOfWeek)
    );
    const orderedSlots = [...teachingSlots].sort((a, b) => Number(usedDaysForSubject.has(a.dayOfWeek)) - Number(usedDaysForSubject.has(b.dayOfWeek)) || a.dayOfWeek - b.dayOfWeek || a.slotOrder - b.slotOrder);

    for (const s of orderedSlots) {
      if (++iterations > maxIterations) break;
      const tKey = key(item.teacherProfileId, s);
      const secKey = key(item.sectionId, s);
      if (usedTeacher.has(tKey) || usedSection.has(secKey) || unavailable.has(tKey)) continue;

      const eligibleRoom = (rooms || []).find((r) => {
        if (item.requiresLab && r.kind !== 'lab') return false;
        if (r.capacity < secSize) return false;
        if (usedRoom.has(key(r.id, s))) return false;
        return true;
      });
      if (!eligibleRoom && (rooms || []).length > 0) continue;

      assigned = {
        sectionId: item.sectionId,
        subjectId: item.subjectId,
        teacherProfileId: item.teacherProfileId,
        roomId: eligibleRoom ? eligibleRoom.id : null,
        dayOfWeek: s.dayOfWeek,
        periodSlotId: s.periodSlotId,
        isFixed: false,
      };
      usedTeacher.add(tKey);
      usedSection.add(secKey);
      if (eligibleRoom) usedRoom.add(key(eligibleRoom.id, s));
      break;
    }

    if (assigned) placed.push(assigned);
    else unresolved.push({ ...item, reason: iterations > maxIterations ? 'iteration_limit_reached' : 'no_conflict_free_slot_or_room' });
  }

  return {
    valid: unresolved.length === 0,
    placed,
    unresolved,
    iterations,
  };
}

/** Deterministic evaluation for practice quizzes (keeps objective scoring local, free-text for teacher review). */
function evaluateQuizAttempt(questions, answersMap) {
  let scoredMarks = 0;
  let maxAutoMarks = 0;
  let needsTeacherReview = false;
  const breakdown = [];

  for (const q of questions || []) {
    const given = answersMap?.[q.id] ?? null;
    const maxM = Number(q.maxMarks ?? 1);
    if (q.questionType === 'short') {
      needsTeacherReview = true;
      breakdown.push({ questionId: q.id, autoGraded: false, awarded: null, maxMarks: maxM, given });
      continue;
    }
    maxAutoMarks += maxM;
    const expected = q.correctAnswer;
    const correct = given !== null && String(given).trim().toLowerCase() === String(expected ?? '').trim().toLowerCase();
    const awarded = correct ? maxM : 0;
    scoredMarks += awarded;
    breakdown.push({ questionId: q.id, autoGraded: true, correct, awarded, maxMarks: maxM, given });
  }

  return { scoredMarks: roundHalfUp(scoredMarks, 2), maxAutoMarks: roundHalfUp(maxAutoMarks, 2), needsTeacherReview, breakdown };
}

module.exports = {
  roundHalfUp,
  computeAttendanceMetrics,
  computeRegisterCoverage,
  computeWeightedResult,
  parseMarksCsv,
  buildMarksExportCsv,
  detectTimetableConflicts,
  generateCandidateTimetable,
  evaluateQuizAttempt,
};
