import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import commsDomain from "../../../../../../../packages/domain/src/comms.js";
import { isSameOriginRequest } from "@/lib/security/csrf";
import { privateJson } from "@/lib/auth/admin-guard";
import { getCommsAdminClient, makeHandoffRef, mapCommsError, requireCommsStaffApi } from "@/server/comms/db";

export const dynamic = "force-dynamic";

const { createRequestId, errorEnvelope } = contracts;
const { maskPhone, sha256Hex } = commsDomain;

const CreateHandoffSchema = z.object({
  consentRecorded: z.boolean(),
  locale: z.enum(["en", "hi", "hinglish"]).default("en"),
  topic: z.string().trim().min(2).max(60).default("general"),
  department: z.enum(["office", "admissions", "finance", "transport", "academics"]).default("office"),
  contactName: z.string().trim().min(2).max(80),
  contactPhone: z.string().trim().min(8).max(20).optional(),
  summary: z.string().trim().min(5).max(500),
  idempotencyKey: z.string().trim().min(6).max(80).optional(),
});

const StaffHandoffActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim"), handoffId: z.string().uuid(), note: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("reassign"), handoffId: z.string().uuid(), assignedTo: z.string().uuid(), note: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("note"), handoffId: z.string().uuid(), note: z.string().trim().min(2).max(500) }),
  z.object({ action: z.literal("resolve"), handoffId: z.string().uuid(), note: z.string().trim().max(400).optional() }),
  z.object({ action: z.literal("release"), handoffId: z.string().uuid(), note: z.string().trim().max(400).optional() }),
  z.object({ action: z.literal("reopen"), handoffId: z.string().uuid(), note: z.string().trim().max(400).optional() }),
]);

/**
 * Staff queue listing (protected by `handoffs.manage`).
 * Public case lookup by name/phone is strictly prohibited!
 */
export async function GET(request: NextRequest) {
  const guard = await requireCommsStaffApi(request, ["handoffs.manage"]);
  if (!guard.ok) return guard.response;
  const admin = getCommsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const status = request.nextUrl.searchParams.get("status");
  let q = admin
    .from("bot_handoffs")
    .select("id, handoff_ref, channel, locale, topic, department, contact_name, contact_phone_masked, summary, status, automation_paused, assigned_to, expires_at, created_at, updated_at, bot_handoff_actions(id, action, note, actor_profile_id, recorded_at)")
    .eq("school_id", guard.schoolId)
    .order("created_at", { ascending: false })
    .limit(60);
  if (status && status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) {
    const m = mapCommsError(error);
    return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
  }
  return privateJson({ success: true, requestId: guard.requestId, handoffs: data ?? [] }, 200, guard.requestId, guard.routeCtx);
}

/**
 * Public consented handoff submission (`POST /api/v1/bot/handoffs`).
 * - Requires explicit `consentRecorded: true` (otherwise rejected with zero writes!)
 * - Idempotent retry yields ONE case
 * - Masks phone before storing & never echoes raw phone/secret
 */
