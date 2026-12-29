"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PageHeader, InlineNotice } from "@/components/office/OfficePrimitives";
import { formatIstDisplay, isoToIstLocalInput, istLocalInputToIso } from "@/lib/cms/ist";

interface ApplicationRow {
  id: string;
  reference_code: string;
  academic_year_id: string;
  target_class_id: string;
  applicant_name: string;
  applicant_dob: string | null;
  guardian_name: string | null;
  contact_phone: string;
  contact_email: string | null;
  status: string;
  submitted_at: string | null;
  internal_note: string | null;
  family_message: string | null;
  payment_required_paise: number;
  payment_verified_at: string | null;
  enrolled_student_id: string | null;
}

interface DocRow {
  id: string;
  application_id: string;
  doc_type: string;
  original_filename: string;
  mime_type: string | null;
  byte_size: number | null;
  validation_status: string;
  reviewer_note: string | null;
  version_no: number;
  created_at: string;
}

interface EventRow {
  id: string;
  application_id: string;
  from_status: string | null;
  to_status: string;
  is_family_visible: boolean;
  reason: string | null;
  occurred_at: string;
}

interface YearRef { id: string; code: string; is_active: boolean }
interface ClassRef { id: string; name: string }
interface SectionRef { id: string; class_id: string; name: string }
interface IntakeRow {
  id: string;
  academic_year_id: string;
  class_id: string;
  opens_at: string | null;
  closes_at: string | null;
  eligibility: string | null;
  required_docs: string[] | null;
  fee_summary: string | null;
  payable_on_apply: boolean;
  application_fee_paise: number;
  waitlist_enabled: boolean;
  status: "draft" | "open" | "closed";
}
interface QuotaRow { academic_year_id: string; class_id: string; total_seats: number; held_seats: number; enrolled_seats: number }
interface OfferRow { id: string; application_id: string; status: string; offered_at: string; expires_at: string }
interface Capabilities { canReview: boolean; canDecide: boolean; canEnrol: boolean; canManageIntakes: boolean; hasAal2: boolean }

function getIstToday(): string {
  return isoToIstLocalInput(new Date().toISOString()).slice(0, 10);
}

