"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { FileSpreadsheet, Plus, Trash2, Eye, CheckCircle2, RefreshCw } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import { formatINR } from "@/lib/finance/format";

interface FeePlanItem {
  id: string;
  fee_head: string;
  frequency: string;
  amount_paise: number;
}

interface FeePlan {
  id: string;
  academic_year_id: string;
  class_id: string;
  label: string;
  status: string;
  allow_unapplied_credit: boolean;
  fee_plan_items: FeePlanItem[];
}

interface BillingBatch {
  id: string;
  batch_key: string;
  label: string;
  period_label: string;
  due_date: string;
  status: string;
  billed_count: number;
  skipped_existing_count: number;
  total_paise: number;
}

interface YearOpt { id: string; code: string; is_active: boolean }
interface ClassOpt { id: string; name: string }

export default function AdminFeesPage() {
  const { t } = useOfficeLocale();
  const [plans, setPlans] = useState<FeePlan[]>([]);
  const [batches, setBatches] = useState<BillingBatch[]>([]);
  const [years, setYears] = useState<YearOpt[]>([]);
  const [classes, setClasses] = useState<ClassOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Plan builder
  const [academicYearId, setAcademicYearId] = useState("");
  const [classId, setClassId] = useState("");
  const [label, setLabel] = useState("");
  const [allowCredit, setAllowCredit] = useState(false);
  const [heads, setHeads] = useState<Array<{ feeHead: string; frequency: "monthly" | "quarterly" | "annual" | "one_time"; amountRupees: string }>>([
    { feeHead: "Tuition Fee", frequency: "monthly", amountRupees: "" },
  ]);

  // Billing preview / issue
  const [billPlanId, setBillPlanId] = useState("");
  const [periodLabel, setPeriodLabel] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [preview, setPreview] = useState<{
    totalTargeted: number;
    toBillCount: number;
    skippedExistingCount: number;
    unitTotalPaise: number;
    totalToIssuePaise: number;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/finance/plans", { credentials: "same-origin", cache: "no-store" });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.message || t("You do not have permission to view fee plans.", "आपको फ़ीस योजना देखने की अनुमति नहीं है।"));
      } else {
        setPlans(data?.plans ?? []);
        setBatches(data?.batches ?? []);
        setYears(data?.academicYears ?? []);
        setClasses(data?.classes ?? []);
      }
    } catch {
      setError(t("Unable to load fee plans right now.", "फ़ीस योजना लोड नहीं हो सकी।"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreatePlan = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const items = heads.map((h) => ({
      feeHead: h.feeHead.trim(),
      frequency: h.frequency,
      amountPaise: Math.round(Number(h.amountRupees) * 100),
    }));
    if (items.some((i) => !i.feeHead || !Number.isFinite(i.amountPaise) || i.amountPaise < 0)) {
      setError(t("Enter valid fee head names and non-negative amounts.", "सही फ़ीस शीर्षक और राशि दर्ज करें।"));
      return;
    }
    const res = await fetch("/api/v1/finance/plans", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_plan", academicYearId, classId, label, allowUnappliedCredit: allowCredit, items }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t("Could not save fee plan.", "फ़ीस योजना सहेजी नहीं जा सकी।"));
    } else {
      setNotice(t("Fee plan saved.", "फ़ीस योजना सहेजी गई।"));
      setLabel("");
      await load();
    }
  };

  const handlePreview = async () => {
    setError(null);
    setNotice(null);
    const res = await fetch("/api/v1/finance/plans", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview_billing", feePlanId: billPlanId, periodLabel, dueDate }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t("Could not preview bills.", "बिल पूर्वावलोकन उपलब्ध नहीं है।"));
    } else {
      setPreview(data.preview);
    }
  };

  const handleIssue = async () => {
    setError(null);
    setNotice(null);
    const batchKey = `BAT-${billPlanId.slice(0, 8)}-${periodLabel.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}-${dueDate}`;
    const res = await fetch("/api/v1/finance/plans", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "issue_billing", feePlanId: billPlanId, periodLabel, dueDate, batchKey }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t("Could not issue bills.", "बिल जारी नहीं हो सके।"));
    } else {
      setNotice(t(`Issued ${data.billedCount} bills (${data.skippedExistingCount} already billed earlier).`, `${data.billedCount} बिल जारी हुए (${data.skippedExistingCount} पहले से जारी)।`));
      setPreview(null);
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-[#183451] flex items-center gap-2">
            <FileSpreadsheet className="h-6 w-6 text-[#c59b27]" aria-hidden="true" />
            {t("Fee plans & bills", "फ़ीस योजना व बिल")}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              "Choose a class and school year, add fee heads, preview how many students will be billed, and issue safely without duplicates.",
              "कक्षा व शैक्षणिक वर्ष चुनें, फ़ीस शीर्षक जोड़ें, बिल पूर्वावलोकन देखें और बिना दोहराव के बिल जारी करें।"
            )}
          </p>
        </div>
        <button type="button" onClick={load} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#183451]">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t("Refresh", "ताज़ा करें")}
        </button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{notice}</div>}

      {/* Create fee plan */}
      <form onSubmit={handleCreatePlan} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-lg font-bold text-[#183451]">{t("Choose class and session", "कक्षा व सत्र चुनें")}</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-sm font-medium">
            {t("School year", "शैक्षणिक वर्ष")}
            <select required value={academicYearId} onChange={(e) => setAcademicYearId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3">
              <option value="">{t("Select year", "वर्ष चुनें")}</option>
              {years.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            {t("Class", "कक्षा")}
            <select required value={classId} onChange={(e) => setClassId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3">
              <option value="">{t("Select class", "कक्षा चुनें")}</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            {t("Plan title", "योजना का नाम")}
            <input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Monthly Fee Plan" className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-semibold text-[#183451]">{t("Add fee heads", "फ़ीस शीर्षक जोड़ें")}</p>
          {heads.map((h, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-12 items-center">
              <input value={h.feeHead} onChange={(e) => setHeads((p) => p.map((x, j) => (j === i ? { ...x, feeHead: e.target.value } : x)))} placeholder={t("Fee name", "फ़ीस का नाम")} className="sm:col-span-5 min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
              <select value={h.frequency} onChange={(e) => setHeads((p) => p.map((x, j) => (j === i ? { ...x, frequency: e.target.value as typeof h.frequency } : x)))} className="sm:col-span-3 min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="monthly">{t("Monthly", "मासिक")}</option>
                <option value="quarterly">{t("Quarterly", "तिमाही")}</option>
                <option value="annual">{t("Annual", "वार्षिक")}</option>
                <option value="one_time">{t("One time", "एक बार")}</option>
              </select>
              <input type="number" step="0.01" min="0" value={h.amountRupees} onChange={(e) => setHeads((p) => p.map((x, j) => (j === i ? { ...x, amountRupees: e.target.value } : x)))} placeholder="₹" className="sm:col-span-3 min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
              <button type="button" onClick={() => setHeads((p) => p.filter((_, j) => j !== i))} aria-label={t("Remove fee", "हटाएँ")} className="sm:col-span-1 flex min-h-[44px] items-center justify-center rounded-lg text-red-700 hover:bg-red-50">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setHeads((p) => [...p, { feeHead: "", frequency: "monthly", amountRupees: "" }])} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-[#183451]">
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("Add fee", "फ़ीस जोड़ें")}
          </button>
        </div>

        <label className="inline-flex items-center gap-2 text-sm min-h-[40px]">
          <input type="checkbox" checked={allowCredit} onChange={(e) => setAllowCredit(e.target.checked)} />
          {t("Allow verified excess payments to stay as unapplied credit on the student's account", "अतिरिक्त सत्यापित भुगतान को विद्यार्थी खाते में क्रेडिट के रूप में रखने की अनुमति दें")}
        </label>

        <div>
          <button type="submit" className="min-h-[44px] rounded-xl bg-[#183451] px-6 text-sm font-semibold text-white">
            {t("Save fee plan", "फ़ीस योजना सहेजें")}
          </button>
        </div>
      </form>

      {/* Preview & Issue billing batch */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-lg font-bold text-[#183451]">{t("Preview & issue bills", "बिल पूर्वावलोकन व जारी करना")}</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-sm font-medium">
            {t("Fee plan", "फ़ीस योजना")}
            <select value={billPlanId} onChange={(e) => setBillPlanId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3">
              <option value="">{t("Choose plan", "योजना चुनें")}</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            {t("Billing period", "बिल अवधि")}
            <input value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} placeholder="e.g. April 2026" className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
          <label className="text-sm font-medium">
            {t("Due date", "देय तिथि")}
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={handlePreview} disabled={!billPlanId || !periodLabel || !dueDate} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#183451] px-5 text-sm font-semibold text-[#183451] disabled:opacity-50">
            <Eye className="h-4 w-4" aria-hidden="true" />
            {t("Preview bills", "बिल पूर्वावलोकन")}
          </button>
          {preview && (
            <button type="button" onClick={handleIssue} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#183451] px-5 text-sm font-semibold text-white">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {t("Issue bills", "बिल जारी करें")}
            </button>
          )}
        </div>
        {preview && (
          <div className="rounded-lg bg-[#f3f6fa] p-4 grid gap-3 sm:grid-cols-4 text-sm">
            <div><span className="text-xs text-slate-500 block">{t("Students in class", "कक्षा में छात्र")}</span><strong>{preview.totalTargeted}</strong></div>
            <div><span className="text-xs text-slate-500 block">{t("New bills to issue", "जारी होने वाले बिल")}</span><strong>{preview.toBillCount}</strong></div>
            <div><span className="text-xs text-slate-500 block">{t("Already billed (skipped)", "पहले से जारी")}</span><strong>{preview.skippedExistingCount}</strong></div>
            <div><span className="text-xs text-slate-500 block">{t("Total amount", "कुल राशि")}</span><strong>{formatINR(preview.totalToIssuePaise)}</strong></div>
          </div>
        )}
      </section>

      {/* Existing plans & recent batches */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
        <h2 className="text-lg font-bold text-[#183451]">{t("Saved plans", "सहेजी गई योजनाएँ")}</h2>
        {loading ? (
          <p className="text-sm text-slate-500">{t("Loading…", "लोड हो रहा है…")}</p>
        ) : plans.length === 0 ? (
          <p className="text-sm text-slate-600">{t("No fee plans created yet.", "अभी कोई फ़ीस योजना नहीं बनी है।")}</p>
        ) : (
          <div className="space-y-2">
            {plans.map((p) => (
              <div key={p.id} className="rounded-lg border border-slate-100 bg-[#f3f6fa] p-4 flex flex-wrap justify-between gap-2 text-sm">
                <div>
                  <p className="font-bold text-[#183451]">{p.label}</p>
                  <p className="text-xs text-slate-600">
                    {p.fee_plan_items.map((it) => `${it.fee_head}: ${formatINR(it.amount_paise)}`).join(" · ")}
                  </p>
                </div>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold capitalize border border-slate-200">{p.status}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {batches.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="text-lg font-bold text-[#183451]">{t("Recent billing runs", "हाल के बिल बैच")}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-4">{t("Period", "अवधि")}</th>
                  <th className="py-2 pr-4">{t("Issued", "जारी")}</th>
                  <th className="py-2 pr-4">{t("Skipped", "छोड़े गए")}</th>
                  <th className="py-2 pr-4">{t("Total", "कुल")}</th>
                  <th className="py-2">{t("Status", "स्थिति")}</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className="border-b border-slate-100">
                    <td className="py-2 pr-4 font-medium">{b.label}</td>
                    <td className="py-2 pr-4">{b.billed_count}</td>
                    <td className="py-2 pr-4">{b.skipped_existing_count}</td>
                    <td className="py-2 pr-4 font-mono">{formatINR(b.total_paise)}</td>
                    <td className="py-2 capitalize">{b.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
