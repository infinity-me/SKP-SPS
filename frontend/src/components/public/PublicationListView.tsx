"use client";

import { useEffect, useState } from "react";
import { FileText, Search, Printer } from "lucide-react";
import { usePublicLocale } from "@/context/PublicLocaleContext";

interface PublicationItem {
  id: string;
  pub_type: string;
  category: string;
  locale: string;
  title: string;
  summary: string | null;
  body: string;
  effective_on: string | null;
  expires_on: string | null;
  file_mime: string | null;
  file_bytes: number | null;
  revision_no: number;
}

export function PublicationListView({
  pubType,
  heading,
  description,
  emptyMessage,
}: {
  pubType: "circular" | "rule" | "disclosure" | "policy" | "prospectus" | "faq";
  heading: string;
  description: string;
  emptyMessage: string;
}) {
  const { locale: siteLocale } = usePublicLocale();
  const hi = siteLocale === "hi";
  const [items, setItems] = useState<PublicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [locale, setLocale] = useState<"" | "en" | "hi">("");

  const load = async (q: string, loc: "" | "en" | "hi") => {
    setLoading(true);
    setError(false);
    try {
      const params = new URLSearchParams({ type: pubType });
      if (q.trim()) params.set("q", q.trim());
      if (loc) params.set("locale", loc);
      const res = await fetch(`/api/v1/public/publications?${params.toString()}`);
      if (!res.ok) throw new Error("failed");
      const json = (await res.json()) as { items?: PublicationItem[] };
      setItems(json.items ?? []);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load("", "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubType]);

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">{heading}</h1>
            <p className="mt-2 max-w-2xl text-slate-600">{description}</p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="print:hidden inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-[#183451] hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            {hi ? "प्रिंट" : "Print"}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            load(query, locale);
          }}
          className="print:hidden flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4"
        >
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={hi ? "शीर्षक या सारांश खोजें..." : "Search title or summary..."}
              aria-label={hi ? "दस्तावेज़ खोजें" : "Search documents"}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-base"
            />
          </div>
          <select
            value={locale}
            onChange={(e) => setLocale(e.target.value as "" | "en" | "hi")}
            aria-label={hi ? "भाषा चुनें" : "Filter language"}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">{hi ? "सभी भाषाएँ" : "All languages"}</option>
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
          </select>
          <button
            type="submit"
            className="min-h-[44px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white"
          >
            {hi ? "खोजें" : "Filter"}
          </button>
        </form>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {hi ? "स्वीकृत अभिलेख लोड हो रहे हैं..." : "Loading approved records..."}
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            <p>{hi ? "अभी यह सूची लोड नहीं हो सकी।" : "We could not load this list right now."}</p>
            <button
              type="button"
              onClick={() => load(query, locale)}
              className="mt-3 min-h-[40px] rounded-lg border border-red-700 px-4 font-semibold"
            >
              {hi ? "पुनः प्रयास करें" : "Try again"}
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {emptyMessage}
          </div>
        ) : pubType === "faq" ? (
          <div className="space-y-3">
            {items.map((item) => (
              <details key={item.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <summary className="cursor-pointer font-semibold text-[#183451]">{item.title}</summary>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{item.body || item.summary}</p>
              </details>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => (
              <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <FileText className="mt-0.5 h-5 w-5 shrink-0 text-[#c59b27]" aria-hidden="true" />
                    <div>
                      <h2 className="font-heading text-lg font-bold text-[#183451]">{item.title}</h2>
                      <p className="mt-1 text-xs text-slate-500">
                        {hi ? "संस्करण" : "Version"} {item.revision_no}
                        {item.effective_on ? ` · ${hi ? "लागू" : "Effective"} ${item.effective_on}` : ""}
                        {item.expires_on ? ` · ${hi ? "मान्य" : "Valid until"} ${item.expires_on}` : ""}
                        {item.file_mime ? ` · ${item.file_mime}` : ""}
                        {item.file_bytes ? ` (${Math.max(1, Math.round(item.file_bytes / 1024))} KB)` : ""}
                      </p>
                    </div>
                  </div>
                </div>
                {item.summary && <p className="mt-3 text-sm font-medium text-slate-700">{item.summary}</p>}
                {item.body && <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{item.body}</p>}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
