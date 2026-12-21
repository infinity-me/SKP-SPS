import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import { isSameOriginRequest } from "@/lib/security/csrf";

export function verifySameOriginCsrf(request: NextRequest): { ok: boolean } {
  return {
    ok: isSameOriginRequest({
      requestUrl: request.url,
      originHeader: request.headers.get("origin"),
      refererHeader: request.headers.get("referer"),
      appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN || null,
    }),
  };
}

/**
 * Unscoped server-side service-role client used ONLY inside validated Route Handlers
 * for anonymous form submissions (enquiries, visits, alumni, applications) and atomic RPCs
 * (`offer_application_seat`, `release_application_hold`, `convert_application_to_student`,
 *  `book_visit_slot`, `reserve_store_order`, `cancel_store_order`).
 * Never import in client components. Returns null when key is absent (fail closed!).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createPhase3AdminClient(): SupabaseClient<any> | null {
  const env = getSupabasePublicConfig();
  const serviceKey =
    process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!env || !serviceKey) return null;
  return createClient(env.url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** Untyped user-scoped accessor for Phase 3 tables until hosted 000016 regenerates database-types. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function asAnyClient(client: unknown): SupabaseClient<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return client as SupabaseClient<any>;
}

/** Generates a non-sequential opaque reference code using Web Crypto (Workers-compatible). */
export function makeReferenceCode(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code = "";
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return `${prefix}-${code.slice(0, 3)}-${code.slice(3, 6)}`;
}

/** Generates a 256-bit cryptographically random token and its SHA-256 hex digest. */
export async function generateHashedToken(): Promise<{ token: string; tokenHash: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const tokenHash = await sha256Hex(token);
  return { token, tokenHash };
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data =
    typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input.slice());
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Resolves the single SKP school_id using the public anon/admin client. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function resolvePrimarySchoolId(client: SupabaseClient<any>): Promise<string | null> {
  const { data } = await client
    .from("schools")
    .select("id")
    .eq("slug", "skp-sainik-public-school")
    .maybeSingle();
  return data?.id ?? null;
}

/** Validates actual magic bytes for uploaded files (PDF, JPEG, PNG, WebP). */
export function detectAllowedFileMime(bytes: Uint8Array): "application/pdf" | "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length < 12) return null;
  // %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return "application/pdf";
  }
  // JPEG FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  // PNG 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  // WebP RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  return null;
}

export function isExternalDeliveryEnabled(): boolean {
  return process.env.ENABLE_EXTERNAL_DELIVERY === "true";
}

export function safeJsonResponse(body: unknown, status = 200, cacheControl = "private, no-store"): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function publicJsonResponse(body: unknown, maxAgeSec = 60, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, s-maxage=${maxAgeSec}, stale-while-revalidate=${maxAgeSec * 2}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
