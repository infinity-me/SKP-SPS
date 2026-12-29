'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeAttendanceMetrics,
  computeRegisterCoverage,
  computeWeightedResult,
  parseMarksCsv,
  buildMarksExportCsv,
  detectTimetableConflicts,
  generateCandidateTimetable,
  evaluateQuizAttempt,
} = require('../src/academics.js');

test('A06: attendance rate (7 present, 1 late, 1 absent, 1 approved leave = 8/9 = 88.89%), coverage 10/12 = 83.33%, zero denom unavailable', () => {
  const entries = [
    ...Array(7).fill({ status: 'present' }),
    { status: 'late' },
    { status: 'absent' },
    { status: 'leave' },
  ];
  const m = computeAttendanceMetrics(entries, { lateCountsAsPresent: true, excludeApprovedLeave: true, roundingDecimals: 2 });
  assert.equal(m.numerator, 8);
  assert.equal(m.denominator, 9);
  assert.equal(m.ratePercent, 88.89);
  assert.equal(m.displayRate, '88.89%');

  const cov = computeRegisterCoverage(10, 12, 2);
  assert.equal(cov.coveragePercent, 83.33);

  const zero = computeAttendanceMetrics([], { lateCountsAsPresent: true, excludeApprovedLeave: true });
  assert.equal(zero.ratePercent, null);
  assert.equal(zero.displayRate, 'No recorded sessions yet');
});

test('A09/A10: weighted exam calculation gives exact 86% and revised 80%, rejects missing/negative/over-max/zero-max', () => {
  const policy = {
    roundingDecimals: 2,
    absentCountsAsZero: true,
    exemptPolicy: 'exclude_and_reweight',
    passPercent: 33,
    gradeBands: [
      { minPercent: 85, grade: 'A+', label: 'Outstanding' },
      { minPercent: 75, grade: 'A', label: 'Excellent' },
      { minPercent: 33, grade: 'D', label: 'Pass' },
      { minPercent: 0, grade: 'F', label: 'Needs Support' },
    ],
  };

  const r1 = computeWeightedResult([
    { label: 'Theory', maxScore: 50, weight: 40, outcome: 'scored', score: 40 },
    { label: 'Practical', maxScore: 50, weight: 60, outcome: 'scored', score: 45 },
  ], policy);
  assert.equal(r1.ok, true);
  assert.equal(r1.percentage, 86);
  assert.equal(r1.grade, 'A+');

  const r2 = computeWeightedResult([
    { label: 'Theory', maxScore: 50, weight: 40, outcome: 'scored', score: 40 },
    { label: 'Practical', maxScore: 50, weight: 60, outcome: 'scored', score: 40 },
  ], policy);
  assert.equal(r2.ok, true);
  assert.equal(r2.percentage, 80);
  assert.equal(r2.grade, 'A');

  assert.equal(computeWeightedResult([{ label: 'T', maxScore: 0, weight: 100, outcome: 'scored', score: 0 }], policy).code, 'INVALID_MAX_SCORE');
  assert.equal(computeWeightedResult([{ label: 'T', maxScore: 50, weight: 100, outcome: 'scored', score: -1 }], policy).code, 'NEGATIVE_SCORE');
  assert.equal(computeWeightedResult([{ label: 'T', maxScore: 50, weight: 100, outcome: 'scored', score: 51 }], policy).code, 'OVER_MAX_SCORE');
  assert.equal(computeWeightedResult([{ label: 'T', maxScore: 50, weight: 100, outcome: 'missing' }], policy).code, 'MISSING_MARKS');
  assert.equal(computeWeightedResult([{ label: 'T', maxScore: 50, weight: 100, outcome: 'exempt' }], { ...policy, exemptPolicy: 'reject' }).code, 'EXEMPT_RULE_MISSING');
  assert.equal(computeWeightedResult([{ label: 'T', maxScore: 50, weight: 100, outcome: 'scored', score: 0 }], policy).percentage, 0);
});

