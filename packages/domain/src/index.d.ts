export const SCHOOL_TIMEZONE: string;

export type StateMachineName =
  | 'register'
  | 'assignment'
  | 'submission'
  | 'exam'
  | 'report'
  | 'claim'
  | 'admission';

export interface InvoiceStateResult {
  netChargePaise: number;
  netPaidPaise: number;
  balancePaise: number;
  unappliedCreditPaise: number;
  state: 'open' | 'partial' | 'paid' | 'void';
  overdue: boolean;
}

export interface AllocationInput {
  invoiceId: string;
  amountPaise: number;
  invoiceBalancePaise: number;
}

export interface ScoreComponentInput {
  earned?: number | null;
  max: number;
  weight: number;
  outcome?: 'scored' | 'absent' | 'missing' | 'exempt';
}

export function assertPaise(value: number, field?: string): number;
export function rupeesToPaise(rupees: number | string): number;
export function formatINR(paise: number): string;
export function normalizeBankReference(ref: unknown): string;

export function computeInvoiceState(params: {
  totalPaise: number;
  concessionPaise?: number;
  allocatedPaise?: number;
  reversedPaise?: number;
  voided?: boolean;
  dueDate?: string | null;
  todayIso?: string | null;
}): InvoiceStateResult;

export function validatePostingAllocations(params: {
  paymentAmountPaise: number;
  allocations: AllocationInput[];
  allowUnappliedCredit?: boolean;
}): { allocatedSum: number; unappliedCreditPaise: number };

export function assertDistinctApprover(
  creatorProfileId: string,
  approverProfileId: string,
  action?: string
): void;

export function toSchoolDateIso(date?: Date): string;
export function isValidDateOnly(value: unknown): boolean;

export function computeWeightedScore(
  components: ScoreComponentInput[],
  roundDecimals?: number
): { complete: boolean; percentage: number | null; missingCount: number };

export const TRANSITIONS: Record<StateMachineName, Record<string, string[]>>;
export function canTransition(machine: StateMachineName, from: string, to: string): boolean;
export function assertTransition(machine: StateMachineName, from: string, to: string): void;
