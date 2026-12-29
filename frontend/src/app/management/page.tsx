"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ClipboardCheck, Filter, RefreshCw, ShieldAlert } from "lucide-react";
import OfficeShell from "@/components/office/OfficeShell";
import { useOfficeLocale } from "@/components/office/LocaleContext";

function formatInr(paise: number | null | undefined) {
  if (paise == null || !Number.isFinite(Number(paise))) return "—";
  return `₹${(Number(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface MgmtPayload {
  asOfDate: string;
  timezone: string;
  refreshedAt: string;
  filters: {
    branchId: string | null;
    academicYearId: string | null;
    branches: Array<{ id: string; code: string; name: string }>;
    academicYears: Array<{ id: string; code: string; is_active: boolean }>;
  };
  activePupils: { status: string; count: number | null; source: string; truncated?: boolean };
  admissionsConversion: { status: string; numerator: number; denominator: number; ratePercent: number | null; display: string; source: string };
  registerCoverage: { status: string; finalisedCount: number | null; expectedCount: number | null; coveragePercent: number | null; display: string; isHoliday?: boolean; source: string };
  attendanceToday: { status?: string; ratePercent: number | null; numerator?: number; denominator?: number; displayRate?: string; source: string };
  missingRegisters: Array<{ registerKey: string; label: string }>;
  finance: {
    status: string;
    pendingClaimsCount?: number;
    grossReceiptsPaise?: number;
    postedReversalsPaise?: number;
    postedRefundsPaise?: number;
    netReceiptsPaise?: number;
    positiveDuesPaise?: number;
    unappliedCreditsPaise?: number;
    budget?: { allocatedPaise: number; openCommitmentPaise: number; recognisedPaise: number; availablePaise: number };
  };
  staffAvailability: { status: string; activeEmployees?: number; absentOrOnLeaveToday?: number; expiringCredentials30d?: number };
  officeHealth: { overdueVisitors: number; attentionNotifications: number; overdueComplaints: number | null };
  pendingQueues: { reEvaluations: number; studentLeaves: number; teacherLeaves: number; familyCases: number | null; approvals: number };
  approvals: Array<{ id: string; domain: string; title: string; amount_paise: number | null; status: string; due_at: string | null; version: number }>;
}

export default function ManagementPage() {
  const { t } = useOfficeLocale();
  const [data, setData] = useState<MgmtPayload | null>(null);
  const [date, setDate] = useState("");
  const [branchId, setBranchId] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (date) qs.set("date", date);
      if (branchId) qs.set("branchId", branchId);
      if (academicYearId) qs.set("academicYearId", academicYearId);
      const r = await fetch(`/api/v1/management/academics?${qs.toString()}`, { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as (MgmtPayload & { success?: boolean; message?: string }) | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Verification (MFA) and management permission are required.", "प्रबंधन दृश्य के लिए MFA सत्यापन व अधिकार आवश्यक हैं।"));
        return;
      }
      setData(j);
      if (!date && j.asOfDate) setDate(j.asOfDate);
    } finally {
      setLoading(false);
    }
  }, [date, branchId, academicYearId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decideApproval(approvalId: string, version: number, decision: "approved" | "rejected" | "returned") {
    setBusyId(approvalId);
    setError("");
    setSuccess("");
    try {
      const r = await fetch("/api/v1/management/academics", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalId, expectedVersion: version, decision, note }),
      });
      const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string } | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Could not record approval decision.", "निर्णय सहेजा नहीं जा सका।"));
        return;
      }
      setSuccess(t(`Decision recorded: ${decision}.`, `निर्णय दर्ज किया गया: ${decision}।`));
      setNote("");
      await load();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <OfficeShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-heading font-black text-[#183451]">
              {t("What Needs a Decision Today", "आज जिन निर्णयों की आवश्यकता है")}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {t("Live school overview in Asia/Kolkata (IST). Missing records and zero denominators never display as 0%.", "Asia/Kolkata (IST) में लाइव स्कूल सारांश। अनुपलब्ध डेटा कभी 0% नहीं दिखाया जाता।")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl border border-slate-300 bg-white text-[#183451] text-sm font-semibold hover:bg-slate-50"
          >
            <RefreshCw size={15} aria-hidden="true" />
            {t("Refresh", "ताज़ा करें")}
          </button>
        </div>

        {/* Scope Filters */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap gap-3 items-end">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[#183451] mr-2">
            <Filter size={15} aria-hidden="true" />
            {t("Filters", "फ़िल्टर")}
          </div>
          <label className="text-xs font-semibold text-slate-700 flex flex-col gap-1">
            {t("As-of date (IST)", "दिनांक (IST)")}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
          </label>
          <label className="text-xs font-semibold text-slate-700 flex flex-col gap-1">
            {t("Campus branch", "शाखा")}
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm bg-white">
              <option value="">{t("All branches", "सभी शाखाएँ")}</option>
              {(data?.filters.branches ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-700 flex flex-col gap-1">
            {t("School year", "शैक्षणिक वर्ष")}
            <select value={academicYearId} onChange={(e) => setAcademicYearId(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm bg-white">
              <option value="">{t("All years", "सभी वर्ष")}</option>
              {(data?.filters.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
            </select>
          </label>
        </div>

        {error && <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm flex gap-2"><ShieldAlert size={18} className="shrink-0" /><span>{error}</span></div>}
        {success && <div role="status" className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex gap-2"><CheckCircle2 size={18} className="shrink-0" /><span>{success}</span></div>}

        {loading && !data ? (
          <div className="p-8 rounded-2xl border border-slate-200 bg-white text-sm text-slate-600">{t("Loading management summary…", "सारांश लोड हो रहा है…")}</div>
        ) : data ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs font-bold uppercase text-slate-500">{t("Active pupils", "सक्रिय छात्र")}</p>
                <p className="text-2xl font-black text-[#183451] mt-2">{data.activePupils.status === "unavailable" ? t("Unavailable", "उपलब्ध नहीं") : data.activePupils.count}</p>
                <p className="text-xs text-slate-500 mt-1">{t("Effective enrolment at cutoff", "कटऑफ़ तक सक्रिय नामांकन")}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs font-bold uppercase text-slate-500">{t("Admissions conversion", "प्रवेश रूपांतरण")}</p>
                <p className="text-2xl font-black text-[#183451] mt-2">{data.admissionsConversion.ratePercent != null ? `${data.admissionsConversion.ratePercent.toFixed(2)}%` : t("Unavailable", "उपलब्ध नहीं")}</p>
                <p className="text-xs text-slate-500 mt-1">{data.admissionsConversion.numerator} / {data.admissionsConversion.denominator} {t("enrolled of eligible", "पात्र में से नामांकित")}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs font-bold uppercase text-slate-500">{t("Register coverage", "रजिस्टर पूर्णता")}</p>
                <p className="text-2xl font-black text-[#183451] mt-2">{data.registerCoverage.coveragePercent != null ? `${data.registerCoverage.coveragePercent.toFixed(2)}%` : t("Unavailable", "उपलब्ध नहीं")}</p>
                <p className="text-xs text-slate-500 mt-1">{data.registerCoverage.finalisedCount ?? 0} / {data.registerCoverage.expectedCount ?? 0} {data.registerCoverage.isHoliday ? t("(Holiday)", "(अवकाश)") : t("expected registers", "अपेक्षित रजिस्टर")}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs font-bold uppercase text-slate-500">{t("Pupil attendance", "छात्र उपस्थिति")}</p>
                <p className="text-2xl font-black text-[#183451] mt-2">{data.attendanceToday.ratePercent != null ? `${data.attendanceToday.ratePercent.toFixed(2)}%` : t("Not recorded", "दर्ज नहीं")}</p>
                <p className="text-xs text-slate-500 mt-1">{data.attendanceToday.numerator ?? 0} / {data.attendanceToday.denominator ?? 0} {t("counted present", "उपस्थित गिने गए")}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
                <p className="text-xs font-bold uppercase text-slate-500">{t("Receipts, dues & budgets", "प्राप्तियाँ, बकाया व बजट")}</p>
                {data.finance.status === "restricted" ? (
                  <p className="text-sm text-slate-500">{t("Restricted to authorised accounts roles.", "केवल अधिकृत लेखा भूमिकाओं के लिए सीमित।")}</p>
                ) : data.finance.status === "unavailable" ? (
                  <p className="text-sm text-amber-800">{t("Finance summary unavailable.", "वित्त सारांश उपलब्ध नहीं है।")}</p>
                ) : (
                  <div className="text-sm space-y-1 text-[#183451]">
                    <p>{t("Net posted receipts", "शुद्ध दर्ज प्राप्ति")}: <strong>{formatInr(data.finance.netReceiptsPaise)}</strong></p>
                    <p className="text-xs text-slate-600">{t("Gross", "सकल")} {formatInr(data.finance.grossReceiptsPaise)} · {t("Reversals", "रिवर्सल")} {formatInr(data.finance.postedReversalsPaise)} · {t("Refunds", "रिफ़ंड")} {formatInr(data.finance.postedRefundsPaise)}</p>
                    <p>{t("Positive dues", "बकाया राशि")}: <strong>{formatInr(data.finance.positiveDuesPaise)}</strong></p>
                    <p>{t("Budget available", "उपलब्ध बजट")}: <strong>{formatInr(data.finance.budget?.availablePaise)}</strong></p>
                    <p className="text-xs text-slate-500">{t("Claims awaiting verification", "जाँच की प्रतीक्षा में दावे")}: {data.finance.pendingClaimsCount ?? 0} ({t("excluded from receipts", "प्राप्तियों में शामिल नहीं")})</p>
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
                <p className="text-xs font-bold uppercase text-slate-500">{t("Staff availability", "स्टाफ़ उपलब्धता")}</p>
                {data.staffAvailability.status === "restricted" ? (
                  <p className="text-sm text-slate-500">{t("Restricted to authorised HR/management roles.", "केवल अधिकृत HR/प्रबंधन के लिए सीमित।")}</p>
                ) : (
                  <div className="text-sm text-[#183451] space-y-1">
                    <p>{t("Active staff", "सक्रिय स्टाफ़")}: <strong>{data.staffAvailability.activeEmployees ?? 0}</strong></p>
                    <p>{t("Absent / on leave today", "आज अनुपस्थित / अवकाश")}: <strong>{data.staffAvailability.absentOrOnLeaveToday ?? 0}</strong></p>
                    <p>{t("Credentials expiring (30d)", "समाप्त होने वाले प्रमाण (30 दिन)")}: <strong>{data.staffAvailability.expiringCredentials30d ?? 0}</strong></p>
                    <p className="text-xs text-slate-500">{t("Excludes private reasons & payroll.", "निजी कारण व वेतन शामिल नहीं।")}</p>
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
                <p className="text-xs font-bold uppercase text-slate-500">{t("Office health & queues", "कार्यालय स्थिति व कतारें")}</p>
                <div className="text-sm text-[#183451] space-y-1">
                  <p>{t("Pending approvals", "लंबित मंज़ूरियाँ")}: <strong>{data.pendingQueues.approvals}</strong></p>
                  <p>{t("Overdue visitors", "समय-सीमा पार आगंतुक")}: <strong>{data.officeHealth.overdueVisitors}</strong></p>
                  <p>{t("Notifications needing review", "ध्यान योग्य संदेश")}: <strong>{data.officeHealth.attentionNotifications}</strong></p>
                  <p>{t("Open confidential cases", "खुले गोपनीय मामले")}: <strong>{data.officeHealth.overdueComplaints != null ? data.officeHealth.overdueComplaints : t("Restricted", "सीमित")}</strong></p>
                </div>
              </div>
            </div>

            {data.missingRegisters.length > 0 && (
              <section className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex gap-3 items-start">
                <AlertCircle size={18} className="text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold text-amber-950">{t("Missing finalised registers", "अपूर्ण उपस्थिति रजिस्टर")} ({data.asOfDate})</h2>
                  <p className="text-xs text-amber-900 mt-1">{data.missingRegisters.slice(0, 20).map((m) => m.label).join(", ")}</p>
                </div>
              </section>
            )}

            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#183451] flex items-center gap-2"><ClipboardCheck size={18} /> {t("Approval Queue", "मंज़ूरी कतार")}</h2>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("Optional decision note / reason", "वैकल्पिक निर्णय टिप्पणी / कारण")}
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm w-full sm:w-72"
                />
              </div>
              {data.approvals.length === 0 ? (
                <p className="text-sm text-slate-600">{t("No approval requests are waiting right now.", "अभी कोई मंज़ूरी अनुरोध लंबित नहीं है।")}</p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {data.approvals.map((a) => (
                    <div key={a.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-[#183451]">{a.title}</p>
                        <p className="text-xs text-slate-500">{a.domain} {a.amount_paise != null ? `· ${formatInr(a.amount_paise)}` : ""}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busyId === a.id} onClick={() => void decideApproval(a.id, a.version, "approved")} className="min-h-[44px] px-4 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Approve", "मंज़ूर करें")}</button>
                        <button type="button" disabled={busyId === a.id} onClick={() => void decideApproval(a.id, a.version, "returned")} className="min-h-[44px] px-4 rounded-lg border border-slate-300 text-xs font-bold text-[#183451]">{t("Return", "वापस भेजें")}</button>
                        <button type="button" disabled={busyId === a.id} onClick={() => void decideApproval(a.id, a.version, "rejected")} className="min-h-[44px] px-4 rounded-lg border border-red-300 text-xs font-bold text-red-700">{t("Reject", "अस्वीकार करें")}</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="flex flex-wrap gap-2 print:hidden">
              <Link href="/staff/departments" className="min-h-[44px] inline-flex items-center px-4 rounded-xl bg-[#183451] text-white text-sm font-semibold">{t("Department Controls", "विभागीय नियंत्रण")}</Link>
              <Link href="/staff/exams" className="min-h-[44px] inline-flex items-center px-4 rounded-xl border border-slate-300 bg-white text-[#183451] text-sm font-semibold">{t("Exams & Results", "परीक्षा व परिणाम")}</Link>
              <Link href="/staff/finance" className="min-h-[44px] inline-flex items-center px-4 rounded-xl border border-slate-300 bg-white text-[#183451] text-sm font-semibold">{t("Fees & Accounts", "फ़ीस व लेखा")}</Link>
              <Link href="/staff/registry/transitions" className="min-h-[44px] inline-flex items-center px-4 rounded-xl border border-slate-300 bg-white text-[#183451] text-sm font-semibold">{t("Promotions & Transfers", "प्रोन्नति व स्थानांतरण")}</Link>
            </div>
          </>
        ) : null}
      </div>
    </OfficeShell>
  );
}
