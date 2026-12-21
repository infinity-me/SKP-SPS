"use client";

import { FormEvent, useEffect, useState } from "react";
import { PageHeader, InlineNotice } from "@/components/office/OfficePrimitives";

export default function StaffOperationsPage() {
  const [tab, setTab] = useState<"enquiries" | "hr" | "alumni">("enquiries");
  const [enquiries, setEnquiries] = useState<Array<Record<string, unknown>>>([]);
  const [slots, setSlots] = useState<Array<Record<string, unknown>>>([]);
  const [bookings, setBookings] = useState<Array<Record<string, unknown>>>([]);
  const [vacancies, setVacancies] = useState<Array<Record<string, unknown>>>([]);
  const [jobApps, setJobApps] = useState<Array<Record<string, unknown>>>([]);
  const [alumni, setAlumni] = useState<Array<Record<string, unknown>>>([]);
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const [slotDate, setSlotDate] = useState("");
  const [slotStart, setSlotStart] = useState("10:00");
  const [slotEnd, setSlotEnd] = useState("10:30");
  const [vacTitle, setVacTitle] = useState("");
  const [vacDept, setVacDept] = useState("Academics");
  const [vacDesc, setVacDesc] = useState("");

  const load = async (q: "enquiries" | "hr" | "alumni") => {
    setNotice(null);
    const res = await fetch(`/api/v1/staff/operations?queue=${q}`, { credentials: "same-origin" });
    if (!res.ok) {
      setNotice({ tone: "bad", text: "You do not have access to this department queue." });
      return;
    }
    const j = await (res.json() as Promise<any>);
    if (q === "enquiries") {
      setEnquiries(j.enquiries ?? []);
      setSlots(j.slots ?? []);
      setBookings(j.bookings ?? []);
    } else if (q === "hr") {
      setVacancies(j.vacancies ?? []);
      setJobApps(j.applications ?? []);
    } else {
      setAlumni(j.items ?? []);
    }
  };

  useEffect(() => {
    load(tab);
  }, [tab]);

  const addSlot = async (e: FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/v1/staff/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ kind: "visit_slot", slot_date: slotDate, starts_at: slotStart, ends_at: slotEnd, capacity: 2 }),
    });
    if (res.ok) {
      setNotice({ tone: "good", text: "Campus visit slot published." });
      load("enquiries");
    } else {
      setNotice({ tone: "bad", text: "Could not add visit slot." });
    }
  };

  const addVacancy = async (e: FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/v1/staff/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ kind: "vacancy", title: vacTitle, department: vacDept, description: vacDesc, status: "open" }),
    });
    const j = await (res.json() as Promise<any>);
    if (res.ok) {
      setVacTitle("");
      setVacDesc("");
      setNotice({ tone: "good", text: "Vacancy published on /careers." });
      load("hr");
    } else {
      setNotice({ tone: "bad", text: j.message || "Could not create vacancy." });
    }
  };

  const patchStatus = async (kind: string, id: string, status: string) => {
    const res = await fetch("/api/v1/staff/operations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ kind, id, status }),
    });
    if (res.ok) load(tab);
    else setNotice({ tone: "bad", text: "Could not update item." });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Enquiries, Visits &amp; Recruitment" description="Manage front-desk enquiries, campus visit slots, alumni consent, and HR-restricted job applications." />
      <div className="flex flex-wrap gap-2">
        {(["enquiries", "hr", "alumni"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold capitalize ${tab === t ? "bg-[#183451] text-white" : "border border-slate-200 bg-white"}`}>
            {t === "hr" ? "Careers & HR" : t}
          </button>
        ))}
      </div>
      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}

      {tab === "enquiries" && (
        <div className="space-y-6">
          <form onSubmit={addSlot} className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap gap-3 items-end">
            <label className="text-sm font-medium">Visit date<input type="date" required value={slotDate} onChange={(e) => setSlotDate(e.target.value)} className="mt-1 block min-h-[40px] rounded-lg border px-3" /></label>
            <label className="text-sm font-medium">Start<input type="time" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="mt-1 block min-h-[40px] rounded-lg border px-3" /></label>
            <label className="text-sm font-medium">End<input type="time" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} className="mt-1 block min-h-[40px] rounded-lg border px-3" /></label>
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white">Add slot</button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-semibold text-[#183451]">Enquiries ({enquiries.length})</h2>
            {enquiries.length === 0 ? <p className="text-sm text-slate-500">No enquiries yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {enquiries.map((e) => (
                  <li key={String(e.id)} className="flex flex-wrap justify-between gap-3 py-3">
                    <div>
                      <p className="font-semibold">{String(e.name)} ({String(e.reference_code)}) · {String(e.phone)}</p>
                      <p className="text-slate-600">{String(e.message)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs capitalize text-slate-500">{String(e.status)}</span>
                      {e.status !== "closed" && (
                        <button type="button" onClick={() => patchStatus("enquiry", String(e.id), "closed")} className="rounded border px-3 py-1 text-xs font-semibold">Mark closed</button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-semibold text-[#183451]">Visit slots ({slots.length}) &amp; bookings ({bookings.length})</h2>
            {bookings.length === 0 ? <p className="text-sm text-slate-500">No visit bookings yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {bookings.map((b) => (
                  <li key={String(b.id)} className="py-2">{String(b.reference_code)} — {String(b.visitor_name)} ({String(b.contact_phone)}) · {String(b.status)}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === "hr" && (
        <div className="space-y-6">
          <form onSubmit={addVacancy} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="font-semibold text-[#183451]">Post open vacancy</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input required placeholder="Job title" value={vacTitle} onChange={(e) => setVacTitle(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm" />
              <input required placeholder="Department" value={vacDept} onChange={(e) => setVacDept(e.target.value)} className="min-h-[40px] rounded-lg border px-3 text-sm" />
            </div>
            <textarea required rows={2} placeholder="Role summary & qualifications" value={vacDesc} onChange={(e) => setVacDesc(e.target.value)} className="w-full rounded-lg border p-3 text-sm" />
            <button type="submit" className="min-h-[40px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white">Publish vacancy</button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-semibold text-[#183451]">Vacancies ({vacancies.length}) &amp; Applications ({jobApps.length})</h2>
            {jobApps.length === 0 ? <p className="text-sm text-slate-500">No job applications received yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {jobApps.map((a) => (
                  <li key={String(a.id)} className="flex flex-wrap justify-between gap-2 py-3">
                    <div>
                      <p className="font-semibold">{String(a.applicant_name)} ({String(a.reference_code)})</p>
                      <p className="text-xs text-slate-600">{String(a.contact_phone)} · {String(a.status)}</p>
                    </div>
                    <button type="button" onClick={() => patchStatus("job_application", String(a.id), "under_review")} className="rounded border px-3 py-1 text-xs font-semibold">Move to review</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === "alumni" && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-semibold text-[#183451]">Alumni registrations ({alumni.length})</h2>
          {alumni.length === 0 ? <p className="text-sm text-slate-500">No alumni registrations yet.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {alumni.map((a) => (
                <li key={String(a.id)} className="flex flex-wrap justify-between gap-2 py-3">
                  <span>{String(a.full_name)} · Batch {String(a.graduation_year)} · Public consent: {a.consent_public_listing ? "Yes" : "No"}</span>
                  <button type="button" onClick={() => patchStatus("alumni", String(a.id), "approved")} className="rounded border px-3 py-1 text-xs font-semibold">Approve</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
