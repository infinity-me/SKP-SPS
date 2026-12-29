import { NextRequest, NextResponse } from "next/server";
import commsDomain from "../../../../../../../packages/domain/src/comms.js";
import { getCommsAdminClient } from "@/server/comms/db";
import {
  getEnvWhatsappConfig,
  parseWhatsappPayload,
  processWhatsappEvents,
  verifyWhatsappChallenge,
} from "@/server/comms/whatsapp-adapter";

export const dynamic = "force-dynamic";

const { verifyWhatsappWebhookSignature } = commsDomain;
const MAX_WEBHOOK_BYTES = 128 * 1024;

/**
 * Disabled-by-default Official WhatsApp Business Platform webhook.
 * Staging has no provider secrets configured -> fails closed with `503`.
 * Zero raw body/phone/token logging.
 */
export async function GET(request: NextRequest) {
  const cfg = getEnvWhatsappConfig();
  const res = verifyWhatsappChallenge(
    {
      mode: request.nextUrl.searchParams.get("hub.mode"),
      token: request.nextUrl.searchParams.get("hub.verify_token"),
      challenge: request.nextUrl.searchParams.get("hub.challenge"),
    },
    cfg
  );
  return new NextResponse(res.body, {
    status: res.status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function POST(request: NextRequest) {
  const cfg = getEnvWhatsappConfig();
  if (!cfg.appSecret || !cfg.schoolId) {
    return NextResponse.json(
      { success: false, code: "WHATSAPP_NOT_CONFIGURED", message: "WhatsApp adapter is disabled on this environment." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawBytes = new Uint8Array(await request.arrayBuffer());
  if (rawBytes.byteLength > MAX_WEBHOOK_BYTES) {
    return NextResponse.json(
      { success: false, code: "PAYLOAD_TOO_LARGE" },
      { status: 413, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sig = request.headers.get("x-hub-signature-256");
  const valid = await verifyWhatsappWebhookSignature({ rawBody: rawBytes, signatureHeader: sig, appSecret: cfg.appSecret });
  if (!valid) {
    return NextResponse.json(
      { success: false, code: "INVALID_SIGNATURE" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(rawBytes));
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const admin = getCommsAdminClient();
  if (!admin) {
    return NextResponse.json({ success: false, code: "SERVICE_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const events = await parseWhatsappPayload(json);
  const summary = await processWhatsappEvents(admin, cfg.schoolId, events, cfg);
  return NextResponse.json({ success: true, ...summary }, { status: 200, headers: { "Cache-Control": "no-store" } });
}
