"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useOfficeLocale } from "@/components/office/LocaleContext";
import {
  ConfirmDialog,
  FormField,
  InlineNotice,
  PageHeader,
  StatePanel,
  StatusPill,
} from "@/components/office/OfficePrimitives";
import {
  DOC_TYPE_LABELS,
  GUARDIAN_SCOPE_LABELS,
  STUDENT_EVENT_LABELS,
  STUDENT_STATUS_LABELS,
  formatIndiaDate,
  formatIndiaDateTime,
  humanizeApiError,
  pickText,
} from "@/lib/i18n/school-labels";

interface StudentDetailResponse {
  success: boolean;
  student: {
    id: string;
    admission_no: string;
    sr_no: string | null;
    full_name: string;
    dob: string | null;
    gender: string | null;
    admission_date: string | null;
    admission_source: string | null;
    leaving_date: string | null;
    leaving_reason: string | null;
    status: string;
    version: number;
  };
  enrolments: Array<{
    id: string;
    academic_year_id: string;
    class_id: string | null;
    section_id: string;
    roll_no: number | null;
    effective_from: string;
    effective_to: string | null;
    status: string;
    exit_reason: string | null;
  }>;
  guardianLinks: Array<{
    id: string;
    relationship: string;
    scopes: string[];
    starts_at: string;
    ends_at: string | null;
    revoked_at: string | null;
    guardian: { full_name: string; verification_status: string } | null;
  }>;
  documents: Array<{ id: string; doc_type: string; file_name: string; byte_size: number; scan_status: string }>;
  timeline: Array<{ id: string; event_type: string; reason: string | null; effective_date: string | null; occurred_at: string }>;
}

