import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, requireOpsStaffApi } from "@/server/operations/db";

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
 * R6 / D02: Department activation flags endpoint.
 * Toggle executes atomically via `p7_toggle_department_flag` checking `expectedVersion`,
 * live active obligations inside the transaction, and explicit `windDown` mode.
 */
export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["settings.manage", "reports.management"], { allowSetupWhenFlagOff: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const [flagsR, loansR, tripsR, staysR, visR, holdR, payR] = await Promise.all([
    admin.from("feature_flags").select("key, enabled, description, version, wind_down_started_at, wind_down_reason, updated_at").eq("school_id", guard.schoolId).in("key", DEPARTMENT_FLAGS).order("key"),
    admin.from("library_loans").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).is("returned_at", null).in("status", ["issued", "overdue", "lost"]),
    admin.from("transport_trips").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["scheduled", "active", "breakdown"]),
    admin.from("hostel_allocations").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "active"),
    admin.from("visitor_entries").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "checked_in"),
    admin.from("pickup_handovers").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "held"),
    admin.from("payroll_runs").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["draft", "reviewed", "approved", "locked"]),
  ]);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      flags: flagsR.data ?? [],
      obligations: {
        library_enabled: loansR.count ?? 0,
        transport_enabled: tripsR.count ?? 0,
        hostel_enabled: staysR.count ?? 0,
        front_office_enabled: (visR.count ?? 0) + (holdR.count ?? 0),
        payroll_enabled: payR.count ?? 0,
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

  const body = (await request.json().catch(() => null)) as {
    key?: string;
    enabled?: boolean;
    expectedVersion?: number;
    confirmWindDown?: boolean;
    reason?: string;
  } | null;

  if (!body?.key || !DEPARTMENT_FLAGS.includes(body.key) || typeof body.enabled !== "boolean") {
    return privateJson(errorEnvelope({ code: "INVALID_INPUT", message: "Provide a valid department flag key and enabled boolean.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_toggle_department_flag", {
    p_school_id: guard.schoolId,
    p_key: body.key,
    p_enabled: body.enabled,
    p_expected_version: body.expectedVersion ?? null,
    p_wind_down: Boolean(body.confirmWindDown),
    p_reason: body.reason ? String(body.reason).slice(0, 240) : null,
    p_actor_id: guard.profileId,
  });

  if (rpcErr || !rpcRes?.ok) {
    const code = String(rpcRes?.code || "FLAG_UPDATE_FAILED");
    const status = code === "FLAG_NOT_FOUND" ? 404 : code === "VERSION_CONFLICT" || code === "ACTIVE_OBLIGATIONS_EXIST" ? 409 : 400;
    const msg =
      code === "ACTIVE_OBLIGATIONS_EXIST"
        ? `Cannot turn off: ${rpcRes.obligations} active open obligation(s) exist. Close them or explicitly confirm wind-down mode.`
        : code === "VERSION_CONFLICT"
          ? "Another administrator changed this setting first. Refresh and try again."
          : "Could not update department state.";
    return privateJson(errorEnvelope({ code, message: msg, requestId: guard.requestId }), status, guard.requestId, guard.routeCtx);
  }

  return privateJson({ success: true, requestId: guard.requestId, flag: rpcRes }, 200, guard.requestId, guard.routeCtx);
}
