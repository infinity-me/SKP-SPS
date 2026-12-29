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

export declare function selectCurrentApplicationOffer(
  offers: Array<{ id?: string; status?: string; offered_at?: string | null; expires_at?: string | null }>,
  nowMs?: number
): { id?: string; status: "active"; offeredAt: string | null | undefined; expiresAt: string | null | undefined } | null;

export declare function computeAuthoritativeInvoiceLedger(params: {
  invoices?: Array<{ id: string; state: string; total_paise: number; concession_paise?: number | null; created_at?: string | null }>;
  allocations?: Array<{ invoice_id: string; amount_paise: number; posted_at?: string | null; created_at?: string | null }>;
  creditUsages?: Array<{ usage_type: string; invoice_id?: string | null; amount_paise: number; created_at?: string | null }>;
  reversalAllocations?: Array<{ invoice_id: string; amount_paise: number; reversal_posted_at?: string | null }>;
  payments?: Array<{ unapplied_credit_paise?: number | null; posted_at?: string | null; created_at?: string | null }>;
  pendingClaims?: Array<{ status: string; amount_paise: number; created_at?: string | null }>;
  asOfDateIst?: string | null;
  todayIst?: string | null;
}): {
  status: "ok" | "unavailable";
  reason: string | null;
  positiveDuesPaise: number | null;
  unappliedCreditsPaise: number | null;
  pendingClaimsExcludedPaise: number | null;
  invoices: Array<{ id: string; state: string; effectiveChargePaise: number; netPaidPaise: number; balancePaise: number }>;
};

export declare function classifyExitMemberships<T extends { id: string; school_id: string; branch_id?: string | null; role_code: string; status: string }>(
  memberships: T[],
  ctx: { schoolId: string; branchId?: string | null }
): { revoke: T[]; preserve: T[]; ambiguous: T[] };

export declare function evaluateFamilyModuleAccess(params: {
  isOwnStudent?: boolean;
  scopes?: string[];
  enabledFlags?: {
    library?: boolean;
    transport?: boolean;
    transportLocation?: boolean;
    certificates?: boolean;
    activities?: boolean;
    healthSummaries?: boolean;
  };
}): {
  library: boolean;
  transport: boolean;
  transportLocation: boolean;
  certificates: boolean;
  activities: boolean;
  healthSummaries: boolean;
};