interface Meta {
  academicYears: Array<{ id: string; code: string }>;
  classes: Array<{ id: string; name: string }>;
  sections: Array<{ id: string; class_id: string; name: string }>;
}

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-[15px] text-[#172B40]";

export default function StudentRecordPage() {
  const params = useParams<{ id: string }>();
  const studentId = params?.id;
  const { locale, t } = useOfficeLocale();

  const [data, setData] = useState<StudentDetailResponse | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<{ kind: "mfa" | "denied" | "error"; message: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "good" | "bad" | "warn"; text: string; mfa?: boolean } | null>(null);

  const [editName, setEditName] = useState("");
  const [editReason, setEditReason] = useState("");
  const [confirmEditOpen, setConfirmEditOpen] = useState(false);

  const [moveForm, setMoveForm] = useState({
    academic_year_id: "",
    class_id: "",
    section_id: "",
    roll_no: "",
    effective_from: "",
    reason: "",
  });
  const [confirmMoveOpen, setConfirmMoveOpen] = useState(false);

  const [exitStatus, setExitStatus] = useState("");
  const [exitReason, setExitReason] = useState("");
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setLoadErr(null);
    try {
      const [sRes, mRes] = await Promise.all([
        fetch(`/api/v1/registry/students/${studentId}`, { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/v1/registry/overview", { credentials: "same-origin", cache: "no-store" }),
      ]);
      const sJson = (await sRes.json().catch(() => null)) as (StudentDetailResponse & { code?: string }) | null;
      const mJson = (await mRes.json().catch(() => null)) as (Meta & { success?: boolean }) | null;

      if (sRes.status === 403 && sJson?.code === "MFA_AAL2_REQUIRED") {
        setLoadErr({ kind: "mfa", message: humanizeApiError("MFA_AAL2_REQUIRED", locale) });
        return;
      }
      if (sRes.status === 403 || sRes.status === 404) {
        setLoadErr({ kind: "denied", message: t("This student record is not available in your access scope.", "यह छात्र रिकॉर्ड आपके अधिकार क्षेत्र में उपलब्ध नहीं है।") });
        return;
      }
      if (!sRes.ok || !sJson?.success) {
        setLoadErr({ kind: "error", message: humanizeApiError(sJson?.code, locale) });
        return;
      }
      setData(sJson);
      setEditName(sJson.student.full_name);
      const activeEn = sJson.enrolments.find((e) => e.status === "active");
      if (activeEn) {
        setMoveForm((f) => ({
          ...f,
          academic_year_id: activeEn.academic_year_id,
          class_id: activeEn.class_id || "",
          section_id: activeEn.section_id,
        }));
      }
      if (mJson?.success) setMeta(mJson);
    } catch {
      setLoadErr({ kind: "error", message: humanizeApiError("NETWORK_ERROR", locale) });
    } finally {
      setLoading(false);
    }
  }, [studentId, locale, t]);

  useEffect(() => {
    load();
  }, [load]);

  const runCorrection = async () => {
    if (!data) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/registry/students/${studentId}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: data.student.version,
          full_name: editName.trim(),
          reason: editReason.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; code?: string } | null;
      if (!res.ok || !json?.success) {
        setNotice({ tone: "bad", text: humanizeApiError(json?.code, locale), mfa: json?.code === "MFA_AAL2_REQUIRED" });
        return;
      }
      setEditReason("");
      setNotice({ tone: "good", text: t("Correction saved and added to the student timeline.", "सुधार सहेजा गया और छात्र इतिहास में दर्ज हुआ।") });
      load();
    } finally {
      setBusy(false);
      setConfirmEditOpen(false);
    }
  };

  const runMove = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/registry/students/${studentId}/placement`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          academic_year_id: moveForm.academic_year_id,
          class_id: moveForm.class_id,
          section_id: moveForm.section_id,
          roll_no: moveForm.roll_no ? Number.parseInt(moveForm.roll_no, 10) : null,
          effective_from: moveForm.effective_from,
          reason: moveForm.reason.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; code?: string } | null;
      if (!res.ok || !json?.success) {
        setNotice({ tone: "bad", text: humanizeApiError(json?.code, locale), mfa: json?.code === "MFA_AAL2_REQUIRED" });
        return;
      }
      setMoveForm((f) => ({ ...f, reason: "", roll_no: "" }));
      setNotice({ tone: "good", text: t("Class placement updated. Prior history is kept intact.", "कक्षा बदली गई। पिछला इतिहास सुरक्षित है।") });
      load();
    } finally {
      setBusy(false);
      setConfirmMoveOpen(false);
    }
  };

  const runLifecycle = async () => {
    if (!data || !exitStatus) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/registry/students/${studentId}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: data.student.version,
          status: exitStatus,
          reason: exitReason.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; code?: string } | null;
      if (!res.ok || !json?.success) {
        setNotice({ tone: "bad", text: humanizeApiError(json?.code, locale), mfa: json?.code === "MFA_AAL2_REQUIRED" });
        return;
      }
      setExitStatus("");
      setExitReason("");
      setNotice({ tone: "good", text: t("Student status updated and recorded.", "छात्र स्थिति बदली और दर्ज की गई।") });
      load();
    } finally {
      setBusy(false);
      setConfirmExitOpen(false);
    }
  };

  if (loading) return <StatePanel kind="loading" title={t("Loading student record…", "छात्र रिकॉर्ड लोड हो रहा है…")} />;
  if (loadErr || !data) {
    return (
      <div className="space-y-4">
        <PageHeader title={t("Student record", "छात्र रिकॉर्ड")} backHref="/staff/registry" backLabel={t("Students", "छात्र")} />
        <StatePanel kind={loadErr?.kind || "error"} message={loadErr?.message} nextPath={`/staff/registry/${studentId}`} onRetry={load} />
      </div>
    );
  }

  const s = data.student;
  const activeEn = data.enrolments.find((e) => e.status === "active");
  const className = (id: string | null) => meta?.classes.find((c) => c.id === id)?.name || "—";
  const sectionName = (id: string) => meta?.sections.find((sec) => sec.id === id)?.name || "—";
  const yearCode = (id: string) => meta?.academicYears.find((y) => y.id === id)?.code || "—";
  const moveSections = (meta?.sections ?? []).filter((sec) => !moveForm.class_id || sec.class_id === moveForm.class_id);
  const currentPlacementLabel = activeEn
    ? `${className(activeEn.class_id)} – ${sectionName(activeEn.section_id)}${activeEn.roll_no ? ` · ${t("Roll", "रोल")} ${activeEn.roll_no}` : ""}`
    : t("No active class", "कोई सक्रिय कक्षा नहीं");

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title={s.full_name}
        description={`${t("Admission number", "प्रवेश संख्या")}: ${s.admission_no}${s.sr_no ? ` · SR: ${s.sr_no}` : ""} · ${currentPlacementLabel}`}
        backHref="/staff/registry"
        backLabel={t("Students", "छात्र")}
        action={
          <StatusPill
            tone={s.status === "active" ? "good" : "warn"}
            label={STUDENT_STATUS_LABELS[s.status] ? pickText(locale, STUDENT_STATUS_LABELS[s.status]) : s.status}
          />
        }
      />

      {notice && (
        <InlineNotice tone={notice.tone}>
          <span>{notice.text}</span>
          {notice.mfa && (
            <Link href={`/auth/mfa?next=${encodeURIComponent(`/staff/registry/${studentId}`)}`} className="ml-2 underline font-semibold">
              {t("Verify now", "अभी सत्यापित करें")}
            </Link>
          )}
        </InlineNotice>
      )}

      {/* Personal details */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-[20px] font-bold text-[#183451]">{t("Personal details", "व्यक्तिगत विवरण")}</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[15px]">
          <div><dt className="text-[13px] text-[#475569]">{t("Date of birth", "जन्म तिथि")}</dt><dd className="text-[#172B40] font-medium">{formatIndiaDate(s.dob, locale)}</dd></div>
          <div><dt className="text-[13px] text-[#475569]">{t("Gender", "लिंग")}</dt><dd className="text-[#172B40] font-medium">{s.gender === "male" ? t("Male", "पुरुष") : s.gender === "female" ? t("Female", "महिला") : s.gender === "other" ? t("Other", "अन्य") : "—"}</dd></div>
          <div><dt className="text-[13px] text-[#475569]">{t("Admission date", "प्रवेश तिथि")}</dt><dd className="text-[#172B40] font-medium">{formatIndiaDate(s.admission_date, locale)}</dd></div>
        </dl>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!editName.trim() || editReason.trim().length < 3) return;
            setConfirmEditOpen(true);
          }}
          className="border-t border-slate-100 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <FormField id="corr-name" label={t("Corrected name", "सही नाम")} required>
            <input id="corr-name" required value={editName} onChange={(e) => setEditName(e.target.value)} className={INPUT_CLASS} />
          </FormField>
          <FormField id="corr-reason" label={t("Reason for correction", "सुधार का कारण")} required>
            <input id="corr-reason" required minLength={3} value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder={t("For example, birth certificate spelling", "जैसे जन्म प्रमाण पत्र के अनुसार")} className={INPUT_CLASS} />
          </FormField>
          <button type="submit" disabled={busy || editReason.trim().length < 3} className="min-h-[44px] rounded-xl bg-[#183451] px-5 text-[15px] font-semibold text-white hover:bg-[#12273d] disabled:opacity-50">
            {t("Review correction", "सुधार की समीक्षा करें")}
          </button>
        </form>
      </section>

      {/* Enrolment history & class change */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-[20px] font-bold text-[#183451]">{t("Class history", "कक्षा इतिहास")}</h2>
        <ul className="divide-y divide-slate-100">
          {data.enrolments.map((en) => (
            <li key={en.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[15px]">
              <div>
                <p className="font-semibold text-[#172B40]">
                  {yearCode(en.academic_year_id)} · {className(en.class_id)} – {sectionName(en.section_id)}
                  {en.roll_no ? ` · ${t("Roll", "रोल")} ${en.roll_no}` : ""}
                </p>
                <p className="text-[14px] text-[#475569]">
                  {formatIndiaDate(en.effective_from, locale)} – {en.effective_to ? formatIndiaDate(en.effective_to, locale) : t("Present", "वर्तमान")}
                  {en.exit_reason ? ` · ${en.exit_reason}` : ""}
                </p>
              </div>
              <StatusPill
                tone={en.status === "active" ? "good" : "neutral"}
                label={STUDENT_STATUS_LABELS[en.status] ? pickText(locale, STUDENT_STATUS_LABELS[en.status]) : en.status}
              />
            </li>
          ))}
        </ul>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!moveForm.class_id || !moveForm.section_id || !moveForm.effective_from || moveForm.reason.trim().length < 3) return;
            setConfirmMoveOpen(true);
          }}
          className="border-t border-slate-100 pt-4 space-y-3"
        >
          <h3 className="text-[16px] font-semibold text-[#183451]">{t("Change class, section, or roll number", "कक्षा, सेक्शन या रोल नंबर बदलें")}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select aria-label={t("Class", "कक्षा")} required value={moveForm.class_id} onChange={(e) => setMoveForm({ ...moveForm, class_id: e.target.value, section_id: "" })} className={INPUT_CLASS}>
              <option value="">{t("Choose class…", "कक्षा चुनें…")}</option>
              {(meta?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label={t("Section", "सेक्शन")} required value={moveForm.section_id} onChange={(e) => setMoveForm({ ...moveForm, section_id: e.target.value })} className={INPUT_CLASS}>
              <option value="">{t("Choose section…", "सेक्शन चुनें…")}</option>
              {moveSections.map((sec) => <option key={sec.id} value={sec.id}>{sec.name}</option>)}
            </select>
            <input aria-label={t("Effective date", "लागू तिथि")} type="date" required value={moveForm.effective_from} onChange={(e) => setMoveForm({ ...moveForm, effective_from: e.target.value })} className={INPUT_CLASS} />
            <input aria-label={t("Roll number", "रोल नंबर")} type="number" min={1} placeholder={t("Roll (optional)", "रोल (वैकल्पिक)")} value={moveForm.roll_no} onChange={(e) => setMoveForm({ ...moveForm, roll_no: e.target.value })} className={INPUT_CLASS} />
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <input aria-label={t("Reason for change", "बदलाव का कारण")} required minLength={3} placeholder={t("Reason for this move", "इस बदलाव का कारण")} value={moveForm.reason} onChange={(e) => setMoveForm({ ...moveForm, reason: e.target.value })} className={`${INPUT_CLASS} flex-1`} />
            <button type="submit" disabled={busy} className="min-h-[44px] rounded-xl bg-[#183451] px-5 text-[15px] font-semibold text-white hover:bg-[#12273d] disabled:opacity-50 whitespace-nowrap">
              {t("Review change", "बदलाव जाँचें")}
            </button>
          </div>
        </form>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Family contacts */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-bold text-[#183451]">{t("Family contacts", "पारिवारिक संपर्क")}</h2>
            <Link href="/staff/registry/guardians" className="text-[14px] font-semibold text-[#183451] hover:underline">
              {t("Manage access", "पहुँच प्रबंधन")}
            </Link>
          </div>
          {data.guardianLinks.length === 0 ? (
            <p className="text-[14px] text-[#475569]">{t("No verified parents or guardians are linked yet.", "अभी कोई सत्यापित अभिभावक जुड़ा नहीं है।")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.guardianLinks.map((gl) => (
                <li key={gl.id} className="py-3 space-y-1 text-[14px]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#172B40]">{gl.guardian?.full_name || t("Parent / guardian", "अभिभावक")} ({gl.relationship})</p>
                    <StatusPill tone={gl.revoked_at ? "neutral" : "good"} label={gl.revoked_at ? t("Ended", "समाप्त") : t("Active access", "सक्रिय")} />
                  </div>
                  <p className="text-[#475569]">
                    {t("Can view", "अनुमत जानकारी")}:{" "}
                    {gl.scopes.map((sc) => (GUARDIAN_SCOPE_LABELS[sc] ? pickText(locale, GUARDIAN_SCOPE_LABELS[sc]) : sc)).join(", ") || "—"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Documents */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="text-[18px] font-bold text-[#183451]">{t("Documents", "दस्तावेज़")}</h2>
          {data.documents.length === 0 ? (
            <p className="text-[14px] text-[#475569]">{t("No documents saved for this student yet.", "इस छात्र के लिए अभी कोई दस्तावेज़ सहेजा नहीं गया है।")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-[14px]">
              {data.documents.map((d) => (
                <li key={d.id} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#172B40] break-words">
                    {d.file_name} ({DOC_TYPE_LABELS[d.doc_type] ? pickText(locale, DOC_TYPE_LABELS[d.doc_type]) : d.doc_type})
                  </span>
                  <span className="text-[#64748B] shrink-0">{Math.max(1, Math.round(d.byte_size / 1024))} KB</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Activity */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
        <h2 className="text-[18px] font-bold text-[#183451]">{t("Student activity", "छात्र गतिविधि")}</h2>
        {data.timeline.length === 0 ? (
          <p className="text-[14px] text-[#475569]">{t("No changes recorded for this student yet.", "इस छात्र के लिए अभी कोई बदलाव दर्ज नहीं है।")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.timeline.map((ev) => (
              <li key={ev.id} className="py-3 space-y-0.5 text-[14px]">
                <p className="font-semibold text-[#172B40]">
                  {STUDENT_EVENT_LABELS[ev.event_type] ? pickText(locale, STUDENT_EVENT_LABELS[ev.event_type]) : t("Record updated", "रिकॉर्ड बदला गया")}
                </p>
                {ev.reason && <p className="text-[#334155]">{ev.reason}</p>}
                <p className="text-[13px] text-[#64748B]">
                  {formatIndiaDateTime(ev.occurred_at, locale)}
                  {ev.effective_date ? ` · ${t("Effective", "लागू")}: ${formatIndiaDate(ev.effective_date, locale)}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* High-impact lifecycle actions separated from everyday editing */}
      <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-[18px] font-bold text-[#183451]">{t("Enrollment status changes", "नामांकन स्थिति बदलाव")}</h2>
          <p className="text-[14px] text-[#475569]">
            {t(
              "Records are never deleted. Leaving or returning keeps full past class history. Extra identity verification may be requested.",
              "रिकॉर्ड कभी मिटाए नहीं जाते। बाहर जाने या लौटने पर पिछला इतिहास सुरक्षित रहता है।"
            )}
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!exitStatus || exitReason.trim().length < 3) return;
            setConfirmExitOpen(true);
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <select aria-label={t("New status", "नई स्थिति")} value={exitStatus} onChange={(e) => setExitStatus(e.target.value)} className={INPUT_CLASS}>
            <option value="">{t("Choose an action…", "कार्य चुनें…")}</option>
            {s.status === "active" && (
              <>
                <option value="withdrawn">{t("Mark as withdrawn", "नाम कटने के रूप में दर्ज करें")}</option>
                <option value="transferred">{t("Transferred to another school", "दूसरे स्कूल स्थानांतरित")}</option>
                <option value="graduated">{t("Completed final class", "अंतिम कक्षा पूर्ण")}</option>
                <option value="archived">{t("Archive record", "रिकॉर्ड संग्रहीत करें")}</option>
              </>
            )}
            {(s.status === "withdrawn" || s.status === "transferred") && (
              <option value="active">{t("Return to active roll", "पुनः सक्रिय करें")}</option>
            )}
          </select>
          <input aria-label={t("Reason", "कारण")} required minLength={3} placeholder={t("Reason for status change", "स्थिति बदलाव का कारण")} value={exitReason} onChange={(e) => setExitReason(e.target.value)} className={INPUT_CLASS} />
          <button type="submit" disabled={!exitStatus || exitReason.trim().length < 3 || busy} className="min-h-[44px] rounded-xl border border-amber-700 bg-white px-5 text-[15px] font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-40">
            {t("Review status change", "स्थिति बदलाव जाँचें")}
          </button>
        </form>
      </section>

      <ConfirmDialog
        open={confirmEditOpen}
        title={t("Save this name correction?", "यह नाम सुधार सहेजें?")}
        description={t(`Change from "${s.full_name}" to "${editName.trim()}"? Reason: ${editReason.trim()}`, `"${s.full_name}" को बदलकर "${editName.trim()}" करें? कारण: ${editReason.trim()}`)}
        confirmLabel={t("Save correction", "सुधार सहेजें")}
        busy={busy}
        onCancel={() => setConfirmEditOpen(false)}
        onConfirm={runCorrection}
      />

      <ConfirmDialog
        open={confirmMoveOpen}
        title={t("Move student to new class or section?", "छात्र को नई कक्षा या सेक्शन में भेजें?")}
        description={t(
          `Place ${s.full_name} in ${className(moveForm.class_id)} – ${sectionName(moveForm.section_id)} starting ${formatIndiaDate(moveForm.effective_from, locale)}. Previous placements remain in history.`,
          `${s.full_name} को ${formatIndiaDate(moveForm.effective_from, locale)} से ${className(moveForm.class_id)} – ${sectionName(moveForm.section_id)} में रखें। पुराना इतिहास सुरक्षित रहेगा।`
        )}
        confirmLabel={t("Confirm move", "बदलाव पक्का करें")}
        busy={busy}
        onCancel={() => setConfirmMoveOpen(false)}
        onConfirm={runMove}
      />

      <ConfirmDialog
        open={confirmExitOpen}
        title={t("Change enrollment status?", "नामांकन स्थिति बदलें?")}
        description={t(
          `Update ${s.full_name} to "${STUDENT_STATUS_LABELS[exitStatus] ? pickText(locale, STUDENT_STATUS_LABELS[exitStatus]) : exitStatus}"? Reason: ${exitReason.trim()}`,
          `${s.full_name} की स्थिति "${STUDENT_STATUS_LABELS[exitStatus] ? pickText(locale, STUDENT_STATUS_LABELS[exitStatus]) : exitStatus}" करें? कारण: ${exitReason.trim()}`
        )}
        confirmLabel={t("Confirm change", "पुष्टि करें")}
        destructive={exitStatus === "withdrawn" || exitStatus === "archived"}
        busy={busy}
        onCancel={() => setConfirmExitOpen(false)}
        onConfirm={runLifecycle}
      />
    </div>
  );
}
