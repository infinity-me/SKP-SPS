"use client";

import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";
import { usePublicLocale } from "@/context/PublicLocaleContext";

interface AchievementItem {
  id: string;
  category: string;
  year_label: string;
  class_label: string | null;
  title: string;
  honoree_display_name: string | null;
  score_summary: string | null;
  caption: string | null;
}

export default function AchievementsPage() {
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const [items, setItems] = useState<AchievementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);
  const [category, setCategory] = useState("");

  const [reloadTick, setReloadTick] = useState(0);

  const load = (cat: string) => {
    setLoading(true);
    setLoadErr(false);
    setReloadTick((n) => n + 1);
    void cat;
  };

  useEffect(() => {
    let active = true;
    const p = new URLSearchParams({ kind: "achievements" });
    if (category) p.set("category", category);
    fetch(`/api/v1/public/directory?${p.toString()}`)
      .then((res) => (res.ok ? (res.json() as Promise<{ items?: AchievementItem[] }>) : Promise.reject(new Error("failed"))))
      .then((json) => {
        if (active) {
          setItems(json.items ?? []);
          setLoadErr(false);
        }
      })
      .catch(() => {
        if (active) {
          setItems([]);
          setLoadErr(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [category, reloadTick]);

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "उपलब्धियाँ व सम्मान" : "Achievements & Honours"}</h1>
            <p className="mt-2 text-slate-600">
              {hi
                ? "यहाँ केवल सहमति प्राप्त सार्वजनिक उपलब्धियाँ प्रकाशित होती हैं। व्यक्तिगत अंकतालिकाएँ कभी साझा नहीं होतीं।"
                : "Only consented public achievements are published. Individual marksheets and private rankings are never listed here."}
            </p>
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label={hi ? "श्रेणी चुनें" : "Filter category"}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">{hi ? "सभी श्रेणियाँ" : "All categories"}</option>
            <option value="academic">{hi ? "शैक्षणिक" : "Academic"}</option>
            <option value="sports">{hi ? "खेल" : "Sports"}</option>
            <option value="cultural">{hi ? "सांस्कृतिक" : "Cultural"}</option>
            <option value="ncc">{hi ? "एनसीसी / अनुशासन" : "NCC / Discipline"}</option>
            <option value="school_award">{hi ? "विद्यालय पुरस्कार" : "School awards"}</option>
          </select>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">{hi ? "उपलब्धियाँ लोड हो रही हैं..." : "Loading approved achievements..."}</div>
        ) : loadErr ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            {hi ? "उपलब्धियाँ अभी लोड नहीं हो सकीं।" : "Could not load achievements right now."}
            <button type="button" onClick={() => load(category)} className="ml-3 font-semibold underline">{hi ? "पुनः प्रयास" : "Retry"}</button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {hi ? "सहमति व स्वीकृति के बाद उपलब्धियाँ यहाँ दिखाई जाएँगी।" : "Approved student and school achievements will appear here once published with consent."}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((a) => (
              <article key={a.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#c59b27]">
                  <Trophy className="h-4 w-4" aria-hidden="true" />
                  <span>{a.year_label}</span>
                  <span className="capitalize text-slate-500">· {a.category.replace("_", " ")}</span>
                </div>
                <h2 className="mt-2 font-heading text-lg font-bold text-[#183451]">{a.title}</h2>
                {a.honoree_display_name && <p className="mt-1 text-sm font-medium text-slate-700">{a.honoree_display_name}{a.class_label ? ` (${a.class_label})` : ""}</p>}
                {a.score_summary && <p className="mt-1 text-sm font-semibold text-[#183451]">{a.score_summary}</p>}
                {a.caption && <p className="mt-2 text-xs text-slate-600">{a.caption}</p>}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
