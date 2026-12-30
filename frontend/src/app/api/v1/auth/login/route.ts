import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import { isSameOriginRequest } from "@/lib/security/csrf";
import { resolveServerIdentity } from "@/lib/auth/identity";
import { isMembershipDateActive } from "@/lib/auth/roles";
import { getSchoolTodayIso } from "@/lib/school";
import {
  checkLoginThrottle,
  clientIpFromHeaders,
  extractJwtSessionId,
  logLoginAttempt,
  recordSessionEntryMode,
} from "@/lib/auth/school-id";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * Guardian & Administrator Email Sign-In Endpoint.
 * Students MUST use `/api/v1/auth/school-id-login` with Registration Number.
 * Staff/Teachers (incl. non-teaching) MUST use `/api/v1/auth/school-id-login` with Teacher ID.
 * Never accepts `entry: "student"` or `entry: "staff"` — ZERO email fallback!
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const headers = { "Cache-Control": "private, no-store", "X-Request-Id": requestId };

  const rawBody = await request.json().catch(() => null);
  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;

  const transport = body?.transport === "bearer" ? "bearer" : "cookie";
  const rawEntry = typeof body?.entry === "string" ? body.entry.trim().toLowerCase() : "";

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
      errorEnvelope({
        code: "CSRF_ORIGIN_DENIED",
        message: "Cross-origin sign-in requests are not permitted.",
        requestId,
      }),
      { status: 403, headers }
    );
  }

  if (rawEntry === "student" || rawEntry === "staff") {
    return NextResponse.json(
      errorEnvelope({
        code: "SCHOOL_ID_REQUIRED",
        message:
          rawEntry === "student"
            ? "Students must sign in with Registration Number, not email. / छात्रों को ईमेल से नहीं, पंजीकरण संख्या से साइन इन करना होगा।"
            : "Staff must sign in with Teacher ID, not email. / स्टाफ़ को ईमेल से नहीं, शिक्षक आईडी से साइन इन करना होगा।",
        requestId,
      }),
      { status: 422, headers }
    );
  }

  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !email.includes("@") || !password) {
    return NextResponse.json(
      errorEnvelope({
        code: "CREDENTIALS_REQUIRED",
        message: "Valid email address and password are required.",
        requestId,
      }),
      { status: 422, headers }
    );
  }

  const requestedEntry: "guardian" | "admin" | null =
    rawEntry === "guardian" ? "guardian" : rawEntry === "admin" ? "admin" : null;

  const throttle = await checkLoginThrottle({
    category: requestedEntry || "guardian",
    identifierKey: email,
    ip: clientIpFromHeaders(request.headers),
  });
  if (!throttle.allowed) {
    return NextResponse.json(
      errorEnvelope({
        code: "RATE_LIMITED",
        message: "Too many failed attempts. Please wait 15 minutes.",
        requestId,
      }),
      { status: 429, headers }
    );
  }

  const sbConfig = getSupabasePublicConfig();
  if (!sbConfig) {
    return NextResponse.json(
      errorEnvelope({
        code: "AUTH_UNCONFIGURED",
        message: "Authentication service is not configured for this environment.",
        requestId,
      }),
      { status: 503, headers }
    );
  }

  // Native mobile Guardian Bearer flow (no cookies set!)
  if (transport === "bearer") {
    if (requestedEntry !== "guardian") {
      return NextResponse.json(
        errorEnvelope({
          code: "SCHOOL_ID_REQUIRED",
          message: "Native email sign-in is restricted to verified Parent/Guardian accounts.",
          requestId,
        }),
        { status: 422, headers }
      );
    }
    const cli = createClient(sbConfig.url, sbConfig.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: si, error: siErr } = await cli.auth.signInWithPassword({ email, password });
    if (siErr || !si.session || !si.user) {
      await logLoginAttempt({ bucketHash: throttle.bucketHash, category: "guardian", succeeded: false });
      return NextResponse.json(
        errorEnvelope({
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password. Please check your credentials and try again.",
          requestId,
        }),
        { status: 401, headers }
      );
    }
    // Resolve profile/membership using a fresh Bearer client tied to this JWT
    const { data: prof } = await cli
      .from("profiles")
      .select("id, status")
      .eq("auth_user_id", si.user.id)
      .maybeSingle();
    if (!prof || prof.status !== "active") {
      await cli.auth.signOut({ scope: "local" }).catch(() => {});
      await logLoginAttempt({ bucketHash: throttle.bucketHash, category: "guardian", succeeded: false });
      return NextResponse.json(
        errorEnvelope({ code: "INVALID_CREDENTIALS", message: "Invalid email or password.", requestId }),
        { status: 401, headers }
      );
    }
    const schoolToday = getSchoolTodayIso();
    const { data: mRows } = await cli
      .from("memberships")
      .select("school_id, valid_from, valid_to, roles(code)")
      .eq("profile_id", prof.id)
      .eq("status", "active");
    const guardianSchool = (mRows ?? []).find((m) => {
      if (!isMembershipDateActive(m.valid_from, m.valid_to, schoolToday)) return false;
      const r = Array.isArray(m.roles) ? m.roles[0] : m.roles;
      return r?.code === "guardian";
    });
    if (!guardianSchool) {
      await cli.auth.signOut({ scope: "local" }).catch(() => {});
      await logLoginAttempt({ bucketHash: throttle.bucketHash, category: "guardian", succeeded: false });
      return NextResponse.json(
        errorEnvelope({
          code: "GUARDIAN_ACCOUNT_REQUIRED",
          message: "Use Student Registration Number or Staff Teacher ID to sign in to school accounts.",
          requestId,
        }),
        { status: 403, headers }
      );
    }
    const sessionId = extractJwtSessionId(si.session.access_token);
    const recorded = await recordSessionEntryMode({
      sessionId,
      authUserId: si.user.id,
      schoolId: guardianSchool.school_id,
      entryMode: "guardian_email",
    });
    if (!recorded) {
      await cli.auth.signOut({ scope: "local" }).catch(() => {});
      return NextResponse.json(
        errorEnvelope({ code: "SESSION_BIND_FAILED", message: "Could not complete secure sign-in.", requestId }),
        { status: 503, headers }
      );
    }
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category: "guardian", succeeded: true });
    return NextResponse.json(
      {
        success: true,
        requestId,
        entryMode: "guardian_email",
        session: {
          accessToken: si.session.access_token,
          refreshToken: si.session.refresh_token,
          expiresAt: si.session.expires_at ?? Math.floor(Date.now() / 1000) + (si.session.expires_in ?? 3600),
          userId: si.user.id,
        },
        activeRoles: ["guardian"],
      },
      { status: 200, headers }
    );
  }

  // Cookie mode (Web portal Guardian / Administrator)
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return NextResponse.json(
      errorEnvelope({
        code: "AUTH_UNCONFIGURED",
        message: "Authentication service is not configured for this environment.",
        requestId,
      }),
      { status: 503, headers }
    );
  }

  const { data: si, error: signInError } = await routeCtx.supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError || !si.session || !si.user) {
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category: requestedEntry || "guardian", succeeded: false });
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password. Please check your credentials and try again.",
          requestId,
        }),
        { status: 401, headers }
      )
    );
  }

  const preIdentity = await resolveServerIdentity(routeCtx.supabase, { skipEntryModeFilter: true });
  if (!preIdentity.ok) {
    if (preIdentity.code === "ACCOUNT_SUSPENDED") {
      await routeCtx.supabase.auth.signOut({ scope: "local" }).catch(() => {});
    }
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({ code: preIdentity.code, message: preIdentity.message, requestId }),
        { status: preIdentity.status, headers }
      )
    );
  }

  const roles = preIdentity.activeRoles;
  let boundMode: "guardian_email" | "admin_email" | null = null;
  if (requestedEntry === "admin") {
    if (roles.includes("admin")) boundMode = "admin_email";
  } else if (requestedEntry === "guardian") {
    if (roles.includes("guardian")) boundMode = "guardian_email";
  } else {
    // Omitted entry: ONLY preserve admin/guardian continuity; NEVER grant student or staff via email!
    if (roles.includes("admin")) boundMode = "admin_email";
    else if (roles.includes("guardian")) boundMode = "guardian_email";
  }

  if (!boundMode) {
    await routeCtx.supabase.auth.signOut({ scope: "local" }).catch(() => {});
    await logLoginAttempt({ bucketHash: throttle.bucketHash, category: requestedEntry || "guardian", succeeded: false });
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({
          code: "SCHOOL_ID_REQUIRED",
          message:
            requestedEntry === "admin"
              ? "Administrator access required on this portal."
              : "Students must sign in with Registration Number and Staff must sign in with Teacher ID.",
          requestId,
        }),
        { status: 403, headers }
      )
    );
  }

  const targetSchoolId = preIdentity.memberships.find((m) =>
    boundMode === "admin_email" ? m.roleCode === "admin" : m.roleCode === "guardian"
  )?.schoolId ?? null;
  const recorded = await recordSessionEntryMode({
    sessionId: extractJwtSessionId(si.session.access_token),
    authUserId: si.user.id,
    schoolId: targetSchoolId,
    entryMode: boundMode,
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
    return routeCtx.applyCookies(
      NextResponse.json(
        errorEnvelope({ code: identity.code, message: identity.message, requestId }),
        { status: identity.status, headers }
      )
    );
  }

  await logLoginAttempt({ bucketHash: throttle.bucketHash, category: requestedEntry || "guardian", succeeded: true });
  return routeCtx.applyCookies(
    NextResponse.json(
      {
        success: true,
        requestId,
        entryMode: boundMode,
        activeRoles: identity.activeRoles,
        mfa: identity.mfa,
        dashboardRoute: identity.dashboardRoute,
        targetPortal: identity.targetPortal,
      },
      { status: 200, headers }
    )
  );
}
