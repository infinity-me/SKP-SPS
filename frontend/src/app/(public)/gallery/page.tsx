"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

interface MediaItem {
  id: string;
  object_key: string;
  category: string;
  year_label: string | null;
  alt_en: string;
  caption_en: string | null;
}

const VERIFIED_CAMPUS_PHOTOS = [
  {
    id: "static-hero",
    src: "/images/campus-hero-1280.webp",
    thumb: "/images/campus-hero-768.webp",
    alt: "SKP Sainik Public School main building view",
    caption: "SKP Sainik Public School — Main Academic Building, Manihari",
    category: "campus",
  },
  {
    id: "static-front",
    src: "/images/campus-front-1280.webp",
    thumb: "/images/campus-front-768.webp",
    alt: "SKP Sainik Public School campus front entrance and signboard",
    caption: "Campus entrance from Deoria Road, Salempur",
    category: "campus",
  },
  {
    id: "static-vertical",
    src: "/images/campus-vertical-768.webp",
    thumb: "/images/campus-vertical-480.webp",
    alt: "SKP Sainik Public School street-side elevation",
    caption: "School building elevation — Manihari, Deoria",
    category: "campus",
  },
];

export default function GalleryPage() {
  const [dbItems, setDbItems] = useState<MediaItem[]>([]);
  const [selected, setSelected] = useState<{ src: string; alt: string; caption: string } | null>(null);

  useEffect(() => {
    fetch("/api/v1/public/directory?kind=media")
      .then((res) => (res.ok ? (res.json() as Promise<any>) : { items: [] }))
      .then((json) => setDbItems(json.items ?? []))
      .catch(() => setDbItems([]));
  }, []);

  const supaBase = process.env.NEXT_PUBLIC_SUPABASE_URL || "";

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">Campus Gallery</h1>
          <p className="mt-2 text-slate-600">
            Approved campus photography only. To request removal of any image, please contact the school office.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {VERIFIED_CAMPUS_PHOTOS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelected({ src: p.src, alt: p.alt, caption: p.caption })}
              className="group overflow-hidden rounded-xl border border-slate-200 bg-white text-left focus-visible:outline-2 focus-visible:outline-[#183451]"
            >
              <img
                src={p.thumb}
                alt={p.alt}
                loading="lazy"
                className="aspect-[4/3] w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
              />
              <p className="p-3 text-sm text-slate-700">{p.caption}</p>
            </button>
          ))}
          {dbItems.map((item) => {
            const src = item.object_key.startsWith("/") ? item.object_key : `${supaBase}/storage/v1/object/public/public-media/${item.object_key}`;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelected({ src, alt: item.alt_en, caption: item.caption_en || item.alt_en })}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white text-left"
              >
                <img src={src} alt={item.alt_en} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                <p className="p-3 text-sm text-slate-700">{item.caption_en || item.alt_en}</p>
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
              aria-label="Close image viewer"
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
