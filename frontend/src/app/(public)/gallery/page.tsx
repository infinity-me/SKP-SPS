"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { usePublicLocale } from "@/context/PublicLocaleContext";

interface MediaItem {
  id: string;
  object_key: string;
  category: string;
  year_label: string | null;
  alt_en: string;
  alt_hi: string | null;
  caption_en: string | null;
  caption_hi: string | null;
}

const VERIFIED_CAMPUS_PHOTOS = [
  {
    id: "static-hero",
    src: "/images/campus-hero-1280.webp",
    thumb: "/images/campus-hero-768.webp",
    alt: "SKP Sainik Public School main building view",
    altHi: "एसकेपी सैनिक पब्लिक स्कूल मुख्य भवन दृश्य",
    caption: "SKP Sainik Public School — Main Academic Building, Manihari",
    captionHi: "एसकेपी सैनिक पब्लिक स्कूल — मुख्य शैक्षणिक भवन, मनिहारी",
    category: "campus",
  },
  {
    id: "static-front",
    src: "/images/campus-front-1280.webp",
    thumb: "/images/campus-front-768.webp",
    alt: "SKP Sainik Public School campus front entrance and signboard",
    altHi: "एसकेपी सैनिक पब्लिक स्कूल मुख्य प्रवेश द्वार",
    caption: "Campus entrance from Deoria Road, Salempur",
    captionHi: "देवरिया रोड, सलेमपुर से परिसर प्रवेश",
    category: "campus",
  },
  {
    id: "static-vertical",
    src: "/images/campus-vertical-768.webp",
    thumb: "/images/campus-vertical-480.webp",
    alt: "SKP Sainik Public School street-side elevation",
    altHi: "एसकेपी सैनिक पब्लिक स्कूल भवन दृश्य",
    caption: "School building elevation — Manihari, Deoria",
    captionHi: "विद्यालय भवन दृश्य — मनिहारी, देवरिया",
    category: "campus",
  },
];

export default function GalleryPage() {
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const [dbItems, setDbItems] = useState<MediaItem[]>([]);
  const [loadErr, setLoadErr] = useState(false);
  const [selected, setSelected] = useState<{ src: string; alt: string; caption: string } | null>(null);

  useEffect(() => {
    fetch("/api/v1/public/directory?kind=media")
      .then((res) => (res.ok ? (res.json() as Promise<{ items?: MediaItem[] }>) : Promise.reject(new Error("failed"))))
      .then((json) => setDbItems(json.items ?? []))
      .catch(() => {
        setDbItems([]);
        setLoadErr(true);
      });
  }, []);

  const supaBase = process.env.NEXT_PUBLIC_SUPABASE_URL || "";

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "परिसर गैलरी" : "Campus Gallery"}</h1>
          <p className="mt-2 text-slate-600">
            {hi
              ? "केवल स्वीकृत परिसर फ़ोटोग्राफ़ी। किसी चित्र को हटाने के अनुरोध के लिए विद्यालय कार्यालय से संपर्क करें।"
              : "Approved campus photography only. To request removal of any image, please contact the school office."}
          </p>
        </div>

        {loadErr && (
          <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            {hi ? "अतिरिक्त प्रकाशित चित्र अभी लोड नहीं हो सके; मुख्य परिसर चित्र दिख रहे हैं।" : "Additional published gallery photos could not be loaded right now; verified campus photos are shown."}
          </p>
        )}

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {VERIFIED_CAMPUS_PHOTOS.map((p) => {
            const alt = hi ? p.altHi : p.alt;
            const cap = hi ? p.captionHi : p.caption;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelected({ src: p.src, alt, caption: cap })}
                className="group overflow-hidden rounded-xl border border-slate-200 bg-white text-left focus-visible:outline-2 focus-visible:outline-[#183451]"
              >
                <img
                  src={p.thumb}
                  alt={alt}
                  loading="lazy"
                  className="aspect-[4/3] w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                />
                <p className="p-3 text-sm text-slate-700">{cap}</p>
              </button>
            );
          })}
          {dbItems.map((item) => {
            const src = item.object_key.startsWith("/") ? item.object_key : `${supaBase}/storage/v1/object/public/public-media/${item.object_key}`;
            const alt = (hi && item.alt_hi) ? item.alt_hi : item.alt_en;
            const cap = (hi && item.caption_hi) ? item.caption_hi : (item.caption_en || alt);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelected({ src, alt, caption: cap })}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white text-left"
              >
                <img src={src} alt={alt} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                <p className="p-3 text-sm text-slate-700">{cap}</p>
              </button>
            );
          })}
        </div>
      </div>

      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setSelected(null)}
        >
          <div className="relative max-w-4xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              aria-label={hi ? "चित्र बंद करें" : "Close image viewer"}
              onClick={() => setSelected(null)}
              className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#172b40]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <img src={selected.src} alt={selected.alt} className="max-h-[80vh] w-auto rounded-xl object-contain" />
            <p className="mt-2 text-center text-sm text-white">{selected.caption}</p>
          </div>
        </div>
      )}
    </div>
  );
}
