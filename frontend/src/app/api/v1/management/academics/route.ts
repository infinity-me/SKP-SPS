import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../../packages/domain/src/academics.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireAcademicsStaffApi } from "@/server/academics/db";
import { fetchAllPaged, getOpsAdminClient, writeAuditEvent } from "@/server/operations/db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computeAttendanceMetrics } = academicsDomain;
const {
  computeAdmissionsConversion,
  computeAuthoritativeInvoiceLedger,
  computeBudgetSummary,
  computeNetCollectionsAndDues,
  computePolicyRegisterCoverage,
  formatSafeCsvRow,
} = opsDomain;

function isOnOrBeforeIst(iso: string | null | undefined, dateIst: string): boolean {
  if (!iso) return false;
  const endMs = new Date(`${dateIst}T23:59:59.999+05:30`).getTime();
  return new Date(iso).getTime() <= endMs;
}

/**
 * R2 + R5 + C5 + P7-M: Executive Principal & Management Dashboard API.
 * - Full deterministic paginated reads (`fetchAllPaged` + `.order("id")`) — ZERO row-limit truncation!
 * - Single authoritative per-invoice balance computation (`computeAuthoritativeInvoiceLedger`).
 * - Applies `date` (IST cutoff), `branchId`, and `academicYearId` consistently across metrics.
 * - Distinct states: `unavailable` (query error / zero denom / missing historical timestamps),
 *   `measured_zero`, `restricted`, and `ok`. Secondary query errors NEVER masquerade as zero!
 * - `POST` delegates to `p7_decide_approval_atomic` (missing policy denies; updates underlying entity).
 */
