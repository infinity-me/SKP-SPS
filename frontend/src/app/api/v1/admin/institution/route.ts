import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { asAnyClient } from "@/lib/phase3/server-db";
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
  director_name: z
    .string()
    .trim()
    .max(120, "Director name must be 120 characters or fewer.")
    .refine((v) => !/[\x00-\x1F\x7F]/.test(v), "Director name contains invalid control characters.")
    .nullable()
    .optional(),
  principal_name: z.string().trim().max(120).nullable().optional(),
  affiliation_code: z.string().trim().max(80).nullable().optional(),
  udise_code: z
    .union([
      z.literal(""),
      z.string().trim().regex(/^[0-9]{11}$/, "UDISE code must be exactly 11 digits (0-9)."),
    ])
    .nullable()
    .optional(),
  academic_session: z.string().trim().max(40).nullable().optional(),
  status: z.enum(["draft", "published"]).default("draft"),
  action: z.enum(["save_draft", "publish", "unpublish", "discard_draft"]).optional(),
  expected_version: z.number().int().positive().optional(),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const supabase = asAnyClient(guard.routeCtx.supabase);
  const schoolId = guard.schoolId;

  const [schoolRes, pubRes, privRes, branchesRes] = await Promise.all([
    supabase.from("schools").select("id, slug, name, timezone, status").eq("id", schoolId).maybeSingle(),
    supabase
      .from("school_settings_public")
      .select(
        "id, school_name, short_name, domain, village, road, block_city, district, state, pin_code, country, phone, email, office_hours, director_name, principal_name, affiliation_code, udise_code, academic_session, status, updated_at, version, draft_payload, draft_updated_at"
      )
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

  const rawObj =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;
  const hasDirectorField = rawObj !== null && Object.prototype.hasOwnProperty.call(rawObj, "director_name");
  const hasUdiseField = rawObj !== null && Object.prototype.hasOwnProperty.call(rawObj, "udise_code");

  const supabase = asAnyClient(guard.routeCtx.supabase);
  const { data: existing, error: readErr } = await supabase
    .from("school_settings_public")
    .select("id, status, version, director_name, udise_code, draft_payload")
    .eq("school_id", guard.schoolId)
    .maybeSingle();

  if (readErr) {
    return privateJson(
      errorEnvelope({
        code: "QUERY_FAILED",
        message: "We could not verify the current school profile version.",
        requestId: guard.requestId,
      }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (
    existing &&
    parsed.data.expected_version !== undefined &&
    existing.version !== parsed.data.expected_version
  ) {
    return privateJson(
      errorEnvelope({
        code: "VERSION_CONFLICT",
        message: "Someone else updated the school profile. Please refresh to see the latest version before saving.",
        requestId: guard.requestId,
      }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  const effectiveAction: "save_draft" | "publish" | "unpublish" | "discard_draft" =
    parsed.data.action ?? (parsed.data.status === "published" ? "publish" : "save_draft");

  // Distinguish omitted fields (old clients) from explicit null/empty (deliberate clear)!
  const existingDraft =
    existing?.status === "published" &&
    existing.draft_payload &&
    typeof existing.draft_payload === "object" &&
    !Array.isArray(existing.draft_payload)
      ? (existing.draft_payload as Record<string, unknown>)
      : null;

  const preserveIfOmitted = (field: "director_name" | "udise_code", wasProvided: boolean, val: string | null | undefined) => {
    if (wasProvided) return normalizeNull(val);
    if (existingDraft && Object.prototype.hasOwnProperty.call(existingDraft, field)) {
      const dv = existingDraft[field];
      return typeof dv === "string" ? normalizeNull(dv) : null;
    }
    const lv = existing?.[field];
    return typeof lv === "string" ? normalizeNull(lv) : null;
  };

  const cleanFields = {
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
    director_name: preserveIfOmitted("director_name", hasDirectorField, parsed.data.director_name),
    principal_name: normalizeNull(parsed.data.principal_name),
    affiliation_code: normalizeNull(parsed.data.affiliation_code),
    udise_code: preserveIfOmitted("udise_code", hasUdiseField, parsed.data.udise_code),
    academic_session: normalizeNull(parsed.data.academic_session),
  };

  const nowIso = new Date().toISOString();
  const selectCols =
    "id, school_name, short_name, domain, village, road, block_city, district, state, pin_code, country, phone, email, office_hours, director_name, principal_name, affiliation_code, udise_code, academic_session, status, updated_at, version, draft_payload, draft_updated_at";

  let result;
  if (!existing) {
    result = await supabase
      .from("school_settings_public")
      .insert({
        school_id: guard.schoolId,
        ...cleanFields,
        status: effectiveAction === "publish" ? "published" : "draft",
        draft_payload: null,
        draft_updated_at: null,
        draft_updated_by: null,
        updated_by: guard.identity.profile?.id ?? null,
      })
      .select(selectCols)
      .single();
  } else if (effectiveAction === "discard_draft") {
    let upd = supabase
      .from("school_settings_public")
      .update({
        draft_payload: null,
        draft_updated_at: null,
        draft_updated_by: null,
        updated_by: guard.identity.profile?.id ?? null,
      })
      .eq("id", existing.id)
      .eq("school_id", guard.schoolId);
    if (parsed.data.expected_version !== undefined) {
      upd = upd.eq("version", parsed.data.expected_version);
    }
    result = await upd.select(selectCols).maybeSingle();
  } else if (effectiveAction === "save_draft" && existing.status === "published") {
    // Preserve live published values untouched while saving a separate draft!
    let upd = supabase
      .from("school_settings_public")
      .update({
        draft_payload: cleanFields,
        draft_updated_at: nowIso,
        draft_updated_by: guard.identity.profile?.id ?? null,
        updated_by: guard.identity.profile?.id ?? null,
      })
      .eq("id", existing.id)
      .eq("school_id", guard.schoolId);
    if (parsed.data.expected_version !== undefined) {
      upd = upd.eq("version", parsed.data.expected_version);
    }
    result = await upd.select(selectCols).maybeSingle();
  } else if (effectiveAction === "unpublish") {
    // Explicitly withdraw from public website while keeping saved values safely in draft columns.
    let upd = supabase
      .from("school_settings_public")
      .update({
        ...cleanFields,
        status: "draft",
        draft_payload: null,
        draft_updated_at: null,
        draft_updated_by: null,
        updated_by: guard.identity.profile?.id ?? null,
      })
      .eq("id", existing.id)
      .eq("school_id", guard.schoolId);
    if (parsed.data.expected_version !== undefined) {
      upd = upd.eq("version", parsed.data.expected_version);
    }
    result = await upd.select(selectCols).maybeSingle();
  } else {
    let upd = supabase
      .from("school_settings_public")
      .update({
        ...cleanFields,
        status: effectiveAction === "publish" ? "published" : "draft",
        draft_payload: null,
        draft_updated_at: null,
        draft_updated_by: null,
        updated_by: guard.identity.profile?.id ?? null,
      })
      .eq("id", existing.id)
      .eq("school_id", guard.schoolId);
    if (parsed.data.expected_version !== undefined) {
      upd = upd.eq("version", parsed.data.expected_version);
    }
    result = await upd.select(selectCols).maybeSingle();
  }

  if (result.error) {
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

  if (!result.data) {
    return privateJson(
      errorEnvelope({
        code: "VERSION_CONFLICT",
        message: "Someone else updated the school profile. Please refresh and try again.",
        requestId: guard.requestId,
      }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      publicSettings: result.data,
      draftSeparated: effectiveAction === "save_draft" && existing?.status === "published",
      action: effectiveAction,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
