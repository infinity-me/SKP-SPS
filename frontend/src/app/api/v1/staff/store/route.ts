import { NextRequest } from "next/server";
import { z } from "zod";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { asAnyClient, createPhase3AdminClient } from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const CreateProductSchema = z.object({
  sku: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().min(2).max(40).default("stationery"),
  description: z.string().trim().max(600).optional(),
  unitPricePaise: z.number().int().min(0).max(50000000),
  stockQty: z.number().int().min(0).max(100000),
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
    stockQty: z.number().int().min(0).max(100000).optional(),
    status: z.enum(["draft", "published", "archived"]).optional(),
    expectedVersion: z.number().int().optional(),
  }),
  z.object({
    kind: z.literal("order"),
    id: z.string().uuid(),
    action: z.enum(["fulfil", "cancel"]),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const [prodR, ordR, itemsR] = await Promise.all([
    db
      .from("store_products")
      .select("id, sku, name, category, description, unit_price_paise, stock_qty, reserved_qty, status, version, updated_at")
      .eq("school_id", guard.schoolId)
      .order("category", { ascending: true })
      .order("name", { ascending: true })
      .limit(200),
    db
      .from("store_orders")
      .select("id, order_ref, profile_id, status, total_paise, note, created_at, fulfilled_at, cancelled_at")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false })
      .limit(200),
    db
      .from("store_order_items")
      .select("order_id, product_id, qty, unit_price_paise")
      .eq("school_id", guard.schoolId)
      .limit(1000),
  ]);

  if (prodR.error || ordR.error || itemsR.error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Could not load stationery store records.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      products: prodR.data ?? [],
      orders: ordR.data ?? [],
      orderItems: itemsR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const raw = await request.json().catch(() => null);
  const parsed = CreateProductSchema.safeParse(raw);
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Check SKU, name, price, and stock quantity.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data, error } = await db
    .from("store_products")
    .insert({
      school_id: guard.schoolId,
      sku: parsed.data.sku.toUpperCase(),
      name: parsed.data.name,
      category: parsed.data.category,
      description: parsed.data.description || null,
      unit_price_paise: parsed.data.unitPricePaise,
      stock_qty: parsed.data.stockQty,
      reserved_qty: 0,
      status: parsed.data.status,
    })
    .select("*")
    .single();

  if (error) {
    const dup = error.code === "23505";
    return privateJson(
      errorEnvelope({
        code: dup ? "DUPLICATE_SKU" : "CREATE_FAILED",
        message: dup ? "A product with that SKU already exists." : "Could not create store item.",
        requestId: guard.requestId,
      }),
      dup ? 409 : 400,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson({ success: true, requestId: guard.requestId, item: data }, 201, guard.requestId, guard.routeCtx);
}

export async function PATCH(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const raw = await request.json().catch(() => null);
  const parsed = PatchSchema.safeParse(raw);
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid store update payload.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (parsed.data.kind === "order") {
    const admin = createPhase3AdminClient();
    if (!admin) {
      return privateJson(
        errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Server secret key is unavailable for stock operations.", requestId: guard.requestId }),
        503,
        guard.requestId,
        guard.routeCtx
      );
    }
    const rpcName = parsed.data.action === "fulfil" ? "fulfil_store_order" : "cancel_store_order";
    const { data, error } = await admin.rpc(rpcName, {
      p_school_id: guard.schoolId,
      p_order_id: parsed.data.id,
      p_actor_profile_id: guard.identity.profile?.id ?? null,
    });
    if (error) {
      const msg = error.message || "";
      return privateJson(
        errorEnvelope({
          code: msg.includes("NOT_FOUND") ? "NOT_FOUND" : "ORDER_STATE_INVALID",
          message: msg.includes("NOT_FOUND")
            ? "Order not found."
            : parsed.data.action === "fulfil"
              ? "Only reserved orders can be marked fulfilled."
              : "Only reserved orders can be cancelled.",
          requestId: guard.requestId,
        }),
        msg.includes("NOT_FOUND") ? 404 : 409,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson({ success: true, requestId: guard.requestId, order: data }, 200, guard.requestId, guard.routeCtx);
  }

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data: curr } = await db
    .from("store_products")
    .select("id, reserved_qty, version")
    .eq("id", parsed.data.id)
    .eq("school_id", guard.schoolId)
    .maybeSingle();

  if (!curr) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Store item not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }
  if (parsed.data.expectedVersion !== undefined && curr.version !== parsed.data.expectedVersion) {
    return privateJson(
      errorEnvelope({ code: "VERSION_CONFLICT", message: "Someone else updated this item. Refresh and try again.", requestId: guard.requestId }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (parsed.data.stockQty !== undefined && parsed.data.stockQty < Number(curr.reserved_qty ?? 0)) {
    return privateJson(
      errorEnvelope({
        code: "STOCK_BELOW_RESERVED",
        message: `Stock cannot be set below the ${curr.reserved_qty} unit(s) currently reserved by orders.`,
        requestId: guard.requestId,
      }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.category !== undefined) patch.category = parsed.data.category;
  if (parsed.data.description !== undefined) patch.description = parsed.data.description;
  if (parsed.data.unitPricePaise !== undefined) patch.unit_price_paise = parsed.data.unitPricePaise;
  if (parsed.data.stockQty !== undefined) patch.stock_qty = parsed.data.stockQty;
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;

  const { data: updated, error: uErr } = await db
    .from("store_products")
    .update(patch)
    .eq("id", parsed.data.id)
    .eq("school_id", guard.schoolId)
    .select("*")
    .single();

  if (uErr) {
    return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update store item.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
  }
  return privateJson({ success: true, requestId: guard.requestId, item: updated }, 200, guard.requestId, guard.routeCtx);
}