export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id") || createRequestId();
  if (
    !isSameOriginRequest({
      requestUrl: request.url,
      originHeader: request.headers.get("origin"),
      refererHeader: request.headers.get("referer"),
      appOriginEnv: process.env.NEXT_PUBLIC_APP_ORIGIN,
      hostHeader: request.headers.get("host"),
    })
  ) {
    return NextResponse.json(
      errorEnvelope({ code: "CSRF_ORIGIN_DENIED", message: "Cross-origin request rejected.", requestId }),
      { status: 403, headers: { "X-Request-Id": requestId, "Cache-Control": "private, no-store" } }
    );
  }

  const parsed = CreateHandoffSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Please provide your name, topic, and short message.", requestId }),
      { status: 422, headers: { "X-Request-Id": requestId, "Cache-Control": "private, no-store" } }
    );
  }
  const d = parsed.data;
  if (!d.consentRecorded) {
    return NextResponse.json(
      errorEnvelope({ code: "CONSENT_REQUIRED", message: "Please confirm consent before submitting a follow-up request.", requestId }),
      { status: 422, headers: { "X-Request-Id": requestId, "Cache-Control": "private, no-store" } }
    );
  }

  const admin = getCommsAdminClient();
  if (!admin) {
    return NextResponse.json(
      errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId }),
      { status: 503, headers: { "X-Request-Id": requestId, "Cache-Control": "private, no-store" } }
    );
  }

  const { data: school } = await admin.from("schools").select("id").limit(1).maybeSingle();
  if (!school?.id) {
    return NextResponse.json(
      errorEnvelope({ code: "SCHOOL_NOT_READY", message: "Office follow-up is not ready yet.", requestId }),
      { status: 503, headers: { "X-Request-Id": requestId, "Cache-Control": "private, no-store" } }
    );
  }

  // Idempotent double-click guard
  if (d.idempotencyKey) {
    const { data: dup } = await admin
      .from("bot_handoffs")
      .select("id, handoff_ref, status, department, expires_at")
      .eq("school_id", school.id)
      .eq("idempotency_key", d.idempotencyKey)
      .maybeSingle();
    if (dup) {
      return NextResponse.json(
        { success: true, requestId, replayed: true, handoff: dup },
        { status: 200, headers: { "X-Request-Id": requestId, "Cache-Control": "private, no-store" } }
      );
    }
  }

  const ref = makeHandoffRef();
  const expiresAt = new Date(Date.now() + 14 * 86400_000).toISOString();
  const phoneMasked = d.contactPhone ? maskPhone(d.contactPhone) : null;
  const contactHash = d.contactPhone ? await sha256Hex(`handoff:${d.contactPhone.replace(/\D/g, "")}`) : null;

  const { data: created, error } = await admin
    .from("bot_handoffs")
    .insert({
      school_id: school.id,
      handoff_ref: ref,
      channel: "public",
      locale: d.locale,
      topic: d.topic,
      department: d.department,
      consent_recorded: true,
      contact_name: d.contactName,
      contact_phone_masked: phoneMasked,
      contact_ref_hash: contactHash,
      summary: d.summary,
      status: "open",
      automation_paused: true,
      idempotency_key: d.idempotencyKey ?? null,
      expires_at: expiresAt,
    })
    .select("id, handoff_ref, status, department, expires_at")
    .single();

  if (error) {
    const m = mapCommsError(error);
    return NextResponse.json(
      errorEnvelope({ code: m.code, message: m.message, requestId }),
      { status: m.status, headers: { "X-Request-Id": requestId, "Cache-Control": "private, no-store" } }
    );
  }

  await admin.from("bot_handoff_actions").insert({
    school_id: school.id,
    handoff_id: created.id,
    action: "created",
    note: `Visitor requested ${d.department} follow-up.`,
  });

  // Notify active office handlers in-app without leaking full phone number
  const { data: handlerRoles } = await admin.from("roles").select("id").in("code", ["admin", "principal", "receptionist", "admissions"]);
  const roleIds = (handlerRoles ?? []).map((r: { id: string }) => r.id);
  if (roleIds.length > 0) {
    const { data: members } = await admin.from("memberships").select("profile_id").eq("school_id", school.id).eq("status", "active").in("role_id", roleIds).limit(20);
    const seen = new Set<string>();
    for (const m of members ?? []) {
      if (seen.has(m.profile_id)) continue;
      seen.add(m.profile_id);
      await admin.from("inbox_messages").insert({
        school_id: school.id,
        event_id: crypto.randomUUID(),
        recipient_profile_id: m.profile_id,
        subject_type: "staff",
        category: "service",
        event_key: "bot.handoff_created",
        title: `New office request (${ref})`,
        body: `${d.department} inquiry received from assistant follow-up.`,
        action_link: "/staff/communications?tab=handoffs",
      });
    }
  }

  return NextResponse.json(
    { success: true, requestId, replayed: false, handoff: created },
    { status: 201, headers: { "X-Request-Id": requestId, "Cache-Control": "private, no-store" } }
  );
}

/**
 * Scoped staff actions on office handoffs (claim pauses automation; release/close resumes!).
 */
export async function PATCH(request: NextRequest) {
  const guard = await requireCommsStaffApi(request, ["handoffs.manage"]);
  if (!guard.ok) return guard.response;

  const parsed = StaffHandoffActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Check the handoff action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
  }
  const admin = getCommsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const d = parsed.data;
  const { data: row } = await admin.from("bot_handoffs").select("*").eq("school_id", guard.schoolId).eq("id", d.handoffId).maybeSingle();
  if (!row) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Office request not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

  let patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  let actionName = d.action === "note" ? "noted" : d.action === "claim" ? "claimed" : d.action === "reassign" ? "reassigned" : d.action === "resolve" ? "resolved" : d.action === "release" ? "released" : "reopened";

  if (d.action === "claim") patch = { ...patch, status: "claimed", assigned_to: guard.profileId, automation_paused: true };
  if (d.action === "reassign") patch = { ...patch, status: "claimed", assigned_to: d.assignedTo, automation_paused: true };
  if (d.action === "resolve") patch = { ...patch, status: "resolved", automation_paused: false };
  if (d.action === "release") patch = { ...patch, status: "released", assigned_to: null, automation_paused: false };
  if (d.action === "reopen") patch = { ...patch, status: "open", automation_paused: true };

  const { data: updated, error } = await admin.from("bot_handoffs").update(patch).eq("school_id", guard.schoolId).eq("id", d.handoffId).select("*").single();
  if (error) {
    const m = mapCommsError(error);
    return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
  }
  await admin.from("bot_handoff_actions").insert({
    school_id: guard.schoolId,
    handoff_id: d.handoffId,
    actor_profile_id: guard.profileId,
    action: actionName,
    note: d.note ?? null,
  });

  return privateJson({ success: true, requestId: guard.requestId, handoff: updated }, 200, guard.requestId, guard.routeCtx);
}
