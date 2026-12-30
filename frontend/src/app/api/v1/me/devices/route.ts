import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveServerIdentity } from "@/lib/auth/identity";
import { isSameOriginRequest } from "@/lib/security/csrf";
import { getOpsAdminClient, sha256HexServer } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

const RegisterSchema = z.object({
  appKind: z.enum(["family", "staff"]),
  platform: z.enum(["android", "ios", "web"]),
  deviceLabel: z.string().trim().min(1).max(80),
  deviceKey: z.string().trim().min(8).max(160),
  pushOptIn: z.boolean().default(false),
  appVersion: z.string().trim().min(1).max(32).default("0.1.0"),
});

/**
 * P8-J Authenticated Devices & Disabled Push Opt-In Registry.
 * Stores SHA-256 hashes of device keys only. Zero real push credentials or outbound sends.
 */
export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: identity.ok ? "AUTH_REQUIRED" : identity.code, message: "Sign in required.", requestId }), identity.ok ? 401 : identity.status, requestId, routeCtx);
  }
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }), 503, requestId, routeCtx);

  const { data, error } = await admin
    .from("mobile_push_devices")
    .select("id, app_kind, platform, device_label, push_opt_in, app_version, last_seen_at, revoked_at, created_at")
    .eq("profile_id", identity.profile.id)
    .order("last_seen_at", { ascending: false })
    .limit(50);

  if (error) return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load devices.", requestId }), 503, requestId, routeCtx);
  return privateJson({ success: true, requestId, pushDeliveryEnabled: false, devices: data ?? [] }, 200, requestId, routeCtx);
}

export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  if (routeCtx.authMode === "cookie" && !isSameOriginRequest({ requestUrl: request.url, originHeader: request.headers.get("origin"), refererHeader: request.headers.get("referer"), appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN })) {
    return privateJson(errorEnvelope({ code: "CSRF_ORIGIN_DENIED", message: "Cross-origin request denied.", requestId }), 403, requestId);
  }
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: identity.ok ? "AUTH_REQUIRED" : identity.code, message: "Sign in required.", requestId }), identity.ok ? 401 : identity.status, requestId, routeCtx);
  }
  const parsed = RegisterSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid device registration payload.", requestId }), 422, requestId, routeCtx);
  const schoolId = identity.memberships[0]?.schoolId;
  if (!schoolId) return privateJson(errorEnvelope({ code: "NO_SCHOOL_MEMBERSHIP", message: "No active school membership.", requestId }), 403, requestId, routeCtx);
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }), 503, requestId, routeCtx);

  const keyHash = await sha256HexServer(parsed.data.deviceKey);
  const { data, error } = await admin
    .from("mobile_push_devices")
    .upsert(
      {
        school_id: schoolId,
        profile_id: identity.profile.id,
        app_kind: parsed.data.appKind,
        platform: parsed.data.platform,
        device_label: parsed.data.deviceLabel,
        device_key_hash: keyHash,
        push_opt_in: parsed.data.pushOptIn,
        app_version: parsed.data.appVersion,
        last_seen_at: new Date().toISOString(),
        revoked_at: null,
      },
      { onConflict: "school_id,profile_id,app_kind,device_key_hash" }
    )
    .select("id, app_kind, platform, device_label, push_opt_in, app_version, last_seen_at")
    .single();

  if (error) return privateJson(errorEnvelope({ code: "REGISTER_FAILED", message: "Could not register device.", requestId }), 400, requestId, routeCtx);
  return privateJson({ success: true, requestId, pushDeliveryEnabled: false, device: data }, 200, requestId, routeCtx);
}

export async function DELETE(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  if (routeCtx.authMode === "cookie" && !isSameOriginRequest({ requestUrl: request.url, originHeader: request.headers.get("origin"), refererHeader: request.headers.get("referer"), appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN })) {
    return privateJson(errorEnvelope({ code: "CSRF_ORIGIN_DENIED", message: "Cross-origin request denied.", requestId }), 403, requestId);
  }
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: identity.ok ? "AUTH_REQUIRED" : identity.code, message: "Sign in required.", requestId }), identity.ok ? 401 : identity.status, requestId, routeCtx);
  }
  const deviceId = request.nextUrl.searchParams.get("deviceId") || "";
  if (!deviceId) return privateJson(errorEnvelope({ code: "DEVICE_ID_REQUIRED", message: "Provide deviceId to revoke.", requestId }), 422, requestId, routeCtx);
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }), 503, requestId, routeCtx);

  const { error } = await admin
    .from("mobile_push_devices")
    .update({ revoked_at: new Date().toISOString(), push_opt_in: false, push_token_hash: null })
    .eq("id", deviceId)
    .eq("profile_id", identity.profile.id);

  if (error) return privateJson(errorEnvelope({ code: "REVOKE_FAILED", message: "Could not revoke device.", requestId }), 400, requestId, routeCtx);
  return privateJson({ success: true, requestId, revokedDeviceId: deviceId, note: "Push device registration revoked. Sign out globally in account security to revoke active Auth sessions on other devices." }, 200, requestId, routeCtx);
}

export async function PATCH(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  if (routeCtx.authMode === "cookie" && !isSameOriginRequest({ requestUrl: request.url, originHeader: request.headers.get("origin"), refererHeader: request.headers.get("referer"), appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN })) {
    return privateJson(errorEnvelope({ code: "CSRF_ORIGIN_DENIED", message: "Cross-origin request denied.", requestId }), 403, requestId);
  }
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return privateJson(errorEnvelope({ code: identity.ok ? "AUTH_REQUIRED" : identity.code, message: "Sign in required.", requestId }), identity.ok ? 401 : identity.status, requestId, routeCtx);
  }
  const body = (await request.json().catch(() => null)) as { deviceId?: string; pushOptIn?: boolean } | null;
  if (!body?.deviceId || typeof body.pushOptIn !== "boolean") {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Provide deviceId and pushOptIn.", requestId }), 422, requestId, routeCtx);
  }
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }), 503, requestId, routeCtx);
  const { data, error } = await admin
    .from("mobile_push_devices")
    .update({ push_opt_in: body.pushOptIn, last_seen_at: new Date().toISOString() })
    .eq("id", body.deviceId)
    .eq("profile_id", identity.profile.id)
    .is("revoked_at", null)
    .select("id, app_kind, platform, device_label, push_opt_in, app_version, last_seen_at")
    .maybeSingle();
  if (error || !data) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Active device not found.", requestId }), 404, requestId, routeCtx);
  return privateJson({ success: true, requestId, pushDeliveryEnabled: false, device: data }, 200, requestId, routeCtx);
}
