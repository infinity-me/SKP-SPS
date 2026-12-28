"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Plus,
  Undo2,
  Eye,
  Smartphone,
  Monitor,
  Image as ImageIcon,
} from "lucide-react";
import { CmsBlockRenderer } from "@/components/cms/CmsBlockRenderer";
import type { CmsBlock } from "@/lib/cms/blocks";
import { formatIstDisplay, isoToIstLocalInput, istLocalInputToIso } from "@/lib/cms/ist";
import { findStarterPlaceholders } from "@/lib/cms/media-inspect";
import { PageHeader, InlineNotice } from "@/components/office/OfficePrimitives";

interface PageRow {
  id: string;
  slug: string;
  locale: "en" | "hi";
  seo_title: string | null;
  seo_description: string | null;
  summary: string | null;
  published_revision_id: string | null;
  updated_at: string;
  version: number;
}

interface RevRow {
  id: string;
  page_id: string;
  revision_no: number;
  title: string;
  blocks: CmsBlock[];
  status: "draft" | "review" | "published" | "archived";
  publish_at: string | null;
  expire_at: string | null;
  review_note: string | null;
  version: number;
  created_at: string;
}

interface MediaOption {
  id: string;
  object_key: string;
  alt_en: string;
  caption_en: string | null;
  bucket_id: string;
}

interface CmsOverview {
  totalPages: number;
  pendingReview: number;
  scheduledUpcoming: number;
  expiredItems: number;
  missingTranslations: number;
  activeMedia: number;
}

const ALL_BLOCK_TYPES: Array<{ type: CmsBlock["type"]; label: string }> = [
  { type: "hero", label: "Banner hero" },
  { type: "content", label: "Rich text & photo" },
  { type: "features", label: "Highlights grid" },
  { type: "cta", label: "Call to action" },
  { type: "image", label: "Single photo" },
  { type: "gallery", label: "Photo gallery" },
  { type: "faq", label: "FAQ list" },
  { type: "document", label: "Document links" },
];

