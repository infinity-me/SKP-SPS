import { NextRequest, NextResponse } from "next/server";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { getOpsAdminClient, sha256HexServer } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { buildPublicCertificateProjection } = opsDomain;

/**
 * Minimal public certificate verification endpoint (P7-J / D19).
 * - Uses ONLY opaque unguessable verification code (hashed with SHA-256).
 * - NEVER returns student name, DOB, phone, student ID, PDF URL, or issuer credential!
 * - Non-indexed (`X-Robots-Tag: noindex`), `Cache-Control: no-store`.
 */
export async function GET(request: NextRequest) {
  const code = (request.nextUrl.searchParams.get("code") || "").trim();
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (!/^[a-f0-9]{48}$/i.test(code)) {
    return NextResponse.json(buildPublicCertificateProjection(null), { status: 404, headers });
  }
  const admin = getOpsAdminClient();
  if (!admin) {
    return NextResponse.json({ valid: false, status: "unavailable", message: "Verification is temporarily unavailable." }, { status: 503, headers });
  }
  const hash = await sha256HexServer(code.toLowerCase());
  const { data } = await admin
    .from("issued_certificates")
    .select("certificate_type, issued_on, revoked_at")
    .eq("verification_code_hash", hash)
    .maybeSingle();

  const projection = buildPublicCertificateProjection(
    data ? { certificateType: data.certificate_type, issuedOn: data.issued_on, revokedAt: data.revoked_at } : null
  );
  return NextResponse.json(projection, { status: data ? 200 : 404, headers });
}
