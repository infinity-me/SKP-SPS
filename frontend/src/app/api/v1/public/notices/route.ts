import { NextRequest, NextResponse } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublishedNotices } from "@/lib/public-data";
import { isInformationalPreviewMode, isPreviewAllowedHref } from "@/lib/preview-policy";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;

const ALLOWED_CATEGORIES = new Set([
  "general",
  "academic",
  "admission",
  "exam",
  "holiday",
  "urgent",
]);

export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  const sp = request.nextUrl.searchParams;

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

  const categoryParam = sp.get("category");
  if (categoryParam && !ALLOWED_CATEGORIES.has(categoryParam)) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_CATEGORY",
        message: "Invalid notice category filter.",
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }

  const limit = Number(sp.get("limit") || "20");
  const cursor = Number(sp.get("cursor") || "0");
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_LIMIT",
        message: "limit must be an integer between 1 and 50.",
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }
  if (!Number.isInteger(cursor) || cursor < 0) {
    return NextResponse.json(
      errorEnvelope({
        code: "INVALID_CURSOR",
        message: "cursor must be a non-negative integer offset.",
        requestId,
      }),
      { status: 422, headers: { "X-Request-Id": requestId } }
    );
  }

  const supabase = createSupabasePublicClient();
  const result = await fetchPublishedNotices(supabase, {
    locale: localeParam === "en" || localeParam === "hi" ? localeParam : undefined,
    category: categoryParam ?? undefined,
    limit,
    offset: cursor,
  });

  const previewMode = isInformationalPreviewMode();
  const safeItems = previewMode
    ? result.items.map((item) =>
        item.actionLink && !isPreviewAllowedHref(item.actionLink)
          ? { ...item, actionLink: null }
          : item
      )
    : result.items;

  return NextResponse.json(
    {
      success: true,
      requestId,
      source: "supabase",
      available: result.available,
      items: safeItems,
      total: result.total,
      nextCursor: result.nextCursor,
    },
    {
      status: result.available ? 200 : 503,
      headers: {
        "Cache-Control": previewMode
          ? "private, no-store"
          : result.available
          ? "public, s-maxage=60, stale-while-revalidate=300"
          : "no-store",
        Vary: "Accept-Language",
        "X-Request-Id": requestId,
      },
    }
  );
}
