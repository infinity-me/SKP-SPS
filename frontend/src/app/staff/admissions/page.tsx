"use client";

import { FormEvent, useEffect, useState } from "react";
import { PageHeader, InlineNotice } from "@/components/office/OfficePrimitives";

interface ApplicationRow {
  id: string;
  reference_code: string;
  applicant_name: string;
  guardian_name: string | null;
  contact_phone: string;
  target_class_id: string;
  status: string;
  submitted_at: string | null;
  payment_required_paise: number;
  payment_verified_at: string | null;
  enrolled_student_id: string | null;
}

interface YearRef { id: string; code: string; is_active: boolean }
interface ClassRef { id: string; name: string }
interface SectionRef { id: string; class_id: string; name: string }
interface IntakeRow { id: string; academic_year_id: string; class_id: string; status: string; closes_at: string | null }
interface QuotaRow { academic_year_id: string; class_id: string; total_seats: number; held_seats: number; enrolled_seats: number }

export default function StaffAdmissionsPage() {
  const [tab, setTab] = useState<"apps" | "intakes">("apps");
  const [apps, setApps] = useState<ApplicationRow[]>([]);
  const [intakes, setIntakes] = useState<IntakeRow[]>([]);
  const [quotas, setQuotas] = useState<QuotaRow[]>([]);
  const [years, setYears] = useState<YearRef[]>([]);
  const [classes, setClasses] = useState<ClassRef[]>([]);
  const [sections, setSections] = useState<SectionRef[]>([]);
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const [inYear, setInYear] = useState("");
  const [inClass, setInClass] = useState("");
  const [inSeats, setInSeats] = useState(30);
  const [inStatus, setInStatus] = useState<"draft" | "open" | "closed">("open");
  const [inFee, setInFee] = useState(0);

  const load = async () => {
    const res = await fetch("/api/v1/staff/admissions", { credentials: "same-origin" });
    if (!res.ok) {
      setNotice({ tone: "bad", text: "You do not have access to admissions records." });
      return;
    }
    const j = await (res.json() as Promise<any>);
    setApps(j.applications ?? []);
    setIntakes(j.intakes ?? []);
    setQuotas(j.quotas ?? []);
    setYears(j.academicYears ?? []);
    setClasses(j.classes ?? []);
    setSections(j.sections ?? []);
    if (!inYear && j.academicYears?.[0]) setInYear(j.academicYears[0].id);
    if (!inClass && j.classes?.[0]) setInClass(j.classes[0].id);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const className = (id: string) => classes.find((c) => c.id === id)?.name ?? "Class";
  const yearName = (id: string) => years.find((y) => y.id === id)?.code ?? "Year";

  const saveIntake = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch("/api/v1/staff/admissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        kind: "intake",
        academicYearId: inYear,
        classId: inClass,
        totalSeats: Number(inSeats),
        status: inStatus,
        payableOnApply: inFee > 0,
        applicationFeePaise: Math.round(inFee * 100),
      }),
    });
    const j = await (res.json() as Promise<any>);
    if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not save intake." });
    else {
      setNotice({ tone: "good", text: "Admission intake and seat quota updated." });
      load();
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
    const j = await (res.json() as Promise<any>);
    if (!res.ok) setNotice({ tone: "bad", text: j.message || "Could not update application." });
    else {
      if (j.trackingToken) {
        setNotice({ tone: "good", text: `New private tracking code generated (share safely with family): ${j.trackingToken}` });
      } else {
        setNotice({ tone: "good", text: "Application updated." });
      }
      load();
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admissions"
        description="Configure open classes and seat quotas, review applications safely, and hold seats without double-booking."
      />

      <div className="flex gap-2">
        <button type="button" onClick={() => setTab("apps")} className={`min-h-[42px] rounded-lg px-4 text-sm font-semibold ${tab === "apps" ? "bg-[#183451] text-white" : "border border-slate-200 bg-white"}`}>Applications ({apps.length})</button>
        <button type="button" onClick={() => setTab("intakes")} className={`min-h-[42px] rounded-lg px-4 text-sm font-semibold ${tab === "intakes" ? "bg-[#183451] text-white" : "border border-slate-200 bg-white"}`}>Intakes &amp; seat quotas ({intakes.length})</button>
      </div>

      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}

      {tab === "intakes" ? (
        <div className="space-y-5">
          <form onSubmit={saveIntake} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-semibold text-[#183451]">Open or update class intake</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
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
              <label className="text-sm font-medium">App fee (INR)
                <input type="number" min={0} value={inFee} onChange={(e) => setInFee(Number(e.target.value))} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3" />
              </label>
              <label className="text-sm font-medium">Status
                <select value={inStatus} onChange={(e) => setInStatus(e.target.value as "draft" | "open" | "closed")} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2">
                  <option value="draft">Draft</option>
                  <option value="open">Open</option>
                  <option value="closed">Closed</option>
                </select>
              </label>
            </div>
            <button type="submit" className="min-h-[42px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">Save intake</button>
          </form>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f3f6fa] text-[#183451]">
                <tr><th className="px-4 py-3">Year / Class</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Seats (Held / Enrolled / Total)</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {intakes.length === 0 ? (
                  <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-500">No admission intakes configured yet.</td></tr>
                ) : intakes.map((i) => {
                  const q = quotas.find((x) => x.academic_year_id === i.academic_year_id && x.class_id === i.class_id);
                  return (
                    <tr key={i.id}>
                      <td className="px-4 py-3 font-medium">{yearName(i.academic_year_id)} · {className(i.class_id)}</td>
                      <td className="px-4 py-3 capitalize">{i.status}</td>
                      <td className="px-4 py-3">{q ? `${q.held_seats} held · ${q.enrolled_seats} enrolled · ${q.total_seats} total` : "Not set"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {apps.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              No admission applications received yet.
            </div>
          ) : apps.map((a) => {
            const availSecs = sections.filter((s) => s.class_id === a.target_class_id);
            return (
              <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-slate-500">{a.reference_code}</p>
                    <h3 className="text-lg font-bold text-[#183451]">{a.applicant_name}</h3>
                    <p className="text-sm text-slate-600">{className(a.target_class_id)} · Parent: {a.guardian_name || "—"} ({a.contact_phone})</p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block rounded-full bg-[#f3f6fa] px-3 py-1 text-xs font-semibold capitalize text-[#183451]">{a.status.replace("_", " ")}</span>
                    {a.payment_required_paise > 0 && !a.payment_verified_at && (
                      <p className="mt-1 text-xs font-semibold text-amber-800">Payment verification pending</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => act(a.id, "review")} className="min-h-[36px] rounded-lg border border-slate-300 px-3 text-xs font-semibold">Mark in review</button>
                  <button type="button" onClick={() => act(a.id, "correction", { reason: "Please review and upload updated documents." })} className="min-h-[36px] rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900">Ask for correction</button>
                  <button type="button" onClick={() => act(a.id, "waitlist")} className="min-h-[36px] rounded-lg border border-slate-300 px-3 text-xs font-semibold">Waitlist</button>
                  <button type="button" onClick={() => act(a.id, "offer")} className="min-h-[36px] rounded-lg bg-[#183451] px-3 text-xs font-semibold text-white">Offer seat</button>
                  <button type="button" onClick={() => act(a.id, "release", { releaseStatus: "declined" })} className="min-h-[36px] rounded-lg border border-red-300 px-3 text-xs font-semibold text-red-700">Decline / release</button>
                  <button type="button" onClick={() => act(a.id, "issue_link")} className="min-h-[36px] rounded-lg border border-slate-300 px-3 text-xs font-semibold">New tracking code</button>
                  {(a.status === "accepted" || a.status === "payment_pending") && !a.enrolled_student_id && availSecs[0] && (
                    <button
                      type="button"
                      onClick={() => act(a.id, "convert", { sectionId: availSecs[0].id, admissionNo: a.reference_code.replace("APP-", "ADM-"), effectiveFrom: new Date().toISOString().slice(0, 10) })}
                      className="min-h-[36px] rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white"
                    >
                      Enrol student
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
