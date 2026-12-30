import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, loadStaffLookup, loadStudentLookup, mapOpsError, requireOpsStaffApi, writeAuditEvent } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { normalizeIdentifierPreserveZeros } = opsDomain;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["library.read", "library.circulate", "library.catalog"], {
    allowSetupWhenFlagOff: true,
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "library_enabled");
  const lookupRaw = request.nextUrl.searchParams.get("lookupBarcode");
  if (lookupRaw !== null) {
    const code = normalizeIdentifierPreserveZeros(lookupRaw);
    if (!code) {
      return privateJson(errorEnvelope({ code: "INVALID_BARCODE", message: "Enter a barcode or accession number.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const { data: copyRow } = await admin
      .from("library_copies")
      .select("id, title_id, accession_no, barcode, shelf_location, replacement_cost_paise, condition, availability, library_titles(title, authors, isbn)")
      .eq("school_id", guard.schoolId)
      .or(`barcode.eq.${code},accession_no.eq.${code}`)
      .maybeSingle();
    if (!copyRow) {
      return privateJson(errorEnvelope({ code: "COPY_NOT_FOUND", message: `No library copy found for code ${code}.`, requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }
    const { data: activeLoan } = await admin
      .from("library_loans")
      .select("id, copy_id, borrower_profile_id, borrower_student_id, issued_on, due_on, renewal_count, status")
      .eq("school_id", guard.schoolId)
      .eq("copy_id", copyRow.id)
      .in("status", ["issued", "overdue", "lost"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return privateJson({ success: true, requestId: guard.requestId, departmentEnabled: enabled, code, lookupCopy: copyRow, activeLoan: activeLoan ?? null }, 200, guard.requestId, guard.routeCtx);
  }
  const [titlesR, copiesR, loansR, holdsR, stocktakesR, stocktakeLinesR, students, staff] = await Promise.all([
    admin.from("library_titles").select("id, title, authors, edition, isbn, language, category, status").eq("school_id", guard.schoolId).order("title").limit(200),
    admin.from("library_copies").select("id, title_id, accession_no, barcode, shelf_location, replacement_cost_paise, condition, availability").eq("school_id", guard.schoolId).order("accession_no").limit(500),
    admin.from("library_loans").select("id, copy_id, borrower_profile_id, borrower_student_id, issued_on, due_on, returned_at, renewal_count, status, charge_intent_id").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(200),
    admin.from("library_holds").select("id, title_id, requester_profile_id, queue_position, status, expires_on").eq("school_id", guard.schoolId).in("status", ["waiting", "ready"]).order("queue_position").limit(100),
    admin.from("library_stocktakes").select("id, label, status, created_at, completed_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(20),
    admin.from("library_stocktake_lines").select("id, stocktake_id, copy_id, observed_status, note, scanned_at").eq("school_id", guard.schoolId).order("scanned_at", { ascending: false }).limit(500),
    loadStudentLookup(admin, guard.schoolId),
    loadStaffLookup(admin, guard.schoolId),
  ]);

  const titleMap = new Map((titlesR.data ?? []).map((t: { id: string; title: string }) => [t.id, t.title]));
  const copyMap = new Map((copiesR.data ?? []).map((c: { id: string; accession_no: string; title_id: string }) => [c.id, c]));
  const stuMap = new Map(students.map((s) => [s.id, s.full_name]));
  const staffMap = new Map(staff.map((p) => [p.id, p.display_name]));

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      titles: titlesR.data ?? [],
      copies: (copiesR.data ?? []).map((c: { title_id: string }) => ({ ...c, title_name: titleMap.get(c.title_id) || "Title" })),
      loans: (loansR.data ?? []).map((l: { copy_id: string; borrower_student_id: string | null; borrower_profile_id: string }) => {
        const cp = copyMap.get(l.copy_id);
        return {
          ...l,
          accession_no: cp?.accession_no || "",
          title_name: cp ? titleMap.get(cp.title_id) || "Book" : "Book",
          borrower_name: (l.borrower_student_id && stuMap.get(l.borrower_student_id)) || staffMap.get(l.borrower_profile_id) || "Reader",
        };
      }),
      holds: (holdsR.data ?? []).map((h: { title_id: string; requester_profile_id: string }) => ({
        ...h,
        title_name: titleMap.get(h.title_id) || "Title",
        requester_name: staffMap.get(h.requester_profile_id) || "Reader",
      })),
      stocktakes: stocktakesR.data ?? [],
      stocktakeLines: stocktakeLinesR.data ?? [],
      students,
      staff,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(request, ["library.circulate", "library.catalog"], {
    featureFlagKey: "library_enabled",
  });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "add_title") {
    if (!guard.hasPerm("library.catalog")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Catalogue permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin
      .from("library_titles")
      .insert({
        school_id: guard.schoolId,
        title: String(body?.title || "").trim(),
        authors: String(body?.authors || "Unknown").trim(),
        edition: body?.edition ? String(body.edition).trim() : null,
        isbn: body?.isbn ? String(body.isbn).trim() : null,
        language: body?.language === "hi" ? "hi" : "en",
        category: body?.category ? String(body.category).trim() : null,
      })
      .select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, title: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "add_copy") {
    if (!guard.hasPerm("library.catalog")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Catalogue permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const accNo = normalizeIdentifierPreserveZeros(body?.accessionNo);
    const barcode = normalizeIdentifierPreserveZeros(body?.barcode);
    if (!accNo || !barcode || !body?.titleId) {
      return privateJson(errorEnvelope({ code: "INVALID_INPUT", message: "Title, accession number, and barcode are required.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin
      .from("library_copies")
      .insert({
        school_id: guard.schoolId,
        title_id: String(body.titleId),
        accession_no: accNo,
        barcode,
        shelf_location: body?.shelfLocation ? String(body.shelfLocation).trim() : null,
        replacement_cost_paise: Math.max(0, Math.round(Number(body?.replacementCostPaise || 0))),
      })
      .select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, copy: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "issue") {
    if (!guard.hasPerm("library.circulate")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Circulation permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const today = new Date().toISOString().slice(0, 10);
    const due = body?.dueOn ? String(body.dueOn) : new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
    const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_issue_library_copy", {
      p_school_id: guard.schoolId,
      p_copy_id: String(body?.copyId || ""),
      p_borrower_profile_id: String(body?.borrowerProfileId || ""),
      p_borrower_student_id: body?.borrowerStudentId ? String(body.borrowerStudentId) : null,
      p_issued_on: today,
      p_due_on: due,
      p_issued_by: guard.profileId,
      p_max_active_loans: Number(body?.maxActiveLoans || 5),
    });
    if (rpcErr || !rpcRes?.ok) {
      const code = rpcRes?.code || "ISSUE_FAILED";
      const status = code === "COPY_ALREADY_ISSUED" || code === "COPY_NOT_AVAILABLE" || code === "RESERVED_FOR_ANOTHER_BORROWER" ? 409 : 422;
      return privateJson(errorEnvelope({ code, message: `Could not issue copy (${code}).`, requestId: guard.requestId }), status, guard.requestId, guard.routeCtx);
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "library.issued", entityType: "library_loan", entityId: String(rpcRes.loan_id) });
    return privateJson({ success: true, requestId: guard.requestId, loan: rpcRes }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "return" || action === "renew" || action === "mark_lost" || action === "recover") {
    if (!guard.hasPerm("library.circulate")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Circulation permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const loanId = String(body?.loanId || "");
    const { data: loan } = await admin.from("library_loans").select("*, library_copies(title_id, replacement_cost_paise)").eq("id", loanId).eq("school_id", guard.schoolId).maybeSingle();
    if (!loan) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Loan not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

    if (action === "return") {
      if (loan.returned_at) return privateJson({ success: true, idempotent: true, requestId: guard.requestId, loan }, 200, guard.requestId, guard.routeCtx);
      const copyInfo = Array.isArray(loan.library_copies) ? loan.library_copies[0] : loan.library_copies;
      const { data: nextHold } = await admin.from("library_holds").select("id").eq("school_id", guard.schoolId).eq("title_id", copyInfo?.title_id).eq("status", "waiting").order("queue_position").limit(1).maybeSingle();
      await admin.from("library_loans").update({ status: "returned", returned_at: new Date().toISOString(), returned_by: guard.profileId, version: loan.version + 1 }).eq("id", loan.id);
      await admin.from("library_copies").update({ availability: nextHold ? "held" : "available", updated_at: new Date().toISOString() }).eq("id", loan.copy_id);
      if (nextHold) await admin.from("library_holds").update({ status: "ready", copy_id: loan.copy_id }).eq("id", nextHold.id);
      return privateJson({ success: true, requestId: guard.requestId, returned: true, nextHoldReady: Boolean(nextHold) }, 200, guard.requestId, guard.routeCtx);
    }

    if (action === "renew") {
      const copyInfo = Array.isArray(loan.library_copies) ? loan.library_copies[0] : loan.library_copies;
      const { data: waitingHold } = await admin.from("library_holds").select("id").eq("school_id", guard.schoolId).eq("title_id", copyInfo?.title_id).in("status", ["waiting", "ready"]).limit(1).maybeSingle();
      if (waitingHold) {
        return privateJson(errorEnvelope({ code: "HOLD_WAITING", message: "Cannot renew because another reader is waiting for this title.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
      }
      const nextDue = body?.dueOn ? String(body.dueOn) : new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
      await admin.from("library_loans").update({ due_on: nextDue, renewal_count: loan.renewal_count + 1, version: loan.version + 1 }).eq("id", loan.id);
      return privateJson({ success: true, requestId: guard.requestId, dueOn: nextDue }, 200, guard.requestId, guard.routeCtx);
    }

    if (action === "mark_lost") {
      const copyInfo = Array.isArray(loan.library_copies) ? loan.library_copies[0] : loan.library_copies;
      const amount = Math.max(100, Number(body?.chargeAmountPaise || copyInfo?.replacement_cost_paise || 0));
      let intentId = loan.charge_intent_id;
      if (!intentId && loan.borrower_student_id && amount > 0) {
        const { data: intent } = await admin
          .from("finance_charge_intents")
          .upsert(
            {
              school_id: guard.schoolId,
              student_id: loan.borrower_student_id,
              source_type: "library_lost",
              source_id: loan.id,
              occurrence_key: "original",
              fee_head: "library_replacement",
              amount_paise: amount,
              description: "Lost library book replacement proposal",
              status: "proposed",
              proposed_by: guard.profileId,
            },
            { onConflict: "school_id,source_type,source_id,occurrence_key" }
          )
          .select("id")
          .single();
        intentId = intent?.id ?? null;
      }
      await admin.from("library_loans").update({ status: "lost", charge_intent_id: intentId, version: loan.version + 1 }).eq("id", loan.id);
      await admin.from("library_copies").update({ availability: "lost", condition: "lost" }).eq("id", loan.copy_id);
      return privateJson({ success: true, requestId: guard.requestId, status: "lost", chargeIntentId: intentId }, 200, guard.requestId, guard.routeCtx);
    }

    // Recover lost copy without deleting ledger history!
    await admin.from("library_loans").update({ status: "recovered", returned_at: new Date().toISOString(), returned_by: guard.profileId, version: loan.version + 1 }).eq("id", loan.id);
    await admin.from("library_copies").update({ availability: "available", condition: "good" }).eq("id", loan.copy_id);
    return privateJson({ success: true, requestId: guard.requestId, status: "recovered" }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "place_hold") {
    const { count } = await admin.from("library_holds").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("title_id", String(body?.titleId || "")).in("status", ["waiting", "ready"]);
    const { data, error } = await admin
      .from("library_holds")
      .insert({
        school_id: guard.schoolId,
        title_id: String(body?.titleId || ""),
        requester_profile_id: String(body?.requesterProfileId || guard.profileId),
        requester_student_id: body?.requesterStudentId ? String(body.requesterStudentId) : null,
        queue_position: (count ?? 0) + 1,
        status: "waiting",
      })
      .select("*").single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, hold: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_stocktake") {
    if (!guard.hasPerm("library.catalog")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Catalogue permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const label = String(body?.label || "").trim();
    if (!label) return privateJson(errorEnvelope({ code: "INVALID_INPUT", message: "Stocktake label is required.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("library_stocktakes").insert({ school_id: guard.schoolId, label: label.slice(0, 120), status: "open", started_by: guard.profileId }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, stocktake: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "scan_stocktake") {
    if (!guard.hasPerm("library.catalog") && !guard.hasPerm("library.circulate")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Library permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const stocktakeId = String(body?.stocktakeId || "");
    const barcodeOrAcc = normalizeIdentifierPreserveZeros(body?.code);
    let copyId = body?.copyId ? String(body.copyId) : "";
    if (!copyId && barcodeOrAcc) {
      const { data: found } = await admin.from("library_copies").select("id").eq("school_id", guard.schoolId).or(`barcode.eq.${barcodeOrAcc},accession_no.eq.${barcodeOrAcc}`).maybeSingle();
      copyId = found?.id ?? "";
    }
    if (!stocktakeId || !copyId) return privateJson(errorEnvelope({ code: "COPY_NOT_FOUND", message: "Copy barcode or accession number not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const obs = ["found", "missing", "damaged"].includes(String(body?.observedStatus)) ? String(body?.observedStatus) : "found";
    const { data, error } = await admin
      .from("library_stocktake_lines")
      .upsert(
        { school_id: guard.schoolId, stocktake_id: stocktakeId, copy_id: copyId, observed_status: obs, note: body?.note ? String(body.note).slice(0, 200) : null, scanned_at: new Date().toISOString() },
        { onConflict: "stocktake_id,copy_id" }
      )
      .select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, line: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "complete_stocktake") {
    if (!guard.hasPerm("library.catalog")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Catalogue permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const stocktakeId = String(body?.stocktakeId || "");
    const { data, error } = await admin.from("library_stocktakes").update({ status: "completed", completed_by: guard.profileId, completed_at: new Date().toISOString() }).eq("id", stocktakeId).eq("school_id", guard.schoolId).eq("status", "open").select("*").maybeSingle();
    if (error || !data) return privateJson(errorEnvelope({ code: "CONFLICT", message: "Stocktake is already completed or not found.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, stocktake: data }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported library action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
