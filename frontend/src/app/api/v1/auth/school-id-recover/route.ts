import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { isSameOriginRequest } from "@/lib/security/csrf";
import {
  checkLoginThrottle,
  clientIpFromHeaders,
  getBilingualIdError,
  logLoginAttempt,
  normalizeSchoolId,
  sha256HexText,
} from "@/lib/auth/school-id";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * Office-Assisted One-Time Recovery / Activation for School-Issued Accounts (without personal email).
 * Never uses Registration Number, Teacher ID, DOB, or default password.
 * Token is verified against SHA-256 hash in `app_private.id_recovery_tokens`, single-use, time-bounded,
 * and revokes all prior `session_auth_entries` on completion.
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const headers = { "Cache-Control": "private, no-store", "X-Request-Id": requestId };

  const originHeader = request.headers.get("origin");
  if (
    originHeader &&
    !isSameOriginRequest({
      requestUrl: request.url,
      originHeader,
      refererHeader: request.headers.get("referer"),
      appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN,
    })
  ) {
    return NextResponse.json(
      errorEnvelope({ code: "CSRF_ORIGIN_DENIED", message: "Cross-origin requests are not permitted.", requestId }),
      { status: 403, headers }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;

  const category = body?.category === "student" ? "student" : body?.category === "staff" ? "staff" : null;
  const idCheck = normalizeSchoolId(body?.identifier);
  const recoveryToken = typeof body?.recoveryToken === "string" ? body.recoveryToken.trim() : "";
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

  if (!category || !idCheck.ok || recoveryToken.length < 32 || newPassword.length < 10) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_RECOVERY_INPUT",
        message: "Provide valid school ID, office recovery code, and a strong password (at least 10 characters).",
        requestId,
      }),
      { status: 422, headers }
    );
  }
  if (newPassword.toUpperCase().includes(idCheck.norm)) {
    return NextResponse.json(
      errorEnvelope({
        code: "WEAK_PASSWORD",
        message: "Password must not contain your Registration Number or Teacher ID.",
        requestId,
      }),
      { status: 422, headers }
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return NextResponse.json(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }),
      { status: 503, headers }
    );
  }

  const throttle = await checkLoginThrottle({
    category,
    identifierKey: `rec:${idCheck.norm}`,
    ip: clientIpFromHeaders(request.headers),
    maxFailures: 5,
  });
  if (!throttle.allowed) {
    return NextResponse.json(
      errorEnvelope({ code: "RATE_LIMITED", message: getBilingualIdError(category, "throttled"), requestId }),
      { status: 429, headers }
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminDb = admin as SupabaseClient<any>;
  const tokenHash = await sha256HexText(recoveryToken);
  const { data: tok } = await adminDb
    .schema("app_private")
    .from("id_recovery_tokens")
    .select("id, school_id, login_identifier_id, profile_id, expires_at, used_at, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!tok || tok.used_at || tok.revoked_at || new Date(tok.expires_at).getTime() < Date.now()) {
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category, succeeded: false });
    return NextResponse.json(
      errorEnvelope({ code: "INVALID_RECOVERY_TOKEN", message: "Recovery code is invalid or expired.", requestId }),
      { status: 401, headers }
    );
  }

  const { data: ident } = await adminDb
    .from("login_identifiers")
    .select("id, category, identifier_norm, profile_id, status")
    .eq("id", tok.login_identifier_id)
    .maybeSingle();

  if (
    !ident ||
    ident.status !== "active" ||
    ident.category !== category ||
    ident.identifier_norm !== idCheck.norm ||
    ident.profile_id !== tok.profile_id
  ) {
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category, succeeded: false });
    return NextResponse.json(
      errorEnvelope({ code: "INVALID_RECOVERY_TOKEN", message: "Recovery code is invalid or expired.", requestId }),
      { status: 401, headers }
    );
  }

  const { data: prof } = await adminDb
    .from("profiles")
    .select("id, auth_user_id, status")
    .eq("id", tok.profile_id)
    .maybeSingle();
  if (!prof || prof.status !== "active" || !prof.auth_user_id) {
    return NextResponse.json(
      errorEnvelope({ code: "ACCOUNT_SUSPENDED", message: "Account is inactive. Visit the school office.", requestId }),
      { status: 403, headers }
    );
  }

  const { error: updErr } = await admin.auth.admin.updateUserById(prof.auth_user_id, { password: newPassword });
  if (updErr) {
    return NextResponse.json(
      errorEnvelope({ code: "PASSWORD_UPDATE_FAILED", message: "Could not update password. Please try again.", requestId }),
      { status: 500, headers }
    );
  }

  const nowIso = new Date().toISOString();
  await Promise.all([
    adminDb
      .schema("app_private")
      .from("id_recovery_tokens")
      .update({ used_at: nowIso })
      .eq("id", tok.id),
    adminDb
      .schema("app_private")
      .from("session_auth_entries")
      .update({ revoked_at: nowIso })
      .eq("auth_user_id", prof.auth_user_id)
      .is("revoked_at", null),
    adminDb
      .schema("app_private")
      .from("audit_events")
      .insert({
        school_id: tok.school_id,
        actor_profile_id: tok.profile_id,
        action: "auth.school_id_password_recovered",
        entity_type: "login_identifiers",
        entity_id: ident.id,
        summary_json: { category },
      }),
  ]);

  await logLoginAttempt({ bucketHash: throttle.bucketHash, category, succeeded: true });
  return NextResponse.json(
    {
      success: true,
      requestId,
      message: "Password updated. Sign in with your school ID and new password. / पासवर्ड अपडेट हो गया। कृपया अपनी आईडी से साइन इन करें।",
    },
    { status: 200, headers }
  );
}
