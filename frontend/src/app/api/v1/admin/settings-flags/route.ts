import { NextRequest } from "next/server";
import { z } from "zod";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

// External delivery toggles remain locked in staging unless env allows delivery.
const LOCKED_STAGING_FLAGS = new Set(["smtp_enabled", "whatsapp_enabled"]);

const PatchFlagSchema = z.object({
  key: z.string().trim().min(2).max(80),
  enabled: z.boolean(),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const [flagsRes, notifRes] = await Promise.all([
    guard.routeCtx.supabase
      .from("feature_flags")
      .select("id, key, enabled, description, updated_at")
      .eq("school_id", guard.schoolId)
      .order("key", { ascending: true }),
    guard.routeCtx.supabase
      .from("notification_preferences")
      .select("id, channel, enabled, updated_at")
      .eq("school_id", guard.schoolId)
      .is("profile_id", null)
      .order("channel", { ascending: true }),
  ]);

  if (flagsRes.error || notifRes.error) {
    return privateJson(
      errorEnvelope({
        code: "QUERY_FAILED",
        message: "We could not load school settings right now. Please try again.",
        requestId: guard.requestId,
      }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  const deliveryAllowed = process.env.ENABLE_EXTERNAL_DELIVERY === "true";

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      externalDeliveryAllowedByEnv: deliveryAllowed,
      featureFlags: (flagsRes.data ?? []).map((f) => ({
        ...f,
        lockedByServer: LOCKED_STAGING_FLAGS.has(f.key) && !deliveryAllowed,
        effectiveEnabled: LOCKED_STAGING_FLAGS.has(f.key) && !deliveryAllowed ? false : f.enabled,
      })),
      notificationDefaults: notifRes.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function PATCH(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const parsed = PatchFlagSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid feature flag payload.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (
    parsed.data.enabled &&
    LOCKED_STAGING_FLAGS.has(parsed.data.key) &&
    process.env.ENABLE_EXTERNAL_DELIVERY !== "true"
  ) {
    return privateJson(
      errorEnvelope({
        code: "EXTERNAL_DELIVERY_DISABLED",
        message: "External messaging stays disabled in staging until owner configures and approves delivery.",
        requestId: guard.requestId,
      }),
      403,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data, error } = await guard.routeCtx.supabase
    .from("feature_flags")
    .update({ enabled: parsed.data.enabled, updated_by: guard.identity.profile?.id ?? null })
    .eq("school_id", guard.schoolId)
    .eq("key", parsed.data.key)
    .select("id, key, enabled, description, updated_at")
    .single();

  if (error) {
    return privateJson(
      errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update feature flag.", requestId: guard.requestId }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    { success: true, requestId: guard.requestId, featureFlag: data },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
