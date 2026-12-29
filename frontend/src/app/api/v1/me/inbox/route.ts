import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { requireFamilyApi } from "@/server/academics/db";
import { buildInboxAccessChecker, getCommsAdminClient, type InboxRowRaw } from "@/server/comms/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const InboxActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("mark_read"), messageId: z.string().uuid() }),
  z.object({ action: z.literal("mark_all_read"), studentId: z.string().uuid().optional() }),
  z.object({
    action: z.literal("update_preferences"),
    channel: z.enum(["in_app", "email", "whatsapp", "push"]),
    category: z.enum(["service", "urgent", "optional", "promotional"]).default("service"),
    enabled: z.boolean(),
    quietHoursStart: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
    quietHoursEnd: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
    digestEnabled: z.boolean().default(false),
    preferredLocale: z.enum(["en", "hi"]).nullable().optional(),
  }),
]);

/**
 * Unified child-scoped Inbox API (`GET / POST /api/v1/me/inbox`).
 * Re-checks live student/guardian scope on EVERY row for:
 *   list · unreadCount · detail · mark_read · mark_all_read!
 * Revoked guardian grants immediately omit old child-scoped rows and refuse mark_read (403).
 */
export async function GET(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;
  const admin = getCommsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const canReadRow = buildInboxAccessChecker(ctx);
  const messageId = request.nextUrl.searchParams.get("id");
  const studentFilter = request.nextUrl.searchParams.get("studentId");
  const statusFilter = request.nextUrl.searchParams.get("status"); // unread | read | all
  const topicFilter = request.nextUrl.searchParams.get("topic");
  const limit = Math.min(Math.max(Number(request.nextUrl.searchParams.get("limit") || 40), 1), 100);

  if (messageId) {
    const { data: one } = await admin
      .from("inbox_messages")
      .select("id, school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category, quarantined, event_key, title, body, action_link, read_at, created_at")
      .eq("id", messageId)
      .maybeSingle();
    if (!one || !canReadRow(one as InboxRowRaw)) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "This message is not available for your current account permissions.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    return privateJson({ success: true, requestId: ctx.requestId, message: one }, 200, ctx.requestId, ctx.routeCtx);
  }

  const { data: allRows } = await admin
    .from("inbox_messages")
    .select("id, school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category, quarantined, event_key, title, body, action_link, read_at, created_at")
    .eq("recipient_profile_id", ctx.profileId)
    .order("created_at", { ascending: false })
    .limit(200);

  const authorized = ((allRows ?? []) as InboxRowRaw[]).filter(canReadRow);
  const unreadTotal = authorized.filter((r) => !r.read_at).length;

  let filtered = authorized;
  if (studentFilter) filtered = filtered.filter((r) => r.student_id === studentFilter);
  if (statusFilter === "unread") filtered = filtered.filter((r) => !r.read_at);
  if (statusFilter === "read") filtered = filtered.filter((r) => Boolean(r.read_at));
  if (topicFilter && topicFilter !== "all") filtered = filtered.filter((r) => r.event_key.startsWith(topicFilter) || r.category === topicFilter);

  const { data: prefs } = await admin
    .from("notification_preferences")
    .select("id, channel, category, enabled, quiet_hours_start, quiet_hours_end, digest_enabled, preferred_locale")
    .eq("profile_id", ctx.profileId);

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      unreadCount: unreadTotal,
      items: filtered.slice(0, limit).map((r) => ({
        id: r.id,
        eventKey: r.event_key,
        category: r.category,
        studentId: r.student_id,
        subjectType: r.subject_type,
        title: r.title,
        body: r.body,
        actionLink: r.action_link,
        readAt: r.read_at,
        createdAt: r.created_at,
      })),
      preferences: prefs ?? [],
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;
  const parsed = InboxActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Check the inbox action.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
  }
  const admin = getCommsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const canReadRow = buildInboxAccessChecker(ctx);
  const d = parsed.data;

  if (d.action === "mark_read") {
    const { data: row } = await admin
      .from("inbox_messages")
      .select("id, school_id, recipient_profile_id, student_id, required_scope, quarantined")
      .eq("id", d.messageId)
      .maybeSingle();
    if (!row || !canReadRow(row as InboxRowRaw)) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "This message is not accessible under your current permissions.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    await admin.from("inbox_messages").update({ read_at: new Date().toISOString() }).eq("id", d.messageId);
    return privateJson({ success: true, requestId: ctx.requestId }, 200, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "mark_all_read") {
    const { data: rows } = await admin
      .from("inbox_messages")
      .select("id, school_id, recipient_profile_id, student_id, required_scope, quarantined, read_at")
      .eq("recipient_profile_id", ctx.profileId)
      .is("read_at", null);
    const allowedIds = ((rows ?? []) as InboxRowRaw[])
      .filter((r) => canReadRow(r) && (!d.studentId || r.student_id === d.studentId))
      .map((r) => r.id);
    if (allowedIds.length > 0) {
      await admin.from("inbox_messages").update({ read_at: new Date().toISOString() }).in("id", allowedIds);
    }
    return privateJson({ success: true, requestId: ctx.requestId, markedCount: allowedIds.length }, 200, ctx.requestId, ctx.routeCtx);
  }

  // update_preferences (mandatory in_app stays enabled!)
  const schoolId = ctx.ownStudent?.schoolId || ctx.linkedChildren[0]?.schoolId || ctx.identity.memberships[0]?.schoolId;
  if (!schoolId) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "No active school context found.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
  const effectiveEnabled = d.channel === "in_app" && d.category === "service" ? true : d.enabled;
  const { data: existing } = await admin
    .from("notification_preferences")
    .select("id")
    .eq("school_id", schoolId)
    .eq("profile_id", ctx.profileId)
    .eq("channel", d.channel)
    .eq("category", d.category)
    .maybeSingle();

  if (existing?.id) {
    await admin
      .from("notification_preferences")
      .update({
        enabled: effectiveEnabled,
        quiet_hours_start: d.quietHoursStart ?? null,
        quiet_hours_end: d.quietHoursEnd ?? null,
        digest_enabled: d.digestEnabled,
        preferred_locale: d.preferredLocale ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
  } else {
    await admin.from("notification_preferences").insert({
      school_id: schoolId,
      profile_id: ctx.profileId,
      channel: d.channel,
      category: d.category,
      enabled: effectiveEnabled,
      quiet_hours_start: d.quietHoursStart ?? null,
      quiet_hours_end: d.quietHoursEnd ?? null,
      digest_enabled: d.digestEnabled,
      preferred_locale: d.preferredLocale ?? null,
    });
  }

  if (d.channel !== "in_app") {
    await admin.from("notification_consents").insert({
      school_id: schoolId,
      profile_id: ctx.profileId,
      channel: d.channel,
      purpose: d.category,
      consented: effectiveEnabled,
      source: "portal_preferences",
      recorded_by: ctx.profileId,
    });
  }

  return privateJson({ success: true, requestId: ctx.requestId, enabled: effectiveEnabled }, 200, ctx.requestId, ctx.routeCtx);
}
