import {
  createPhase3AdminClient,
  resolvePrimarySchoolId,
  sha256Hex,
} from "@/lib/phase3/server-db";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface VerifiedApplicantScope {
  ok: true;
  schoolId: string;
  tokenHash: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any>;
  application: {
    id: string;
    referenceCode: string;
    applicantName: string;
    status: string;
    academicYearId: string;
    targetClassId: string;
    paymentRequiredPaise: number;
    paymentVerifiedAt: string | null;
  };
}

export type ApplicantScopeResult =
  | VerifiedApplicantScope
  | { ok: false; status: number; message: string };

/**
 * Verifies an applicant's short-lived, revocable, application-only finance scope.
 * Requires BOTH opaque `referenceCode` AND private expiring `accessToken`.
 * Neutral 403 on every failure path (missing, wrong, expired, revoked, locked out).
 * Increments failed_attempts on mismatch to prevent brute-forcing.
 */
export async function verifyApplicantFinanceScope(
  referenceCode: string,
  accessToken: string
): Promise<ApplicantScopeResult> {
  const admin = createPhase3AdminClient();
  if (!admin) {
    return { ok: false, status: 503, message: "Application fee service is currently unavailable." };
  }
  const schoolId = await resolvePrimarySchoolId(admin);
  if (!schoolId) {
    return { ok: false, status: 503, message: "School configuration is currently unavailable." };
  }

  const refUpper = String(referenceCode ?? "").trim().toUpperCase();
  const cleanTok = String(accessToken ?? "").trim();
  if (refUpper.length < 4 || cleanTok.length < 20) {
    return { ok: false, status: 422, message: "Enter both your application reference and private tracking code." };
  }

  const neutralMsg =
    "We could not match that reference and tracking code, or the code has expired. Please contact the school office.";

  const { data: app } = await admin
    .from("applications")
    .select(
      "id, reference_code, applicant_name, status, academic_year_id, target_class_id, payment_required_paise, payment_verified_at"
    )
    .eq("school_id", schoolId)
    .eq("reference_code", refUpper)
    .maybeSingle();

  if (!app) {
    return { ok: false, status: 403, message: neutralMsg };
  }

  const tokenHash = await sha256Hex(cleanTok);
  const { data: tok } = await admin
    .from("application_access_tokens")
    .select("id, token_hash, expires_at, revoked_at, failed_attempts, max_attempts")
    .eq("school_id", schoolId)
    .eq("application_id", app.id)
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (
    !tok ||
    tok.revoked_at ||
    Number(tok.failed_attempts ?? 0) >= Number(tok.max_attempts ?? 10) ||
    new Date(tok.expires_at).getTime() <= Date.now()
  ) {
    if (!tok) {
      const { data: activeToks } = await admin
        .from("application_access_tokens")
        .select("id, failed_attempts")
        .eq("school_id", schoolId)
        .eq("application_id", app.id)
        .is("revoked_at", null);
      if (Array.isArray(activeToks)) {
        await Promise.all(
          activeToks.map((t) =>
            admin
              .from("application_access_tokens")
              .update({ failed_attempts: Number(t.failed_attempts ?? 0) + 1 })
              .eq("id", t.id)
          )
        );
      }
    }
    return { ok: false, status: 403, message: neutralMsg };
  }

  return {
    ok: true,
    schoolId,
    tokenHash,
    admin,
    application: {
      id: app.id,
      referenceCode: app.reference_code,
      applicantName: app.applicant_name,
      status: app.status,
      academicYearId: app.academic_year_id,
      targetClassId: app.target_class_id,
      paymentRequiredPaise: Number(app.payment_required_paise ?? 0),
      paymentVerifiedAt: app.payment_verified_at,
    },
  };
}
