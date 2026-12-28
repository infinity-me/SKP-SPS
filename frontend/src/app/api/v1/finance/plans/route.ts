import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import { asFinanceClient } from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const PlanActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_plan"),
    academicYearId: z.string().uuid(),
    classId: z.string().uuid(),
    label: z.string().trim().min(2).max(120),
    applicableGroup: z.string().trim().max(40).default("all"),
    allowUnappliedCredit: z.boolean().default(false),
    items: z
      .array(
        z.object({
          feeHead: z.string().trim().min(2).max(80),
          frequency: z.enum(["one_time", "monthly", "quarterly", "annual"]),
          amountPaise: z.number().int().nonnegative(),
          dueNote: z.string().trim().max(120).optional(),
        })
      )
      .min(1)
      .max(25),
  }),
  z.object({
    action: z.literal("preview_billing"),
    feePlanId: z.string().uuid(),
    periodLabel: z.string().trim().min(2).max(40),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    action: z.literal("issue_billing"),
    feePlanId: z.string().uuid(),
    periodLabel: z.string().trim().min(2).max(40),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    batchKey: z.string().trim().min(4).max(100),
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
  const [plansR, batchesR, yearsR, classesR] = await Promise.all([
    db
      .from("fee_plans")
      .select("id, academic_year_id, class_id, label, applicable_group, allow_unapplied_credit, revision_no, status, effective_from, effective_until, fee_plan_items(id, fee_head, frequency, amount_paise, due_note, sort_order)")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false }),
    db
      .from("billing_batches")
      .select("id, batch_key, label, period_label, due_date, status, total_targeted, billed_count, skipped_existing_count, total_paise, issued_at")
      .eq("school_id", guard.schoolId)
      .order("created_at", { ascending: false })
      .limit(30),
    db.from("academic_years").select("id, code, is_active").eq("school_id", guard.schoolId).order("starts_on", { ascending: false }),
    db.from("classes").select("id, name").eq("school_id", guard.schoolId).order("sort_order", { ascending: true }),
  ]);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      plans: plansR.data ?? [],
      batches: batchesR.data ?? [],
      academicYears: yearsR.data ?? [],
      classes: classesR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireFinanceApi(
    request,
    ["fees.generate", "finance.plan.manage"],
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

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const actor = guard.identity.profile!.id;

  if (parsed.data.action === "create_plan") {
    const { data: plan, error: pErr } = await admin
      .from("fee_plans")
      .insert({
        school_id: guard.schoolId,
        academic_year_id: parsed.data.academicYearId,
        class_id: parsed.data.classId,
        label: parsed.data.label,
        applicable_group: parsed.data.applicableGroup,
        allow_unapplied_credit: parsed.data.allowUnappliedCredit,
        status: "approved",
        created_by: actor,
      })
      .select("id, label, status")
      .single();
    if (pErr || !plan) {
      return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not create fee plan.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    await admin.from("fee_plan_items").insert(
      parsed.data.items.map((it, idx) => ({
        school_id: guard.schoolId,
        fee_plan_id: plan.id,
        fee_head: it.feeHead,
        frequency: it.frequency,
        amount_paise: it.amountPaise,
        due_note: it.dueNote ?? null,
        sort_order: idx,
      }))
    );
    return privateJson({ success: true, requestId: guard.requestId, plan }, 201, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "apply_adjustment") {
    const { data: inv } = await admin
      .from("invoices")
      .select("id, total_paise, concession_paise, state")
      .eq("school_id", guard.schoolId)
      .eq("id", parsed.data.invoiceId)
      .maybeSingle();
    if (!inv || inv.state === "void") {
      return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Eligible invoice not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }
    const sign = parsed.data.kind === "fine" ? "debit" : "credit";
    const { data: adj, error: aErr } = await admin
      .from("invoice_adjustments")
      .insert({
        school_id: guard.schoolId,
        invoice_id: inv.id,
        kind: parsed.data.kind,
        sign,
        amount_paise: parsed.data.amountPaise,
        reason: parsed.data.reason,
        status: "applied",
        created_by: actor,
        applied_at: new Date().toISOString(),
      })
      .select("id, kind, sign, amount_paise, status")
      .single();
    if (aErr || !adj) return privateJson(errorEnvelope({ code: "ADJUSTMENT_FAILED", message: "Could not apply adjustment.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);

    if (sign === "credit") {
      const nextConc = Math.min(Number(inv.total_paise), Number(inv.concession_paise ?? 0) + parsed.data.amountPaise);
      await admin.from("invoices").update({ concession_paise: nextConc }).eq("id", inv.id).eq("school_id", guard.schoolId);
    } else {
      await admin.from("invoices").update({ total_paise: Number(inv.total_paise) + parsed.data.amountPaise }).eq("id", inv.id).eq("school_id", guard.schoolId);
    }
    return privateJson({ success: true, requestId: guard.requestId, adjustment: adj }, 201, guard.requestId, guard.routeCtx);
  }

  // Preview or Issue billing batch (idempotent by billing_key per student + period!)
  const { data: plan } = await admin
    .from("fee_plans")
    .select("id, academic_year_id, class_id, label, fee_plan_items(fee_head, amount_paise, due_note)")
    .eq("school_id", guard.schoolId)
    .eq("id", parsed.data.feePlanId)
    .maybeSingle();

  if (!plan) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Fee plan not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }

  const items = (plan.fee_plan_items ?? []) as Array<{ fee_head: string; amount_paise: number; due_note: string | null }>;
  const unitTotal = items.reduce((s, x) => s + Number(x.amount_paise ?? 0), 0);

  const { data: enrolments } = await admin
    .from("enrolments")
    .select("student_id")
    .eq("school_id", guard.schoolId)
    .eq("academic_year_id", plan.academic_year_id)
    .eq("class_id", plan.class_id)
    .eq("status", "active");

  const studentIds = Array.from(new Set((enrolments ?? []).map((e: { student_id: string }) => e.student_id)));
  const periodSlug = parsed.data.periodLabel.toUpperCase().replace(/[^A-Z0-9]+/g, "-");

  const candidateKeys = studentIds.map((sid) => `PLAN-${plan.academic_year_id.slice(0, 8)}-${plan.class_id.slice(0, 8)}-${periodSlug}-${sid}`);
  const { data: existingInvs } = candidateKeys.length
    ? await admin.from("invoices").select("billing_key").eq("school_id", guard.schoolId).in("billing_key", candidateKeys)
    : { data: [] as Array<{ billing_key: string }> };
  const existingSet = new Set((existingInvs ?? []).map((i) => i.billing_key));

  const toBillIds = studentIds.filter((_, idx) => !existingSet.has(candidateKeys[idx]));
  const preview = {
    feePlanId: plan.id,
    periodLabel: parsed.data.periodLabel,
    totalTargeted: studentIds.length,
    toBillCount: toBillIds.length,
    skippedExistingCount: studentIds.length - toBillIds.length,
    unitTotalPaise: unitTotal,
    totalToIssuePaise: toBillIds.length * unitTotal,
    heads: items.map((x) => ({ feeHead: x.fee_head, amountPaise: Number(x.amount_paise) })),
  };

  if (parsed.data.action === "preview_billing") {
    return privateJson({ success: true, requestId: guard.requestId, preview }, 200, guard.requestId, guard.routeCtx);
  }

  // Issue idempotently (safe re-run skips already billed students via UNIQUE(school_id, billing_key)!)
  const { data: batch } = await admin
    .from("billing_batches")
    .upsert(
      {
        school_id: guard.schoolId,
        academic_year_id: plan.academic_year_id,
        class_id: plan.class_id,
        fee_plan_id: plan.id,
        batch_key: parsed.data.batchKey,
        label: `${plan.label} — ${parsed.data.periodLabel}`,
        period_label: parsed.data.periodLabel,
        due_date: parsed.data.dueDate,
        status: "running",
        total_targeted: studentIds.length,
        created_by: actor,
      },
      { onConflict: "school_id,batch_key" }
    )
    .select("id")
    .single();

  let billedCount = 0;
  let totalIssuedPaise = 0;
  for (const sid of toBillIds) {
    let debtorId: string | null = null;
    const { data: exD } = await admin
      .from("debtor_accounts")
      .select("id")
      .eq("school_id", guard.schoolId)
      .eq("student_id", sid)
      .maybeSingle();
    if (exD) debtorId = exD.id;
    else {
      const { data: newD } = await admin
        .from("debtor_accounts")
        .insert({ school_id: guard.schoolId, student_id: sid })
        .select("id")
        .single();
      debtorId = newD?.id ?? null;
    }
    if (!debtorId) continue;

    const bKey = `PLAN-${plan.academic_year_id.slice(0, 8)}-${plan.class_id.slice(0, 8)}-${periodSlug}-${sid}`;
    const { data: inv, error: invErr } = await admin
      .from("invoices")
      .insert({
        school_id: guard.schoolId,
        debtor_id: debtorId,
        academic_year_id: plan.academic_year_id,
        billing_batch_id: batch?.id ?? null,
        fee_plan_id: plan.id,
        source_type: "plan",
        billing_key: bKey,
        period_label: parsed.data.periodLabel,
        description: `${plan.label} (${parsed.data.periodLabel})`,
        due_date: parsed.data.dueDate,
        total_paise: unitTotal,
        concession_paise: 0,
        state: "open",
      })
      .select("id")
      .single();

    if (invErr || !inv) continue;
    await admin.from("invoice_lines").insert(
      items.map((it) => ({
        school_id: guard.schoolId,
        invoice_id: inv.id,
        fee_head: it.fee_head,
        description: it.due_note ?? null,
        amount_paise: Number(it.amount_paise),
      }))
    );
    billedCount++;
    totalIssuedPaise += unitTotal;
  }

  if (batch?.id) {
    await admin
      .from("billing_batches")
      .update({
        status: "completed",
        billed_count: billedCount,
        skipped_existing_count: studentIds.length - toBillIds.length,
        total_paise: totalIssuedPaise,
        issued_at: new Date().toISOString(),
        summary: preview,
      })
      .eq("id", batch.id);
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      batchId: batch?.id ?? null,
      billedCount,
      skippedExistingCount: studentIds.length - toBillIds.length,
      totalIssuedPaise,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
