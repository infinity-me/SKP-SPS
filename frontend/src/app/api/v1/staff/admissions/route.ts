import { NextRequest } from "next/server";
import { z } from "zod";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { hasSchoolCapability } from "@/lib/auth/identity";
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
  eligibility: z.string().trim().max(400).nullable().optional(),
  requiredDocs: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  feeSummary: z.string().trim().max(300).nullable().optional(),
  payableOnApply: z.boolean().default(false),
  applicationFeePaise: z.number().int().min(0).max(50000000).default(0),
  waitlistEnabled: z.boolean().default(true),
  status: z.enum(["draft", "open", "closed"]).default("draft"),
});

const AppActionSchema = z.object({
  applicationId: z.string().uuid(),
  action: z.enum([
    "review",
    "correction",
    "assessment",
    "waitlist",
    "offer",
    "release",
    "accept",
    "convert",
    "issue_link",
    "doc_review",
  ]),
  reason: z.string().trim().max(500).optional(),
  internalNote: z.string().trim().max(1000).optional(),
  expiresAt: z.string().datetime().optional(),
  releaseStatus: z.enum(["expired", "declined", "withdrawn"]).optional(),
  sectionId: z.string().uuid().optional(),
  admissionNo: z.string().trim().min(1).max(40).optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  documentId: z.string().uuid().optional(),
  validationStatus: z.enum(["verified", "rejected"]).optional(),
});