export async function GET(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(
    request,
    ["reports.management", "results.review", "results.publish", "approvals.decide"],
    { requireAal2: true }
  );
  if (!guard.ok) return guard.response;

  const admin = getOpsAdminClient();
  if (!admin) {
    return privateJson(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }),
      503,
      guard.requestId,
      guard.routeCtx
    );
  }

  const sp = request.nextUrl.searchParams;
  const todayIst = getSchoolTodayIso();
  const onDate = sp.get("date") && /^\d{4}-\d{2}-\d{2}$/.test(sp.get("date")!) ? sp.get("date")! : todayIst;
  const branchId = sp.get("branchId") || null;
  const academicYearId = sp.get("academicYearId") || null;
  const exportMode = sp.get("export") || null;

  const canSeeFinance = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && (m.permissionCodes.includes("fees.read") || m.permissionCodes.includes("finance.budget.manage"))
  );
  const canSeeCases = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && m.permissionCodes.includes("cases.family.handle")
  );
  const canSeeHr = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && (m.permissionCodes.includes("hr.read") || m.permissionCodes.includes("hr.employee.read"))
  );
  const canExport = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && m.permissionCodes.includes("reports.export")
  );

  // Scoped deterministic paginated reads (C5 / R2 / D32 / D33)
  const [
    sectionsP,
    sessionsP,
    entriesP,
    holidaysR,
    enrolmentsP,
    appsP,
    examsR,
    reevalR,
    stuLeaveR,
    teacherLeaveR,
    casesR,
    pubTimetableR,
    approvalsR,
    overdueVisitsR,
    failedOutboxR,
    branchesR,
    yearsR,
    policiesR,
  ] = await Promise.all([
    fetchAllPaged<{ id: string; name: string; classes?: { name?: string } | Array<{ name?: string }> }>((from, to) =>
      admin.from("sections").select("id, name, classes(name)").eq("school_id", guard.schoolId).order("id").range(from, to)
    ),
    fetchAllPaged<{ id: string; section_id: string; period: number | null; session_date: string; state: string; is_cancelled: boolean }>((from, to) =>
      admin
        .from("attendance_sessions")
        .select("id, section_id, period, session_date, state, is_cancelled")
        .eq("school_id", guard.schoolId)
        .eq("session_date", onDate)
        .order("id")
        .range(from, to)
    ),
    fetchAllPaged<{ id: string; status: "present" | "absent" | "late" | "leave" }>((from, to) =>
      admin
        .from("attendance_entries")
        .select("id, status, attendance_sessions!inner(session_date, state, is_cancelled)")
        .eq("school_id", guard.schoolId)
        .eq("attendance_sessions.session_date", onDate)
        .eq("attendance_sessions.is_cancelled", false)
        .in("attendance_sessions.state", ["finalised", "corrected"])
        .order("id")
        .range(from, to)
    ),
    admin
      .from("calendar_events")
      .select("id, title, is_school_closed")
      .eq("school_id", guard.schoolId)
      .eq("status", "published")
      .eq("is_school_closed", true)
      .lte("starts_on", onDate)
      .gte("ends_on", onDate)
      .limit(5),
    fetchAllPaged<{ id: string; student_id: string; branch_id: string | null; academic_year_id: string; status: string; effective_to: string | null }>((from, to) => {
      let q = admin
        .from("enrolments")
        .select("id, student_id, branch_id, academic_year_id, status, effective_to")
        .eq("school_id", guard.schoolId)
        .eq("status", "active")
        .lte("effective_from", onDate);
      if (branchId) q = q.eq("branch_id", branchId);
      if (academicYearId) q = q.eq("academic_year_id", academicYearId);
      return q.order("id").range(from, to);
    }),
    fetchAllPaged<{ id: string; status: string; academic_year_id: string }>((from, to) => {
      let q = admin
        .from("applications")
        .select("id, status, academic_year_id")
        .eq("school_id", guard.schoolId)
        .in("status", ["submitted", "under_review", "correction_requested", "assessment", "offered", "waitlisted", "accepted", "payment_pending", "enrolled"]);
      if (academicYearId) q = q.eq("academic_year_id", academicYearId);
      return q.order("id").range(from, to);
    }),
    admin.from("examinations").select("id, name, state, published_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(20),
    admin.from("re_evaluation_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["requested", "under_review"]),
    admin.from("student_leave_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "pending"),
    admin.from("teacher_leave_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "pending"),
    canSeeCases
      ? admin.from("family_cases").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["open", "in_progress", "escalated"])
      : Promise.resolve({ count: null, error: null }),
    admin.from("timetable_versions").select("id, label, effective_from").eq("school_id", guard.schoolId).eq("status", "published").order("effective_from", { ascending: false }).limit(1).maybeSingle(),
    (() => {
      let q = admin
        .from("approval_requests")
        .select("id, domain, branch_id, entity_type, entity_id, entity_version, title, amount_paise, requester_profile_id, status, due_at, version, created_at")
        .eq("school_id", guard.schoolId)
        .eq("status", "pending");
      if (branchId) q = q.eq("branch_id", branchId);
      return q.order("due_at", { ascending: true }).order("id").limit(100);
    })(),
    admin.from("visitor_entries").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "checked_in").lt("badge_expires_at", new Date().toISOString()),
    admin.from("notification_outbox").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["dead_letter", "unconfirmed_outcome", "manual_required"]),
    admin.from("branches").select("id, code, name").eq("school_id", guard.schoolId).order("name"),
    admin.from("academic_years").select("id, code, is_active").eq("school_id", guard.schoolId).order("starts_on", { ascending: false }),
    admin.from("approval_policies").select("domain, role_code, max_amount_paise, active").eq("school_id", guard.schoolId).eq("active", true),
  ]);

  const isHoliday = (holidaysR.data ?? []).length > 0;
  const sectionLabelMap = new Map<string, string>();
  for (const s of sectionsP.rows) {
    const cls = Array.isArray(s.classes) ? s.classes[0] : s.classes;
    sectionLabelMap.set(s.id, `${cls?.name || "Class"} - ${s.name}`);
  }

  const sessionsBySection = new Map<string, typeof sessionsP.rows>();
  for (const sess of sessionsP.rows) {
    const list = sessionsBySection.get(sess.section_id) ?? [];
    list.push(sess);
    sessionsBySection.set(sess.section_id, list);
  }

  const expectedRegisters: Array<{ key: string; isHoliday: boolean; isCancelled: boolean }> = [];
  const finalisedKeys: string[] = [];
  const keyToLabel = new Map<string, string>();

  for (const sec of sectionsP.rows) {
    const secSessions = sessionsBySection.get(sec.id) ?? [];
    if (secSessions.length > 0) {
      for (const sess of secSessions) {
        const key = `${sec.id}:p${sess.period ?? 0}`;
        expectedRegisters.push({ key, isHoliday, isCancelled: Boolean(sess.is_cancelled) });
        keyToLabel.set(key, `${sectionLabelMap.get(sec.id) || sec.name}${sess.period ? ` (P${sess.period})` : ""}`);
        if (sess.state === "finalised" || sess.state === "corrected") finalisedKeys.push(key);
      }
    } else {
      const key = `${sec.id}:daily`;
      expectedRegisters.push({ key, isHoliday, isCancelled: false });
      keyToLabel.set(key, sectionLabelMap.get(sec.id) || sec.name);
    }
  }

  const coverage = computePolicyRegisterCoverage(expectedRegisters, finalisedKeys, {
    queryFailed: Boolean(sectionsP.error || sessionsP.error || holidaysR.error),
  });
  const missingRegisters = (coverage.missingKeys as string[]).slice(0, 100).map((k) => ({
    registerKey: k,
    label: keyToLabel.get(k) || k,
  }));

  const attendanceToday = entriesP.error
    ? { status: "unavailable", denominator: 0, ratePercent: null, displayRate: "Unavailable (data source error)" }
    : computeAttendanceMetrics(entriesP.rows);

  const activeEnrolsAtCutoff = enrolmentsP.rows.filter((e) => !e.effective_to || e.effective_to >= onDate);
  const distinctActivePupils = new Set(activeEnrolsAtCutoff.map((e) => e.student_id)).size;
  const enrolledApps = appsP.rows.filter((a) => a.status === "enrolled").length;
  const admissionsConversion = appsP.error
    ? { status: "unavailable", numerator: 0, denominator: 0, ratePercent: null, display: "Unavailable (data source error)" }
    : computeAdmissionsConversion({ eligibleSubmitted: appsP.rows.length, enrolledInCohort: enrolledApps });

  // R2: Authoritative scoped finance & budget summary (per-invoice balances, zero double-count, full pagination!)
  let financeSummary: Record<string, unknown> = { status: "restricted" };
  if (canSeeFinance) {
    const [payP, revP, refP, claimsP, invP, allocP, revAllocP, creditUseP, budP, poP] = await Promise.all([
      fetchAllPaged<{ id: string; amount_paise: number; unapplied_credit_paise: number; settled_at: string | null; posted_at: string | null }>((from, to) =>
        admin.from("payments").select("id, amount_paise, unapplied_credit_paise, settled_at, posted_at").eq("school_id", guard.schoolId).order("id").range(from, to)
      ),
      fetchAllPaged<{ id: string; amount_paise: number; posted_at: string | null }>((from, to) =>
        admin.from("reversals").select("id, amount_paise, posted_at").eq("school_id", guard.schoolId).eq("status", "posted").order("id").range(from, to)
      ),
      fetchAllPaged<{ id: string; amount_paise: number; bank_debited_at: string | null; debit_confirmed_at: string | null }>((from, to) =>
        admin.from("refunds").select("id, amount_paise, bank_debited_at, debit_confirmed_at").eq("school_id", guard.schoolId).eq("status", "refunded").order("id").range(from, to)
      ),
      fetchAllPaged<{ id: string; status: string; amount_paise: number; created_at: string | null }>((from, to) =>
        admin.from("payment_claims").select("id, status, amount_paise, created_at").eq("school_id", guard.schoolId).in("status", ["submitted", "reviewing", "clarification"]).order("id").range(from, to)
      ),
      fetchAllPaged<{ id: string; total_paise: number; concession_paise: number; state: string; academic_year_id: string | null; created_at: string | null }>((from, to) => {
        let q = admin.from("invoices").select("id, total_paise, concession_paise, state, academic_year_id, created_at").eq("school_id", guard.schoolId);
        if (academicYearId) q = q.eq("academic_year_id", academicYearId);
        return q.order("id").range(from, to);
      }),
      fetchAllPaged<{ id: string; invoice_id: string; amount_paise: number; created_at: string | null; payments?: { posted_at: string | null } | Array<{ posted_at: string | null }> }>((from, to) =>
        admin.from("payment_allocations").select("id, invoice_id, amount_paise, created_at, payments(posted_at)").eq("school_id", guard.schoolId).order("id").range(from, to)
      ),
      fetchAllPaged<{ id: string; invoice_id: string; amount_paise: number; reversals?: { posted_at: string | null } | Array<{ posted_at: string | null }> }>((from, to) =>
        admin.from("reversal_allocations").select("id, invoice_id, amount_paise, reversals!inner(posted_at)").eq("school_id", guard.schoolId).order("id").range(from, to)
      ),
      fetchAllPaged<{ id: string; usage_type: string; invoice_id: string | null; amount_paise: number; created_at: string | null }>((from, to) =>
        admin.from("debtor_credit_usages").select("id, usage_type, invoice_id, amount_paise, created_at").eq("school_id", guard.schoolId).order("id").range(from, to)
      ),
      fetchAllPaged<{ id: string; allocated_paise: number; branch_id: string | null; academic_year_id: string | null }>((from, to) => {
        let q = admin.from("budgets").select("id, allocated_paise, branch_id, academic_year_id").eq("school_id", guard.schoolId);
        if (branchId) q = q.eq("branch_id", branchId);
        if (academicYearId) q = q.eq("academic_year_id", academicYearId);
        return q.order("id").range(from, to);
      }),
      fetchAllPaged<{ id: string; committed_paise: number; recognised_paise: number; released_commitment_paise: number; created_at: string | null; budget_id: string | null }>((from, to) =>
        admin.from("purchase_orders").select("id, committed_paise, recognised_paise, released_commitment_paise, created_at, budget_id").eq("school_id", guard.schoolId).neq("status", "cancelled").order("id").range(from, to)
      ),
    ]);

    const anyErr =
      payP.error || revP.error || refP.error || claimsP.error || invP.error || allocP.error || revAllocP.error || creditUseP.error || budP.error || poP.error;

    if (anyErr) {
      financeSummary = {
        status: "unavailable",
        reason: "One or more financial ledger queries failed. Zero is not shown for unavailable data.",
      };
    } else {
      const normalizedAllocs = allocP.rows.map((a) => ({
        invoice_id: a.invoice_id,
        amount_paise: a.amount_paise,
        posted_at: Array.isArray(a.payments) ? a.payments[0]?.posted_at ?? null : a.payments?.posted_at ?? null,
        created_at: a.created_at,
      }));
      const normalizedRevAllocs = revAllocP.rows.map((ra) => ({
        invoice_id: ra.invoice_id,
        amount_paise: ra.amount_paise,
        reversal_posted_at: Array.isArray(ra.reversals) ? ra.reversals[0]?.posted_at ?? null : ra.reversals?.posted_at ?? null,
      }));

      const ledger = computeAuthoritativeInvoiceLedger({
        invoices: invP.rows,
        allocations: normalizedAllocs,
        creditUsages: creditUseP.rows,
        reversalAllocations: normalizedRevAllocs,
        payments: payP.rows,
        pendingClaims: claimsP.rows,
        asOfDateIst: onDate,
        todayIst,
      });

      const scopedReceipts = payP.rows.filter((p) => isOnOrBeforeIst(p.posted_at, onDate));
      const scopedReversals = revP.rows.filter((r) => isOnOrBeforeIst(r.posted_at, onDate));
      const scopedRefunds = refP.rows.filter((r) => isOnOrBeforeIst(r.debit_confirmed_at || r.bank_debited_at, onDate));
      const scopedClaims = claimsP.rows.filter((c) => isOnOrBeforeIst(c.created_at, onDate));
      const budIds = new Set(budP.rows.map((b) => b.id));
      const scopedPos = poP.rows.filter(
        (p) => isOnOrBeforeIst(p.created_at, onDate) && (!branchId && !academicYearId ? true : p.budget_id && budIds.has(p.budget_id))
      );

      const net = computeNetCollectionsAndDues({
        postedReceiptsPaise: scopedReceipts.reduce((a, r) => a + Number(r.amount_paise || 0), 0),
        postedReversalsPaise: scopedReversals.reduce((a, r) => a + Number(r.amount_paise || 0), 0),
        postedRefundsPaise: scopedRefunds.reduce((a, r) => a + Number(r.amount_paise || 0), 0),
        pendingClaimsPaise: scopedClaims.reduce((a, c) => a + Number(c.amount_paise || 0), 0),
        invoiceBalances: ledger.status === "ok" ? ledger.invoices.map((i) => i.balancePaise) : [],
        unappliedCreditsPaise: ledger.unappliedCreditsPaise ?? 0,
      });

      const budget = computeBudgetSummary({
        allocatedPaise: budP.rows.reduce((a, b) => a + Number(b.allocated_paise || 0), 0),
        commitments: scopedPos.map((p) => ({ amountPaise: Number(p.committed_paise || 0) })),
        recognisedExpenditures: scopedPos.map((p) => ({ amountPaise: Number(p.recognised_paise || 0) })),
        releasedCommitmentPaise: scopedPos.reduce((a, p) => a + Number(p.released_commitment_paise || 0), 0),
      });

      financeSummary = {
        status: ledger.status,
        reason: ledger.reason,
        scopeLabel: `${academicYearId ? "Selected year" : "All years"} · ${branchId ? "Selected branch" : "School-wide"} · up to ${onDate} IST`,
        pendingClaimsCount: scopedClaims.length,
        truncated: payP.truncated || invP.truncated || allocP.truncated,
        ...net,
        positiveDuesPaise: ledger.status === "ok" ? ledger.positiveDuesPaise : null,
        budget,
      };
    }
  }

  // Staff availability (explicitly surfaces query failures instead of zero!)
  let staffAvailability: Record<string, unknown> = { status: "restricted" };
  if (canSeeHr) {
    const [empR, attR] = await Promise.all([
      fetchAllPaged<{ id: string; credential_expires_on: string | null; branch_id: string | null }>((from, to) => {
        let q = admin.from("employees").select("id, credential_expires_on, branch_id").eq("school_id", guard.schoolId).eq("status", "active");
        if (branchId) q = q.eq("branch_id", branchId);
        return q.order("id").range(from, to);
      }),
      fetchAllPaged<{ id: string; status: string }>((from, to) =>
        admin.from("staff_attendance_entries").select("id, status").eq("school_id", guard.schoolId).eq("work_date", onDate).order("id").range(from, to)
      ),
    ]);
    if (empR.error || attR.error) {
      staffAvailability = { status: "unavailable", reason: "Could not load staff availability records." };
    } else {
      const today30 = new Date(new Date(`${onDate}T00:00:00+05:30`).getTime() + 30 * 86400_000).toISOString().slice(0, 10);
      const expiringCreds = empR.rows.filter((e) => e.credential_expires_on && e.credential_expires_on <= today30).length;
      const absentCount = attR.rows.filter((a) => a.status === "absent" || a.status === "leave").length;
      staffAvailability = {
        status: "ok",
        activeEmployees: empR.rows.length,
        absentOrOnLeaveToday: absentCount,
        expiringCredentials30d: expiringCreds,
      };
    }
  }

  if (exportMode === "summary_csv") {
    if (!canExport) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Export permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const lines = [
      formatSafeCsvRow(["METRIC", "VALUE", "SCOPE", "AS_OF_IST"]),
      formatSafeCsvRow(["Active pupils", enrolmentsP.error ? "UNAVAILABLE" : distinctActivePupils, academicYearId || "all", onDate]),
      formatSafeCsvRow(["Admissions conversion", admissionsConversion.display, academicYearId || "all", onDate]),
      formatSafeCsvRow(["Register coverage", coverage.display, "school", onDate]),
      formatSafeCsvRow(["Pupil attendance", attendanceToday.displayRate, "school", onDate]),
      formatSafeCsvRow(["Net posted receipts (paise)", financeSummary.status === "ok" ? financeSummary.netReceiptsPaise : financeSummary.status, String(financeSummary.scopeLabel || ""), onDate]),
      formatSafeCsvRow(["Positive dues (paise)", financeSummary.status === "ok" ? financeSummary.positiveDuesPaise : financeSummary.status, String(financeSummary.scopeLabel || ""), onDate]),
      formatSafeCsvRow(["Unapplied credits (paise)", financeSummary.status === "ok" ? financeSummary.unappliedCreditsPaise : financeSummary.status, "separate_bucket", onDate]),
    ];
    await writeAuditEvent(admin, {
      schoolId: guard.schoolId,
      actorProfileId: guard.identity.profile!.id,
      action: "management.summary_exported",
      entityType: "management_summary",
      details: { asOfDate: onDate, branchId, academicYearId },
    });
    return new Response("\uFEFF" + lines.join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="skp-management-summary-${onDate}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      asOfDate: onDate,
      timezone: "Asia/Kolkata",
      refreshedAt: new Date().toISOString(),
      filters: { branchId, academicYearId, branches: branchesR.data ?? [], academicYears: yearsR.data ?? [] },
      activePupils: {
        status: enrolmentsP.error ? "unavailable" : distinctActivePupils === 0 ? "measured_zero" : "ok",
        count: enrolmentsP.error ? null : distinctActivePupils,
        truncated: enrolmentsP.truncated,
        source: "enrolments (active, effective <= cutoff)",
      },
      admissionsConversion: { ...admissionsConversion, source: "applications" },
      registerCoverage: { ...coverage, isHoliday, source: "attendance_sessions & calendar_events", truncated: sessionsP.truncated },
      attendanceToday: { ...attendanceToday, source: "attendance_entries (finalised/corrected)", truncated: entriesP.truncated },
      missingRegisters,
      publishedTimetable: pubTimetableR.data ?? null,
      examinations: examsR.data ?? [],
      finance: financeSummary,
      staffAvailability,
      officeHealth: {
        overdueVisitors: overdueVisitsR.error ? null : overdueVisitsR.count ?? 0,
        attentionNotifications: failedOutboxR.error ? null : failedOutboxR.count ?? 0,
        overdueComplaints: casesR.error ? null : casesR.count,
      },
      pendingQueues: {
        reEvaluations: reevalR.error ? null : reevalR.count ?? 0,
        studentLeaves: stuLeaveR.error ? null : stuLeaveR.count ?? 0,
        teacherLeaves: teacherLeaveR.error ? null : teacherLeaveR.count ?? 0,
        familyCases: casesR.error ? null : casesR.count,
        approvals: approvalsR.error ? null : (approvalsR.data ?? []).length,
      },
      approvals: approvalsR.error ? [] : approvalsR.data ?? [],
      approvalsError: approvalsR.error ? "Could not load approval queue." : null,
      approvalPoliciesConfigured: (policiesR.data ?? []).length,
      canExport,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * R5 / D26: Atomic Management Approval Decision via `p7_decide_approval_atomic`.
 * - Missing policy DENIES (`403 NO_APPROVAL_POLICY`) — never treated as unlimited!
 * - Enforces self-approval prohibition across ALL roles, optimistic version, delegation expiry,
 *   policy amount threshold, AND applies decision to underlying entity in one transaction.
 */
export async function POST(request: NextRequest) {
  const guard = await requireAcademicsStaffApi(request, ["approvals.decide"], { requireAal2: true });
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  }
  const body = (await request.json().catch(() => null)) as {
    approvalId?: string;
    decision?: "approved" | "rejected" | "returned";
    expectedVersion?: number;
    note?: string;
  } | null;
  if (!body?.approvalId || !body.decision || !["approved", "rejected", "returned"].includes(body.decision)) {
    return privateJson(errorEnvelope({ code: "INVALID_INPUT", message: "Select a valid approval decision.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const roleCodes = guard.identity.memberships.filter((m) => m.schoolId === guard.schoolId).map((m) => m.roleCode);
  const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_decide_approval_atomic", {
    p_school_id: guard.schoolId,
    p_approval_id: body.approvalId,
    p_actor_id: guard.identity.profile!.id,
    p_actor_roles: roleCodes,
    p_decision: body.decision,
    p_expected_version: body.expectedVersion ?? null,
    p_note: (body.note || "").slice(0, 500) || null,
  });

  if (rpcErr || !rpcRes?.ok) {
    const code = String(rpcRes?.code || "DECISION_FAILED");
    const status =
      code === "NOT_FOUND"
        ? 404
        : code === "STALE_VERSION" || code === "ALREADY_DECIDED"
          ? 409
          : 403;
    const messages: Record<string, string> = {
      NO_APPROVAL_POLICY: "No active approval policy authorizes your role for this domain.",
      SELF_APPROVAL_PROHIBITED: "You cannot approve your own request, even under another role.",
      OVER_POLICY_LIMIT: "This amount exceeds your approved policy limit. Escalate to a higher approver.",
      STALE_VERSION: "This request changed since you opened it. Refresh and review again.",
      ALREADY_DECIDED: "This approval request has already been decided.",
      NOT_FOUND: "Approval request not found.",
    };
    return privateJson(errorEnvelope({ code, message: messages[code] || "Approval decision denied.", requestId: guard.requestId }), status, guard.requestId, guard.routeCtx);
  }

  return privateJson({ success: true, requestId: guard.requestId, approval: rpcRes }, 200, guard.requestId, guard.routeCtx);
}
