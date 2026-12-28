import { NextRequest } from "next/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import { asFinanceClient } from "@/server/finance/db";

export const dynamic = "force-dynamic";

/**
 * Age-sorted Staff -> Finance -> Verify payments queue (`GET /api/v1/finance/claims`).
 * Shows reported transfer details side by side with suggested bank credits (suggestions NEVER auto-post!).
 */
export async function GET(request: NextRequest) {
  const guard = await requireFinanceApi(
    request,
    ["fees.verify", "finance.claim.review", "fees.read", "reports.management"],
    { requireAal2: true, requireLiveFinance: false }
  );
  if (!guard.ok) return guard.response;

  const db = asFinanceClient(guard.routeCtx.supabase);
  const statusFilter = request.nextUrl.searchParams.get("status");

  let query = db
    .from("payment_claims")
    .select(
      "id, instruction_id, tracking_code, original_ref, normalized_ref, transaction_id, method, amount_paise, transfer_date, proof_object_key, status, submitted_by, submitted_by_application_id, reviewed_by, review_reason, clarification_note, clarification_response, matched_credit_id, created_at, version"
    )
    .eq("school_id", guard.schoolId)
    .order("created_at", { ascending: true })
    .limit(100);

  if (statusFilter && statusFilter !== "all") {
    query = query.eq("status", statusFilter);
  }

  const [{ data: claims }, { data: credits }, { data: postedCredits }] = await Promise.all([
    query,
    db
      .from("bank_credits")
      .select("id, receiving_account_key, original_ref, normalized_ref, amount_paise, settled_at, bank_narration, reference_reliable, exception_state")
      .eq("school_id", guard.schoolId)
      .order("settled_at", { ascending: false })
      .limit(100),
    db.from("payments").select("credit_id").eq("school_id", guard.schoolId).not("credit_id", "is", null),
  ]);

  const usedSet = new Set((postedCredits ?? []).map((p: { credit_id: string }) => p.credit_id));
  const normCounts = new Map<string, number>();
  for (const c of (claims ?? []) as Array<{ normalized_ref: string; status: string }>) {
    if (c.status !== "withdrawn") {
      normCounts.set(c.normalized_ref, (normCounts.get(c.normalized_ref) ?? 0) + 1);
    }
  }

  const items = (claims ?? []).map((cl: {
    id: string;
    normalized_ref: string;
    amount_paise: number;
    matched_credit_id: string | null;
    proof_object_key: string | null;
  }) => {
    const suggestions = ((credits ?? []) as Array<{
      id: string;
      normalized_ref: string | null;
      amount_paise: number;
      settled_at: string;
      reference_reliable: boolean;
    }>)
      .filter((cr) => cr.normalized_ref && cr.normalized_ref === cl.normalized_ref)
      .map((cr) => ({
        ...cr,
        alreadyUsed: usedSet.has(cr.id),
        amountMatch: Number(cr.amount_paise) === Number(cl.amount_paise),
      }));

    return {
      ...cl,
      hasProof: Boolean(cl.proof_object_key),
      proof_object_key: undefined,
      duplicateRefCount: normCounts.get(cl.normalized_ref) ?? 0,
      suggestedCredits: suggestions,
    };
  });

  return privateJson({ success: true, requestId: guard.requestId, items }, 200, guard.requestId, guard.routeCtx);
}
