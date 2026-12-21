import { NextRequest } from "next/server";
import { z } from "zod";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { asAnyClient, createPhase3AdminClient, generateHashedToken } from "@/lib/phase3/server-db";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const IntakeUpsertSchema = z.object({
  kind: z.literal("intake"),
  academicYearId: z.string().uuid(),
  classId: z.string().uuid(),
  totalSeats: z.number().int().min(0).max(500),
  opensAt: z.string().datetime().nullable().optional(),
  closesAt: z.string().datetime().nullable().optional(),
  eligibility: z.string().trim().max(400).optional(),
  feeSummary: z.string().trim().max(300).optional(),
  payableOnApply: z.boolean().default(false),
  applicationFeePaise: z.number().int().min(0).max(50000000).default(0),
  waitlistEnabled: z.boolean().default(true),
  status: z.enum(["draft", "open", "closed"]).default("draft"),
});

const AppActionSchema = z.object({
  applicationId: z.string().uuid(),
  action: z.enum(["review", "correction", "assessment", "waitlist", "offer", "release", "accept", "convert", "issue_link"]),
  reason: z.string().trim().max(500).optional(),
  internalNote: z.string().trim().max(1000).optional(),
  expiresAt: z.string().datetime().optional(),
  releaseStatus: z.enum(["expired", "declined", "withdrawn"]).optional(),
  sectionId: z.string().uuid().optional(),
  admissionNo: z.string().trim().min(1).max(40).optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["admission.review", "admission.decide", "admission.enrol"], { requireAal2: false });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const schoolId = guard.schoolId;

  const [appsR, intakesR, quotasR, yearsR, classesR, secsR] = await Promise.all([
    db.from("applications").select("id, reference_code, academic_year_id, target_class_id, applicant_name, applicant_dob, guardian_name, contact_phone, contact_email, status, submitted_at, internal_note, family_message, payment_required_paise, payment_verified_at, enrolled_student_id, version").eq("school_id", schoolId).order("submitted_at", { ascending: false, nullsFirst: false }).limit(200),
    db.from("admission_intakes").select("*").eq("school_id", schoolId).order("created_at", { ascending: false }),
    db.from("seat_quotas").select("*").eq("school_id", schoolId),
    db.from("academic_years").select("id, code, is_active").eq("school_id", schoolId).order("starts_on", { ascending: false }),
    db.from("classes").select("id, name, code, sort_order").eq("school_id", schoolId).order("sort_order", { ascending: true }),
    db.from("sections").select("id, class_id, name").eq("school_id", schoolId),
  ]);

  if (appsR.error || intakesR.error || quotasR.error) {
    return privateJson(errorEnvelope({ code: "QUERY_FAILED", message: "Could not load admissions workspace.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      applications: appsR.data ?? [],
      intakes: intakesR.data ?? [],
      quotas: quotasR.data ?? [],
      academicYears: yearsR.data ?? [],
      classes: classesR.data ?? [],
      sections: secsR.data ?? [],
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["admission.decide", "settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const raw = await request.json().catch(() => null);
  const parsed = IntakeUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Please check intake dates, class, and seat quota.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const db = asAnyClient(guard.routeCtx.supabase);
  const { data: intake, error: iErr } = await db
    .from("admission_intakes")
    .upsert(
      {
        school_id: guard.schoolId,
        academic_year_id: parsed.data.academicYearId,
        class_id: parsed.data.classId,
        opens_at: parsed.data.opensAt ?? null,
        closes_at: parsed.data.closesAt ?? null,
        eligibility: parsed.data.eligibility ?? null,
        fee_summary: parsed.data.feeSummary ?? null,
        payable_on_apply: parsed.data.payableOnApply,
        application_fee_paise: parsed.data.payableOnApply ? parsed.data.applicationFeePaise : 0,
        waitlist_enabled: parsed.data.waitlistEnabled,
        status: parsed.data.status,
        created_by: guard.identity.profile?.id ?? null,
      },
      { onConflict: "school_id,academic_year_id,class_id" }
    )
    .select("*")
    .single();

  if (iErr) {
    return privateJson(errorEnvelope({ code: "SAVE_FAILED", message: "Could not save admission intake.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
  }

  const { error: qErr } = await db
    .from("seat_quotas")
    .upsert(
      {
        school_id: guard.schoolId,
        academic_year_id: parsed.data.academicYearId,
        class_id: parsed.data.classId,
        total_seats: parsed.data.totalSeats,
      },
      { onConflict: "school_id,academic_year_id,class_id" }
    );

  if (qErr) {
    return privateJson(errorEnvelope({ code: "QUOTA_FAILED", message: "Seat quota could not be updated (check existing held/enrolled seats).", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
  }

  return privateJson({ success: true, requestId: guard.requestId, intake }, 200, guard.requestId, guard.routeCtx);
}

export async function PATCH(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = AppActionSchema.safeParse(raw);
  if (!parsed.success) {
    const auth = await requireAdminApi(request, ["admission.review"], { requireAal2: false });
    if (!auth.ok) return auth.response;
    return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid application action.", requestId: auth.requestId }), 422, auth.requestId, auth.routeCtx);
  }

  const needDecide = ["offer", "release", "waitlist"].includes(parsed.data.action);
  const needEnrol = parsed.data.action === "convert";
  const reqPerms = needEnrol ? ["admission.enrol"] : needDecide ? ["admission.decide"] : ["admission.review"];
  const guard = await requireAdminApi(request, reqPerms, { requireAal2: needEnrol });
  if (!guard.ok) return guard.response;

  const admin = createPhase3AdminClient();
  const db = asAnyClient(guard.routeCtx.supabase);
  const actorId = guard.identity.profile?.id ?? null;

  if (parsed.data.action === "issue_link") {
    if (!admin) return privateJson(errorEnvelope({ code: "UNAVAILABLE", message: "Link generator unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
    const { token, tokenHash } = await generateHashedToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await admin.from("application_access_tokens").insert({
      school_id: guard.schoolId,
      application_id: parsed.data.applicationId,
      token_hash: tokenHash,
      scope: "status",
      expires_at: expiresAt,
      issued_by_profile_id: actorId,
    });
    return privateJson({ success: true, requestId: guard.requestId, trackingToken: token, expiresAt }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "offer") {
    if (!admin) return privateJson(errorEnvelope({ code: "UNAVAILABLE", message: "Seat lock service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
    const expiresAt = parsed.data.expiresAt || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await admin.rpc("offer_application_seat", {
      p_school_id: guard.schoolId,
      p_application_id: parsed.data.applicationId,
      p_expires_at: expiresAt,
      p_reason: parsed.data.reason || "Seat offered by SKP Sainik Public School.",
      p_actor_profile_id: actorId,
    });
    if (error) {
      const full = error.message?.includes("NO_SEAT_AVAILABLE");
      return privateJson(
        errorEnvelope({
          code: full ? "NO_SEAT_AVAILABLE" : "OFFER_FAILED",
          message: full ? "No open seats remain for this class quota." : "Could not issue seat offer for this application.",
          requestId: guard.requestId,
        }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "release") {
    if (!admin) return privateJson(errorEnvelope({ code: "UNAVAILABLE", message: "Seat release service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.rpc("release_application_hold", {
      p_school_id: guard.schoolId,
      p_application_id: parsed.data.applicationId,
      p_new_status: parsed.data.releaseStatus || "declined",
      p_reason: parsed.data.reason || "Updated by admissions office.",
      p_actor_profile_id: actorId,
    });
    if (error) return privateJson(errorEnvelope({ code: "RELEASE_FAILED", message: "Could not release seat hold.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "convert") {
    if (!admin) return privateJson(errorEnvelope({ code: "UNAVAILABLE", message: "Enrolment conversion unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
    if (!parsed.data.sectionId || !parsed.data.admissionNo || !parsed.data.effectiveFrom) {
      return privateJson(errorEnvelope({ code: "VALIDATION_FAILED", message: "Choose a section, admission number, and start date.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
    }
    const { data, error } = await admin.rpc("convert_application_to_student", {
      p_school_id: guard.schoolId,
      p_application_id: parsed.data.applicationId,
      p_section_id: parsed.data.sectionId,
      p_admission_no: parsed.data.admissionNo,
      p_effective_from: parsed.data.effectiveFrom,
      p_actor_profile_id: actorId,
    });
    if (error) {
      const unpaid = error.message?.includes("PAYMENT_VERIFICATION_PENDING");
      return privateJson(
        errorEnvelope({
          code: unpaid ? "PAYMENT_VERIFICATION_PENDING" : "CONVERSION_FAILED",
          message: unpaid
            ? "Cannot enrol yet: required admission fee verification (Phase 4) is still pending."
            : "Could not convert this application to a student record.",
          requestId: guard.requestId,
        }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
  }

  const nextStatusMap: Record<string, string> = {
    review: "under_review",
    correction: "correction_requested",
    assessment: "assessment",
    waitlist: "waitlisted",
    accept: "accepted",
  };
  const nextStatus = nextStatusMap[parsed.data.action];
  const { data: curr } = await db
    .from("applications")
    .select("status")
    .eq("id", parsed.data.applicationId)
    .eq("school_id", guard.schoolId)
    .maybeSingle();

  if (!curr) {
    return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Application not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
  }

  const { data: updated, error: uErr } = await db
    .from("applications")
    .update({
      status: nextStatus,
      ...(parsed.data.reason ? { family_message: parsed.data.reason } : {}),
      ...(parsed.data.internalNote !== undefined ? { internal_note: parsed.data.internalNote } : {}),
    })
    .eq("id", parsed.data.applicationId)
    .eq("school_id", guard.schoolId)
    .select("id, status, version")
    .single();

  if (uErr) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update application.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);

  await db.from("application_events").insert({
    school_id: guard.schoolId,
    application_id: parsed.data.applicationId,
    actor_profile_id: actorId,
    from_status: curr.status,
    to_status: nextStatus,
    is_family_visible: Boolean(parsed.data.reason),
    reason: parsed.data.reason || `Status changed to ${nextStatus}`,
  });

  return privateJson({ success: true, requestId: guard.requestId, application: updated }, 200, guard.requestId, guard.routeCtx);
}
