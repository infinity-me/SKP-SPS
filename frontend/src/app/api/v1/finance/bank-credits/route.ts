import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import domain from "../../../../../../../packages/domain/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import { asFinanceClient } from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { normalizeBankReference } = domain;

const ManualCreditSchema = z.object({
  destinationId: z.string().uuid(),
  settledAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountPaise: z.number().int().positive(),
  originalRef: z.string().trim().max(80).optional().or(z.literal("")),
  narration: z.string().trim().min(3).max(240),
  confirmNote: z.string().trim().min(5).max(300),
});

export async function GET(request: NextRequest) {
  const guard = await requireFinanceApi(
    request,
    ["fees.verify", "fees.collect", "finance.claim.review", "reports.management"],
    { requireAal2: true, requireLiveFinance: false }
  );
  if (!guard.ok) return guard.response;

  const db = asFinanceClient(guard.routeCtx.supabase);
  const { data: credits } = await db
    .from("bank_credits")
    .select(
      "id, destination_id, receiving_account_key, source_key, original_ref, normalized_ref, bank_narration, reference_reliable, entry_source, settled_at, amount_paise, exception_state, exception_resolution, created_at"
    )
    .eq("school_id", guard.schoolId)
    .order("settled_at", { ascending: false })
    .limit(100);

  const { data: used } = await db
    .from("payments")
    .select("credit_id")
    .eq("school_id", guard.schoolId)
    .not("credit_id", "is", null);
  const usedSet = new Set((used ?? []).map((u: { credit_id: string }) => u.credit_id));

  const items = (credits ?? []).map((c: { id: string; exception_state: string }) => ({
    ...c,
    alreadyPosted: usedSet.has(c.id),
  }));

  return privateJson({ success: true, requestId: guard.requestId, items }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const guard = await requireFinanceApi(request, ["fees.collect", "fees.verify", "finance.claim.review"], {
    requireAal2: true,
    requireLiveFinance: true,
  });
  if (!guard.ok) return guard.response;

  const parsed = ManualCreditSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Provide destination, settlement date, amount, narration, and confirmation note.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const { data: dest } = await admin
    .from("payment_destinations")
    .select("id, receiving_account_key")
    .eq("school_id", guard.schoolId)
    .eq("id", parsed.data.destinationId)
    .maybeSingle();
  if (!dest) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Destination not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

  const normRef = normalizeBankReference(parsed.data.originalRef || "");
  const refReliable = normRef.length >= 4;
  const sourceKey = refReliable
    ? `REF:${parsed.data.settledAt}:credit:${parsed.data.amountPaise}:${normRef}`
    : `MANUAL:${parsed.data.settledAt}:${parsed.data.amountPaise}:${crypto.randomUUID().slice(0, 8)}`;

  const { data: created, error } = await admin
    .from("bank_credits")
    .insert({
      school_id: guard.schoolId,
      destination_id: dest.id,
      receiving_account_key: dest.receiving_account_key,
      source_key: sourceKey,
      original_ref: parsed.data.originalRef || null,
      normalized_ref: normRef || null,
      bank_narration: parsed.data.narration,
      reference_reliable: refReliable,
      settled_at: parsed.data.settledAt,
      amount_paise: parsed.data.amountPaise,
      entry_source: "manual_statement",
      exception_state: refReliable ? "unmatched" : "dispute",
      confirm_note: parsed.data.confirmNote,
      imported_by: guard.identity.profile!.id,
    })
    .select("id, source_key, settled_at, amount_paise, reference_reliable, exception_state")
    .single();

  if (error) {
    return privateJson(
      errorEnvelope({
        code: error.code === "23505" ? "DUPLICATE_ENTRY" : "CREATE_FAILED",
        message: error.code === "23505" ? "This bank entry already exists for this receiving account." : "Could not record bank credit.",
        requestId: guard.requestId,
      }),
      error.code === "23505" ? 409 : 500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson({ success: true, requestId: guard.requestId, credit: created }, 201, guard.requestId, guard.routeCtx);
}
