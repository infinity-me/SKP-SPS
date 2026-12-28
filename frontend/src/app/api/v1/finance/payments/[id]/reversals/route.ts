import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const ReversalBodySchema = z.object({
  reason: z.string().trim().min(5).max(400),
  allocations: z.array(z.object({ invoiceId: z.string().uuid(), amountPaise: z.number().int().positive() })).min(1).max(20),
});

/**
 * Dedicated contract alias: `POST /api/v1/finance/payments/[id]/reversals`
 * Creates an invoice-scoped partial multi-invoice reversal request for distinct approval.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireFinanceApi(request, ["fees.reverse", "fees.verify"], {
    requireAal2: true,
    requireLiveFinance: true,
  });
  if (!guard.ok) return guard.response;

  const parsed = ReversalBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Provide a reason and invoice allocation amounts.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const total = parsed.data.allocations.reduce((s, a) => s + a.amountPaise, 0);
  const { data: rev, error } = await admin
    .from("reversals")
    .insert({
      school_id: guard.schoolId,
      payment_id: id,
      reason: parsed.data.reason,
      amount_paise: total,
      status: "requested",
      created_by: guard.identity.profile!.id,
    })
    .select("id, status, amount_paise")
    .single();
  if (error || !rev) {
    return privateJson(errorEnvelope({ code: "CREATE_FAILED", message: "Could not create reversal request.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }

  await admin.from("reversal_allocations").insert(
    parsed.data.allocations.map((a) => ({
      school_id: guard.schoolId,
      reversal_id: rev.id,
      invoice_id: a.invoiceId,
      amount_paise: a.amountPaise,
    }))
  );

  return privateJson({ success: true, requestId: guard.requestId, reversal: rev }, 201, guard.requestId, guard.routeCtx);
}
