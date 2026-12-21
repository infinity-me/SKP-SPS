import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../packages/contracts/src/index.js";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import { createSupabasePublicClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const { createRequestId } = contracts;

export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const config = getSupabasePublicConfig();
  const supabaseConfigured = Boolean(config);

  let supabaseReachable: boolean | null = null;
  if (supabaseConfigured) {
    try {
      const supabase = createSupabasePublicClient();
      if (supabase) {
        const { error } = await supabase
          .from("school_settings_public")
          .select("id", { head: true, count: "exact" })
          .limit(1);
        supabaseReachable = !error;
      } else {
        supabaseReachable = false;
      }
    } catch {
      supabaseReachable = false;
    }
  }

  return NextResponse.json(
    {
      status: supabaseConfigured && supabaseReachable === false ? "degraded" : "ok",
      service: "skp-school-os-web",
      version: "2.0.0-alpha",
      hosting: "cloudflare-workers",
      requestId,
      supabaseConfigured,
      supabaseReachable,
      deliveryMode:
        process.env.ENABLE_EXTERNAL_DELIVERY === "true" ? "enabled" : "disabled",
      timestamp: new Date().toISOString(),
    },
    {
      status: supabaseConfigured && supabaseReachable === false ? 503 : 200,
      headers: {
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
      },
    }
  );
}
