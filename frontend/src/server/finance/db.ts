import type { SupabaseClient } from "@supabase/supabase-js";
import { sha256Hex } from "@/lib/phase3/server-db";

/**
 * Untyped Supabase accessor for Phase 4 tables/RPCs until hosted 000018 regenerates database-types.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function asFinanceClient(client: unknown): SupabaseClient<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return client as SupabaseClient<any>;
}

/**
 * Server-side fail-closed live collections flag.
 * MUST remain false on hosted staging until school owner & accountant complete trial-day approval.
 * Enabled ONLY inside isolated local / CI E2E test runs.
 */
export function isLiveFinanceEnabled(): boolean {
  return process.env.ENABLE_LIVE_FINANCE === "true";
}

export async function computePayloadDigest(payload: unknown): Promise<string> {
  const canonical = JSON.stringify(payload ?? {}, (_k, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.keys(v as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, k) => {
          acc[k] = (v as Record<string, unknown>)[k];
          return acc;
        }, {});
    }
    return v;
  });
  return sha256Hex(canonical);
}

/**
 * Stable receiving-account identity shared across destination version updates.
 * Uses bank IFSC + normalized account number (or UPI handle if bank number omitted), hashed via SHA-256.
 */
export async function computeStableAccountKey(params: {
  ifscCode: string;
  accountNumber: string;
  upiId?: string | null;
}): Promise<string> {
  const normAcct = params.accountNumber.replace(/\s+/g, "").toUpperCase();
  const normIfsc = params.ifscCode.trim().toUpperCase();
  const basis = normAcct ? `BANK:${normIfsc}:${normAcct}` : `UPI:${(params.upiId ?? "").trim().toLowerCase()}`;
  const hash = await sha256Hex(basis);
  return `acct_${hash.slice(0, 24)}`;
}

/**
 * Stores a non-plaintext encrypted vault reference when FINANCE_VAULT_KEY is set,
 * otherwise stores a salted masked-plus-hash reference (never plaintext in logs/APIs!).
 */
export async function protectAccountNumberRef(accountNumber: string): Promise<string> {
  const digits = accountNumber.replace(/\s+/g, "");
  const keyRaw = process.env.FINANCE_VAULT_KEY?.trim();
  if (keyRaw && keyRaw.length >= 32) {
    const keyBytes = new TextEncoder().encode(keyRaw.slice(0, 32));
    const cryptoKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      cryptoKey,
      new TextEncoder().encode(digits)
    );
    const toB64 = (buf: Uint8Array) =>
      btoa(String.fromCharCode(...buf));
    return `vault:aesgcm:${toB64(iv)}:${toB64(new Uint8Array(cipher))}`;
  }
  // Fallback when optional vault key is absent (staging dry-config): store non-reversible digest + last 4 only.
  const digest = await sha256Hex(`skp-acct-ref:${digits}`);
  return `ref:sha256:${digest.slice(0, 32)}:last4:${digits.slice(-4)}`;
}

export function generateTrackingCode(prefix = "PAY"): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `${prefix}-${out.slice(0, 3)}-${out.slice(3, 6)}`;
}

export function mapFinanceRpcError(error: { message?: string; code?: string } | null): {
  status: number;
  code: string;
  message: string;
} {
  const msg = String(error?.message || "");
  if (msg.includes("AUTH_REQUIRED") || msg.includes("SESSION_REVOKED")) {
    return { status: 401, code: "AUTH_REQUIRED", message: "Please sign in again to continue." };
  }
  if (msg.includes("MFA_AAL2_REQUIRED")) {
    return {
      status: 403,
      code: "MFA_AAL2_REQUIRED",
      message: "Please complete two-step verification before performing this finance action.",
    };
  }
  if (msg.includes("SELF_APPROVAL_PROHIBITED")) {
    return {
      status: 403,
      code: "SELF_APPROVAL_PROHIBITED",
      message: "A second authorised person must approve this item. You cannot approve your own entry.",
    };
  }
  if (msg.includes("DISTINCT_REFUND_PERSON_REQUIRED")) {
    return {
      status: 403,
      code: "DISTINCT_REFUND_PERSON_REQUIRED",
      message: "Requesting, approving, and confirming the bank debit for a refund must be completed by three different people.",
    };
  }
  if (msg.includes("FORBIDDEN")) {
    return { status: 403, code: "FORBIDDEN", message: "Your school role does not allow this finance action." };
  }
  if (msg.includes("STALE_VERSION") || msg.includes("IDEMPOTENCY_CONFLICT") || msg.includes("CREDIT_CONFLICT")) {
    return {
      status: 409,
      code: "CONFLICT",
      message: "This record changed in the meantime or conflicts with an earlier request. Refresh and review.",
    };
  }
  if (msg.includes("BANK_CREDIT_ALREADY_POSTED") || error?.code === "23505") {
    return {
      status: 409,
      code: "DUPLICATE_ENTRY",
      message: "This bank entry or reference has already been recorded.",
    };
  }
  if (msg.includes("PERIOD_CLOSED")) {
    return { status: 409, code: "PERIOD_CLOSED", message: "This accounting period is closed. Postings are locked." };
  }
  if (msg.includes("OVERPAYMENT_POLICY_REQUIRED")) {
    return {
      status: 422,
      code: "OVERPAYMENT_POLICY_REQUIRED",
      message: "The bank credit exceeds the selected dues. Enable the approved unapplied-credit policy or resolve the excess first.",
    };
  }
  if (msg.includes("REFERENCE_CONFIRMATION_REQUIRED")) {
    return {
      status: 422,
      code: "REFERENCE_CONFIRMATION_REQUIRED",
      message: "This bank credit lacks a reliable reference number. Record an independent bank confirmation note first.",
    };
  }
  if (
    msg.includes("AMOUNT_MISMATCH") ||
    msg.includes("DESTINATION_MISMATCH") ||
    msg.includes("ALLOCATION_EXCEEDS_BALANCE") ||
    msg.includes("DUPLICATE_INVOICE_ALLOCATION") ||
    msg.includes("INSUFFICIENT_UNAPPLIED_CREDIT") ||
    msg.includes("REVERSAL_EXCEEDS_ALLOCATION") ||
    msg.includes("CASH_SESSION_NOT_OPEN")
  ) {
    return {
      status: 422,
      code: "VALIDATION_FAILED",
      message: msg.split("\n")[0].replace(/_/g, " ").toLowerCase(),
    };
  }
  if (msg.includes("NOT_FOUND")) {
    return { status: 404, code: "NOT_FOUND", message: "The requested finance record was not found." };
  }
  return { status: 500, code: "FINANCE_ERROR", message: "We could not complete that finance action right now." };
}
