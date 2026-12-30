import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { generateOneTimeRecoveryToken, normalizeSchoolId, sha256HexText } from "@/lib/auth/school-id";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const AdminLoginIdActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("assign"),
    profileId: z.string().uuid(),
    category: z.enum(["student", "staff"]),
    identifier: z.string().min(2).max(64),
    sourceKind: z.enum(["student_admission_no", "student_sr_no", "employee_no", "manual_school_id"]),
    sourceRecordId: z.string().uuid().nullable().optional(),
    branchId: z.string().uuid().nullable().optional(),
    hasPersonalEmail: z.boolean().default(false),
    notes: z.string().trim().max(240).optional(),
  }),
  z.object({
    action: z.literal("revoke"),
    identifierId: z.string().uuid(),
    reason: z.string().trim().min(3).max(240),
  }),
  z.object({
    action: z.literal("preview_batch"),
    rows: z
      .array(
        z.object({
          profileId: z.string().uuid(),
          category: z.enum(["student", "staff"]),
          identifier: z.string().min(1).max(64),
          sourceKind: z.enum(["student_admission_no", "student_sr_no", "employee_no", "manual_school_id"]),
        })
      )
      .min(1)
      .max(200),
  }),
  z.object({
    action: z.literal("issue_recovery_token"),
    identifierId: z.string().uuid(),
    expiresInHours: z.number().int().min(1).max(72).default(24),
  }),
]);

/**
 * Admin-only (roles.assign + AAL2 MFA) explicit Registration Number & Teacher ID management.
 * Never grants roles as a side effect, never exposes auth emails, audits every change.
 */
