import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveAuthorizedChildren, resolveServerIdentity } from "@/lib/auth/identity";
import { CONFIRMED_SCHOOL_INFO } from "@/lib/school";
import DashboardSessionActions from "@/components/DashboardSessionActions";

export const dynamic = "force-dynamic";

/**
 * Authoritative role-based post-login hub.
 * Redirects solely based on server-resolved active DB memberships (never localStorage or query params).
 */
export default async function DashboardHubPage() {
  const supabase = await createSupabaseServerClient();
  const identity = await resolveServerIdentity(supabase);

  if (!identity.ok) {
    if (identity.status === 401) {
      redirect("/login");
    }
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <h1 className="text-xl font-bold text-primary">Access Unavailable</h1>
          <p className="text-sm text-slate-600">{identity.message}</p>
          <Link href="/login" className="inline-block text-sm font-bold text-primary hover:underline">
            Return to Sign In
          </Link>
        </div>
      </div>
    );
  }

  if (identity.mfa.mfaRequired && !identity.mfa.satisfied) {
    redirect("/auth/mfa");
  }

  // If the user has an active dedicated portal route other than /dashboard, redirect straight there.
  if (identity.dashboardRoute !== "/dashboard") {
    redirect(identity.dashboardRoute);
  }

  const children =
    supabase && identity.profile
      ? await resolveAuthorizedChildren(supabase, identity.profile.id)
      : [];

  return (
    <div className="min-h-screen bg-slate-50 p-6 md:p-10">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-heading font-black text-primary">
              {CONFIRMED_SCHOOL_INFO.schoolName}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Signed in as <span className="font-semibold">{identity.profile?.displayName || identity.authUser.email}</span>
            </p>
          </div>
          <DashboardSessionActions />
        </div>

        {identity.activeRoles.length === 0 ? (
          <div className="bg-white border border-amber-200 rounded-2xl p-6 space-y-2">
            <h2 className="text-base font-bold text-amber-900">No Active School Role Assigned</h2>
            <p className="text-sm text-amber-800">
              Your login identity is active, but the school office has not linked an active role or
              student relationship yet. Please visit the school office at{" "}
              {CONFIRMED_SCHOOL_INFO.formattedAddress}.
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-base font-bold text-primary">Active Roles</h2>
            <div className="flex flex-wrap gap-2">
              {identity.memberships.map((m) => (
                <span
                  key={m.membershipId}
                  className="px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold"
                >
                  {m.roleName}
                </span>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              Target workspace ({identity.targetPortal}) will unlock as its database workflows are enabled in subsequent phases.
            </p>
          </div>
        )}

        {identity.activeRoles.includes("guardian") && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-primary">Verified Linked Children</h2>
              <Link href="/student/fees" className="inline-flex min-h-[40px] items-center rounded-lg bg-[#183451] px-4 text-xs font-semibold text-white">
                View Fees & Receipts
              </Link>
            </div>
            {children.length === 0 ? (
              <p className="text-sm text-slate-600">
                No verified child links are currently active on your account. Please contact the school office for relationship verification.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {children.map((child) => (
                  <li key={child.linkId} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <p className="font-semibold text-primary">{child.fullName}</p>
                      <p className="text-xs text-slate-500">
                        Admission No: {child.admissionNo} · Relationship: {child.relationship}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {child.scopes.map((scope) => (
                        <span
                          key={scope}
                          className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold"
                        >
                          {scope}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
