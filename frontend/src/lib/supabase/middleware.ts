import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import type { Database } from "../../../../packages/database-types/src/index";
import { getSupabasePublicConfig } from "./env";
import { buildAuthCookieOptions, isRequestHttps } from "./server";

import {
  isInformationalPreviewMode,
  isPreviewAllowedApi,
  isPreviewBlockedHtml,
} from "@/lib/preview-policy";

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
 *
 * When opt-in `INFORMATIONAL_PREVIEW_MODE=true` is set (isolated preview CI ONLY;
 * strictly OFF in staging & production), enforces a server-side read-only public
 * boundary blocking private pages, auth, submissions, uploads, orders, and payments.
 */
export async function updateSupabaseSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const config = getSupabasePublicConfig();

  const pathname = request.nextUrl.pathname;

  if (isInformationalPreviewMode()) {
    if (pathname.startsWith("/api/")) {
      if (!isPreviewAllowedApi(request.method, pathname)) {
        return new NextResponse(
          JSON.stringify({
            success: false,
            code: "INFORMATIONAL_PREVIEW_READ_ONLY",
            message: "Online submissions, payments, and account sign-in are unavailable in the read-only informational preview.",
          }),
          {
            status: 403,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "private, no-store",
              "X-Robots-Tag": "noindex, nofollow",
              "X-SKP-Preview-Mode": "informational-readonly",
            },
          }
        );
      }
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      response.headers.set("X-SKP-Preview-Mode", "informational-readonly");
      return response;
    }

    if (isPreviewBlockedHtml(pathname)) {
      return new NextResponse(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Read-Only Preview — SKP Sainik Public School</title><style>body{font-family:system-ui,sans-serif;max-width:640px;margin:48px auto;padding:24px;color:#183451}a{color:#183451;font-weight:600}</style></head><body><h1>Read-Only Informational Preview</h1><p>This temporary preview shows public school information only. Account sign-in, online forms, store orders, and fee payments are disabled here.</p><p><a href="/">Home</a> · <a href="/admission">Admissions Info</a> · <a href="/contact">Contact</a></p></body></html>`,
        {
          status: 403,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "private, no-store",
            "X-Robots-Tag": "noindex, nofollow",
            "X-SKP-Preview-Mode": "informational-readonly",
          },
        }
      );
    }

    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("X-SKP-Preview-Mode", "informational-readonly");
    return response;
  }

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