const TERMINAL_STATUSES = new Set(["enrolled", "declined", "withdrawn", "expired"]);

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["admission.review", "admission.decide", "admission.enrol"], {
    requireAal2: false,
  });
  if (!guard.ok) return guard.response;

  const db = asAnyClient(guard.routeCtx.supabase);
  const schoolId = guard.schoolId;

  const [appsR, intakesR, quotasR, yearsR, classesR, secsR, docsR, eventsR, offersR] = await Promise.all([
    db
      .from("applications")
      .select(
        "id, reference_code, academic_year_id, target_class_id, applicant_name, applicant_dob, guardian_name, contact_phone, contact_email, status, submitted_at, internal_note, family_message, payment_required_paise, payment_verified_at, enrolled_student_id, version, payload"
      )
      .eq("school_id", schoolId)
      .order("submitted_at", { ascending: false, nullsFirst: false })
      .limit(200),
    db.from("admission_intakes").select("*").eq("school_id", schoolId).order("created_at", { ascending: false }),
    db.from("seat_quotas").select("*").eq("school_id", schoolId),
    db.from("academic_years").select("id, code, is_active").eq("school_id", schoolId).order("starts_on", { ascending: false }),
    db.from("classes").select("id, name, code, sort_order").eq("school_id", schoolId).order("sort_order", { ascending: true }),
    db.from("sections").select("id, class_id, name").eq("school_id", schoolId),
    db
      .from("application_documents")
      .select("id, application_id, doc_type, original_filename, mime_type, byte_size, validation_status, reviewer_note, version_no, created_at")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false }),
    db
      .from("application_events")
      .select("id, application_id, from_status, to_status, is_family_visible, reason, occurred_at")
      .eq("school_id", schoolId)
      .order("occurred_at", { ascending: false })
      .limit(500),
    db
      .from("application_offers")
      .select("id, application_id, status, offered_at, expires_at, released_at")
      .eq("school_id", schoolId)
      .order("offered_at", { ascending: false })
      .order("id", { ascending: false }),
  ]);

  if (appsR.error || intakesR.error || quotasR.error || offersR.error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Could not load admissions workspace.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      capabilities: {
        canReview: hasSchoolCapability(guard.identity, schoolId, "admission.review"),
        canDecide: hasSchoolCapability(guard.identity, schoolId, "admission.decide"),
        canEnrol: hasSchoolCapability(guard.identity, schoolId, "admission.enrol"),
        canManageIntakes:
          hasSchoolCapability(guard.identity, schoolId, "admission.decide") ||
          hasSchoolCapability(guard.identity, schoolId, "settings.manage"),
        hasAal2: guard.identity.mfa.currentLevel === "aal2",
      },
      applications: appsR.data ?? [],
      intakes: intakesR.data ?? [],
      quotas: quotasR.data ?? [],
      academicYears: yearsR.data ?? [],
      classes: classesR.data ?? [],
      sections: secsR.data ?? [],
      documents: docsR.data ?? [],
      events: eventsR.data ?? [],
      offers: offersR.data ?? [],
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

  const admin = createPhase3AdminClient();
  if (!admin) {
    return privateJson(
      errorEnvelope({
        code: "SERVICE_UNAVAILABLE",
        message: "Server secret key is required to save intake and seat quota atomically.",
        requestId: guard.requestId,
      }),
      503,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data: result, error: rpcErr } = await admin.rpc("upsert_admission_intake_and_quota", {
    p_school_id: guard.schoolId,
    p_academic_year_id: parsed.data.academicYearId,
    p_class_id: parsed.data.classId,
    p_total_seats: parsed.data.totalSeats,
    p_opens_at: parsed.data.opensAt ?? null,
    p_closes_at: parsed.data.closesAt ?? null,
    p_eligibility: parsed.data.eligibility ?? null,
    p_required_docs: parsed.data.requiredDocs ?? [],
    p_fee_summary: parsed.data.feeSummary ?? null,
    p_payable_on_apply: parsed.data.payableOnApply,
    p_application_fee_paise: parsed.data.payableOnApply ? parsed.data.applicationFeePaise : 0,
    p_waitlist_enabled: parsed.data.waitlistEnabled,
    p_status: parsed.data.status,
    p_actor_profile_id: guard.identity.profile?.id ?? null,
  });

  if (rpcErr) {
    const msg = rpcErr.message || "";
    if (msg.includes("QUOTA_BELOW_COMMITTED")) {
      return privateJson(
        errorEnvelope({
          code: "QUOTA_BELOW_COMMITTED",
          message: "Total seats cannot be reduced below the seats already held or enrolled.",
          requestId: guard.requestId,
        }),
        409,
        guard.requestId,
        guard.routeCtx
      );
    }
    if (msg.includes("INVALID_WINDOW")) {
      return privateJson(
        errorEnvelope({
          code: "INVALID_WINDOW",
          message: "Closing date/time must be after opening date/time.",
          requestId: guard.requestId,
        }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson(
      errorEnvelope({ code: "SAVE_FAILED", message: "Could not save admission intake and seat quota.", requestId: guard.requestId }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson({ success: true, requestId: guard.requestId, intake: result }, 200, guard.requestId, guard.routeCtx);
}

export async function PATCH(request: NextRequest) {
  const raw = await request.json().catch(() => null);
  const parsed = AppActionSchema.safeParse(raw);
  if (!parsed.success) {
    const auth = await requireAdminApi(request, ["admission.review"], { requireAal2: false });
    if (!auth.ok) return auth.response;
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid application action.", requestId: auth.requestId }),
      422,
      auth.requestId,
      auth.routeCtx
    );
  }

  const needDecide = ["offer", "release", "waitlist"].includes(parsed.data.action);
  const needEnrol = parsed.data.action === "convert";
  const reqPerms = needEnrol ? ["admission.enrol"] : needDecide ? ["admission.decide"] : ["admission.review"];
  const guard = await requireAdminApi(request, reqPerms, { requireAal2: needEnrol });
  if (!guard.ok) return guard.response;

  const admin = createPhase3AdminClient();
  const db = asAnyClient(guard.routeCtx.supabase);
  const actorId = guard.identity.profile?.id ?? null;

  if (parsed.data.action === "doc_review") {
    if (!parsed.data.documentId || !parsed.data.validationStatus) {
      return privateJson(
        errorEnvelope({ code: "VALIDATION_FAILED", message: "Document ID and verification decision are required.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    if (parsed.data.validationStatus === "rejected" && !parsed.data.reason?.trim()) {
      return privateJson(
        errorEnvelope({ code: "VALIDATION_FAILED", message: "Provide a clear reason when asking a family to re-upload a document.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }

    const { data: doc, error: dErr } = await db
      .from("application_documents")
      .update({
        validation_status: parsed.data.validationStatus,
        reviewer_note: parsed.data.reason?.trim() || null,
        reviewed_by: actorId,
      })
      .eq("id", parsed.data.documentId)
      .eq("application_id", parsed.data.applicationId)
      .eq("school_id", guard.schoolId)
      .select("id, doc_type, validation_status, reviewer_note")
      .single();

    if (dErr || !doc) {
      return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Document not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    }

    const { data: currApp } = await db
      .from("applications")
      .select("status")
      .eq("id", parsed.data.applicationId)
      .eq("school_id", guard.schoolId)
      .maybeSingle();

    await db.from("application_events").insert({
      school_id: guard.schoolId,
      application_id: parsed.data.applicationId,
      actor_profile_id: actorId,
      from_status: currApp?.status ?? "under_review",
      to_status: currApp?.status ?? "under_review",
      is_family_visible: parsed.data.validationStatus === "rejected",
      reason:
        parsed.data.validationStatus === "rejected"
          ? `Document (${String(doc.doc_type).replace(/_/g, " ")}) needs replacement: ${parsed.data.reason?.trim()}`
          : `Document (${String(doc.doc_type).replace(/_/g, " ")}) verified by office.`,
    });

    return privateJson({ success: true, requestId: guard.requestId, document: doc }, 200, guard.requestId, guard.routeCtx);
  }

  if (parsed.data.action === "issue_link") {
    if (!admin) {
      return privateJson(errorEnvelope({ code: "UNAVAILABLE", message: "Link generator unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);
    }
    const { token, tokenHash } = await generateHashedToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: tokRes, error: tErr } = await admin.rpc("replace_application_access_token", {
      p_school_id: guard.schoolId,
      p_application_id: parsed.data.applicationId,
      p_new_token_hash: tokenHash,
      p_expires_at: expiresAt,
      p_actor_profile_id: actorId,
    });
    if (tErr) {
      return privateJson(errorEnvelope({ code: "TOKEN_FAILED", message: "Could not replace tracking code.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);
    }
    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        trackingToken: token,
        expiresAt,
        revokedCount: (tokRes as { revokedCount?: number } | null)?.revokedCount ?? 0,
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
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
    // Preserve leading zeroes literally — only trim outer whitespace.
    const admissionNo = parsed.data.admissionNo?.trim() || "";
    if (!parsed.data.sectionId || !admissionNo || !parsed.data.effectiveFrom) {
      return privateJson(
        errorEnvelope({ code: "VALIDATION_FAILED", message: "Choose a section, official admission number, and start date.", requestId: guard.requestId }),
        422,
        guard.requestId,
        guard.routeCtx
      );
    }
    const { data, error } = await admin.rpc("convert_application_to_student", {
      p_school_id: guard.schoolId,
      p_application_id: parsed.data.applicationId,
      p_section_id: parsed.data.sectionId,
      p_admission_no: admissionNo,
      p_effective_from: parsed.data.effectiveFrom,
      p_actor_profile_id: actorId,
    });
    if (error) {
      const msg = error.message || "";
      const unpaid = msg.includes("PAYMENT_VERIFICATION_PENDING");
      const outside = msg.includes("ENROLMENT_DATE_OUTSIDE_SESSION");
      const dup = error.code === "23505" || msg.includes("duplicate key") || msg.includes("ADMISSION_NO");
      return privateJson(
        errorEnvelope({
          code: unpaid
            ? "PAYMENT_VERIFICATION_PENDING"
            : outside
              ? "ENROLMENT_DATE_OUTSIDE_SESSION"
              : dup
                ? "DUPLICATE_ADMISSION_NO"
                : "CONVERSION_FAILED",
          message: unpaid
            ? "Cannot enrol yet: required admission fee verification (Phase 4) is still pending."
            : outside
              ? "Effective start date must fall within the selected school year dates."
              : dup
                ? "That admission number is already assigned to another student. Enter a unique number."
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
  if (TERMINAL_STATUSES.has(curr.status)) {
    return privateJson(
      errorEnvelope({ code: "INVALID_TRANSITION", message: "Closed or enrolled applications cannot be changed back to review.", requestId: guard.requestId }),
      409,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (parsed.data.action === "correction" && !parsed.data.reason?.trim()) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Write clear correction instructions for the family.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data: updated, error: uErr } = await db
    .from("applications")
    .update({
      status: nextStatus,
      ...(parsed.data.reason?.trim() ? { family_message: parsed.data.reason.trim() } : {}),
      ...(parsed.data.internalNote !== undefined ? { internal_note: parsed.data.internalNote.trim() || null } : {}),
    })
    .eq("id", parsed.data.applicationId)
    .eq("school_id", guard.schoolId)
    .select("id, status, version, internal_note, family_message")
    .single();

  if (uErr) return privateJson(errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update application.", requestId: guard.requestId }), 400, guard.requestId, guard.routeCtx);

  await db.from("application_events").insert({
    school_id: guard.schoolId,
    application_id: parsed.data.applicationId,
    actor_profile_id: actorId,
    from_status: curr.status,
    to_status: nextStatus,
    is_family_visible: Boolean(parsed.data.reason?.trim()),
    reason: parsed.data.reason?.trim() || `Status changed to ${nextStatus.replace(/_/g, " ")}`,
  });

  return privateJson({ success: true, requestId: guard.requestId, application: updated }, 200, guard.requestId, guard.routeCtx);
}
