"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { PageHeader, InlineNotice } from "@/components/office/OfficePrimitives";
import { isoToIstLocalInput, istLocalInputToIso } from "@/lib/cms/ist";

interface FieldDef {
  name: string;
  label: string;
  type?: "text" | "textarea" | "select" | "checkbox" | "date" | "datetime-local" | "number";
  options?: Array<{ value: string; label: string }>;
  required?: boolean;
}

export function CmsEntityPanel({
  entity,
  title,
  description,
  fields,
  activePath,
}: {
  entity: "notices" | "calendar" | "campaigns" | "publications" | "achievements" | "faculty" | "media";
  title: string;
  description: string;
  fields: FieldDef[];
  activePath: string;
}) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVersion, setEditingVersion] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const load = async () => {
    const res = await fetch(`/api/v1/cms/manage?entity=${entity}`, { credentials: "same-origin" });
    if (res.ok) {
      const j = (await res.json()) as { items?: Array<Record<string, unknown>> };
      setItems(j.items ?? []);
    } else {
      setNotice({ tone: "bad", text: "You do not have access to manage this section." });
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity]);

  const buildPayload = () => {
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      const v = values[f.name];
      if (f.type === "datetime-local") {
        out[f.name] = istLocalInputToIso(typeof v === "string" ? v : "");
      } else if (f.type === "checkbox") {
        out[f.name] = Boolean(v);
      } else if (f.type === "select") {
        out[f.name] = v !== undefined && v !== "" ? v : (f.options?.[0]?.value ?? "");
      } else if (v !== undefined) {
        out[f.name] = v;
      }
    }
    return out;
  };

  const resetForm = () => {
    setValues({});
    setEditingId(null);
    setEditingVersion(null);
  };

  const startEdit = (row: Record<string, unknown>) => {
    const next: Record<string, string | boolean> = {};
    for (const f of fields) {
      const raw = row[f.name];
      if (f.type === "checkbox") next[f.name] = Boolean(raw);
      else if (f.type === "datetime-local") next[f.name] = isoToIstLocalInput(typeof raw === "string" ? raw : null);
      else next[f.name] = raw === null || raw === undefined ? "" : String(raw);
    }
    setValues(next);
    setEditingId(String(row.id));
    setEditingVersion(typeof row.version === "number" ? row.version : null);
    setNotice(null);
  };

  const submit = async (e: FormEvent, status?: "draft" | "published") => {
    e.preventDefault();
    setNotice(null);
    const payload = buildPayload();
    if (editingId) {
      const res = await fetch("/api/v1/cms/manage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          entity,
          id: editingId,
          ...(editingVersion !== null ? { expected_version: editingVersion } : {}),
          ...(status ? { status } : {}),
          ...payload,
        }),
      });
      const j = (await res.json()) as { message?: string };
      if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not update item." });
      else {
        resetForm();
        setNotice({ tone: "good", text: "Changes saved." });
        load();
      }
      return;
    }

    const res = await fetch("/api/v1/cms/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ entity, status: status ?? "draft", ...payload }),
    });
    const j = (await res.json()) as { message?: string };
    if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not save item." });
    else {
      resetForm();
      setNotice({ tone: "good", text: status === "published" ? "Published to the website." : "Saved as draft." });
      load();
    }
  };

  const setStatus = async (row: Record<string, unknown>, status: string) => {
    setNotice(null);
    const res = await fetch("/api/v1/cms/manage", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        entity,
        id: String(row.id),
        status,
        ...(typeof row.version === "number" ? { expected_version: row.version } : {}),
      }),
    });
    const j = (await res.json()) as { message?: string };
    if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not update status." });
    else load();
  };

  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      <nav aria-label="Website sections" className="flex flex-wrap gap-2">
        {[
          { label: "Pages", href: "/cms/pages" },
          { label: "Banners & Popups", href: "/cms/campaigns" },
          { label: "Notices, Calendar & Rules", href: "/cms/publications" },
          { label: "Media Library", href: "/cms/media" },
          { label: "Achievements & Faculty", href: "/cms/achievements" },
        ].map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={`inline-flex min-h-[40px] items-center rounded-lg px-4 text-sm font-semibold ${activePath === t.href ? "bg-[#183451] text-white" : "border border-slate-200 bg-white text-[#172b40]"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}

      <form onSubmit={(e) => submit(e, editingId ? undefined : "draft")} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        {editingId && (
          <div className="flex items-center justify-between rounded-lg bg-[#f3f6fa] px-3 py-2 text-xs font-semibold text-[#183451]">
            <span>Editing existing entry</span>
            <button type="button" onClick={resetForm} className="underline">Cancel edit</button>
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {fields.map((f) =>
            f.type === "checkbox" ? (
              <label key={f.name} className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
                <input
                  type="checkbox"
                  checked={Boolean(values[f.name])}
                  onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.checked }))}
                />
                {f.label}
              </label>
            ) : f.type === "select" ? (
              <label key={f.name} className="block text-sm font-medium">
                {f.label}
                <select
                  value={String(values[f.name] ?? f.options?.[0]?.value ?? "")}
                  onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3"
                >
                  {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            ) : f.type === "textarea" ? (
              <label key={f.name} className="block text-sm font-medium sm:col-span-2">
                {f.label}
                <textarea
                  rows={3}
                  required={f.required}
                  value={String(values[f.name] ?? "")}
                  onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-3"
                />
              </label>
            ) : (
              <label key={f.name} className="block text-sm font-medium">
                {f.label}
                <input
                  type={f.type || "text"}
                  required={f.required}
                  value={String(values[f.name] ?? "")}
                  onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3"
                />
              </label>
            )
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="submit" className="min-h-[42px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
            {editingId ? "Save changes" : "Save draft"}
          </button>
          <button type="button" onClick={(e) => submit(e, "published")} className="min-h-[42px] rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white">
            {editingId ? "Save & publish" : "Save & publish"}
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 font-semibold text-[#183451]">Saved items ({items.length})</h2>
        {items.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing saved yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {items.map((row) => (
              <li key={String(row.id)} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold text-[#172b40]">{String(row.title ?? row.display_name ?? row.alt_en ?? row.object_key)}</p>
                  <p className="text-xs capitalize text-slate-500">
                    {String(row.status ?? "")}
                    {row.locale ? ` · ${row.locale === "hi" ? "हिन्दी" : "EN"}` : ""}
                    {row.starts_on ? ` · ${String(row.starts_on)}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => startEdit(row)} className="rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-[#183451]">Edit</button>
                  {row.status !== "published" && row.status !== "active" && (
                    <button type="button" onClick={() => setStatus(row, "published")} className="rounded border border-emerald-600 px-3 py-1 text-xs font-semibold text-emerald-700">Publish</button>
                  )}
                  <button type="button" onClick={() => setStatus(row, "archived")} className="rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700">Archive</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
