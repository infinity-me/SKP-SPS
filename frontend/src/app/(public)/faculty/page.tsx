"use client";

import { useEffect, useState } from "react";
import { usePublicLocale } from "@/context/PublicLocaleContext";

interface FacultyItem {
  id: string;
  display_name: string;
  designation: string;
  department: string;
  qualification: string | null;
  bio: string | null;
}

export default function FacultyPage() {
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const [items, setItems] = useState<FacultyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);

  const [reloadTick, setReloadTick] = useState(0);

  const load = () => {
    setLoading(true);
    setLoadErr(false);
    setReloadTick((n) => n + 1);
  };

  useEffect(() => {
    let active = true;
    fetch("/api/v1/public/directory?kind=faculty")
      .then((res) => (res.ok ? (res.json() as Promise<{ items?: FacultyItem[] }>) : Promise.reject(new Error("failed"))))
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
  }, [reloadTick]);

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "हमारे शिक्षक" : "Our Faculty"}</h1>
          <p className="mt-2 text-slate-600">
            {hi
              ? "केवल सहमति प्राप्त सार्वजनिक शिक्षक प्रोफ़ाइल दिखाए गए हैं। निजी संपर्क विवरण कभी साझा नहीं किए जाते।"
              : "Only consented public faculty profiles are displayed. Private contact details are never shared online."}
          </p>
        </div>
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">{hi ? "शिक्षक सूची लोड हो रही है..." : "Loading faculty directory..."}</div>
        ) : loadErr ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            {hi ? "शिक्षक सूची अभी लोड नहीं हो सकी।" : "Could not load faculty profiles right now."}
            <button type="button" onClick={load} className="ml-3 font-semibold underline">{hi ? "पुनः प्रयास" : "Retry"}</button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            {hi ? "स्वीकृति और सहमति के बाद शिक्षक प्रोफ़ाइल यहाँ दिखाई देंगे।" : "Faculty profiles will appear here once approved and consented for public display."}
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
