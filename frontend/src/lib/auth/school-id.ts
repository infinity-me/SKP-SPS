import type { SupabaseClient } from "@supabase/supabase-js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";

export type AuthEntryMode = "student_id" | "teacher_id" | "guardian_email" | "admin_email";
export type ResolvedAuthEntryMode = AuthEntryMode | "direct_provider";

const NON_ADMIN_FAMILY_ROLES = new Set(["student", "guardian"]);

/**
 * Validates and normalizes a school-issued identifier (Registration Number or Teacher ID).
 * Preserves leading zeros, ASCII letters, digits, `/`, `-`, `.`, `_`.
 * Strictly rejects emails (`@`) and whitespace!
 */
export function normalizeSchoolId(raw: unknown): { ok: true; raw: string; norm: string } | { ok: false; code: string } {
  if (typeof raw !== "string") return { ok: false, code: "IDENTIFIER_REQUIRED" };
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 64) return { ok: false, code: "INVALID_IDENTIFIER_LENGTH" };
  if (trimmed.includes("@")) return { ok: false, code: "EMAIL_NOT_ALLOWED_ON_ID_PATH" };
  if (/\s/.test(trimmed)) return { ok: false, code: "INVALID_IDENTIFIER_WHITESPACE" };
  if (!/^[A-Za-z0-9/._-]+$/.test(trimmed)) return { ok: false, code: "INVALID_IDENTIFIER_CHARS" };
  return { ok: true, raw: trimmed, norm: trimmed.toUpperCase() };
}

export async function sha256HexText(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Safely reads `session_id` claim from a Supabase-issued JWT AFTER Supabase verified it.
 * Never used as a substitute for JWT verification!
 */
export function extractJwtSessionId(accessToken: string | null | undefined): string | null {
  if (!accessToken || typeof accessToken !== "string") return null;
  const parts = accessToken.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { session_id?: string; sid?: string };
    const sid = json.session_id || json.sid || "";
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid) ? sid : null;
  } catch {
    return null;
  }
}

