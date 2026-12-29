import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../packages/contracts/src/index.js";
import commsDomain from "../../../../../../packages/domain/src/comms.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getCommsAdminClient, getEffectiveDeliveryPolicy, mapCommsError, requireCommsStaffApi } from "@/server/comms/db";
import { isTeacherAuthorizedForSectionDate } from "@/server/academics/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { evaluateBroadcastAudience, renderTemplate } = commsDomain;

const CommsActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save_broadcast"),
    id: z.string().uuid().optional(),
    titleEn: z.string().trim().min(3).max(140),
    bodyEn: z.string().trim().min(5).max(2000),
    titleHi: z.string().trim().max(140).nullable().optional(),
    bodyHi: z.string().trim().max(2000).nullable().optional(),
    category: z.enum(["service", "urgent", "optional", "promotional"]).default("service"),
    audienceKind: z.enum(["school_all", "section", "guardians_section", "staff_role"]),
    targetSectionId: z.string().uuid().nullable().optional(),
    targetRoleCode: z.string().trim().max(40).nullable().optional(),
    channels: z.array(z.enum(["in_app", "email", "whatsapp"])).min(1).default(["in_app"]),
    actionLink: z.string().trim().max(120).nullable().optional(),
    scheduledFor: z.string().nullable().optional(),
    submitForReview: z.boolean().default(false),
    idempotencyKey: z.string().trim().min(6).max(80).optional(),
  }),
  z.object({
    action: z.literal("decide_broadcast"),
    id: z.string().uuid(),
    decision: z.enum(["approved", "rejected", "cancelled"]),
    reviewNote: z.string().trim().max(400).optional(),
  }),
  z.object({
    action: z.literal("log_manual_action"),
    outboxId: z.string().uuid().nullable().optional(),
    broadcastId: z.string().uuid().nullable().optional(),
    manualAction: z.enum(["copied", "printed", "manual_call_noted", "manual_notice_posted"]),
    locale: z.enum(["en", "hi"]).default("en"),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("retry_outbox"),
    outboxId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("save_template"),
    templateKey: z.string().trim().min(3).max(60),
    locale: z.enum(["en", "hi"]),
    channel: z.enum(["in_app", "email", "whatsapp"]),
    category: z.enum(["service", "urgent", "optional", "promotional"]).default("service"),
    subjectTemplate: z.string().trim().max(180).optional(),
    textTemplate: z.string().trim().min(4).max(2000),
    allowedVariables: z.array(z.string().trim().min(1).max(32)).max(20).default([]),
    submitForReview: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("approve_template"),
    id: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
    reviewNote: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("preview_template"),
    subjectTemplate: z.string().optional(),
    textTemplate: z.string(),
    allowedVariables: z.array(z.string()).default([]),
    sampleValues: z.record(z.string(), z.string()).default({}),
  }),
]);

async function computeAudience(admin: NonNullable<ReturnType<typeof getCommsAdminClient>>, schoolId: string, d: { audienceKind: string; targetSectionId?: string | null; targetRoleCode?: string | null }) {
  const candidates: Array<{ profileId: string; optedOut?: boolean; suppressed?: boolean; destinationValid?: boolean }> = [];
  if (d.audienceKind === "section" || d.audienceKind === "guardians_section") {
    if (!d.targetSectionId) return evaluateBroadcastAudience([]);
    const { data: enrols } = await admin.from("enrolments").select("student_id, students!inner(profile_id)").eq("school_id", schoolId).eq("section_id", d.targetSectionId).eq("status", "active");
    const studentIds = (enrols ?? []).map((e: { student_id: string }) => e.student_id);
    if (d.audienceKind === "section") {
      for (const e of (enrols ?? []) as Array<{ students?: { profile_id?: string | null } | Array<{ profile_id?: string | null }> }>) {
        const s = Array.isArray(e.students) ? e.students[0] : e.students;
        if (s?.profile_id) candidates.push({ profileId: s.profile_id });
      }
    }
    if (studentIds.length > 0) {
      const { data: links } = await admin.from("guardian_student_links").select("guardians!inner(profile_id, verification_status)").eq("school_id", schoolId).in("student_id", studentIds).is("revoked_at", null);
      for (const l of (links ?? []) as Array<{ guardians?: { profile_id?: string | null; verification_status?: string } | Array<{ profile_id?: string | null; verification_status?: string }> }>) {
        const g = Array.isArray(l.guardians) ? l.guardians[0] : l.guardians;
        if (g?.profile_id && g.verification_status === "verified") candidates.push({ profileId: g.profile_id });
      }
    }
  } else if (d.audienceKind === "staff_role" && d.targetRoleCode) {
    const { data: role } = await admin.from("roles").select("id").eq("code", d.targetRoleCode).maybeSingle();
    if (role?.id) {
      const { data: mems } = await admin.from("memberships").select("profile_id").eq("school_id", schoolId).eq("role_id", role.id).eq("status", "active");
      for (const m of mems ?? []) candidates.push({ profileId: m.profile_id });
    }
  } else {
    const { data: mems } = await admin.from("memberships").select("profile_id").eq("school_id", schoolId).eq("status", "active").limit(500);
    for (const m of mems ?? []) candidates.push({ profileId: m.profile_id });
  }

  // Enrich with active suppressions for external count honesty
  const profIds = Array.from(new Set(candidates.map((c) => c.profileId)));
  if (profIds.length > 0) {
    const { data: sups } = await admin.from("channel_suppressions").select("profile_id").eq("school_id", schoolId).eq("active", true).in("profile_id", profIds);
    const supSet = new Set((sups ?? []).map((s: { profile_id: string }) => s.profile_id));
    for (const c of candidates) {
      if (supSet.has(c.profileId)) c.suppressed = true;
    }
  }
  return evaluateBroadcastAudience(candidates);
}

