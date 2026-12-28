"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { Search as SearchIcon } from "lucide-react";
import { usePublicLocale } from "@/context/PublicLocaleContext";

interface SearchHit {
  title: string;
  snippet: string;
  href: string;
  type: string;
  locale?: string;
}

export default function SearchPage() {
  const { locale, tr } = usePublicLocale();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) {
      setError(tr("Type at least 2 characters to search.", "खोजने के लिए कम से कम 2 अक्षर लिखें।"));
      return;
    }
    setLoading(true);
    setError(null);
    setSearched(true);
    try {
      const params = new URLSearchParams({ kind: "search", q: query.trim() });
      const res = await fetch(`/api/v1/public/directory?${params.toString()}`);
      if (!res.ok) throw new Error("failed");
      const j = (await res.json()) as { results?: SearchHit[] };
      const hits = j.results ?? [];
      // Prefer active locale matches first without hiding published content in the other language
      hits.sort((a, b) => (a.locale === locale ? -1 : 1) - (b.locale === locale ? -1 : 1));
      setResults(hits);
    } catch {
      setError(tr("Search is temporarily unavailable. Please try again.", "खोज अभी उपलब्ध नहीं है। कृपया दोबारा प्रयास करें।"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">
            {tr("Search Published School Information", "प्रकाशित विद्यालय जानकारी खोजें")}
          </h1>
          <p className="mt-2 text-slate-600">
            {tr(
              "Find notices, circulars, rules, disclosures, policies, FAQs, and published pages. Private student records are never searchable here.",
              "सूचनाएँ, परिपत्र, नियम, प्रकटीकरण, नीतियाँ, प्रश्नोत्तर और प्रकाशित पृष्ठ खोजें। निजी छात्र विवरण यहाँ उपलब्ध नहीं हैं।"
            )}
          </p>
        </div>

        <form onSubmit={runSearch} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr("Search notices, rules, admissions...", "सूचना, नियम, प्रवेश खोजें...")}
              aria-label={tr("Search query", "खोज शब्द")}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-base"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] rounded-lg bg-[#183451] px-6 text-sm font-semibold text-white hover:bg-[#10263d] disabled:opacity-60"
          >
            {loading ? tr("Searching...", "खोज रहे हैं...") : tr("Search", "खोजें")}
          </button>
        </form>

        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
            {error}
          </p>
        )}

        {searched && !loading && !error && (
          results.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              {tr("No published results matched your search.", "आपकी खोज से मेल खाती कोई प्रकाशित जानकारी नहीं मिली।")}
            </div>
          ) : (
            <ul className="space-y-3">
              {results.map((r, i) => (
                <li key={`${r.href}-${i}`} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#c59b27]">
                    <span className="capitalize">{r.type}</span>
                    {r.locale && <span className="rounded bg-[#f3f6fa] px-2 py-0.5 text-slate-600">{r.locale === "hi" ? "हिन्दी" : "EN"}</span>}
                  </div>
                  <Link href={r.href} className="mt-1 block font-heading text-lg font-bold text-[#183451] hover:underline">
                    {r.title}
                  </Link>
                  {r.snippet && <p className="mt-1 text-sm text-slate-600">{r.snippet}</p>}
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </div>
  );
}