export function clientIpFromHeaders(headers: Headers): string {
  return (
    headers.get("cf-connecting-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/**
 * Checks whether a role code belongs to the Teacher ID staff category
 * (includes all teaching AND non-teaching staff; excludes student, guardian, and pure admin-portal).
 */
export function isStaffIdRoleCode(roleCode: string): boolean {
  return !NON_ADMIN_FAMILY_ROLES.has(roleCode) && roleCode !== "admin";
}

/**
 * Checks whether a role code is allowed under a given verified session entry mode.
 */
export function isRoleAllowedForEntryMode(
  entryMode: ResolvedAuthEntryMode | null,
  roleCode: string
): boolean {
  if (!entryMode || entryMode === "direct_provider") return false; // Fail closed on unrecorded / direct provider sessions!
  if (entryMode === "student_id") return roleCode === "student";
  if (entryMode === "guardian_email") return roleCode === "guardian";
  if (entryMode === "teacher_id") return isStaffIdRoleCode(roleCode);
  if (entryMode === "admin_email") return roleCode === "admin";
  return false;
}

export async function recordSessionEntryMode(params: {
  sessionId: string | null;
  authUserId: string;
  schoolId: string | null;
  entryMode: AuthEntryMode;
}): Promise<boolean> {
  if (!params.sessionId) return false;
  const admin = createPhase3AdminClient();
  if (!admin) return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (admin as SupabaseClient<any>).rpc("p8_record_session_entry", {
    p_session_id: params.sessionId,
    p_auth_user_id: params.authUserId,
    p_school_id: params.schoolId,
    p_entry_mode: params.entryMode,
  });
  return !error && Boolean(data);
}

/**
 * Migration 000031 binding for school-ID sessions (`student_id` / `teacher_id`).
 * Pins `login_identifier_id` + `recovery_epoch` so suspending the identifier
 * invalidates active and refreshed sessions immediately without harming an
 * unrelated `guardian_email` session for a dual-role employee.
 */
export async function recordSessionEntryModeV2(params: {
  sessionId: string | null;
  authUserId: string;
  schoolId: string | null;
  entryMode: "student_id" | "teacher_id";
  loginIdentifierId: string;
  loginIdentifierEpoch: number;
}): Promise<boolean> {
  if (!params.sessionId || !params.loginIdentifierId || !Number.isInteger(params.loginIdentifierEpoch)) return false;
  const admin = createPhase3AdminClient();
  if (!admin) return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (admin as SupabaseClient<any>).rpc("p8_record_session_entry_v2", {
    p_session_id: params.sessionId,
    p_auth_user_id: params.authUserId,
    p_school_id: params.schoolId,
    p_entry_mode: params.entryMode,
    p_login_identifier_id: params.loginIdentifierId,
    p_login_identifier_epoch: params.loginIdentifierEpoch,
  });
  return !error && Boolean(data);
}

export async function readSessionEntryMode(
  sessionId: string | null
): Promise<{ mode: AuthEntryMode | null; tablePresent: boolean }> {
  const admin = createPhase3AdminClient();
  if (!admin) return { mode: null, tablePresent: false };
  if (!sessionId) return { mode: null, tablePresent: true };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (admin as SupabaseClient<any>).rpc("p8_read_session_entry", {
      p_session_id: sessionId,
    });
    if (error) {
      const code = String(error.code || "");
      const msg = String(error.message || "").toLowerCase();
      // Pre-000030 schema compatibility ONLY (e.g., rollback rehearsal against 000029 DB).
      if (code === "PGRST202" || code === "42883" || code === "42P01" || msg.includes("does not exist") || msg.includes("could not find the function")) {
        return { mode: null, tablePresent: false };
      }
      return { mode: null, tablePresent: true };
    }
    const mode = typeof data === "string" ? data : "";
    if (["student_id", "teacher_id", "guardian_email", "admin_email"].includes(mode)) {
      return { mode: mode as AuthEntryMode, tablePresent: true };
    }
    return { mode: null, tablePresent: true };
  } catch {
    return { mode: null, tablePresent: true };
  }
}

export async function checkLoginThrottle(params: {
  category: "student" | "staff" | "guardian" | "admin";
  identifierKey: string;
  ip: string;
  maxFailures?: number;
  windowMinutes?: number;
}): Promise<{ allowed: boolean; bucketHash: string }> {
  const bucketHash = await sha256HexText(`${params.category}:${params.identifierKey}|${params.ip}`);
  const admin = createPhase3AdminClient();
  if (!admin) return { allowed: true, bucketHash };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (admin as SupabaseClient<any>).rpc("p8_check_login_throttle", {
      p_bucket_hash: bucketHash,
      p_category: params.category,
      p_max_failures: params.maxFailures ?? 8,
      p_window_minutes: params.windowMinutes ?? 15,
    });
    if (error) return { allowed: true, bucketHash };
    return { allowed: Boolean(data), bucketHash };
  } catch {
    return { allowed: true, bucketHash };
  }
}

export async function logLoginAttempt(params: {
  bucketHash: string;
  category: "student" | "staff" | "guardian" | "admin";
  succeeded: boolean;
}): Promise<void> {
  const admin = createPhase3AdminClient();
  if (!admin) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin as SupabaseClient<any>).rpc("p8_log_login_attempt", {
      p_bucket_hash: params.bucketHash,
      p_category: params.category,
      p_succeeded: params.succeeded,
    });
  } catch {
    // Best-effort throttle telemetry
  }
}

export function generateOneTimeRecoveryToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getBilingualIdError(category: "student" | "staff", kind: "invalid" | "email" | "failed" | "throttled"): string {
  if (kind === "email") {
    return category === "student"
      ? "Enter your Registration Number (email is not accepted here). / अपनी पंजीकरण संख्या दर्ज करें (ईमेल यहाँ मान्य नहीं है)।"
      : "Enter your Teacher ID (email is not accepted here). / अपनी शिक्षक आईडी दर्ज करें (ईमेल यहाँ मान्य नहीं है)।";
  }
  if (kind === "invalid") {
    return category === "student"
      ? "Valid Registration Number and password are required. / सही पंजीकरण संख्या और पासवर्ड आवश्यक हैं।"
      : "Valid Teacher ID and password are required. / सही शिक्षक आईडी और पासवर्ड आवश्यक हैं।";
  }
  if (kind === "throttled") {
    return "Too many failed attempts. Please wait 15 minutes or contact the school office. / बहुत अधिक प्रयास। कृपया 15 मिनट प्रतीक्षा करें या विद्यालय कार्यालय से संपर्क करें।";
  }
  return category === "student"
    ? "Invalid Registration Number or password. / गलत पंजीकरण संख्या या पासवर्ड।"
    : "Invalid Teacher ID or password. / गलत शिक्षक आईडी या पासवर्ड।";
}
