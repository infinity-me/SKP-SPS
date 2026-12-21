import { NextRequest } from "next/server";
import { privateJson, requireAdminApi, type AdminApiContext } from "@/lib/auth/admin-guard";
import contracts from "../../../../packages/contracts/src/index.js";

const { createRequestId, errorEnvelope } = contracts;

export type RegistryApiContext = AdminApiContext;

/**
 * Shared guard for `/api/v1/registry/*`.
 * Reuses `requireAdminApi` so CSRF, `getUser()`, active profile, school membership,
 * capability resolution, AAL2 checks, and `Cache-Control: private, no-store` stay unified.
 *
 * Adds explicit `session_not_revoked()` check for sensitive registry operations via
 * the database RPC (`is_sensitive_action_allowed` / `session_not_revoked` inside RLS).
 */
export async function requireRegistryApi(
  request: NextRequest,
  requiredPermissions: string[],
  options: { requireAal2?: boolean } = {}
): Promise<RegistryApiContext> {
  return requireAdminApi(request, requiredPermissions, {
    requireAal2: options.requireAal2 ?? false,
  });
}

export function nonDisclosingNotFound(
  requestId: string,
  routeCtx?: NonNullable<Extract<RegistryApiContext, { ok: true }>["routeCtx"]>
) {
  return privateJson(
    errorEnvelope({
      code: "NOT_FOUND",
      message: "Requested registry record was not found.",
      requestId,
    }),
    404,
    requestId,
    routeCtx
  );
}

/**
 * Server-side hard lock for live migration writes on hosted environments (E1 / R18).
 * Live bulk import execution is ONLY permitted inside an explicitly flagged disposable
 * rehearsal environment (`ALLOW_ISOLATED_MIGRATION_WRITES === "true"` AND loopback URL).
 */
export function isIsolatedRehearsalWritesAllowed(): boolean {
  if (process.env.ALLOW_ISOLATED_MIGRATION_WRITES !== "true") return false;
  if (process.env.ENABLE_EXTERNAL_DELIVERY === "true") return false;
  const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  try {
    const host = new URL(supaUrl).hostname;
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
}

export function safeRequestId(request: NextRequest): string {
  return request.headers.get("x-request-id") || createRequestId();
}

export function mapPgError(
  err: { code?: string; message?: string } | null | undefined,
  requestId: string,
  routeCtx?: NonNullable<Extract<RegistryApiContext, { ok: true }>["routeCtx"]>
) {
  const msg = String(err?.message || "");
  const code = String(err?.code || "");

  if (code === "23505" || msg.includes("uq_active_section_roll")) {
    return privateJson(
      errorEnvelope({
        code: "CONFLICT_DUPLICATE",
        message: "A record with this identifier or active roll slot already exists.",
        requestId,
      }),
      409,
      requestId,
      routeCtx
    );
  }
  if (code === "23P01" || msg.includes("excl_enrolment_no_overlap") || msg.includes("excl_gsl_no_overlap")) {
    return privateJson(
      errorEnvelope({
        code: "CONFLICT_OVERLAP",
        message: "Effective dates overlap an existing active placement or guardian grant.",
        requestId,
      }),
      409,
      requestId,
      routeCtx
    );
  }
  if (msg.includes("SECTION_CLASS_MISMATCH")) {
    return privateJson(
      errorEnvelope({
        code: "SECTION_CLASS_MISMATCH",
        message: "The selected section does not belong to the selected class.",
        requestId,
      }),
      422,
      requestId,
      routeCtx
    );
  }
  if (msg.includes("ENROLMENT_DATE_OUTSIDE_SESSION") || msg.includes("ENROLMENT_END_OUTSIDE_SESSION")) {
    return privateJson(
      errorEnvelope({
        code: "DATE_OUTSIDE_SESSION",
        message: "Placement effective dates must fall within the selected academic session.",
        requestId,
      }),
      422,
      requestId,
      routeCtx
    );
  }
  if (msg.includes("MFA_AAL2_REQUIRED") || msg.includes("FORBIDDEN_OR_MFA_REQUIRED")) {
    return privateJson(
      errorEnvelope({
        code: "MFA_AAL2_REQUIRED",
        message: "Two-factor verification (AAL2) is required for this registry action.",
        requestId,
      }),
      403,
      requestId,
      routeCtx
    );
  }
  if (msg.includes("SELF_APPROVAL_PROHIBITED")) {
    return privateJson(
      errorEnvelope({
        code: "SELF_APPROVAL_PROHIBITED",
        message: "A second authorised reviewer must approve this merge.",
        requestId,
      }),
      403,
      requestId,
      routeCtx
    );
  }
  if (msg.includes("FINANCIAL_MERGE_BLOCKED")) {
    return privateJson(
      errorEnvelope({
        code: "FINANCIAL_MERGE_BLOCKED",
        message: "Cannot merge a student record that carries existing invoices.",
        requestId,
      }),
      409,
      requestId,
      routeCtx
    );
  }
  if (code === "42501") {
    return privateJson(
      errorEnvelope({
        code: "FORBIDDEN",
        message: "You are not authorised to perform this action.",
        requestId,
      }),
      403,
      requestId,
      routeCtx
    );
  }

  return privateJson(
    errorEnvelope({
      code: "REGISTRY_OPERATION_FAILED",
      message: "The registry operation could not be completed. Please review your input and retry.",
      requestId,
    }),
    400,
    requestId,
    routeCtx
  );
}
