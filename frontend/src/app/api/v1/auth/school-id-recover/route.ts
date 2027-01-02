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

  // Atomically validate identifier active state, epoch, role, expiry, unused/unrevoked state,
  // consume the token, and write the reservation audit row inside ONE PostgreSQL transaction.
  const { data: resv, error: resvErr } = await adminDb.rpc("p8_reserve_recovery_redemption_atomic", {
    p_token_hash: tokenHash,
    p_category: category,
    p_identifier_norm: idCheck.norm,
    p_request_id: requestId,
  });
  if (resvErr) {
    return NextResponse.json(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Could not verify recovery code right now.", requestId }),
      { status: 503, headers }
    );
  }
  const r = (resv ?? {}) as {
    ok?: boolean;
    code?: string;
    httpStatus?: number;
    message?: string;
    tokenId?: string;
    authUserId?: string;
  };
  if (!r.ok || !r.tokenId || !r.authUserId) {
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category, succeeded: false });
    return NextResponse.json(
      errorEnvelope({
        code: r.code || "INVALID_RECOVERY_TOKEN",
        message: r.message || "Recovery code is invalid or expired.",
        requestId,
      }),
      { status: r.httpStatus || 401, headers }
    );
  }

  // External Supabase Auth password update sits outside the PostgreSQL transaction.
  // Token stays durably consumed on ANY failure (zero replay window / zero false success).
  const { error: updErr } = await admin.auth.admin.updateUserById(r.authUserId, { password: newPassword });
  if (updErr) {
    await adminDb.rpc("p8_finalize_recovery_redemption_atomic", {
      p_token_id: r.tokenId,
      p_outcome: "failed",
      p_request_id: requestId,
      p_stage: "auth_update",
    });
    return NextResponse.json(
      errorEnvelope({
        code: "PASSWORD_UPDATE_FAILED",
        message: "Could not update password. Contact the school office for a fresh code.",
        requestId,
      }),
      { status: 500, headers }
    );
  }

  // Atomically mark completion, revoke ALL active sessions for this auth user, supersede any
  // other unused codes for this identifier, and write the durable audit row.
  const { data: fin, error: finErr } = await adminDb.rpc("p8_finalize_recovery_redemption_atomic", {
    p_token_id: r.tokenId,
    p_outcome: "succeeded",
    p_request_id: requestId,
    p_stage: "completed",
  });
  const finOk = !finErr && Boolean((fin as { ok?: boolean } | null)?.ok);
  if (!finOk) {
    return NextResponse.json(
      errorEnvelope({
        code: "SESSION_REVOCATION_FAILED",
        message: "Password was updated, but session revocation and audit finalization failed. Contact the school office immediately.",
        requestId,
      }),
      { status: 500, headers }
    );
  }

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
