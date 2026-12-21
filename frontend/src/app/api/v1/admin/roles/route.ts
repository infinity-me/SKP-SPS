import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import perms from "../../../../../../../packages/domain/src/permissions.js";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { MFA_REQUIRED_PERMISSIONS, SEPARATION_OF_DUTIES_PAIRS } = perms;
const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["roles.assign", "audit.read", "settings.manage"], {
    requireAal2: true,
  });
  if (!guard.ok) return guard.response;

  const { supabase } = guard.routeCtx;
  const [rolesRes, permsRes, rpRes] = await Promise.all([
    supabase.from("roles").select("id, code, name, description").order("code", { ascending: true }),
    supabase.from("permissions").select("id, code, description").order("code", { ascending: true }),
    supabase.from("role_permissions").select("role_id, permission_id"),
  ]);

  if (rolesRes.error || permsRes.error || rpRes.error) {
    return privateJson(
      errorEnvelope({
        code: "QUERY_FAILED",
        message: "We could not load staff access roles right now. Please try again.",
        requestId: guard.requestId,
      }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  const roleRows = rolesRes.data ?? [];
  const permById = new Map((permsRes.data ?? []).map((p) => [p.id, p]));
  const permsByRole = new Map<string, string[]>();
  for (const rp of rpRes.data ?? []) {
    const p = permById.get(rp.permission_id);
    if (!p) continue;
    const list = permsByRole.get(rp.role_id) ?? [];
    list.push(p.code);
    permsByRole.set(rp.role_id, list);
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      source: roleRows.length > 0 ? "database" : "empty_database",
      roleCount: roleRows.length,
      permissionCount: (permsRes.data ?? []).length,
      grantCount: (rpRes.data ?? []).length,
      roles: roleRows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description,
        permissions: (permsByRole.get(r.id) ?? []).sort(),
      })),
      mfaRequiredPermissions: Array.from(MFA_REQUIRED_PERMISSIONS).sort(),
      separationOfDuties: SEPARATION_OF_DUTIES_PAIRS,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
