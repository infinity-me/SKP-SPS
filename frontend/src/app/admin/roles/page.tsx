"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, ShieldAlert, Lock } from "lucide-react";

interface RoleRow { id: string; code: string; name: string; description: string | null; permissions: string[] }
interface SodPair { maker: string; checker: string; rule: string }

export default function AdminRolesPage() {
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [mfaPerms, setMfaPerms] = useState<string[]>([]);
  const [sod, setSod] = useState<SodPair[]>([]);
  const [source, setSource] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);

  useEffect(() => {
    fetch("/api/v1/admin/roles", { credentials: "same-origin", cache: "no-store" })
      .then(async (res) => {
        const j = (await res.json().catch(() => null)) as {
          success?: boolean;
          code?: string;
          message?: string;
          roles?: RoleRow[];
          mfaRequiredPermissions?: string[];
          separationOfDuties?: SodPair[];
          source?: string;
        } | null;
        if (!res.ok || !j?.success) {
          setError({ code: j?.code, message: j?.message || "Unable to load role matrix." });
          return;
        }
        setRoles(j.roles ?? []);
        setMfaPerms(j.mfaRequiredPermissions ?? []);
        setSod(j.separationOfDuties ?? []);
        setSource(j.source ?? "");
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading effective roles & permissions…</div>;
  if (error) {
    return (
      <div className="max-w-2xl bg-white p-8 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          <ShieldAlert size={20} className="shrink-0 mt-0.5" />
          <p>{error.message}</p>
        </div>
        {error.code === "MFA_AAL2_REQUIRED" && (
          <Link href="/auth/mfa?next=/admin/roles" className="inline-flex px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold">
            Complete Authenticator Verification
          </Link>
        )}
      </div>
    );
  }

  const mfaSet = new Set(mfaPerms);

  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-2xl font-heading font-black text-primary tracking-tight flex items-center gap-2">
          <ShieldCheck size={24} className="text-gold-500" /> Roles & Permissions
        </h1>
        <p className="text-sm text-slate-500">
          Effective RBAC grants from database ({source === "database" ? "live DB" : "empty — run institution bootstrap"}).
        </p>
      </div>

      {sod.length > 0 && (
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-3">
          <h2 className="text-sm font-black uppercase tracking-wider text-slate-400">Separation of Duties Enforced</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sod.map((pair) => (
              <div key={pair.maker + pair.checker} className="p-3 bg-slate-50 rounded-xl text-xs">
                <p className="font-mono font-bold text-primary">{pair.maker} ≠ {pair.checker}</p>
                <p className="text-slate-500 mt-0.5">{pair.rule}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {roles.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-100 text-sm text-slate-500">
          No role rows found in database yet. Apply the approved institution bootstrap to populate all 22 roles, 53 permissions, and 134 grants.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {roles.map((r) => (
            <div key={r.id} className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-2">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-sm font-bold text-primary">{r.name} <span className="text-xs font-mono text-slate-400">({r.code})</span></h2>
                  <p className="text-xs text-slate-500">{r.description}</p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-slate-100 text-primary text-[10px] font-bold">{r.permissions.length} perms</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {r.permissions.map((code) => (
                  <span key={code} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[10px] ${mfaSet.has(code) ? "bg-amber-50 text-amber-800 border border-amber-200" : "bg-slate-50 text-slate-600 border border-slate-200"}`}>
                    {mfaSet.has(code) && <Lock size={9} />}
                    {code}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
