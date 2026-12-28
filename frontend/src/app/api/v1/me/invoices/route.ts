import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import financeDomain from "../../../../../../../packages/domain/src/finance.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { resolveAuthorizedChildren, resolveServerIdentity } from "@/lib/auth/identity";
import { asFinanceClient, isLiveFinanceEnabled } from "@/server/finance/db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;
const { computeAgeingBucket } = financeDomain;

/**
 * Authenticated Family / Student fee summary (`GET /api/v1/me/invoices?studentId=<uuid>`).
 * Strictly enforces own-student profile OR active, verified, non-revoked guardian `finance` scope.
 * Never returns ₹0 / "Paid" on an error path!
 */
export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    return privateJson(
      errorEnvelope({ code: "AUTH_UNCONFIGURED", message: "Service unavailable.", requestId }),
      503,
      requestId
    );
  }

  const identity = await resolveServerIdentity(routeCtx.supabase);
  if (!identity.ok) {
    return privateJson(
      errorEnvelope({ code: identity.code, message: identity.message, requestId }),
      identity.status,
      requestId,
      routeCtx
    );
  }

  if (!identity.profile) {
    return privateJson(
      { success: true, requestId, liveFinanceEnabled: isLiveFinanceEnabled(), children: [], selectedStudentId: null, invoices: [], claims: [], receipts: [], summary: null },
      200,
      requestId,
      routeCtx
    );
  }

  const db = asFinanceClient(routeCtx.supabase);
  const guardianChildren = await resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id);
  const financeChildren = guardianChildren.filter((c) => Array.isArray(c.scopes) && c.scopes.includes("finance"));

  // Check if user also holds an own-student record
  const { data: ownStudent } = await db
    .from("students")
    .select("id, school_id, full_name, admission_no, status")
    .eq("profile_id", identity.profile.id)
    .maybeSingle();

  const eligibleStudents: Array<{ studentId: string; schoolId: string; fullName: string; admissionNo: string; relationship: string }> = [];
  if (ownStudent) {
    eligibleStudents.push({
      studentId: ownStudent.id,
      schoolId: ownStudent.school_id,
      fullName: ownStudent.full_name,
      admissionNo: ownStudent.admission_no,
      relationship: "self",
    });
  }
  for (const child of financeChildren) {
    if (!eligibleStudents.some((s) => s.studentId === child.studentId)) {
      eligibleStudents.push({
        studentId: child.studentId,
        schoolId: child.schoolId,
        fullName: child.fullName,
        admissionNo: child.admissionNo,
        relationship: child.relationship,
      });
    }
  }

  const requestedId = request.nextUrl.searchParams.get("studentId");

  if (eligibleStudents.length === 0) {
    if (requestedId) {
      return privateJson(
        errorEnvelope({
          code: "FORBIDDEN",
          message: "You do not have active fee-viewing access for the requested student.",
          requestId,
        }),
        403,
        requestId,
        routeCtx
      );
    }
    return privateJson(
      {
        success: true,
        requestId,
        liveFinanceEnabled: isLiveFinanceEnabled(),
        students: [],
        selectedStudentId: null,
        summary: null,
        invoices: [],
        claims: [],
        receipts: [],
      },
      200,
      requestId,
      routeCtx
    );
  }

  const selected = requestedId
    ? eligibleStudents.find((s) => s.studentId === requestedId)
    : eligibleStudents[0];

  if (!selected) {
    return privateJson(
      errorEnvelope({
        code: "FORBIDDEN",
        message: "You do not have active fee-viewing access for the requested student.",
        requestId,
      }),
      403,
      requestId,
      routeCtx
    );
  }

  // Look up debtor account scoped strictly to selected student & school
  const { data: debtor, error: debtorErr } = await db
    .from("debtor_accounts")
    .select("id")
    .eq("school_id", selected.schoolId)
    .eq("student_id", selected.studentId)
    .maybeSingle();

  if (debtorErr) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Unable to load fee balances right now. Please try again.", requestId }),
      503,
      requestId,
      routeCtx
    );
  }

  if (!debtor) {
    return privateJson(
      {
        success: true,
        requestId,
        liveFinanceEnabled: isLiveFinanceEnabled(),
        students: eligibleStudents,
        selectedStudentId: selected.studentId,
        summary: {
          dueNowPaise: 0,
          awaitingVerificationPaise: 0,
          confirmedPaidPaise: 0,
          creditAvailablePaise: 0,
        },
        invoices: [],
        claims: [],
        receipts: [],
      },
      200,
      requestId,
      routeCtx
    );
  }

  const todayIso = getSchoolTodayIso();
  const [invRes, payRes, allocRes, revAllocRes, creditUsageRes, instrRes] = await Promise.all([
    db
      .from("invoices")
      .select("id, billing_key, academic_year_id, due_date, total_paise, concession_paise, state, source_type, period_label, description, invoice_lines(id, fee_head, description, amount_paise)")
      .eq("school_id", selected.schoolId)
      .eq("debtor_id", debtor.id)
      .order("due_date", { ascending: true }),
    db
      .from("payments")
      .select("id, mode, amount_paise, unapplied_credit_paise, settled_at, posted_at, reference_masked")
      .eq("school_id", selected.schoolId)
      .eq("debtor_id", debtor.id)
      .order("posted_at", { ascending: false }),
    db.from("payment_allocations").select("invoice_id, amount_paise, payment_id").eq("school_id", selected.schoolId),
    db
      .from("reversal_allocations")
      .select("invoice_id, amount_paise, reversals!inner(posted_at)")
      .eq("school_id", selected.schoolId),
    db
      .from("debtor_credit_usages")
      .select("usage_type, invoice_id, amount_paise")
      .eq("school_id", selected.schoolId)
      .eq("debtor_id", debtor.id),
    db
      .from("payment_instructions")
      .select("id, instruction_ref, status, expires_at, amount_paise")
      .eq("school_id", selected.schoolId)
      .eq("debtor_id", debtor.id),
  ]);

  if (invRes.error || payRes.error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Unable to load fee records right now. Please try again.", requestId }),
      503,
      requestId,
      routeCtx
    );
  }

  const invoicesRaw = invRes.data ?? [];
  const invoiceIds = new Set(invoicesRaw.map((i: { id: string }) => i.id));
  const paymentsRaw = payRes.data ?? [];
  const paymentIds = paymentsRaw.map((p: { id: string }) => p.id);
  const instrIds = (instrRes.data ?? []).map((i: { id: string }) => i.id);

  const [claimsRes, receiptsRes] = await Promise.all([
    instrIds.length > 0
      ? db
          .from("payment_claims")
          .select("id, instruction_id, tracking_code, amount_paise, transfer_date, method, status, review_reason, clarification_note, created_at, version")
          .eq("school_id", selected.schoolId)
          .in("instruction_id", instrIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as unknown[], error: null }),
    paymentIds.length > 0
      ? db
          .from("receipts")
          .select("id, payment_id, series, serial, issued_at, snapshot")
          .eq("school_id", selected.schoolId)
          .in("payment_id", paymentIds)
          .order("issued_at", { ascending: false })
      : Promise.resolve({ data: [] as unknown[], error: null }),
  ]);

  const paidByInv = new Map<string, number>();
  for (const a of (allocRes.data ?? []) as Array<{ invoice_id: string; amount_paise: number }>) {
    if (!invoiceIds.has(a.invoice_id)) continue;
    paidByInv.set(a.invoice_id, (paidByInv.get(a.invoice_id) ?? 0) + Number(a.amount_paise ?? 0));
  }
  for (const cu of (creditUsageRes.data ?? []) as Array<{ usage_type: string; invoice_id: string | null; amount_paise: number }>) {
    if (cu.usage_type === "applied_to_invoice" && cu.invoice_id && invoiceIds.has(cu.invoice_id)) {
      paidByInv.set(cu.invoice_id, (paidByInv.get(cu.invoice_id) ?? 0) + Number(cu.amount_paise ?? 0));
    }
  }
  for (const ra of (revAllocRes.data ?? []) as unknown as Array<{ invoice_id: string; amount_paise: number; reversals?: { posted_at: string | null } | Array<{ posted_at: string | null }> }>) {
    const posted = Array.isArray(ra.reversals) ? ra.reversals[0]?.posted_at : ra.reversals?.posted_at;
    if (!invoiceIds.has(ra.invoice_id) || !posted) continue;
    paidByInv.set(ra.invoice_id, Math.max(0, (paidByInv.get(ra.invoice_id) ?? 0) - Number(ra.amount_paise ?? 0)));
  }

  let dueNowPaise = 0;
  const invoices = invoicesRaw.map((inv: {
    id: string;
    billing_key: string;
    due_date: string;
    total_paise: number;
    concession_paise: number;
    state: string;
    source_type: string;
    period_label: string | null;
    description: string | null;
    invoice_lines?: Array<{ id: string; fee_head: string; description: string | null; amount_paise: number }>;
  }) => {
    const netCharge = Math.max(0, Number(inv.total_paise) - Number(inv.concession_paise ?? 0));
    const netPaid = paidByInv.get(inv.id) ?? 0;
    const balance = inv.state === "void" ? 0 : Math.max(0, netCharge - netPaid);
    if (inv.state !== "void") dueNowPaise += balance;
    return {
      id: inv.id,
      billingKey: inv.billing_key,
      periodLabel: inv.period_label,
      description: inv.description,
      sourceType: inv.source_type,
      dueDate: inv.due_date,
      totalPaise: Number(inv.total_paise),
      concessionPaise: Number(inv.concession_paise ?? 0),
      netChargePaise: netCharge,
      netPaidPaise: netPaid,
      balancePaise: balance,
      state: inv.state,
      overdue: inv.state !== "void" && balance > 0 && inv.due_date < todayIso,
      ageingBucket: inv.state !== "void" && balance > 0 ? computeAgeingBucket(inv.due_date, todayIso) : "current",
      lines: inv.invoice_lines ?? [],
    };
  });

  const claimsList = (claimsRes.data ?? []) as Array<{ status: string; amount_paise: number }>;
  const awaitingVerificationPaise = claimsList
    .filter((c) => ["submitted", "reviewing", "clarification"].includes(c.status))
    .reduce((acc, c) => acc + Number(c.amount_paise ?? 0), 0);

  const confirmedPaidPaise = paymentsRaw.reduce((acc: number, p: { amount_paise: number }) => acc + Number(p.amount_paise ?? 0), 0);
  const grossUnapplied = paymentsRaw.reduce((acc: number, p: { unapplied_credit_paise: number }) => acc + Number(p.unapplied_credit_paise ?? 0), 0);
  const usedUnapplied = ((creditUsageRes.data ?? []) as Array<{ amount_paise: number }>).reduce((acc, u) => acc + Number(u.amount_paise ?? 0), 0);
  const creditAvailablePaise = Math.max(0, grossUnapplied - usedUnapplied);

  return privateJson(
    {
      success: true,
      requestId,
      liveFinanceEnabled: isLiveFinanceEnabled(),
      asOfDateIst: todayIso,
      students: eligibleStudents,
      selectedStudentId: selected.studentId,
      debtorId: debtor.id,
      summary: {
        dueNowPaise,
        awaitingVerificationPaise,
        confirmedPaidPaise,
        creditAvailablePaise,
      },
      invoices,
      claims: claimsRes.data ?? [],
      receipts: (receiptsRes.data ?? []).map((r: unknown) => {
        const rr = r as { id: string; series: string; serial: number; issued_at: string; snapshot: Record<string, unknown> };
        return {
          id: rr.id,
          series: rr.series,
          serial: rr.serial,
          receiptNumber: (rr.snapshot?.receiptNumber as string) || `${rr.series}-${String(rr.serial).padStart(6, "0")}`,
          issuedAt: rr.issued_at,
          amountPaise: Number(rr.snapshot?.amountPaise ?? 0),
          mode: String(rr.snapshot?.mode ?? "bank_transfer"),
          maskedRef: String(rr.snapshot?.maskedRef ?? ""),
        };
      }),
    },
    200,
    requestId,
    routeCtx
  );
}
