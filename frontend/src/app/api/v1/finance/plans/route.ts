import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import financeDomain from "../../../../../../../packages/domain/src/finance.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import { asFinanceClient, mapFinanceRpcError } from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { isFeeHeadEligibleForPeriod, normalizeOccurrenceCode } = financeDomain;

const PlanActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_plan"),
    branchId: z.string().uuid().optional().nullable(),
    academicYearId: z.string().uuid(),
    classId: z.string().uuid(),
    label: z.string().trim().min(2).max(120),
    applicableGroup: z.string().trim().max(40).default("all"),
    allowUnappliedCredit: z.boolean().default(false),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    effectiveUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    items: z
      .array(
        z.object({
          feeHead: z.string().trim().min(2).max(80),
          occurrenceCode: z.string().trim().min(2).max(48).optional(),
          frequency: z.enum(["one_time", "monthly", "quarterly", "annual"]),
          billingMonths: z.array(z.number().int().min(1).max(12)).optional(),
          amountPaise: z.number().int().nonnegative(),
          dueNote: z.string().trim().max(120).optional(),
        })
      )
      .min(1)
      .max(25),
  }),
  z.object({
    action: z.literal("decide_plan"),
    feePlanId: z.string().uuid(),
    decision: z.enum(["submit", "approve", "return", "archive"]),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("preview_billing"),
    feePlanId: z.string().uuid(),
    billingMonth: z.string().regex(/^\d{4}-\d{2}$/),
    periodLabel: z.string().trim().min(2).max(40),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    isFirstEligibleMonth: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("issue_billing"),
    feePlanId: z.string().uuid(),
    billingMonth: z.string().regex(/^\d{4}-\d{2}$/),
    periodLabel: z.string().trim().min(2).max(40),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    batchKey: z.string().trim().min(4).max(100),
    isFirstEligibleMonth: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("apply_adjustment"),
    invoiceId: z.string().uuid(),
    kind: z.enum(["concession", "waiver", "scholarship", "fine", "credit_note"]),
    amountPaise: z.number().int().positive(),
    reason: z.string().trim().min(3).max(300),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireFinanceApi(
    request,
    ["fees.read", "fees.generate", "finance.plan.manage", "reports.management"],
    { requireAal2: true, requireLiveFinance: false }
  );
  if (!guard.ok) return guard.response;

  const db = asFinanceClient(guard.routeCtx.supabase);
  const [plansR, batchesR, yearsR, classesR, invoicesR] = await Promise.all([
    db
      .from("fee_plans")
      .select(
        "id, academic_year_id, class_id, label, applicable_group, allow_unapplied_credit, revision_no, status, effective_from, effective_until, review_reason, fee_plan_items(id, fee_head, occurrence_code, frequency, billing_months, amount_paise, due_note, sort_order)"
      )
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false }),
    db
      .from("billing_batches")
      .select("id, batch_key, label, period_label, due_date, status, total_targeted, billed_count, excluded_count, skipped_existing_count, total_paise, summary, issued_at")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false })
      .limit(30),
    db.from("academic_years").select("id, code, is_active").eq("school_id", guard.schoolId).order("starts_on", { ascending: false }),
    db.from("classes").select("id, name").eq("school_id", guard.schoolId).order("sort_order", { ascending: true }),
    db
      .from("invoices")
      .select("id, billing_key, period_label, description, total_paise, concession_paise, state, due_date")
      .eq("school_id", guard.schoolId)
      .neq("state", "void")
      .order("due_date", { ascending: false })
      .limit(100),
  ]);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      plans: plansR.data ?? [],
      batches: batchesR.data ?? [],
      academicYears: yearsR.data ?? [],
      classes: classesR.data ?? [],
      invoices: invoicesR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

interface PlanItemRow {
  fee_head: string;
  occurrence_code: string | null;
  frequency: "one_time" | "monthly" | "quarterly" | "annual";
  billing_months: number[] | null;
  amount_paise: number;
  due_note: string | null;
  effective_from: string | null;
  effective_until: string | null;
}

