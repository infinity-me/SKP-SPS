import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const InstitutionPatchSchema = z.object({
  school_name: z.string().trim().min(2).max(160),
  short_name: z.string().trim().max(40).nullable().optional(),
  domain: z.string().trim().max(120).nullable().optional(),
  village: z.string().trim().max(120).nullable().optional(),
  road: z.string().trim().max(120).nullable().optional(),
  block_city: z.string().trim().max(120).nullable().optional(),
  district: z.string().trim().max(120).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
  pin_code: z.string().trim().regex(/^\d{6}$/, "PIN code must be 6 digits").nullable().optional(),
  country: z.string().trim().min(2).max(80).default("India"),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().email("Invalid official email").nullable().optional(),
  office_hours: z.string().trim().max(160).nullable().optional(),
  principal_name: z.string().trim().max(120).nullable().optional(),
  affiliation_code: z.string().trim().max(80).nullable().optional(),
  academic_session: z.string().trim().max(40).nullable().optional(),
  status: z.enum(["draft", "published"]).default("draft"),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const [schoolRes, pubRes, privRes, branchesRes] = await Promise.all([
    supabase.from("schools").select("id, slug, name, timezone, status").eq("id", schoolId).maybeSingle(),
    supabase
      .from("school_settings_public")
      .select("id, school_name, short_name, domain, village, road, block_city, district, state, pin_code, country, phone, email, office_hours, principal_name, affiliation_code, academic_session, status, updated_at, version")
      .eq("school_id", schoolId)
      .maybeSingle(),
    supabase
      .from("school_settings_private")
      .select("short_name, domain, timezone, currency, default_locale, additional_locales, mfa_enforced_for_staff, strict_offline_mode, external_delivery_enabled")
      .eq("school_id", schoolId)
      .maybeSingle(),
    supabase
      .from("branches")
      .select("id, code, name, is_default, status")
      .eq("school_id", schoolId)
      .order("is_default", { ascending: false }),
  ]);

  if (schoolRes.error || pubRes.error || privRes.error || branchesRes.error) {
    return privateJson(
      errorEnvelope({
        code: "QUERY_FAILED",
        message: "We could not load the school profile right now. Please try again.",
        requestId: guard.requestId,
      }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      school: schoolRes.data,
      publicSettings: pubRes.data,
      privateSettings: privRes.data,
      branches: branchesRes.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function PATCH(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const rawBody = await request.json().catch(() => null);
  const parsed = InstitutionPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Please fix invalid institution fields.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const normalizeNull = (v: string | null | undefined) =>
    v === undefined || v === null || v.trim() === "" ? null : v.trim();

  const payload = {
    school_id: guard.schoolId,
    school_name: parsed.data.school_name,
    short_name: normalizeNull(parsed.data.short_name),
    domain: normalizeNull(parsed.data.domain),
    village: normalizeNull(parsed.data.village),
    road: normalizeNull(parsed.data.road),
    block_city: normalizeNull(parsed.data.block_city),
    district: normalizeNull(parsed.data.district),
    state: normalizeNull(parsed.data.state),
    pin_code: normalizeNull(parsed.data.pin_code),
    country: parsed.data.country,
    phone: normalizeNull(parsed.data.phone),
    email: normalizeNull(parsed.data.email),
    office_hours: normalizeNull(parsed.data.office_hours),
    principal_name: normalizeNull(parsed.data.principal_name),
    affiliation_code: normalizeNull(parsed.data.affiliation_code),
    academic_session: normalizeNull(parsed.data.academic_session),
    status: parsed.data.status,
    updated_by: guard.identity.profile?.id ?? null,
  };

  const { data, error } = await guard.routeCtx.supabase
    .from("school_settings_public")
    .upsert(payload, { onConflict: "school_id" })
    .select("id, school_name, short_name, domain, village, road, block_city, district, state, pin_code, country, phone, email, office_hours, principal_name, affiliation_code, academic_session, status, updated_at, version")
    .single();

  if (error) {
    return privateJson(
      errorEnvelope({
        code: "UPDATE_FAILED",
        message: "Unable to save institution settings.",
        requestId: guard.requestId,
      }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    { success: true, requestId: guard.requestId, publicSettings: data },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
