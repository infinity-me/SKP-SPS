import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, loadStaffLookup, makeDeptRef, mapOpsError, requireOpsStaffApi, writeAuditEvent } from "@/server/operations/db";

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
  const [locsR, supsR, itemsR, assetsR, movesR, custodyR, reqsR, posR, poLinesR, invsR, budgetsR, vouchersR, staff] = await Promise.all([
    admin.from("inventory_locations").select("id, code, name, status").eq("school_id", guard.schoolId).order("name"),
    admin.from("inventory_suppliers").select("id, code, name, contact_phone_masked, gstin_masked, status").eq("school_id", guard.schoolId).order("name"),
    admin.from("inventory_items").select("id, sku, name, item_kind, unit, reorder_level, store_product_id, status").eq("school_id", guard.schoolId).order("name").limit(300),
    admin.from("inventory_assets").select("id, item_id, location_id, asset_tag, serial_no, custodian_profile_id, status").eq("school_id", guard.schoolId).order("asset_tag").limit(300),
    admin.from("stock_movements").select("id, item_id, location_id, movement_type, qty, reference_type, reference_id, reason, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(500),
    admin.from("asset_custody_events").select("id, asset_id, event_type, from_location_id, to_location_id, custodian_profile_id, reason, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(200),
    admin.from("purchase_requisitions").select("id, req_no, budget_id, purpose, estimated_paise, status, requested_by, approved_by, version, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("purchase_orders").select("id, po_no, requisition_id, supplier_id, budget_id, committed_paise, recognised_paise, released_commitment_paise, status, created_by, approved_by, version, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("purchase_order_lines").select("id, po_id, item_id, ordered_qty, accepted_qty, unit_price_paise").eq("school_id", guard.schoolId).limit(300),
    admin.from("vendor_invoices").select("id, supplier_id, po_id, voucher_id, invoice_no, invoice_date, amount_paise, status").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("budgets").select("id, budget_head, label, allocated_paise").eq("school_id", guard.schoolId).order("label").limit(100),
    admin.from("expense_vouchers").select("id, voucher_no, payee_name, amount_paise, expense_date, status").eq("school_id", guard.schoolId).order("expense_date", { ascending: false }).limit(100),
    loadStaffLookup(admin, guard.schoolId),
  ]);

  const itemMap = new Map((itemsR.data ?? []).map((i: { id: string; name: string }) => [i.id, i.name]));
  const locMap = new Map((locsR.data ?? []).map((l: { id: string; name: string }) => [l.id, l.name]));
  const supMap = new Map((supsR.data ?? []).map((s: { id: string; name: string }) => [s.id, s.name]));
  const staffMap = new Map(staff.map((p) => [p.id, p.display_name]));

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
      assets: (assetsR.data ?? []).map((a: { item_id: string; location_id: string | null; custodian_profile_id: string | null }) => ({
        ...a,
        item_name: itemMap.get(a.item_id) || "Item",
        location_name: a.location_id ? locMap.get(a.location_id) || "" : "",
        custodian_name: a.custodian_profile_id ? staffMap.get(a.custodian_profile_id) || "" : "",
      })),
      movements: (movesR.data ?? []).map((m: { item_id: string; location_id: string }) => ({
        ...m,
        item_name: itemMap.get(m.item_id) || "Item",
        location_name: locMap.get(m.location_id) || "",
      })),
      custodyEvents: custodyR.data ?? [],
      requisitions: reqsR.data ?? [],
      purchaseOrders: (posR.data ?? []).map((p: { supplier_id: string }) => ({ ...p, supplier_name: supMap.get(p.supplier_id) || "Supplier" })),
      poLines: (poLinesR.data ?? []).map((pl: { item_id: string }) => ({ ...pl, item_name: itemMap.get(pl.item_id) || "Item" })),
      vendorInvoices: (invsR.data ?? []).map((v: { supplier_id: string }) => ({ ...v, supplier_name: supMap.get(v.supplier_id) || "Supplier" })),
      budgets: budgetsR.data ?? [],
      vouchers: vouchersR.data ?? [],
      staff,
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

  if (action === "create_location") {
    if (!guard.hasPerm("inventory.move") && !guard.hasPerm("purchasing.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Inventory setup permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("inventory_locations").insert({ school_id: guard.schoolId, code: String(body?.code || makeDeptRef("LOC")).trim().toUpperCase(), name: String(body?.name || "").trim(), status: "active" }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, location: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_supplier") {
    if (!guard.hasPerm("purchasing.request") && !guard.hasPerm("purchasing.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Purchasing permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("inventory_suppliers").insert({
      school_id: guard.schoolId,
      code: String(body?.code || makeDeptRef("SUP")).trim().toUpperCase(),
      name: String(body?.name || "").trim(),
      contact_phone_masked: body?.phoneMasked ? String(body.phoneMasked).trim().slice(0, 30) : null,
      gstin_masked: body?.gstinMasked ? String(body.gstinMasked).trim().slice(0, 20) : null,
      status: "active",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, supplier: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_item") {
    if (!guard.hasPerm("inventory.move") && !guard.hasPerm("purchasing.request") && !guard.hasPerm("store.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Inventory permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("inventory_items").insert({
      school_id: guard.schoolId,
      sku: String(body?.sku || makeDeptRef("SKU")).trim().toUpperCase(),
      name: String(body?.name || "").trim(),
      item_kind: ["consumable", "asset", "stationery"].includes(String(body?.itemKind)) ? String(body?.itemKind) : "consumable",
      unit: String(body?.unit || "pcs").trim().slice(0, 20),
      reorder_level: Math.max(0, Math.round(Number(body?.reorderLevel || 0))),
      status: "active",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, item: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_asset") {
    if (!guard.hasPerm("inventory.move")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Asset permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("inventory_assets").insert({
      school_id: guard.schoolId,
      item_id: String(body?.itemId || ""),
      location_id: body?.locationId ? String(body.locationId) : null,
      asset_tag: String(body?.assetTag || makeDeptRef("AST")).trim().toUpperCase(),
      serial_no: body?.serialNo ? String(body.serialNo).trim() : null,
      status: "in_store",
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, asset: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_requisition") {
    if (!guard.hasPerm("purchasing.request")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Purchase request permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("purchase_requisitions").insert({
      school_id: guard.schoolId,
      budget_id: body?.budgetId ? String(body.budgetId) : null,
      req_no: makeDeptRef("REQ"),
      purpose: String(body?.purpose || "").trim().slice(0, 240),
      estimated_paise: Math.max(0, Math.round(Number(body?.estimatedPaise || 0))),
      status: "submitted",
      requested_by: guard.profileId,
    }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    await admin.from("approval_requests").insert({
      school_id: guard.schoolId,
      domain: "purchasing",
      entity_type: "purchase_requisition",
      entity_id: data.id,
      amount_paise: data.estimated_paise,
      title: `Requisition ${data.req_no}: ${data.purpose}`.slice(0, 200),
      requester_profile_id: guard.profileId,
      status: "pending",
    });
    return privateJson({ success: true, requestId: guard.requestId, requisition: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "approve_requisition") {
    if (!guard.hasPerm("purchasing.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Purchase approval permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const reqId = String(body?.requisitionId || "");
    const { data: reqRow } = await admin.from("purchase_requisitions").select("*").eq("id", reqId).eq("school_id", guard.schoolId).maybeSingle();
    if (!reqRow) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Requisition not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (reqRow.requested_by === guard.profileId) return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "A different approver must approve this requisition.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const decision = body?.decision === "rejected" ? "rejected" : "approved";
    const { data, error } = await admin.from("purchase_requisitions").update({ status: decision, approved_by: decision === "approved" ? guard.profileId : null, version: reqRow.version + 1, updated_at: new Date().toISOString() }).eq("id", reqRow.id).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, requisition: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "create_po") {
    if (!guard.hasPerm("purchasing.request") && !guard.hasPerm("purchasing.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Purchasing permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const lines = Array.isArray(body?.lines) ? (body.lines as Array<{ itemId: string; orderedQty: number; unitPricePaise: number }>) : [];
    const committed = lines.reduce((sum, l) => sum + Math.max(0, Math.round(Number(l.orderedQty || 0))) * Math.max(0, Math.round(Number(l.unitPricePaise || 0))), 0) || Math.max(0, Math.round(Number(body?.committedPaise || 0)));
    const { data: po, error: poErr } = await admin.from("purchase_orders").insert({
      school_id: guard.schoolId,
      requisition_id: body?.requisitionId ? String(body.requisitionId) : null,
      budget_id: body?.budgetId ? String(body.budgetId) : null,
      supplier_id: String(body?.supplierId || ""),
      po_no: body?.poNo ? String(body.poNo).trim().toUpperCase() : makeDeptRef("PO"),
      committed_paise: committed,
      status: "draft",
      created_by: guard.profileId,
    }).select("*").single();
    if (poErr) { const m = mapOpsError(poErr); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    if (lines.length > 0) {
      await admin.from("purchase_order_lines").insert(
        lines.map((l) => ({
          school_id: guard.schoolId,
          po_id: po.id,
          item_id: l.itemId,
          ordered_qty: Math.max(1, Math.round(Number(l.orderedQty || 1))),
          accepted_qty: 0,
          unit_price_paise: Math.max(0, Math.round(Number(l.unitPricePaise || 0))),
        }))
      );
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "inventory.po_created", entityType: "purchase_order", entityId: po.id });
    return privateJson({ success: true, requestId: guard.requestId, purchaseOrder: po }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "approve_po") {
    if (!guard.hasPerm("purchasing.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Purchase approval permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const poId = String(body?.poId || "");
    const decision = body?.decision === "cancelled" ? "cancelled" : "open";
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p8_approve_po_atomic", {
      p_school_id: guard.schoolId,
      p_po_id: poId,
      p_actor_id: guard.profileId,
      p_decision: decision,
    });
    if (rpcErr) {
      const m = mapOpsError(rpcErr);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    if (!rpcRes?.ok) {
      const code = String(rpcRes?.code || "APPROVAL_FAILED");
      const status =
        code === "NOT_FOUND" || code === "BUDGET_NOT_FOUND"
          ? 404
          : code === "SELF_APPROVAL_PROHIBITED"
            ? 403
            : code === "BUDGET_EXCEEDED" || code === "INVALID_STATE"
              ? 409
              : 422;
      const msg =
        code === "SELF_APPROVAL_PROHIBITED"
          ? "A different approver must approve this purchase order."
          : code === "BUDGET_EXCEEDED"
            ? "Approving this purchase order would exceed the available budget."
            : code === "NOT_FOUND"
              ? "Purchase order not found."
              : `Purchase order approval rejected (${code}).`;
      return privateJson(errorEnvelope({ code, message: msg, requestId: guard.requestId }), status, guard.requestId, guard.routeCtx);
    }
    await writeAuditEvent(admin, {
      schoolId: guard.schoolId,
      actorProfileId: guard.profileId,
      action: decision === "open" ? "inventory.po_approved" : "inventory.po_cancelled",
      entityType: "purchase_order",
      entityId: poId,
    });
    return privateJson({ success: true, requestId: guard.requestId, purchaseOrder: rpcRes.purchaseOrder }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "release_po_commitment") {
    if (!guard.hasPerm("purchasing.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Purchase approval permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const poId = String(body?.poId || "");
    const amtRaw = body?.amountPaise;
    const amountPaise = amtRaw === undefined || amtRaw === null || amtRaw === "" ? null : Math.round(Number(amtRaw));
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p8_release_po_commitment", {
      p_school_id: guard.schoolId,
      p_po_id: poId,
      p_amount_paise: amountPaise,
      p_actor_id: guard.profileId,
    });
    if (rpcErr) {
      const m = mapOpsError(rpcErr);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    if (!rpcRes?.ok) {
      const code = String(rpcRes?.code || "RELEASE_FAILED");
      const status = code === "NOT_FOUND" ? 404 : code === "NO_OPEN_COMMITMENT" || code === "INVALID_STATE" ? 409 : 422;
      return privateJson(errorEnvelope({ code, message: `Could not release remaining commitment (${code}).`, requestId: guard.requestId }), status, guard.requestId, guard.routeCtx);
    }
    await writeAuditEvent(admin, {
      schoolId: guard.schoolId,
      actorProfileId: guard.profileId,
      action: "inventory.po_commitment_released",
      entityType: "purchase_order",
      entityId: poId,
      details: { releasedPaise: rpcRes.releasedPaise, openCommitmentPaise: rpcRes.openCommitmentPaise },
    });
    return privateJson({ success: true, requestId: guard.requestId, releasedPaise: rpcRes.releasedPaise, openCommitmentPaise: rpcRes.openCommitmentPaise, purchaseOrder: rpcRes.purchaseOrder }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "match_invoice_voucher") {
    if (!guard.hasPerm("purchasing.approve") && !guard.hasPerm("purchasing.receive")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Invoice matching permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const invId = String(body?.invoiceId || "");
    const voucherId = body?.voucherId ? String(body.voucherId) : null;
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p8_match_po_invoice_atomic", {
      p_school_id: guard.schoolId,
      p_invoice_id: invId,
      p_voucher_id: voucherId,
      p_actor_id: guard.profileId,
    });
    if (rpcErr) {
      const m = mapOpsError(rpcErr);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    if (!rpcRes?.ok) {
      const code = String(rpcRes?.code || "MATCH_FAILED");
      const status = code === "NOT_FOUND" || code === "PO_NOT_FOUND" ? 404 : code === "INVALID_STATE" ? 409 : 422;
      return privateJson(errorEnvelope({ code, message: `Invoice match rejected (${code}).`, requestId: guard.requestId }), status, guard.requestId, guard.routeCtx);
    }
    const upd = rpcRes.invoice as { id: string; status: string };
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "inventory.invoice_matched", entityType: "vendor_invoice", entityId: invId, details: { status: upd.status, voucherLinked: Boolean(voucherId) } });
    return privateJson({ success: true, requestId: guard.requestId, invoice: upd, purchaseOrder: rpcRes.purchaseOrder ?? null }, 200, guard.requestId, guard.routeCtx);
  }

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
