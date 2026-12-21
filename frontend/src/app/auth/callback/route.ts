import { NextRequest, NextResponse } from "next/server";
import { createSupabaseRouteClient } from "@/lib/supabase/server";
import { isSafeInternalPath } from "@/lib/school";

export const dynamic = "force-dynamic";

/**
 * Supabase Auth PKCE callback for invitation activation and password recovery links.
 * Strictly validates `next` to block open redirects.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const code = sp.get("code");
  const nextRaw = sp.get("next");
  const safeNext = isSafeInternalPath(nextRaw) ? nextRaw : "/dashboard";

  const routeCtx = createSupabaseRouteClient(request);
  if (!routeCtx) {
    const fallback = request.nextUrl.clone();
    fallback.pathname = "/login";
    fallback.search = "?reason=auth_unconfigured";
    return NextResponse.redirect(fallback);
  }

  if (code) {
    const { error } = await routeCtx.supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const dest = new URL(safeNext, request.nextUrl.origin);
      return routeCtx.applyCookies(NextResponse.redirect(dest));
    }
  }

  const failUrl = request.nextUrl.clone();
  failUrl.pathname = "/login";
  failUrl.search = "?reason=invalid_or_expired_link";
  return routeCtx.applyCookies(NextResponse.redirect(failUrl));
}
