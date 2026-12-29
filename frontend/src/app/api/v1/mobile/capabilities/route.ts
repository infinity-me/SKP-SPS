import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import mobileContracts from "../../../../../../../packages/contracts/src/mobile.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveServerIdentity } from "@/lib/auth/identity";
import { getOpsAdminClient } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;
const { MOBILE_CONTRACT_VERSION, MIN_SUPPORTED_APP_VERSION, isClientVersionSupported, FAMILY_MODE_ROLES } = mobileContracts;

/**
 * P8-B Versioned Mobile Capabilities Endpoint.
 * Authoritative runtime contract consumed by both SKP Family and SKP Staff apps.
 * Returns role modes, effective permissions, live feature switches, school context,
 * and minimum supported client version. NEVER relies on legacy 4-role lists.
 */
export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return privateJson(errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }), 503, requestId);
  }
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
    return privateJson(errorEnvelope({ code: identity.code, message: identity.message, requestId }), identity.status, requestId, routeCtx);
  }

  const clientVersion = request.headers.get("x-skp-app-version") || "0.1.0";
  const versionOk = isClientVersionSupported(clientVersion, MIN_SUPPORTED_APP_VERSION);
  const schoolIds = Array.from(new Set(identity.memberships.map((m) => m.schoolId)));
  const primarySchoolId = schoolIds[0] ?? null;

  const admin = getOpsAdminClient();
  const flags: Record<string, boolean> = {};
  let school: { schoolName: string; shortName: string | null; addressLine: string; timezone: string } | null = null;

  if (admin && primarySchoolId) {
    const [flR, pubR] = await Promise.all([
      admin.from("feature_flags").select("key, enabled").eq("school_id", primarySchoolId),
      admin.from("school_settings_public").select("school_name, short_name, village, road, block_city, district, state, pin_code").eq("school_id", primarySchoolId).maybeSingle(),
    ]);
    for (const row of flR.data ?? []) {
      flags[String(row.key)] = Boolean(row.enabled);
    }
    if (pubR.data) {
      school = {
        schoolName: pubR.data.school_name,
        shortName: pubR.data.short_name,
        addressLine: [pubR.data.village ? `Vill: ${pubR.data.village}` : null, pubR.data.road, pubR.data.block_city, pubR.data.district ? `Dist: ${pubR.data.district}` : null, pubR.data.state, pubR.data.pin_code].filter(Boolean).join(", "),
        timezone: "Asia/Kolkata",
      };
    }
  }

  const familyModes = identity.activeRoles.filter((r) => FAMILY_MODE_ROLES.includes(r));
  const staffRoles = identity.activeRoles.filter((r) => !FAMILY_MODE_ROLES.includes(r));
  const permissions = Array.from(
    new Set(identity.memberships.flatMap((m) => m.permissionCodes))
  ).sort();

  return privateJson(
    {
      success: true,
      requestId,
      contractVersion: MOBILE_CONTRACT_VERSION,
      minSupportedAppVersion: MIN_SUPPORTED_APP_VERSION,
      clientVersionSupported: versionOk,
      authMode: routeCtx.authMode,
      schoolId: primarySchoolId,
      school,
      profile: identity.profile,
      mfa: identity.mfa,
      familyModes,
      staffRoles,
      activeRoles: identity.activeRoles,
      permissions,
      featureFlags: flags,
      liveFinanceEnabled: process.env.ENABLE_LIVE_FINANCE === "true",
      externalDeliveryEnabled: process.env.ENABLE_EXTERNAL_DELIVERY === "true",
      offlineDraftAttendanceEnabled: true,
      pushDeliveryEnabled: false,
    },
    200,
    requestId,
    routeCtx
  );
}
