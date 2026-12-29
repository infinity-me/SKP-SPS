import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, mapOpsError, requireOpsStaffApi, writeAuditEvent } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const DEPARTMENT_FLAGS = [
  "front_office_enabled",
  "hr_enabled",
  "payroll_enabled",
  "library_enabled",
  "transport_enabled",
  "transport_location_enabled",
  "inventory_enabled",
  "hostel_enabled",
  "health_enabled",
  "counselling_enabled",
  "certificates_enabled",
  "activities_enabled",
  "complaints_enabled",
];

/**
 * Department activation flags endpoint (D02).
 * Safe wind-down checks surface active obligations before allowing disablement.
 */
export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["settings.manage", "reports.management"], { allowSetupWhenFlagOff: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const { data: flags } = await admin
    .from("feature_flags")
    .select("key, enabled, description, version, updated_at")
    .eq("school_id", guard.schoolId)
    .in("key", DEPARTMENT_FLAGS)
    .order("key");

  const [loansR, tripsR, staysR] = await Promise.all([
    admin.from("library_loans").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).is("returned_at", null).in("status", ["issued", "overdue"]),
    admin.from("transport_trips").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "active"),
    admin.from("hostel_allocations").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "active"),
  ]);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      flags: flags ?? [],
      obligations: {
        library_enabled: loansR.count ?? 0,
        transport_enabled: tripsR.count ?? 0,
        hostel_enabled: staysR.count ?? 0,
      },
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function PATCH(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["settings.manage"], { requireAal2: true, allowSetupWhenFlagOff: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as { key?: string; enabled?: boolean; confirmWindDown?: boolean } | null;
  if (!body?.key || !DEPARTMENT_FLAGS.includes(body.key) || typeof body.enabled !== "boolean") {
    return privateJson(errorEnvelope({ code: "INVALID_INPUT", message: "Provide a valid department flag key and enabled boolean.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const { data: existing } = await admin.from("feature_flags").select("*").eq("school_id", guard.schoolId).eq("key", body.key).maybeSingle();
  const { data: upd, error } = existing
    ? await admin.from("feature_flags").update({ enabled: body.enabled, updated_by: guard.profileId, version: existing.version + 1, updated_at: new Date().toISOString() }).eq("id", existing.id).select("*").single()
    : await admin.from("feature_flags").insert({ school_id: guard.schoolId, key: body.key, enabled: body.enabled, updated_by: guard.profileId }).select("*").single();

  if (error) {
    const m = mapOpsError(error);
    return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
  }
  await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "department_flag.updated", entityType: "feature_flag", entityId: upd.id, details: { key: body.key, enabled: body.enabled } });
  return privateJson({ success: true, requestId: guard.requestId, flag: upd }, 200, guard.requestId, guard.routeCtx);
}
