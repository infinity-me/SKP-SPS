import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { isMembershipDateActive } from "@/lib/auth/roles";
import { generateOneTimeRecoveryToken, sha256HexText } from "@/lib/auth/school-id";
import {
  type AdminDb,
  evaluateLoginIdEligibility,
  firstRel,
  getSchoolTodayIst,
  listLinkedSourceRecords,
  loadSchoolAdminProfileIds,
  MAX_ACTIVE_ID_SCAN_ROWS,
  MAX_PROFILE_SCAN_ROWS,
} from "@/lib/auth/login-id-eligibility";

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
  linkedRecordsFor: z.string().uuid().optional(),
  linkedCategory: z.enum(["student", "staff"]).optional(),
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
          sourceRecordId: z.string().uuid().nullable().optional(),
          branchId: z.string().uuid().nullable().optional(),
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

interface EligibleProfileItem {
  id: string;
  display_name: string;
  status: string;
  categoryHint: "student" | "staff" | "both";
  contextLabel: string;
}

/**
 * School-scoped eligible account search with explicit `profilesIncomplete` reporting.
 * Never scans unscoped global tables or decides admin eligibility from a partial scan.
 * Enriches returned rows with readable class/section/admission/employee context so
 * duplicate Hindi names are unmistakably distinguishable without showing UUIDs!
 */
async function searchEligibleProfiles(
  adminDb: AdminDb,
  schoolId: string,
  opts: { pq?: string; pCategory?: "student" | "staff"; pLimit: number; pOffset: number }
): Promise<
  | { ok: true; profiles: EligibleProfileItem[]; total: number; hasMore: boolean; profilesIncomplete: boolean }
  | { ok: false; message: string }
