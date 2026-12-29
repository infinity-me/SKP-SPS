import { NextRequest } from "next/server";
import { z } from "zod";
import contracts from "../../../../../../packages/contracts/src/index.js";
import { createPhase3AdminClient, makeReferenceCode } from "@/lib/phase3/server-db";
import { privateJson } from "@/lib/auth/admin-guard";
import {
  asAcademicsClient,
  mapAcademicsError,
  requireFamilyApi,
  resolveScopedStudent,
} from "@/server/academics/db";
import { buildInboxAccessChecker, type InboxRowRaw } from "@/server/comms/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const FamilyActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("submit_leave"),
    studentId: z.string().uuid().optional(),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().trim().min(3).max(400),
  }),
  z.object({
    action: z.literal("withdraw_leave"),
    leaveId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("decide_leave"),
    leaveId: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("create_consent"),
    sectionId: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(3).max(120),
    activityDetails: z.string().trim().min(5).max(1000),
    deadlineAt: z.string().nullable().optional(),
    status: z.enum(["draft", "published"]).default("published"),
  }),
  z.object({
    action: z.literal("respond_consent"),
    formId: z.string().uuid(),
    studentId: z.string().uuid(),
    decision: z.enum(["approved", "declined"]),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("create_ptm_slot"),
    slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startsAt: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    endsAt: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    roomLabel: z.string().trim().max(60).optional(),
  }),
  z.object({
    action: z.literal("book_ptm_slot"),
    slotId: z.string().uuid(),
    studentId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("cancel_ptm_slot"),
    slotId: z.string().uuid(),
    reason: z.string().trim().max(240).optional(),
  }),
  z.object({
    action: z.literal("reschedule_ptm_slot"),
    oldSlotId: z.string().uuid(),
    newSlotId: z.string().uuid(),
    studentId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("publish_class_notice"),
    sectionId: z.string().uuid(),
    title: z.string().trim().min(3).max(120),
    body: z.string().trim().min(3).max(2000),
    replyHours: z.string().trim().max(80).optional(),
  }),
  z.object({
    action: z.literal("open_case"),
    category: z.enum(["feedback", "help", "attendance_correction", "grievance"]),
    studentId: z.string().uuid().nullable().optional(),
    isConfidential: z.boolean().default(false),
    subject: z.string().trim().min(3).max(140),
    body: z.string().trim().min(5).max(2000),
  }),
  z.object({
    action: z.literal("reply_case"),
    caseId: z.string().uuid(),
    body: z.string().trim().min(2).max(2000),
    isStaffInternal: z.boolean().default(false),
    newStatus: z.enum(["in_progress", "escalated", "resolved", "closed"]).optional(),
  }),
  z.object({
    action: z.literal("mark_inbox_read"),
    messageId: z.string().uuid(),
  }),
]);

