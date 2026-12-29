import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, makeDeptRef, mapOpsError, requireOpsStaffApi } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computeStockFromMovements } = opsDomain;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["inventory.read", "inventory.move", "purchasing.request", "purchasing.approve", "purchasing.receive", "store.manage"], {
    allowSetupWhenFlagOff: true,
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "inventory_enabled");
  const [locsR, supsR, itemsR, assetsR, movesR, posR, invsR] = await Promise.all([
    admin.from("inventory_locations").select("id, code, name, status").eq("school_id", guard.schoolId).order("name"),
    admin.from("inventory_suppliers").select("id, code, name, status").eq("school_id", guard.schoolId).order("name"),
    admin.from("inventory_items").select("id, sku, name, item_kind, unit, reorder_level, store_product_id, status").eq("school_id", guard.schoolId).order("name").limit(300),
    admin.from("inventory_assets").select("id, item_id, location_id, asset_tag, serial_no, custodian_profile_id, status").eq("school_id", guard.schoolId).order("asset_tag").limit(300),
    admin.from("stock_movements").select("id, item_id, location_id, movement_type, qty, reference_type, reference_id, reason, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(500),
    admin.from("purchase_orders").select("id, po_no, supplier_id, budget_id, committed_paise, recognised_paise, released_commitment_paise, status, created_by, approved_by, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("vendor_invoices").select("id, supplier_id, po_id, invoice_no, invoice_date, amount_paise, status").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
  ]);

  // Compute exact balances from append-only movement ledger per item!
  const movesByItem = new Map<string, Array<{ movementType: string; qty: number }>>();
  for (const m of movesR.data ?? []) {
    const arr = movesByItem.get(m.item_id) ?? [];
    arr.push({ movementType: m.movement_type, qty: m.qty });
    movesByItem.set(m.item_id, arr);
  }
  const stockBalances = (itemsR.data ?? []).map((it: { id: string; sku: string; name: string; reorder_level: number }) => {
    const calc = computeStockFromMovements(movesByItem.get(it.id) ?? []);
    return { itemId: it.id, sku: it.sku, name: it.name, reorderLevel: it.reorder_level, ...calc, lowStock: calc.available <= it.reorder_level };
  });

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      locations: locsR.data ?? [],
      suppliers: supsR.data ?? [],
      items: itemsR.data ?? [],
      stockBalances,
      assets: assetsR.data ?? [],
      movements: movesR.data ?? [],
      purchaseOrders: posR.data ?? [],
      vendorInvoices: invsR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["inventory.move", "inventory.adjust", "purchasing.request", "purchasing.approve", "purchasing.receive", "store.manage"], {
    featureFlagKey: "inventory_enabled",
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "record_movement") {
    const mvType = String(body?.movementType || "");
    if (mvType === "adjustment" || mvType === "write_off") {
      if (!guard.hasPerm("inventory.adjust")) {
        return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Separate approval permission required for stock adjustments.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
      }
    } else if (!guard.hasPerm("inventory.move") && !guard.hasPerm("store.manage")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Stock movement permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin
      .from("stock_movements")
      .insert({
        school_id: guard.schoolId,
        item_id: String(body?.itemId || ""),
        location_id: String(body?.locationId || ""),
        movement_type: mvType,
        qty: Number(body?.qty || 0),
        reference_type: String(body?.referenceType || "manual"),
        reference_id: String(body?.referenceId || makeDeptRef("MV")),
        reason: body?.reason ? String(body.reason).slice(0, 200) : null,
        recorded_by: guard.profileId,
      })
      .select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, movement: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "receive_goods") {
    if (!guard.hasPerm("purchasing.receive")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Goods receipt permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_receive_goods", {
      p_school_id: guard.schoolId,
      p_po_id: String(body?.poId || ""),
      p_po_line_id: String(body?.poLineId || ""),
      p_location_id: String(body?.locationId || ""),
      p_receipt_no: body?.receiptNo ? String(body.receiptNo) : makeDeptRef("GR"),
      p_received_on: String(body?.receivedOn || new Date().toISOString().slice(0, 10)),
      p_delivered_qty: Number(body?.deliveredQty || 0),
      p_rejected_qty: Number(body?.rejectedQty || 0),
      p_rejection_reason: body?.rejectionReason ? String(body.rejectionReason).slice(0, 200) : null,
      p_actor_id: guard.profileId,
    });
    if (rpcErr || !rpcRes?.ok) {
      const code = rpcRes?.code || "RECEIPT_FAILED";
      return privateJson(errorEnvelope({ code, message: `Goods receipt rejected (${code}).`, requestId: guard.requestId }), code === "OVER_RECEIPT_BLOCKED" || code === "DUPLICATE_RECEIPT_NO" ? 409 : 422, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, receipt: rpcRes }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "record_vendor_invoice") {
    if (!guard.hasPerm("purchasing.receive") && !guard.hasPerm("purchasing.approve")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Invoice matching permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin
      .from("vendor_invoices")
      .insert({
        school_id: guard.schoolId,
        supplier_id: String(body?.supplierId || ""),
        po_id: body?.poId ? String(body.poId) : null,
        invoice_no: String(body?.invoiceNo || "").trim(),
        invoice_date: String(body?.invoiceDate || new Date().toISOString().slice(0, 10)),
        amount_paise: Math.max(0, Math.round(Number(body?.amountPaise || 0))),
        status: "pending_match",
        created_by: guard.profileId,
      })
      .select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code === "DUPLICATE_RECORD" ? "DUPLICATE_VENDOR_INVOICE" : m.code, message: m.code === "DUPLICATE_RECORD" ? "This supplier invoice number has already been entered." : m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, invoice: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "asset_event") {
    if (!guard.hasPerm("inventory.move")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Asset custody permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const assetId = String(body?.assetId || "");
    const eventType = String(body?.eventType || "");
    const statusMap: Record<string, string> = { received: "in_store", transferred: "in_store", issued: "issued", returned: "in_store", sent_repair: "in_repair", repaired: "in_store", retired: "retired", disposed: "disposed", lost: "lost" };
    const nextStatus = statusMap[eventType];
    if (!nextStatus) return privateJson(errorEnvelope({ code: "INVALID_EVENT", message: "Unsupported asset event.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);

    const { error: evErr } = await admin.from("asset_custody_events").insert({
      school_id: guard.schoolId,
      asset_id: assetId,
      event_type: eventType,
      from_location_id: body?.fromLocationId ? String(body.fromLocationId) : null,
      to_location_id: body?.toLocationId ? String(body.toLocationId) : null,
      custodian_profile_id: body?.custodianProfileId ? String(body.custodianProfileId) : null,
      reason: body?.reason ? String(body.reason).slice(0, 200) : null,
      recorded_by: guard.profileId,
    });
    if (evErr) {
      const m = mapOpsError(evErr);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    await admin.from("inventory_assets").update({ status: nextStatus, location_id: body?.toLocationId ? String(body.toLocationId) : undefined, custodian_profile_id: eventType === "returned" ? null : body?.custodianProfileId ? String(body.custodianProfileId) : undefined, updated_at: new Date().toISOString() }).eq("id", assetId).eq("school_id", guard.schoolId);
    return privateJson({ success: true, requestId: guard.requestId, status: nextStatus }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported inventory action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
