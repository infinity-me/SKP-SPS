"use client";

import { useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface CaseRow {
  id: string;
  case_ref: string;
  category: string;
  subject: string;
  status: string;
  assigned_name?: string;
  appeal_status: string | null;
  feedback_rating: number | null;
  is_confidential: boolean;
}
interface MsgRow { id: string; case_id: string; author_name?: string; body: string; is_staff_internal: boolean; created_at: string }
interface StaffRef { id: string; display_name: string }

export default function ComplaintsPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [messages, setMessages] = useState<MsgRow[]>([]);
  const [staff, setStaff] = useState<StaffRef[]>([]);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replyInternal, setReplyInternal] = useState<Record<string, boolean>>({});
  const [assignee, setAssignee] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/complaints", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Complaints workspace requires designated permission and MFA.", "शिकायत कार्यक्षेत्र के लिए निर्धारित अधिकार व MFA आवश्यक हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setCases(j.cases ?? []);
      setMessages(j.messages ?? []);
      setStaff(j.staffDirectory ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(payload: Record<string, unknown>, okMsg: string) {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/complaints", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Complaint action failed.", "कार्रवाई विफल रही।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Complaints & Confidential Escalations"
      titleHi="शिकायतें और गोपनीय एस्केलेशन"
      subtitleEn="Implicated staff never see or handle cases naming them. Internal notes stay separated from family replies."
      subtitleHi="संबंधित स्टाफ़ अपने नाम वाले मामले नहीं देख सकते। आंतरिक नोट्स पारिवारिक उत्तरों से अलग रहते हैं।"
      departmentEnabled={enabled}
      restricted
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      {cases.length === 0 && !error ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-600">
          {t("No visible complaints in queue.", "अभी कोई शिकायत लंबित नहीं।")}
        </div>
      ) : cases.map((c) => {
        const cMsgs = messages.filter((m) => m.case_id === c.id);
        const internal = replyInternal[c.id] !== false;
        return (
          <div key={c.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <div className="flex flex-wrap justify-between gap-2">
              <div>
                <p className="font-mono text-xs text-slate-500">{c.case_ref} · {c.category}</p>
                <h2 className="text-base font-bold text-[#183451]">{c.subject}</h2>
                <p className="text-xs text-slate-600">{t("Assigned to", "सौंपा गया")}: {c.assigned_name || "Unassigned"} · {t("Status", "स्थिति")}: {c.status} {c.appeal_status ? `· Appeal: ${c.appeal_status}` : ""}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void post({ action: "acknowledge", caseId: c.id }, t("Acknowledged.", "स्वीकृति दर्ज।"))} className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-bold">{t("Acknowledge", "पावती")}</button>
                <button type="button" onClick={() => void post({ action: "escalate_overdue", caseId: c.id }, t("Escalated.", "आगे बढ़ाया गया।"))} className="min-h-[36px] px-3 rounded-lg border border-amber-400 text-amber-900 text-xs font-bold">{t("Escalate", "एस्केलेट")}</button>
                {c.status !== "resolved" && <button type="button" onClick={() => void post({ action: "resolve", caseId: c.id }, t("Resolved.", "समाधान दर्ज।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Resolve", "समाधान")}</button>}
                {c.status === "resolved" && c.appeal_status === "requested" && <button type="button" onClick={() => void post({ action: "appeal_decide", caseId: c.id, upheld: true, note: "Independent review completed" }, t("Appeal decided.", "अपील निस्तारित।"))} className="min-h-[36px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Decide appeal", "अपील निर्णय")}</button>}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 items-center border-t border-slate-100 pt-2">
              <select value={assignee[c.id] || ""} onChange={(e) => setAssignee((p) => ({ ...p, [c.id]: e.target.value }))} aria-label={t("Reassign", "पुनः सौंपें")} className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs">
                <option value="">{t("Choose neutral staff", "तटस्थ स्टाफ़ चुनें")}</option>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
              </select>
              <button type="button" onClick={() => assignee[c.id] && void post({ action: "reassign", caseId: c.id, candidateIds: [assignee[c.id]] }, t("Case reassigned safely.", "मामला सुरक्षित रूप से सौंपा गया।"))} className="min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-bold">{t("Reassign", "सौंपें")}</button>
            </div>

            {cMsgs.length > 0 && (
              <div className="space-y-1.5 border-t border-slate-100 pt-2">
                {cMsgs.map((m) => (
                  <p key={m.id} className={`text-xs rounded-lg p-2 ${m.is_staff_internal ? "bg-amber-50 text-amber-950" : "bg-slate-50 text-slate-800"}`}>
                    <strong>{m.is_staff_internal ? t("[Internal note]", "[आंतरिक नोट]") : t("[Family reply]", "[परिवार उत्तर]")} {m.author_name}:</strong> {m.body}
                  </p>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 items-center border-t border-slate-100 pt-2">
              <label className="text-xs flex items-center gap-1.5">
                <input type="checkbox" checked={internal} onChange={(e) => setReplyInternal((p) => ({ ...p, [c.id]: e.target.checked }))} />
                {t("Internal staff note only", "केवल आंतरिक नोट")}
              </label>
              <input value={replyText[c.id] || ""} onChange={(e) => setReplyText((p) => ({ ...p, [c.id]: e.target.value }))} placeholder={t("Write message…", "संदेश लिखें…")} className="flex-1 min-w-[200px] min-h-[40px] rounded-xl border border-slate-300 px-3 text-sm" />
              <button type="button" onClick={() => (replyText[c.id] || "").trim() && void post({ action: "reply", caseId: c.id, isStaffInternal: internal, body: replyText[c.id] }, t("Message saved.", "संदेश सहेजा गया।")).then((ok) => ok && setReplyText((p) => ({ ...p, [c.id]: "" })))} className="min-h-[40px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Send", "भेजें")}</button>
            </div>
          </div>
        );
      })}
    </DepartmentWorkspace>
  );
}
