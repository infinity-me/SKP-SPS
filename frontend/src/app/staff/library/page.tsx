"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface TitleRow { id: string; title: string; authors: string; language: string }
interface CopyRow { id: string; accession_no: string; barcode: string; availability: string; condition: string }

export default function LibraryPage() {
  const { t } = useOfficeLocale();
  const [enabled, setEnabled] = useState(true);
  const [titles, setTitles] = useState<TitleRow[]>([]);
  const [copies, setCopies] = useState<CopyRow[]>([]);
  const [title, setTitle] = useState("");
  const [authors, setAuthors] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/library", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Library permission is required.", "पुस्तकालय अधिकार आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setTitles(j.titles ?? []);
      setCopies(j.copies ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addTitle(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/library", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "add_title", title, authors }),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Could not add book title.", "पुस्तक शीर्षक जोड़ा नहीं जा सका।"));
      return;
    }
    setTitle("");
    setAuthors("");
    setSuccess(t("Book title added to catalogue.", "पुस्तक शीर्षक सूची में जोड़ा गया।"));
    await load();
  }

  return (
    <DepartmentWorkspace
      titleEn="Library Catalogue & Circulation"
      titleHi="पुस्तकालय सूची व लेन-देन"
      subtitleEn="Titles, leading-zero barcodes, atomic loan locking, holds queue, and charge proposals."
      subtitleHi="शीर्षक, बारकोड, सुरक्षित जारी प्रक्रिया, प्रतीक्षा सूची व शुल्क प्रस्ताव।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={addTitle} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Add book title", "नई पुस्तक जोड़ें")}</h2>
          <label className="block text-xs font-semibold text-slate-700">{t("Title", "शीर्षक")}
            <input required value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
          </label>
          <label className="block text-xs font-semibold text-slate-700">{t("Authors", "लेखक")}
            <input required value={authors} onChange={(e) => setAuthors(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
          </label>
          <button type="submit" className="w-full min-h-[44px] rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save title", "शीर्षक सहेजें")}</button>
        </form>
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-base font-bold text-[#183451]">{t("Catalogue", "पुस्तक सूची")} ({titles.length}) · {t("Copies", "प्रतियाँ")} ({copies.length})</h2>
          {titles.length === 0 ? <p className="text-sm text-slate-600">{t("No books catalogued yet.", "अभी कोई पुस्तक दर्ज नहीं है।")}</p> : (
            <div className="divide-y divide-slate-200">
              {titles.map((b) => (
                <div key={b.id} className="py-2.5 flex justify-between"><span className="text-sm font-bold text-[#183451]">{b.title}</span><span className="text-xs text-slate-600">{b.authors}</span></div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DepartmentWorkspace>
  );
}
