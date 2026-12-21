import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { computeSetupChecklist } from "@/lib/admin/setup-checklist";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage", "reports.management"], {
    requireAal2: true,
  });
  if (!guard.ok) return guard.response;

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const [
    schoolRes,
    pubSettingsRes,
    privSettingsRes,
    activeYearRes,
    yearsRes,
    classesRes,
    sectionsRes,
    subjectsRes,
    membersRes,
    teachingRes,
    feePlansRes,
    destRes,
    batchesRes,
  ] = await Promise.all([
    supabase.from("schools").select("id, slug, name, timezone, status").eq("id", schoolId).maybeSingle(),
    supabase
      .from("school_settings_public")
      .select("school_name, phone, email, status")
      .eq("school_id", schoolId)
      .maybeSingle(),
    supabase
      .from("school_settings_private")
      .select("external_delivery_enabled, strict_offline_mode, mfa_enforced_for_staff")
      .eq("school_id", schoolId)
      .maybeSingle(),
    supabase
      .from("academic_years")
      .select("id, code, starts_on, ends_on")
      .eq("school_id", schoolId)
      .eq("is_active", true)
      .maybeSingle(),
    supabase
      .from("academic_years")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("is_active", true),
    supabase.from("classes").select("id", { count: "exact", head: true }).eq("school_id", schoolId),
    supabase.from("sections").select("id", { count: "exact", head: true }).eq("school_id", schoolId),
    supabase.from("subjects").select("id", { count: "exact", head: true }).eq("school_id", schoolId),
    supabase
      .from("memberships")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("status", "active"),
    supabase
      .from("teaching_assignments")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("status", "active"),
    supabase.from("fee_plans").select("id", { count: "exact", head: true }).eq("school_id", schoolId),
    supabase
      .from("payment_destinations")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("status", "active"),
    supabase
      .from("migration_batches")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId),
  ]);

  const anyError =
    schoolRes.error ||
    pubSettingsRes.error ||
    privSettingsRes.error ||
    activeYearRes.error ||
    yearsRes.error ||
    classesRes.error ||
    sectionsRes.error ||
    subjectsRes.error ||
    membersRes.error ||
    teachingRes.error ||
    feePlansRes.error ||
    destRes.error ||
    batchesRes.error;

  if (anyError) {
    return privateJson(
      errorEnvelope({
        code: "QUERY_FAILED",
        message: "We could not load school setup information right now. Please try again.",
        requestId: guard.requestId,
      }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  const checklist = computeSetupChecklist({
    hasSchoolRecord: Boolean(schoolRes.data?.id),
    hasPublicIdentity: Boolean(pubSettingsRes.data?.school_name),
    hasContactDetails: Boolean(pubSettingsRes.data?.phone && pubSettingsRes.data?.email),
    activeAcademicYearCount: yearsRes.count ?? 0,
    classCount: classesRes.count ?? 0,
    sectionCount: sectionsRes.count ?? 0,
    subjectCount: subjectsRes.count ?? 0,
    activeStaffCount: membersRes.count ?? 0,
    teachingAssignmentCount: teachingRes.count ?? 0,
    feePlanCount: feePlansRes.count ?? 0,
    approvedDestinationCount: destRes.count ?? 0,
    externalDeliveryEnabled: Boolean(privSettingsRes.data?.external_delivery_enabled),
    migrationBatchCount: batchesRes.count ?? 0,
  });

  const appOrigin = process.env.NEXT_PUBLIC_APP_ORIGIN || "";
  const isTestSite =
    appOrigin.includes("workers.dev") || appOrigin.includes("127.0.0.1") || appOrigin.includes("localhost");

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      school: schoolRes.data,
      activeAcademicYear: activeYearRes.data ?? null,
      isTestSite,
      publicSettingsStatus: pubSettingsRes.data?.status ?? null,
      securityDefaults: privSettingsRes.data,
      counts: {
        activeAcademicYears: yearsRes.count ?? 0,
        classes: classesRes.count ?? 0,
        sections: sectionsRes.count ?? 0,
        subjects: subjectsRes.count ?? 0,
        activeMemberships: membersRes.count ?? 0,
        feePlans: feePlansRes.count ?? 0,
      },
      checklist,
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
