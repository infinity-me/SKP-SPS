import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { generateOneTimeRecoveryToken, normalizeSchoolId, sha256HexText } from "@/lib/auth/school-id";
import { writeAuditEvent } from "@/server/operations/db";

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
    action: z.literal("reactivate"),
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
  const q = (request.nextUrl.searchParams.get("q") || "").trim().toUpperCase();
  const catFilter = request.nextUrl.searchParams.get("category");
  const statusFilter = request.nextUrl.searchParams.get("status");
  const includeProfiles = request.nextUrl.searchParams.get("includeProfiles") === "1";

  let query = adminDb
    .from("login_identifiers")
    .select("id, profile_id, branch_id, category, identifier_raw, identifier_norm, source_kind, source_record_id, has_personal_email, status, assigned_at, revoked_at, notes, profiles!login_identifiers_profile_id_fkey(display_name, status)")
    .eq("school_id", guard.schoolId)
    .order("assigned_at", { ascending: false })
    .limit(300);
  if (catFilter === "student" || catFilter === "staff") query = query.eq("category", catFilter);
  if (statusFilter === "active" || statusFilter === "revoked") query = query.eq("status", statusFilter);

  const { data, error } = await query;

  if (error) {
    return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load login IDs.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }
  const rawItems = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const normalizedItems: Array<Record<string, unknown> & { profiles: { display_name?: string; status?: string } | null }> = rawItems.map((item) => {
    const rawProf = item.profiles;
    const profObj = (Array.isArray(rawProf) ? rawProf[0] : rawProf) as { display_name?: string; status?: string } | null | undefined;
    return {
      ...item,
      profiles: profObj ?? null,
    };
  });
  const filtered = normalizedItems.filter((item) => {
    if (!q) return true;
    const name = String(item.profiles?.display_name || "").toUpperCase();
    return (
      String(item.identifier_raw || "").toUpperCase().includes(q) ||
      String(item.identifier_norm || "").toUpperCase().includes(q) ||
      String(item.source_kind || "").toUpperCase().includes(q) ||
      name.includes(q)
    );
  });

  let profiles: Array<{ id: string; display_name: string; status: string }> = [];
  if (includeProfiles) {
    const { data: memberRows } = await adminDb
      .from("memberships")
      .select("profile_id, roles!inner(code), profiles!inner(id, display_name, status)")
      .eq("school_id", guard.schoolId)
      .eq("status", "active");
    const rows = (memberRows ?? []) as unknown as Array<Record<string, unknown>>;
    const adminProfileIds = new Set<string>();
    for (const row of rows) {
      const rObj = (Array.isArray(row.roles) ? row.roles[0] : row.roles) as { code?: string } | undefined;
      if (rObj?.code === "admin" && typeof row.profile_id === "string") adminProfileIds.add(row.profile_id);
    }
    const seen = new Set<string>();
    for (const row of rows) {
      const rObj = (Array.isArray(row.roles) ? row.roles[0] : row.roles) as { code?: string } | undefined;
      const pObj = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as { id: string; display_name: string; status: string } | undefined;
      if (rObj?.code === "admin" || rObj?.code === "guardian") continue;
      if (pObj && !adminProfileIds.has(pObj.id) && !seen.has(pObj.id) && pObj.status === "active") {
        seen.add(pObj.id);
        profiles.push(pObj);
      }
    }
    profiles.sort((a, b) => a.display_name.localeCompare(b.display_name));
  }

  return privateJson(
    { success: true, requestId: guard.requestId, items: filtered, ...(includeProfiles ? { profiles } : {}) },
    200,
    guard.requestId,
    guard.routeCtx
  );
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

    await writeAuditEvent(adminDb, {
      schoolId: guard.schoolId,
      actorProfileId: actorId,
      action: "auth.login_id_assigned",
      entityType: "login_identifiers",
      entityId: inserted.id,
      details: { category: d.category, sourceKind: d.sourceKind, hasPersonalEmail: d.hasPersonalEmail },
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
    await writeAuditEvent(adminDb, {
      schoolId: guard.schoolId,
      actorProfileId: actorId,
      action: "auth.login_id_revoked",
      entityType: "login_identifiers",
      entityId: upd.id,
      reason: d.reason,
      details: { category: upd.category },
    });
    return privateJson({ success: true, requestId: guard.requestId, item: upd }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "reactivate") {
    const nowIso = new Date().toISOString();
    const { data: upd, error } = await adminDb
      .from("login_identifiers")
      .update({ status: "active", revoked_by: null, revoked_at: null, updated_at: nowIso })
      .eq("school_id", guard.schoolId)
      .eq("id", d.identifierId)
      .eq("status", "revoked")
      .select("id, profile_id, category, identifier_raw, status")
      .maybeSingle();
    if (error) {
      return privateJson(
        errorEnvelope({
          code: error.code === "23505" ? "IDENTIFIER_CONFLICT" : "REACTIVATE_FAILED",
          message:
            error.code === "23505"
              ? "Another active login ID already uses this identifier or account."
              : "Could not reactivate school login ID.",
          requestId: guard.requestId,
        }),
        error.code === "23505" ? 409 : 400,
        guard.requestId,
        guard.routeCtx
      );
    }
    if (!upd) {
      return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Revoked school ID not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }
    await writeAuditEvent(adminDb, {
      schoolId: guard.schoolId,
      actorProfileId: actorId,
      action: "auth.login_id_reactivated",
      entityType: "login_identifiers",
      entityId: upd.id,
      reason: d.reason,
      details: { category: upd.category, identifier: upd.identifier_raw },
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
  const { error: tokErr } = await adminDb.rpc("p8_issue_id_recovery_token", {
    p_school_id: guard.schoolId,
    p_login_identifier_id: ident.id,
    p_profile_id: ident.profile_id,
    p_token_hash: tokenHash,
    p_issued_by: actorId,
    p_expires_at: expiresAt,
  });
  if (tokErr) {
    return privateJson(errorEnvelope({ code: "TOKEN_FAILED", message: "Could not issue recovery code.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }
  await writeAuditEvent(adminDb, {
    schoolId: guard.schoolId,
    actorProfileId: actorId,
    action: "auth.recovery_token_issued",
    entityType: "login_identifiers",
    entityId: ident.id,
    details: { category: ident.category, expiresAt },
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