> {
  const schoolToday = getSchoolTodayIst();
  const adminsRes = await loadSchoolAdminProfileIds(adminDb, schoolId, schoolToday);
  if (!adminsRes.ok) return { ok: false, message: adminsRes.message };

  const pqRaw = (opts.pq || "").trim();
  const pattern = pqRaw ? `%${escapeLikePattern(pqRaw)}%` : null;
  const byId = new Map<string, { id: string; display_name: string; status: string; hasStudent: boolean; hasStaff: boolean }>();
  const pageSize = 1000;
  let profilesIncomplete = false;

  for (let start = 0; start < MAX_PROFILE_SCAN_ROWS; start += pageSize) {
    let query = adminDb
      .from("memberships")
      .select("id, profile_id, valid_from, valid_to, roles!inner(code), profiles!memberships_profile_id_fkey!inner(id, display_name, status)")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .eq("profiles.status", "active")
      .order("id", { ascending: true })
      .range(start, start + pageSize - 1);
    if (pattern) {
      query = query.ilike("profiles.display_name", pattern);
    }
    const { data, error } = await query;
    if (error) return { ok: false, message: "Could not load eligible school accounts." };
    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
    for (const row of rows) {
      const rObj = firstRel<{ code?: string }>(row.roles);
      const pObj = firstRel<{ id: string; display_name: string; status: string }>(row.profiles);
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
    if (start + pageSize >= MAX_PROFILE_SCAN_ROWS) profilesIncomplete = true;
  }

  const matched = Array.from(byId.values())
    .filter((p) => {
      if (opts.pCategory === "student" && !p.hasStudent) return false;
      if (opts.pCategory === "staff" && !p.hasStaff) return false;
      return true;
    })
    .sort((a, b) => a.display_name.localeCompare(b.display_name) || a.id.localeCompare(b.id));

  const pageRaw = matched.slice(opts.pOffset, opts.pOffset + opts.pLimit);
  const pageIds = pageRaw.map((p) => p.id);

  // Enrich ONLY the returned page with readable school references (zero extra work on full list!).
  const ctxByProf = new Map<string, string[]>();
  if (pageIds.length > 0) {
    if (!opts.pCategory || opts.pCategory === "student") {
      const { data: stus } = await adminDb
        .from("students")
        .select("id, profile_id, admission_no, status")
        .eq("school_id", schoolId)
        .in("profile_id", pageIds);
      const stuList = (stus ?? []) as Array<{ id: string; profile_id: string; admission_no: string; status: string }>;
      const stuClassById = new Map<string, string>();
      if (stuList.length > 0) {
        const { data: enrs } = await adminDb
          .from("enrolments")
          .select("student_id, status, sections(name, classes(name))")
          .eq("school_id", schoolId)
          .in("student_id", stuList.map((s) => s.id))
          .eq("status", "active");
        for (const er of (enrs ?? []) as Array<Record<string, unknown>>) {
          const sid = String(er.student_id || "");
          if (!sid || stuClassById.has(sid)) continue;
          const sec = firstRel<{ name?: string; classes?: unknown }>(er.sections);
          const cls = firstRel<{ name?: string }>(sec?.classes);
          if (cls?.name) stuClassById.set(sid, sec?.name ? `${cls.name} - ${sec.name}` : cls.name);
        }
      }
      for (const s of stuList) {
        const arr = ctxByProf.get(s.profile_id) ?? [];
        const clsLbl = stuClassById.get(s.id);
        arr.push([clsLbl, `Adm ${s.admission_no}`, s.status !== "active" ? s.status : null].filter(Boolean).join(" · "));
        ctxByProf.set(s.profile_id, arr);
      }
    }
    if (!opts.pCategory || opts.pCategory === "staff") {
      const { data: emps } = await adminDb
        .from("employees")
        .select("profile_id, employee_no, designation, status")
        .eq("school_id", schoolId)
        .in("profile_id", pageIds);
      for (const e of (emps ?? []) as Array<{ profile_id: string; employee_no: string; designation: string; status: string }>) {
        const arr = ctxByProf.get(e.profile_id) ?? [];
        arr.push([`Emp ${e.employee_no}`, e.designation, e.status !== "active" ? e.status : null].filter(Boolean).join(" · "));
        ctxByProf.set(e.profile_id, arr);
      }
    }
  }

  const profiles: EligibleProfileItem[] = pageRaw.map((p) => ({
    id: p.id,
    display_name: p.display_name,
    status: p.status,
    categoryHint: p.hasStudent && p.hasStaff ? "both" : p.hasStudent ? "student" : "staff",
    contextLabel: (ctxByProf.get(p.id) ?? []).join(" / "),
  }));

  return {
    ok: true,
    profiles,
    total: matched.length,
    hasMore: opts.pOffset + profiles.length < matched.length,
    profilesIncomplete,
  };
}

/**
 * Admin-only (`roles.assign` + AAL2 MFA) explicit Registration Number & Teacher ID management.
 * - Uses shared `evaluateLoginIdEligibility` across preview, assign, reactivate, and recovery issuance.
 * - Strictly school-scoped searches with explicit `searchIncomplete` / `profilesIncomplete` / `historyPartial`.
 * - Explicit anonymous contract: malformed pagination (e.g. `?limit=999`) returns `422 private, no-store`
 *   before auth; valid anonymous list/profile/linked/audit requests return `401 private, no-store`.
 */
export async function GET(request: NextRequest) {
  const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
  const qp = QuerySchema.safeParse(rawParams);
  if (!qp.success) {
    const reqId = crypto.randomUUID();
    return privateJson(
      errorEnvelope({ code: "INVALID_QUERY", message: "Invalid search or pagination parameters.", requestId: reqId }),
      422,
      reqId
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
  const adminDb = admin as AdminDb;

  // Linked source records lookup (replaces raw UUID text input in office UI!)
  if (params.linkedRecordsFor) {
    const cat = params.linkedCategory ?? "student";
    const linked = await listLinkedSourceRecords(adminDb, guard.schoolId, params.linkedRecordsFor, cat);
    if (!linked.ok) {
      return privateJson(
        errorEnvelope({ code: "LINKED_RECORDS_FAILED", message: linked.message, requestId: guard.requestId }),
        500,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        profileId: params.linkedRecordsFor,
        category: cat,
        records: linked.records,
        branches: linked.branches,
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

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
        profilesIncomplete: profRes.profilesIncomplete,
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
  let searchIncomplete = false;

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
    items = rawItems.map((it) => ({ ...it, profiles: firstRel<{ display_name?: string; status?: string }>(it.profiles) }));
    total = count ?? items.length;
  } else {
    // Strictly school-scoped searches (NO global unscoped profile scan!) with bounded pagination + explicit `searchIncomplete` disclosure.
    const pattern = `%${escapeLikePattern(qRaw)}%`;
    const hitMap = new Map<string, string>(); // id -> assigned_at
    const pageSize = 1000;

    const collect = async (
      selectExpr: string,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      applyFilter: (q: any) => any
    ) => {
      for (let start = 0; start < MAX_ACTIVE_ID_SCAN_ROWS; start += pageSize) {
        let base = adminDb
          .from("login_identifiers")
          .select(selectExpr)
          .eq("school_id", guard.schoolId)
          .order("assigned_at", { ascending: false })
          .order("id", { ascending: false })
          .range(start, start + pageSize - 1);
        if (params.category) base = base.eq("category", params.category);
        if (params.status) base = base.eq("status", params.status);
        const res = await applyFilter(base);
        if (res.error) throw new Error("SEARCH_FAILED");
        const rows = (res.data ?? []) as Array<{ id: string; assigned_at: string }>;
        for (const r of rows) hitMap.set(r.id, r.assigned_at);
        if (rows.length < pageSize) return;
      }
      searchIncomplete = true;
    };

    try {
      await collect("id, assigned_at", (q) => q.ilike("identifier_raw", pattern));
      await collect("id, assigned_at", (q) => q.ilike("identifier_norm", pattern.toUpperCase()));
      await collect("id, assigned_at", (q) => q.ilike("source_kind", pattern));
      // School-scoped Hindi/EN name search directly joined through login_identifiers.school_id!
      await collect("id, assigned_at, profiles!login_identifiers_profile_id_fkey!inner(display_name)", (q) =>
        q.ilike("profiles.display_name", pattern)
      );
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
      items = rawItems.map((it) => ({ ...it, profiles: firstRel<{ display_name?: string; status?: string }>(it.profiles) }));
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
      profilesIncomplete: profRes.profilesIncomplete,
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
      searchIncomplete,
      ...profileBundle,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

function logAuditWriteFailure(params: {
  action: string;
  entityId: string;
  schoolId: string;
  requestId: string;
  code: string;
}) {
  // Structured sanitized trace only — zero names, IDs, passwords, or recovery tokens!
  console.error(JSON.stringify({ event: "login_id_audit_failure", ...params, at: new Date().toISOString() }));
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
  const adminDb = admin as AdminDb;
  const schoolToday = getSchoolTodayIst();

  if (d.action === "preview_batch") {
    const adminsRes = await loadSchoolAdminProfileIds(adminDb, guard.schoolId, schoolToday);
    if (!adminsRes.ok) {
      return privateJson(errorEnvelope({ code: adminsRes.code, message: adminsRes.message, requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
    }

    const seenKeys = new Set<string>();
    const seenProfCats = new Set<string>();
    const results: Array<{
      index: number;
      status: string;
      code: string;
      identifierNorm?: string;
      linkedLabel?: string | null;
      resolvedBranchId?: string | null;
      reasons: string[];
    }> = [];

    for (let idx = 0; idx < d.rows.length; idx += 1) {
      const row = d.rows[idx];
      const ev = await evaluateLoginIdEligibility(
        adminDb,
        {
          schoolId: guard.schoolId,
          schoolToday,
          profileId: row.profileId,
          category: row.category,
          identifier: row.identifier,
          sourceKind: row.sourceKind,
          sourceRecordId: row.sourceRecordId ?? null,
          branchId: row.branchId ?? null,
        },
        adminsRes.ids
      );
      if (!ev.eligible) {
        results.push({
          index: idx,
          status: ev.status,
          code: ev.primaryCode,
          identifierNorm: ev.identifierNorm,
          reasons: ev.reasons,
        });
        continue;
      }
      const idKey = `${row.category}:${ev.identifierNorm}`;
      const profKey = `${row.category}:${row.profileId}`;
      if (seenKeys.has(idKey)) {
        results.push({
          index: idx,
          status: "DUPLICATE_IN_BATCH",
          code: "DUPLICATE_IN_BATCH",
          identifierNorm: ev.identifierNorm,
          reasons: ["Duplicate school ID inside this batch preview."],
        });
        continue;
      }
      if (seenProfCats.has(profKey)) {
        results.push({
          index: idx,
          status: "DUPLICATE_PROFILE_IN_BATCH",
          code: "DUPLICATE_PROFILE_IN_BATCH",
          identifierNorm: ev.identifierNorm,
          reasons: ["Same account appears twice for this category in this batch preview."],
        });
        continue;
      }
      seenKeys.add(idKey);
      seenProfCats.add(profKey);
      results.push({
        index: idx,
        status: "READY",
        code: "READY",
        identifierNorm: ev.identifierNorm,
        linkedLabel: ev.linkedLabel ?? null,
        resolvedBranchId: ev.resolvedBranchId ?? null,
        reasons: [],
      });
    }

    return privateJson({ success: true, requestId: guard.requestId, previewOnly: true, results }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "assign") {
    // Re-evaluate live eligibility in a single atomic DB transaction alongside audit write!
    const { data: res, error } = await adminDb.rpc("p8_assign_login_id_atomic", {
      p_school_id: guard.schoolId,
      p_actor_profile_id: actorId,
      p_profile_id: d.profileId,
      p_category: d.category,
      p_identifier_raw: d.identifier,
      p_source_kind: d.sourceKind,
      p_source_record_id: d.sourceRecordId ?? null,
      p_branch_id: d.branchId ?? null,
      p_has_personal_email: d.hasPersonalEmail,
      p_notes: d.notes ?? null,
      p_request_id: guard.requestId,
    });
    if (error) {
      logAuditWriteFailure({ action: "auth.login_id_assigned", entityId: d.profileId, schoolId: guard.schoolId, requestId: guard.requestId, code: String(error.code || "RPC_ERR") });
      return privateJson(
        errorEnvelope({ code: "ASSIGN_FAILED", message: "Could not save school ID and audit record. No change was committed.", requestId: guard.requestId }),
        500,
        guard.requestId,
        guard.routeCtx
      );
    }
    const r = (res ?? {}) as { ok?: boolean; code?: string; httpStatus?: number; message?: string; item?: unknown };
    if (!r.ok || !r.item) {
      return privateJson(
        errorEnvelope({ code: r.code || "ASSIGN_FAILED", message: r.message || "Could not assign school ID.", requestId: guard.requestId }),
        r.httpStatus || 400,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson(
      { success: true, requestId: guard.requestId, item: r.item, auditRecorded: true },
      201,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (d.action === "revoke") {
    // Atomically suspends ID, increments recovery_epoch, invalidates all unused recovery codes,
    // revokes matching school-ID session entries (preserving dual-role guardian_email), and audits!
    const { data: res, error } = await adminDb.rpc("p8_revoke_login_id_atomic", {
      p_school_id: guard.schoolId,
      p_actor_profile_id: actorId,
      p_identifier_id: d.identifierId,
      p_reason: d.reason,
      p_request_id: guard.requestId,
    });
    if (error) {
      logAuditWriteFailure({ action: "auth.login_id_revoked", entityId: d.identifierId, schoolId: guard.schoolId, requestId: guard.requestId, code: String(error.code || "RPC_ERR") });
      return privateJson(
        errorEnvelope({ code: "REVOKE_FAILED", message: "Could not suspend school login ID and record audit. No change was committed.", requestId: guard.requestId }),
        500,
        guard.requestId,
        guard.routeCtx
      );
    }
    const r = (res ?? {}) as { ok?: boolean; code?: string; httpStatus?: number; message?: string; item?: unknown; sessionsRevoked?: number; recoveryTokensRevoked?: number };
    if (!r.ok || !r.item) {
      return privateJson(
        errorEnvelope({ code: r.code || "REVOKE_FAILED", message: r.message || "Could not suspend school login ID.", requestId: guard.requestId }),
        r.httpStatus || 400,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        item: r.item,
        sessionsRevoked: (r.sessionsRevoked ?? 0) > 0,
        sessionsRevokedCount: r.sessionsRevoked ?? 0,
        recoveryTokensRevoked: r.recoveryTokensRevoked ?? 0,
        auditRecorded: true,
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (d.action === "reactivate") {
    // Revalidates full live eligibility atomically with reactivation & audit (recovery_epoch never resets!).
    const { data: res, error } = await adminDb.rpc("p8_reactivate_login_id_atomic", {
      p_school_id: guard.schoolId,
      p_actor_profile_id: actorId,
      p_identifier_id: d.identifierId,
      p_reason: d.reason,
      p_request_id: guard.requestId,
    });
    if (error) {
      logAuditWriteFailure({ action: "auth.login_id_reactivated", entityId: d.identifierId, schoolId: guard.schoolId, requestId: guard.requestId, code: String(error.code || "RPC_ERR") });
      return privateJson(
        errorEnvelope({ code: "REACTIVATE_FAILED", message: "Could not reactivate school login ID and record audit. No change was committed.", requestId: guard.requestId }),
        500,
        guard.requestId,
        guard.routeCtx
      );
    }
    const r = (res ?? {}) as { ok?: boolean; code?: string; httpStatus?: number; message?: string; item?: unknown };
    if (!r.ok || !r.item) {
      return privateJson(
        errorEnvelope({ code: r.code || "REACTIVATE_FAILED", message: r.message || "Could not reactivate school login ID.", requestId: guard.requestId }),
        r.httpStatus || 400,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson(
      { success: true, requestId: guard.requestId, item: r.item, auditRecorded: true },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  // issue_recovery_token — atomic eligibility recheck + epoch-stamped hashed insert + audit!
  const plainToken = generateOneTimeRecoveryToken();
  const tokenHash = await sha256HexText(plainToken);
  const expiresAt = new Date(Date.now() + d.expiresInHours * 3600_000).toISOString();
  const { data: tokRes, error: tokErr } = await adminDb.rpc("p8_issue_recovery_token_atomic", {
    p_school_id: guard.schoolId,
    p_actor_profile_id: actorId,
    p_identifier_id: d.identifierId,
    p_token_hash: tokenHash,
    p_expires_at: expiresAt,
    p_request_id: guard.requestId,
  });
  if (tokErr) {
    logAuditWriteFailure({ action: "auth.recovery_token_issued", entityId: d.identifierId, schoolId: guard.schoolId, requestId: guard.requestId, code: String(tokErr.code || "RPC_ERR") });
    return privateJson(
      errorEnvelope({ code: "TOKEN_FAILED", message: "Could not issue recovery code and record audit. No code was saved.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }
  const tr = (tokRes ?? {}) as { ok?: boolean; code?: string; httpStatus?: number; message?: string; expiresAt?: string };
  if (!tr.ok) {
    return privateJson(
      errorEnvelope({ code: tr.code || "TOKEN_FAILED", message: tr.message || "Could not issue recovery code.", requestId: guard.requestId }),
      tr.httpStatus || 400,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      recoveryToken: plainToken,
      expiresAt: tr.expiresAt || expiresAt,
      auditRecorded: true,
      note: "Shown once only. Hand directly to the verified user in person; never post in chat or email.",
    },
    201,
    guard.requestId,
    guard.routeCtx
  );
}
