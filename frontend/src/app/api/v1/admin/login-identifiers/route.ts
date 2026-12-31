import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { isMembershipDateActive } from "@/lib/auth/roles";
import { generateOneTimeRecoveryToken, normalizeSchoolId, sha256HexText } from "@/lib/auth/school-id";
import { writeAuditEvent } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const QuerySchema = z.object({
  q: z.string().max(80).optional(),
  category: z.enum(["student", "staff"]).optional(),
  status: z.enum(["active", "revoked"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  includeProfiles: z.enum(["0", "1"]).optional(),
  profilesOnly: z.enum(["0", "1"]).optional(),
  pq: z.string().max(80).optional(),
  pCategory: z.enum(["student", "staff"]).optional(),
  pLimit: z.coerce.number().int().min(1).max(100).default(30),
  pOffset: z.coerce.number().int().min(0).max(100_000).default(0),
  auditOnly: z.enum(["0", "1"]).optional(),
  aLimit: z.coerce.number().int().min(1).max(50).default(20),
  aOffset: z.coerce.number().int().min(0).max(2000).default(0),
  entityId: z.string().uuid().optional(),
});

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

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function getSchoolTodayIst(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function firstRelation<T>(rel: unknown): T | null {
  if (Array.isArray(rel)) return (rel[0] ?? null) as T | null;
  return (rel ?? null) as T | null;
}

/**
 * Loads EVERY active admin profile ID for the school across all pagination pages
 * so a second `admin` role on a later page can never make an admin eligible for school-ID login.
 */
async function loadSchoolAdminProfileIds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminDb: SupabaseClient<any>,
  schoolId: string,
  schoolToday: string
): Promise<{ ok: true; ids: Set<string> } | { ok: false; message: string }> {
  const ids = new Set<string>();
  const pageSize = 1000;
  for (let start = 0; start < 20_000; start += pageSize) {
    const { data, error } = await adminDb
      .from("memberships")
      .select("profile_id, valid_from, valid_to, roles!inner(code)")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .eq("roles.code", "admin")
      .order("id", { ascending: true })
      .range(start, start + pageSize - 1);
    if (error) return { ok: false, message: "Could not verify administrator exclusions." };
    const rows = (data ?? []) as unknown as Array<{ profile_id: string; valid_from: string; valid_to: string | null }>;
    for (const r of rows) {
      if (isMembershipDateActive(r.valid_from, r.valid_to, schoolToday)) ids.add(r.profile_id);
    }
    if (rows.length < pageSize) break;
  }
  return { ok: true, ids };
}

async function searchEligibleProfiles(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminDb: SupabaseClient<any>,
  schoolId: string,
  opts: { pq?: string; pCategory?: "student" | "staff"; pLimit: number; pOffset: number }
): Promise<
  | { ok: true; profiles: Array<{ id: string; display_name: string; status: string; categoryHint: "student" | "staff" | "both" }>; total: number; hasMore: boolean }
  | { ok: false; message: string }
> {
  const schoolToday = getSchoolTodayIst();
  const adminsRes = await loadSchoolAdminProfileIds(adminDb, schoolId, schoolToday);
  if (!adminsRes.ok) return adminsRes;

  const qNorm = (opts.pq || "").trim().toLowerCase();
  const byId = new Map<string, { id: string; display_name: string; status: string; hasStudent: boolean; hasStaff: boolean }>();
  const pageSize = 1000;

  for (let start = 0; start < 20_000; start += pageSize) {
    const { data, error } = await adminDb
      .from("memberships")
      .select("profile_id, valid_from, valid_to, roles!inner(code), profiles!memberships_profile_id_fkey!inner(id, display_name, status)")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .order("id", { ascending: true })
      .range(start, start + pageSize - 1);
    if (error) return { ok: false, message: "Could not load eligible school accounts." };
    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
    for (const row of rows) {
      const rObj = firstRelation<{ code?: string }>(row.roles);
      const pObj = firstRelation<{ id: string; display_name: string; status: string }>(row.profiles);
      const validFrom = String(row.valid_from || "1970-01-01");
      const validTo = (row.valid_to as string | null) ?? null;
      if (!rObj?.code || !pObj || pObj.status !== "active") continue;
      if (!isMembershipDateActive(validFrom, validTo, schoolToday)) continue;
      if (rObj.code === "admin" || rObj.code === "guardian") continue;
      if (adminsRes.ids.has(pObj.id)) continue;

      const cur = byId.get(pObj.id) ?? {
        id: pObj.id,
        display_name: pObj.display_name,
        status: pObj.status,
        hasStudent: false,
        hasStaff: false,
      };
      if (rObj.code === "student") cur.hasStudent = true;
      else cur.hasStaff = true;
      byId.set(pObj.id, cur);
    }
    if (rows.length < pageSize) break;
  }

  const matched = Array.from(byId.values())
    .filter((p) => {
      if (opts.pCategory === "student" && !p.hasStudent) return false;
      if (opts.pCategory === "staff" && !p.hasStaff) return false;
      if (!qNorm) return true;
      return p.display_name.toLowerCase().includes(qNorm) || p.id.toLowerCase().includes(qNorm);
    })
    .sort((a, b) => a.display_name.localeCompare(b.display_name) || a.id.localeCompare(b.id));

  const slice = matched.slice(opts.pOffset, opts.pOffset + opts.pLimit).map((p) => ({
    id: p.id,
    display_name: p.display_name,
    status: p.status,
    categoryHint: (p.hasStudent && p.hasStaff ? "both" : p.hasStudent ? "student" : "staff") as "student" | "staff" | "both",
  }));

  return {
    ok: true,
    profiles: slice,
    total: matched.length,
    hasMore: opts.pOffset + slice.length < matched.length,
  };
}

/**
 * Admin-only (roles.assign + AAL2 MFA) explicit Registration Number & Teacher ID management.
 * Server-side search before pagination, stable `(assigned_at DESC, id DESC)` tie-breaker,
 * Hindi Devanagari matching, dual-role admin exclusion across all pages, and scoped audit history.
 */
export async function GET(request: NextRequest) {
  const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
  const qp = QuerySchema.safeParse(rawParams);
  if (!qp.success) {
    return privateJson(
      errorEnvelope({ code: "INVALID_QUERY", message: "Invalid search or pagination parameters.", requestId: crypto.randomUUID() }),
      422,
      crypto.randomUUID()
    );
  }
  const params = qp.data;

  // Dedicated Login ID audit query — checks audit.read + AAL2 separately so restricted clerks receive 403!
  if (params.auditOnly === "1") {
    const audGuard = await requireAdminApi(request, ["audit.read"], { requireAal2: true });
    if (!audGuard.ok) return audGuard.response;

    const matched: Array<{
      id: string;
      action: string;
      entity_type: string;
      entity_id: string | null;
      reason: string | null;
      occurred_at: string;
      actor_display_name: string | null;
    }> = [];
    const batchSize = 200;
    const maxBatches = 10; // bounds RPC scan to latest 2,000 events on 000030 without schema changes
    let historyPartial = false;

    for (let b = 0; b < maxBatches; b += 1) {
      const { data, error } = await audGuard.routeCtx.supabase.rpc("get_admin_audit_events", {
        p_school_id: audGuard.schoolId,
        p_limit: batchSize,
        p_offset: b * batchSize,
      });
      if (error) {
        const denied = error.code === "42501" || /permission denied|forbidden|mfa/i.test(error.message || "");
        return privateJson(
          errorEnvelope({
            code: denied ? "FORBIDDEN" : "AUDIT_QUERY_FAILED",
            message: denied ? "Audit history requires audit permission and MFA." : "Could not load login ID activity history.",
            requestId: audGuard.requestId,
          }),
          denied ? 403 : 500,
          audGuard.requestId,
          audGuard.routeCtx
        );
      }
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      for (const r of rows) {
        const entityType = String(r.entity_type || "");
        const action = String(r.action || "");
        const entityId = typeof r.entity_id === "string" ? r.entity_id : null;
        const isLoginIdEvent =
          entityType === "login_identifiers" ||
          action.startsWith("auth.login_id") ||
          action === "auth.recovery_token_issued";
        if (!isLoginIdEvent) continue;
        if (params.entityId && entityId !== params.entityId) continue;
        matched.push({
          id: String(r.id || ""),
          action,
          entity_type: entityType,
          entity_id: entityId,
          reason: typeof r.reason === "string" ? r.reason : null,
          occurred_at: String(r.occurred_at || r.created_at || ""),
          actor_display_name: typeof r.actor_display_name === "string" ? r.actor_display_name : null,
        });
      }
      if (rows.length < batchSize) break;
      if (b === maxBatches - 1) historyPartial = true;
    }

    const page = matched.slice(params.aOffset, params.aOffset + params.aLimit);
    return privateJson(
      {
        success: true,
        requestId: audGuard.requestId,
        items: page,
        total: matched.length,
        hasMore: params.aOffset + page.length < matched.length,
        historyPartial,
      },
      200,
      audGuard.requestId,
      audGuard.routeCtx
    );
  }

  const guard = await requireAdminApi(request, ["roles.assign", "settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;
  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminDb = admin as SupabaseClient<any>;

  if (params.profilesOnly === "1") {
    const profRes = await searchEligibleProfiles(adminDb, guard.schoolId, {
      pq: params.pq,
      pCategory: params.pCategory,
      pLimit: params.pLimit,
      pOffset: params.pOffset,
    });
    if (!profRes.ok) {
      return privateJson(
        errorEnvelope({ code: "PROFILES_QUERY_FAILED", message: profRes.message, requestId: guard.requestId }),
        500,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        profiles: profRes.profiles,
        profileTotal: profRes.total,
        profileHasMore: profRes.hasMore,
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  const qRaw = (params.q || "").trim();
  const selectCols =
    "id, profile_id, branch_id, category, identifier_raw, identifier_norm, source_kind, source_record_id, has_personal_email, status, assigned_at, revoked_at, notes, profiles!login_identifiers_profile_id_fkey(display_name, status)";

  let items: Array<Record<string, unknown> & { profiles: { display_name?: string; status?: string } | null }> = [];
  let total = 0;

  if (!qRaw) {
    let query = adminDb
      .from("login_identifiers")
      .select(selectCols, { count: "exact" })
      .eq("school_id", guard.schoolId)
      .order("assigned_at", { ascending: false })
      .order("id", { ascending: false })
      .range(params.offset, params.offset + params.limit - 1);
    if (params.category) query = query.eq("category", params.category);
    if (params.status) query = query.eq("status", params.status);

    const { data, error, count } = await query;
    if (error) {
      return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load login IDs.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    const rawItems = (data ?? []) as unknown as Array<Record<string, unknown>>;
    items = rawItems.map((it) => ({ ...it, profiles: firstRelation<{ display_name?: string; status?: string }>(it.profiles) }));
    total = count ?? items.length;
  } else {
    // Parameterized server-side searches across raw ID, normalized ID, source_kind, and Hindi/EN display names (zero `.or()` injection!).
    const pattern = `%${escapeLikePattern(qRaw)}%`;
    const profRes = await adminDb
      .from("profiles")
      .select("id")
      .ilike("display_name", pattern)
      .limit(1000);
    if (profRes.error) {
      return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not search login ID names.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    const matchedProfIds = ((profRes.data ?? []) as Array<{ id: string }>).map((r) => r.id);

    const hitMap = new Map<string, string>(); // id -> assigned_at
    const collect = async (
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      applyFilter: (q: any) => any
    ) => {
      for (let start = 0; start < 10_000; start += 1000) {
        let base = adminDb
          .from("login_identifiers")
          .select("id, assigned_at")
          .eq("school_id", guard.schoolId)
          .order("assigned_at", { ascending: false })
          .order("id", { ascending: false })
          .range(start, start + 999);
        if (params.category) base = base.eq("category", params.category);
        if (params.status) base = base.eq("status", params.status);
        const res = await applyFilter(base);
        if (res.error) throw new Error("SEARCH_FAILED");
        const rows = (res.data ?? []) as Array<{ id: string; assigned_at: string }>;
        for (const r of rows) hitMap.set(r.id, r.assigned_at);
        if (rows.length < 1000) break;
      }
    };

    try {
      await collect((q) => q.ilike("identifier_raw", pattern));
      await collect((q) => q.ilike("identifier_norm", pattern.toUpperCase()));
      await collect((q) => q.ilike("source_kind", pattern));
      for (let i = 0; i < matchedProfIds.length; i += 200) {
        const chunk = matchedProfIds.slice(i, i + 200);
        await collect((q) => q.in("profile_id", chunk));
      }
    } catch {
      return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not search login IDs.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }

    const sortedIds = Array.from(hitMap.entries())
      .sort((a, b) => (a[1] === b[1] ? b[0].localeCompare(a[0]) : b[1].localeCompare(a[1])))
      .map(([id]) => id);
    total = sortedIds.length;
    const pageIds = sortedIds.slice(params.offset, params.offset + params.limit);

    if (pageIds.length > 0) {
      const detailRes = await adminDb
        .from("login_identifiers")
        .select(selectCols)
        .eq("school_id", guard.schoolId)
        .in("id", pageIds)
        .order("assigned_at", { ascending: false })
        .order("id", { ascending: false });
      if (detailRes.error) {
        return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load matched login IDs.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
      }
      const rawItems = (detailRes.data ?? []) as unknown as Array<Record<string, unknown>>;
      items = rawItems.map((it) => ({ ...it, profiles: firstRelation<{ display_name?: string; status?: string }>(it.profiles) }));
    }
  }

  let profileBundle: Record<string, unknown> = {};
  if (params.includeProfiles === "1") {
    const profRes = await searchEligibleProfiles(adminDb, guard.schoolId, {
      pq: params.pq,
      pCategory: params.pCategory,
      pLimit: params.pLimit,
      pOffset: params.pOffset,
    });
    if (!profRes.ok) {
      return privateJson(errorEnvelope({ code: "PROFILES_QUERY_FAILED", message: profRes.message, requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    profileBundle = {
      profiles: profRes.profiles,
      profileTotal: profRes.total,
      profileHasMore: profRes.hasMore,
    };
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      items,
      total,
      limit: params.limit,
      offset: params.offset,
      hasMore: params.offset + items.length < total,
      ...profileBundle,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["roles.assign"], { requireAal2: true });
  if (!guard.ok) return guard.response;
  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
  }

  const parsed = AdminLoginIdActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Review school ID fields.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }
  const d = parsed.data;
  const actorId = guard.identity.profile!.id;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminDb = admin as SupabaseClient<any>;

  if (d.action === "preview_batch") {
    const existingIds = new Set<string>();
    for (let start = 0; start < 20_000; start += 1000) {
      const { data, error } = await adminDb
        .from("login_identifiers")
        .select("category, identifier_norm")
        .eq("school_id", guard.schoolId)
        .eq("status", "active")
        .order("id", { ascending: true })
        .range(start, start + 999);
      if (error) {
        return privateJson(errorEnvelope({ code: "PREVIEW_FAILED", message: "Could not read existing school IDs for preview.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
      }
      const rows = (data ?? []) as Array<{ category: string; identifier_norm: string }>;
      for (const r of rows) existingIds.add(`${r.category}:${r.identifier_norm}`);
      if (rows.length < 1000) break;
    }

    const schoolToday = getSchoolTodayIst();
    const adminsRes = await loadSchoolAdminProfileIds(adminDb, guard.schoolId, schoolToday);
    if (!adminsRes.ok) {
      return privateJson(errorEnvelope({ code: "PREVIEW_FAILED", message: adminsRes.message, requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }

    const seen = new Set<string>();
    const results = d.rows.map((row, idx) => {
      if (adminsRes.ids.has(row.profileId)) {
        return { index: idx, status: "ADMIN_EMAIL_ONLY", code: "ADMIN_ACCOUNT_EMAIL_ONLY" };
      }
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

    const { data: prof, error: profErr } = await adminDb.from("profiles").select("id, status").eq("id", d.profileId).maybeSingle();
    if (profErr) {
      return privateJson(errorEnvelope({ code: "PROFILE_QUERY_FAILED", message: "Could not verify account status.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    if (!prof || prof.status !== "active") {
      return privateJson(errorEnvelope({ code: "PROFILE_INVALID", message: "Active school profile not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }

    // Check ALL active date-valid memberships for this profile inside this school!
    const schoolToday = getSchoolTodayIst();
    const { data: memRows, error: memErr } = await adminDb
      .from("memberships")
      .select("valid_from, valid_to, roles!inner(code)")
      .eq("school_id", guard.schoolId)
      .eq("profile_id", d.profileId)
      .eq("status", "active");
    if (memErr) {
      return privateJson(errorEnvelope({ code: "MEMBERSHIP_QUERY_FAILED", message: "Could not verify school membership.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    const activeRoles = new Set<string>();
    for (const m of (memRows ?? []) as unknown as Array<{ valid_from: string; valid_to: string | null; roles: unknown }>) {
      const roleObj = firstRelation<{ code?: string }>(m.roles);
      if (roleObj?.code && isMembershipDateActive(m.valid_from, m.valid_to, schoolToday)) {
        activeRoles.add(roleObj.code);
      }
    }
    if (activeRoles.has("admin")) {
      return privateJson(
        errorEnvelope({ code: "ADMIN_ACCOUNT_EMAIL_ONLY", message: "Administrator accounts must use Admin Email + MFA only.", requestId: guard.requestId }),
        403,
        guard.requestId,
        guard.routeCtx
      );
    }
    if (d.category === "student" && !activeRoles.has("student")) {
      return privateJson(
        errorEnvelope({ code: "CATEGORY_ROLE_MISMATCH", message: "Target account does not have an active student membership.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    const hasStaffRole = Array.from(activeRoles).some((rc) => rc !== "student" && rc !== "guardian" && rc !== "admin");
    if (d.category === "staff" && !hasStaffRole) {
      return privateJson(
        errorEnvelope({ code: "CATEGORY_ROLE_MISMATCH", message: "Target account does not have an active staff membership.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }

    if (d.sourceKind === "student_admission_no" || d.sourceKind === "student_sr_no") {
      if (d.category !== "student" || !d.sourceRecordId) {
        return privateJson(errorEnvelope({ code: "SOURCE_MISMATCH", message: "Student source record is required for student Registration Numbers.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      const { data: stu, error: stuErr } = await adminDb
        .from("students")
        .select("id, admission_no, sr_no, profile_id")
        .eq("school_id", guard.schoolId)
        .eq("id", d.sourceRecordId)
        .maybeSingle();
      if (stuErr) {
        return privateJson(errorEnvelope({ code: "SOURCE_QUERY_FAILED", message: "Could not verify student record.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
      }
      const expected = d.sourceKind === "student_admission_no" ? stu?.admission_no : stu?.sr_no;
      if (!stu || stu.profile_id !== d.profileId || !expected || String(expected).trim().toUpperCase() !== idCheck.norm) {
        return privateJson(errorEnvelope({ code: "SOURCE_MISMATCH", message: "Identifier does not match the linked student record.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
    }
    if (d.sourceKind === "employee_no") {
      if (d.category !== "staff" || !d.sourceRecordId) {
        return privateJson(errorEnvelope({ code: "SOURCE_MISMATCH", message: "Employee source record is required for Teacher ID linked to employee number.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      }
      const { data: emp, error: empErr } = await adminDb
        .from("employees")
        .select("id, employee_no, profile_id")
        .eq("school_id", guard.schoolId)
        .eq("id", d.sourceRecordId)
        .maybeSingle();
      if (empErr) {
        return privateJson(errorEnvelope({ code: "SOURCE_QUERY_FAILED", message: "Could not verify employee record.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
      }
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
    if (error) {
      return privateJson(errorEnvelope({ code: "REVOKE_FAILED", message: "Could not suspend school login ID.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }
    if (!upd) {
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
  const { data: ident, error: identErr } = await adminDb
    .from("login_identifiers")
    .select("id, profile_id, category, status")
    .eq("school_id", guard.schoolId)
    .eq("id", d.identifierId)
    .eq("status", "active")
    .maybeSingle();
  if (identErr) {
    return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not look up school ID.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }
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
