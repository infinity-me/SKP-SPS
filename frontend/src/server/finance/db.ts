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

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toBase64(buf: Uint8Array): string {
  let s = "";
  for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
  return btoa(s);
}

function getVaultKeyRing(): { activeVersion: string; keys: Record<string, string> } | null {
  const keys: Record<string, string> = {};
  const ringJson = process.env.FINANCE_VAULT_KEYS_JSON?.trim();
  if (ringJson) {
    try {
      const parsed = JSON.parse(ringJson) as Record<string, unknown>;
      for (const [ver, val] of Object.entries(parsed)) {
        if (typeof val === "string" && val.trim().length >= 32) {
          keys[ver] = val.trim();
        }
      }
    } catch {
      // Ignore malformed optional JSON ring; fall back to single FINANCE_VAULT_KEY check.
    }
  }
  const single = process.env.FINANCE_VAULT_KEY?.trim();
  if (single && single.length >= 32) {
    const activeVer = process.env.FINANCE_VAULT_KEY_VERSION?.trim() || "v1";
    keys[activeVer] = single;
    return { activeVersion: activeVer, keys };
  }
  const versions = Object.keys(keys);
  if (versions.length === 0) return null;
  return { activeVersion: process.env.FINANCE_VAULT_KEY_VERSION?.trim() || versions[versions.length - 1], keys };
}

async function importAesKey(rawSecret: string): Promise<CryptoKey> {
  // Derive fixed 256-bit key material via SHA-256 so arbitrary >=32 char secrets yield uniform entropy.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawSecret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export function isVaultRefDecryptable(ref: string | null | undefined): boolean {
  if (!ref) return false;
  if (!ref.startsWith("vault:aesgcm:")) return false;
  const ring = getVaultKeyRing();
  if (!ring) return false;
  const parts = ref.split(":");
  if (parts.length === 5) {
    // Format: vault:aesgcm:<ver>:<iv>:<ct>
    return Boolean(ring.keys[parts[2]]);
  }
  if (parts.length === 4) {
    // Legacy v1 format without explicit version tag
    return Boolean(ring.keys.v1 || ring.keys[ring.activeVersion]);
  }
  return false;
}

/**
 * C4: Key-versioned AES-256-GCM vault reference for full receiving bank account numbers.
 * Never derives from SUPABASE_SECRET_KEY. Falls back to non-reversible SHA-256 digest + last4
 * when FINANCE_VAULT_KEY is unconfigured (staging dry mode disables full-number bank transfer reveal).
 */
export async function protectAccountNumberRef(accountNumber: string): Promise<string> {
  const digits = accountNumber.replace(/\s+/g, "");
  const ring = getVaultKeyRing();
  if (ring) {
    const keySecret = ring.keys[ring.activeVersion];
    const cryptoKey = await importAesKey(keySecret);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      cryptoKey,
      new TextEncoder().encode(digits)
    );
    return `vault:aesgcm:${ring.activeVersion}:${toBase64(iv)}:${toBase64(new Uint8Array(cipher))}`;
  }
  const digest = await sha256Hex(`skp-acct-ref:${digits}`);
  return `ref:sha256:${digest.slice(0, 32)}:last4:${digits.slice(-4)}`;
}

/**
 * Server-only reveal helper for an eligible, unexpired bank-transfer instruction.
 * Returns null when the reference is digest-only or the required vault key version is unavailable.
 */
