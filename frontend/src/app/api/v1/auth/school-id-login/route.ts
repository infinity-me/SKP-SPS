import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import { isSameOriginRequest } from "@/lib/security/csrf";
import { resolveServerIdentity } from "@/lib/auth/identity";
import { isMfaRequiredForRoles, resolveDashboardRoute } from "@/lib/auth/roles";
import {
  checkLoginThrottle,
  clientIpFromHeaders,
  extractJwtSessionId,
  getBilingualIdError,
  isStaffIdRoleCode,
  logLoginAttempt,
  normalizeSchoolId,
  recordSessionEntryModeV2,
} from "@/lib/auth/school-id";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * Authoritative School-ID Sign-In Endpoint (Web Cookie + Native Bearer).
 *   - `category: "student"` -> Registration Number + Password (NO email fallback!)
 *   - `category: "staff"`   -> Teacher ID + Password (incl. non-teaching staff; NO email fallback; MFA/AAL2 preserved!)
 *
 * Resolves the authoritative identifier privately via `public.login_identifiers` -> Supabase Auth internal email,
 * verifies the password directly through Supabase Auth (zero second password store), NEVER exposes or logs emails,
 * full IDs, tokens, or passwords, and binds `app_private.session_auth_entries.entry_mode`!
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const headers = { "Cache-Control": "private, no-store", "X-Request-Id": requestId };

  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return NextResponse.json(
      errorEnvelope({ code: "UNSUPPORTED_MEDIA_TYPE", message: "Expected application/json.", requestId }),
      { status: 415, headers }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;

  const category = body?.category === "student" ? "student" : body?.category === "staff" ? "staff" : null;
  const transport = body?.transport === "bearer" ? "bearer" : "cookie";

  if (
    transport === "cookie" &&
    !isSameOriginRequest({
      requestUrl: request.url,
      originHeader: request.headers.get("origin"),
      refererHeader: request.headers.get("referer"),
      appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN,
    })
  ) {
    return NextResponse.json(
      errorEnvelope({ code: "CSRF_ORIGIN_DENIED", message: "Cross-origin sign-in requests are not permitted.", requestId }),
      { status: 403, headers }
    );
  }

  if (!category) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_CATEGORY",
        message: "Choose Student (Registration Number) or Staff (Teacher ID).",
        requestId,
      }),
      { status: 422, headers }
    );
  }

  const idCheck = normalizeSchoolId(body?.identifier);
  const password = typeof body?.password === "string" ? body.password : "";
  if (!idCheck.ok) {
    return NextResponse.json(
      errorEnvelope({
        code: idCheck.code,
        message: getBilingualIdError(category, idCheck.code === "EMAIL_NOT_ALLOWED_ON_ID_PATH" ? "email" : "invalid"),
        requestId,
      }),
      { status: 422, headers }
    );
  }
  if (!password) {
    return NextResponse.json(
      errorEnvelope({ code: "CREDENTIALS_REQUIRED", message: getBilingualIdError(category, "invalid"), requestId }),
      { status: 422, headers }
    );
  }

  const admin = createPhase3AdminClient();
  const sbConfig = getSupabasePublicConfig();
  if (!admin || !sbConfig) {
    return NextResponse.json(
      errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Authentication service is unavailable.", requestId }),
      { status: 503, headers }
    );
  }

  const ip = clientIpFromHeaders(request.headers);
  const throttle = await checkLoginThrottle({ category, identifierKey: idCheck.norm, ip });
  if (!throttle.allowed) {
    return NextResponse.json(
      errorEnvelope({ code: "RATE_LIMITED", message: getBilingualIdError(category, "throttled"), requestId }),
      { status: 429, headers }
    );
  }

  const failInvalid = async () => {
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category, succeeded: false });
    return NextResponse.json(
      errorEnvelope({ code: "INVALID_CREDENTIALS", message: getBilingualIdError(category, "failed"), requestId }),
      { status: 401, headers }
    );
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminDb = admin as SupabaseClient<any>;
  const { data: matches, error: matchErr } = await adminDb
    .from("login_identifiers")
    .select("id, school_id, branch_id, profile_id, category, status, recovery_epoch")
    .eq("category", category)
    .eq("identifier_norm", idCheck.norm)
    .eq("status", "active")
    .limit(5);

  if (matchErr || !matches || matches.length === 0) {
    return failInvalid();
  }

  // Optional school disambiguation (by school short_name/code — never guesses across schools!)
  let chosen = matches[0];
  if (matches.length > 1) {
    const schoolCode = typeof body?.schoolCode === "string" ? body.schoolCode.trim().toLowerCase() : "";
    if (!schoolCode) {
      return failInvalid();
    }
    const { data: schools } = await adminDb
      .from("schools")
      .select("id, slug, short_name")
      .in("id", matches.map((m: { school_id: string }) => m.school_id));
    const school = (schools ?? []).find(
      (s: { slug?: string; short_name?: string }) =>
        String(s.slug || "").toLowerCase() === schoolCode ||
        String(s.short_name || "").toLowerCase() === schoolCode
    );
    const filtered = school ? matches.filter((m: { school_id: string }) => m.school_id === school.id) : [];
    if (filtered.length !== 1) return failInvalid();
    chosen = filtered[0];
  }

  // Verify profile is active and linked to a live Supabase Auth account
  const { data: prof } = await adminDb
    .from("profiles")
    .select("id, auth_user_id, status")
    .eq("id", chosen.profile_id)
    .maybeSingle();

  if (!prof || prof.status !== "active" || !prof.auth_user_id) {
    return failInvalid();
  }

  // Verify active role membership inside the matched school matches `category`
  const todayIso = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const { data: mRows } = await adminDb
    .from("memberships")
    .select("id, role_id, valid_from, valid_to, roles(code)")
    .eq("school_id", chosen.school_id)
    .eq("profile_id", prof.id)
    .eq("status", "active");

  const validRoles: string[] = [];
  for (const row of mRows ?? []) {
    if (row.valid_from && row.valid_from > todayIso) continue;
    if (row.valid_to && row.valid_to < todayIso) continue;
    const roleObj = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (roleObj?.code) validRoles.push(String(roleObj.code));
  }
  const hasCategoryRole =
    category === "student"
      ? validRoles.includes("student")
      : validRoles.some((r) => isStaffIdRoleCode(r));
  if (!hasCategoryRole) {
    return failInvalid();
  }

  // Look up the internal Supabase Auth credential email privately (never returned or logged!)
  const { data: authUserResp, error: userErr } = await admin.auth.admin.getUserById(prof.auth_user_id);
  const internalAuthEmail = authUserResp?.user?.email;
  if (userErr || !internalAuthEmail) {
    return failInvalid();
  }

  const entryMode = category === "student" ? "student_id" : "teacher_id";

  if (transport === "bearer") {
    const cli = createClient(sbConfig.url, sbConfig.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: si, error: siErr } = await cli.auth.signInWithPassword({
      email: internalAuthEmail,
      password,
    });
    if (siErr || !si.session || !si.user) {
      return failInvalid();
    }
    const sessionId = extractJwtSessionId(si.session.access_token);
    const recorded = await recordSessionEntryModeV2({
      sessionId,
      authUserId: si.user.id,
      schoolId: chosen.school_id,
      entryMode,
      loginIdentifierId: chosen.id,
      loginIdentifierEpoch: Number(chosen.recovery_epoch ?? 1),
    });
    if (!recorded) {
      await cli.auth.signOut({ scope: "local" }).catch(() => {});
      return NextResponse.json(
        errorEnvelope({ code: "SESSION_BIND_FAILED", message: "Could not complete secure sign-in. Please retry.", requestId }),
        { status: 503, headers }
      );
    }
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category, succeeded: true });

    const scopedRoles = Array.from(
      new Set(validRoles.filter((r) => (category === "student" ? r === "student" : isStaffIdRoleCode(r))))
    );
    const mfaRequired = isMfaRequiredForRoles(scopedRoles);
    let currentLevel: string | null = null;
    try {
      const { data: aal } = await cli.auth.mfa.getAuthenticatorAssuranceLevel(si.session.access_token);
      currentLevel = aal?.currentLevel ?? null;
    } catch {
      currentLevel = null;
    }
    const routes = resolveDashboardRoute(scopedRoles);

    return NextResponse.json(
      {
        success: true,
        requestId,
        entryMode,
        session: {
          accessToken: si.session.access_token,
          refreshToken: si.session.refresh_token,
          expiresAt: si.session.expires_at ?? Math.floor(Date.now() / 1000) + (si.session.expires_in ?? 3600),
          userId: si.user.id,
        },
        activeRoles: scopedRoles,
        mfa: {
          currentLevel,
          mfaRequired,
          satisfied: !mfaRequired || currentLevel === "aal2",
        },
        dashboardRoute: routes.currentRoute,
        targetPortal: routes.targetRoute,
      },
      { status: 200, headers }
    );
  }

  // Cookie mode (Web portal)
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return NextResponse.json(
      errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Authentication service unavailable.", requestId }),
      { status: 503, headers }
    );
  }
  const { data: si, error: siErr } = await routeCtx.supabase.auth.signInWithPassword({
    email: internalAuthEmail,
    password,
  });
  if (siErr || !si.session || !si.user) {
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category, succeeded: false });
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({ code: "INVALID_CREDENTIALS", message: getBilingualIdError(category, "failed"), requestId }),
        { status: 401, headers }
      )
    );
  }

  const sessionId = extractJwtSessionId(si.session.access_token);
  const recorded = await recordSessionEntryModeV2({
    sessionId,
    authUserId: si.user.id,
    schoolId: chosen.school_id,
    entryMode,
    loginIdentifierId: chosen.id,
    loginIdentifierEpoch: Number(chosen.recovery_epoch ?? 1),
  });
  if (!recorded) {
    await routeCtx.supabase.auth.signOut({ scope: "local" }).catch(() => {});
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({ code: "SESSION_BIND_FAILED", message: "Could not complete secure sign-in. Please retry.", requestId }),
        { status: 503, headers }
      )
    );
  }

  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
    if (identity.code === "ACCOUNT_SUSPENDED") {
      await routeCtx.supabase.auth.signOut({ scope: "local" }).catch(() => {});
    }
    return routeCtx.applyCookies(
      NextResponse.json(errorEnvelope({ code: identity.code, message: identity.message, requestId }), {
        status: identity.status,
        headers,
      })
    );
  }

  await logLoginAttempt({ bucketHash: throttle.bucketHash, category, succeeded: true });
  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        entryMode,
        activeRoles: identity.activeRoles,
        mfa: identity.mfa,
        dashboardRoute: identity.dashboardRoute,
        targetPortal: identity.targetPortal,
      },
      { status: 200, headers }
    )
  );
}
