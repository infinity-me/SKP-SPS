import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson } from "@/lib/auth/admin-guard";
import { mapPgError, requireRegistryApi } from "@/lib/auth/registry-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const ProposeSchema = z.object({
  source_student_id: z.string().uuid(),
  target_student_id: z.string().uuid(),
  reason: z.string().trim().min(5).max(300),
});

const ApproveSchema = z.object({
  review_id: z.string().uuid(),
  reason: z.string().trim().min(5).max(300),
});

export async function GET(request: NextRequest) {
  const guard = await requireRegistryApi(request, ["records.write_registry"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const { data, error } = await guard.routeCtx.supabase
    .from("migration_merge_reviews")
    .select("id, source_student_id, target_student_id, status, dependency_preview, reason, proposed_by, approved_by, approved_at, applied_at, created_at")
    .eq("school_id", guard.schoolId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) return mapPgError(error, guard.requestId, guard.routeCtx);
  return privateJson({ success: true, requestId: guard.requestId, items: data ?? [] }, 200, guard.requestId, guard.routeCtx);
}

export async function POST(request: NextRequest) {
  const guard = await requireRegistryApi(request, ["records.write_registry"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const parsed = ProposeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Select distinct source and target students and provide a reason.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }
  if (parsed.data.source_student_id === parsed.data.target_student_id) {
    return privateJson(
      errorEnvelope({ code: "INVALID_MERGE", message: "Source and target student must differ.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const [docsRes, linksRes, enrRes] = await Promise.all([
    supabase
      .from("student_documents")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("student_id", parsed.data.source_student_id),
    supabase
      .from("guardian_student_links")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("student_id", parsed.data.source_student_id)
      .is("revoked_at", null),
    supabase
      .from("enrolments")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("student_id", parsed.data.source_student_id),
  ]);

  const { data: review, error } = await supabase
    .from("migration_merge_reviews")
    .insert({
      school_id: schoolId,
      source_student_id: parsed.data.source_student_id,
      target_student_id: parsed.data.target_student_id,
      status: "proposed",
      reason: parsed.data.reason,
      proposed_by: guard.identity.profile?.id || "",
      dependency_preview: {
        documents: docsRes.count ?? 0,
        activeGuardianLinks: linksRes.count ?? 0,
        enrolments: enrRes.count ?? 0,
      },
    })
    .select("id, source_student_id, target_student_id, status, dependency_preview, reason, created_at")
    .single();

  if (error || !review) return mapPgError(error, guard.requestId, guard.routeCtx);
  return privateJson({ success: true, requestId: guard.requestId, review }, 201, guard.requestId, guard.routeCtx);
}

/**
 * Independent maker-checker merge approval (`registry_approve_student_merge` RPC).
 * Rejects self-approval and blocks merging students with existing invoices.
 */
export async function PATCH(request: NextRequest) {
  const guard = await requireRegistryApi(request, ["records.write_registry"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const parsed = ApproveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Provide review_id and approval reason.",
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data, error } = await guard.routeCtx.supabase.rpc("registry_approve_student_merge", {
    p_school_id: guard.schoolId,
    p_review_id: parsed.data.review_id,
    p_reason: parsed.data.reason,
  });

  if (error) return mapPgError(error, guard.requestId, guard.routeCtx);
  return privateJson({ success: true, requestId: guard.requestId, result: data }, 200, guard.requestId, guard.routeCtx);
}
