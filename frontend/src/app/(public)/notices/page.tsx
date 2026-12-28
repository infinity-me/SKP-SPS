"use client";

import { useEffect, useState } from "react";
import { Bell, Search, Printer } from "lucide-react";

import { usePublicLocale } from "@/context/PublicLocaleContext";

interface NoticeItem {
  id: string;
  title: string;
  body: string;
  category: string;
  locale: string;
  publishedAt: string;
  expiresAt: string | null;
}

export default function NoticesPage() {
  const { locale, tr } = usePublicLocale();
  const [items, setItems] = useState<NoticeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [fallbackEn, setFallbackEn] = useState(false);
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");

  const load = async (cat: string, loc: "en" | "hi") => {
    setLoading(true);
    setError(false);
    setFallbackEn(false);
    try {
      const p = new URLSearchParams({ limit: "40", locale: loc });
      if (cat) p.set("category", cat);
      const res = await fetch(`/api/v1/public/notices?${p.toString()}`);
      if (!res.ok) throw new Error("failed");
      const json = (await res.json()) as { items?: NoticeItem[] };
      let list = json.items ?? [];
      if (loc === "hi" && list.length === 0) {
        const fbParams = new URLSearchParams({ limit: "40" });
        if (cat) fbParams.set("category", cat);
        const fbRes = await fetch(`/api/v1/public/notices?${fbParams.toString()}`);
        if (fbRes.ok) {
          const fbJson = (await fbRes.json()) as { items?: NoticeItem[] };
          if ((fbJson.items ?? []).length > 0) {
            list = fbJson.items ?? [];
            setFallbackEn(true);
          }
        }
      }
      setItems(list);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(category, locale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale]);

  const filtered = items.filter((n) =>
    !q.trim() ? true : `${n.title} ${n.body}`.toLowerCase().includes(q.trim().toLowerCase())
  );

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">{tr("Notices & Announcements", "सूचनाएँ एवं घोषणाएँ")}</h1>
            <p className="mt-2 text-slate-600">{tr("Current published notices from the school office.", "स्कूल कार्यालय द्वारा वर्तमान में प्रकाशित सूचनाएँ।")}</p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="print:hidden inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-[#183451]"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            {tr("Print", "प्रिंट")}
          </button>
        </div>

        <div className="print:hidden flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search notices..."
              aria-label="Search notices"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-base"
            />
          </div>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              load(e.target.value, locale);
            }}
            aria-label="Filter category"
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">All categories</option>
            <option value="urgent">Urgent</option>
            <option value="general">General</option>
            <option value="academic">Academic</option>
            <option value="admission">Admission</option>
            <option value="exam">Exam</option>
            <option value="holiday">Holiday</option>
          </select>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Loading notices...</div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            Could not load notices right now.
            <button type="button" onClick={() => load(category, locale)} className="ml-3 underline font-semibold">{tr("Retry", "पुनः प्रयास करें")}</button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {tr("No matching published notices right now.", "अभी कोई मेल खाती प्रकाशित सूचना नहीं है।")}
          </div>
        ) : (
          <div className="space-y-4">
            {fallbackEn && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
                हिन्दी सूचना उपलब्ध नहीं है — अंग्रेज़ी में प्रकाशित सूचनाएँ दिखाई गई हैं।
              </p>
            )}
            {filtered.map((n) => (
              <article key={n.id} className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <Bell className="h-4 w-4 text-[#c59b27]" aria-hidden="true" />
                  <span className="rounded-md bg-[#f3f6fa] px-2.5 py-0.5 text-xs font-semibold capitalize text-[#183451]">
                    {n.category}
                  </span>
                  <span className="text-xs text-slate-500">
                    {n.publishedAt ? new Date(n.publishedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : ""}
                  </span>
                </div>
                <h2 className="mt-2 font-heading text-lg font-bold text-[#183451]">{n.title}</h2>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{n.body}</p>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
