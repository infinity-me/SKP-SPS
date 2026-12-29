"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface TitleRow { id: string; title: string; authors: string; isbn: string | null }
interface CopyRow { id: string; title_id: string; title_name?: string; accession_no: string; barcode: string; availability: string }
interface LoanRow { id: string; accession_no?: string; title_name?: string; borrower_name?: string; due_on: string; status: string }
interface HoldRow { id: string; title_name?: string; requester_name?: string; queue_position: number; status: string }
interface StocktakeRow { id: string; label: string; status: string }
interface StaffRef { id: string; display_name: string }
interface StudentRef { id: string; full_name: string; admission_no: string }

export default function LibraryPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [titles, setTitles] = useState<TitleRow[]>([]);
  const [copies, setCopies] = useState<CopyRow[]>([]);
  const [loans, setLoans] = useState<LoanRow[]>([]);
  const [holds, setHolds] = useState<HoldRow[]>([]);
  const [stocktakes, setStocktakes] = useState<StocktakeRow[]>([]);
  const [staff, setStaff] = useState<StaffRef[]>([]);
  const [students, setStudents] = useState<StudentRef[]>([]);

  const [tTitle, setTTitle] = useState("");
  const [tAuthors, setTAuthors] = useState("");
  const [cTitleId, setCTitleId] = useState("");
  const [cAcc, setCAcc] = useState("");
  const [cBar, setCBar] = useState("");
  const [cCost, setCCost] = useState("300");
  const [issueCopyId, setIssueCopyId] = useState("");
  const [issueBorrowerId, setIssueBorrowerId] = useState("");
  const [issueStudentId, setIssueStudentId] = useState("");
  const [stLabel, setStLabel] = useState("");
  const [stScanId, setStScanId] = useState("");
  const [stCode, setStCode] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/library", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Library access denied.", "पुस्तकालय पहुँच अस्वीकृत।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setTitles(j.titles ?? []);
      setCopies(j.copies ?? []);
      setLoans(j.loans ?? []);
      setHolds(j.holds ?? []);
      setStocktakes(j.stocktakes ?? []);
      setStaff(j.staff ?? []);
      setStudents(j.students ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(payload: Record<string, unknown>, okMsg: string) {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/library", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Library action failed.", "पुस्तकालय कार्य विफल रहा।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Library & Circulation"
      titleHi="पुस्तकालय और वितरण"
      subtitleEn="Preserve leading-zero barcodes, manage loans and holds, recover lost copies, and run stocktakes."
      subtitleHi="शून्य-सहित बारकोड, किताब वितरण, प्रतीक्षा सूची, खोई प्रतियाँ और स्टॉक मिलान।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "add_title", title: tTitle, authors: tAuthors }, t("Book title added.", "शीर्षक जोड़ा गया।")).then((ok) => { if (ok) { setTTitle(""); setTAuthors(""); } }); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Add title", "शीर्षक जोड़ें")}</h2>
          <input required value={tTitle} onChange={(e) => setTTitle(e.target.value)} placeholder={t("Title", "पुस्तक नाम")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <input required value={tAuthors} onChange={(e) => setTAuthors(e.target.value)} placeholder={t("Author(s)", "लेखक")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Add title", "जोड़ें")}</button>
        </form>

        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "add_copy", titleId: cTitleId, accessionNo: cAcc, barcode: cBar, replacementCostPaise: Math.round(Number(cCost || 0) * 100) }, t("Copy added.", "प्रति जोड़ी गई।")).then((ok) => { if (ok) { setCAcc(""); setCBar(""); } }); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Add copy (text barcode)", "प्रति जोड़ें")}</h2>
          <select required value={cTitleId} onChange={(e) => setCTitleId(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
            <option value="">{t("Choose title", "शीर्षक चुनें")}</option>
            {titles.map((ti) => <option key={ti.id} value={ti.id}>{ti.title}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input required value={cAcc} onChange={(e) => setCAcc(e.target.value)} placeholder="00123" aria-label={t("Accession number", "परिग्रहण संख्या")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-mono" />
            <input required value={cBar} onChange={(e) => setCBar(e.target.value)} placeholder="000456" aria-label={t("Barcode", "बारकोड")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-mono" />
          </div>
          <input type="number" min={0} value={cCost} onChange={(e) => setCCost(e.target.value)} aria-label={t("Replacement cost INR", "प्रतिस्थापन मूल्य ₹")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Add copy", "प्रति जोड़ें")}</button>
        </form>

        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "issue", copyId: issueCopyId, borrowerProfileId: issueBorrowerId, borrowerStudentId: issueStudentId || undefined }, t("Book issued.", "किताब जारी की गई।")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Issue copy", "किताब जारी करें")}</h2>
          <select required value={issueCopyId} onChange={(e) => setIssueCopyId(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
            <option value="">{t("Available copy", "उपलब्ध प्रति चुनें")}</option>
            {copies.filter((c) => c.availability === "available" || c.availability === "held").map((c) => (
              <option key={c.id} value={c.id}>{c.accession_no} — {c.title_name || "Book"} ({c.availability})</option>
            ))}
          </select>
          <select required value={issueBorrowerId} onChange={(e) => setIssueBorrowerId(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
            <option value="">{t("Staff borrower account", "स्टाफ़ खाता चुनें")}</option>
            {staff.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
          </select>
          <select value={issueStudentId} onChange={(e) => setIssueStudentId(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm">
            <option value="">{t("Optional student link", "वैकल्पिक छात्र लिंक")}</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.admission_no})</option>)}
          </select>
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-bold">{t("Issue", "जारी करें")}</button>
        </form>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[#183451]">
            <tr>
              <th className="px-4 py-3">{t("Book", "पुस्तक")}</th>
              <th className="px-4 py-3">{t("Reader", "पाठक")}</th>
              <th className="px-4 py-3">{t("Due", "देय")}</th>
              <th className="px-4 py-3">{t("Status", "स्थिति")}</th>
              <th className="px-4 py-3 text-right">{t("Actions", "कार्य")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loans.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">{t("No loans recorded.", "कोई किताब जारी नहीं।")}</td></tr>
            ) : loans.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-3 font-medium">{l.accession_no} · {l.title_name}</td>
                <td className="px-4 py-3">{l.borrower_name}</td>
                <td className="px-4 py-3">{l.due_on}</td>
                <td className="px-4 py-3 capitalize">{l.status}</td>
                <td className="px-4 py-3 text-right space-x-1.5">
                  {["issued", "overdue"].includes(l.status) && (
                    <>
                      <button type="button" onClick={() => void post({ action: "return", loanId: l.id }, t("Returned.", "वापस ली गई।"))} className="min-h-[36px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Return", "वापस लें")}</button>
                      <button type="button" onClick={() => void post({ action: "renew", loanId: l.id }, t("Renewed.", "नवीनीकृत।"))} className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-bold">{t("Renew", "बढ़ाएँ")}</button>
                      <button type="button" onClick={() => void post({ action: "mark_lost", loanId: l.id }, t("Marked lost.", "खोई हुई चिह्नित।"))} className="min-h-[36px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Lost", "खोई")}</button>
                    </>
                  )}
                  {l.status === "lost" && (
                    <button type="button" onClick={() => void post({ action: "recover", loanId: l.id }, t("Copy recovered.", "प्रति मिल गई।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Recover", "पुनर्प्राप्त")}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Stocktake", "स्टॉक मिलान")}</h2>
          <div className="flex gap-2">
            <input value={stLabel} onChange={(e) => setStLabel(e.target.value)} placeholder={t("Term stocktake label", "स्टॉक मिलान नाम")} className="flex-1 min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
            <button type="button" onClick={() => stLabel.trim() && void post({ action: "create_stocktake", label: stLabel }, t("Stocktake opened.", "स्टॉक मिलान शुरू।")).then((ok) => ok && setStLabel(""))} className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Start", "शुरू")}</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <select value={stScanId} onChange={(e) => setStScanId(e.target.value)} aria-label={t("Open stocktake", "सक्रिय मिलान")} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-xs">
              <option value="">{t("Choose stocktake", "चुनें")}</option>
              {stocktakes.filter((s) => s.status === "open").map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <input value={stCode} onChange={(e) => setStCode(e.target.value)} placeholder={t("Scan barcode", "बारकोड लिखें")} className="flex-1 min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-mono" />
            <button type="button" onClick={() => stScanId && stCode.trim() && void post({ action: "scan_stocktake", stocktakeId: stScanId, code: stCode, observedStatus: "found" }, t("Copy recorded found.", "प्रति दर्ज।")).then((ok) => ok && setStCode(""))} className="min-h-[42px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-bold">{t("Scan", "दर्ज")}</button>
            {stScanId && <button type="button" onClick={() => void post({ action: "complete_stocktake", stocktakeId: stScanId }, t("Stocktake completed.", "मिलान पूर्ण।"))} className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-bold">{t("Finish", "पूर्ण करें")}</button>}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <h2 className="text-sm font-bold text-[#183451]">{t("Active holds", "प्रतीक्षा सूची")} ({holds.length})</h2>
          {holds.length === 0 ? <p className="text-sm text-slate-500">{t("No waiting holds.", "कोई प्रतीक्षा नहीं।")}</p> : holds.map((h) => (
            <p key={h.id} className="text-sm">{h.title_name} · #{h.queue_position} · {h.requester_name} ({h.status})</p>
          ))}
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