export async function GET(request: NextRequest) {
  const guard = await requireCommsStaffApi(request, ["comms.author", "comms.approve", "comms.delivery.read", "comms.preferences.manage", "handoffs.manage"]);
  if (!guard.ok) return guard.response;
  const admin = getCommsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const [policy, broadcastsR, templatesR, manualQueueR, failedR, manualLogsR, sectionsR, handoffsR] = await Promise.all([
    getEffectiveDeliveryPolicy(admin, guard.schoolId),
    admin.from("communication_broadcasts").select("*").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
    admin.from("notification_templates").select("*").eq("school_id", guard.schoolId).order("updated_at", { ascending: false }).limit(60),
    admin.from("notification_outbox").select("id, event_id, channel, category, template_key, status, last_error, created_at").eq("school_id", guard.schoolId).eq("status", "manual_required").order("created_at", { ascending: false }).limit(50),
    admin.from("notification_outbox").select("id, event_id, channel, category, template_key, status, attempts, max_attempts, last_error, created_at").eq("school_id", guard.schoolId).in("status", ["retryable_failure", "unconfirmed_outcome", "permanent_failure", "bounced", "dead_letter"]).order("created_at", { ascending: false }).limit(50),
    admin.from("communication_manual_logs").select("id, outbox_id, broadcast_id, action, locale, note, recorded_at").eq("school_id", guard.schoolId).order("recorded_at", { ascending: false }).limit(40),
    admin.from("sections").select("id, name, classes(name)").eq("school_id", guard.schoolId).order("name"),
    guard.hasPerm("handoffs.manage")
      ? admin.from("bot_handoffs").select("id, handoff_ref, department, topic, contact_name, contact_phone_masked, summary, status, automation_paused, assigned_to, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(40)
      : Promise.resolve({ data: [] }),
  ]);

  // Aggregate read rate with explicit denominator (zero fake estimates!)
  const { data: inboxAgg } = await admin.from("inbox_messages").select("id, read_at").eq("school_id", guard.schoolId).limit(500);
  const totalInApp = (inboxAgg ?? []).length;
  const readInApp = (inboxAgg ?? []).filter((r: { read_at: string | null }) => Boolean(r.read_at)).length;

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      policy,
      capabilities: {
        canAuthor: guard.hasPerm("comms.author"),
        canApprove: guard.hasPerm("comms.approve"),
        canReadDelivery: guard.hasPerm("comms.delivery.read"),
        canHandleHandoffs: guard.hasPerm("handoffs.manage"),
      },
      metrics: {
        inAppTotal: totalInApp,
        inAppRead: readInApp,
        manualPending: (manualQueueR.data ?? []).length,
        failedOrDeadLetter: (failedR.data ?? []).length,
        pendingHandoffs: (handoffsR.data ?? []).filter((h: { status: string }) => h.status === "open" || h.status === "claimed").length,
      },
      broadcasts: broadcastsR.data ?? [],
      templates: templatesR.data ?? [],
      manualQueue: manualQueueR.data ?? [],
      failedQueue: failedR.data ?? [],
      manualLogs: manualLogsR.data ?? [],
      handoffs: handoffsR.data ?? [],
      sections: sectionsR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = CommsActionSchema.safeParse(raw);
  const action = parsed.success ? parsed.data.action : null;
  const isApprove = action === "decide_broadcast" || action === "approve_template";

  const guard = await requireCommsStaffApi(
    request,
    isApprove
      ? ["comms.approve"]
      : action === "retry_outbox"
      ? ["comms.delivery.read"]
      : ["comms.author", "comms.approve", "comms.delivery.read"],
    { requireAal2: isApprove }
  );
  if (!guard.ok) return guard.response;
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Review the form fields and try again.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }
  const admin = getCommsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const d = parsed.data;

  if (d.action === "preview_template") {
    const rendered = renderTemplate({
      subjectTemplate: d.subjectTemplate,
      textTemplate: d.textTemplate,
      allowedVariables: d.allowedVariables,
      values: d.sampleValues,
    });
    return privateJson({ success: true, requestId: guard.requestId, rendered }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "save_broadcast") {
    // Urgent broadcasts strictly restricted to comms.approve!
    if (d.category === "urgent" && !guard.hasPerm("comms.approve")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Only authorised school leaders can create urgent announcements.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    // Teachers may target ONLY their assigned sections!
    if ((d.audienceKind === "section" || d.audienceKind === "guardians_section") && !guard.hasPerm("comms.approve")) {
      if (!d.targetSectionId) return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Select an assigned class section.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
      const ok = await isTeacherAuthorizedForSectionDate(admin, { schoolId: guard.schoolId, teacherProfileId: guard.profileId, sectionId: d.targetSectionId });
      if (!ok) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "You can only broadcast to sections assigned to you.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }

    if (d.idempotencyKey && !d.id) {
      const { data: dup } = await admin.from("communication_broadcasts").select("*").eq("school_id", guard.schoolId).eq("idempotency_key", d.idempotencyKey).maybeSingle();
      if (dup) return privateJson({ success: true, requestId: guard.requestId, replayed: true, broadcast: dup }, 200, guard.requestId, guard.routeCtx);
    }

    const aud = await computeAudience(admin, guard.schoolId, d);
    const nextStatus = d.submitForReview ? "in_review" : "draft";

    if (d.id) {
      // Editing invalidates any prior approval (M14 stale-approval guard!)
      const { data: prev } = await admin.from("communication_broadcasts").select("content_version").eq("school_id", guard.schoolId).eq("id", d.id).maybeSingle();
      if (!prev) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Broadcast not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
      const { data: updated, error } = await admin.from("communication_broadcasts").update({
        title_en: d.titleEn, body_en: d.bodyEn, title_hi: d.titleHi ?? null, body_hi: d.bodyHi ?? null,
        category: d.category, audience_kind: d.audienceKind, target_section_id: d.targetSectionId ?? null, target_role_code: d.targetRoleCode ?? null,
        channels: d.channels, action_link: d.actionLink ?? null, scheduled_for: d.scheduledFor ?? null,
        status: nextStatus, approved_by: null, approved_at: null,
        content_version: (prev.content_version ?? 1) + 1,
        audience_eligible_count: aud.inAppEligibleCount, audience_excluded_count: aud.externalExcludedCount, exclusion_breakdown: aud.excludedReasons,
        updated_at: new Date().toISOString(),
      }).eq("school_id", guard.schoolId).eq("id", d.id).select("*").single();
      if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, broadcast: updated, audience: aud }, 200, guard.requestId, guard.routeCtx);
    }

    const { data: created, error } = await admin.from("communication_broadcasts").insert({
      school_id: guard.schoolId, title_en: d.titleEn, body_en: d.bodyEn, title_hi: d.titleHi ?? null, body_hi: d.bodyHi ?? null,
      category: d.category, audience_kind: d.audienceKind, target_section_id: d.targetSectionId ?? null, target_role_code: d.targetRoleCode ?? null,
      channels: d.channels, action_link: d.actionLink ?? null, scheduled_for: d.scheduledFor ?? null,
      status: nextStatus, created_by: guard.profileId, idempotency_key: d.idempotencyKey ?? null,
      audience_eligible_count: aud.inAppEligibleCount, audience_excluded_count: aud.externalExcludedCount, exclusion_breakdown: aud.excludedReasons,
    }).select("*").single();
    if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, broadcast: created, audience: aud }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "decide_broadcast") {
    const { data: b } = await admin.from("communication_broadcasts").select("*").eq("school_id", guard.schoolId).eq("id", d.id).maybeSingle();
    if (!b) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Broadcast not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (d.decision === "approved" && b.created_by === guard.profileId) {
      return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "A different reviewer must approve this broadcast.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }

    if (d.decision === "approved") {
      // Re-evaluate audience at approval time!
      const aud = await computeAudience(admin, guard.schoolId, { audienceKind: b.audience_kind, targetSectionId: b.target_section_id, targetRoleCode: b.target_role_code });
      const isFuture = b.scheduled_for && new Date(b.scheduled_for).getTime() > Date.now() + 30_000;
      const status = isFuture ? "scheduled" : "sent";
      const policy = await getEffectiveDeliveryPolicy(admin, guard.schoolId);

      // Write in-app inbox messages immediately if NOT future scheduled; queue external channels as manual_required in strict mode!
      if (!isFuture) {
        const eventId = crypto.randomUUID();
        for (const recipientId of aud.inAppRecipients) {
          await admin.from("inbox_messages").insert({
            school_id: guard.schoolId, event_id: eventId, recipient_profile_id: recipientId,
            subject_type: "broadcast", category: b.category, event_key: b.category === "urgent" ? "incident.urgent" : "class.notice",
            title: b.title_en, body: b.body_en, action_link: b.action_link ?? "/parent?tab=help",
          });
          for (const ch of (b.channels ?? []) as string[]) {
            if (ch === "in_app") continue;
            await admin.from("notification_outbox").insert({
              school_id: guard.schoolId, event_id: eventId, recipient_id: recipientId,
              channel: ch, category: b.category, template_key: "broadcast", template_version: b.content_version,
              payload: { subject: b.title_en, body: b.body_en, broadcastId: b.id },
              status: policy.masterOpen ? "queued" : "manual_required",
              pre_activation: !policy.masterOpen,
              last_error: policy.masterOpen ? null : "CHANNEL_DISABLED_STRICT_MODE",
            });
          }
        }
      }

      const { data: updated, error } = await admin.from("communication_broadcasts").update({
        status, approved_by: guard.profileId, approved_at: new Date().toISOString(), sent_at: isFuture ? null : new Date().toISOString(),
        review_note: d.reviewNote ?? null, audience_eligible_count: aud.inAppEligibleCount, audience_excluded_count: aud.externalExcludedCount,
        exclusion_breakdown: aud.excludedReasons, updated_at: new Date().toISOString(),
      }).eq("school_id", guard.schoolId).eq("id", b.id).select("*").single();
      if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      return privateJson({ success: true, requestId: guard.requestId, broadcast: updated, audience: aud }, 200, guard.requestId, guard.routeCtx);
    }

    const { data: updated, error } = await admin.from("communication_broadcasts").update({
      status: d.decision, review_note: d.reviewNote ?? null, updated_at: new Date().toISOString(),
    }).eq("school_id", guard.schoolId).eq("id", b.id).select("*").single();
    if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, broadcast: updated }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "log_manual_action") {
    // Manual copy/print NEVER creates a fake provider-delivered status!
    const { data: logRow, error } = await admin.from("communication_manual_logs").insert({
      school_id: guard.schoolId, outbox_id: d.outboxId ?? null, broadcast_id: d.broadcastId ?? null,
      action: d.manualAction, locale: d.locale, note: d.note ?? null, actor_profile_id: guard.profileId,
    }).select("*").single();
    if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, log: logRow }, 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "retry_outbox") {
    const { data: row } = await admin.from("notification_outbox").select("id, status, pre_activation").eq("school_id", guard.schoolId).eq("id", d.outboxId).maybeSingle();
    if (!row) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Message item not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    const policy = await getEffectiveDeliveryPolicy(admin, guard.schoolId);
    const next = policy.masterOpen ? "queued" : "manual_required";
    await admin.from("notification_outbox").update({ status: next, attempts: 0, next_attempt_at: new Date().toISOString(), last_error: policy.masterOpen ? null : "CHANNEL_DISABLED_STRICT_MODE", updated_at: new Date().toISOString() }).eq("id", d.outboxId);
    return privateJson({ success: true, requestId: guard.requestId, status: next }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "save_template") {
    const { data: prev } = await admin.from("notification_templates").select("version_no").eq("school_id", guard.schoolId).eq("template_key", d.templateKey).eq("locale", d.locale).eq("channel", d.channel).order("version_no", { ascending: false }).limit(1);
    const nextVer = (prev?.[0]?.version_no ?? 0) + 1;
    const { data: tpl, error } = await admin.from("notification_templates").insert({
      school_id: guard.schoolId, template_key: d.templateKey, version_no: nextVer, locale: d.locale, channel: d.channel,
      category: d.category, subject_template: d.subjectTemplate ?? null, text_template: d.textTemplate,
      allowed_variables: d.allowedVariables, status: d.submitForReview ? "in_review" : "draft", created_by: guard.profileId,
    }).select("*").single();
    if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, template: tpl }, 201, guard.requestId, guard.routeCtx);
  }

  // approve_template
  const { data: tRow } = await admin.from("notification_templates").select("id, created_by").eq("school_id", guard.schoolId).eq("id", d.id).maybeSingle();
  if (!tRow) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Template not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  if (d.decision === "approved" && tRow.created_by === guard.profileId) {
    return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "A different reviewer must approve this template.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
  }
  const { data: upd, error } = await admin.from("notification_templates").update({
    status: d.decision, approved_by: d.decision === "approved" ? guard.profileId : null,
    approved_at: d.decision === "approved" ? new Date().toISOString() : null, review_note: d.reviewNote ?? null, updated_at: new Date().toISOString(),
  }).eq("school_id", guard.schoolId).eq("id", d.id).select("*").single();
  if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
  return privateJson({ success: true, requestId: guard.requestId, template: upd }, 200, guard.requestId, guard.routeCtx);
}
