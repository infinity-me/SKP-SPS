import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { createPhase3AdminClient, isExternalDeliveryEnabled } from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

/**
 * Authenticated, MFA-gated (AAL2), non-mutating server capability check.
 * Reports ONLY boolean readiness flags — NEVER returns key values, prefixes,
 * env dumps, or private row contents.
 */
export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const hasSecretKey = Boolean(process.env.SUPABASE_SECRET_KEY?.trim());
  const hasLegacyServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const serverKeyConfigured = hasSecretKey || hasLegacyServiceKey;
  const keySlot = hasSecretKey
    ? "secret_key"
    : hasLegacyServiceKey
      ? "service_role_key"
      : "missing";

  let serverDbReachable: boolean | null = null;
  let privateStorageReachable: boolean | null = null;

  if (serverKeyConfigured) {
    const admin = createPhase3AdminClient();
    if (admin) {
      try {
        const { error: dbErr } = await admin
          .from("schools")
          .select("id", { head: true, count: "exact" })
          .eq("id", guard.schoolId);
        serverDbReachable = !dbErr;
      } catch {
        serverDbReachable = false;
      }
      try {
        const { error: stErr } = await admin.storage.from("application-files").list(guard.schoolId, { limit: 1 });
        privateStorageReachable = !stErr;
      } catch {
        privateStorageReachable = false;
      }
    } else {
      serverDbReachable = false;
      privateStorageReachable = false;
    }
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      serverKeyConfigured,
      keySlot,
      serverDbReachable,
      privateStorageReachable,
      externalDeliveryEnabled: isExternalDeliveryEnabled(),
      checkedAt: new Date().toISOString(),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
