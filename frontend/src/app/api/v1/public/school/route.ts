import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool } from "@/lib/public-data";

export const dynamic = "force-dynamic";

const { createRequestId } = contracts;

export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const supabase = createSupabasePublicClient();
  const result = await fetchPublicSchool(supabase);

  return NextResponse.json(
    {
      success: true,
      requestId,
      source: result.source,
      supabaseReachable: result.reachable,
      school: result.school,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": result.school.publishedRowPresent
          ? "public, s-maxage=300, stale-while-revalidate=600"
          : "no-store",
        "X-Request-Id": requestId,
      },
    }
  );
}
