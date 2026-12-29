export declare function normalizeIdentifierPreserveZeros(raw: unknown): string | null;

export declare function computePayrollItem(input: {
  policyApproved?: boolean;
  attendanceDecided?: boolean;
  basePayPaise?: number;
  allowances?: Array<{ code?: string; label?: string; amountPaise: number }>;
  deductions?: Array<{ code?: string; label?: string; amountPaise: number }>;
  roundingUnitPaise?: number;
  supplementaryPaise?: number;
}):
  | { ok: false; code: string; error: string }
  | {
      ok: true;
      basePayPaise: number;
      allowanceTotalPaise: number;
      grossPaise: number;
      deductionTotalPaise: number;
      roundingPaise: number;
      netPaise: number;
      supplementaryPaise: number;
      totalEntitlementPaise: number;
      earningLines: Array<{ code: string; label: string; amountPaise: number }>;
      deductionLines: Array<{ code: string; label: string; amountPaise: number }>;
    };

export declare function computeBudgetSummary(params: {
  allocatedPaise: number;
  commitments?: Array<{ amountPaise: number }>;
  recognisedExpenditures?: Array<{ amountPaise: number; againstCommitmentPaise?: number }>;
  releasedCommitmentPaise?: number;
}): {
  allocatedPaise: number;
  grossCommittedPaise: number;
  recognisedPaise: number;
  releasedCommitmentPaise: number;
  openCommitmentPaise: number;
  availablePaise: number;
  overBudget: boolean;
};

export declare function computeStockFromMovements(
  movements: Array<{ movementType: string; qty: number }>
): { ok: boolean; onHand: number; reserved: number; available: number };

export declare function evaluateGoodsReceipt(params: {
  orderedQty: number;
  previouslyAcceptedQty?: number;
  deliveredQty: number;
  rejectedQty?: number;
}):
  | { ok: false; code: string; error: string }
  | {
      ok: true;
      acceptedNow: number;
      rejectedNow: number;
      newAcceptedTotal: number;
      remainingQty: number;
      fullyReceived: boolean;
    };

export declare function computeAdmissionsConversion(params: {
  eligibleSubmitted: number;
  enrolledInCohort: number;
}): {
  status: "ok" | "unavailable";
  numerator: number;
  denominator: number;
  ratePercent: number | null;
  display: string;
};

export declare function computePolicyRegisterCoverage(
  expectedRegisters: Array<{ key: string; isHoliday?: boolean; isCancelled?: boolean }>,
  finalisedKeys: string[],
  opts?: { queryFailed?: boolean }
): {
  status: "ok" | "unavailable" | "measured_zero";
  finalisedCount: number | null;
  expectedCount: number | null;
  missingKeys: string[];
  coveragePercent: number | null;
  display: string;
};

export declare function computeNetCollectionsAndDues(params: {
  postedReceiptsPaise?: number;
  postedReversalsPaise?: number;
  postedRefundsPaise?: number;
  pendingClaimsPaise?: number;
  invoiceBalances?: number[];
  unappliedCreditsPaise?: number;
  unmatchedBankCreditsPaise?: number;
}): {
  grossReceiptsPaise: number;
  postedReversalsPaise: number;
  postedRefundsPaise: number;
  netReceiptsPaise: number;
  pendingClaimsExcludedPaise: number;
  positiveDuesPaise: number;
  unappliedCreditsPaise: number;
  unmatchedBankCreditsPaise: number;
};

export declare function evaluateApprovalEligibility(params: {
  actorProfileId?: string | null;
  requesterProfileId?: string | null;
  expectedVersion?: number;
  actualVersion: number;
  amountPaise?: number | null;
  policyLimitPaise?: number | null;
  delegationExpiresAt?: string | null;
  now?: Date;
  status?: string;
}): { ok: true } | { ok: false; code: string; error: string };

export declare function buildPublicCertificateProjection(
  cert: { certificateType: string; issuedOn: string; revokedAt?: string | null } | null
): {
  valid: boolean;
  status: string;
  certificateType?: string;
  issuedOn?: string;
  revokedOn?: string;
  message: string;
};

export declare function generateOpaqueVerificationCode(): string;
export declare function formatSafeCsvRow(cells: unknown[]): string;
export declare function detectCustodyConflict(params: {
  activeTripState?: string | null;
  hostelOutActive?: boolean;
  existingHandoverCompleted?: boolean;
}): { ok: boolean; conflicts: string[] };
export declare function pickComplaintAssignee(params: {
  candidateProfileIds?: string[];
  implicatedProfileIds?: string[];
  restrictedQueueFallback?: string | null;
}): { assigneeProfileId: string | null; usedRestrictedFallback: boolean };
