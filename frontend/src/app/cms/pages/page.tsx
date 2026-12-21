"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUp, ArrowDown, Copy, Trash2, Plus, Undo2, Eye, Smartphone, Monitor } from "lucide-react";
import { CmsBlockRenderer } from "@/components/cms/CmsBlockRenderer";
import type { CmsBlock } from "@/lib/cms/blocks";
import { PageHeader, InlineNotice } from "@/components/office/OfficePrimitives";

interface PageRow {
  id: string;
  slug: string;
  locale: "en" | "hi";
  seo_title: string | null;
  seo_description: string | null;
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

interface CmsOverview {
  totalPages: number;
  pendingReview: number;
  scheduledUpcoming: number;
  expiredItems: number;
  missingTranslations: number;
  activeMedia: number;
}

function makeDefaultBlock(type: CmsBlock["type"]): CmsBlock {
  const id = `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (type === "hero") return { id, type, props: { title: "Heading", subtitle: "Short introduction", ctaText: "Learn more", ctaLink: "/contact", imageUrl: "", imageAlt: "" } };
  if (type === "features") return { id, type, props: { heading: "Key Highlights", items: [{ title: "Highlight", description: "Short description" }] } };
  if (type === "content") return { id, type, props: { heading: "Section heading", body: "Write school-approved copy here.", imageUrl: "", imageAlt: "", imagePosition: "right" } };
  if (type === "cta") return { id, type, props: { title: "Need more details?", body: "Contact the school office.", buttonText: "Contact Office", buttonLink: "/contact" } };
  if (type === "image") return { id, type, props: { imageUrl: "/images/campus-front-768.webp", imageAlt: "SKP Sainik Public School campus", caption: "" } };
  if (type === "gallery") return { id, type, props: { heading: "Gallery", items: [{ imageUrl: "/images/campus-hero-768.webp", imageAlt: "Campus building", caption: "" }] } };
  if (type === "faq") return { id, type, props: { heading: "Frequently asked questions", items: [{ question: "Question?", answer: "Approved answer." }] } };
  return { id, type, props: { heading: "Documents", items: [{ title: "Document title", url: "/disclosures", meta: "" }] } };
}

export default function CmsPagesEditor() {
  const [overview, setOverview] = useState<CmsOverview | null>(null);
  const [pages, setPages] = useState<PageRow[]>([]);
  const [revisions, setRevisions] = useState<RevRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: "good" | "bad" | "info"; text: string } | null>(null);

  const [selectedPageId, setSelectedPageId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<CmsBlock[]>([]);
  const [history, setHistory] = useState<CmsBlock[][]>([]);
  const [previewMode, setPreviewMode] = useState<"none" | "desktop" | "mobile">("none");

  const [newSlug, setNewSlug] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newLocale, setNewLocale] = useState<"en" | "hi">("en");

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ovR, pgR] = await Promise.all([
        fetch("/api/v1/cms/overview", { credentials: "same-origin" }),
        fetch("/api/v1/cms/pages", { credentials: "same-origin" }),
      ]);
      if (ovR.ok) {
        const j = await (ovR.json() as Promise<any>);
        setOverview(j.counts);
      }
      if (pgR.ok) {
        const j = await (pgR.json() as Promise<any>);
        setPages(j.pages ?? []);
        setRevisions(j.revisions ?? []);
      } else {
        setNotice({ tone: "bad", text: "You do not have permission to edit website pages right now." });
      }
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
    setSelectedPageId(pageId);
    const rev = revisions.find((r) => r.page_id === pageId);
    setTitle(rev?.title ?? "");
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
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setBlocks(prev);
  };

  const createPage = async () => {
    setNotice(null);
    const res = await fetch("/api/v1/cms/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ slug: newSlug, title: newTitle, locale: newLocale, blocks: [makeDefaultBlock("hero")] }),
    });
    const json = await (res.json() as Promise<any>);
    if (!res.ok) setNotice({ tone: "bad", text: json.message || "Could not create page." });
    else {
      setNewSlug("");
      setNewTitle("");
      setNotice({ tone: "good", text: "Draft page created. Only editors can see it until published." });
      await loadAll();
      if (json.page?.id) setSelectedPageId(json.page.id);
    }
  };

  const runAction = async (action: "save_draft" | "submit_review" | "request_changes" | "publish" | "unpublish" | "archive" | "rollback", revisionId?: string) => {
    if (!selectedPageId) return;
    setNotice(null);
    const res = await fetch("/api/v1/cms/pages", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        action,
        pageId: selectedPageId,
        revisionId: revisionId ?? latestRev?.id,
        expectedVersion: action === "save_draft" ? latestRev?.version : undefined,
        title,
        blocks,
      }),
    });
    const json = await (res.json() as Promise<any>);
    if (!res.ok) setNotice({ tone: "bad", text: json.message || "Action failed." });
    else {
      setNotice({ tone: "good", text: action === "save_draft" ? "New draft saved without altering the live page." : `Action completed (${action.replace("_", " ")}).` });
      await loadAll();
    }
  };

  const updateBlockField = (index: number, patch: Record<string, unknown>) => {
    const next = blocks.map((b, i) => (i === index ? ({ ...b, props: { ...b.props, ...patch } } as CmsBlock) : b));
    pushBlocks(next);
  };

  const moveBlock = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    pushBlocks(next);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Website Editor"
        description="Edit pages safely as drafts, preview desktop and mobile views, and publish only approved revisions."
      />

      <nav aria-label="Website sections" className="flex flex-wrap gap-2">
        {[
          { label: "Pages", href: "/cms/pages", active: true },
          { label: "Banners & Popups", href: "/cms/campaigns", active: false },
          { label: "Notices, Rules & Disclosures", href: "/cms/publications", active: false },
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="font-semibold text-[#183451]">Create a new page</h2>
            <input placeholder="Page address (e.g. annual-day)" value={newSlug} onChange={(e) => setNewSlug(e.target.value)} className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
            <input placeholder="Page title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
            <select value={newLocale} onChange={(e) => setNewLocale(e.target.value as "en" | "hi")} className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </select>
            <button type="button" onClick={createPage} disabled={!newSlug || !newTitle} className="w-full min-h-[40px] rounded-lg bg-[#183451] text-sm font-semibold text-white disabled:opacity-50">
              Create draft page
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <h2 className="font-semibold text-[#183451]">Existing pages</h2>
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
                  <p className="font-semibold text-[#183451]">/{p.slug} <span className="text-xs font-normal text-slate-500">({p.locale})</span></p>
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
                    <h2 className="font-heading text-xl font-bold text-[#183451]">/{selectedPage.slug}</h2>
                    <p className="text-xs text-slate-500">
                      {latestRev ? `Latest draft version ${latestRev.revision_no} · ${latestRev.status}` : "No drafts yet"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={undo} disabled={history.length === 0} className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold disabled:opacity-40"><Undo2 className="h-3.5 w-3.5" /> Undo</button>
                    <button type="button" onClick={() => setPreviewMode(previewMode === "desktop" ? "none" : "desktop")} className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold"><Monitor className="h-3.5 w-3.5" /> Desktop</button>
                    <button type="button" onClick={() => setPreviewMode(previewMode === "mobile" ? "none" : "mobile")} className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold"><Smartphone className="h-3.5 w-3.5" /> Mobile</button>
                  </div>
                </div>

                <label className="block text-sm font-medium">
                  Page title
                  <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" />
                </label>

                <div className="flex flex-wrap gap-2">
                  {(["hero", "content", "features", "cta", "image", "faq", "document"] as CmsBlock["type"][]).map((bt) => (
                    <button key={bt} type="button" onClick={() => pushBlocks([...blocks, makeDefaultBlock(bt)])} className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-[#f3f6fa] px-2.5 text-xs font-semibold capitalize text-[#183451]">
                      <Plus className="h-3.5 w-3.5" /> {bt}
                    </button>
                  ))}
                </div>

                <div className="space-y-3">
                  {blocks.map((blk, idx) => (
                    <div key={blk.id} className="rounded-lg border border-slate-200 bg-[#f3f6fa]/50 p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase text-[#183451]">{idx + 1}. {blk.type}</span>
                        <div className="flex gap-1">
                          <button type="button" aria-label="Move section up" onClick={() => moveBlock(idx, -1)} className="rounded border bg-white p-1"><ArrowUp className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label="Move section down" onClick={() => moveBlock(idx, 1)} className="rounded border bg-white p-1"><ArrowDown className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label="Duplicate section" onClick={() => pushBlocks([...blocks.slice(0, idx + 1), { ...blk, id: `blk-${Date.now()}` } as CmsBlock, ...blocks.slice(idx + 1)])} className="rounded border bg-white p-1"><Copy className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label="Delete section" onClick={() => pushBlocks(blocks.filter((_, i) => i !== idx))} className="rounded border bg-white p-1 text-red-700"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                      {(blk.type === "hero" || blk.type === "content" || blk.type === "cta") && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {"title" in blk.props && (
                            <input placeholder="Heading" value={blk.props.title} onChange={(e) => updateBlockField(idx, { title: e.target.value })} className="min-h-[38px] rounded border bg-white px-2.5 text-sm" />
                          )}
                          {"heading" in blk.props && (
                            <input placeholder="Heading" value={blk.props.heading ?? ""} onChange={(e) => updateBlockField(idx, { heading: e.target.value })} className="min-h-[38px] rounded border bg-white px-2.5 text-sm" />
                          )}
                          {"subtitle" in blk.props && (
                            <input placeholder="Subtitle" value={blk.props.subtitle} onChange={(e) => updateBlockField(idx, { subtitle: e.target.value })} className="min-h-[38px] rounded border bg-white px-2.5 text-sm" />
                          )}
                          {"buttonText" in blk.props && (
                            <>
                              <input placeholder="Button text" value={blk.props.buttonText} onChange={(e) => updateBlockField(idx, { buttonText: e.target.value })} className="min-h-[38px] rounded border bg-white px-2.5 text-sm" />
                              <input placeholder="Button link (/contact)" value={blk.props.buttonLink} onChange={(e) => updateBlockField(idx, { buttonLink: e.target.value })} className="min-h-[38px] rounded border bg-white px-2.5 text-sm" />
                            </>
                          )}
                          {"body" in blk.props && (
                            <textarea rows={2} placeholder="Body text" value={blk.props.body} onChange={(e) => updateBlockField(idx, { body: e.target.value })} className="sm:col-span-2 rounded border bg-white p-2.5 text-sm" />
                          )}
                        </div>
                      )}
                      {blk.type === "image" && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input placeholder="Image URL" value={blk.props.imageUrl} onChange={(e) => updateBlockField(idx, { imageUrl: e.target.value })} className="min-h-[38px] rounded border bg-white px-2.5 text-sm" />
                          <input placeholder="Describe image (alt text)" value={blk.props.imageAlt} onChange={(e) => updateBlockField(idx, { imageAlt: e.target.value })} className="min-h-[38px] rounded border bg-white px-2.5 text-sm" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>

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
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600"><Eye className="h-4 w-4" /> Live {previewMode} preview (uses exact public renderer)</p>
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
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span>Version {r.revision_no} · {r.title} · <strong className="capitalize">{r.status}</strong>{selectedPage.published_revision_id === r.id ? " (Live)" : ""}</span>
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
    </div>
  );
}
