import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import contracts from "../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient } from "@/lib/phase3/server-db";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { requireFamilyApi } from "@/server/academics/db";

const { errorEnvelope } = contracts;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyDb = SupabaseClient<any>;

export function asCommsDb(client: unknown): AnyDb {
  return client as AnyDb;
}

export async function requireCommsStaffApi(
  request: NextRequest,
  allowedPerms: string[],
  opts: { requireAal2?: boolean } = {}
) {
  const isWrite = request.method !== "GET" && request.method !== "HEAD";
  const guard = await requireAdminApi(request, allowedPerms, {
    requireAal2: opts.requireAal2 ?? false,
    checkCsrf: isWrite,
  });
  if (!guard.ok) return guard;
  const schoolId = guard.schoolId;
  if (!schoolId || !guard.identity.profile) {
    return {
      ok: false as const,
      response: privateJson(
        errorEnvelope({
          code: "NO_SCHOOL_MEMBERSHIP",
          message: "No active school membership was found for your account.",
          requestId: guard.requestId,
        }),
        403,
        guard.requestId,
        guard.routeCtx
      ),
    };
  }
  return {
    ok: true as const,
    routeCtx: guard.routeCtx,
    identity: guard.identity,
    requestId: guard.requestId,
    schoolId,
    profileId: guard.identity.profile.id,
    hasPerm: (perm: string) =>
      guard.identity.memberships.some(
        (m) => m.schoolId === schoolId && m.permissionCodes.includes(perm)
      ),
  };
}

export interface InboxRowRaw {
  id: string;
  school_id: string;
  event_id?: string | null;
  recipient_profile_id: string;
  student_id?: string | null;
  subject_type?: string | null;
  required_scope?: string | null;
  category?: string | null;
  quarantined?: boolean | null;
  event_key: string;
  title: string;
  body: string;
  action_link: string | null;
  read_at: string | null;
  created_at: string;
}

/**
 * Resolves live student & guardian entitlements from current server-verified family context.
 * Ensures a revoked guardian link IMMEDIATELY hides previously written child-scoped inbox rows
 * across list, badge count, detail, single read, mark-all-read, and deep links!
 */
export function buildInboxAccessChecker(ctx: Awaited<ReturnType<typeof requireFamilyApi>>) {
  if (!ctx.ok) return () => false;
  const ownStudentId = ctx.ownStudent?.studentId ?? null;
  const ownSchoolId = ctx.ownStudent?.schoolId ?? null;
  const linkScopes = new Map<string, Set<string>>();
  for (const ch of ctx.linkedChildren) {
    linkScopes.set(`${ch.schoolId}:${ch.studentId}`, new Set(ch.scopes ?? []));
  }
  const staffSchoolIds = new Set(
    ctx.identity.memberships
      .filter((m) => m.permissionCodes.includes("records.read_all"))
      .map((m) => m.schoolId)
  );

  return (row: InboxRowRaw): boolean => {
    if (row.recipient_profile_id !== ctx.profileId) return false;
    if (row.quarantined === true) return false;
    if (!row.student_id) return true; // Account-wide notice or non-student alert
    if (ownStudentId && row.student_id === ownStudentId && row.school_id === ownSchoolId) {
      return true;
    }
    const reqScope = row.required_scope && row.required_scope !== "staff_assigned" ? row.required_scope : "academic";
    const scopes = linkScopes.get(`${row.school_id}:${row.student_id}`);
    if (scopes && scopes.has(reqScope)) return true;
    if (staffSchoolIds.has(row.school_id) && row.required_scope !== "case_handler") return true;
    return false;
  };
}

/**
 * Authoritative multi-gate external delivery check.
 * Fails closed unless deployment env flag, school private switch, strict mode off, AND channel flag are ALL enabled!
 */
export async function getEffectiveDeliveryPolicy(admin: AnyDb, schoolId: string) {
  const envEnabled = process.env.ENABLE_EXTERNAL_DELIVERY === "true";
  const [sspR, flagsR] = await Promise.all([
    admin
      .from("school_settings_private")
      .select(
        "strict_offline_mode, external_delivery_enabled, external_activation_at, quiet_hours_start, quiet_hours_end, whatsapp_window_hours, smtp_sender_label, smtp_reply_department"
      )
      .eq("school_id", schoolId)
      .maybeSingle(),
    admin.from("feature_flags").select("key, enabled").eq("school_id", schoolId).in("key", ["smtp_enabled", "whatsapp_enabled"]),
  ]);

  const ssp = sspR.data ?? null;
  const flagMap = new Map((flagsR.data ?? []).map((f: { key: string; enabled: boolean }) => [f.key, Boolean(f.enabled)]));
  const dbEnabled = Boolean(ssp?.external_delivery_enabled);
  const strictOffline = ssp ? Boolean(ssp.strict_offline_mode) : true;
  const masterOpen = envEnabled && dbEnabled && !strictOffline;

  return {
    envEnabled,
    dbEnabled,
    strictOffline,
    masterOpen,
    smtpAllowed: masterOpen && Boolean(flagMap.get("smtp_enabled")),
    whatsappAllowed: masterOpen && Boolean(flagMap.get("whatsapp_enabled")),
    externalActivationAt: ssp?.external_activation_at ?? null,
    quietHoursStart: String(ssp?.quiet_hours_start || "21:00"),
    quietHoursEnd: String(ssp?.quiet_hours_end || "07:00"),
    whatsappWindowHours: Number(ssp?.whatsapp_window_hours || 24),
    smtpSenderLabel: ssp?.smtp_sender_label ?? null,
    smtpReplyDepartment: ssp?.smtp_reply_department ?? null,
  };
}

export function getCommsAdminClient() {
  const c = createPhase3AdminClient();
  return c ? asCommsDb(c) : null;
}

export function makeHandoffRef(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `SKP-REQ-${hex}`;
}

export function mapCommsError(error: unknown): { status: number; code: string; message: string } {
  const msg = String((error as { message?: string })?.message ?? error ?? "");
  const code = String((error as { code?: string })?.code ?? "");
  if (msg.includes("maker_checker") || code === "23514") {
    return { status: 403, code: "SELF_APPROVAL_PROHIBITED", message: "A different reviewer must approve this item." };
  }
  if (code === "23505") {
    return { status: 409, code: "DUPLICATE_RECORD", message: "This record already exists." };
  }
  if (code === "42501") {
    return { status: 403, code: "FORBIDDEN", message: "You do not have permission for this action." };
  }
  return { status: 400, code: "OPERATION_FAILED", message: "Could not complete the request. Review the fields and try again." };
}