export async function GET(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);

  const scope = request.nextUrl.searchParams.get("scope") || "family";
  const studentIdParam = request.nextUrl.searchParams.get("studentId");
  const canReadInbox = buildInboxAccessChecker(ctx);

  if (scope === "staff") {
    const m = ctx.identity.memberships.find((x) =>
      ["teacher", "academic_coordinator", "principal", "director"].includes(x.roleCode)
    );
    if (!m) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Staff access required.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    const canHandleCases = ctx.identity.memberships.some((x) => x.schoolId === m.schoolId && x.roleCode === "principal"); // Strict: NEVER auto-grant admin!
    const [leavesR, consentsR, ptmR, noticesR, casesR, inboxR] = await Promise.all([
      admin.from("student_leave_requests").select("*, students(full_name, admission_no)").eq("school_id", m.schoolId).order("created_at", { ascending: false }).limit(50),
      admin.from("consent_forms").select("*, consent_responses(id, student_id, decision, note, responded_at)").eq("school_id", m.schoolId).order("created_at", { ascending: false }).limit(30),
      admin.from("ptm_slots").select("*").eq("school_id", m.schoolId).order("slot_date", { ascending: true }).limit(50),
      admin.from("class_notices").select("*").eq("school_id", m.schoolId).order("published_at", { ascending: false }).limit(30),
      canHandleCases
        ? admin.from("family_cases").select("*, family_case_messages(id, author_profile_id, is_staff_internal, body, created_at)").eq("school_id", m.schoolId).order("updated_at", { ascending: false }).limit(50)
        : admin.from("family_cases").select("*, family_case_messages(id, author_profile_id, is_staff_internal, body, created_at)").eq("school_id", m.schoolId).eq("assigned_to", ctx.profileId).order("updated_at", { ascending: false }).limit(50),
      admin.from("inbox_messages").select("id, school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category, quarantined, event_key, title, body, action_link, read_at, created_at").eq("recipient_profile_id", ctx.profileId).order("created_at", { ascending: false }).limit(50),
    ]);
    return privateJson(
      {
        success: true,
        requestId: ctx.requestId,
        leaves: leavesR.data ?? [],
        consents: consentsR.data ?? [],
        ptmSlots: ptmR.data ?? [],
        classNotices: noticesR.data ?? [],
        cases: casesR.data ?? [],
        inbox: ((inboxR.data ?? []) as InboxRowRaw[]).filter(canReadInbox),
        canHandleGrievances: canHandleCases,
      },
      200,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  // Family view scoped strictly to own/permitted child
  const scoped = resolveScopedStudent(ctx, studentIdParam, "academic");
  const schoolId = scoped?.schoolId || ctx.identity.memberships[0]?.schoolId || null;

  if (!scoped) {
    // Allow viewing own submitted cases & strictly accessible non-revoked inbox rows even without linked student
    const [ownCasesR, inboxR] = await Promise.all([
      admin.from("family_cases").select("id, case_ref, category, subject, status, is_confidential, created_at, family_case_messages(id, author_profile_id, is_staff_internal, body, created_at)").eq("opened_by", ctx.profileId).order("updated_at", { ascending: false }),
      admin.from("inbox_messages").select("id, school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category, quarantined, event_key, title, body, action_link, read_at, created_at").eq("recipient_profile_id", ctx.profileId).order("created_at", { ascending: false }).limit(50),
    ]);
    const sanitizedCases = (ownCasesR.data ?? []).map((c: { family_case_messages?: Array<{ is_staff_internal: boolean }> }) => ({
      ...c,
      family_case_messages: (c.family_case_messages ?? []).filter((m) => !m.is_staff_internal),
    }));
    if (studentIdParam) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "No active access for this student.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    return privateJson(
      { success: true, requestId: ctx.requestId, leaves: [], consents: [], consentResponses: [], ptmSlots: [], classNotices: [], cases: sanitizedCases, inbox: ((inboxR.data ?? []) as InboxRowRaw[]).filter(canReadInbox) },
      200,
      ctx.requestId,
      ctx.routeCtx
    );
  }

  const { data: enrol } = await admin.from("enrolments").select("section_id").eq("school_id", scoped.schoolId).eq("student_id", scoped.studentId).eq("status", "active").limit(1).maybeSingle();

  const [leavesR, consentsR, respR, ptmR, noticesR, casesR, inboxR] = await Promise.all([
    admin.from("student_leave_requests").select("*").eq("school_id", scoped.schoolId).eq("student_id", scoped.studentId).order("created_at", { ascending: false }),
    admin.from("consent_forms").select("*").eq("school_id", scoped.schoolId).eq("status", "published").or(enrol?.section_id ? `section_id.is.null,section_id.eq.${enrol.section_id}` : "section_id.is.null"),
    admin.from("consent_responses").select("*").eq("school_id", scoped.schoolId).eq("student_id", scoped.studentId),
    admin.from("ptm_slots").select("id, teacher_profile_id, slot_date, starts_at, ends_at, room_label, status, booked_by_profile_id, booked_student_id, profiles:teacher_profile_id(display_name)").eq("school_id", scoped.schoolId).or(`status.eq.open,booked_by_profile_id.eq.${ctx.profileId}`).order("slot_date"),
    enrol?.section_id
      ? admin.from("class_notices").select("id, title, body, reply_hours, published_at").eq("school_id", scoped.schoolId).eq("section_id", enrol.section_id).order("published_at", { ascending: false }).limit(20)
      : Promise.resolve({ data: [] }),
    admin.from("family_cases").select("id, case_ref, category, student_id, subject, status, is_confidential, created_at, family_case_messages(id, author_profile_id, is_staff_internal, body, created_at)").eq("school_id", schoolId!).eq("opened_by", ctx.profileId).order("updated_at", { ascending: false }),
    admin.from("inbox_messages").select("id, school_id, event_id, recipient_profile_id, student_id, subject_type, required_scope, category, quarantined, event_key, title, body, action_link, read_at, created_at").eq("recipient_profile_id", ctx.profileId).order("created_at", { ascending: false }).limit(50),
  ]);

  // NEVER expose internal staff notes to families OR revoked child inbox messages!
  const safeCases = (casesR.data ?? []).map((c: { family_case_messages?: Array<{ is_staff_internal: boolean }> }) => ({
    ...c,
    family_case_messages: (c.family_case_messages ?? []).filter((m) => !m.is_staff_internal),
  }));
  const safeInbox = ((inboxR.data ?? []) as InboxRowRaw[]).filter(
    (row) => canReadInbox(row) && (!row.student_id || row.student_id === scoped.studentId)
  );

  return privateJson(
    {
      success: true,
      requestId: ctx.requestId,
      studentId: scoped.studentId,
      leaves: leavesR.data ?? [],
      consents: consentsR.data ?? [],
      consentResponses: respR.data ?? [],
      ptmSlots: ptmR.data ?? [],
      classNotices: noticesR.data ?? [],
      cases: safeCases,
      inbox: safeInbox,
    },
    200,
    ctx.requestId,
    ctx.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const ctx = await requireFamilyApi(request);
  if (!ctx.ok) return ctx.response;

  const parsed = FamilyActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Check the form fields and try again.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
  }

  const admin = createPhase3AdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: ctx.requestId }), 503, ctx.requestId, ctx.routeCtx);
  const db = asAcademicsClient(ctx.routeCtx.supabase);
  const d = parsed.data;

  if (d.action === "mark_inbox_read") {
    const canReadInbox = buildInboxAccessChecker(ctx);
    const { data: row } = await admin.from("inbox_messages").select("id, school_id, recipient_profile_id, student_id, required_scope, quarantined").eq("id", d.messageId).maybeSingle();
    if (!row || !canReadInbox(row as InboxRowRaw)) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not authorised to access this message.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    await admin.from("inbox_messages").update({ read_at: new Date().toISOString() }).eq("id", d.messageId);
    return privateJson({ success: true, requestId: ctx.requestId }, 200, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "submit_leave") {
    const scoped = resolveScopedStudent(ctx, d.studentId ?? null, "academic");
    if (!scoped) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not authorised to request leave for this student.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    if (d.endsOn < d.startsOn) return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "End date must be on or after start date.", requestId: ctx.requestId }), 422, ctx.requestId, ctx.routeCtx);
    const { data, error } = await admin.from("student_leave_requests").insert({
      school_id: scoped.schoolId, student_id: scoped.studentId, requested_by: ctx.profileId,
      starts_on: d.startsOn, ends_on: d.endsOn, reason: d.reason, status: "pending",
    }).select("*").single();
    if (error) { const m = mapAcademicsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: ctx.requestId }), m.status, ctx.requestId, ctx.routeCtx); }
    return privateJson({ success: true, requestId: ctx.requestId, leave: data }, 201, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "withdraw_leave") {
    const { data, error } = await admin.from("student_leave_requests").update({ status: "withdrawn" }).eq("id", d.leaveId).eq("requested_by", ctx.profileId).eq("status", "pending").select("*").single();
    if (error) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Pending leave request not found.", requestId: ctx.requestId }), 404, ctx.requestId, ctx.routeCtx);
    return privateJson({ success: true, requestId: ctx.requestId, leave: data }, 200, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "decide_leave") {
    const m = ctx.identity.memberships.find((x) => ["teacher", "academic_coordinator", "principal"].includes(x.roleCode));
    if (!m) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Staff permission required.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    const { data, error } = await admin.from("student_leave_requests").update({
      status: d.decision, reviewed_by: ctx.profileId, decision_note: d.note ?? null, reviewed_at: new Date().toISOString(),
    }).eq("school_id", m.schoolId).eq("id", d.leaveId).select("*").single();
    if (error) { const mp = mapAcademicsError(error); return privateJson(errorEnvelope({ code: mp.code, message: mp.message, requestId: ctx.requestId }), mp.status, ctx.requestId, ctx.routeCtx); }
    await admin.from("inbox_messages").insert({
      school_id: m.schoolId, event_id: crypto.randomUUID(), recipient_profile_id: data.requested_by,
      student_id: data.student_id, subject_type: "student", required_scope: "academic", category: "service",
      event_key: "leave.decided",
      title: `Leave request ${d.decision}`, body: d.note || `Your student leave request (${data.starts_on}) was ${d.decision}.`,
      action_link: `/parent?tab=tasks&child=${data.student_id}`,
    });
    return privateJson({ success: true, requestId: ctx.requestId, leave: data }, 200, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "create_consent") {
    const m = ctx.identity.memberships.find((x) => ["teacher", "academic_coordinator", "principal"].includes(x.roleCode));
    if (!m) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Staff permission required.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    const { data, error } = await admin.from("consent_forms").insert({
      school_id: m.schoolId, section_id: d.sectionId ?? null, title: d.title, activity_details: d.activityDetails,
      deadline_at: d.deadlineAt ?? null, status: d.status, created_by: ctx.profileId,
    }).select("*").single();
    if (error) { const mp = mapAcademicsError(error); return privateJson(errorEnvelope({ code: mp.code, message: mp.message, requestId: ctx.requestId }), mp.status, ctx.requestId, ctx.routeCtx); }
    return privateJson({ success: true, requestId: ctx.requestId, form: data }, 201, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "respond_consent") {
    const scoped = resolveScopedStudent(ctx, d.studentId, "academic");
    if (!scoped || !scoped.isGuardian) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Only an authorised linked guardian can respond to consent forms.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    const { data: form } = await admin.from("consent_forms").select("id, version, status").eq("school_id", scoped.schoolId).eq("id", d.formId).maybeSingle();
    if (!form || form.status !== "published") return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Consent form is not open.", requestId: ctx.requestId }), 404, ctx.requestId, ctx.routeCtx);
    const { data, error } = await admin.from("consent_responses").upsert({
      school_id: scoped.schoolId, form_id: form.id, form_version: form.version, student_id: scoped.studentId,
      responder_profile_id: ctx.profileId, decision: d.decision, note: d.note ?? null, responded_at: new Date().toISOString(),
    }, { onConflict: "school_id,form_id,form_version,student_id" }).select("*").single();
    if (error) { const mp = mapAcademicsError(error); return privateJson(errorEnvelope({ code: mp.code, message: mp.message, requestId: ctx.requestId }), mp.status, ctx.requestId, ctx.routeCtx); }
    return privateJson({ success: true, requestId: ctx.requestId, response: data }, 200, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "create_ptm_slot") {
    const m = ctx.identity.memberships.find((x) => ["teacher", "academic_coordinator", "principal"].includes(x.roleCode));
    if (!m) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Staff permission required.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    const { data, error } = await admin.from("ptm_slots").insert({
      school_id: m.schoolId, teacher_profile_id: ctx.profileId, slot_date: d.slotDate,
      starts_at: d.startsAt, ends_at: d.endsAt, room_label: d.roomLabel ?? null, status: "open",
    }).select("*").single();
    if (error) { const mp = mapAcademicsError(error); return privateJson(errorEnvelope({ code: mp.code, message: mp.message, requestId: ctx.requestId }), mp.status, ctx.requestId, ctx.routeCtx); }
    return privateJson({ success: true, requestId: ctx.requestId, slot: data }, 201, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "book_ptm_slot") {
    const scoped = resolveScopedStudent(ctx, d.studentId, "ptm");
    if (!scoped || !scoped.isGuardian) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Only an authorised linked guardian can book a PTM slot.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    // Atomic DB lock guarantees ONE concurrent winner + prevents overlapping sibling bookings!
    const { data, error } = await db.rpc("family_book_ptm_slot", {
      p_school_id: scoped.schoolId,
      p_slot_id: d.slotId,
      p_student_id: scoped.studentId,
    });
    if (error) { const mp = mapAcademicsError(error); return privateJson(errorEnvelope({ code: mp.code, message: mp.message, requestId: ctx.requestId }), mp.status, ctx.requestId, ctx.routeCtx); }
    return privateJson({ success: true, requestId: ctx.requestId, booking: data }, 200, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "cancel_ptm_slot") {
    const { data: slot } = await admin.from("ptm_slots").select("*").eq("id", d.slotId).maybeSingle();
    if (!slot || slot.status !== "booked" || slot.booked_by_profile_id !== ctx.profileId) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Only the booking guardian can cancel this PTM slot.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    await admin.from("ptm_slots").update({ status: "open", booked_by_profile_id: null, booked_student_id: null, booked_at: null, version: (slot.version ?? 1) + 1 }).eq("id", slot.id);
    const evId = crypto.randomUUID();
    await admin.from("inbox_messages").insert([
      { school_id: slot.school_id, event_id: evId, recipient_profile_id: ctx.profileId, student_id: slot.booked_student_id, subject_type: "student", required_scope: "ptm", category: "service", event_key: "ptm.cancelled", title: "PTM slot cancelled", body: d.reason || `Cancelled ${slot.slot_date} at ${slot.starts_at}.`, action_link: `/parent?tab=tasks&child=${slot.booked_student_id}` },
      { school_id: slot.school_id, event_id: evId, recipient_profile_id: slot.teacher_profile_id, subject_type: "staff", category: "service", event_key: "ptm.cancelled", title: "PTM booking cancelled", body: d.reason || `Slot on ${slot.slot_date} at ${slot.starts_at} is now open again.`, action_link: "/teacher/notice" },
    ]);
    return privateJson({ success: true, requestId: ctx.requestId }, 200, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "reschedule_ptm_slot") {
    const scoped = resolveScopedStudent(ctx, d.studentId, "ptm");
    if (!scoped || !scoped.isGuardian) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Only an authorised linked guardian can reschedule a PTM slot.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    const { data: oldSlot } = await admin.from("ptm_slots").select("*").eq("school_id", scoped.schoolId).eq("id", d.oldSlotId).maybeSingle();
    if (!oldSlot || oldSlot.booked_by_profile_id !== ctx.profileId || oldSlot.status !== "booked") {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Original booking not found.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    }
    const { error: bookErr } = await db.rpc("family_book_ptm_slot", {
      p_school_id: scoped.schoolId, p_slot_id: d.newSlotId, p_student_id: scoped.studentId,
    });
    if (bookErr) { const mp = mapAcademicsError(bookErr); return privateJson(errorEnvelope({ code: mp.code, message: mp.message, requestId: ctx.requestId }), mp.status, ctx.requestId, ctx.routeCtx); }
    await admin.from("ptm_slots").update({ status: "open", booked_by_profile_id: null, booked_student_id: null, booked_at: null, version: (oldSlot.version ?? 1) + 1 }).eq("id", oldSlot.id);
    const evId = crypto.randomUUID();
    await admin.from("inbox_messages").insert({
      school_id: scoped.schoolId, event_id: evId, recipient_profile_id: ctx.profileId, student_id: scoped.studentId, subject_type: "student", required_scope: "ptm", category: "service",
      event_key: "ptm.rescheduled", title: "PTM slot rescheduled", body: `Moved from ${oldSlot.slot_date} (${oldSlot.starts_at}).`, action_link: `/parent?tab=tasks&child=${scoped.studentId}`,
    });
    return privateJson({ success: true, requestId: ctx.requestId }, 200, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "publish_class_notice") {
    const m = ctx.identity.memberships.find((x) => ["teacher", "academic_coordinator", "principal"].includes(x.roleCode));
    if (!m) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Staff permission required.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    const { data, error } = await admin.from("class_notices").insert({
      school_id: m.schoolId, section_id: d.sectionId, author_profile_id: ctx.profileId,
      title: d.title, body: d.body, reply_hours: d.replyHours ?? null,
    }).select("*").single();
    if (error) { const mp = mapAcademicsError(error); return privateJson(errorEnvelope({ code: mp.code, message: mp.message, requestId: ctx.requestId }), mp.status, ctx.requestId, ctx.routeCtx); }

    // Emit child-scoped in-app inbox notifications for active students & verified guardians in this section
    const { data: enrols } = await admin
      .from("enrolments")
      .select("student_id, students!inner(profile_id)")
      .eq("school_id", m.schoolId)
      .eq("section_id", d.sectionId)
      .eq("status", "active");
    const studentIds = (enrols ?? []).map((e: { student_id: string }) => e.student_id);
    const inboxRows: Array<Record<string, unknown>> = [];
    const seenKey = new Set<string>();
    const evId = crypto.randomUUID();

    for (const e of (enrols ?? []) as Array<{ student_id: string; students?: { profile_id?: string | null } | Array<{ profile_id?: string | null }> }>) {
      const stu = Array.isArray(e.students) ? e.students[0] : e.students;
      if (stu?.profile_id) {
        const k = `${stu.profile_id}:${e.student_id}`;
        if (!seenKey.has(k)) {
          seenKey.add(k);
          inboxRows.push({
            school_id: m.schoolId,
            event_id: evId,
            recipient_profile_id: stu.profile_id,
            student_id: e.student_id,
            subject_type: "student",
            required_scope: "academic",
            category: "service",
            event_key: "notice.class_published",
            title: d.title,
            body: d.body.slice(0, 300),
            action_link: "/student?tab=help",
          });
        }
      }
    }
    if (studentIds.length > 0) {
      const { data: links } = await admin
        .from("guardian_student_links")
        .select("student_id, scopes, guardians!inner(profile_id, verification_status)")
        .eq("school_id", m.schoolId)
        .in("student_id", studentIds)
        .is("revoked_at", null);
      for (const l of (links ?? []) as Array<{ student_id: string; scopes?: string[]; guardians?: { profile_id?: string | null; verification_status?: string } | Array<{ profile_id?: string | null; verification_status?: string }> }>) {
        const g = Array.isArray(l.guardians) ? l.guardians[0] : l.guardians;
        const scopes = Array.isArray(l.scopes) ? l.scopes : [];
        if (g?.profile_id && g.verification_status === "verified" && (scopes.length === 0 || scopes.includes("academic"))) {
          const k = `${g.profile_id}:${l.student_id}`;
          if (!seenKey.has(k)) {
            seenKey.add(k);
            inboxRows.push({
              school_id: m.schoolId,
              event_id: evId,
              recipient_profile_id: g.profile_id,
              student_id: l.student_id,
              subject_type: "student",
              required_scope: "academic",
              category: "service",
              event_key: "notice.class_published",
              title: d.title,
              body: d.body.slice(0, 300),
              action_link: `/parent?tab=help&child=${l.student_id}`,
            });
          }
        }
      }
    }
    if (inboxRows.length > 0) {
      await admin.from("inbox_messages").insert(inboxRows);
    }

    return privateJson({ success: true, requestId: ctx.requestId, notice: data, inboxQueued: inboxRows.length }, 201, ctx.requestId, ctx.routeCtx);
  }

  if (d.action === "open_case") {
    const scoped = d.studentId ? resolveScopedStudent(ctx, d.studentId, "academic") : null;
    if (d.studentId && !scoped) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not authorised for this student.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
    const schoolId = scoped?.schoolId || ctx.ownStudent?.schoolId || ctx.linkedChildren[0]?.schoolId || ctx.identity.memberships[0]?.schoolId;
    if (!schoolId) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "No active school context found.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);

    const { data: created, error } = await admin.from("family_cases").insert({
      school_id: schoolId, case_ref: makeReferenceCode("CASE"), category: d.category,
      student_id: scoped?.studentId ?? null, opened_by: ctx.profileId,
      is_confidential: d.category === "grievance" ? true : d.isConfidential,
      status: "open", subject: d.subject,
    }).select("*").single();
    if (error) { const mp = mapAcademicsError(error); return privateJson(errorEnvelope({ code: mp.code, message: mp.message, requestId: ctx.requestId }), mp.status, ctx.requestId, ctx.routeCtx); }

    await admin.from("family_case_messages").insert({
      school_id: schoolId, case_id: created.id, author_profile_id: ctx.profileId, is_staff_internal: false, body: d.body,
    });
    return privateJson({ success: true, requestId: ctx.requestId, caseItem: created }, 201, ctx.requestId, ctx.routeCtx);
  }

  // reply_case (strict confidential handler check + zero internal notes for families!)
  const { data: fc } = await admin.from("family_cases").select("id, school_id, opened_by, assigned_to, is_confidential").eq("id", d.caseId).maybeSingle();
  if (!fc) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Case not found.", requestId: ctx.requestId }), 404, ctx.requestId, ctx.routeCtx);
  const canHandle = ctx.identity.memberships.some((x) => x.schoolId === fc.school_id && x.roleCode === "principal");
  const isAssigned = fc.assigned_to === ctx.profileId;
  const isOpener = fc.opened_by === ctx.profileId;
  if (!canHandle && !isAssigned && !isOpener) {
    return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Not authorised to access this case.", requestId: ctx.requestId }), 403, ctx.requestId, ctx.routeCtx);
  }
  const internalFlag = d.isStaffInternal && (canHandle || isAssigned);
  await admin.from("family_case_messages").insert({
    school_id: fc.school_id, case_id: fc.id, author_profile_id: ctx.profileId, is_staff_internal: internalFlag, body: d.body,
  });
  if (d.newStatus && (canHandle || isAssigned)) {
    await admin.from("family_cases").update({ status: d.newStatus, updated_at: new Date().toISOString() }).eq("id", fc.id);
  } else {
    await admin.from("family_cases").update({ updated_at: new Date().toISOString() }).eq("id", fc.id);
  }
  return privateJson({ success: true, requestId: ctx.requestId }, 200, ctx.requestId, ctx.routeCtx);
}
