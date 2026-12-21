import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import type { Database } from "../../../../packages/database-types/src/index";
import { isLoopbackHost, isRequestHttps } from "../security/https";
import { getSupabasePublicConfig } from "./env";

export { isRequestHttps };

type CookieToSet = { name: string; value: string; options?: CookieOptions };

async function isServerContextHttps(): Promise<boolean> {
  try {
    const hdrs = await headers();
    const cfVisitor = hdrs.get("cf-visitor");
    if (cfVisitor && cfVisitor.includes('"https"')) return true;
    const host = hdrs.get("host");
    if (isLoopbackHost(host)) return false;
  } catch {
    // Fallback outside request scope: fail secure in production.
  }
  return process.env.NODE_ENV === "production";
}

/**
 * Consistent server-managed HttpOnly cookie options.
 * Architecture choice (ADR/P1.5): ALL authentication operations run through
 * `/api/v1/auth/*` Route Handlers (`createServerClient`). The browser NEVER
 * instantiates `createBrowserClient` for auth and NEVER reads auth tokens from JS.
 */
export function buildAuthCookieOptions(options: CookieOptions | undefined, isHttps: boolean): CookieOptions {
  return {
    ...options,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
  };
}

/**
 * Request-scoped Supabase server client for Server Components / Server Actions.
 * Never store this in module scope (Workers isolate reuse would leak sessions!).
 */
export async function createSupabaseServerClient() {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  const cookieStore = await cookies();
  const isHttps = await isServerContextHttps();

  return createServerClient<Database>(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, buildAuthCookieOptions(options, isHttps));
          }
        } catch {
          // Server Components cannot mutate response cookies directly;
          // proxy.ts and /api/v1/auth/* route handlers persist refreshed tokens.
        }
      },
    },
  });
}

/**
 * Request-scoped Supabase client for Next.js / vinext Route Handlers.
 * Buffers refreshed auth cookies and attaches them explicitly via `applyCookies(response)`.
 */
export function createSupabaseRouteClient(request: NextRequest) {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  const pendingCookies: CookieToSet[] = [];
  // Overlay map ensures follow-up calls inside the same Route Handler (e.g., signInWithPassword -> getUser,
  // mfa.verify -> resolveServerIdentity, signOut -> getUser) immediately observe updated HttpOnly cookies!
  const cookieOverlay = new Map<string, string>();
  for (const c of request.cookies.getAll()) {
    cookieOverlay.set(c.name, c.value);
  }
  const isHttps = isRequestHttps(request);

  const supabase = createServerClient<Database>(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return Array.from(cookieOverlay.entries()).map(([name, value]) => ({ name, value }));
      },
      setAll(cookiesToSet: CookieToSet[]) {
        for (const cookie of cookiesToSet) {
          pendingCookies.push(cookie);
          if (!cookie.value || cookie.options?.maxAge === 0) {
            cookieOverlay.delete(cookie.name);
          } else {
            cookieOverlay.set(cookie.name, cookie.value);
          }
        }
      },
    },
  });

  function applyCookies<T extends NextResponse>(response: T): T {
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, buildAuthCookieOptions(options, isHttps));
    }
    return response;
  }

  return { supabase, applyCookies };
}

/**
 * Cookie-less anonymous client strictly for reading RLS-guarded public projections
 * (`school_settings_public`, published `notices`, `calendar_events`, `fee_plans`, approved `bot_answers`).
 */
export function createSupabasePublicClient() {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  return createClient<Database>(config.url, config.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
