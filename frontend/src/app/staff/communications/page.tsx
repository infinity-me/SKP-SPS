"use client";

import { useCallback, useEffect, useState } from "react";
import OfficeShell from "@/components/office/OfficeShell";
import {
  Mail, Send, CheckCircle2, AlertCircle, Inbox, Headset, ClipboardCopy, Printer,
  AlertTriangle, FileText, Settings,
} from "lucide-react";

type TabId = "inbox" | "compose" | "approvals" | "handoffs" | "manual" | "failed" | "templates" | "settings";
const INPUT = "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

export default function CommunicationsDeskPage() {
  const [tab, setTab] = useState<TabId>("inbox");
  const [data, setData] = useState<{
    policy?: { envEnabled: boolean; dbEnabled: boolean; strictOffline: boolean; masterOpen: boolean; smtpAllowed: boolean; whatsappAllowed: boolean; quietHoursStart: string; quietHoursEnd: string };
    capabilities?: { canAuthor: boolean; canApprove: boolean; canReadDelivery: boolean; canHandleHandoffs: boolean };
    metrics?: { inAppTotal: number; inAppRead: number; manualPending: number; failedOrDeadLetter: number; pendingHandoffs: number };
    broadcasts?: Array<{ id: string; title_en: string; body_en: string; title_hi?: string | null; body_hi?: string | null; category: string; audience_kind: string; status: string; audience_eligible_count: number; audience_excluded_count: number; created_at: string }>;
    templates?: Array<{ id: string; template_key: string; version_no: number; locale: string; channel: string; subject_template?: string | null; text_template: string; status: string }>;
    manualQueue?: Array<{ id: string; channel: string; category: string; template_key: string; last_error: string | null; created_at: string }>;
    failedQueue?: Array<{ id: string; channel: string; status: string; attempts: number; max_attempts: number; last_error: string | null }>;
    handoffs?: Array<{ id: string; handoff_ref: string; department: string; topic: string; contact_name: string | null; contact_phone_masked: string | null; summary: string; status: string; automation_paused: boolean }>;
    sections?: Array<{ id: string; name: string; classes?: { name?: string } }>;
  } | null>(null);
  const [inbox, setInbox] = useState<{ unreadCount: number; items: Array<{ id: string; title: string; body: string; category: string; readAt: string | null; createdAt: string }> }>({ unreadCount: 0, items: [] });

  const [form, setForm] = useState({ titleEn: "", bodyEn: "", titleHi: "", bodyHi: "", category: "service", audienceKind: "school_all", targetSectionId: "", targetRoleCode: "teacher", channels: ["in_app", "email"] as string[], scheduledFor: "" });
  const [tplForm, setTplForm] = useState({ templateKey: "notice.general", locale: "en", channel: "email", subjectTemplate: "", textTemplate: "", allowedVariables: "reference" });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [cR, iR] = await Promise.all([
      fetch("/api/v1/communications", { credentials: "same-origin", cache: "no-store" }),
      fetch("/api/v1/me/inbox", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const c = (await cR.json().catch(() => null)) as typeof data & { success?: boolean; message?: string };
    const i = (await iR.json().catch(() => null)) as { success?: boolean; unreadCount?: number; items?: typeof inbox.items } | null;
    if (!cR.ok || !c?.success) {
      setError(c?.message || "Unable to open the communications desk.");
      return;
    }
    setData(c);
    if (i?.success) setInbox({ unreadCount: i.unreadCount ?? 0, items: i.items ?? [] });
    if (c.sections?.[0]?.id) setForm((p) => ({ ...p, targetSectionId: p.targetSectionId || c.sections![0].id }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sendComms = async (payload: Record<string, unknown>, okText: string) => {
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/communications", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Action failed.");
      return;
    }
    setMsg(okText);
    await load();
  };

  const handoffAct = async (payload: Record<string, unknown>, okText: string) => {
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/bot/handoffs", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Could not update request.");
      return;
    }
    setMsg(okText);
    await load();
  };

  const readAllInbox = async () => {
    await fetch("/api/v1/me/inbox", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mark_all_read" }) });
    await load();
  };

  const copyManual = async (outboxId: string, text: string, locale: "en" | "hi") => {
    try { await navigator.clipboard.writeText(text); } catch {}
    await sendComms({ action: "log_manual_action", outboxId, manualAction: "copied", locale, note: "Copied for manual office sharing (not provider-delivered)." }, "Copied text recorded in manual log. External status remains Manual delivery required.");
  };

  const tabs: Array<{ id: TabId; label: string; icon: typeof Inbox }> = [
    { id: "inbox", label: `Inbox (${inbox.unreadCount})`, icon: Inbox },
    { id: "compose", label: "Write Notice", icon: Send },
    { id: "approvals", label: "Awaiting Approval", icon: CheckCircle2 },
    { id: "handoffs", label: `Office Requests (${data?.metrics?.pendingHandoffs ?? 0})`, icon: Headset },
    { id: "manual", label: `Manual Delivery (${data?.metrics?.manualPending ?? 0})`, icon: ClipboardCopy },
    { id: "failed", label: `Failed (${data?.metrics?.failedOrDeadLetter ?? 0})`, icon: AlertTriangle },
    { id: "templates", label: "Templates", icon: FileText },
    { id: "settings", label: "Delivery Settings", icon: Settings },
  ];

  const readRate = data?.metrics?.inAppTotal ? `${Math.round((data.metrics.inAppRead / data.metrics.inAppTotal) * 100)}% (${data.metrics.inAppRead}/${data.metrics.inAppTotal})` : "No messages yet";

  return (
    <OfficeShell>
      <div className="space-y-6 pb-12">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2">
              <Mail size={22} aria-hidden="true" /> Communications Desk
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Manage school notices, approvals, office follow-up requests, bilingual templates, and manual delivery while external channels are off for testing.
            </p>
          </div>
          {!data?.policy?.masterOpen && (
            <span className="px-3 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold">
              External email &amp; WhatsApp: Off for testing
            </span>
          )}
        </div>

        {/* Honest Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-[11px] font-bold uppercase text-slate-500">In-App Read Rate</p>
            <p className="text-lg font-black text-[#183451] mt-1">{readRate}</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-[11px] font-bold uppercase text-slate-500">Manual Delivery Queue</p>
            <p className="text-lg font-black text-amber-700 mt-1">{data?.metrics?.manualPending ?? 0}</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-[11px] font-bold uppercase text-slate-500">Failed / Review</p>
            <p className="text-lg font-black text-red-700 mt-1">{data?.metrics?.failedOrDeadLetter ?? 0}</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-[11px] font-bold uppercase text-slate-500">Open Office Requests</p>
            <p className="text-lg font-black text-[#183451] mt-1">{data?.metrics?.pendingHandoffs ?? 0}</p>
          </div>
        </div>

        <nav aria-label="Communications tabs" className="flex gap-1.5 overflow-x-auto pb-1">
          {tabs.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${tab === item.id ? "bg-[#183451] text-white border-[#183451]" : "bg-white text-[#183451] border-slate-200 hover:bg-slate-50"}`}
              >
                <Icon size={14} aria-hidden="true" /> {item.label}
              </button>
            );
          })}
        </nav>

        {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
        {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

        {tab === "inbox" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <div className="flex justify-between items-center gap-2">
              <h2 className="font-bold text-[#183451]">My Inbox</h2>
              {inbox.unreadCount > 0 && <button type="button" onClick={readAllInbox} className="text-xs font-bold text-[#183451] underline">Mark accessible unread as read</button>}
            </div>
            {inbox.items.length === 0 ? <p className="text-sm text-slate-500">Your inbox is empty.</p> : inbox.items.map((m) => (
              <div key={m.id} className={`p-3 rounded-xl border text-sm ${m.readAt ? "border-slate-100 bg-slate-50/60" : "border-sky-200 bg-sky-50/40"}`}>
                <p className="font-semibold text-[#183451]">{m.title}</p>
                <p className="text-xs text-slate-600 mt-0.5">{m.body}</p>
              </div>
            ))}
          </section>
        )}

        {tab === "compose" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">Write School or Class Notice</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select className={INPUT} aria-label="Audience" value={form.audienceKind} onChange={(e) => setForm({ ...form, audienceKind: e.target.value })}>
                <option value="school_all">All Active Members</option>
                <option value="section">Class Section (Students + Parents)</option>
                <option value="guardians_section">Class Section (Parents Only)</option>
                <option value="staff_role">Staff Role</option>
              </select>
              {form.audienceKind.includes("section") && (
                <select className={INPUT} aria-label="Target section" value={form.targetSectionId} onChange={(e) => setForm({ ...form, targetSectionId: e.target.value })}>
                  {(data?.sections ?? []).map((s) => <option key={s.id} value={s.id}>{s.classes?.name} - {s.name}</option>)}
                </select>
              )}
              <select className={INPUT} aria-label="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="service">School Service Notice</option>
                <option value="optional">Optional Update</option>
                {data?.capabilities?.canApprove && <option value="urgent">Urgent School Alert</option>}
              </select>
            </div>
            <input className={INPUT} placeholder="Subject (English)" value={form.titleEn} onChange={(e) => setForm({ ...form, titleEn: e.target.value })} />
            <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Message body (English)" value={form.bodyEn} onChange={(e) => setForm({ ...form, bodyEn: e.target.value })} />
            <input className={INPUT} placeholder="विषय (हिन्दी - वैकल्पिक)" value={form.titleHi} onChange={(e) => setForm({ ...form, titleHi: e.target.value })} />
            <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={2} placeholder="संदेश (हिन्दी - वैकल्पिक)" value={form.bodyHi} onChange={(e) => setForm({ ...form, bodyHi: e.target.value })} />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => sendComms({ action: "save_broadcast", ...form, titleHi: form.titleHi || null, bodyHi: form.bodyHi || null, targetSectionId: form.audienceKind.includes("section") ? form.targetSectionId : null, scheduledFor: form.scheduledFor || null, submitForReview: false }, "Draft notice saved.")} className="min-h-[40px] px-4 rounded-xl border border-[#183451] text-[#183451] text-xs font-semibold">Save Draft</button>
              <button type="button" onClick={() => sendComms({ action: "save_broadcast", ...form, titleHi: form.titleHi || null, bodyHi: form.bodyHi || null, targetSectionId: form.audienceKind.includes("section") ? form.targetSectionId : null, scheduledFor: form.scheduledFor || null, submitForReview: true }, "Submitted for approval.")} className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold">Submit for Approval</button>
            </div>
          </section>
        )}

        {tab === "approvals" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">Broadcasts &amp; Approval Queue</h2>
            {(data?.broadcasts ?? []).length === 0 ? <p className="text-sm text-slate-500">No broadcasts drafted yet.</p> : data!.broadcasts!.map((b) => (
              <div key={b.id} className="p-3.5 rounded-xl border border-slate-200 text-sm flex flex-wrap justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#183451]">{b.title_en} <span className="ml-2 text-xs uppercase font-bold text-slate-600">[{b.status}]</span></p>
                  <p className="text-xs text-slate-600 mt-0.5">Eligible in-app: {b.audience_eligible_count} · Excluded external: {b.audience_excluded_count}</p>
                </div>
                {data?.capabilities?.canApprove && b.status === "in_review" && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => sendComms({ action: "decide_broadcast", id: b.id, decision: "approved" }, "Broadcast approved.")} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Approve (MFA)</button>
                    <button type="button" onClick={() => sendComms({ action: "decide_broadcast", id: b.id, decision: "rejected", reviewNote: "Needs edits" }, "Broadcast returned.")} className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold">Reject</button>
                  </div>
                )}
              </div>
            ))}
          </section>
        )}

        {tab === "handoffs" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">Public Assistant Office Requests</h2>
            {(data?.handoffs ?? []).length === 0 ? <p className="text-sm text-slate-500">No office follow-up requests queued.</p> : data!.handoffs!.map((h) => (
              <div key={h.id} className="p-3.5 rounded-xl border border-slate-200 text-sm space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span><strong>{h.handoff_ref}</strong> · {h.contact_name || "Visitor"} ({h.department}) · {h.contact_phone_masked || "No phone"}</span>
                  <span className="text-xs uppercase font-bold text-slate-600">{h.status} {h.automation_paused ? "• Auto paused" : ""}</span>
                </div>
                <p className="text-xs text-slate-700">{h.summary}</p>
                <div className="flex flex-wrap gap-2">
                  {h.status === "open" && <button type="button" onClick={() => handoffAct({ action: "claim", handoffId: h.id }, "Request claimed. Automation paused.")} className="px-3 py-1.5 rounded-lg bg-[#183451] text-white text-xs font-semibold">Claim</button>}
                  {(h.status === "open" || h.status === "claimed") && <button type="button" onClick={() => handoffAct({ action: "resolve", handoffId: h.id, note: "Resolved by office" }, "Request resolved.")} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Resolve</button>}
                  {h.status === "claimed" && <button type="button" onClick={() => handoffAct({ action: "release", handoffId: h.id }, "Released back to assistant.")} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold">Release</button>}
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === "manual" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">Manual Delivery Required</h2>
            <p className="text-xs text-slate-600">External email and WhatsApp are turned off for testing. Copying or printing logs your office action only — it never marks a message as delivered by a provider.</p>
            {(data?.manualQueue ?? []).length === 0 ? <p className="text-sm text-slate-500">No items awaiting manual office sharing.</p> : data!.manualQueue!.map((m) => (
              <div key={m.id} className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/40 text-xs flex flex-wrap justify-between items-center gap-2">
                <span><strong>{m.channel.toUpperCase()}</strong> · {m.template_key} · Reason: {m.last_error === "CHANNEL_DISABLED_STRICT_MODE" ? "Off for testing" : m.last_error || "Manual mode"}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => copyManual(m.id, `SKP Sainik Public School notice (${m.template_key}). Please sign in to the Family portal.`, "en")} className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-semibold inline-flex items-center gap-1"><ClipboardCopy size={13} /> Copy EN</button>
                  <button type="button" onClick={() => copyManual(m.id, `SKP सैनिक पब्लिक स्कूल सूचना (${m.template_key})। कृपया परिवार पोर्टल में लॉगिन करें।`, "hi")} className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-semibold inline-flex items-center gap-1"><ClipboardCopy size={13} /> Copy HI</button>
                  <button type="button" onClick={() => { window.print(); sendComms({ action: "log_manual_action", outboxId: m.id, manualAction: "printed", locale: "en" }, "Print action logged."); }} className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-semibold inline-flex items-center gap-1"><Printer size={13} /> Print</button>
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === "failed" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">Failed &amp; Dead-Letter Queue</h2>
            {(data?.failedQueue ?? []).length === 0 ? <p className="text-sm text-slate-500">No failed messages require attention.</p> : data!.failedQueue!.map((f) => (
              <div key={f.id} className="p-3 rounded-xl border border-red-200 text-xs flex flex-wrap justify-between items-center gap-2">
                <span><strong>{f.channel.toUpperCase()}</strong> · {f.status} ({f.attempts}/{f.max_attempts}) · {f.last_error || "Needs review"}</span>
                {data?.capabilities?.canReadDelivery && (
                  <button type="button" onClick={() => sendComms({ action: "retry_outbox", outboxId: f.id }, "Item re-queued (still obeys disabled-channel lock).")} className="px-3 py-1.5 rounded-lg bg-[#183451] text-white font-semibold">Re-queue</button>
                )}
              </div>
            ))}
          </section>
        )}

        {tab === "templates" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">Bilingual Message Templates</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input className={INPUT} placeholder="Template key" value={tplForm.templateKey} onChange={(e) => setTplForm({ ...tplForm, templateKey: e.target.value })} />
              <select className={INPUT} value={tplForm.locale} onChange={(e) => setTplForm({ ...tplForm, locale: e.target.value })}>
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
              </select>
              <select className={INPUT} value={tplForm.channel} onChange={(e) => setTplForm({ ...tplForm, channel: e.target.value })}>
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="in_app">In-App</option>
              </select>
            </div>
            <input className={INPUT} placeholder="Subject (English / Hindi)" value={tplForm.subjectTemplate} onChange={(e) => setTplForm({ ...tplForm, subjectTemplate: e.target.value })} />
            <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Message text (use only approved placeholders like {{reference}})" value={tplForm.textTemplate} onChange={(e) => setTplForm({ ...tplForm, textTemplate: e.target.value })} />
            <button type="button" onClick={() => sendComms({ action: "save_template", ...tplForm, allowedVariables: tplForm.allowedVariables.split(",").map((v) => v.trim()).filter(Boolean), submitForReview: true }, "Template submitted for approval.")} className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold">Save &amp; Submit Template</button>
            <div className="space-y-2 pt-2">
              {(data?.templates ?? []).map((tp) => (
                <div key={tp.id} className="p-3 rounded-xl border border-slate-200 text-xs flex flex-wrap justify-between gap-2">
                  <span><strong>{tp.template_key}</strong> v{tp.version_no} ({tp.locale} · {tp.channel}) — <strong className="uppercase">{tp.status}</strong></span>
                  {data?.capabilities?.canApprove && tp.status === "in_review" && (
                    <button type="button" onClick={() => sendComms({ action: "approve_template", id: tp.id, decision: "approved" }, "Template approved.")} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Approve</button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === "settings" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 text-sm">
            <h2 className="font-bold text-[#183451]">Delivery Channel Locks</h2>
            <p className="text-slate-600">Deployment external switch: <strong>{data?.policy?.envEnabled ? "Enabled" : "Off for testing"}</strong></p>
            <p className="text-slate-600">School strict offline mode: <strong>{data?.policy?.strictOffline ? "Active (Safe)" : "Off"}</strong></p>
            <p className="text-slate-600">Email (SMTP): <strong>{data?.policy?.smtpAllowed ? "Enabled" : "Disabled"}</strong></p>
            <p className="text-slate-600">Official WhatsApp: <strong>{data?.policy?.whatsappAllowed ? "Enabled" : "Disabled"}</strong></p>
            <p className="text-slate-600">Default quiet hours (IST): <strong>{data?.policy?.quietHoursStart} – {data?.policy?.quietHoursEnd}</strong></p>
          </section>
        )}
      </div>
    </OfficeShell>
  );
}
