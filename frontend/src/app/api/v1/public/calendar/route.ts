import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import domain from "../../../../../../../packages/domain/src/index.js";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublishedCalendar } from "@/lib/public-data";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;
const { isValidDateOnly } = domain;

const ALLOWED_TYPES = new Set([
  "holiday",
  "exam",
  "event",
  "meeting",
  "vacation",
  "other",
]);

export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const sp = request.nextUrl.searchParams;

  const from = sp.get("from");
  const to = sp.get("to");
  if (from && !isValidDateOnly(from)) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_DATE",
        message: "from must be a valid YYYY-MM-DD date.",
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }
  if (to && !isValidDateOnly(to)) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_DATE",
        message: "to must be a valid YYYY-MM-DD date.",
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }

  const localeParam = sp.get("locale");
  if (localeParam && localeParam !== "en" && localeParam !== "hi") {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_LOCALE",
        message: "locale must be 'en' or 'hi'.",
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }

  const typeParam = sp.get("type");
  if (typeParam && !ALLOWED_TYPES.has(typeParam)) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_TYPE",
        message: "Invalid calendar event type filter.",
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }

  const limit = Number(sp.get("limit") || "50");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_LIMIT",
        message: "limit must be an integer between 1 and 100.",
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }

  const supabase = createSupabasePublicClient();
  const result = await fetchPublishedCalendar(supabase, {
    from: from ?? undefined,
    to: to ?? undefined,
    type: typeParam ?? undefined,
    locale: localeParam === "en" || localeParam === "hi" ? localeParam : undefined,
    limit,
  });

  return NextResponse.json(
    {
      success: true,
      requestId,
      source: "supabase",
      available: result.available,
      items: result.items,
      nextCursor: null,
    },
    {
      status: result.available ? 200 : 503,
      headers: {
        "Cache-Control": result.available
          ? "public, s-maxage=300, stale-while-revalidate=600"
          : "no-store",
        Vary: "Accept-Language",
        "X-Request-Id": requestId,
      },
    }
  );
}