export default function StaffAdmissionsPage() {
  const [tab, setTab] = useState<"apps" | "intakes">("apps");
  const [apps, setApps] = useState<ApplicationRow[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [intakes, setIntakes] = useState<IntakeRow[]>([]);
  const [quotas, setQuotas] = useState<QuotaRow[]>([]);
  const [offers, setOffers] = useState<OfferRow[]>([]);
  const [years, setYears] = useState<YearRef[]>([]);
  const [classes, setClasses] = useState<ClassRef[]>([]);
  const [sections, setSections] = useState<SectionRef[]>([]);
  const [caps, setCaps] = useState<Capabilities>({ canReview: false, canDecide: false, canEnrol: false, canManageIntakes: false, hasAal2: false });
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [fYear, setFYear] = useState("");
  const [fClass, setFClass] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [fQuery, setFQuery] = useState("");

  // Expanded app detail
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [familyMsg, setFamilyMsg] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [docNoteMap, setDocNoteMap] = useState<Record<string, string>>({});

  // Explicit enrolment modal state (NEVER pre-picks section[0] or invents ADM-!)
  const [enrolApp, setEnrolApp] = useState<ApplicationRow | null>(null);
  const [enrolSection, setEnrolSection] = useState("");
  const [enrolAdmNo, setEnrolAdmNo] = useState("");
  const [enrolDate, setEnrolDate] = useState(getIstToday());
  const [enrolBusy, setEnrolBusy] = useState(false);

  // Full intake editor
  const [inYear, setInYear] = useState("");
  const [inClass, setInClass] = useState("");
  const [inSeats, setInSeats] = useState(30);
  const [inStatus, setInStatus] = useState<"draft" | "open" | "closed">("draft");
  const [inOpensIst, setInOpensIst] = useState("");
  const [inClosesIst, setInClosesIst] = useState("");
  const [inEligibility, setInEligibility] = useState("");
  const [inReqDocs, setInReqDocs] = useState("Birth certificate, Passport photo");
  const [inFeeSummary, setInFeeSummary] = useState("");
  const [inPayable, setInPayable] = useState(false);
  const [inFee, setInFee] = useState(0);
  const [inWaitlist, setInWaitlist] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/staff/admissions", { credentials: "same-origin" });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string };
        setNotice({ tone: "bad", text: j.message || "You do not have access to admissions records." });
        return;
      }
      const j = (await res.json()) as {
        applications?: ApplicationRow[];
        documents?: DocRow[];
        events?: EventRow[];
        intakes?: IntakeRow[];
        quotas?: QuotaRow[];
        offers?: OfferRow[];
        academicYears?: YearRef[];
        classes?: ClassRef[];
        sections?: SectionRef[];
        capabilities?: Capabilities;
      };
      setApps(j.applications ?? []);
      setDocs(j.documents ?? []);
      setEvents(j.events ?? []);
      setIntakes(j.intakes ?? []);
      setQuotas(j.quotas ?? []);
      setOffers(j.offers ?? []);
      setYears(j.academicYears ?? []);
      setClasses(j.classes ?? []);
      setSections(j.sections ?? []);
      if (j.capabilities) setCaps(j.capabilities);
      if (!inYear && j.academicYears?.[0]) setInYear(j.academicYears[0].id);
      if (!inClass && j.classes?.[0]) setInClass(j.classes[0].id);
    } catch {
      setNotice({ tone: "bad", text: "Network problem while loading admissions." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const className = (id: string) => classes.find((c) => c.id === id)?.name ?? "Class";
  const yearName = (id: string) => years.find((y) => y.id === id)?.code ?? "Year";

  const filteredApps = useMemo(() => {
    const q = fQuery.trim().toLowerCase();
    return apps.filter((a) => {
      if (fYear && a.academic_year_id !== fYear) return false;
      if (fClass && a.target_class_id !== fClass) return false;
      if (fStatus && a.status !== fStatus) return false;
      if (
        q &&
        !`${a.reference_code} ${a.applicant_name} ${a.guardian_name || ""} ${a.contact_phone}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [apps, fYear, fClass, fStatus, fQuery]);

  const editExistingIntake = (i: IntakeRow) => {
    const q = quotas.find((x) => x.academic_year_id === i.academic_year_id && x.class_id === i.class_id);
    setInYear(i.academic_year_id);
    setInClass(i.class_id);
    setInSeats(q?.total_seats ?? 30);
    setInStatus(i.status);
    setInOpensIst(isoToIstLocalInput(i.opens_at));
    setInClosesIst(isoToIstLocalInput(i.closes_at));
    setInEligibility(i.eligibility ?? "");
    setInReqDocs(Array.isArray(i.required_docs) ? i.required_docs.join(", ") : "");
    setInFeeSummary(i.fee_summary ?? "");
    setInPayable(Boolean(i.payable_on_apply));
    setInFee(i.application_fee_paise ? i.application_fee_paise / 100 : 0);
    setInWaitlist(Boolean(i.waitlist_enabled));
    setNotice({ tone: "good", text: `Loaded ${yearName(i.academic_year_id)} · ${className(i.class_id)} for editing.` });
  };

  const saveIntake = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const reqDocs = inReqDocs
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch("/api/v1/staff/admissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        kind: "intake",
        academicYearId: inYear,
        classId: inClass,
        totalSeats: Number(inSeats),
        opensAt: istLocalInputToIso(inOpensIst),
        closesAt: istLocalInputToIso(inClosesIst),
        eligibility: inEligibility.trim() || null,
        requiredDocs: reqDocs,
        feeSummary: inFeeSummary.trim() || null,
        payableOnApply: inPayable,
        applicationFeePaise: inPayable ? Math.round(Number(inFee || 0) * 100) : 0,
        waitlistEnabled: inWaitlist,
        status: inStatus,
      }),
    });
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not save intake." });
    else {
      setNotice({ tone: "good", text: "Admission intake and seat quota saved atomically." });
      await load();
    }
  };

  const act = async (applicationId: string, action: string, extra: Record<string, unknown> = {}) => {
    setNotice(null);
    const res = await fetch("/api/v1/staff/admissions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ applicationId, action, ...extra }),
    });
    const j = (await res.json().catch(() => ({}))) as {
      message?: string;
      trackingToken?: string;
      revokedCount?: number;
    };
    if (!res.ok) {
      setNotice({ tone: "bad", text: j.message || "Could not update application." });
      return false;
    }
    if (j.trackingToken) {
      setNotice({
        tone: "good",
        text: `New private tracking code generated (revoked ${j.revokedCount ?? 0} old code(s)). Share privately with family: ${j.trackingToken}`,
      });
    } else {
      setNotice({ tone: "good", text: "Application updated." });
    }
    await load();
    return true;
  };

  const openDocument = async (docId: string) => {
    setNotice(null);
    const res = await fetch(`/api/v1/admissions/documents?id=${encodeURIComponent(docId)}`, { credentials: "same-origin" });
    const j = (await res.json().catch(() => ({}))) as { signedUrl?: string; message?: string };
    if (!res.ok || !j.signedUrl) {
      setNotice({ tone: "bad", text: j.message || "Could not open private document." });
      return;
    }
    window.open(j.signedUrl, "_blank", "noopener,noreferrer");
  };

  const confirmEnrol = async (e: FormEvent) => {
    e.preventDefault();
    if (!enrolApp) return;
    setEnrolBusy(true);
    try {
      const ok = await act(enrolApp.id, "convert", {
        sectionId: enrolSection,
        admissionNo: enrolAdmNo.trim(),
        effectiveFrom: enrolDate,
      });
      if (ok) {
        setEnrolApp(null);
        setEnrolSection("");
        setEnrolAdmNo("");
      }
    } finally {
      setEnrolBusy(false);
    }
  };

  const openExpand = (a: ApplicationRow) => {
    if (expandedId === a.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(a.id);
    setFamilyMsg(a.family_message ?? "");
    setInternalNote(a.internal_note ?? "");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admissions"
        description="Configure open classes and seat quotas (IST times), review private documents, and hold or convert seats safely."
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("apps")}
          className={`min-h-[42px] rounded-lg px-4 text-sm font-semibold ${tab === "apps" ? "bg-[#183451] text-white" : "border border-slate-200 bg-white"}`}
        >
          Applications ({apps.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("intakes")}
          className={`min-h-[42px] rounded-lg px-4 text-sm font-semibold ${tab === "intakes" ? "bg-[#183451] text-white" : "border border-slate-200 bg-white"}`}
        >
          Intakes &amp; seat quotas ({intakes.length})
        </button>
      </div>

      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Loading admissions workspace...</div>
      ) : tab === "intakes" ? (
        <div className="space-y-5">
          {caps.canManageIntakes ? (
            <form onSubmit={saveIntake} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold text-[#183451]">Open or update class intake</h2>
                {!caps.hasAal2 && (
                  <span className="text-xs font-semibold text-amber-800">MFA (AAL2) required to save intakes.</span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-sm font-medium">School year
                  <select required value={inYear} onChange={(e) => setInYear(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2">
                    {years.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium">Class
                  <select required value={inClass} onChange={(e) => setInClass(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2">
                    {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium">Total seats
                  <input type="number" min={0} max={500} value={inSeats} onChange={(e) => setInSeats(Number(e.target.value))} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" />
                </label>
                <label className="text-sm font-medium">Status
                  <select value={inStatus} onChange={(e) => setInStatus(e.target.value as "draft" | "open" | "closed")} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2">
                    <option value="draft">Draft (hidden)</option>
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                  </select>
                </label>
                <label className="text-sm font-medium">Opens at (IST)
                  <input type="datetime-local" value={inOpensIst} onChange={(e) => setInOpensIst(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-2" />
                </label>
                <label className="text-sm font-medium">Closes at (IST)
                  <input type="datetime-local" value={inClosesIst} onChange={(e) => setInClosesIst(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-2" />
                </label>
                <label className="text-sm font-medium sm:col-span-2">Required documents (comma-separated)
                  <input value={inReqDocs} onChange={(e) => setInReqDocs(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" />
                </label>
                <label className="text-sm font-medium sm:col-span-2">Eligibility notes
                  <input value={inEligibility} onChange={(e) => setInEligibility(e.target.value)} placeholder="e.g. Age 10–12 as on 31 March" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" />
                </label>
                <label className="text-sm font-medium sm:col-span-2">Fee summary (public)
                  <input value={inFeeSummary} onChange={(e) => setInFeeSummary(e.target.value)} placeholder="e.g. Tuition as per approved fee sheet" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-6 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={inWaitlist} onChange={(e) => setInWaitlist(e.target.checked)} />
                  Allow waitlist when seats are full
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={inPayable} onChange={(e) => setInPayable(e.target.checked)} />
                  Requires application fee verification before enrolment
                </label>
                {inPayable && (
                  <label className="flex items-center gap-2">
                    Amount (INR):
                    <input type="number" min={0} value={inFee} onChange={(e) => setInFee(Number(e.target.value))} className="min-h-[38px] w-28 rounded-lg border border-slate-300 px-2" />
                  </label>
                )}
              </div>
              <button type="submit" disabled={!inYear || !inClass} className="min-h-[42px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white disabled:opacity-50">
                Save intake &amp; quota
              </button>
            </form>
          ) : (
            <InlineNotice tone="bad">Saving intakes requires admission decision or school settings permission.</InlineNotice>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f3f6fa] text-[#183451]">
                <tr>
                  <th className="px-4 py-3">Year / Class</th>
                  <th className="px-4 py-3">Window (IST)</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Seats (Held / Enrolled / Total)</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {intakes.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No admission intakes configured yet.</td></tr>
                ) : intakes.map((i) => {
                  const q = quotas.find((x) => x.academic_year_id === i.academic_year_id && x.class_id === i.class_id);
                  return (
                    <tr key={i.id}>
                      <td className="px-4 py-3 font-medium">
                        {yearName(i.academic_year_id)} · {className(i.class_id)}
                        {i.payable_on_apply && (
                          <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            ₹{(i.application_fee_paise / 100).toLocaleString("en-IN")} fee
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {i.opens_at ? formatIstDisplay(i.opens_at) : "Immediate"} → {i.closes_at ? formatIstDisplay(i.closes_at) : "Open-ended"}
                      </td>
                      <td className="px-4 py-3 capitalize">{i.status}</td>
                      <td className="px-4 py-3">{q ? `${q.held_seats} held · ${q.enrolled_seats} enrolled · ${q.total_seats} total` : "Not set"}</td>
                      <td className="px-4 py-3 text-right">
                        {caps.canManageIntakes && (
                          <button type="button" onClick={() => editExistingIntake(i)} className="min-h-[34px] rounded-lg border border-slate-300 px-3 text-xs font-semibold">
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="search"
              placeholder="Search name, ref, phone..."
              value={fQuery}
              onChange={(e) => setFQuery(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm"
            />
            <select value={fYear} onChange={(e) => setFYear(e.target.value)} aria-label="Filter year" className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-sm">
              <option value="">All school years</option>
              {years.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
            </select>
            <select value={fClass} onChange={(e) => setFClass(e.target.value)} aria-label="Filter class" className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-sm">
              <option value="">All classes</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} aria-label="Filter status" className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-sm">
              <option value="">All statuses</option>
              {["submitted", "under_review", "correction_requested", "assessment", "waitlisted", "offered", "accepted", "payment_pending", "enrolled", "declined", "expired", "withdrawn"].map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
              ))}
            </select>
          </div>

          {filteredApps.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              No matching admission applications.
            </div>
          ) : (
            filteredApps.map((a) => {
              const appDocs = docs.filter((d) => d.application_id === a.id);
              const appEvents = events.filter((ev) => ev.application_id === a.id);
              const activeOffer = offers.find((o) => o.application_id === a.id && o.status === "active") ?? null;
              const isOpen = expandedId === a.id;
              const closed = ["enrolled", "declined", "withdrawn", "expired"].includes(a.status);
              return (
                <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs text-slate-500">{a.reference_code}</p>
                      <h3 className="text-lg font-bold text-[#183451]">{a.applicant_name}</h3>
                      <p className="text-sm text-slate-600">
                        {yearName(a.academic_year_id)} · {className(a.target_class_id)} · Parent: {a.guardian_name || "—"} ({a.contact_phone})
                      </p>
                      <p className="mt-1 text-xs text-slate-500">{appDocs.length} document(s) uploaded · {a.submitted_at ? formatIstDisplay(a.submitted_at) : ""}</p>
                      {activeOffer && (
                        <p className="mt-1 text-xs font-semibold text-emerald-800">
                          Active seat offer · expires {formatIstDisplay(activeOffer.expires_at)}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <span className="inline-block rounded-full bg-[#f3f6fa] px-3 py-1 text-xs font-semibold capitalize text-[#183451]">
                        {a.status.replace(/_/g, " ")}
                      </span>
                      {a.payment_required_paise > 0 && !a.payment_verified_at && (
                        <span className="text-xs font-semibold text-amber-800">Payment verification pending (Phase 4)</span>
                      )}
                      <button type="button" onClick={() => openExpand(a)} className="min-h-[34px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-[#183451]">
                        {isOpen ? "Hide details" : "Review details & docs"}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="space-y-5 border-t border-slate-100 pt-4">
                      {/* Notes */}
                      {caps.canReview && !closed && (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <label className="text-xs font-semibold text-slate-700">
                            Message shown to family (correction instructions / update)
                            <textarea
                              rows={2}
                              value={familyMsg}
                              onChange={(e) => setFamilyMsg(e.target.value)}
                              placeholder="Write clear instructions before clicking Ask for correction..."
                              className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal"
                            />
                          </label>
                          <label className="text-xs font-semibold text-slate-700">
                            Private office note (NEVER visible to family)
                            <textarea
                              rows={2}
                              value={internalNote}
                              onChange={(e) => setInternalNote(e.target.value)}
                              className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal"
                            />
                          </label>
                        </div>
                      )}

                      {/* Action buttons strictly role-gated */}
                      <div className="flex flex-wrap gap-2">
                        {caps.canReview && !closed && (
                          <>
                            <button type="button" onClick={() => act(a.id, "review", { internalNote })} className="min-h-[36px] rounded-lg border border-slate-300 px-3 text-xs font-semibold">
                              Mark in review
                            </button>
                            <button
                              type="button"
                              onClick={() => act(a.id, "correction", { reason: familyMsg.trim(), internalNote })}
                              className="min-h-[36px] rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900"
                            >
                              Ask for correction
                            </button>
                            <button type="button" onClick={() => act(a.id, "assessment", { reason: familyMsg.trim() || undefined, internalNote })} className="min-h-[36px] rounded-lg border border-slate-300 px-3 text-xs font-semibold">
                              Assessment stage
                            </button>
                            <button type="button" onClick={() => act(a.id, "issue_link")} className="min-h-[36px] rounded-lg border border-slate-300 px-3 text-xs font-semibold">
                              Replace tracking code
                            </button>
                          </>
                        )}
                        {caps.canDecide && !closed && (
                          <>
                            <button type="button" onClick={() => act(a.id, "waitlist", { reason: familyMsg.trim() || undefined, internalNote })} className="min-h-[36px] rounded-lg border border-slate-300 px-3 text-xs font-semibold">
                              Waitlist
                            </button>
                            <button type="button" onClick={() => act(a.id, "offer", { reason: familyMsg.trim() || undefined })} className="min-h-[36px] rounded-lg bg-[#183451] px-3 text-xs font-semibold text-white">
                              Offer seat
                            </button>
                            <button type="button" onClick={() => act(a.id, "release", { releaseStatus: "declined", reason: familyMsg.trim() || undefined })} className="min-h-[36px] rounded-lg border border-red-300 px-3 text-xs font-semibold text-red-700">
                              Decline / release
                            </button>
                          </>
                        )}
                        {caps.canEnrol && (a.status === "accepted" || a.status === "payment_pending") && !a.enrolled_student_id && (
                          <button
                            type="button"
                            onClick={() => {
                              setEnrolApp(a);
                              setEnrolSection("");
                              setEnrolAdmNo("");
                              setEnrolDate(getIstToday());
                            }}
                            className="min-h-[36px] rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white"
                          >
                            Confirm enrolment…
                          </button>
                        )}
                      </div>

                      {/* Private Document Review */}
                      <div className="space-y-2">
                        <h4 className="text-sm font-semibold text-[#183451]">Submitted documents ({appDocs.length})</h4>
                        {appDocs.length === 0 ? (
                          <p className="text-xs text-slate-500">No documents uploaded yet.</p>
                        ) : (
                          <ul className="space-y-2">
                            {appDocs.map((d) => (
                              <li key={d.id} className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3 text-xs space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <span className="font-semibold capitalize">{d.doc_type.replace(/_/g, " ")}</span> (v{d.version_no}) · {d.original_filename} ·{" "}
                                    <span className="capitalize font-semibold">{d.validation_status.replace(/_/g, " ")}</span>
                                    {d.reviewer_note && <p className="mt-0.5 text-slate-600">Note: {d.reviewer_note}</p>}
                                  </div>
                                  <button type="button" onClick={() => openDocument(d.id)} className="min-h-[32px] rounded border border-[#183451] px-2.5 font-semibold text-[#183451]">
                                    View (60s link)
                                  </button>
                                </div>
                                {caps.canReview && !closed && (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <input
                                      placeholder="Reason if rejecting..."
                                      value={docNoteMap[d.id] ?? ""}
                                      onChange={(e) => setDocNoteMap((prev) => ({ ...prev, [d.id]: e.target.value }))}
                                      className="min-h-[32px] min-w-[200px] flex-1 rounded border border-slate-300 bg-white px-2"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => act(a.id, "doc_review", { documentId: d.id, validationStatus: "verified", reason: docNoteMap[d.id] || "" })}
                                      className="min-h-[32px] rounded bg-emerald-700 px-3 font-semibold text-white"
                                    >
                                      Verify
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => act(a.id, "doc_review", { documentId: d.id, validationStatus: "rejected", reason: docNoteMap[d.id] || "" })}
                                      className="min-h-[32px] rounded border border-red-300 bg-red-50 px-3 font-semibold text-red-800"
                                    >
                                      Reject &amp; ask re-upload
                                    </button>
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {/* Event Timeline */}
                      {appEvents.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-sm font-semibold text-[#183451]">Timeline</h4>
                          <ul className="space-y-1.5 text-xs">
                            {appEvents.map((ev) => (
                              <li key={ev.id} className="rounded bg-[#f3f6fa] px-3 py-2">
                                <span className="font-semibold capitalize">{ev.to_status.replace(/_/g, " ")}</span>
                                <span className="ml-2 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                  {ev.is_family_visible ? "Family visible" : "Staff only"}
                                </span>
                                {ev.reason ? ` — ${ev.reason}` : ""}
                                <span className="block text-[11px] text-slate-500">{formatIstDisplay(ev.occurred_at)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Explicit Enrolment Confirmation Modal */}
      {enrolApp && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={confirmEnrol} className="w-full max-w-md rounded-xl bg-white p-6 space-y-4 shadow-xl">
            <h2 className="text-lg font-bold text-[#183451]">Confirm student enrolment</h2>
            <p className="text-sm text-slate-600">
              Enrolling <strong>{enrolApp.applicant_name}</strong> ({enrolApp.reference_code}) into{" "}
              <strong>{className(enrolApp.target_class_id)}</strong>. Choose the exact section, official admission number, and start date.
            </p>
            {(() => {
              const availSecs = sections.filter((s) => s.class_id === enrolApp.target_class_id);
              if (availSecs.length === 0) {
                return (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                    This class has no sections configured yet.{" "}
                    <Link href="/admin/academics" className="font-semibold underline">
                      Create a section in Academics first
                    </Link>
                    .
                  </p>
                );
              }
              return (
                <>
                  <label className="block text-sm font-medium">
                    Section *
                    <select required value={enrolSection} onChange={(e) => setEnrolSection(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2">
                      <option value="">Choose a section...</option>
                      {availSecs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  <label className="block text-sm font-medium">
                    Official admission number * (preserves leading zeroes)
                    <input
                      required
                      value={enrolAdmNo}
                      onChange={(e) => setEnrolAdmNo(e.target.value)}
                      placeholder="e.g. 0042"
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 font-mono"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Effective start date (IST) *
                    <input required type="date" value={enrolDate} onChange={(e) => setEnrolDate(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                </>
              );
            })()}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEnrolApp(null)} className="min-h-[40px] rounded-lg border border-slate-300 px-4 text-sm font-semibold">
                Cancel
              </button>
              <button
                type="submit"
                disabled={enrolBusy || !enrolSection || !enrolAdmNo.trim() || !enrolDate}
                className="min-h-[40px] rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {enrolBusy ? "Enrolling..." : "Confirm & enrol"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
