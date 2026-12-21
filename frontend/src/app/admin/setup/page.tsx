"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, AlertCircle, ShieldAlert, ArrowRight, RefreshCw } from "lucide-react";

interface SetupItem {
  step: number;
  key: string;
  title: string;
  completed: boolean;
  implemented: boolean;
  href: string | null;
  detail: string;
}

interface OverviewData {
  school: { name: string; slug: string; timezone: string } | null;
  publicSettingsStatus: string | null;
  counts: Record<string, number>;
  checklist: {
    items: SetupItem[];
    completedCount: number;
    totalCount: number;
    percentComplete: number;
  };
}

export default function AdminSetupChecklistPage() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/overview", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as (OverviewData & { success?: boolean; code?: string; message?: string }) | null;
      if (!res.ok || !json?.success) {
        setError({ code: json?.code, message: json?.message || "Unable to load setup checklist." });
        setData(null);
        return;
      }
      setData(json);
    } catch {
      setError({ message: "Network error loading setup status." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) {
    return <div className="p-8 text-sm text-slate-500">Checking live database configuration…</div>;
  }

  if (error) {
    return (
      <div className="max-w-3xl bg-white p-8 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-start gap-3 text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-4">
          {error.code === "MFA_AAL2_REQUIRED" ? <ShieldAlert size={20} className="shrink-0 mt-0.5" /> : <AlertCircle size={20} className="shrink-0 mt-0.5" />}
          <div className="text-sm space-y-1">
            <p className="font-bold">{error.code === "MFA_AAL2_REQUIRED" ? "Two-Factor Verification Required" : "Setup Checklist Unavailable"}</p>
            <p>{error.message}</p>
          </div>
        </div>
        {error.code === "MFA_AAL2_REQUIRED" && (
          <Link href="/auth/mfa?next=/admin/setup" className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:opacity-90">
            Verify Authenticator (AAL2) <ArrowRight size={15} />
          </Link>
        )}
      </div>
    );
  }

  const checklist = data?.checklist;
  if (!checklist) return null;

  return (
    <div className="space-y-8 pb-16">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-heading font-black text-primary tracking-tight">Institution Setup Checklist</h1>
          <p className="text-sm text-slate-500">
            Live progress derived strictly from database records — visiting a page never marks a step complete.
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-3">
        <div className="flex items-center justify-between text-sm font-bold">
          <span className="text-primary">
            {data.school ? data.school.name : "No school record bootstrapped"}
            {data.publicSettingsStatus && (
              <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wider bg-slate-100 text-slate-600">
                {data.publicSettingsStatus}
              </span>
            )}
          </span>
          <span className="text-gold-500">{checklist.completedCount} / {checklist.totalCount} Complete ({checklist.percentComplete}%)</span>
        </div>
        <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
          <div className="h-full bg-primary transition-all" style={{ width: `${checklist.percentComplete}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {checklist.items.map((item) => (
          <div key={item.key} className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              {item.completed ? (
                <CheckCircle2 size={20} className="text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Circle size={20} className="text-slate-300 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Step {item.step}</span>
                  <h2 className="text-sm font-bold text-primary">{item.title}</h2>
                  {!item.implemented && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold uppercase">
                      Upcoming Phase
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">{item.detail}</p>
              </div>
            </div>
            {item.href && item.implemented && (
              <Link
                href={item.href}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-50 hover:bg-primary hover:text-white text-xs font-bold text-primary transition-colors shrink-0"
              >
                {item.completed ? "Review" : "Configure"} <ArrowRight size={13} />
              </Link>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