function makeId(prefix = "blk") {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function makeDefaultBlock(type: CmsBlock["type"]): CmsBlock {
  const id = makeId();
  if (type === "hero") return { id, type, props: { title: "", subtitle: "", ctaText: "", ctaLink: "", imageUrl: "", imageAlt: "" } };
  if (type === "features") return { id, type, props: { heading: "", items: [{ title: "", description: "" }] } };
  if (type === "content") return { id, type, props: { heading: "", body: "", imageUrl: "", imageAlt: "", imagePosition: "right" } };
  if (type === "cta") return { id, type, props: { title: "", body: "", buttonText: "", buttonLink: "/contact" } };
  if (type === "image") return { id, type, props: { imageUrl: "/images/campus-front-768.webp", imageAlt: "SKP Sainik Public School campus", caption: "" } };
  if (type === "gallery") return { id, type, props: { heading: "", items: [{ imageUrl: "/images/campus-hero-768.webp", imageAlt: "Campus building", caption: "" }] } };
  if (type === "faq") return { id, type, props: { heading: "Frequently asked questions", items: [{ question: "", answer: "" }] } };
  return { id, type, props: { heading: "Documents", items: [{ title: "", url: "/disclosures", meta: "" }] } };
}

function moveArrayItem<T>(arr: T[], idx: number, dir: -1 | 1): T[] {
  const target = idx + dir;
  if (target < 0 || target >= arr.length) return arr;
  const copy = [...arr];
  [copy[idx], copy[target]] = [copy[target], copy[idx]];
  return copy;
}

export default function CmsPagesEditor() {
  const [overview, setOverview] = useState<CmsOverview | null>(null);
  const [pages, setPages] = useState<PageRow[]>([]);
  const [revisions, setRevisions] = useState<RevRow[]>([]);
  const [mediaOptions, setMediaOptions] = useState<MediaOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: "good" | "bad" | "info"; text: string } | null>(null);

  const [selectedPageId, setSelectedPageId] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [publishAtIst, setPublishAtIst] = useState("");
  const [expireAtIst, setExpireAtIst] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [blocks, setBlocks] = useState<CmsBlock[]>([]);
  const [history, setHistory] = useState<CmsBlock[][]>([]);
  const [previewMode, setPreviewMode] = useState<"none" | "desktop" | "mobile">("none");

  const [newSlug, setNewSlug] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newLocale, setNewLocale] = useState<"en" | "hi">("en");

  const [pickerTarget, setPickerTarget] = useState<{ blockIdx: number; galleryIdx?: number } | null>(null);
  const supaBase = process.env.NEXT_PUBLIC_SUPABASE_URL || "";

  const mediaUrl = (m: MediaOption) =>
    m.object_key.startsWith("/") ? m.object_key : `${supaBase}/storage/v1/object/public/public-media/${m.object_key}`;

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ovR, pgR, medR] = await Promise.all([
        fetch("/api/v1/cms/overview", { credentials: "same-origin" }),
        fetch("/api/v1/cms/pages", { credentials: "same-origin" }),
        fetch("/api/v1/cms/manage?entity=media&approved=1", { credentials: "same-origin" }),
      ]);
      if (ovR.ok) {
        const j = (await ovR.json()) as { counts?: CmsOverview };
        if (j.counts) setOverview(j.counts);
      }
      if (medR.ok) {
        const m = (await medR.json()) as { items?: MediaOption[] };
        setMediaOptions(m.items ?? []);
      }
      if (pgR.ok) {
        const j = (await pgR.json()) as { pages?: PageRow[]; revisions?: RevRow[] };
        setPages(j.pages ?? []);
        setRevisions(j.revisions ?? []);
      } else {
        setNotice({ tone: "bad", text: "You do not have permission to edit website pages right now." });
      }
    } catch {
      setNotice({ tone: "bad", text: "Could not load website pages. Please refresh." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const selectedPage = pages.find((p) => p.id === selectedPageId) ?? null;
  const pageRevs = revisions.filter((r) => r.page_id === selectedPageId);
  const latestRev = pageRevs[0] ?? null;

  const openPage = (pageId: string) => {
    const pg = pages.find((p) => p.id === pageId);
    const rev = revisions.find((r) => r.page_id === pageId);
    setSelectedPageId(pageId);
    setTitle(rev?.title ?? "");
    setSummary(pg?.summary ?? "");
    setSeoTitle(pg?.seo_title ?? "");
    setSeoDescription(pg?.seo_description ?? "");
    setPublishAtIst(isoToIstLocalInput(rev?.publish_at));
    setExpireAtIst(isoToIstLocalInput(rev?.expire_at));
    setReviewNote(rev?.review_note ?? "");
    setBlocks(Array.isArray(rev?.blocks) ? rev.blocks : []);
    setHistory([]);
    setNotice(null);
  };

  const pushBlocks = (next: CmsBlock[]) => {
    setHistory((h) => [...h.slice(-15), blocks]);
    setBlocks(next);
  };

  const undo = () => {
    if (history.length === 0) return;
    setBlocks(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
  };

  const createPage = async () => {
    setNotice(null);
    const res = await fetch("/api/v1/cms/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        slug: newSlug,
        title: newTitle,
        locale: newLocale,
        blocks: [{ id: makeId(), type: "hero", props: { title: newTitle, subtitle: "", ctaText: "", ctaLink: "", imageUrl: "", imageAlt: "" } }],
      }),
    });
    const json = (await res.json()) as { message?: string; page?: PageRow; revision?: RevRow };
    if (!res.ok) setNotice({ tone: "bad", text: json.message || "Could not create page." });
    else {
      setNewSlug("");
      setNewTitle("");
      setNotice({ tone: "good", text: "Draft page created. Only editors can see it until published." });
      await loadAll();
      if (json.page?.id && json.revision) {
        setSelectedPageId(json.page.id);
        setTitle(json.revision.title);
        setBlocks(json.revision.blocks);
      }
    }
  };

  const runAction = async (
    action: "save_draft" | "submit_review" | "request_changes" | "publish" | "unpublish" | "archive" | "rollback",
    revisionId?: string
  ) => {
    if (!selectedPageId) return;
    setNotice(null);

    if (action === "publish") {
      const starters = findStarterPlaceholders(blocks);
      if (starters.length > 0 && !revisionId) {
        setNotice({ tone: "bad", text: `Replace starter placeholder text before publishing (${starters[0]}).` });
        return;
      }
    }

    const res = await fetch("/api/v1/cms/pages", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        action,
        pageId: selectedPageId,
        revisionId: revisionId ?? latestRev?.id,
        expectedVersion: action === "save_draft" ? latestRev?.version : undefined,
        expectedPageVersion: action === "publish" || action === "rollback" ? selectedPage?.version : undefined,
        title,
        summary: summary || null,
        seoTitle: seoTitle || null,
        seoDescription: seoDescription || null,
        blocks,
        publishAt: istLocalInputToIso(publishAtIst),
        expireAt: istLocalInputToIso(expireAtIst),
        reviewNote: reviewNote || undefined,
      }),
    });
    const json = (await res.json()) as { message?: string; scheduled?: boolean; page?: { publishedRevisionId?: string | null } };
    if (!res.ok) setNotice({ tone: "bad", text: json.message || "Could not complete that step." });
    else {
      const msg =
        action === "save_draft"
          ? "New draft saved safely. The live page was not changed."
          : json.scheduled
            ? "Scheduled for future publishing in IST. The previous live version remains visible until then."
            : "Saved successfully.";
      setNotice({ tone: "good", text: msg });
      await loadAll();
    }
  };

  const updateBlockProps = (idx: number, patch: Record<string, unknown>) => {
    pushBlocks(
      blocks.map((b, i) => (i === idx ? ({ ...b, props: { ...b.props, ...patch } } as CmsBlock) : b))
    );
  };

  const pickMediaFor = (asset: MediaOption) => {
    if (!pickerTarget) return;
    const url = mediaUrl(asset);
    const blk = blocks[pickerTarget.blockIdx];
    if (!blk) return;
    if (blk.type === "gallery" && pickerTarget.galleryIdx !== undefined) {
      const items = [...blk.props.items];
      items[pickerTarget.galleryIdx] = {
        ...items[pickerTarget.galleryIdx],
        imageUrl: url,
        imageAlt: asset.alt_en,
        caption: items[pickerTarget.galleryIdx].caption || asset.caption_en || "",
      };
      updateBlockProps(pickerTarget.blockIdx, { items });
    } else {
      updateBlockProps(pickerTarget.blockIdx, {
        imageUrl: url,
        imageAlt: asset.alt_en,
        ...(blk.type === "image" && asset.caption_en ? { caption: asset.caption_en } : {}),
      });
    }
    setPickerTarget(null);
  };

  const starterHits = findStarterPlaceholders(blocks);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Website Editor"
        description="Build pages with typed sections, save drafts separately from live pages, schedule IST publication, and roll back any version."
      />

      <nav aria-label="Website sections" className="flex flex-wrap gap-2">
        {[
          { label: "Pages", href: "/cms/pages", active: true },
          { label: "Banners & Popups", href: "/cms/campaigns", active: false },
          { label: "Notices, Calendar & Rules", href: "/cms/publications", active: false },
          { label: "Media Library", href: "/cms/media", active: false },
          { label: "Achievements & Faculty", href: "/cms/achievements", active: false },
        ].map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={`inline-flex min-h-[40px] items-center rounded-lg px-4 text-sm font-semibold ${t.active ? "bg-[#183451] text-white" : "border border-slate-200 bg-white text-[#172b40] hover:bg-slate-50"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {overview && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Pages", value: overview.totalPages },
            { label: "Waiting review", value: overview.pendingReview },
            { label: "Scheduled", value: overview.scheduledUpcoming },
            { label: "Expired", value: overview.expiredItems },
            { label: "Missing Hindi", value: overview.missingTranslations },
            { label: "Public images", value: overview.activeMedia },
          ].map((c) => (
            <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-xs text-slate-600">{c.label}</p>
              <p className="mt-1 text-2xl font-bold text-[#183451]">{c.value}</p>
            </div>
          ))}
        </div>
      )}

      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}
      {starterHits.length > 0 && selectedPage && (
        <InlineNotice tone="info">
          Starter placeholder text detected ({starterHits.length}). Replace before publishing live.
        </InlineNotice>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="font-semibold text-[#183451]">Create a new page</h2>
            <label className="block text-xs font-medium text-slate-700">
              Page address (slug)
              <input placeholder="annual-day" value={newSlug} onChange={(e) => setNewSlug(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Page title
              <input placeholder="Annual Day Celebration" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Language
              <select value={newLocale} onChange={(e) => setNewLocale(e.target.value as "en" | "hi")} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
              </select>
            </label>
            <button type="button" onClick={createPage} disabled={!newSlug || !newTitle} className="w-full min-h-[40px] rounded-lg bg-[#183451] text-sm font-semibold text-white disabled:opacity-50">
              Create draft page
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <h2 className="font-semibold text-[#183451]">Existing pages ({pages.length})</h2>
            {loading ? (
              <p className="text-sm text-slate-500">Loading...</p>
            ) : pages.length === 0 ? (
              <p className="text-sm text-slate-500">No custom pages created yet.</p>
            ) : (
              pages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openPage(p.id)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left text-sm ${selectedPageId === p.id ? "border-[#183451] bg-[#f3f6fa]" : "border-slate-200 hover:bg-slate-50"}`}
                >
                  <p className="font-semibold text-[#183451]">/{p.slug} <span className="text-xs font-normal text-slate-500">({p.locale === "hi" ? "हिन्दी" : "EN"})</span></p>
                  <p className="text-xs text-slate-600">{p.published_revision_id ? "Published" : "Draft only"}</p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-8">
          {!selectedPage ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              Select a page on the left or create a new draft page to start editing sections.
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-heading text-xl font-bold text-[#183451]">/{selectedPage.slug} ({selectedPage.locale === "hi" ? "हिन्दी" : "English"})</h2>
                    <p className="text-xs text-slate-500">
                      {latestRev ? `Latest version ${latestRev.revision_no} · ${latestRev.status}` : "No drafts yet"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={undo} disabled={history.length === 0} className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold disabled:opacity-40"><Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo</button>
                    <button type="button" onClick={() => setPreviewMode(previewMode === "desktop" ? "none" : "desktop")} className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold"><Monitor className="h-3.5 w-3.5" aria-hidden="true" /> Desktop</button>
                    <button type="button" onClick={() => setPreviewMode(previewMode === "mobile" ? "none" : "mobile")} className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold"><Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> Mobile</button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-medium sm:col-span-2">
                    Page title
                    <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Search title (optional)
                    <input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Short summary (optional)
                    <input value={summary} onChange={(e) => setSummary(e.target.value)} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                  </label>
                  <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
                    Search description (optional)
                    <input value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Publish from (IST, optional)
                    <input type="datetime-local" value={publishAtIst} onChange={(e) => setPublishAtIst(e.target.value)} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Expire after (IST, optional)
                    <input type="datetime-local" value={expireAtIst} onChange={(e) => setExpireAtIst(e.target.value)} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                  </label>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">Add a section:</p>
                  <div className="flex flex-wrap gap-2">
                    {ALL_BLOCK_TYPES.map((bt) => (
                      <button key={bt.type} type="button" onClick={() => pushBlocks([...blocks, makeDefaultBlock(bt.type)])} className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-[#f3f6fa] px-2.5 text-xs font-semibold text-[#183451] hover:bg-slate-200">
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {bt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  {blocks.map((blk, idx) => (
                    <div key={blk.id} className="rounded-lg border border-slate-200 bg-[#f3f6fa]/60 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase text-[#183451]">{idx + 1}. {ALL_BLOCK_TYPES.find((t) => t.type === blk.type)?.label || blk.type}</span>
                        <div className="flex gap-1">
                          <button type="button" aria-label="Move section up" onClick={() => pushBlocks(moveArrayItem(blocks, idx, -1))} className="rounded border bg-white p-1.5"><ArrowUp className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label="Move section down" onClick={() => pushBlocks(moveArrayItem(blocks, idx, 1))} className="rounded border bg-white p-1.5"><ArrowDown className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label="Duplicate section" onClick={() => pushBlocks([...blocks.slice(0, idx + 1), { ...blk, id: makeId() } as CmsBlock, ...blocks.slice(idx + 1)])} className="rounded border bg-white p-1.5"><Copy className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label="Delete section" onClick={() => pushBlocks(blocks.filter((_, i) => i !== idx))} className="rounded border bg-white p-1.5 text-red-700"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>

                      {blk.type === "hero" && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <label className="text-xs font-medium">Heading<input value={blk.props.title} onChange={(e) => updateBlockProps(idx, { title: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Subtitle<input value={blk.props.subtitle} onChange={(e) => updateBlockProps(idx, { subtitle: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Button text (optional)<input value={blk.props.ctaText} onChange={(e) => updateBlockProps(idx, { ctaText: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Button link<input placeholder="/contact" value={blk.props.ctaLink} onChange={(e) => updateBlockProps(idx, { ctaLink: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Background image URL<input value={blk.props.imageUrl} onChange={(e) => updateBlockProps(idx, { imageUrl: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Image description (alt text)<input value={blk.props.imageAlt} onChange={(e) => updateBlockProps(idx, { imageAlt: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <button type="button" onClick={() => setPickerTarget({ blockIdx: idx })} className="inline-flex w-fit items-center gap-1.5 rounded border bg-white px-3 py-1.5 text-xs font-semibold text-[#183451]"><ImageIcon className="h-3.5 w-3.5" /> Pick from media library</button>
                        </div>
                      )}

                      {blk.type === "content" && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <label className="text-xs font-medium">Section heading<input value={blk.props.heading} onChange={(e) => updateBlockProps(idx, { heading: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Photo side<select value={blk.props.imagePosition} onChange={(e) => updateBlockProps(idx, { imagePosition: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm"><option value="right">Right</option><option value="left">Left</option></select></label>
                          <label className="text-xs font-medium sm:col-span-2">Body text<textarea rows={3} value={blk.props.body} onChange={(e) => updateBlockProps(idx, { body: e.target.value })} className="mt-1 w-full rounded border bg-white p-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Image URL (optional)<input value={blk.props.imageUrl} onChange={(e) => updateBlockProps(idx, { imageUrl: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Image description<input value={blk.props.imageAlt} onChange={(e) => updateBlockProps(idx, { imageAlt: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <button type="button" onClick={() => setPickerTarget({ blockIdx: idx })} className="inline-flex w-fit items-center gap-1.5 rounded border bg-white px-3 py-1.5 text-xs font-semibold text-[#183451]"><ImageIcon className="h-3.5 w-3.5" /> Pick from media library</button>
                        </div>
                      )}

                      {blk.type === "cta" && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <label className="text-xs font-medium">Heading<input value={blk.props.title} onChange={(e) => updateBlockProps(idx, { title: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Short message<input value={blk.props.body} onChange={(e) => updateBlockProps(idx, { body: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Button text<input value={blk.props.buttonText} onChange={(e) => updateBlockProps(idx, { buttonText: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Button link<input placeholder="/contact" value={blk.props.buttonLink} onChange={(e) => updateBlockProps(idx, { buttonLink: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                        </div>
                      )}

                      {blk.type === "image" && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <label className="text-xs font-medium">Image URL<input value={blk.props.imageUrl} onChange={(e) => updateBlockProps(idx, { imageUrl: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium">Description (alt text)<input value={blk.props.imageAlt} onChange={(e) => updateBlockProps(idx, { imageAlt: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <label className="text-xs font-medium sm:col-span-2">Caption (optional)<input value={blk.props.caption} onChange={(e) => updateBlockProps(idx, { caption: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          <button type="button" onClick={() => setPickerTarget({ blockIdx: idx })} className="inline-flex w-fit items-center gap-1.5 rounded border bg-white px-3 py-1.5 text-xs font-semibold text-[#183451]"><ImageIcon className="h-3.5 w-3.5" /> Pick from media library</button>
                        </div>
                      )}

                      {blk.type === "features" && (
                        <div className="space-y-2">
                          <label className="block text-xs font-medium">Section heading<input value={blk.props.heading} onChange={(e) => updateBlockProps(idx, { heading: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          {blk.props.items.map((it, ii) => (
                            <div key={ii} className="grid grid-cols-1 gap-2 rounded border bg-white p-2.5 sm:grid-cols-[1fr_1fr_auto]">
                              <input aria-label={`Highlight ${ii + 1} title`} placeholder="Title" value={it.title} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], title: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] rounded border px-2 text-sm" />
                              <input aria-label={`Highlight ${ii + 1} description`} placeholder="Description" value={it.description} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], description: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] rounded border px-2 text-sm" />
                              <div className="flex gap-1">
                                <button type="button" aria-label="Move item up" onClick={() => updateBlockProps(idx, { items: moveArrayItem(blk.props.items, ii, -1) })} className="rounded border px-2 text-xs">↑</button>
                                <button type="button" aria-label="Move item down" onClick={() => updateBlockProps(idx, { items: moveArrayItem(blk.props.items, ii, 1) })} className="rounded border px-2 text-xs">↓</button>
                                <button type="button" aria-label="Remove item" onClick={() => updateBlockProps(idx, { items: blk.props.items.filter((_, k) => k !== ii) })} className="rounded border px-2 text-xs text-red-700">×</button>
                              </div>
                            </div>
                          ))}
                          <button type="button" onClick={() => updateBlockProps(idx, { items: [...blk.props.items, { title: "", description: "" }] })} className="text-xs font-semibold text-[#183451] underline">+ Add highlight</button>
                        </div>
                      )}

                      {blk.type === "gallery" && (
                        <div className="space-y-2">
                          <label className="block text-xs font-medium">Gallery heading<input value={blk.props.heading} onChange={(e) => updateBlockProps(idx, { heading: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          {blk.props.items.map((it, ii) => (
                            <div key={ii} className="space-y-2 rounded border bg-white p-2.5">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <input aria-label={`Photo ${ii + 1} URL`} placeholder="Image URL" value={it.imageUrl} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], imageUrl: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] rounded border px-2 text-sm" />
                                <input aria-label={`Photo ${ii + 1} description`} placeholder="Description (alt text)" value={it.imageAlt} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], imageAlt: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] rounded border px-2 text-sm" />
                                <input aria-label={`Photo ${ii + 1} caption`} placeholder="Caption (optional)" value={it.caption} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], caption: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] rounded border px-2 text-sm" />
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <button type="button" onClick={() => setPickerTarget({ blockIdx: idx, galleryIdx: ii })} className="rounded border px-2.5 py-1 text-xs font-semibold text-[#183451]">Pick photo</button>
                                <button type="button" aria-label="Move photo up" onClick={() => updateBlockProps(idx, { items: moveArrayItem(blk.props.items, ii, -1) })} className="rounded border px-2 text-xs">↑</button>
                                <button type="button" aria-label="Move photo down" onClick={() => updateBlockProps(idx, { items: moveArrayItem(blk.props.items, ii, 1) })} className="rounded border px-2 text-xs">↓</button>
                                <button type="button" aria-label="Remove photo" onClick={() => updateBlockProps(idx, { items: blk.props.items.filter((_, k) => k !== ii) })} className="rounded border px-2 text-xs text-red-700">Remove</button>
                              </div>
                            </div>
                          ))}
                          <button type="button" onClick={() => updateBlockProps(idx, { items: [...blk.props.items, { imageUrl: "/images/campus-hero-768.webp", imageAlt: "School photo", caption: "" }] })} className="text-xs font-semibold text-[#183451] underline">+ Add gallery photo</button>
                        </div>
                      )}

                      {blk.type === "faq" && (
                        <div className="space-y-2">
                          <label className="block text-xs font-medium">Section heading<input value={blk.props.heading} onChange={(e) => updateBlockProps(idx, { heading: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          {blk.props.items.map((it, ii) => (
                            <div key={ii} className="space-y-1.5 rounded border bg-white p-2.5">
                              <input aria-label={`Question ${ii + 1}`} placeholder="Question" value={it.question} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], question: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] w-full rounded border px-2 text-sm" />
                              <textarea aria-label={`Answer ${ii + 1}`} rows={2} placeholder="Approved answer" value={it.answer} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], answer: e.target.value }; updateBlockProps(idx, { items }); }} className="w-full rounded border p-2 text-sm" />
                              <div className="flex gap-1">
                                <button type="button" onClick={() => updateBlockProps(idx, { items: moveArrayItem(blk.props.items, ii, -1) })} className="rounded border px-2 text-xs">↑</button>
                                <button type="button" onClick={() => updateBlockProps(idx, { items: moveArrayItem(blk.props.items, ii, 1) })} className="rounded border px-2 text-xs">↓</button>
                                <button type="button" onClick={() => updateBlockProps(idx, { items: blk.props.items.filter((_, k) => k !== ii) })} className="rounded border px-2 text-xs text-red-700">Remove</button>
                              </div>
                            </div>
                          ))}
                          <button type="button" onClick={() => updateBlockProps(idx, { items: [...blk.props.items, { question: "", answer: "" }] })} className="text-xs font-semibold text-[#183451] underline">+ Add question</button>
                        </div>
                      )}

                      {blk.type === "document" && (
                        <div className="space-y-2">
                          <label className="block text-xs font-medium">Section heading<input value={blk.props.heading} onChange={(e) => updateBlockProps(idx, { heading: e.target.value })} className="mt-1 min-h-[38px] w-full rounded border bg-white px-2.5 text-sm" /></label>
                          {blk.props.items.map((it, ii) => (
                            <div key={ii} className="grid grid-cols-1 gap-2 rounded border bg-white p-2.5 sm:grid-cols-[1fr_1fr_120px_auto]">
                              <input aria-label={`Document ${ii + 1} title`} placeholder="Title" value={it.title} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], title: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] rounded border px-2 text-sm" />
                              <input aria-label={`Document ${ii + 1} link`} placeholder="/disclosures or https://..." value={it.url} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], url: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] rounded border px-2 text-sm" />
                              <input aria-label={`Document ${ii + 1} info`} placeholder="PDF · 120 KB" value={it.meta} onChange={(e) => { const items = [...blk.props.items]; items[ii] = { ...items[ii], meta: e.target.value }; updateBlockProps(idx, { items }); }} className="min-h-[36px] rounded border px-2 text-sm" />
                              <button type="button" onClick={() => updateBlockProps(idx, { items: blk.props.items.filter((_, k) => k !== ii) })} className="rounded border px-2 text-xs text-red-700">×</button>
                            </div>
                          ))}
                          <button type="button" onClick={() => updateBlockProps(idx, { items: [...blk.props.items, { title: "", url: "/disclosures", meta: "" }] })} className="text-xs font-semibold text-[#183451] underline">+ Add document link</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <label className="block text-xs font-medium text-slate-700">
                  Review note (optional)
                  <input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Notes for reviewer or revision history" className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                </label>

                <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => runAction("save_draft")} className="min-h-[42px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white">Save draft</button>
                  <button type="button" onClick={() => runAction("submit_review")} className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-sm font-semibold text-[#183451]">Send for review</button>
                  <button type="button" onClick={() => runAction("request_changes")} className="min-h-[42px] rounded-lg border border-amber-300 bg-amber-50 px-4 text-sm font-semibold text-amber-900">Request edits</button>
                  <button type="button" onClick={() => runAction("publish")} className="min-h-[42px] rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white">Publish live</button>
                  <button type="button" onClick={() => runAction("unpublish")} className="min-h-[42px] rounded-lg border border-red-300 px-4 text-sm font-semibold text-red-700">Unpublish</button>
                </div>
              </div>

              {previewMode !== "none" && (
                <div className="rounded-xl border border-slate-300 bg-white p-4">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600"><Eye className="h-4 w-4" aria-hidden="true" /> Live {previewMode} preview (exact public renderer)</p>
                  <div className={previewMode === "mobile" ? "mx-auto max-w-[390px] overflow-hidden rounded-xl border border-slate-300" : "overflow-hidden rounded-xl border border-slate-200"}>
                    <CmsBlockRenderer blocks={blocks} />
                  </div>
                </div>
              )}

              {pageRevs.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="mb-2 font-semibold text-[#183451]">Version history &amp; rollback</h3>
                  <ul className="divide-y divide-slate-100 text-sm">
                    {pageRevs.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div>
                          <p>
                            Version {r.revision_no} · <strong>{r.title}</strong> · <span className="capitalize">{r.status}</span>
                            {selectedPage.published_revision_id === r.id ? " (Live)" : ""}
                          </p>
                          {(r.publish_at || r.expire_at || r.review_note) && (
                            <p className="text-xs text-slate-500">
                              {r.publish_at ? `From ${formatIstDisplay(r.publish_at)} ` : ""}
                              {r.expire_at ? `Until ${formatIstDisplay(r.expire_at)} ` : ""}
                              {r.review_note ? `· ${r.review_note}` : ""}
                            </p>
                          )}
                        </div>
                        {selectedPage.published_revision_id !== r.id && (
                          <button type="button" onClick={() => runAction("rollback", r.id)} className="rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-[#183451]">
                            Restore this version
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {pickerTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center bg-[#183451]/60 p-4" onClick={() => setPickerTarget(null)}>
          <div className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-xl border bg-white p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-lg font-bold text-[#183451]">Choose an approved image</h3>
              <button type="button" onClick={() => setPickerTarget(null)} className="rounded border px-3 py-1 text-sm">Close</button>
            </div>
            {mediaOptions.length === 0 ? (
              <p className="text-sm text-slate-600">No approved public images in the Media Library yet. Upload and approve one first on the Media Library page.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {mediaOptions.map((m) => (
                  <button key={m.id} type="button" onClick={() => pickMediaFor(m)} className="overflow-hidden rounded-lg border border-slate-200 text-left hover:border-[#183451]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mediaUrl(m)} alt={m.alt_en} className="aspect-[4/3] w-full object-cover" />
                    <p className="truncate p-2 text-xs font-medium">{m.alt_en}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
