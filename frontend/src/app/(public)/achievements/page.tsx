"use client";

import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";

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
  const [items, setItems] = useState<AchievementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("");

  useEffect(() => {
    const p = new URLSearchParams({ kind: "achievements" });
    if (category) p.set("category", category);
    fetch(`/api/v1/public/directory?${p.toString()}`)
      .then((res) => (res.ok ? (res.json() as Promise<any>) : { items: [] }))
      .then((json) => setItems(json.items ?? []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [category]);

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">Achievements &amp; Honours</h1>
            <p className="mt-2 text-slate-600">Only consented public achievements are published. Individual marksheets and private rankings are never listed here.</p>
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter category"
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">All categories</option>
            <option value="academic">Academic</option>
            <option value="sports">Sports</option>
            <option value="cultural">Cultural</option>
            <option value="ncc">NCC / Discipline</option>
            <option value="school_award">School awards</option>
          </select>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Loading approved achievements...</div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Approved student and school achievements will appear here once published with consent.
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
