"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { PageHeader, InlineNotice } from "@/components/office/OfficePrimitives";

interface MediaRow {
  id: string;
  bucket_id: string;
  object_key: string;
  visibility: "public" | "private";
  mime_type: string;
  byte_size: number;
  width: number | null;
  height: number | null;
  category: string;
  year_label: string | null;
  alt_en: string;
  alt_hi: string | null;
  caption_en: string | null;
  consent_verified: boolean;
  consent_reference: string | null;
  status: "draft" | "active" | "withdrawn" | "archived";
  version: number;
}

export default function CmsMediaPage() {
  const [items, setItems] = useState<MediaRow[]>([]);
  const [notice, setNotice] = useState<{ tone: "good" | "bad" | "info"; text: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [altEn, setAltEn] = useState("");
  const [altHi, setAltHi] = useState("");
  const [captionEn, setCaptionEn] = useState("");
  const [category, setCategory] = useState("campus");
  const [yearLabel, setYearLabel] = useState("");
  const [consentRef, setConsentRef] = useState("");
  const [consentVerified, setConsentVerified] = useState(false);
  const [uploading, setUploading] = useState(false);

  const supaBase = process.env.NEXT_PUBLIC_SUPABASE_URL || "";

  const load = async () => {
    const res = await fetch("/api/v1/cms/manage?entity=media", { credentials: "same-origin" });
    if (res.ok) {
      const j = (await res.json()) as { items?: MediaRow[] };
      setItems(j.items ?? []);
    } else {
      setNotice({ tone: "bad", text: "You do not have access to manage website images." });
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setPreviewUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setNotice(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("alt_en", altEn);
    fd.append("alt_hi", altHi);
    fd.append("caption_en", captionEn);
    fd.append("category", category);
    fd.append("year_label", yearLabel);
    fd.append("consent_reference", consentRef);
    fd.append("consent_verified", String(consentVerified));
    try {
      const res = await fetch("/api/v1/cms/media/upload", { method: "POST", credentials: "same-origin", body: fd });
      const j = (await res.json()) as { message?: string };
      if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not upload image." });
      else {
        setFile(null);
        setAltEn("");
        setAltHi("");
        setCaptionEn("");
        setConsentRef("");
        setConsentVerified(false);
        setNotice({ tone: "good", text: "Uploaded privately as a draft. Approve it below once consent is confirmed to make it available publicly." });
        load();
      }
    } finally {
      setUploading(false);
    }
  };

  const act = async (row: MediaRow, action: "approve" | "withdraw" | "archive") => {
    setNotice(null);
    const res = await fetch("/api/v1/cms/media/upload", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        id: row.id,
        action,
        expected_version: row.version,
        consent_verified: action === "approve" ? true : row.consent_verified,
      }),
    });
    const j = (await res.json()) as { message?: string };
    if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not update image." });
    else {
      setNotice({ tone: "good", text: action === "approve" ? "Approved and published to the Media Library." : `Image marked ${action}.` });
      load();
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Media Library"
        description="Upload images privately first, verify dimensions and public display consent, then publish copies for pages and gallery. Applicant documents never appear here."
      />
      <nav aria-label="Website sections" className="flex flex-wrap gap-2">
        {[
          { label: "Pages", href: "/cms/pages", active: false },
          { label: "Banners & Popups", href: "/cms/campaigns", active: false },
          { label: "Notices, Calendar & Rules", href: "/cms/publications", active: false },
          { label: "Media Library", href: "/cms/media", active: true },
          { label: "Achievements & Faculty", href: "/cms/achievements", active: false },
        ].map((t) => (
          <Link key={t.href} href={t.href} className={`inline-flex min-h-[40px] items-center rounded-lg px-4 text-sm font-semibold ${t.active ? "bg-[#183451] text-white" : "border border-slate-200 bg-white text-[#172b40]"}`}>
            {t.label}
          </Link>
        ))}
      </nav>
      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}

      <form onSubmit={upload} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="font-semibold text-[#183451] flex items-center gap-2"><Upload className="h-4 w-4 text-[#c59b27]" aria-hidden="true" /> Upload new image (JPEG, PNG, WebP — max 5 MB)</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium sm:col-span-2">
            Choose image file *
            <input type="file" required accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" />
          </label>
          {previewUrl && (
            <div className="sm:col-span-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previewUrl} alt="Upload preview" className="max-h-48 rounded-lg border border-slate-200 object-contain" />
            </div>
          )}
          <label className="block text-sm font-medium">Description for accessibility (English) *<input required value={altEn} onChange={(e) => setAltEn(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" /></label>
          <label className="block text-sm font-medium">Description (Hindi, optional)<input value={altHi} onChange={(e) => setAltHi(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" /></label>
          <label className="block text-sm font-medium">Caption (optional)<input value={captionEn} onChange={(e) => setCaptionEn(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" /></label>
          <label className="block text-sm font-medium">Category<select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3"><option value="campus">Campus</option><option value="events">Events</option><option value="sports">Sports</option><option value="academics">Academics</option></select></label>
          <label className="block text-sm font-medium">Year (optional)<input placeholder="2026" value={yearLabel} onChange={(e) => setYearLabel(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" /></label>
          <label className="block text-sm font-medium">Consent reference (optional)<input placeholder="Signed form ref" value={consentRef} onChange={(e) => setConsentRef(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" /></label>
          <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
            <input type="checkbox" checked={consentVerified} onChange={(e) => setConsentVerified(e.target.checked)} />
            Permission / consent confirmed for public website display
          </label>
        </div>
        <button type="submit" disabled={!file || uploading} className="min-h-[42px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white disabled:opacity-50">
          {uploading ? "Uploading..." : "Upload private draft"}
        </button>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 font-semibold text-[#183451]">Library items ({items.length})</h2>
        {items.length === 0 ? (
          <p className="text-sm text-slate-500">No uploaded media assets yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {items.map((row) => {
              const isPublic = row.visibility === "public" && row.status === "active";
              const src = row.object_key.startsWith("/") ? row.object_key : `${supaBase}/storage/v1/object/public/public-media/${row.object_key}`;
              return (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {isPublic ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={src} alt={row.alt_en} className="h-14 w-20 shrink-0 rounded border object-cover" />
                    ) : (
                      <div className="flex h-14 w-20 shrink-0 items-center justify-center rounded border bg-slate-100 text-[11px] font-semibold text-slate-600">Private</div>
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-[#172b40]">{row.alt_en}</p>
                      <p className="text-xs text-slate-500">
                        {row.status} · {row.visibility} · {row.width && row.height ? `${row.width}×${row.height}px` : row.mime_type} · {Math.max(1, Math.round(row.byte_size / 1024))} KB · Consent: {row.consent_verified ? "Yes" : "No"}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {row.status === "draft" && (
                      <button type="button" onClick={() => act(row, "approve")} className="rounded border border-emerald-700 px-3 py-1 text-xs font-semibold text-emerald-800">Approve &amp; publish</button>
                    )}
                    {isPublic && (
                      <button type="button" onClick={() => act(row, "withdraw")} className="rounded border border-amber-600 px-3 py-1 text-xs font-semibold text-amber-800">Withdraw</button>
                    )}
                    {row.status !== "archived" && (
                      <button type="button" onClick={() => act(row, "archive")} className="rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700">Archive</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
