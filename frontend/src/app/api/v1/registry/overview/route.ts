import { NextRequest } from "next/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { hasSchoolCapability } from "@/lib/auth/identity";
import { isIsolatedRehearsalWritesAllowed, requireRegistryApi } from "@/lib/auth/registry-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireRegistryApi(request, [
    "students.read",
    "records.read_all",
    "records.write_registry",
    "guardians.verify",
  ]);
  if (!guard.ok) return guard.response;

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const canVerify = hasSchoolCapability(guard.identity, schoolId, "guardians.verify");
  const canWrite = hasSchoolCapability(guard.identity, schoolId, "records.write_registry");
  const canCreate = hasSchoolCapability(guard.identity, schoolId, "students.create") || canWrite;
  const canUpdate = hasSchoolCapability(guard.identity, schoolId, "students.update") || canWrite;
  const canArchive = hasSchoolCapability(guard.identity, schoolId, "students.archive") || canWrite;
  const canExport = hasSchoolCapability(guard.identity, schoolId, "students.export");

  const [
    sessionRes,
    branchesRes,
    totalStudentsRes,
    activeStudentsRes,
    exitedStudentsRes,
    pendingGuardiansRes,
    verifiedLinksRes,
    pendingMergesRes,
    batchesRes,
    classesRes,
    sectionsRes,
    yearsRes,
  ] = await Promise.all([
    supabase
      .from("academic_years")
      .select("id, code, starts_on, ends_on")
      .eq("school_id", schoolId)
      .eq("is_active", true)
      .maybeSingle(),
    supabase
      .from("branches")
      .select("id, code, name, is_default")
      .eq("school_id", schoolId)
      .order("is_default", { ascending: false }),
    supabase
      .from("students")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .is("merged_into_student_id", null),
    supabase
      .from("students")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("status", "active")
      .is("merged_into_student_id", null),
    supabase
      .from("students")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .in("status", ["withdrawn", "transferred", "graduated", "archived"])
      .is("merged_into_student_id", null),
    canVerify || canWrite
      ? supabase
          .from("guardians")
          .select("id", { count: "exact", head: true })
          .eq("school_id", schoolId)
          .eq("verification_status", "unverified")
      : Promise.resolve({ count: 0 }),
    canVerify || canWrite
      ? supabase
          .from("guardian_student_links")
          .select("id", { count: "exact", head: true })
          .eq("school_id", schoolId)
          .is("revoked_at", null)
      : Promise.resolve({ count: 0 }),
    canWrite
      ? supabase
          .from("migration_merge_reviews")
          .select("id", { count: "exact", head: true })
          .eq("school_id", schoolId)
          .eq("status", "proposed")
      : Promise.resolve({ count: 0 }),
    canWrite
      ? supabase
          .from("migration_batches")
          .select("id", { count: "exact", head: true })
          .eq("school_id", schoolId)
      : Promise.resolve({ count: 0 }),
    supabase
      .from("classes")
      .select("id, code, name, sort_order")
      .eq("school_id", schoolId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("sections")
      .select("id, class_id, name, capacity")
      .eq("school_id", schoolId)
      .order("name", { ascending: true }),
    supabase
      .from("academic_years")
      .select("id, code, starts_on, ends_on, is_active")
      .eq("school_id", schoolId)
      .order("starts_on", { ascending: false }),
  ]);

  const anyErr =
    sessionRes.error ||
    branchesRes.error ||
    totalStudentsRes.error ||
    activeStudentsRes.error ||
    exitedStudentsRes.error ||
    ("error" in pendingGuardiansRes ? pendingGuardiansRes.error : null) ||
    ("error" in verifiedLinksRes ? verifiedLinksRes.error : null) ||
    ("error" in pendingMergesRes ? pendingMergesRes.error : null) ||
    ("error" in batchesRes ? batchesRes.error : null) ||
    classesRes.error ||
    sectionsRes.error ||
    yearsRes.error;

  if (anyErr) {
    return privateJson(
      errorEnvelope({
        code: "QUERY_FAILED",
        message: "We could not load student registry counts right now. Please try again.",
        requestId: guard.requestId,
      }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      schoolId,
      activeSession: sessionRes.data ?? null,
      academicYears: yearsRes.data ?? [],
      branches: branchesRes.data ?? [],
      classes: classesRes.data ?? [],
      sections: sectionsRes.data ?? [],
      counts: {
        totalStudents: totalStudentsRes.count ?? 0,
        activeStudents: activeStudentsRes.count ?? 0,
        archivedOrExited: exitedStudentsRes.count ?? 0,
        pendingGuardians: pendingGuardiansRes.count ?? 0,
        verifiedGuardianLinks: verifiedLinksRes.count ?? 0,
        pendingMergeReviews: pendingMergesRes.count ?? 0,
        migrationBatches: batchesRes.count ?? 0,
      },
      capabilities: {
        canCreate,
        canUpdate,
        canArchive,
        canExport,
        canVerifyGuardians: canVerify,
        canWriteRegistry: canWrite,
        mfaSatisfied: guard.identity.mfa.currentLevel === "aal2",
        isolatedImportEnabled: isIsolatedRehearsalWritesAllowed(),
      },
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
