import { NextRequest } from "next/server";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import { computeSetupChecklist } from "@/lib/admin/setup-checklist";

export const dynamic = "force-dynamic";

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

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      school: schoolRes.data,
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
