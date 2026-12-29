import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson } from "@/lib/auth/admin-guard";
import { mapPgError, nonDisclosingNotFound, requireRegistryApi } from "@/lib/auth/registry-guard";
import { getSchoolTodayIso } from "@/lib/school";
import contracts from "../../../../../../../../../packages/contracts/src/index.js";
import registryDomain from "../../../../../../../../../packages/domain/src/registry.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { normalizePhoneCandidate, parseDateOnlyStrict } = registryDomain;

const ALLOWED_SCOPES = [
  "academic",
  "finance",
  "leave",
  "consent",
  "ptm",
  "emergency",
  "library",
  "transport",
  "activities",
  "certificates",
  "health_summary",
] as const;

const AddCandidateSchema = z.object({
  full_name: z.string().trim().min(1).max(120),
  relationship: z.string().trim().min(2).max(40),
  phone_candidate: z.string().trim().max(24).optional().nullable(),
  email_candidate: z.string().trim().email().max(160).optional().nullable().or(z.literal("")),
  custody_restrictions: z.string().trim().max(400).optional().nullable(),
  reason: z.string().trim().min(3).max(240),
});

const LinkActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("verify"),
    guardian_id: z.string().uuid(),
    relationship: z.string().trim().min(2).max(40),
    scopes: z.array(z.enum(ALLOWED_SCOPES)).min(1, "Select at least one access scope."),
    starts_at: z.string().trim().optional(),
    ends_at: z.string().trim().optional().nullable(),
    evidence_object_key: z.string().trim().max(240).optional().nullable(),
    notes_private: z.string().trim().max(400).optional().nullable(),
    reason: z.string().trim().min(3).max(240),
  }),
  z.object({
    action: z.literal("restrict"),
    link_id: z.string().uuid(),
    scopes: z.array(z.enum(ALLOWED_SCOPES)).min(1),
    ends_at: z.string().trim().optional().nullable(),
    notes_private: z.string().trim().max(400).optional().nullable(),
    reason: z.string().trim().min(3).max(240),
  }),
  z.object({
    action: z.literal("revoke"),
    link_id: z.string().uuid(),
    reason: z.string().trim().min(3).max(240),
  }),
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: studentId } = await context.params;
  const guard = await requireRegistryApi(request, ["guardians.verify", "records.write_registry"]);
  if (!guard.ok) return guard.response;

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const { data: student } = await supabase
    .from("students")
    .select("id")
    .eq("school_id", schoolId)
    .eq("id", studentId)
    .maybeSingle();
  if (!student) return nonDisclosingNotFound(guard.requestId, guard.routeCtx);

  const [linksRes, candidatesRes] = await Promise.all([
    supabase
      .from("guardian_student_links")
      .select("id, guardian_id, relationship, scopes, starts_at, ends_at, revoked_at, revoke_reason, verified_by, notes_private, version")
      .eq("school_id", schoolId)
      .eq("student_id", studentId)
      .order("starts_at", { ascending: false }),
    supabase
      .from("guardians")
      .select("id, full_name, relationship_hint, phone_candidate, email_candidate, verification_status, custody_restrictions, verified_at")
      .eq("school_id", schoolId)
      .order("full_name", { ascending: true })
      .limit(200),
  ]);

  const gMap = new Map((candidatesRes.data ?? []).map((g) => [g.id, g]));
  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      links: (linksRes.data ?? []).map((l) => ({ ...l, guardian: gMap.get(l.guardian_id) ?? null })),
      guardiansPool: candidatesRes.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: studentId } = await context.params;
  const guard = await requireRegistryApi(request, ["guardians.verify", "records.write_registry"]);
  if (!guard.ok) return guard.response;

  const parsed = AddCandidateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Provide valid candidate guardian details.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const { data: student } = await supabase
    .from("students")
    .select("id")
    .eq("school_id", schoolId)
    .eq("id", studentId)
    .maybeSingle();
  if (!student) return nonDisclosingNotFound(guard.requestId, guard.routeCtx);

  const phone = normalizePhoneCandidate(parsed.data.phone_candidate);
  const { data: created, error } = await supabase
    .from("guardians")
    .insert({
      school_id: schoolId,
      profile_id: null,
      full_name: parsed.data.full_name,
      relationship_hint: parsed.data.relationship,
      phone_candidate: phone.value,
      email_candidate: parsed.data.email_candidate || null,
      custody_restrictions: parsed.data.custody_restrictions || null,
      verification_status: "unverified",
    })
    .select("id, full_name, relationship_hint, phone_candidate, email_candidate, verification_status")
    .single();

  if (error || !created) return mapPgError(error, guard.requestId, guard.routeCtx);

  await supabase.from("student_events").insert({
    school_id: schoolId,
    student_id: studentId,
    actor_profile_id: guard.identity.profile?.id ?? null,
    event_type: "guardian_added",
    reason: parsed.data.reason,
    redacted_diff: { guardianId: created.id, status: "unverified" },
  });

  return privateJson(
    { success: true, requestId: guard.requestId, guardian: created },
    201,
    guard.requestId,
    guard.routeCtx
  );
}

