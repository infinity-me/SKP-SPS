import { NextRequest } from "next/server";
import { z } from "zod";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const CreateProductSchema = z.object({
  sku: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().min(2).max(40).default("stationery"),
  description: z.string().trim().max(600).optional(),
  unitPricePaise: z.number().int().min(0).max(50000000),
  openingStockQty: z.number().int().min(0).max(100000).default(0),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
});

const PatchSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("product"),
    id: z.string().uuid(),
    name: z.string().trim().min(2).max(140).optional(),
    category: z.string().trim().min(2).max(40).optional(),
    description: z.string().trim().max(600).nullable().optional(),
    unitPricePaise: z.number().int().min(0).max(50000000).optional(),
    status: z.enum(["draft", "published", "archived"]).optional(),
    expectedVersion: z.number().int().optional(),
  }),
  z.object({
    kind: z.literal("stock_adjust"),
    id: z.string().uuid(),
    delta: z.number().int().refine((v) => v !== 0, "Delta cannot be zero."),
    movementType: z.enum(["opening", "receipt", "return_resellable", "write_off", "loss", "disposal", "recovery", "adjustment"]).default("adjustment"),
    locationId: z.string().uuid().optional().nullable(),
    reason: z.string().trim().min(3).max(200),
    expectedVersion: z.number().int().optional(),
  }),
  z.object({
    kind: z.literal("order"),
    id: z.string().uuid(),
    action: z.enum(["fulfil", "cancel"]),
    locationId: z.string().uuid().optional().nullable(),
  }),
  z.object({
    kind: z.literal("order_return"),
    id: z.string().uuid(),
    productId: z.string().uuid(),
    qty: z.number().int().positive(),
    locationId: z.string().uuid().optional().nullable(),
    reason: z.string().trim().min(3).max(200),
  }),
]);

/**
 * R6 / D14: Store & Stationery API.
 * - Replaced legacy `settings.manage`-only raw stock edits with distinct `store.manage` / `inventory.move` / `inventory.adjust` rights!
 * - Direct stock edits MUST go through `kind: "stock_adjust"` -> `p7_store_product_adjust_stock` (ledger + negative guard).
 * - Order fulfil/cancel/return go through `v2` atomic ledger RPCs.
 */
