import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import schoolBot from "../../../../../../../packages/school-bot/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getCommsAdminClient, mapCommsError, requireCommsStaffApi } from "@/server/comms/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { respond, APPROVED_DESTINATIONS } = schoolBot;

const AssistantActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save_draft"),
    id: z.string().uuid().optional(),
    topicLabel: z.string().trim().min(2).max(80),
    intentKey: z.string().trim().min(2).max(48),
    locale: z.enum(["en", "hi", "hinglish"]),
    triggerPhrases: z.array(z.string().trim().min(2).max(80)).min(1).max(20),
    answerText: z.string().trim().min(4).max(1500),
    actionLink: z.string().trim().max(120).nullable().optional(),
    actionLabel: z.string().trim().max(60).nullable().optional(),
    sourceType: z.enum(["editorial", "school_settings", "calendar", "fee_plans", "notices", "admissions", "policy"]).default("editorial"),
    priority: z.number().int().min(1).max(100).default(10),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    effectiveUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    submitForReview: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("decide"),
    id: z.string().uuid(),
    decision: z.enum(["approved", "rejected", "withdrawn"]),
    reviewNote: z.string().trim().max(400).optional(),
  }),
  z.object({
    action: z.literal("rollback_revision"),
    id: z.string().uuid(),
    targetRevisionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("preview"),
    message: z.string().trim().min(1).max(500),
    locale: z.enum(["en", "hi", "hinglish"]).default("en"),
    channel: z.enum(["public", "whatsapp"]).default("public"),
    testDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireCommsStaffApi(request, ["bot.draft", "bot.approve", "cms.edit", "cms.publish"]);
  if (!guard.ok) return guard.response;
  const admin = getCommsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const [answersR, revsR, statsR] = await Promise.all([
    admin.from("bot_answers").select("*").eq("school_id", guard.schoolId).order("updated_at", { ascending: false }).limit(100),
    admin.from("bot_answer_revisions").select("id, bot_answer_id, revision_no, intent_key, locale, trigger_phrases, answer_text, action_link, action_label, status, review_note, recorded_at").eq("school_id", guard.schoolId).order("recorded_at", { ascending: false }).limit(100),
    admin.from("bot_unresolved_stats").select("stat_date, locale, channel, outcome, category, hit_count").eq("school_id", guard.schoolId).order("stat_date", { ascending: false }).limit(100),
  ]);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      answers: answersR.data ?? [],
      revisions: revsR.data ?? [],
      unresolvedStats: statsR.data ?? [],
      approvedDestinations: Object.keys(APPROVED_DESTINATIONS),
      canApprove: guard.hasPerm("bot.approve"),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = AssistantActionSchema.safeParse(raw);
  const isApprove = parsed.success && (parsed.data.action === "decide" || parsed.data.action === "rollback_revision");

  const guard = await requireCommsStaffApi(
    request,
    isApprove ? ["bot.approve"] : ["bot.draft", "bot.approve"],
    { requireAal2: isApprove }
  );
  if (!guard.ok) return guard.response;
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Please review the assistant answer fields.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }
  const admin = getCommsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const d = parsed.data;

  if (d.action === "preview") {
    const { data: rows } = await admin.from("bot_answers").select("*").eq("school_id", guard.schoolId).in("status", ["draft", "in_review", "approved"]);
    const botRules = (rows ?? []).flatMap((r: { id: string; intent_key: string; locale: string; trigger_phrases: string[]; answer_text: string; action_link: string | null; action_label: string | null; priority: number; status: string; effective_from: string | null; effective_until: string | null; updated_at: string }) =>
      (r.trigger_phrases ?? []).map((phrase) => ({
        id: r.id,
        intentKey: r.intent_key,
        locale: (r.locale === "en" || r.locale === "hi" || r.locale === "hinglish" || r.locale === "all" || r.locale === "bilingual" ? r.locale : "all") as "en" | "hi" | "hinglish" | "all" | "bilingual",
        trigger: phrase,
        response: r.answer_text,
        actionLink: r.action_link,
        actionLabel: r.action_label,
        priority: r.priority,
        status: "approved" as const,
        effectiveFrom: r.effective_from,
        effectiveUntil: r.effective_until,
        revision: `${r.status}:${r.updated_at}`,
      }))
    );
    const nowDate = d.testDate ? new Date(`${d.testDate}T06:00:00+05:30`) : new Date();
    const reply = respond({ message: d.message, locale: d.locale, channel: d.channel, context: { botRules }, now: nowDate });
    return privateJson({ success: true, requestId: guard.requestId, preview: reply }, 200, guard.requestId, guard.routeCtx);
  }

  if (d.action === "save_draft") {
    // Reject unapproved destination URLs at authoring time!
    if (d.actionLink) {
      const base = d.actionLink.split("?")[0].split("#")[0];
      if (!Object.prototype.hasOwnProperty.call(APPROVED_DESTINATIONS, base)) {
        return privateJson(
          errorEnvelope({ code: "UNAPPROVED_DESTINATION", message: "Choose a link from the approved school page list.", requestId: guard.requestId }),
          422,
          guard.requestId,
          guard.routeCtx
        );
      }
    }

    // Warn on overlapping trigger phrases across same locale
    const { data: existing } = await admin.from("bot_answers").select("id, locale, trigger_phrases, status").eq("school_id", guard.schoolId).in("status", ["approved", "in_review"]);
    const normNew = new Set(d.triggerPhrases.map((p) => p.toLowerCase().trim()));
    const overlaps = (existing ?? []).filter((e: { id: string; locale: string; trigger_phrases: string[] }) =>
      e.id !== d.id && e.locale === d.locale && (e.trigger_phrases ?? []).some((p) => normNew.has(p.toLowerCase().trim()))
    );

    const nextStatus = d.submitForReview ? "in_review" : "draft";
    let saved;
    if (d.id) {
      const { data: prev } = await admin.from("bot_answers").select("revision_no").eq("school_id", guard.schoolId).eq("id", d.id).maybeSingle();
      if (!prev) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Assistant entry not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
      const { data, error } = await admin
        .from("bot_answers")
        .update({
          topic_label: d.topicLabel,
          intent_key: d.intentKey,
          locale: d.locale,
          trigger_phrases: d.triggerPhrases,
          answer_text: d.answerText,
          action_link: d.actionLink ?? null,
          action_label: d.actionLabel ?? null,
          source_type: d.sourceType,
          priority: d.priority,
          effective_from: d.effectiveFrom ?? null,
          effective_until: d.effectiveUntil ?? null,
          status: nextStatus,
          revision_no: (prev.revision_no ?? 1) + 1,
          created_by: guard.profileId,
          approved_by: null,
          review_note: null,
          updated_at: new Date().toISOString(),
        })
        .eq("school_id", guard.schoolId)
        .eq("id", d.id)
        .select("*")
        .single();
      if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      saved = data;
    } else {
      const { data, error } = await admin
        .from("bot_answers")
        .insert({
          school_id: guard.schoolId,
          topic_label: d.topicLabel,
          intent_key: d.intentKey,
          locale: d.locale,
          trigger_phrases: d.triggerPhrases,
          answer_text: d.answerText,
          action_link: d.actionLink ?? null,
          action_label: d.actionLabel ?? null,
          source_type: d.sourceType,
          priority: d.priority,
          effective_from: d.effectiveFrom ?? null,
          effective_until: d.effectiveUntil ?? null,
          status: nextStatus,
          revision_no: 1,
          created_by: guard.profileId,
        })
        .select("*")
        .single();
      if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
      saved = data;
    }

    await admin.from("bot_answer_revisions").insert({
      school_id: guard.schoolId,
      bot_answer_id: saved.id,
      revision_no: saved.revision_no,
      intent_key: saved.intent_key,
      locale: saved.locale,
      trigger_phrases: saved.trigger_phrases,
      answer_text: saved.answer_text,
      action_link: saved.action_link,
      action_label: saved.action_label,
      source_type: saved.source_type,
      status: saved.status,
      actor_profile_id: guard.profileId,
    });

    return privateJson({ success: true, requestId: guard.requestId, answer: saved, overlapCount: overlaps.length }, d.id ? 200 : 201, guard.requestId, guard.routeCtx);
  }

  if (d.action === "decide") {
    const { data: row } = await admin.from("bot_answers").select("*").eq("school_id", guard.schoolId).eq("id", d.id).maybeSingle();
    if (!row) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Assistant entry not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (d.decision === "approved" && row.created_by === guard.profileId) {
      return privateJson(errorEnvelope({ code: "SELF_APPROVAL_PROHIBITED", message: "A different reviewer must approve this answer.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    if (d.decision === "rejected" && (!d.reviewNote || d.reviewNote.length < 3)) {
      return privateJson(errorEnvelope({ code: "REASON_REQUIRED", message: "Provide a short reason when rejecting an answer.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }

    const { data: updated, error } = await admin
      .from("bot_answers")
      .update({
        status: d.decision,
        reviewed_by: guard.profileId,
        reviewed_at: new Date().toISOString(),
        approved_by: d.decision === "approved" ? guard.profileId : null,
        review_note: d.reviewNote ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("school_id", guard.schoolId)
      .eq("id", d.id)
      .select("*")
      .single();
    if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, answer: updated }, 200, guard.requestId, guard.routeCtx);
  }

  // rollback_revision creates a NEW revision from a prior snapshot (never mutates old history!)
  const { data: current } = await admin.from("bot_answers").select("*").eq("school_id", guard.schoolId).eq("id", d.id).maybeSingle();
  const { data: rev } = await admin.from("bot_answer_revisions").select("*").eq("school_id", guard.schoolId).eq("bot_answer_id", d.id).eq("id", d.targetRevisionId).maybeSingle();
  if (!current || !rev) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Revision not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

  const nextRevNo = (current.revision_no ?? 1) + 1;
  const { data: rolled, error } = await admin
    .from("bot_answers")
    .update({
      intent_key: rev.intent_key,
      locale: rev.locale,
      trigger_phrases: rev.trigger_phrases,
      answer_text: rev.answer_text,
      action_link: rev.action_link,
      action_label: rev.action_label,
      source_type: rev.source_type,
      status: "approved",
      revision_no: nextRevNo,
      reviewed_by: guard.profileId,
      reviewed_at: new Date().toISOString(),
      approved_by: guard.profileId,
      review_note: `Restored from revision ${rev.revision_no}`,
      updated_at: new Date().toISOString(),
    })
    .eq("school_id", guard.schoolId)
    .eq("id", d.id)
    .select("*")
    .single();
  if (error) { const m = mapCommsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
  await admin.from("bot_answer_revisions").insert({
    school_id: guard.schoolId,
    bot_answer_id: d.id,
    revision_no: nextRevNo,
    intent_key: rev.intent_key,
    locale: rev.locale,
    trigger_phrases: rev.trigger_phrases,
    answer_text: rev.answer_text,
    action_link: rev.action_link,
    action_label: rev.action_label,
    source_type: rev.source_type,
    status: "approved",
    review_note: `Restored from revision ${rev.revision_no}`,
    actor_profile_id: guard.profileId,
  });
  return privateJson({ success: true, requestId: guard.requestId, answer: rolled }, 200, guard.requestId, guard.routeCtx);
}