/**
 * Verify, restrict, or revoke a guardian-student grant.
 * Requires `guardians.verify` + TOTP MFA (AAL2) both at API AND Postgres RLS!
 * Immediately updates `/api/v1/me/children` & Storage RLS visibility.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: studentId } = await context.params;
  const guard = await requireRegistryApi(request, ["guardians.verify"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const parsed = LinkActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Provide a valid guardian verification action.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;
  const actorId = guard.identity.profile?.id ?? null;

  if (parsed.data.action === "verify") {
    const startsAt = parsed.data.starts_at || getSchoolTodayIso();
    const sCheck = parseDateOnlyStrict(startsAt);
    const eCheck = parseDateOnlyStrict(parsed.data.ends_at);
    if (!sCheck.ok || !sCheck.value || !eCheck.ok) {
      return privateJson(
        errorEnvelope({ code: "VALIDATION_FAILED", message: "Use valid YYYY-MM-DD dates.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }

    const { error: gUpErr } = await supabase
      .from("guardians")
      .update({
        verification_status: "verified",
        verified_by: actorId,
        verified_at: new Date().toISOString(),
      })
      .eq("school_id", schoolId)
      .eq("id", parsed.data.guardian_id);
    if (gUpErr) return mapPgError(gUpErr, guard.requestId, guard.routeCtx);

    const { data: link, error: lErr } = await supabase
      .from("guardian_student_links")
      .insert({
        school_id: schoolId,
        guardian_id: parsed.data.guardian_id,
        student_id: studentId,
        relationship: parsed.data.relationship,
        scopes: parsed.data.scopes,
        starts_at: sCheck.value,
        ends_at: eCheck.value,
        verified_by: actorId,
        evidence_object_key: parsed.data.evidence_object_key || null,
        notes_private: parsed.data.notes_private || null,
      })
      .select("id, guardian_id, student_id, relationship, scopes, starts_at, ends_at, revoked_at")
      .single();

    if (lErr || !link) return mapPgError(lErr, guard.requestId, guard.routeCtx);

    await supabase.from("student_events").insert({
      school_id: schoolId,
      student_id: studentId,
      actor_profile_id: actorId,
      event_type: "guardian_verified",
      reason: parsed.data.reason,
      redacted_diff: { linkId: link.id, scopes: link.scopes },
    });

    return privateJson({ success: true, requestId: guard.requestId, link }, 201, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "restrict") {
    const eCheck = parseDateOnlyStrict(parsed.data.ends_at);
    if (!eCheck.ok) {
      return privateJson(
        errorEnvelope({ code: "VALIDATION_FAILED", message: eCheck.reason, requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    const { data: link, error: uErr } = await supabase
      .from("guardian_student_links")
      .update({
        scopes: parsed.data.scopes,
        ends_at: eCheck.value,
        notes_private: parsed.data.notes_private ?? null,
      })
      .eq("school_id", schoolId)
      .eq("student_id", studentId)
      .eq("id", parsed.data.link_id)
      .select("id, scopes, ends_at, revoked_at")
      .maybeSingle();

    if (uErr) return mapPgError(uErr, guard.requestId, guard.routeCtx);
    if (!link) return nonDisclosingNotFound(guard.requestId, guard.routeCtx);

    await supabase.from("student_events").insert({
      school_id: schoolId,
      student_id: studentId,
      actor_profile_id: actorId,
      event_type: "guardian_restricted",
      reason: parsed.data.reason,
      redacted_diff: { linkId: link.id, scopes: link.scopes },
    });

    return privateJson({ success: true, requestId: guard.requestId, link }, 200, guard.requestId, guard.routeCtx);
  }

  // revoke
  const { data: revoked, error: rErr } = await supabase
    .from("guardian_student_links")
    .update({
      revoked_at: new Date().toISOString(),
      revoked_by: actorId,
      revoke_reason: parsed.data.reason,
    })
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .eq("id", parsed.data.link_id)
    .is("revoked_at", null)
    .select("id, revoked_at, revoke_reason")
    .maybeSingle();

  if (rErr) return mapPgError(rErr, guard.requestId, guard.routeCtx);
  if (!revoked) return nonDisclosingNotFound(guard.requestId, guard.routeCtx);

  await supabase.from("student_events").insert({
    school_id: schoolId,
    student_id: studentId,
    actor_profile_id: actorId,
    event_type: "guardian_revoked",
    reason: parsed.data.reason,
    redacted_diff: { linkId: revoked.id },
  });

  return privateJson({ success: true, requestId: guard.requestId, link: revoked }, 200, guard.requestId, guard.routeCtx);
}