export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["roles.assign", "settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;
  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminDb = admin as SupabaseClient<any>;
  const { data, error } = await adminDb
    .from("login_identifiers")
    .select("id, profile_id, branch_id, category, identifier_raw, source_kind, source_record_id, has_personal_email, status, assigned_at, revoked_at, profiles!login_identifiers_profile_id_fkey(display_name, status)")
    .eq("school_id", guard.schoolId)
    .order("assigned_at", { ascending: false })
    .limit(200);

  if (error) {
    return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load login IDs.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }
  return privateJson({ success: true, requestId: guard.requestId, items: data ?? [] }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["roles.assign"], { requireAal2: true });
  if (!guard.ok) return guard.response;
  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const parsed = AdminLoginIdActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Review school ID fields.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }
  const d = parsed.data;
  const actorId = guard.identity.profile!.id;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminDb = admin as SupabaseClient<any>;

  if (d.action === "preview_batch") {
    const { data: existing } = await adminDb
      .from("login_identifiers")
      .select("category, identifier_norm, profile_id")
      .eq("school_id", guard.schoolId)
      .eq("status", "active");
    const existingIds = new Set((existing ?? []).map((r: { category: string; identifier_norm: string }) => `${r.category}:${r.identifier_norm}`));
    const seen = new Set<string>();
    const results = d.rows.map((row, idx) => {
      const check = normalizeSchoolId(row.identifier);
      if (!check.ok) return { index: idx, status: "INVALID", code: check.code };
      const key = `${row.category}:${check.norm}`;
      if (existingIds.has(key)) return { index: idx, status: "CONFLICT_EXISTING", identifierNorm: check.norm };
      if (seen.has(key)) return { index: idx, status: "DUPLICATE_IN_BATCH", identifierNorm: check.norm };
      seen.add(key);
      return { index: idx, status: "READY", identifierNorm: check.norm };
    });
    return privateJson({ success: true, requestId: guard.requestId, previewOnly: true, results }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "assign") {
    const idCheck = normalizeSchoolId(d.identifier);
    if (!idCheck.ok) {
      return privateJson(errorEnvelope({ code: idCheck.code, message: "Invalid school identifier format (emails and spaces not permitted).", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }

    // Verify source record matches school + category without granting roles!
    const { data: prof } = await adminDb.from("profiles").select("id, status").eq("id", d.profileId).maybeSingle();
    if (!prof || prof.status !== "active") {
      return privateJson(errorEnvelope({ code: "PROFILE_INVALID", message: "Active school profile not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }
    if (d.sourceKind === "student_admission_no" || d.sourceKind === "student_sr_no") {
      if (d.category !== "student" || !d.sourceRecordId) {
        return privateJson(errorEnvelope({ code: "SOURCE_MISMATCH", message: "Student source record is required for student Registration Numbers.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      const { data: stu } = await adminDb
        .from("students")
        .select("id, admission_no, sr_no, profile_id")
        .eq("school_id", guard.schoolId)
        .eq("id", d.sourceRecordId)
        .maybeSingle();
      const expected = d.sourceKind === "student_admission_no" ? stu?.admission_no : stu?.sr_no;
      if (!stu || stu.profile_id !== d.profileId || !expected || String(expected).trim().toUpperCase() !== idCheck.norm) {
        return privateJson(errorEnvelope({ code: "SOURCE_MISMATCH", message: "Identifier does not match the linked student record.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
    }
    if (d.sourceKind === "employee_no") {
      if (d.category !== "staff" || !d.sourceRecordId) {
        return privateJson(errorEnvelope({ code: "SOURCE_MISMATCH", message: "Employee source record is required for Teacher ID linked to employee_no.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      const { data: emp } = await adminDb
        .from("employees")
        .select("id, employee_no, profile_id")
        .eq("school_id", guard.schoolId)
        .eq("id", d.sourceRecordId)
        .maybeSingle();
      if (!emp || emp.profile_id !== d.profileId || String(emp.employee_no).trim().toUpperCase() !== idCheck.norm) {
        return privateJson(errorEnvelope({ code: "SOURCE_MISMATCH", message: "Identifier does not match the linked employee record.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
    }

    const { data: inserted, error } = await adminDb
      .from("login_identifiers")
      .insert({
        school_id: guard.schoolId,
        branch_id: d.branchId ?? null,
        profile_id: d.profileId,
        category: d.category,
        identifier_raw: idCheck.raw,
        identifier_norm: idCheck.norm,
        source_kind: d.sourceKind,
        source_record_id: d.sourceRecordId ?? null,
        has_personal_email: d.hasPersonalEmail,
        status: "active",
        assigned_by: actorId,
        notes: d.notes ?? null,
      })
      .select("id, profile_id, category, identifier_raw, source_kind, has_personal_email, status, assigned_at")
      .single();

    if (error) {
      return privateJson(
        errorEnvelope({
          code: error.code === "23505" ? "IDENTIFIER_CONFLICT" : "ASSIGN_FAILED",
          message: error.code === "23505" ? "That ID or account already has an active login mapping." : "Could not assign school ID.",
          requestId: guard.requestId,
        }),
        error.code === "23505" ? 409 : 400,
        guard.requestId,
        guard.routeCtx
      );
    }

    await adminDb.schema("app_private").from("audit_events").insert({
      school_id: guard.schoolId,
      actor_profile_id: actorId,
      action: "auth.login_id_assigned",
      entity_type: "login_identifiers",
      entity_id: inserted.id,
      summary_json: { category: d.category, sourceKind: d.sourceKind, hasPersonalEmail: d.hasPersonalEmail },
    });

    return privateJson({ success: true, requestId: guard.requestId, item: inserted }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "revoke") {
    const nowIso = new Date().toISOString();
    const { data: upd, error } = await adminDb
      .from("login_identifiers")
      .update({ status: "revoked", revoked_by: actorId, revoked_at: nowIso, updated_at: nowIso })
      .eq("school_id", guard.schoolId)
      .eq("id", d.identifierId)
      .eq("status", "active")
      .select("id, profile_id, category, status, revoked_at")
      .maybeSingle();
    if (error || !upd) {
      return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Active school ID not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }
    await adminDb.schema("app_private").from("audit_events").insert({
      school_id: guard.schoolId,
      actor_profile_id: actorId,
      action: "auth.login_id_revoked",
      entity_type: "login_identifiers",
      entity_id: upd.id,
      summary_json: { category: upd.category, reason: d.reason },
    });
    return privateJson({ success: true, requestId: guard.requestId, item: upd }, 200, guard.requestId, guard.routeCtx);
  }

  // issue_recovery_token
  const { data: ident } = await adminDb
    .from("login_identifiers")
    .select("id, profile_id, category, status")
    .eq("school_id", guard.schoolId)
    .eq("id", d.identifierId)
    .eq("status", "active")
    .maybeSingle();
  if (!ident) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Active school ID not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }
  const plainToken = generateOneTimeRecoveryToken();
  const tokenHash = await sha256HexText(plainToken);
  const expiresAt = new Date(Date.now() + d.expiresInHours * 3600_000).toISOString();
  const { error: tokErr } = await adminDb.schema("app_private").from("id_recovery_tokens").insert({
    school_id: guard.schoolId,
    login_identifier_id: ident.id,
    profile_id: ident.profile_id,
    token_hash: tokenHash,
    issued_by: actorId,
    expires_at: expiresAt,
  });
  if (tokErr) {
    return privateJson(errorEnvelope({ code: "TOKEN_FAILED", message: "Could not issue recovery code.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }
  await adminDb.schema("app_private").from("audit_events").insert({
    school_id: guard.schoolId,
    actor_profile_id: actorId,
    action: "auth.recovery_token_issued",
    entity_type: "login_identifiers",
    entity_id: ident.id,
    summary_json: { category: ident.category, expiresAt },
  });
  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      recoveryToken: plainToken,
      expiresAt,
      note: "Shown once only. Hand directly to the verified user in person; never post in chat or email.",
    },
    201,
    guard.requestId,
    guard.routeCtx
  );
}
