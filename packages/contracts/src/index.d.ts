export type AttendanceStatus = 'present' | 'absent' | 'late' | 'leave';
export type AppRole = 'admin' | 'teacher' | 'student' | 'guest';

export interface ErrorEnvelope {
  success: false;
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
  requestId: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export const ALLOWED_ATTENDANCE_STATUSES: readonly AttendanceStatus[];
export const ALLOWED_ROLES: readonly AppRole[];

export function createRequestId(): string;

export function errorEnvelope(params: {
  code: string;
  message: string;
  fieldErrors?: Record<string, string> | null;
  requestId?: string | null;
}): ErrorEnvelope;

export function validatePaymentClaimPayload(body?: Record<string, unknown>): ValidationResult;

export function validateAttendanceBulk(records: unknown): ValidationResult;

export function toSafeUser<T extends Record<string, unknown>>(
  user: T | null | undefined
): Omit<T, 'password'> | null;
