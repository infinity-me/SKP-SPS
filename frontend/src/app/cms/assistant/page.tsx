"use client";

import { useCallback, useEffect, useState } from "react";
import OfficeShell from "@/components/office/OfficeShell";
import { Bot, AlertCircle, CheckCircle2, Play, History, BarChart3 } from "lucide-react";

const INPUT = "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

interface BotAnswerRow {
  id: string;
  topic_label?: string | null;
  intent_key: string;
  locale: "en" | "hi" | "hinglish";
  trigger_phrases: string[];
  answer_text: string;
  action_link: string | null;
  action_label?: string | null;
  source_type?: string;
  priority: number;
  status: string;
  revision_no?: number;
  effective_from: string | null;
  effective_until: string | null;
  review_note?: string | null;
}

interface RevRow {
  id: string;
  bot_answer_id: string;
  revision_no: number;
  locale: string;
  status: string;
  review_note?: string | null;
  recorded_at: string;
}

interface StatRow {
  stat_date: string;
  locale: string;
  channel: string;
  outcome: string;
  category: string;
  hit_count: number;
}

export default function CmsAssistantPage() {
  const [answers, setAnswers] = useState<BotAnswerRow[]>([]);
  const [revisions, setRevisions] = useState<RevRow[]>([]);
  const [stats, setStats] = useState<StatRow[]>([]);
  const [destinations, setDestinations] = useState<string[]>([]);
  const [canApprove, setCanApprove] = useState(false);

  const [form, setForm] = useState({
    id: "",
    topicLabel: "",
    intentKey: "general_faq",
    locale: "en" as "en" | "hi" | "hinglish",
    triggersText: "",
    answerText: "",
    actionLink: "",
    actionLabel: "",
    sourceType: "editorial",
    priority: "10",
    effectiveFrom: "",
    effectiveUntil: "",
  });

  const [previewIn, setPreviewIn] = useState({ message: "Kal school khula hai?", locale: "hinglish" as "en" | "hi" | "hinglish", channel: "public" as "public" | "whatsapp", testDate: "" });
  const [previewOut, setPreviewOut] = useState<{ intent: string; text: string; actionLabel?: string | null; sourceRevision?: string | null } | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/v1/cms/assistant", { credentials: "same-origin", cache: "no-store" });
    const j = (await r.json().catch(() => null)) as {
      success?: boolean; message?: string; answers?: BotAnswerRow[]; revisions?: RevRow[];
      unresolvedStats?: StatRow[]; approvedDestinations?: string[]; canApprove?: boolean;
    } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Could not load assistant answers.");
      return;
    }
    setAnswers(j.answers ?? []);
    setRevisions(j.revisions ?? []);
    setStats(j.unresolvedStats ?? []);
    setDestinations(j.approvedDestinations ?? []);
    setCanApprove(Boolean(j.canApprove));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const post = async (payload: Record<string, unknown>, okText: string) => {
    setError("");
    setMsg("");
    const r = await fetch("/api/v1/cms/assistant", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string; overlapCount?: number; preview?: typeof previewOut } | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || "Action could not be completed.");
      return null;
    }
    if (okText) {
      const ovNote = j.overlapCount && j.overlapCount > 0 ? ` (${j.overlapCount} overlapping trigger phrase(s) noted for reviewer.)` : "";
      setMsg(okText + ovNote);
    }
    await load();
    return j;
  };

  return (
    <OfficeShell>
      <div className="space-y-6 pb-12">
        <div>
          <h1 className="text-2xl font-heading font-black text-[#183451] flex items-center gap-2">
            <Bot size={22} aria-hidden="true" /> School Assistant Editor
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Runs completely in school code with zero external AI. Drafts never appear publicly until a separate reviewer approves them with MFA.
          </p>
        </div>

        {error && <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>}
        {msg && <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex gap-2"><CheckCircle2 size={18} />{msg}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451]">{form.id ? "Edit Assistant Answer (New Revision)" : "Draft New Approved Answer"}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input className={INPUT} placeholder="Topic (e.g. Bus timings)" value={form.topicLabel} onChange={(e) => setForm({ ...form, topicLabel: e.target.value })} />
              <select className={INPUT} aria-label="Language" value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value as "en" | "hi" | "hinglish" })}>
                <option value="en">English</option>
                <option value="hi">हिन्दी (Hindi)</option>
                <option value="hinglish">Hinglish</option>
              </select>
              <input type="number" className={INPUT} placeholder="Priority (1–100)" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} />
            </div>
            <input className={INPUT} placeholder="Question variants (comma-separated, e.g. uniform shop, school dress, wardi)" value={form.triggersText} onChange={(e) => setForm({ ...form, triggersText: e.target.value })} />
            <textarea className="w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Plain, verified reply shown to visitors (no private pupil data)" value={form.answerText} onChange={(e) => setForm({ ...form, answerText: e.target.value })} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select className={INPUT} aria-label="Approved destination page" value={form.actionLink} onChange={(e) => setForm({ ...form, actionLink: e.target.value })}>
                <option value="">No button link</option>
                {destinations.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <input className={INPUT} placeholder="Button label (e.g. View fee schedule)" value={form.actionLabel} onChange={(e) => setForm({ ...form, actionLabel: e.target.value })} />
              <input type="date" aria-label="Valid from" className={INPUT} value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} />
              <input type="date" aria-label="Valid until" className={INPUT} value={form.effectiveUntil} onChange={(e) => setForm({ ...form, effectiveUntil: e.target.value })} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await post(
                    {
                      action: "save_draft",
                      id: form.id || undefined,
                      topicLabel: form.topicLabel,
                      intentKey: form.intentKey,
                      locale: form.locale,
                      triggerPhrases: form.triggersText.split(",").map((x) => x.trim()).filter(Boolean),
                      answerText: form.answerText,
                      actionLink: form.actionLink || null,
                      actionLabel: form.actionLabel || null,
                      sourceType: form.sourceType,
                      priority: Number(form.priority || 10),
                      effectiveFrom: form.effectiveFrom || null,
                      effectiveUntil: form.effectiveUntil || null,
                      submitForReview: false,
                    },
                    "Draft saved."
                  );
                  if (ok) setForm({ id: "", topicLabel: "", intentKey: "general_faq", locale: "en", triggersText: "", answerText: "", actionLink: "", actionLabel: "", sourceType: "editorial", priority: "10", effectiveFrom: "", effectiveUntil: "" });
                }}
                className="min-h-[40px] px-4 rounded-xl border border-[#183451] text-[#183451] text-xs font-semibold"
              >
                Save Draft
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await post(
                    {
                      action: "save_draft",
                      id: form.id || undefined,
                      topicLabel: form.topicLabel,
                      intentKey: form.intentKey,
                      locale: form.locale,
                      triggerPhrases: form.triggersText.split(",").map((x) => x.trim()).filter(Boolean),
                      answerText: form.answerText,
                      actionLink: form.actionLink || null,
                      actionLabel: form.actionLabel || null,
                      sourceType: form.sourceType,
                      priority: Number(form.priority || 10),
                      effectiveFrom: form.effectiveFrom || null,
                      effectiveUntil: form.effectiveUntil || null,
                      submitForReview: true,
                    },
                    "Submitted for reviewer approval."
                  );
                  if (ok) setForm({ id: "", topicLabel: "", intentKey: "general_faq", locale: "en", triggersText: "", answerText: "", actionLink: "", actionLabel: "", sourceType: "editorial", priority: "10", effectiveFrom: "", effectiveUntil: "" });
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-semibold"
              >
                Submit for Approval
              </button>
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-[#183451] flex items-center gap-1.5"><Play size={16} /> Preview Conversation</h2>
            <select className={INPUT} aria-label="Preview language" value={previewIn.locale} onChange={(e) => setPreviewIn({ ...previewIn, locale: e.target.value as "en" | "hi" | "hinglish" })}>
              <option value="en">English</option>
              <option value="hinglish">Hinglish</option>
              <option value="hi">हिन्दी</option>
            </select>
            <input type="date" aria-label="Preview date" className={INPUT} value={previewIn.testDate} onChange={(e) => setPreviewIn({ ...previewIn, testDate: e.target.value })} />
            <input className={INPUT} placeholder="Type a sample visitor question" value={previewIn.message} onChange={(e) => setPreviewIn({ ...previewIn, message: e.target.value })} />
            <button
              type="button"
              onClick={async () => {
                const j = await post({ action: "preview", ...previewIn, testDate: previewIn.testDate || undefined }, "");
                if (j?.preview) setPreviewOut(j.preview);
              }}
              className="w-full min-h-[40px] rounded-xl bg-[#183451] text-white text-xs font-semibold"
            >
              Test Reply
            </button>
            {previewOut && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p className="font-bold text-[#183451]">Intent: {previewOut.intent}</p>
                <p className="whitespace-pre-line text-slate-700">{previewOut.text}</p>
                {previewOut.actionLabel && <p className="text-primary font-semibold">Button: {previewOut.actionLabel}</p>}
              </div>
            )}
          </section>
        </div>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#183451]">Saved Answers &amp; Approval Queue ({answers.length})</h2>
          {answers.length === 0 ? (
            <p className="text-sm text-slate-500">No custom answers saved yet. Built-in published facts remain active.</p>
          ) : (
            answers.map((a) => (
              <div key={a.id} className="p-3.5 rounded-xl border border-slate-200 text-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong>{a.topic_label || a.intent_key}</strong>{" "}
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-100 uppercase font-bold text-slate-700">{a.locale}</span>{" "}
                    <span className="text-xs px-2 py-0.5 rounded bg-amber-100 uppercase font-bold text-amber-900">{a.status}</span>
                    <span className="ml-2 text-xs text-slate-500">Rev {a.revision_no ?? 1}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        id: a.id,
                        topicLabel: a.topic_label || a.intent_key,
                        intentKey: a.intent_key,
                        locale: a.locale,
                        triggersText: (a.trigger_phrases ?? []).join(", "),
                        answerText: a.answer_text,
                        actionLink: a.action_link || "",
                        actionLabel: a.action_label || "",
                        sourceType: a.source_type || "editorial",
                        priority: String(a.priority ?? 10),
                        effectiveFrom: a.effective_from || "",
                        effectiveUntil: a.effective_until || "",
                      })
                    }
                    className="text-xs font-semibold text-[#183451] underline"
                  >
                    Edit
                  </button>
                </div>
                <p className="text-xs text-slate-600">Phrases: {(a.trigger_phrases ?? []).join(", ")}</p>
                <p className="text-xs text-slate-800">{a.answer_text}</p>
                {a.review_note && <p className="text-xs text-amber-900">Reviewer note: {a.review_note}</p>}
                {canApprove && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <input
                      placeholder="Note or rejection reason"
                      value={rejectReasons[a.id] ?? ""}
                      onChange={(e) => setRejectReasons((p) => ({ ...p, [a.id]: e.target.value }))}
                      className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 text-xs flex-1 min-w-[160px]"
                    />
                    {a.status !== "approved" && (
                      <button type="button" onClick={() => post({ action: "decide", id: a.id, decision: "approved", reviewNote: rejectReasons[a.id] }, "Answer approved and published (MFA).")} className="min-h-[34px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
                        Approve
                      </button>
                    )}
                    {a.status !== "rejected" && (
                      <button type="button" onClick={() => post({ action: "decide", id: a.id, decision: "rejected", reviewNote: rejectReasons[a.id] }, "Answer rejected.")} className="min-h-[34px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-semibold">
                        Reject
                      </button>
                    )}
                    {a.status === "approved" && (
                      <button type="button" onClick={() => post({ action: "decide", id: a.id, decision: "withdrawn", reviewNote: rejectReasons[a.id] || "Withdrawn" }, "Answer withdrawn from public chat.")} className="min-h-[34px] px-3 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold">
                        Withdraw
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <h2 className="font-bold text-[#183451] flex items-center gap-1.5"><History size={16} /> Revision History ({revisions.length})</h2>
            {revisions.length === 0 ? <p className="text-xs text-slate-500">No revisions recorded yet.</p> : revisions.slice(0, 12).map((rv) => (
              <div key={rv.id} className="p-2.5 rounded-xl border border-slate-100 text-xs flex justify-between items-center gap-2">
                <span>Rev {rv.revision_no} · {rv.locale} · <strong className="uppercase">{rv.status}</strong></span>
                {canApprove && (
                  <button type="button" onClick={() => post({ action: "rollback_revision", id: rv.bot_answer_id, targetRevisionId: rv.id }, `Restored revision ${rv.revision_no} as a new revision.`)} className="text-[#183451] font-semibold underline">
                    Restore as New
                  </button>
                )}
              </div>
            ))}
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <h2 className="font-bold text-[#183451] flex items-center gap-1.5"><BarChart3 size={16} /> Aggregated Unresolved Categories</h2>
            <p className="text-[11px] text-slate-500">No raw visitor messages, phone numbers, or personal answers are ever stored here.</p>
            {stats.length === 0 ? <p className="text-xs text-slate-500">No unresolved counts recorded yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-500 border-b"><tr><th className="py-1.5">Date</th><th>Locale</th><th>Outcome</th><th className="text-right">Count</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.slice(0, 15).map((s, i) => (
                      <tr key={i}><td className="py-1.5">{s.stat_date}</td><td className="uppercase">{s.locale}</td><td>{s.outcome.replace(/_/g, " ")}</td><td className="text-right font-bold">{s.hit_count}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </OfficeShell>
  );
}
