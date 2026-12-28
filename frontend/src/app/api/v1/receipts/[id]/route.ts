import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import {
  hasSchoolCapability,
  resolveAuthorizedChildren,
  resolveServerIdentity,
} from "@/lib/auth/identity";
import { verifyApplicantFinanceScope } from "@/server/finance/applicant-scope";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

/**
 * Private immutable receipt retrieval (`GET /api/v1/receipts/[id]`).
 * Supports:
 *  - Authenticated student (own receipt) or verified financial guardian (linked child only)
 *  - Authenticated finance staff (`fees.read` / `fees.verify` / `fees.collect` / `reports.management`)
 *  - Verified applicant via `x-skp-app-ref` + `x-skp-app-token` headers (ZERO tokens in URLs!)
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Receipt not found.", requestId }), 404, requestId);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Receipt service unavailable.", requestId }), 503, requestId);

  const { data: receipt } = await admin
    .from("receipts")
    .select("id, school_id, payment_id, series, serial, snapshot, issued_at")
    .eq("id", id)
    .maybeSingle();

  if (!receipt) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Receipt not found.", requestId }), 404, requestId);
  }

  const { data: payment } = await admin
    .from("payments")
    .select("id, debtor_id, mode, amount_paise, unapplied_credit_paise, settled_at, posted_at, reference_masked")
    .eq("id", receipt.payment_id)
    .maybeSingle();

  if (!payment) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Receipt not found.", requestId }), 404, requestId);
  }

  const { data: debtor } = await admin
    .from("debtor_accounts")
    .select("id, student_id, application_id")
    .eq("id", payment.debtor_id)
    .maybeSingle();

  let authorized = false;

  // Path 1: Applicant header scope (no URL tokens!)
  const appRef = request.headers.get("x-skp-app-ref");
  const appTok = request.headers.get("x-skp-app-token");
  if (appRef && appTok && debtor?.application_id) {
    const scope = await verifyApplicantFinanceScope(appRef, appTok);
    if (scope.ok && scope.application.id === debtor.application_id && scope.schoolId === receipt.school_id) {
      authorized = true;
    }
  }

  // Path 2: Authenticated user (staff / student self / active financial guardian)
  const routeCtx = createSupabaseRouteClient(request);
  if (!authorized && routeCtx) {
    const identity = await resolveServerIdentity(routeCtx.supabase);
    if (identity.ok && identity.profile) {
      const isFinanceStaff =
        hasSchoolCapability(identity, receipt.school_id, "fees.verify") ||
        hasSchoolCapability(identity, receipt.school_id, "fees.collect") ||
        hasSchoolCapability(identity, receipt.school_id, "reports.management") ||
        hasSchoolCapability(identity, receipt.school_id, "fees.refund") ||
        hasSchoolCapability(identity, receipt.school_id, "fees.reverse");
      if (isFinanceStaff) {
        authorized = true;
      } else if (debtor?.student_id) {
        const { data: own } = await admin
          .from("students")
          .select("id")
          .eq("id", debtor.student_id)
          .eq("profile_id", identity.profile.id)
          .maybeSingle();
        if (own) {
          authorized = true;
        } else {
          const children = await resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id);
          authorized = children.some(
            (c) => c.studentId === debtor.student_id && c.schoolId === receipt.school_id && c.scopes.includes("finance")
          );
        }
      }
    }
  }

  if (!authorized) {
    return privateJson(
      errorEnvelope({ code: "FORBIDDEN", message: "You do not have permission to view this receipt.", requestId }),
      403,
      requestId
    );
  }

  const [{ data: school }, { data: reversals }, { data: refunds }] = await Promise.all([
    admin
      .from("school_settings_public")
      .select("school_name, village, road, block_city, district, state, pin_code, phone, email")
      .eq("school_id", receipt.school_id)
      .maybeSingle(),
    admin
      .from("reversals")
      .select("id, amount_paise, reason, status, posted_at")
      .eq("school_id", receipt.school_id)
      .eq("payment_id", receipt.payment_id)
      .eq("status", "posted"),
    admin
      .from("refunds")
      .select("id, amount_paise, reason, status, bank_debited_at")
      .eq("school_id", receipt.school_id)
      .eq("payment_id", receipt.payment_id)
      .eq("status", "refunded"),
  ]);

  return privateJson(
    {
      success: true,
      requestId,
      receipt: {
        id: receipt.id,
        series: receipt.series,
        serial: receipt.serial,
        issuedAt: receipt.issued_at,
        snapshot: receipt.snapshot,
        school: school ?? null,
        linkedReversals: reversals ?? [],
        linkedRefunds: refunds ?? [],
      },
    },
    200,
    requestId,
    routeCtx ?? undefined
  );
}