test('A09: marks CSV preserves leading zeros, treats blank as missing (never 0), catches duplicates and formula injection', () => {
  const roster = new Map([
    ['00042', { enrolmentId: 'e1' }],
    ['00043', { enrolmentId: 'e2' }],
    ['00044', { enrolmentId: 'e3' }],
    ['00045', { enrolmentId: 'e4' }],
  ]);
  const good = parseMarksCsv(
    'admission_no,outcome,score,reason\n00042,scored,0,Scored zero\n00043,, ,Left blank\n00044,absent,,Medical\n00045,exempt,,Joined late',
    { maxScore: 50, rosterByAdmissionNo: roster }
  );
  assert.equal(good.ok, true);
  assert.equal(good.entries[0].admissionNo, '00042');
  assert.equal(good.entries[0].outcome, 'scored');
  assert.equal(good.entries[0].score, 0);
  assert.equal(good.entries[1].outcome, 'missing');
  assert.equal(good.entries[1].score, null);
  assert.equal(good.entries[2].outcome, 'absent');
  assert.equal(good.entries[3].outcome, 'exempt');

  const bad = parseMarksCsv(
    'admission_no,outcome,score\n00042,scored,10\n00042,scored,20\n99999,scored,10\n00043,absent,5\n00044,scored,55',
    { maxScore: 50, rosterByAdmissionNo: roster }
  );
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 4);

  const csvOut = buildMarksExportCsv([{ admissionNo: '00042', studentName: '=SUM(1,2)', outcome: 'scored', score: 0 }]);
  assert.ok(csvOut.includes("'=SUM(1,2)"));
});

test('A03: timetable generator resolves valid slots and reports impossible requirements without partial publish', () => {
  const slots = [
    { dayOfWeek: 1, periodSlotId: 'p1', slotOrder: 1, kind: 'period' },
    { dayOfWeek: 2, periodSlotId: 'p1', slotOrder: 1, kind: 'period' },
  ];
  const rooms = [{ id: 'r1', capacity: 40, kind: 'classroom' }, { id: 'lab1', capacity: 35, kind: 'lab' }];
  const ok = generateCandidateTimetable({
    requirements: [
      { sectionId: 'sA', subjectId: 'math', teacherProfileId: 't1', weeklyPeriods: 2 },
      { sectionId: 'sB', subjectId: 'sci', teacherProfileId: 't2', weeklyPeriods: 1, requiresLab: true },
    ],
    slots,
    rooms,
    sectionSizes: new Map([['sA', 30], ['sB', 30]]),
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.unresolved.length, 0);
  assert.equal(detectTimetableConflicts(ok.placed, { rooms: new Map(rooms.map((r) => [r.id, r])), sectionSizes: new Map([['sA', 30], ['sB', 30]]) }).length, 0);

  const impossible = generateCandidateTimetable({
    requirements: [{ sectionId: 'sA', subjectId: 'math', teacherProfileId: 't1', weeklyPeriods: 3 }],
    slots,
    rooms,
    sectionSizes: new Map([['sA', 30]]),
  });
  assert.equal(impossible.valid, false);
  assert.equal(impossible.unresolved.length, 1);
});

test('A08: deterministic practice quiz grading separates objective and short-answer teacher review', () => {
  const res = evaluateQuizAttempt(
    [
      { id: 'q1', questionType: 'mcq', maxMarks: 2, correctAnswer: 'B' },
      { id: 'q2', questionType: 'true_false', maxMarks: 1, correctAnswer: 'true' },
      { id: 'q3', questionType: 'short', maxMarks: 5 },
    ],
    { q1: 'b', q2: 'false', q3: 'My explanation' }
  );
  assert.equal(res.scoredMarks, 2);
  assert.equal(res.maxAutoMarks, 3);
  assert.equal(res.needsTeacherReview, true);
});