export async function POST(request: NextRequest) {
  const guard = await requireFinanceApi(
    request,
    ["fees.generate", "finance.plan.manage", "finance.destination.approve", "fees.close_period", "fees.refund"],
    { requireAal2: true, requireLiveFinance: true }
  );
  if (!guard.ok) return guard.response;

  const parsed = PlanActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Check fee plan or billing details.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asFinanceClient(guard.routeCtx.supabase);
  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  const actor = guard.identity.profile!.id;
  const d = parsed.data;

  // C2: Create strictly as DRAFT (requires independent review -> approval before billing!)
  if (d.action === "create_plan") {
    const { data: plan, error: pErr } = await admin
      .from("fee_plans")
      .insert({
        school_id: guard.schoolId,
        branch_id: d.branchId ?? null,
        academic_year_id: d.academicYearId,
        class_id: d.classId,
        label: d.label,
        applicable_group: d.applicableGroup,
        allow_unapplied_credit: d.allowUnappliedCredit,
        effective_from: d.effectiveFrom || null,
        effective_until: d.effectiveUntil || null,
        status: "draft",
        created_by: actor,
      })
      .select("id, label, status, version")
      .single();
    if (pErr || !plan) {
      return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not create fee plan.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }

    const { error: iErr } = await admin.from("fee_plan_items").insert(
      d.items.map((it, idx) => ({
        school_id: guard.schoolId,
        fee_plan_id: plan.id,
        fee_head: it.feeHead,
        occurrence_code: normalizeOccurrenceCode(it.occurrenceCode || it.feeHead),
        frequency: it.frequency,
        billing_months: it.billingMonths?.length ? it.billingMonths : null,
        amount_paise: it.amountPaise,
        due_note: it.dueNote ?? null,
        sort_order: idx,
      }))
    );
    if (iErr) {
      await admin.from("fee_plans").delete().eq("id", plan.id);
      return privateJson(errorEnvelope({ code: "CREATE_ITEMS_FAILED", message: "Could not save fee plan heads. Draft rolled back.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, plan }, 201, guard.requestId, guard.routeCtx);
  }

  // C2: Maker-checker draft -> in_review -> approved / returned / archived
  if (d.action === "decide_plan") {
    const { data, error } = await db.rpc("finance_decide_fee_plan", {
      p_school_id: guard.schoolId,
      p_fee_plan_id: d.feePlanId,
      p_action: d.decision,
      p_reason: d.reason || null,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  // C2: Transactional adjustment RPC (never silently clamps over-adjustments!)
  if (d.action === "apply_adjustment") {
    const { data, error } = await db.rpc("finance_apply_invoice_adjustment", {
      p_school_id: guard.schoolId,
      p_invoice_id: d.invoiceId,
      p_kind: d.kind,
      p_amount_paise: d.amountPaise,
      p_reason: d.reason,
    });
    if (error) {
      const m = mapFinanceRpcError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, adjustment: data }, 201, guard.requestId, guard.routeCtx);
  }

  // C2: Shared Policy Calculation for BOTH Preview AND Issue!
  const { data: plan, error: fpErr } = await admin
    .from("fee_plans")
    .select(
      "id, branch_id, academic_year_id, class_id, applicable_group, label, status, effective_from, effective_until, fee_plan_items(fee_head, occurrence_code, frequency, billing_months, amount_paise, due_note, effective_from, effective_until)"
    )
    .eq("school_id", guard.schoolId)
    .eq("id", d.feePlanId)
    .maybeSingle();

  if (fpErr || !plan) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Fee plan not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }
  if (d.action === "issue_billing" && !["approved", "published"].includes(plan.status)) {
    return privateJson(
      errorEnvelope({ code: "PLAN_NOT_APPROVED", message: "Approve this fee plan (by a second authorised person) before issuing bills.", requestId: guard.requestId }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  const planItems = (plan.fee_plan_items ?? []) as PlanItemRow[];
  const [yr, mo] = d.billingMonth.split("-").map(Number);
  const monthStart = `${d.billingMonth}-01`;
  const monthEnd = `${d.billingMonth}-${String(new Date(Date.UTC(yr, mo, 0)).getUTCDate()).padStart(2, "0")}`;

  // F-E: Fetch enrolments scoped by branch (when plan specifies one) active during the billing month
  let enrolQ = admin
    .from("enrolments")
    .select("student_id, branch_id, effective_from, effective_to, status, students(full_name, admission_no, status)")
    .eq("school_id", guard.schoolId)
    .eq("academic_year_id", plan.academic_year_id)
    .eq("class_id", plan.class_id)
    .lte("effective_from", monthEnd);
  if (plan.branch_id) enrolQ = enrolQ.eq("branch_id", plan.branch_id);
  const { data: enrolments } = await enrolQ;

  // F-E: Resolve optional applicable_group strictly from student_group_memberships (NEVER fall back to all pupils!)
  const applicableGroup = (plan.applicable_group || "all").trim();
  let groupAllowedStudents: Set<string> | null = null;
  if (applicableGroup !== "all") {
    let grpQ = admin
      .from("student_group_memberships")
      .select("student_id, effective_from, effective_to, status")
      .eq("school_id", guard.schoolId)
      .eq("academic_year_id", plan.academic_year_id)
      .eq("group_code", applicableGroup);
    if (plan.branch_id) grpQ = grpQ.eq("branch_id", plan.branch_id);
    const { data: grpRows, error: grpErr } = await grpQ;
    if (grpErr || !grpRows || grpRows.length === 0) {
      return privateJson(
        errorEnvelope({
          code: "UNRESOLVED_APPLICABLE_GROUP",
          message: `Optional fee group "${applicableGroup}" has no configured pupil memberships for this school year. Add eligible pupils before billing.`,
          requestId: guard.requestId,
        }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    groupAllowedStudents = new Set(
      grpRows
        .filter((g) => g.status === "active" && g.effective_from <= monthEnd && (!g.effective_to || g.effective_to >= monthStart))
        .map((g) => g.student_id)
    );
  }

  const activeByStudent = new Map<string, { fullName: string; admissionNo: string; eligible: boolean; excludeReason: string | null }>();
  for (const e of (enrolments ?? []) as unknown as Array<{
    student_id: string;
    effective_from: string;
    effective_to: string | null;
    status: string;
    students?: { full_name: string; admission_no: string; status: string } | Array<{ full_name: string; admission_no: string; status: string }>;
  }>) {
    const st = Array.isArray(e.students) ? e.students[0] : e.students;
    if (e.effective_to && e.effective_to < monthStart) {
      activeByStudent.set(e.student_id, {
        fullName: st?.full_name || "Student",
        admissionNo: st?.admission_no || "",
        eligible: false,
        excludeReason: "left_before_period",
      });
      continue;
    }
    if (e.status !== "active" && e.status !== "promoted") {
      activeByStudent.set(e.student_id, {
        fullName: st?.full_name || "Student",
        admissionNo: st?.admission_no || "",
        eligible: false,
        excludeReason: `enrolment_${e.status}`,
      });
      continue;
    }
    if (groupAllowedStudents !== null && !groupAllowedStudents.has(e.student_id)) {
      activeByStudent.set(e.student_id, {
        fullName: st?.full_name || "Student",
        admissionNo: st?.admission_no || "",
        eligible: false,
        excludeReason: `not_in_group:${applicableGroup}`,
      });
      continue;
    }
    activeByStudent.set(e.student_id, {
      fullName: st?.full_name || "Student",
      admissionNo: st?.admission_no || "",
      eligible: true,
      excludeReason: null,
    });
  }

  const studentIds = Array.from(activeByStudent.keys());

  // Load existing non-void invoice_lines.occurrence_key for these students (stable identity, immune to label edits!)
  const { data: exLines } = studentIds.length
    ? await admin
        .from("invoice_lines")
        .select("occurrence_key, invoices!inner(state, academic_year_id, debtor_accounts!inner(student_id))")
        .eq("school_id", guard.schoolId)
        .eq("invoices.academic_year_id", plan.academic_year_id)
        .neq("invoices.state", "void")
        .not("occurrence_key", "is", null)
    : { data: [] };

  const billedOccByStudent = new Map<string, Set<string>>();
  for (const row of (exLines ?? []) as unknown as Array<{
    occurrence_key: string;
    invoices?: { debtor_accounts?: { student_id: string } | Array<{ student_id: string }> } | Array<{ debtor_accounts?: { student_id: string } | Array<{ student_id: string }> }>;
  }>) {
    const inv = Array.isArray(row.invoices) ? row.invoices[0] : row.invoices;
    const da = inv && (Array.isArray(inv.debtor_accounts) ? inv.debtor_accounts[0] : inv.debtor_accounts);
    const sid = da?.student_id;
    if (!sid || !row.occurrence_key) continue;
    if (!billedOccByStudent.has(sid)) billedOccByStudent.set(sid, new Set());
    // Stored occurrence_key format: `<ay8>:<studentId>:<occKey>`, strip prefix to compare canonical head occKey
    const parts = row.occurrence_key.split(":");
    billedOccByStudent.get(sid)!.add(parts.slice(2).join(":"));
  }

  const perStudentPlan: Array<{
    studentId: string;
    fullName: string;
    admissionNo: string;
    status: "to_bill" | "skipped_existing" | "excluded";
    reason: string | null;
    lines: Array<{ feeHead: string; occurrenceKey: string; description: string; amountPaise: number }>;
    totalPaise: number;
  }> = [];

  for (const sid of studentIds) {
    const info = activeByStudent.get(sid)!;
    if (!info.eligible) {
      perStudentPlan.push({
        studentId: sid,
        fullName: info.fullName,
        admissionNo: info.admissionNo,
        status: "excluded",
        reason: info.excludeReason,
        lines: [],
        totalPaise: 0,
      });
      continue;
    }

    const already = billedOccByStudent.get(sid) ?? new Set<string>();
    const billableLines: Array<{ feeHead: string; occurrenceKey: string; description: string; amountPaise: number }> = [];
    for (const item of planItems) {
      const check = isFeeHeadEligibleForPeriod(
        {
          feeHead: item.fee_head,
          occurrenceCode: item.occurrence_code,
          frequency: item.frequency,
          billingMonths: item.billing_months,
          effectiveFrom: item.effective_from || plan.effective_from,
          effectiveUntil: item.effective_until || plan.effective_until,
        },
        d.billingMonth,
        {
          alreadyBilledOccurrences: already,
          isFirstEligibleMonth: d.isFirstEligibleMonth || already.size === 0,
        }
      );
      if (check.eligible && check.occurrenceKey) {
        const scopedOccKey = `${plan.academic_year_id.slice(0, 8)}:${sid}:${check.occurrenceKey}`;
        billableLines.push({
          feeHead: item.fee_head,
          occurrenceKey: scopedOccKey,
          description: item.due_note || `${item.fee_head} (${d.periodLabel})`,
          amountPaise: Number(item.amount_paise ?? 0),
        });
      }
    }

    if (billableLines.length === 0) {
      perStudentPlan.push({
        studentId: sid,
        fullName: info.fullName,
        admissionNo: info.admissionNo,
        status: "skipped_existing",
        reason: "already_billed_or_ineligible_for_month",
        lines: [],
        totalPaise: 0,
      });
    } else {
      perStudentPlan.push({
        studentId: sid,
        fullName: info.fullName,
        admissionNo: info.admissionNo,
        status: "to_bill",
        reason: null,
        lines: billableLines,
        totalPaise: billableLines.reduce((s, l) => s + l.amountPaise, 0),
      });
    }
  }

  const toBill = perStudentPlan.filter((p) => p.status === "to_bill");
  const skippedExistingCount = perStudentPlan.filter((p) => p.status === "skipped_existing").length;
  const excludedCount = perStudentPlan.filter((p) => p.status === "excluded").length;
  const totalToIssuePaise = toBill.reduce((s, p) => s + p.totalPaise, 0);

  const preview = {
    feePlanId: plan.id,
    billingMonth: d.billingMonth,
    periodLabel: d.periodLabel,
    totalTargeted: perStudentPlan.length,
    toBillCount: toBill.length,
    skippedExistingCount,
    excludedCount,
    unitTotalPaise: toBill[0]?.totalPaise ?? 0,
    totalToIssuePaise,
    students: perStudentPlan,
  };

  if (d.action === "preview_billing") {
    return privateJson({ success: true, requestId: guard.requestId, preview }, 200, guard.requestId, guard.routeCtx);
  }

  // C2: Issue atomically per invoice via user-JWT RPC `finance_issue_single_invoice`!
  const { data: batch, error: bErr } = await admin
    .from("billing_batches")
    .upsert(
      {
        school_id: guard.schoolId,
        academic_year_id: plan.academic_year_id,
        class_id: plan.class_id,
        fee_plan_id: plan.id,
        batch_key: d.batchKey,
        label: `${plan.label} — ${d.periodLabel}`,
        period_label: d.periodLabel,
        due_date: d.dueDate,
        status: "running",
        total_targeted: perStudentPlan.length,
        excluded_count: excludedCount,
        created_by: actor,
      },
      { onConflict: "school_id,batch_key" }
    )
    .select("id")
    .single();

  if (bErr || !batch) {
    return privateJson(errorEnvelope({ code: "BATCH_CREATE_FAILED", message: "Could not start billing batch.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }

  let billedCount = 0;
  let runtimeSkipped = 0;
  let failedCount = 0;
  let totalIssuedPaise = 0;

  for (const s of toBill) {
    const batchOccKey = s.lines.map((l) => l.occurrenceKey).join("|").slice(0, 120);
    const { data: rpcRes, error: rpcErr } = await db.rpc("finance_issue_single_invoice", {
      p_school_id: guard.schoolId,
      p_batch_id: batch.id,
      p_student_id: s.studentId,
      p_academic_year_id: plan.academic_year_id,
      p_fee_plan_id: plan.id,
      p_period_label: d.periodLabel,
      p_due_date: d.dueDate,
      p_lines: s.lines,
    });

    if (rpcErr) {
      failedCount++;
      await admin.from("billing_batch_items").upsert(
        {
          school_id: guard.schoolId,
          batch_id: batch.id,
          student_id: s.studentId,
          occurrence_key: batchOccKey,
          status: "failed",
          amount_paise: s.totalPaise,
          error_code: rpcErr.code || "RPC_ERROR",
          error_message: rpcErr.message.slice(0, 240),
          attempt_count: 1,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "school_id,batch_id,student_id,occurrence_key" }
      );
      continue;
    }

    const r = (rpcRes ?? {}) as { status?: string; invoiceId?: string; totalPaise?: number };
    if (r.status === "skipped_existing") {
      runtimeSkipped++;
      await admin.from("billing_batch_items").upsert(
        {
          school_id: guard.schoolId,
          batch_id: batch.id,
          student_id: s.studentId,
          occurrence_key: batchOccKey,
          status: "skipped_existing",
          amount_paise: 0,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "school_id,batch_id,student_id,occurrence_key" }
      );
      continue;
    }

    billedCount++;
    totalIssuedPaise += Number(r.totalPaise ?? s.totalPaise);
    await admin.from("billing_batch_items").upsert(
      {
        school_id: guard.schoolId,
        batch_id: batch.id,
        student_id: s.studentId,
        occurrence_key: batchOccKey,
        status: "issued",
        invoice_id: r.invoiceId ?? null,
        amount_paise: Number(r.totalPaise ?? s.totalPaise),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "school_id,batch_id,student_id,occurrence_key" }
    );
  }

  const finalStatus = failedCount > 0 ? "partial_failed" : "completed";
  await admin
    .from("billing_batches")
    .update({
      status: finalStatus,
      billed_count: billedCount,
      excluded_count: excludedCount,
      skipped_existing_count: skippedExistingCount + runtimeSkipped,
      total_paise: totalIssuedPaise,
      issued_at: new Date().toISOString(),
      summary: { ...preview, failedCount, billedCount, runtimeSkipped },
    })
    .eq("id", batch.id);

  return privateJson(
    {
      success: failedCount === 0,
      requestId: guard.requestId,
      batchId: batch.id,
      status: finalStatus,
      billedCount,
      excludedCount,
      failedCount,
      skippedExistingCount: skippedExistingCount + runtimeSkipped,
      totalIssuedPaise,
    },
    failedCount > 0 ? 207 : 200,
    guard.requestId,
    guard.routeCtx
  );
}
