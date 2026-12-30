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

  // §2.4: Establish eligible applicant header pair OR valid authenticated identity BEFORE
  // touching the server-key client or fetching any receipt record.
  // Anonymous requests ALWAYS receive a uniform private, no-store 403 regardless of whether
  // SUPABASE_SECRET_KEY is configured; 503 is reserved strictly for genuine dependency failure
  // during eligible access.
  const appRef = request.headers.get("x-skp-app-ref")?.trim() || "";
  const appTok = request.headers.get("x-skp-app-token")?.trim() || "";
  const hasApplicantHeaders = Boolean(appRef && appTok);

  const routeCtx = hasApplicantHeaders ? null : createSupabaseRouteClient(request);
  const identity = routeCtx ? await resolveServerIdentity(routeCtx.supabase) : null;
  const hasAuthProfile = Boolean(identity?.ok && identity.profile);

  if (!hasApplicantHeaders && !hasAuthProfile) {
    return privateJson(
      errorEnvelope({ code: "FORBIDDEN", message: "Sign in or provide valid application credentials to view a receipt.", requestId }),
      403,
      requestId,
      routeCtx ?? undefined
    );
  }

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Receipt service is temporarily unavailable.", requestId }),
      503,
      requestId,
      routeCtx ?? undefined
    );
  }

  // Verify applicant token strictly BEFORE reading receipt contents when using applicant path
  let applicantScope: Awaited<ReturnType<typeof verifyApplicantFinanceScope>> | null = null;
  if (hasApplicantHeaders) {
    applicantScope = await verifyApplicantFinanceScope(appRef, appTok);
    if (!applicantScope.ok) {
      return privateJson(
        errorEnvelope({ code: "FORBIDDEN", message: "Invalid or expired application tracking credentials.", requestId }),
        403,
        requestId
      );
    }
  }

  const { data: receipt, error: recErr } = await admin
    .from("receipts")
    .select("id, school_id, payment_id, series, serial, snapshot, issued_at")
    .eq("id", id)
    .maybeSingle();

  if (recErr) {
    return privateJson(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Receipt service is temporarily unavailable.", requestId }),
      503,
      requestId,
      routeCtx ?? undefined
    );
  }

  if (!receipt) {
    return privateJson(
      errorEnvelope({ code: "NOT_FOUND", message: "Receipt not found.", requestId }),
      404,
      requestId,
      routeCtx ?? undefined
    );
  }

  const { data: payment, error: payErr } = await admin
    .from("payments")
    .select("id, debtor_id, mode, amount_paise, unapplied_credit_paise, settled_at, posted_at, reference_masked")
    .eq("id", receipt.payment_id)
    .maybeSingle();

  if (payErr) {
    return privateJson(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Receipt service is temporarily unavailable.", requestId }),
      503,
      requestId,
      routeCtx ?? undefined
    );
  }

  if (!payment) {
    return privateJson(
      errorEnvelope({ code: "NOT_FOUND", message: "Receipt not found.", requestId }),
      404,
      requestId,
      routeCtx ?? undefined
    );
  }

  const { data: debtor } = await admin
    .from("debtor_accounts")
    .select("id, student_id, application_id")
    .eq("id", payment.debtor_id)
    .maybeSingle();

  let authorized = false;

  // Path 1: Pre-verified applicant header scope (no URL tokens!)
  if (applicantScope?.ok && debtor?.application_id) {
    if (applicantScope.application.id === debtor.application_id && applicantScope.schoolId === receipt.school_id) {
      authorized = true;
    }
  }

  // Path 2: Authenticated user (staff / student self / active financial guardian)
  if (!authorized && routeCtx && identity?.ok && identity.profile) {
    const isFinanceStaff =
      hasSchoolCapability(identity, receipt.school_id, "fees.verify") ||
      hasSchoolCapability(identity, receipt.school_id, "fees.collect") ||
      hasSchoolCapability(identity, receipt.school_id, "reports.management") ||
      hasSchoolCapability(identity, receipt.school_id, "fees.refund") ||
      hasSchoolCapability(identity, receipt.school_id, "fees.reverse");
    if (isFinanceStaff) {
      authorized = true;
    } else if (debtor?.student_id) {
      const allowOwnStudent =
        identity.authEntryMode === "student_id" || identity.authEntryMode === null;
      const allowGuardianChildren =
        identity.authEntryMode === "guardian_email" || identity.authEntryMode === null;
      const { data: own } = allowOwnStudent
        ? await admin
            .from("students")
            .select("id")
            .eq("id", debtor.student_id)
            .eq("school_id", receipt.school_id)
            .eq("profile_id", identity.profile.id)
            .maybeSingle()
        : { data: null };
      if (own) {
        authorized = true;
      } else if (allowGuardianChildren) {
        const children = await resolveAuthorizedChildren(routeCtx.supabase, identity.profile.id);
        authorized = children.some(
          (c) => c.studentId === debtor.student_id && c.schoolId === receipt.school_id && c.scopes.includes("finance")
        );
      }
    }
  }

  if (!authorized) {
    return privateJson(
      errorEnvelope({ code: "FORBIDDEN", message: "You do not have permission to view this receipt.", requestId }),
      403,
      requestId,
      routeCtx ?? undefined
    );
  }

  const [{ data: schoolLive }, { data: reversals }, { data: refunds }] = await Promise.all([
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

  // C5: Prefer the immutable school identity captured in receipt.snapshot at issue time!
  const snapObj = (receipt.snapshot ?? {}) as Record<string, unknown>;
  const frozenSchool =
    snapObj.schoolSnapshot && typeof snapObj.schoolSnapshot === "object"
      ? (snapObj.schoolSnapshot as Record<string, unknown>)
      : schoolLive ?? null;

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
        school: frozenSchool,
        linkedReversals: reversals ?? [],
        linkedRefunds: refunds ?? [],
      },
    },
    200,
    requestId,
    routeCtx ?? undefined
  );
}
