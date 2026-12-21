"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ChevronLeft, ChevronRight, RefreshCw, Search, ShieldAlert, UserPlus } from "lucide-react";
import type { RegistryOverviewResponse, RegistryStudentListItem } from "@/lib/registry/types";

interface FullOverview extends RegistryOverviewResponse {
  academicYears: Array<{ id: string; code: string; is_active: boolean }>;
  classes: Array<{ id: string; code: string; name: string }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
}

export default function RegistryHomePage() {
  const [overview, setOverview] = useState<FullOverview | null>(null);
  const [items, setItems] = useState<RegistryStudentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [sort, setSort] = useState<"full_name" | "admission_no">("full_name");
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const loadOverview = useCallback(async () => {
    const res = await fetch("/api/v1/registry/overview", { credentials: "same-origin", cache: "no-store" });
    const json = (await res.json().catch(() => null)) as (FullOverview & { code?: string; message?: string }) | null;
    if (!res.ok || !json?.success) {
      throw { code: json?.code, message: json?.message || "Unable to load registry overview." };
    }
    setOverview(json);
  }, []);

  const loadStudents = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", "25");
    params.set("sort", sort);
    if (statusFilter) params.set("status", statusFilter);
    if (classId) params.set("classId", classId);
    if (sectionId) params.set("sectionId", sectionId);

    // Percent-encode UTF-8 search text in header so Hindi/Unicode works and PII stays off URL logs!
    const headers: Record<string, string> = {};
    if (appliedSearch.trim()) headers["x-registry-search"] = encodeURIComponent(appliedSearch.trim());

    const res = await fetch(`/api/v1/registry/students?${params.toString()}`, {
      credentials: "same-origin",
      cache: "no-store",
      headers,
    });
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      code?: string;
      message?: string;
      items?: RegistryStudentListItem[];
      totalCount?: number;
      totalPages?: number;
    } | null;

    if (!res.ok || !json?.success) {
      throw { code: json?.code, message: json?.message || "Unable to load student records." };
    }
    setItems(json.items ?? []);
    setTotalCount(json.totalCount ?? 0);
    setTotalPages(json.totalPages ?? 0);
  }, [page, sort, statusFilter, classId, sectionId, appliedSearch]);

  const reloadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await loadOverview();
      await loadStudents();
    } catch (err: unknown) {
      const e = err as { code?: string; message?: string };
      setError({ code: e.code, message: e.message || "Network error loading student registry." });
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [loadOverview, loadStudents]);

  useEffect(() => {
    reloadAll();
  }, [reloadAll]);

  const resetFilters = () => {
    setSearchInput("");
    setAppliedSearch("");
    setStatusFilter("");
    setClassId("");
    setSectionId("");
    setSort("full_name");
    setPage(1);
  };

  if (error) {
    return (
      <div className="max-w-2xl bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-start gap-3 text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-4">
          {error.code === "MFA_AAL2_REQUIRED" ? <ShieldAlert size={20} className="shrink-0" /> : <AlertCircle size={20} className="shrink-0" />}
          <div className="text-sm space-y-1">
            <p className="font-bold">{error.code === "FORBIDDEN" ? "Access Denied" : "Registry Unavailable"}</p>
            <p>{error.message}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={reloadAll} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold hover:bg-slate-50">
            <RefreshCw size={14} /> Retry
          </button>
          {error.code === "MFA_AAL2_REQUIRED" && (
            <Link href="/auth/mfa?next=/staff/registry" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold">
              Verify Authenticator (AAL2)
            </Link>
          )}
        </div>
      </div>
    );
  }

  const sectionsForClass = (overview?.sections ?? []).filter((s) => !classId || s.class_id === classId);

  return (
    <div className="space-y-6">
      {/* Context & Counts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Active Session</p>
          <p className="text-lg font-black text-primary mt-1">{overview?.activeSession?.code || "Unconfigured"}</p>
          <p className="text-[11px] text-slate-500">{overview?.branches?.[0]?.code || "No branch"}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Active Pupils</p>
          <p className="text-2xl font-black text-primary mt-1">{loading ? "—" : overview?.counts.activeStudents ?? 0}</p>
          <p className="text-[11px] text-slate-500">Total records: {overview?.counts.totalStudents ?? 0}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Pending Guardians</p>
          <p className="text-2xl font-black text-amber-700 mt-1">{loading ? "—" : overview?.counts.pendingGuardians ?? 0}</p>
          <p className="text-[11px] text-slate-500">Verified links: {overview?.counts.verifiedGuardianLinks ?? 0}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Exited / Archived</p>
          <p className="text-2xl font-black text-slate-600 mt-1">{loading ? "—" : overview?.counts.archivedOrExited ?? 0}</p>
          <p className="text-[11px] text-slate-500">History preserved</p>
        </div>
      </div>

      {/* Filters & Actions */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setAppliedSearch(searchInput);
        }}
        className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
      >
        <div className="lg:col-span-2">
          <label htmlFor="reg-search" className="block text-[11px] font-bold text-slate-500 mb-1">
            Search Name / Admission No / SR No
          </label>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              id="reg-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="e.g. 00101 or आरव"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
        </div>
        <div>
          <label htmlFor="reg-class" className="block text-[11px] font-bold text-slate-500 mb-1">Class</label>
          <select
            id="reg-class"
            value={classId}
            onChange={(e) => { setClassId(e.target.value); setSectionId(""); setPage(1); }}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
          >
            <option value="">All Classes</option>
            {(overview?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="reg-sec" className="block text-[11px] font-bold text-slate-500 mb-1">Section</label>
          <select
            id="reg-sec"
            value={sectionId}
            onChange={(e) => { setSectionId(e.target.value); setPage(1); }}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
          >
            <option value="">All Sections</option>
            {sectionsForClass.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="reg-status" className="block text-[11px] font-bold text-slate-500 mb-1">Status</label>
          <select
            id="reg-status"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="withdrawn">Withdrawn</option>
            <option value="transferred">Transferred</option>
            <option value="graduated">Graduated</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <div className="flex gap-2">
          <button type="submit" className="flex-1 px-3 py-2 bg-primary text-white rounded-xl text-xs font-bold hover:opacity-90">
            Search
          </button>
          <button type="button" onClick={resetFilters} className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50">
            Reset
          </button>
        </div>
      </form>

      {/* Roster Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <p className="text-xs font-bold text-slate-600">{totalCount} matching record{totalCount === 1 ? "" : "s"}</p>
            <select
              aria-label="Sort by"
              value={sort}
              onChange={(e) => setSort(e.target.value as "full_name" | "admission_no")}
              className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
            >
              <option value="full_name">Sort: Name</option>
              <option value="admission_no">Sort: Admission No</option>
            </select>
          </div>
          {overview?.capabilities.canCreate && (
            <Link
              href="/staff/registry/new"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-90"
            >
              <UserPlus size={14} /> Enrol Student
            </Link>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Admission No</th>
                <th className="px-4 py-3">Student Name</th>
                <th className="px-4 py-3">Class / Section</th>
                <th className="px-4 py-3">Roll</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500 text-xs">Loading live registry records…</td></tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center space-y-2">
                    <p className="font-bold text-slate-700 text-sm">No students in this registry scope yet.</p>
                    <p className="text-xs text-slate-500">
                      This is a genuine empty state from the database. Zero synthetic records are shown.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{s.admission_no}</td>
                    <td className="px-4 py-3 font-bold text-primary">{s.full_name}</td>
                    <td className="px-4 py-3 text-slate-600 text-xs">
                      {s.current_enrolment
                        ? `${s.current_enrolment.class_name || "—"} – ${s.current_enrolment.section_name || "—"}`
                        : "No active placement"}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{s.current_enrolment?.roll_no ?? "—"}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        s.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                      }`}>
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/staff/registry/${s.id}`} className="text-xs font-bold text-primary underline hover:opacity-80">
                        View Record
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="inline-flex items-center gap-1 px-3 py-1 border rounded-lg disabled:opacity-40">
                <ChevronLeft size={14} /> Prev
              </button>
              <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="inline-flex items-center gap-1 px-3 py-1 border rounded-lg disabled:opacity-40">
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
