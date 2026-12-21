import { redirect } from "next/navigation";
import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasSchoolCapability, resolveServerIdentity } from "@/lib/auth/identity";

export const dynamic = "force-dynamic";

/**
 * Compatibility route for legacy `/admin/students` bookmarks.
 * Authenticates and checks registry access on the server BEFORE redirecting to `/staff/registry`.
 * Never mounts legacy `studentService` fetches or add/edit/delete controls.
 */
export default async function LegacyAdminStudentsRedirect() {
  const supabase = await createSupabaseServerClient();
  const identity = await resolveServerIdentity(supabase);

  if (!identity.ok) {
    if (identity.status === 401) {
      redirect("/login?next=/admin/students");
    }
    return (
      <div className="max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-3 text-[#172B40]">
        <h1 className="text-[22px] font-bold text-[#183451]">Access not permitted</h1>
        <p className="text-[15px] leading-relaxed">
          Your account cannot open the student directory right now. Please contact the school office if you need help.
        </p>
        <Link
          href="/login"
          className="inline-flex min-h-[44px] items-center rounded-xl bg-[#183451] px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-[#12273d]"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  const allowed = identity.memberships.some((m) =>
    ["students.read", "records.read_all", "records.write_registry", "guardians.verify"].some((perm) =>
      hasSchoolCapability(identity, m.schoolId, perm)
    )
  );

  if (!allowed) {
    return (
      <div className="max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-3 text-[#172B40]">
        <h1 className="text-[22px] font-bold text-[#183451]">Access not permitted</h1>
        <p className="text-[15px] leading-relaxed">
          Your account does not have access to student records. Ask the school administrator if your role needs updating.
        </p>
        <Link
          href="/admin"
          className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-[15px] font-semibold text-[#183451] hover:bg-slate-50"
        >
          Back to Home
        </Link>
      </div>
    );
  }

  redirect("/staff/registry");
}
