"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Printer } from "lucide-react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface Visitor {
  id: string;
  badge_code: string;
  visitor_name: string;
  purpose: string;
  entry_kind: string;
  host_decision: string;
  status: string;
  host_location: string | null;
  checked_in_at: string | null;
  badge_expires_at: string | null;
}
interface StudentRef { id: string; full_name: string; admission_no: string }
interface PickupAuth {
  id: string;
  student_id: string;
  student_name?: string;
  collector_name: string;
  relationship: string;
  valid_until: string;
  is_restricted: boolean;
  requires_second_review: boolean;
  status: string;
}
interface PickupHandover {
  id: string;
  student_name?: string;
  collector_name: string;
  handover_date: string;
  status: string;
  hold_reason: string | null;
  conflict_flags: string[];
}

export default function FrontOfficePage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [evac, setEvac] = useState<Visitor[]>([]);
  const [students, setStudents] = useState<StudentRef[]>([]);
  const [auths, setAuths] = useState<PickupAuth[]>([]);
  const [handovers, setHandovers] = useState<PickupHandover[]>([]);
  const [tab, setTab] = useState<"visitors" | "evac" | "pickup">("visitors");

  // Visitor form
  const [vName, setVName] = useState("");
  const [vPurpose, setVPurpose] = useState("");
  const [vBadge, setVBadge] = useState("");
  const [vKind, setVKind] = useState("walk_in");
  const [vHostLoc, setVHostLoc] = useState("");
  const [vApproved, setVApproved] = useState(false);

  // Pickup auth form
  const [paStudent, setPaStudent] = useState("");
  const [paCollector, setPaCollector] = useState("");
  const [paRel, setPaRel] = useState("guardian");
  const [paRestricted, setPaRestricted] = useState(false);
  const [paNote, setPaNote] = useState("");

  // Verify pickup form
  const [vpAuthId, setVpAuthId] = useState("");
  const [resolveNote, setResolveNote] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/front-office", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("You do not have front office access.", "आपके पास फ़्रंट डेस्क अधिकार नहीं हैं।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setVisitors(j.visitors ?? []);
      setEvac(j.evacuationRegister ?? []);
      setStudents(j.students ?? []);
      setAuths(j.pickupAuthorisations ?? []);
      setHandovers(j.pickupHandovers ?? []);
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
    const r = await fetch("/api/v1/staff/front-office", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Action could not be completed.", "कार्य पूरा नहीं हो सका।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  async function submitVisitor(e: FormEvent) {
    e.preventDefault();
    const ok = await post(
      {
        action: vApproved ? "check_in" : "create_visitor",
        visitorName: vName,
        purpose: vPurpose,
        badgeCode: vBadge || undefined,
        entryKind: vKind,
        hostLocation: vHostLoc || undefined,
        hostApproved: vApproved,
      },
      t("Visitor recorded.", "आगंतुक दर्ज किया गया।")
    );
    if (ok) {
      setVName("");
      setVPurpose("");
      setVBadge("");
      setVHostLoc("");
      setVApproved(false);
    }
  }

  async function submitPickupAuth(e: FormEvent) {
    e.preventDefault();
    const ok = await post(
      {
        action: "pickup_authorise",
        studentId: paStudent,
        collectorName: paCollector,
        relationship: paRel,
        isRestricted: paRestricted,
        requiresSecondReview: paRestricted,
        restrictionInstructionSafe: paNote || undefined,
      },
      t("Pickup authorisation saved.", "पिकअप अनुमति सहेजी गई।")
    );
    if (ok) {
      setPaCollector("");
      setPaNote("");
      setPaRestricted(false);
    }
  }

  async function submitVerify(e: FormEvent) {
    e.preventDefault();
    const pa = auths.find((a) => a.id === vpAuthId);
    if (!pa) return;
    await post(
      { action: "pickup_verify", studentId: pa.student_id, authorisationId: pa.id, collectorName: pa.collector_name },
      t("Pickup verification recorded.", "पिकअप सत्यापन दर्ज किया गया।")
    );
  }

  return (
    <DepartmentWorkspace
      titleEn="Front Office & Gate Security"
      titleHi="फ़्रंट डेस्क और गेट सुरक्षा"
      subtitleEn="Manage visitor badges, host approval, live evacuation roll, and student pickup checks."
      subtitleHi="आगंतुक बैज, मेज़बान स्वीकृति, आपातकालीन सूची और छात्र पिकअप सत्यापन।"
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
      actions={
        <button type="button" onClick={() => window.print()} className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-[#183451]">
          <Printer size={15} aria-hidden="true" />
          {t("Print register", "रजिस्टर प्रिंट करें")}
        </button>
      }
    >
      <div className="flex flex-wrap gap-2 print:hidden">
        {(["visitors", "evac", "pickup"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold ${tab === k ? "bg-[#183451] text-white" : "bg-white border border-slate-300 text-[#183451]"}`}
          >
            {k === "visitors" ? t("Visitors", "आगंतुक") : k === "evac" ? `${t("Inside now", "अभी अंदर")} (${evac.length})` : t("Student pickup", "छात्र पिकअप")}
          </button>
        ))}
      </div>

      {tab === "visitors" && (
        <div className="space-y-6">
          <form onSubmit={submitVisitor} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 print:hidden">
            <h2 className="text-base font-bold text-[#183451]">{t("Register visitor", "नया आगंतुक दर्ज करें")}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="text-sm font-medium text-slate-700">{t("Visitor name", "आगंतुक का नाम")}
                <input required value={vName} onChange={(e) => setVName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <label className="text-sm font-medium text-slate-700">{t("Purpose", "उद्देश्य")}
                <input required value={vPurpose} onChange={(e) => setVPurpose(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <label className="text-sm font-medium text-slate-700">{t("Badge code (optional)", "बैज कोड (वैकल्पिक)")}
                <input value={vBadge} onChange={(e) => setVBadge(e.target.value)} placeholder="Auto" className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <label className="text-sm font-medium text-slate-700">{t("Entry type", "प्रवेश प्रकार")}
                <select value={vKind} onChange={(e) => setVKind(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3">
                  <option value="walk_in">{t("Walk-in", "सामान्य प्रवेश")}</option>
                  <option value="appointment">{t("Appointment", "निर्धारित भेंट")}</option>
                  <option value="vendor">{t("Vendor", "विक्रेता")}</option>
                  <option value="official">{t("Official", "आधिकारिक")}</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">{t("Meeting room / office", "कक्ष / कार्यालय")}
                <input value={vHostLoc} onChange={(e) => setVHostLoc(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 pt-6">
                <input type="checkbox" checked={vApproved} onChange={(e) => setVApproved(e.target.checked)} className="h-5 w-5" />
                {t("Host approved (check in now)", "मेज़बान ने स्वीकृति दी (अभी प्रवेश)")}
              </label>
            </div>
            <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save visitor", "आगंतुक सहेजें")}</button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[#183451]">
                <tr>
                  <th className="px-4 py-3">{t("Badge", "बैज")}</th>
                  <th className="px-4 py-3">{t("Visitor", "आगंतुक")}</th>
                  <th className="px-4 py-3">{t("Purpose", "उद्देश्य")}</th>
                  <th className="px-4 py-3">{t("Status", "स्थिति")}</th>
                  <th className="px-4 py-3 text-right print:hidden">{t("Action", "कार्य")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visitors.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">{t("No visitor records yet.", "अभी कोई आगंतुक रिकॉर्ड नहीं।")}</td></tr>
                ) : visitors.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-3 font-mono text-xs font-bold">{v.badge_code}</td>
                    <td className="px-4 py-3 font-medium">{v.visitor_name}</td>
                    <td className="px-4 py-3">{v.purpose}</td>
                    <td className="px-4 py-3 capitalize">{v.status.replace(/_/g, " ")}</td>
                    <td className="px-4 py-3 text-right space-x-2 print:hidden">
                      {v.status === "awaiting_host" && (
                        <>
                          <button type="button" onClick={() => void post({ action: "host_decide", visitorId: v.id, decision: "approved" }, t("Visitor checked in.", "आगंतुक को प्रवेश दिया गया।"))} className="min-h-[38px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Approve entry", "प्रवेश दें")}</button>
                          <button type="button" onClick={() => void post({ action: "host_decide", visitorId: v.id, decision: "denied" }, t("Entry denied.", "प्रवेश अस्वीकार किया गया।"))} className="min-h-[38px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Deny", "रोकें")}</button>
                        </>
                      )}
                      {v.status === "checked_in" && (
                        <button type="button" onClick={() => void post({ action: "checkout", visitorId: v.id }, t("Visitor checked out.", "आगंतुक बाहर गए।"))} className="min-h-[38px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Check out", "बाहर भेजें")}</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "evac" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#183451]">{t("Evacuation Register — Visitors Currently Inside", "आपातकालीन सूची — अभी परिसर में मौजूद आगंतुक")}</h2>
          {evac.length === 0 ? (
            <p className="text-sm text-slate-600">{t("No visitors are currently checked in.", "अभी कोई आगंतुक अंदर नहीं है।")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {evac.map((v) => (
                <li key={v.id} className="py-3 flex flex-wrap justify-between gap-2 text-sm">
                  <span className="font-semibold text-[#183451]">{v.badge_code} · {v.visitor_name}</span>
                  <span className="text-slate-600">{v.purpose} {v.host_location ? `· ${v.host_location}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "pickup" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 print:hidden">
            <form onSubmit={submitPickupAuth} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-[#183451]">{t("Add pickup authorisation", "पिकअप अनुमति जोड़ें")}</h2>
              <label className="block text-sm font-medium">{t("Student", "छात्र")}
                <select required value={paStudent} onChange={(e) => setPaStudent(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3">
                  <option value="">{t("Choose student", "छात्र चुनें")}</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.admission_no})</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium">{t("Authorised person", "अधिकृत व्यक्ति")}
                <input required value={paCollector} onChange={(e) => setPaCollector(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <label className="block text-sm font-medium">{t("Relationship", "संबंध")}
                <input required value={paRel} onChange={(e) => setPaRel(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={paRestricted} onChange={(e) => setPaRestricted(e.target.checked)} className="h-5 w-5" />
                {t("Requires second safety review (hold at gate)", "द्वितीय सुरक्षा समीक्षा आवश्यक (गेट पर रोकें)")}
              </label>
              <label className="block text-sm font-medium">{t("Safe gate instruction", "गेट निर्देश")}
                <input value={paNote} onChange={(e) => setPaNote(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save authorisation", "अनुमति सहेजें")}</button>
            </form>

            <form onSubmit={submitVerify} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-[#183451]">{t("Verify pickup at gate", "गेट पर पिकअप सत्यापित करें")}</h2>
              <label className="block text-sm font-medium">{t("Select authorised pickup", "अधिकृत पिकअप चुनें")}
                <select required value={vpAuthId} onChange={(e) => setVpAuthId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3">
                  <option value="">{t("Choose authorisation", "अनुमति चुनें")}</option>
                  {auths.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.student_name || "Student"} — {a.collector_name} ({a.relationship}){a.is_restricted ? " [Hold]" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-bold">{t("Verify & record handover", "सत्यापित करें और दर्ज करें")}</button>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[#183451]">
                <tr>
                  <th className="px-4 py-3">{t("Date", "दिनांक")}</th>
                  <th className="px-4 py-3">{t("Student", "छात्र")}</th>
                  <th className="px-4 py-3">{t("Collector", "लेने वाले")}</th>
                  <th className="px-4 py-3">{t("Status", "स्थिति")}</th>
                  <th className="px-4 py-3">{t("Safety review", "सुरक्षा समीक्षा")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {handovers.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">{t("No handovers recorded yet.", "अभी कोई पिकअप दर्ज नहीं।")}</td></tr>
                ) : handovers.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-3">{h.handover_date}</td>
                    <td className="px-4 py-3 font-medium">{h.student_name || "Student"}</td>
                    <td className="px-4 py-3">{h.collector_name}</td>
                    <td className="px-4 py-3 capitalize font-semibold">{h.status}</td>
                    <td className="px-4 py-3">
                      {h.status === "held" ? (
                        <div className="flex flex-wrap gap-2 items-center">
                          <input
                            value={resolveNote[h.id] || ""}
                            onChange={(e) => setResolveNote((p) => ({ ...p, [h.id]: e.target.value }))}
                            placeholder={t("Decision note", "निर्णय टिप्पणी")}
                            className="min-h-[38px] rounded-lg border border-slate-300 px-2 text-xs"
                          />
                          <button type="button" onClick={() => void post({ action: "resolve_pickup", handoverId: h.id, decision: "completed", reason: resolveNote[h.id] || "Verified by reviewer" }, t("Handover released.", "हस्तांतरण स्वीकृत।"))} className="min-h-[38px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Release", "स्वीकृत करें")}</button>
                          <button type="button" onClick={() => void post({ action: "resolve_pickup", handoverId: h.id, decision: "denied", reason: resolveNote[h.id] || "Safety hold upheld" }, t("Handover denied.", "हस्तांतरण अस्वीकृत।"))} className="min-h-[38px] px-3 rounded-lg border border-red-300 text-red-700 text-xs font-bold">{t("Deny", "रोकें")}</button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-600">{h.hold_reason || "—"}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </DepartmentWorkspace>
  );
}