export async function revealAccountNumberRef(ref: string | null | undefined): Promise<string | null> {
  if (!ref || !ref.startsWith("vault:aesgcm:")) return null;
  const ring = getVaultKeyRing();
  if (!ring) return null;
  const parts = ref.split(":");
  let keySecret: string | undefined;
  let ivB64: string;
  let ctB64: string;
  if (parts.length === 5) {
    keySecret = ring.keys[parts[2]];
    ivB64 = parts[3];
    ctB64 = parts[4];
  } else if (parts.length === 4) {
    keySecret = ring.keys.v1 || ring.keys[ring.activeVersion];
    ivB64 = parts[2];
    ctB64 = parts[3];
  } else {
    return null;
  }
  if (!keySecret) return null;
  try {
    const cryptoKey = await importAesKey(keySecret);
    const iv = fromBase64(ivB64);
    const ct = fromBase64(ctB64);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      cryptoKey,
      ct as BufferSource
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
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
  if (msg.includes("BANK_CREDIT_ALREADY_POSTED") || msg.includes("HANDOVER_ALREADY_ACKNOWLEDGED") || error?.code === "23505") {
    return {
      status: 409,
      code: "DUPLICATE_ENTRY",
      message: "This bank entry or reference has already been recorded.",
    };
  }
  if (msg.includes("PERIOD_CLOSED") || msg.includes("PERIOD_ALREADY_CLOSED_CONFLICT") || msg.includes("OVERLAPPING_CLOSED_PERIOD")) {
    return { status: 409, code: "PERIOD_CLOSED", message: "This accounting period is already closed or overlaps a closed period." };
  }
  if (msg.includes("CASH_COUNT_REQUIRED_FOR_ACTIVE_COUNTER")) {
    return { status: 422, code: "CASH_COUNT_REQUIRED", message: "Cash activity occurred in this period. Enter the physical counted cash amount." };
  }
  if (msg.includes("CASH_COUNT_REQUIRED")) {
    return { status: 422, code: "CASH_COUNT_REQUIRED", message: "Enter the actual counted physical cash (enter 0 explicitly if zero). A blank count is never accepted." };
  }
  if (msg.includes("CASH_COUNT_NA_REASON_REQUIRED")) {
    return { status: 422, code: "CASH_COUNT_NA_REASON_REQUIRED", message: "Explain why a physical cash count is not applicable for this zero-cash period." };
  }
  if (msg.includes("BANK_RECONCILIATION_REF_REQUIRED")) {
    return { status: 422, code: "BANK_RECONCILIATION_REF_REQUIRED", message: "Enter an independent bank statement reconciliation reference before closing a period with bank activity." };
  }
  if (msg.includes("OVER_ADJUSTMENT_REQUIRES_CREDIT_NOTE")) {
    return { status: 422, code: "OVER_ADJUSTMENT_REQUIRES_CREDIT_NOTE", message: "This reduction exceeds the unpaid balance. Issue an approved credit note instead." };
  }
  if (msg.includes("OVER_ADJUSTMENT_EXCEEDS_INVOICE_TOTAL")) {
    return { status: 422, code: "OVER_ADJUSTMENT_EXCEEDS_INVOICE_TOTAL", message: "Adjustment cannot exceed the original invoice total." };
  }
  if (msg.includes("UNRESOLVED_PRIOR_PERIOD")) {
    return {
      status: 422,
      code: "UNRESOLVED_PRIOR_PERIOD",
      message: "Earlier unclosed day(s) have financial activity. Close those earlier days first so carry-forward totals stay reliable.",
    };
  }
  if (msg.includes("OVERPAYMENT_POLICY_REQUIRED") || msg.includes("OVERPAYMENT_POLICY_DISABLED")) {
    return {
      status: 422,
      code: "OVERPAYMENT_POLICY_DISABLED",
      message: "This payment exceeds the selected dues, and no approved excess-credit policy allows unapplied credit for these bills.",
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
    msg.includes("AMOUNT_EXCEEDS_VOUCHER") ||
    msg.includes("DESTINATION_MISMATCH") ||
    msg.includes("ALLOCATION_EXCEEDS_BALANCE") ||
    msg.includes("DUPLICATE_INVOICE_ALLOCATION") ||
    msg.includes("INSUFFICIENT_UNAPPLIED_CREDIT") ||
    msg.includes("REVERSAL_EXCEEDS_ALLOCATION") ||
    msg.includes("CASH_SESSION_NOT_OPEN") ||
    msg.includes("INVALID_PLAN_STATE") ||
    msg.includes("EMPTY_INVOICE_LINES") ||
    msg.includes("VOUCHER_NOT_APPROVED") ||
    msg.includes("REOPEN_REASON_REQUIRED")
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
