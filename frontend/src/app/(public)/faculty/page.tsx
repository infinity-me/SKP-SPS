"use client";

import { useEffect, useState } from "react";

interface FacultyItem {
  id: string;
  display_name: string;
  designation: string;
  department: string;
  qualification: string | null;
  bio: string | null;
}

export default function FacultyPage() {
  const [items, setItems] = useState<FacultyItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/v1/public/directory?kind=faculty")
      .then((res) => (res.ok ? (res.json() as Promise<any>) : { items: [] }))
      .then((json) => setItems(json.items ?? []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">Our Faculty</h1>
          <p className="mt-2 text-slate-600">Only consented public faculty profiles are displayed. Private contact details are never shared online.</p>
        </div>
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Loading faculty directory...</div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Faculty profiles will appear here once approved and consented for public display.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((f) => (
              <article key={f.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-heading text-lg font-bold text-[#183451]">{f.display_name}</h2>
                <p className="text-sm font-medium text-[#c59b27]">{f.designation}</p>
                <p className="mt-1 text-xs text-slate-500">{f.department}{f.qualification ? ` · ${f.qualification}` : ""}</p>
                {f.bio && <p className="mt-3 text-sm leading-relaxed text-slate-700">{f.bio}</p>}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