export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["store.manage", "inventory.read", "inventory.move"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const [prodR, ordR, itemsR] = await Promise.all([
    admin
      .from("store_products")
      .select("id, sku, name, category, description, unit_price_paise, stock_qty, reserved_qty, status, version, updated_at")
      .eq("school_id", guard.schoolId)
      .order("category", { ascending: true })
      .order("name", { ascending: true })
      .limit(200),
    admin
      .from("store_orders")
      .select("id, order_ref, profile_id, status, total_paise, note, created_at, fulfilled_at, cancelled_at")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false })
      .limit(200),
    admin
      .from("store_order_items")
      .select("order_id, product_id, qty, unit_price_paise")
      .eq("school_id", guard.schoolId)
      .limit(1000),
  ]);

  if (prodR.error || ordR.error || itemsR.error) {
    return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load stationery store records.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }

  return privateJson(
    { success: true, requestId: guard.requestId, products: prodR.data ?? [], orders: ordR.data ?? [], orderItems: itemsR.data ?? [] },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["store.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // Support legacy `stockQty` field mapped explicitly to `openingStockQty` on creation only.
  const parsed = CreateProductSchema.safeParse({ ...raw, openingStockQty: raw?.openingStockQty ?? raw?.stockQty ?? 0 });
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Check SKU, name, price, and opening stock quantity.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const { data, error } = await admin
    .from("store_products")
    .insert({
      school_id: guard.schoolId,
      sku: parsed.data.sku.toUpperCase(),
      name: parsed.data.name,
      category: parsed.data.category,
      description: parsed.data.description || null,
      unit_price_paise: parsed.data.unitPricePaise,
      stock_qty: 0,
      reserved_qty: 0,
      status: parsed.data.status,
    })
    .select("*")
    .single();

  if (error || !data) {
    const dup = error?.code === "23505";
    return privateJson(
      errorEnvelope({ code: dup ? "DUPLICATE_SKU" : "CREATE_FAILED", message: dup ? "A product with that SKU already exists." : "Could not create store item.", requestId: guard.requestId }),
      dup ? 409 : 400,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (parsed.data.openingStockQty > 0) {
    await admin.rpc("p7_store_product_adjust_stock", {
      p_school_id: guard.schoolId,
      p_product_id: data.id,
      p_delta: parsed.data.openingStockQty,
      p_expected_version: data.version,
      p_movement_type: "opening",
      p_location_id: null,
      p_reason: "Opening store catalog balance",
      p_actor_id: guard.identity.profile?.id ?? null,
    });
  }

  const { data: fresh } = await admin.from("store_products").select("*").eq("id", data.id).single();
  return privateJson({ success: true, requestId: guard.requestId, item: fresh ?? data }, 201, guard.requestId, guard.routeCtx);
}

export async function PATCH(request: NextRequest) {
  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (raw && raw.kind === "product" && "stockQty" in raw) {
    const auth = await requireAdminApi(request, ["store.manage", "inventory.move"], { requireAal2: true });
    if (!auth.ok) return auth.response;
    return privateJson(
      errorEnvelope({
        code: "DIRECT_STOCK_EDIT_REMOVED",
        message: "Direct stock quantity edits are disabled. Use an auditable stock movement (kind: stock_adjust).",
        requestId: auth.requestId,
      }),
      422,
      auth.requestId,
      auth.routeCtx
    );
  }

  const parsed = PatchSchema.safeParse(raw);
  if (!parsed.success) {
    const auth = await requireAdminApi(request, ["store.manage", "inventory.move"], { requireAal2: false });
    if (!auth.ok) return auth.response;
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid store update payload.", requestId: auth.requestId }), 422, auth.requestId, auth.routeCtx);
  }

  const needAdjust = parsed.data.kind === "stock_adjust" && ["adjustment", "write_off"].includes(parsed.data.movementType);
  const reqPerms = needAdjust ? ["inventory.adjust"] : ["store.manage", "inventory.move"];
  const guard = await requireAdminApi(request, reqPerms, { requireAal2: true });
  if (!guard.ok) return guard.response;

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Server secret key is unavailable for stock operations.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  if (parsed.data.kind === "stock_adjust") {
    const { data: res, error } = await admin.rpc("p7_store_product_adjust_stock", {
      p_school_id: guard.schoolId,
      p_product_id: parsed.data.id,
      p_delta: parsed.data.delta,
      p_expected_version: parsed.data.expectedVersion ?? null,
      p_movement_type: parsed.data.movementType,
      p_location_id: parsed.data.locationId ?? null,
      p_reason: parsed.data.reason,
      p_actor_id: guard.identity.profile?.id ?? null,
    });
    if (error || !res?.ok) {
      const code = String(res?.code || "STOCK_ADJUST_FAILED");
      return privateJson(errorEnvelope({ code, message: `Stock adjustment rejected (${code}).`, requestId: guard.requestId }), code === "PRODUCT_NOT_FOUND" ? 404 : 409, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, adjustment: res }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.kind === "order") {
    const rpcName = parsed.data.action === "fulfil" ? "p7_store_order_fulfil_v2" : "p7_store_order_cancel_v2";
    const { data, error } = await admin.rpc(rpcName, {
      p_school_id: guard.schoolId,
      p_order_id: parsed.data.id,
      p_actor_id: guard.identity.profile?.id ?? null,
      p_location_id: parsed.data.locationId ?? null,
    });
    if (error) {
      const msg = error.message || "";
      return privateJson(
        errorEnvelope({
          code: msg.includes("NOT_FOUND") ? "NOT_FOUND" : "ORDER_STATE_INVALID",
          message: msg.includes("NOT_FOUND") ? "Order not found." : "Order cannot transition in its current state.",
          requestId: guard.requestId,
        }),
        msg.includes("NOT_FOUND") ? 404 : 409,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson({ success: true, requestId: guard.requestId, order: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.kind === "order_return") {
    const { data, error } = await admin.rpc("p7_store_order_return_v2", {
      p_school_id: guard.schoolId,
      p_order_id: parsed.data.id,
      p_product_id: parsed.data.productId,
      p_location_id: parsed.data.locationId ?? null,
      p_qty: parsed.data.qty,
      p_actor_id: guard.identity.profile?.id ?? null,
      p_reason: parsed.data.reason,
    });
    if (error || !data?.ok) {
      return privateJson(errorEnvelope({ code: "RETURN_FAILED", message: "Could not record resellable return.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, returned: data }, 200, guard.requestId, guard.routeCtx);
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.category !== undefined) patch.category = parsed.data.category;
  if (parsed.data.description !== undefined) patch.description = parsed.data.description;
  if (parsed.data.unitPricePaise !== undefined) patch.unit_price_paise = parsed.data.unitPricePaise;
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;

  let q = admin.from("store_products").update(patch).eq("id", parsed.data.id).eq("school_id", guard.schoolId);
  if (parsed.data.expectedVersion !== undefined) q = q.eq("version", parsed.data.expectedVersion);
  const { data: updated, error: uErr } = await q.select("*").maybeSingle();
  if (uErr || !updated) {
    return privateJson(errorEnvelope({ code: uErr ? "UPDATE_FAILED" : "VERSION_CONFLICT", message: uErr ? "Could not update store item." : "Someone else updated this item. Refresh and try again.", requestId: guard.requestId }), uErr ? 400 : 409, guard.requestId, guard.routeCtx);
  }
  return privateJson({ success: true, requestId: guard.requestId, item: updated }, 200, guard.requestId, guard.routeCtx);
}
