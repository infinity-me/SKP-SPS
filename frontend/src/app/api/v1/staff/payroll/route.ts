import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, mapOpsError, requireOpsStaffApi, writeAuditEvent, writeRestrictedAccessLog } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computePayrollItem, formatSafeCsvRow } = opsDomain;

/**
 * P7-D Payroll API (Strictly segregated — ZERO visibility for teachers/principal/admin/CMS!)
 * - `?scope=self` returns ONLY the caller's own released payslips (`payroll.read_self`).
 * - Management endpoints require AAL2 + explicit payroll.prepare / review / approve / release.
 * - Real bank disbursement is NEVER executed (`bank_export_test_only: true`, `bank_settled: false`).
 */
export async function GET(request: NextRequest) {
  const scope = request.nextUrl.searchParams.get("scope");
  if (scope === "self") {
    const guard = await requireOpsStaffApi(request, ["payroll.read_self"], { allowSetupWhenFlagOff: true });
    if (!guard.ok) return guard.response;
    const admin = getOpsAdminClient();
    if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
    const { data: slips } = await admin
      .from("payroll_run_items")
      .select("id, run_id, base_pay_paise, allowance_total_paise, gross_paise, deduction_total_paise, rounding_paise, net_paise, earning_lines, deduction_lines, slip_released, created_at, payroll_runs!inner(period_month, run_kind, revision_no, status, bank_settled)")
      .eq("school_id", guard.schoolId)
      .eq("employee_profile_id", guard.profileId)
      .eq("slip_released", true)
      .order("created_at", { ascending: false })
      .limit(24);
    return privateJson({ success: true, requestId: guard.requestId, slips: slips ?? [] }, 200, guard.requestId, guard.routeCtx);
  }

  const guard = await requireOpsStaffApi(
    request,
    ["payroll.prepare", "payroll.review", "payroll.approve", "payroll.release"],
    { requireAal2: true, allowSetupWhenFlagOff: true }
  );
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "payroll_enabled");
  const format = request.nextUrl.searchParams.get("format");
  const runId = request.nextUrl.searchParams.get("runId");

  if (format === "test_bank_csv" && runId) {
    if (!guard.hasPerm("payroll.release")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Payroll release permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data: run } = await admin.from("payroll_runs").select("*").eq("id", runId).eq("school_id", guard.schoolId).maybeSingle();
    if (!run || !["locked", "released"].includes(run.status)) {
      return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Run must be locked or released before exporting.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    }
    const { data: items } = await admin
      .from("payroll_run_items")
      .select("id, employee_id, net_paise, employees(employee_no, full_name)")
      .eq("run_id", run.id)
      .eq("school_id", guard.schoolId);
    const lines = [
      formatSafeCsvRow(["FORMAT_WARNING", "PERIOD", "EMP_NO", "NAME", "NET_PAISE", "TEST_ACCOUNT_REF", "SETTLEMENT_STATUS"]),
      ...(items ?? []).map((it: { employee_id: string; net_paise: number; employees?: { employee_no?: string; full_name?: string } | Array<{ employee_no?: string; full_name?: string }> }) => {
        const emp = Array.isArray(it.employees) ? it.employees[0] : it.employees;
        return formatSafeCsvRow(["TEST-ONLY-DO-NOT-SUBMIT", run.period_month, emp?.employee_no || "", emp?.full_name || "", it.net_paise, `TEST-${String(it.employee_id).slice(0, 8)}`, "NOT_SETTLED"]);
      }),
    ];
    await writeRestrictedAccessLog(admin, { schoolId: guard.schoolId, domain: "payroll", recordId: run.id, actorProfileId: guard.profileId, action: "download", purpose: "Test-only bank export" });
    return new Response("\uFEFF" + lines.join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="skp-payroll-TEST-ONLY-${run.period_month}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  const [policiesR, runsR, itemsR] = await Promise.all([
    admin.from("payroll_policies").select("id, version_code, attendance_cutoff_day, rounding_unit_paise, status, approved_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }),
    admin.from("payroll_runs").select("id, policy_id, period_month, run_kind, revision_no, status, total_gross_paise, total_deductions_paise, total_net_paise, prepared_by, reviewed_by, approved_by, released_by, bank_export_test_only, bank_settled, version, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
    admin.from("payroll_run_items").select("id, run_id, employee_id, base_pay_paise, allowance_total_paise, gross_paise, deduction_total_paise, net_paise, earning_lines, deduction_lines, slip_released, related_item_id").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(200),
  ]);

  return privateJson(
    { success: true, requestId: guard.requestId, departmentEnabled: enabled, policies: policiesR.data ?? [], runs: runsR.data ?? [], items: itemsR.data ?? [] },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(
    request,
    ["payroll.prepare", "payroll.review", "payroll.approve", "payroll.release"],
    { featureFlagKey: "payroll_enabled", requireAal2: true }
  );
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "create_draft_run") {
    if (!guard.hasPerm("payroll.prepare")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Payroll prepare permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const policyId = String(body?.policyId || "");
    const { data: pol } = await admin.from("payroll_policies").select("*").eq("id", policyId).eq("school_id", guard.schoolId).maybeSingle();
    if (!pol || pol.status !== "approved") {
      return privateJson(errorEnvelope({ code: "PAYROLL_POLICY_UNAPPROVED", message: "Payroll policy must be approved by HR and Accounts first.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const itemsIn = Array.isArray(body?.items) ? (body.items as Array<Record<string, unknown>>) : [];
    const computedItems = [];
    let totalGross = 0;
    let totalDed = 0;
    let totalNet = 0;

    for (const raw of itemsIn) {
      const calc = computePayrollItem({
        policyApproved: true,
        attendanceDecided: raw.attendanceDecided !== false,
        basePayPaise: Number(raw.basePayPaise || 0),
        allowances: Array.isArray(raw.allowances) ? (raw.allowances as Array<{ code: string; label: string; amountPaise: number }>) : [],
        deductions: Array.isArray(raw.deductions) ? (raw.deductions as Array<{ code: string; label: string; amountPaise: number }>) : [],
        roundingUnitPaise: pol.rounding_unit_paise,
        supplementaryPaise: Number(raw.supplementaryPaise || 0),
      });
      if (!calc.ok) {
        return privateJson(errorEnvelope({ code: calc.code, message: calc.error, requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      totalGross += calc.grossPaise;
      totalDed += calc.deductionTotalPaise;
      totalNet += calc.netPaise;
      computedItems.push({ raw, calc });
    }

    const { data: run, error: runErr } = await admin
      .from("payroll_runs")
      .insert({
        school_id: guard.schoolId,
        policy_id: pol.id,
        period_month: String(body?.periodMonth || ""),
        run_kind: ["regular", "supplementary", "reversal"].includes(String(body?.runKind)) ? String(body?.runKind) : "regular",
        revision_no: Number(body?.revisionNo || 1),
        replaces_run_id: body?.replacesRunId ? String(body.replacesRunId) : null,
        attendance_cutoff_date: String(body?.attendanceCutoffDate || new Date().toISOString().slice(0, 10)),
        status: "draft",
        total_gross_paise: totalGross,
        total_deductions_paise: totalDed,
        total_net_paise: totalNet,
        prepared_by: guard.profileId,
        bank_export_test_only: true,
        bank_settled: false,
      })
      .select("*").single();
    if (runErr) {
      const m = mapOpsError(runErr);
      return privateJson(errorEnvelope({ code: m.code === "DUPLICATE_RECORD" ? "DUPLICATE_PAYROLL_RUN" : m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }

    if (computedItems.length > 0) {
      const { error: iErr } = await admin.from("payroll_run_items").insert(
        computedItems.map(({ raw, calc }) => ({
          school_id: guard.schoolId,
          run_id: run.id,
          employee_id: String(raw.employeeId),
          employee_profile_id: raw.employeeProfileId ? String(raw.employeeProfileId) : null,
          base_pay_paise: calc.basePayPaise,
          allowance_total_paise: calc.allowanceTotalPaise,
          gross_paise: calc.grossPaise,
          deduction_total_paise: calc.deductionTotalPaise,
          rounding_paise: calc.roundingPaise,
          net_paise: calc.netPaise,
          earning_lines: calc.earningLines,
          deduction_lines: calc.deductionLines,
          related_item_id: raw.relatedItemId ? String(raw.relatedItemId) : null,
          slip_released: false,
        }))
      );
      if (iErr) {
        const m = mapOpsError(iErr);
        return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
      }
    }

    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "payroll.draft_created", entityType: "payroll_run", entityId: run.id, details: { period: run.period_month, kind: run.run_kind, items: computedItems.length } });
    return privateJson({ success: true, requestId: guard.requestId, run }, 201, guard.requestId, guard.routeCtx);
  }

  if (["review", "approve", "release", "return"].includes(action)) {
    const runId = String(body?.runId || "");
    const { data: run } = await admin.from("payroll_runs").select("*").eq("id", runId).eq("school_id", guard.schoolId).maybeSingle();
    if (!run) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Payroll run not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

    const permMap: Record<string, string> = { review: "payroll.review", approve: "payroll.approve", release: "payroll.release", return: "payroll.review" };
    if (!guard.hasPerm(permMap[action])) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Insufficient payroll permission.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);

    // Strict maker-checker across ALL roles of the same real person (D08)!
    if ((action === "review" || action === "release") && run.prepared_by === guard.profileId) {
      return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "The preparer cannot review or release the same payroll run.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }

    const patch: Record<string, unknown> = { version: run.version + 1, updated_at: new Date().toISOString() };
    if (action === "review") {
      if (run.status !== "draft") return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Only draft runs can be reviewed.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
      patch.status = "reviewed";
      patch.reviewed_by = guard.profileId;
      patch.reviewed_at = new Date().toISOString();
    } else if (action === "approve") {
      if (run.status !== "reviewed") return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Run must be reviewed first.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
      patch.status = "approved";
      patch.approved_by = guard.profileId;
      patch.approved_at = new Date().toISOString();
    } else if (action === "release") {
      if (run.status !== "approved" && run.status !== "locked") return privateJson(errorEnvelope({ code: "INVALID_STATE", message: "Run must be approved before release.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
      patch.status = "released";
      patch.locked_at = run.locked_at || new Date().toISOString();
      patch.released_by = guard.profileId;
      patch.released_at = new Date().toISOString();
    } else {
      patch.status = "returned";
      patch.return_reason = String(body?.reason || "Returned for correction").slice(0, 300);
    }

    const { data: upd, error } = await admin.from("payroll_runs").update(patch).eq("id", run.id).eq("version", run.version).select("*").maybeSingle();
    if (error || !upd) return privateJson(errorEnvelope({ code: "CONFLICT", message: "Run was modified concurrently.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);

    if (action === "release") {
      await admin.from("payroll_run_items").update({ slip_released: true }).eq("run_id", run.id).eq("school_id", guard.schoolId);
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: `payroll.${action}`, entityType: "payroll_run", entityId: run.id });
    return privateJson({ success: true, requestId: guard.requestId, run: upd }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported payroll action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
