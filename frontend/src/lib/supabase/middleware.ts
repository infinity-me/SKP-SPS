import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import type { Database } from "../../../../packages/database-types/src/index";
import { getSupabasePublicConfig } from "./env";
import { buildAuthCookieOptions, isRequestHttps } from "./server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/admin",
  "/teacher",
  "/student",
  "/parent",
  "/staff",
  "/management",
  "/cms",
  "/settings",
  "/profile",
];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Refreshes server-managed HttpOnly Supabase Auth cookies and gates protected routes.
 * Uses `supabase.auth.getUser()` (server-verified), never `getSession()` alone.
 * Sets `Cache-Control: private, no-store, max-age=0` on protected responses so
 * Cloudflare CDN never caches authenticated content.
 */
export async function updateSupabaseSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const config = getSupabasePublicConfig();

  const pathname = request.nextUrl.pathname;
  const protectedRoute = isProtectedPath(pathname);

  const isHttps = isRequestHttps(request);

  if (!config) {
    if (protectedRoute) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.searchParams.set("reason", "auth_unconfigured");
      loginUrl.searchParams.set("next", pathname);
      const redir = NextResponse.redirect(loginUrl);
      redir.headers.set("Cache-Control", "private, no-store");
      return redir;
    }
    return response;
  }

  const supabase = createServerClient<Database>(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, buildAuthCookieOptions(options, isHttps));
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (protectedRoute) {
    response.headers.set("Cache-Control", "private, no-store");

    if (!user) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.searchParams.set("next", pathname);
      const redir = NextResponse.redirect(loginUrl);
      redir.headers.set("Cache-Control", "private, no-store");
      return redir;
    }
  }

  return response;
}
