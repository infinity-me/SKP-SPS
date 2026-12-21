import { NextRequest } from "next/server";
import { privateJson } from "@/lib/auth/admin-guard";
import { mapPgError, requireRegistryApi } from "@/lib/auth/registry-guard";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireRegistryApi(request, ["guardians.verify", "records.write_registry"]);
  if (!guard.ok) return guard.response;

  const { supabase } = guard.routeCtx;
  const schoolId = guard.schoolId;

  const [guardiansRes, linksRes, studentsRes] = await Promise.all([
    supabase
      .from("guardians")
      .select("id, full_name, relationship_hint, phone_candidate, email_candidate, verification_status, verified_at, created_at")
      .eq("school_id", schoolId)
      .order("verification_status", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("guardian_student_links")
      .select("id, guardian_id, student_id, relationship, scopes, starts_at, ends_at, revoked_at, revoke_reason")
      .eq("school_id", schoolId)
      .order("starts_at", { ascending: false })
      .limit(300),
    supabase
      .from("students")
      .select("id, admission_no, full_name")
      .eq("school_id", schoolId)
      .is("merged_into_student_id", null)
      .limit(500),
  ]);

  if (guardiansRes.error) return mapPgError(guardiansRes.error, guard.requestId, guard.routeCtx);
  if (linksRes.error) return mapPgError(linksRes.error, guard.requestId, guard.routeCtx);
  if (studentsRes.error) return mapPgError(studentsRes.error, guard.requestId, guard.routeCtx);

  const studentMap = new Map((studentsRes.data ?? []).map((s) => [s.id, s]));
  const guardianMap = new Map((guardiansRes.data ?? []).map((g) => [g.id, g]));

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      guardians: guardiansRes.data ?? [],
      links: (linksRes.data ?? []).map((l) => ({
        ...l,
        student: studentMap.get(l.student_id) ?? null,
        guardian: guardianMap.get(l.guardian_id) ?? null,
      })),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
