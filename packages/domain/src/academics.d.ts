export interface AttendanceEntryInput {
  status: "present" | "absent" | "late" | "leave";
}

export interface AttendancePolicy {
  lateCountsAsPresent?: boolean;
  excludeApprovedLeave?: boolean;
  roundingDecimals?: number;
}

export interface AttendanceMetrics {
  present: number;
  late: number;
  absent: number;
  approvedLeave: number;
  numerator: number;
  denominator: number;
  ratePercent: number | null;
  displayRate: string;
}

export function computeAttendanceMetrics(entries: AttendanceEntryInput[], policy?: AttendancePolicy): AttendanceMetrics;
export function computeRegisterCoverage(finalisedCount: number, expectedCount: number, decimals?: number): {
  finalisedCount: number;
  expectedCount: number;
  coveragePercent: number | null;
  displayCoverage: string;
};

export interface ResultComponentInput {
  paperId?: string;
  label?: string;
  maxScore: number;
  weight: number;
  outcome: "scored" | "absent" | "exempt" | "missing";
  score?: number | null;
}

export interface GradingPolicy {
  roundingDecimals?: number;
  scorePrecision?: number;
  absentCountsAsZero?: boolean;
  exemptPolicy?: "exclude_and_reweight" | "reject";
  passPercent?: number | null;
  gradeBands?: Array<{ minPercent: number; grade: string; label?: string }>;
}

export function computeWeightedResult(components: ResultComponentInput[], policy?: GradingPolicy): {
  ok: boolean;
  code?: string;
  error?: string;
  rawObtainedTotal?: number;
  rawMaxTotal?: number;
  activeWeightSum?: number;
  percentage?: number;
  grade?: string | null;
  gradeLabel?: string | null;
  passed?: boolean | null;
  lines?: Array<ResultComponentInput & { included: boolean; weightedPercent: number | null }>;
};

export function parseMarksCsv(
  csvText: string,
  opts: {
    maxScore: number;
    rosterByAdmissionNo: Map<string, { enrolmentId: string }> | Record<string, { enrolmentId: string }>;
    allowedDecimals?: number;
  }
): {
  ok: boolean;
  error?: string;
  entries: Array<{ rowNo: number; admissionNo: string; enrolmentId: string; outcome: "scored" | "absent" | "exempt" | "missing"; score: number | null; reason: string | null }>;
  errors: Array<{ rowNo: number; code: string; message: string }>;
};

export function buildMarksExportCsv(rows: Array<{ admissionNo: string; studentName: string; outcome: string; score?: number | null; reason?: string | null }>): string;
export function detectTimetableConflicts(
  entries: Array<{ sectionId: string; subjectId: string; teacherProfileId: string; roomId?: string | null; dayOfWeek: number; periodSlotId: string; requiresLab?: boolean }>,
  ctx?: { rooms?: Map<string, { capacity: number; kind: string }>; sectionSizes?: Map<string, number>; unavailable?: Set<string>; closedDays?: Set<number> }
): Array<{ code: string; message: string; entry: unknown; other?: unknown }>;

export function generateCandidateTimetable(input: {
  requirements: Array<{ sectionId: string; subjectId: string; teacherProfileId: string; weeklyPeriods: number; requiresLab?: boolean }>;
  slots: Array<{ dayOfWeek: number; periodSlotId: string; slotOrder: number; kind: string }>;
  rooms: Array<{ id: string; capacity: number; kind: string }>;
  fixedEntries?: Array<{ sectionId: string; subjectId: string; teacherProfileId: string; roomId?: string | null; dayOfWeek: number; periodSlotId: string; isFixed?: boolean }>;
  unavailable?: Set<string>;
  closedDays?: Set<number>;
  sectionSizes?: Map<string, number>;
  maxIterations?: number;
}): {
  valid: boolean;
  placed: Array<{ sectionId: string; subjectId: string; teacherProfileId: string; roomId: string | null; dayOfWeek: number; periodSlotId: string; isFixed: boolean }>;
  unresolved: Array<{ sectionId: string; subjectId: string; reason: string }>;
  iterations: number;
};

export function evaluateQuizAttempt(
  questions: Array<{ id: string; questionType: string; maxMarks?: number; correctAnswer?: string | null }>,
  answersMap: Record<string, string | null>
): { scoredMarks: number; maxAutoMarks: number; needsTeacherReview: boolean; breakdown: unknown[] };
