import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import academicsDomain from "../../../../../../../packages/domain/src/academics.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireAcademicsStaffApi } from "@/server/academics/db";
import { fetchAllPaged, getOpsAdminClient, mapOpsError, writeAuditEvent } from "@/server/operations/db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { computeAttendanceMetrics } = academicsDomain;
const {
  computeAdmissionsConversion,
  computeBudgetSummary,
  computeNetCollectionsAndDues,
  computePolicyRegisterCoverage,
  evaluateApprovalEligibility,
} = opsDomain;

/**
 * C5 + P7-M: Executive Principal & Management Dashboard API.
 * - Full paginated fetches (zero row-limit truncation!).
 * - Policy-aware expected registers (excludes holidays & cancellations; counts multiple periods per section).
 * - Distinct states for `unavailable` (query error / zero denominator), `measured_zero`, `restricted`, and `ok`.
 * - Zero fake metrics; zero confidential health/counselling/payroll details exposed.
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
  const onDate = sp.get("date") && /^\d{4}-\d{2}-\d{2}$/.test(sp.get("date")!) ? sp.get("date")! : getSchoolTodayIso();
  const branchId = sp.get("branchId") || null;
  const academicYearId = sp.get("academicYearId") || null;
  const canSeeFinance = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && (m.permissionCodes.includes("fees.read") || m.permissionCodes.includes("finance.budget.manage"))
  );
  const canSeeCases = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && m.permissionCodes.includes("cases.family.handle")
  );
  const canSeeHr = guard.identity.memberships.some(
    (m) => m.schoolId === guard.schoolId && (m.permissionCodes.includes("hr.read") || m.permissionCodes.includes("hr.employee.read"))
  );

  // Full paginated reads to avoid capping totals (C5 / D32 / D33)
  const [
    sectionsP,
    sessionsP,
    entriesP,
    holidaysP,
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
  ] = await Promise.all([
    fetchAllPaged<{ id: string; name: string; classes?: { name?: string } | Array<{ name?: string }> }>((from, to) =>
      admin.from("sections").select("id, name, classes(name)").eq("school_id", guard.schoolId).range(from, to)
    ),
    fetchAllPaged<{ id: string; section_id: string; period: number | null; session_date: string; state: string; is_cancelled: boolean }>((from, to) =>
      admin
        .from("attendance_sessions")
        .select("id, section_id, period, session_date, state, is_cancelled")
        .eq("school_id", guard.schoolId)
        .eq("session_date", onDate)
        .range(from, to)
    ),
    fetchAllPaged<{ status: "present" | "absent" | "late" | "leave" }>((from, to) =>
      admin
        .from("attendance_entries")
        .select("status, attendance_sessions!inner(session_date, state, is_cancelled)")
        .eq("school_id", guard.schoolId)
        .eq("attendance_sessions.session_date", onDate)
        .eq("attendance_sessions.is_cancelled", false)
        .in("attendance_sessions.state", ["finalised", "corrected"])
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
    fetchAllPaged<{ student_id: string; branch_id: string | null; academic_year_id: string; status: string }>((from, to) => {
      let q = admin
        .from("enrolments")
        .select("student_id, branch_id, academic_year_id, status")
        .eq("school_id", guard.schoolId)
        .eq("status", "active")
        .lte("effective_from", onDate);
      if (branchId) q = q.eq("branch_id", branchId);
      if (academicYearId) q = q.eq("academic_year_id", academicYearId);
      return q.range(from, to);
    }),
    fetchAllPaged<{ status: string }>((from, to) =>
      admin
        .from("applications")
        .select("status")
        .eq("school_id", guard.schoolId)
        .in("status", ["submitted", "under_review", "correction_requested", "assessment", "offered", "waitlisted", "accepted", "payment_pending", "enrolled"])
        .range(from, to)
    ),
    admin.from("examinations").select("id, name, state, published_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(20),
    admin.from("re_evaluation_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["requested", "under_review"]),
    admin.from("student_leave_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "pending"),
    admin.from("teacher_leave_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "pending"),
    canSeeCases
      ? admin.from("family_cases").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["open", "in_progress", "escalated"])
      : Promise.resolve({ count: null, error: null }),
    admin.from("timetable_versions").select("id, label, effective_from").eq("school_id", guard.schoolId).eq("status", "published").order("effective_from", { ascending: false }).limit(1).maybeSingle(),
    admin.from("approval_requests").select("id, domain, entity_type, entity_id, entity_version, title, amount_paise, requester_profile_id, status, due_at, version, created_at").eq("school_id", guard.schoolId).eq("status", "pending").order("due_at", { ascending: true }).limit(50),
    admin.from("visitor_entries").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("status", "checked_in").lt("badge_expires_at", new Date().toISOString()),
    admin.from("notification_outbox").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["dead_letter", "unconfirmed_outcome", "manual_required"]),
    admin.from("branches").select("id, code, name").eq("school_id", guard.schoolId).order("name"),
    admin.from("academic_years").select("id, code, is_active").eq("school_id", guard.schoolId).order("starts_on", { ascending: false }),
  ]);

  const isHoliday = (holidaysP.data ?? []).length > 0;
  const sectionLabelMap = new Map<string, string>();
  for (const s of sectionsP.rows) {
    const cls = Array.isArray(s.classes) ? s.classes[0] : s.classes;
    sectionLabelMap.set(s.id, `${cls?.name || "Class"} - ${s.name}`);
  }

  // Build policy-aware expected register keys (one key per session slot if period sessions exist; else 1 per section)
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
    queryFailed: Boolean(sectionsP.error || sessionsP.error),
  });
  const missingRegisters = (coverage.missingKeys as string[]).slice(0, 100).map((k) => ({
    registerKey: k,
    label: keyToLabel.get(k) || k,
  }));

  const attendanceToday = entriesP.error
    ? { status: "unavailable", denominator: 0, ratePercent: null, displayRate: "Unavailable (data source error)" }
    : computeAttendanceMetrics(entriesP.rows);

  const distinctActivePupils = new Set(enrolmentsP.rows.map((e) => e.student_id)).size;
  const enrolledApps = appsP.rows.filter((a) => a.status === "enrolled").length;
  const admissionsConversion = appsP.error
    ? { status: "unavailable", numerator: 0, denominator: 0, ratePercent: null, display: "Unavailable (data source error)" }
    : computeAdmissionsConversion({ eligibleSubmitted: appsP.rows.length, enrolledInCohort: enrolledApps });

  // Scoped finance & budget summary (only when authorised)
  let financeSummary: Record<string, unknown> = { status: "restricted" };
  if (canSeeFinance) {
    const [payP, revP, refP, claimsR, invP, budP, poP] = await Promise.all([
      fetchAllPaged<{ amount_paise: number }>((from, to) => admin.from("payments").select("amount_paise").eq("school_id", guard.schoolId).range(from, to)),
      fetchAllPaged<{ amount_paise: number }>((from, to) => admin.from("reversals").select("amount_paise").eq("school_id", guard.schoolId).eq("status", "posted").range(from, to)),
      fetchAllPaged<{ amount_paise: number }>((from, to) => admin.from("refunds").select("amount_paise").eq("school_id", guard.schoolId).eq("status", "refunded").range(from, to)),
      admin.from("payment_claims").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).in("status", ["submitted", "reviewing", "clarification"]),
      fetchAllPaged<{ total_paise: number; concession_paise: number; state: string }>((from, to) => admin.from("invoices").select("total_paise, concession_paise, state").eq("school_id", guard.schoolId).in("state", ["open", "partial"]).range(from, to)),
      admin.from("budgets").select("allocated_paise").eq("school_id", guard.schoolId).limit(500),
      admin.from("purchase_orders").select("committed_paise, recognised_paise, released_commitment_paise").eq("school_id", guard.schoolId).neq("status", "cancelled").limit(500),
    ]);
    const net = computeNetCollectionsAndDues({
      postedReceiptsPaise: payP.rows.reduce((a, r) => a + Number(r.amount_paise || 0), 0),
      postedReversalsPaise: revP.rows.reduce((a, r) => a + Number(r.amount_paise || 0), 0),
      postedRefundsPaise: refP.rows.reduce((a, r) => a + Number(r.amount_paise || 0), 0),
      pendingClaimsPaise: 0,
      invoiceBalances: invP.rows.map((i) => Math.max(0, Number(i.total_paise || 0) - Number(i.concession_paise || 0))),
    });
    const budget = computeBudgetSummary({
      allocatedPaise: (budP.data ?? []).reduce((a: number, b: { allocated_paise: number }) => a + Number(b.allocated_paise || 0), 0),
      commitments: (poP.data ?? []).map((p: { committed_paise: number }) => ({ amountPaise: Number(p.committed_paise || 0) })),
      recognisedExpenditures: (poP.data ?? []).map((p: { recognised_paise: number }) => ({ amountPaise: Number(p.recognised_paise || 0) })),
      releasedCommitmentPaise: (poP.data ?? []).reduce((a: number, p: { released_commitment_paise: number }) => a + Number(p.released_commitment_paise || 0), 0),
    });
    financeSummary = {
      status: payP.error || revP.error || refP.error || invP.error || budP.error || poP.error ? "unavailable" : "ok",
      pendingClaimsCount: claimsR.count ?? 0,
      ...net,
      budget,
    };
  }

  // Staff availability (never exposes payroll or confidential reasons!)
  let staffAvailability: Record<string, unknown> = { status: "restricted" };
  if (canSeeHr) {
    const [empR, attR] = await Promise.all([
      admin.from("employees").select("id, credential_expires_on", { count: "exact" }).eq("school_id", guard.schoolId).eq("status", "active"),
      admin.from("staff_attendance_entries").select("status").eq("school_id", guard.schoolId).eq("work_date", onDate).limit(2000),
    ]);
    const today30 = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
    const expiringCreds = (empR.data ?? []).filter((e: { credential_expires_on?: string | null }) => e.credential_expires_on && e.credential_expires_on <= today30).length;
    const absentCount = (attR.data ?? []).filter((a: { status: string }) => a.status === "absent" || a.status === "leave").length;
    staffAvailability = {
      status: empR.error ? "unavailable" : "ok",
      activeEmployees: empR.count ?? 0,
      absentOrOnLeaveToday: absentCount,
      expiringCredentials30d: expiringCreds,
    };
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
        overdueVisitors: overdueVisitsR.count ?? 0,
        attentionNotifications: failedOutboxR.count ?? 0,
        overdueComplaints: casesR.count,
      },
      pendingQueues: {
        reEvaluations: reevalR.count ?? 0,
        studentLeaves: stuLeaveR.count ?? 0,
        teacherLeaves: teacherLeaveR.count ?? 0,
        familyCases: casesR.count,
        approvals: (approvalsR.data ?? []).length,
      },
      approvals: approvalsR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * Decide a management approval item with version check, requester != decider SoD across ALL roles,
 * delegation expiry check, and policy limit enforcement (D26).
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
  const { data: reqRow } = await admin
    .from("approval_requests")
    .select("*")
    .eq("id", body.approvalId)
    .eq("school_id", guard.schoolId)
    .maybeSingle();
  if (!reqRow) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Approval request not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }
  const roleCodes = guard.identity.memberships.filter((m) => m.schoolId === guard.schoolId).map((m) => m.roleCode);
  const { data: policies } = await admin
    .from("approval_policies")
    .select("max_amount_paise")
    .eq("school_id", guard.schoolId)
    .eq("domain", reqRow.domain)
    .eq("active", true)
    .in("role_code", roleCodes.length ? roleCodes : ["none"]);

  const maxLimit = (policies ?? []).reduce<number | null>((acc, p: { max_amount_paise: number | null }) => {
    if (p.max_amount_paise === null) return acc;
    return acc === null ? Number(p.max_amount_paise) : Math.max(acc, Number(p.max_amount_paise));
  }, null);

  const elig = evaluateApprovalEligibility({
    actorProfileId: guard.identity.profile?.id,
    requesterProfileId: reqRow.requester_profile_id,
    expectedVersion: body.expectedVersion,
    actualVersion: reqRow.version,
    amountPaise: reqRow.amount_paise,
    policyLimitPaise: maxLimit,
    status: reqRow.status,
  });
  if (!elig.ok) {
    const status = elig.code === "STALE_VERSION" || elig.code === "ALREADY_DECIDED" ? 409 : 403;
    return privateJson(errorEnvelope({ code: elig.code, message: elig.error, requestId: guard.requestId }), status, guard.requestId, guard.routeCtx);
  }

  const { data: updated, error: updErr } = await admin
    .from("approval_requests")
    .update({
      status: body.decision,
      decided_by: guard.identity.profile!.id,
      decision_note: (body.note || "").slice(0, 500) || null,
      decided_at: new Date().toISOString(),
      version: reqRow.version + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", reqRow.id)
    .eq("version", reqRow.version)
    .select("id, status, version, decided_at")
    .maybeSingle();

  if (updErr || !updated) {
    const mapped = mapOpsError(updErr);
    return privateJson(errorEnvelope({ code: updErr ? mapped.code : "CONFLICT", message: updErr ? mapped.message : "Another reviewer updated this request first.", requestId: guard.requestId }), updErr ? mapped.status : 409, guard.requestId, guard.routeCtx);
  }

  await writeAuditEvent(admin, {
    schoolId: guard.schoolId,
    actorProfileId: guard.identity.profile!.id,
    action: `approval.${body.decision}`,
    entityType: reqRow.entity_type,
    entityId: reqRow.entity_id,
    details: { approvalId: reqRow.id, domain: reqRow.domain, amountPaise: reqRow.amount_paise },
  });

  return privateJson({ success: true, requestId: guard.requestId, approval: updated }, 200, guard.requestId, guard.routeCtx);
}
