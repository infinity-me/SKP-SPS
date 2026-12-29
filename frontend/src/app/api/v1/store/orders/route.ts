import { NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { resolveServerIdentity } from "@/lib/auth/identity";
import {
  asAnyClient,
  createPhase3AdminClient,
  makeReferenceCode,
  resolvePrimarySchoolId,
  safeJsonResponse,
  verifySameOriginCsrf,
} from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

const ReserveSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(80),
  note: z.string().trim().max(300).optional(),
  items: z.array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(1).max(20) })).min(1).max(20),
});

export async function GET(request: NextRequest) {
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return safeJsonResponse({ success: false, message: "Service unavailable." }, 503);
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return safeJsonResponse({ success: false, code: "AUTH_REQUIRED", message: "Please sign in to view orders." }, 401);
  }

  const db = asAnyClient(routeCtx.supabase);
  const { data, error } = await db
    .from("store_orders")
    .select("id, order_ref, status, total_paise, note, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return safeJsonResponse({ success: false, message: "Could not load orders." }, 500);
  return safeJsonResponse({ success: true, orders: data ?? [] });
}

export async function POST(request: NextRequest) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) return safeJsonResponse({ success: false, code: "CSRF_REJECTED", message: "Request rejected for security reasons." }, 403);

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return safeJsonResponse({ success: false, message: "Service unavailable." }, 503);
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return safeJsonResponse({ success: false, code: "AUTH_REQUIRED", message: "Please sign in to reserve stationery items." }, 401);
  }

  const raw = await request.json().catch(() => null);
  const parsed = ReserveSchema.safeParse(raw);
  if (!parsed.success) {
    return safeJsonResponse({ success: false, code: "VALIDATION_FAILED", message: "Select at least one valid item and quantity." }, 422);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return safeJsonResponse({ success: false, message: "Store reservation unavailable." }, 503);
  const schoolId = identity.memberships[0]?.schoolId || (await resolvePrimarySchoolId(admin));
  if (!schoolId) return safeJsonResponse({ success: false, message: "School configuration unavailable." }, 503);

  const { data, error } = await admin.rpc("p7_store_order_reserve_v2", {
    p_school_id: schoolId,
    p_profile_id: identity.profile.id,
    p_order_ref: makeReferenceCode("ORD"),
    p_idempotency_key: parsed.data.idempotencyKey,
    p_note: parsed.data.note ?? null,
    p_items: parsed.data.items,
    p_location_id: null,
  });

  if (error) {
    const oos = error.message?.includes("OUT_OF_STOCK");
    return safeJsonResponse(
      { success: false, code: oos ? "OUT_OF_STOCK" : "RESERVE_FAILED", message: oos ? "Requested quantity is no longer in stock." : "Could not place reservation right now." },
      409
    );
  }

  return safeJsonResponse({ success: true, order: data, note: "Reserved separately from tuition. Pay at the school stationery counter on pickup." }, 201);
}

export async function PATCH(request: NextRequest) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) return safeJsonResponse({ success: false, code: "CSRF_REJECTED", message: "Request rejected for security reasons." }, 403);

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) return safeJsonResponse({ success: false, message: "Service unavailable." }, 503);
  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok || !identity.profile) {
    return safeJsonResponse({ success: false, code: "AUTH_REQUIRED", message: "Please sign in first." }, 401);
  }

  const body = (await request.json().catch(() => null)) as { orderId?: string } | null;
  if (!body?.orderId) return safeJsonResponse({ success: false, message: "Order ID required." }, 422);

  const admin = createPhase3AdminClient();
  if (!admin) return safeJsonResponse({ success: false, message: "Store service unavailable." }, 503);
  const schoolId = identity.memberships[0]?.schoolId || (await resolvePrimarySchoolId(admin));
  const { data: ord } = await admin.from("store_orders").select("id, profile_id").eq("id", body.orderId).eq("school_id", schoolId).maybeSingle();
  const canManage = identity.memberships.some(
    (m) =>
      m.schoolId === schoolId &&
      (m.permissionCodes.includes("store.manage") || m.permissionCodes.includes("inventory.move"))
  );
  if (!ord || (ord.profile_id !== identity.profile.id && !canManage)) {
    return safeJsonResponse({ success: false, message: "Order not found." }, 404);
  }

  const { data, error } = await admin.rpc("p7_store_order_cancel_v2", {
    p_school_id: schoolId,
    p_order_id: body.orderId,
    p_actor_id: identity.profile.id,
    p_location_id: null,
  });
  if (error) return safeJsonResponse({ success: false, message: "Could not cancel order." }, 409);
  return safeJsonResponse({ success: true, order: data });
}
