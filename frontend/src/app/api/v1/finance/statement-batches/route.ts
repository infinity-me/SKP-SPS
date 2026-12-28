import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import financeDomain from "../../../../../../../packages/domain/src/finance.js";
import { createPhase3AdminClient, sha256Hex } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFinanceApi } from "@/server/finance/guard";
import { asFinanceClient } from "@/server/finance/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { parseBankStatementCsv } = financeDomain;

const StatementActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("preview"),
    destinationId: z.string().uuid(),
    filename: z.string().trim().min(1).max(120),
    csvText: z.string().min(5).max(1000000),
    mapping: z
      .object({
        dateCol: z.number().int().min(0).optional(),
        refCol: z.number().int().min(0).optional(),
        narrationCol: z.number().int().min(0).optional(),
        creditCol: z.number().int().min(-1).optional(),
        debitCol: z.number().int().min(-1).optional(),
        amountCol: z.number().int().min(-1).optional(),
        typeCol: z.number().int().min(-1).optional(),
      })
      .optional(),
  }),
  z.object({
    action: z.literal("commit"),
    batchId: z.string().uuid(),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireFinanceApi(request, ["fees.verify", "fees.collect", "finance.claim.review"], {
    requireAal2: true,
    requireLiveFinance: false,
  });
  if (!guard.ok) return guard.response;

  const db = asFinanceClient(guard.routeCtx.supabase);
  const { data } = await db
    .from("statement_batches")
    .select("id, destination_id, receiving_account_key, filename_safe, status, total_rows, credit_rows, debit_rows, duplicate_rows, error_rows, total_credit_paise, committed_at, created_at")
    .eq("school_id", guard.schoolId)
    .order("created_at", { ascending: false })
    .limit(30);

  return privateJson({ success: true, requestId: guard.requestId, batches: data ?? [] }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const guard = await requireFinanceApi(request, ["fees.collect", "fees.verify", "finance.claim.review"], {
    requireAal2: true,
    requireLiveFinance: true,
  });
  if (!guard.ok) return guard.response;

  const parsed = StatementActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Provide a valid destination and bank statement CSV.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  const actor = guard.identity.profile!.id;

  if (parsed.data.action === "preview") {
    const { data: dest } = await admin
      .from("payment_destinations")
      .select("id, receiving_account_key")
      .eq("school_id", guard.schoolId)
      .eq("id", parsed.data.destinationId)
      .maybeSingle();

    if (!dest) {
      return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Payment destination not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }

    let result;
    try {
      result = parseBankStatementCsv(parsed.data.csvText, parsed.data.mapping);
    } catch (e) {
      return privateJson(
        errorEnvelope({ code: "MALFORMED_CSV", message: e instanceof Error ? e.message : "Could not parse CSV.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }

    // Deduplicate against ALREADY recorded bank_credits for this stable `receiving_account_key`!
    const sourceKeys = result.staged.map((r: { sourceKey: string | null }) => r.sourceKey).filter(Boolean) as string[];
    const { data: existingCredits } = sourceKeys.length
      ? await admin
          .from("bank_credits")
          .select("source_key")
          .eq("school_id", guard.schoolId)
          .eq("receiving_account_key", dest.receiving_account_key)
          .in("source_key", sourceKeys)
      : { data: [] as Array<{ source_key: string }> };

    const dupSet = new Set((existingCredits ?? []).map((x) => x.source_key));
    let duplicateRows = 0;
    const rowsWithDedup = (result.staged as Array<{
      rowNo: number;
      rowDate: string | null;
      direction: string;
      amountPaise: number | null;
      rawRef: string;
      normalizedRef: string;
      narration: string;
      sourceKey: string | null;
      status: string;
      errorMessage: string | null;
    }>).map((r) => {
      if (r.status === "ready" && r.sourceKey && dupSet.has(r.sourceKey)) {
        duplicateRows++;
        return { ...r, status: "duplicate" };
      }
      return r;
    });

    const sha = await sha256Hex(parsed.data.csvText);
    const safeFilename = parsed.data.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);

    const { data: batch, error: bErr } = await admin
      .from("statement_batches")
      .insert({
        school_id: guard.schoolId,
        destination_id: dest.id,
        receiving_account_key: dest.receiving_account_key,
        filename_safe: safeFilename,
        source_sha256: sha,
        status: "preview",
        total_rows: result.summary.totalRows,
        credit_rows: result.summary.creditRows,
        debit_rows: result.summary.debitRows,
        duplicate_rows: duplicateRows,
        error_rows: result.summary.errorRows,
        total_credit_paise: result.summary.totalCreditPaise,
        imported_by: actor,
      })
      .select("id")
      .single();

    if (bErr || !batch) {
      return privateJson(errorEnvelope({ code: "STAGE_FAILED", message: "Could not stage statement batch.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }

    if (rowsWithDedup.length > 0) {
      await admin.from("statement_rows").insert(
        rowsWithDedup.map((r: {
          rowNo: number;
          rowDate: string | null;
          direction: string;
          amountPaise: number | null;
          rawRef: string;
          normalizedRef: string;
          narration: string;
          sourceKey: string | null;
          status: string;
          errorMessage: string | null;
        }) => ({
          school_id: guard.schoolId,
          batch_id: batch.id,
          row_no: r.rowNo,
          row_date: r.rowDate,
          direction: r.direction,
          amount_paise: r.amountPaise,
          raw_ref: r.rawRef || null,
          normalized_ref: r.normalizedRef || null,
          narration: r.narration || null,
          source_key: r.sourceKey,
          status: r.status,
          error_message: r.errorMessage,
        }))
      );
    }

    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        batchId: batch.id,
        header: result.header,
        summary: { ...result.summary, duplicateRows },
        rows: rowsWithDedup,
      },
      201,
      guard.requestId,
      guard.routeCtx
    );
  }

  // Commit ready credit rows into bank_credits idempotently using UNIQUE(school_id, receiving_account_key, source_key)
  const { data: batch } = await admin
    .from("statement_batches")
    .select("id, destination_id, receiving_account_key, status")
    .eq("school_id", guard.schoolId)
    .eq("id", parsed.data.batchId)
    .maybeSingle();

  if (!batch) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Statement batch not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  if (batch.status === "committed") {
    return privateJson({ success: true, replayed: true, requestId: guard.requestId, insertedCredits: 0 }, 200, guard.requestId, guard.routeCtx);
  }

  const { data: readyRows } = await admin
    .from("statement_rows")
    .select("id, row_date, amount_paise, raw_ref, normalized_ref, narration, source_key")
    .eq("school_id", guard.schoolId)
    .eq("batch_id", batch.id)
    .eq("status", "ready");

  let insertedCredits = 0;
  let skippedDupes = 0;
  for (const row of readyRows ?? []) {
    const { error: iErr } = await admin.from("bank_credits").insert({
      school_id: guard.schoolId,
      destination_id: batch.destination_id,
      receiving_account_key: batch.receiving_account_key,
      statement_batch_id: batch.id,
      source_key: row.source_key,
      original_ref: row.raw_ref || null,
      normalized_ref: row.normalized_ref || null,
      bank_narration: row.narration || null,
      reference_reliable: Boolean(row.normalized_ref && row.normalized_ref.length >= 4),
      settled_at: row.row_date,
      amount_paise: row.amount_paise,
      entry_source: "csv_import",
      exception_state: "unmatched",
      imported_by: actor,
    });
    if (iErr) {
      if (iErr.code === "23505") {
        skippedDupes++;
        await admin.from("statement_rows").update({ status: "duplicate" }).eq("id", row.id);
      }
      continue;
    }
    insertedCredits++;
    await admin.from("statement_rows").update({ status: "committed" }).eq("id", row.id);
  }

  await admin
    .from("statement_batches")
    .update({ status: "committed", committed_by: actor, committed_at: new Date().toISOString() })
    .eq("id", batch.id);

  return privateJson(
    { success: true, replayed: false, requestId: guard.requestId, insertedCredits, skippedDuplicates: skippedDupes },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
