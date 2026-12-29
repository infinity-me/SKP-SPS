import { NextRequest, NextResponse } from "next/server";
import { getCommsAdminClient, getEffectiveDeliveryPolicy } from "@/server/comms/db";
import { processOutboxBatch } from "@/server/comms/processor";
import { createOutboxTransportDependencies } from "@/server/comms/transport-factory";

export const dynamic = "force-dynamic";

/**
 * Tightly authenticated internal outbox processor endpoint.
 * - Fails closed `503` if `OUTBOX_SCHEDULER_SECRET` is absent (no public "send now" trigger!).
 * - Supplies server-only transport factory; external sends remain strictly blocked whenever kill switches are off.
 * - Public requests can NEVER inject test doubles or bypass guards.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.OUTBOX_SCHEDULER_SECRET;
  if (!secret || secret.length < 16) {
    return NextResponse.json(
      { success: false, code: "SCHEDULER_DISABLED", message: "Outbox scheduler is disabled on this environment." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
  const supplied = request.headers.get("x-skp-scheduler-secret") || "";
  if (supplied.length !== secret.length || !timingSafeMatch(supplied, secret)) {
    return NextResponse.json(
      { success: false, code: "FORBIDDEN" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const admin = getCommsAdminClient();
  if (!admin) {
    return NextResponse.json({ success: false, code: "SERVICE_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const { data: schools } = await admin.from("schools").select("id").limit(100);
  const workerId = `worker-${crypto.randomUUID().slice(0, 8)}`;
  const results = [];
  for (const s of schools ?? []) {
    const policy = await getEffectiveDeliveryPolicy(admin, s.id);
    const deps = createOutboxTransportDependencies(admin, s.id, policy);
    const res = await processOutboxBatch(admin, {
      schoolId: s.id,
      workerId,
      batchSize: 20,
      leaseSeconds: 60,
      emailAdapter: deps.emailAdapter,
      whatsappSender: deps.whatsappSender,
      resolveEmail: deps.resolveEmail,
      resolveWhatsappPhone: deps.resolveWhatsappPhone,
    });
    results.push({ schoolId: s.id, ...res });
  }
  return NextResponse.json({ success: true, workerId, results }, { status: 200, headers: { "Cache-Control": "no-store" } });
}

function timingSafeMatch(a: string, b: string) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
