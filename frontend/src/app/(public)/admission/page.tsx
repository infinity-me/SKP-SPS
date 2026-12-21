"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Upload, Printer, Search, Info } from "lucide-react";

interface IntakeItem {
  id: string;
  academicYearCode: string;
  className: string;
  opensAt: string | null;
  closesAt: string | null;
  eligibility: string | null;
  feeSummary: string | null;
  payableOnApply: boolean;
  applicationFeePaise: number;
  capacityState: "open" | "full" | "waitlist" | "closed" | "upcoming";
}

interface StatusRecord {
  referenceCode: string;
  applicantName: string;
  className: string;
  status: string;
  submittedAt: string | null;
  familyMessage: string | null;
  paymentPending: boolean;
  timeline: Array<{ to_status: string; reason: string | null; occurred_at: string }>;
  documents: Array<{ id: string; doc_type: string; original_filename: string; validation_status: string; reviewer_note: string | null; version_no: number }>;
}

const STATUS_LABELS: Record<string, string> = {
  submitted: "Received",
  under_review: "Under review",
  correction_requested: "Correction requested",
  assessment: "Interaction / assessment scheduled",
  offered: "Seat offered",
  waitlisted: "On waiting list",
  accepted: "Offer accepted",
  payment_pending: "Payment verification pending",
  enrolled: "Enrolled",
  expired: "Offer expired",
  declined: "Closed / declined",
  withdrawn: "Withdrawn",
};

export default function AdmissionPage() {
  const [tab, setTab] = useState<"apply" | "status">("apply");
  const [intakes, setIntakes] = useState<IntakeItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Application form
  const [intakeId, setIntakeId] = useState("");
  const [applicantName, setApplicantName] = useState("");
  const [applicantDob, setApplicantDob] = useState("");
  const [gender, setGender] = useState("");
  const [previousSchool, setPreviousSchool] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [address, setAddress] = useState("");
  const [declaration, setDeclaration] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ referenceCode: string; statusAccessToken: string; deliveryNote: string; paymentPending: boolean } | null>(null);

  // Status check
  const [refInput, setRefInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [record, setRecord] = useState<StatusRecord | null>(null);
  const [docType, setDocType] = useState("birth_certificate");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docMsg, setDocMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/admissions/intakes")
      .then((res) => (res.ok ? (res.json() as Promise<any>) : { intakes: [] }))
      .then((json) => {
        const list = (json.intakes ?? []) as IntakeItem[];
        setIntakes(list);
        const firstOpen = list.find((i) => i.capacityState === "open" || i.capacityState === "waitlist");
        if (firstOpen) setIntakeId(firstOpen.id);
      })
      .catch(() => setIntakes([]))
      .finally(() => setLoading(false));
  }, []);

  const openList = intakes.filter((i) => i.capacityState === "open" || i.capacityState === "waitlist");
  const selectedIntake = intakes.find((i) => i.id === intakeId);

  const submitApp = async (e: FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/admissions/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intakeId,
          applicantName,
          applicantDob,
          ...(gender ? { gender } : {}),
          previousSchool,
          guardianName,
          contactPhone,
          contactEmail,
          address,
          declarationAccepted: declaration,
        }),
      });
      const json = await (res.json() as Promise<any>);
      if (!res.ok) {
        setFormErr(json.message || "Please check all required fields.");
      } else {
        setReceipt({
          referenceCode: json.referenceCode,
          statusAccessToken: json.statusAccessToken,
          deliveryNote: json.deliveryNote,
          paymentPending: Boolean(json.paymentPending),
        });
      }
    } catch {
      setFormErr("Network issue. Please try submitting again.");
    } finally {
      setSubmitting(false);
    }
  };

  const checkStatus = async (action: "view" | "resubmit" | "accept_offer" | "decline_offer" = "view") => {
    setStatusErr(null);
    setStatusLoading(true);
    try {
      const res = await fetch("/api/v1/admissions/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referenceCode: refInput.trim(), accessToken: tokenInput.trim(), action }),
      });
      const json = await (res.json() as Promise<any>);
      if (!res.ok) {
        setRecord(null);
        setStatusErr(json.message || "Could not verify those details.");
      } else {
        setRecord(json.application);
      }
    } catch {
      setStatusErr("Network error while checking status.");
    } finally {
      setStatusLoading(false);
    }
  };

  const uploadDoc = async (e: FormEvent) => {
    e.preventDefault();
    if (!docFile || !record) return;
    setDocMsg("Uploading document securely...");
    const fd = new FormData();
    fd.append("referenceCode", refInput.trim() || record.referenceCode);
    fd.append("accessToken", tokenInput.trim());
    fd.append("docType", docType);
    fd.append("file", docFile);
    try {
      const res = await fetch("/api/v1/admissions/documents", { method: "POST", body: fd });
      const json = await (res.json() as Promise<any>);
      if (!res.ok) setDocMsg(json.message || "Upload failed.");
      else {
        setDocMsg("Document uploaded privately and queued for office review.");
        setDocFile(null);
        await checkStatus("view");
      }
    } catch {
      setDocMsg("Upload failed due to a network error.");
    }
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">Admissions</h1>
            <p className="mt-2 text-slate-600">
              Review open classes below, submit an application, or check your private application status.
            </p>
          </div>
          <div className="flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setTab("apply")}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold ${tab === "apply" ? "bg-[#183451] text-white" : "text-slate-700"}`}
            >
              Open intakes &amp; apply
            </button>
            <button
              type="button"
              onClick={() => setTab("status")}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold ${tab === "status" ? "bg-[#183451] text-white" : "text-slate-700"}`}
            >
              Check status
            </button>
          </div>
        </div>

        {tab === "apply" ? (
          loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Checking configured admissions...</div>
          ) : openList.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 space-y-4">
              <div className="flex items-start gap-3">
                <Info className="h-6 w-6 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <div>
                  <h2 className="font-heading text-xl font-bold text-[#183451]">No online intake is open right now</h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700">
                    The school office has not opened an online admission window for the current
                    session yet. You can send an admission enquiry or book a campus visit below.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 pt-2">
                <Link href="/contact" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
                  Send an Admission Enquiry
                </Link>
                <Link href="/visit" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
                  Book a Campus Visit
                </Link>
              </div>
            </div>
          ) : receipt ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 space-y-4 text-emerald-950">
              <div className="flex items-center justify-between gap-4">
                <p className="flex items-center gap-2 text-lg font-bold">
                  <CheckCircle2 className="h-6 w-6 text-emerald-700" aria-hidden="true" />
                  Application received
                </p>
                <button type="button" onClick={() => window.print()} className="print:hidden inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-700 px-3 text-sm font-semibold">
                  <Printer className="h-4 w-4" aria-hidden="true" /> Print
                </button>
              </div>
              <p className="text-sm">Save <strong>both</strong> values below privately. Neither your name nor phone alone can open your file.</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-300 bg-white p-3">
                  <p className="text-xs text-slate-500">Application reference</p>
                  <p className="font-mono text-lg font-bold text-[#183451]">{receipt.referenceCode}</p>
                </div>
                <div className="rounded-lg border border-emerald-300 bg-white p-3">
                  <p className="text-xs text-slate-500">Private tracking code (valid 30 days)</p>
                  <p className="break-all font-mono text-xs font-bold text-[#183451]">{receipt.statusAccessToken}</p>
                </div>
              </div>
              {receipt.paymentPending && (
                <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                  <strong>Payment verification pending:</strong> Online payment verification opens in a future release. Any required fee is verified directly by the school office before enrolment.
                </p>
              )}
              <p className="text-sm">{receipt.deliveryNote}</p>
              <button
                type="button"
                onClick={() => {
                  setRefInput(receipt.referenceCode);
                  setTokenInput(receipt.statusAccessToken);
                  setTab("status");
                }}
                className="min-h-[44px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white"
              >
                Upload documents &amp; track status
              </button>
            </div>
          ) : (
            <form onSubmit={submitApp} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
              {formErr && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{formErr}</p>
              )}
              <fieldset className="space-y-3">
                <legend className="font-heading text-lg font-bold text-[#183451]">1. Choose school year &amp; class</legend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {openList.map((i) => (
                    <label key={i.id} className={`cursor-pointer rounded-xl border p-4 ${intakeId === i.id ? "border-[#183451] bg-[#f3f6fa]" : "border-slate-200"}`}>
                      <div className="flex items-center gap-2">
                        <input type="radio" name="intake" checked={intakeId === i.id} onChange={() => setIntakeId(i.id)} />
                        <span className="font-semibold text-[#183451]">{i.className} ({i.academicYearCode})</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {i.capacityState === "waitlist" ? "Currently accepting waitlist applications" : "Open"}
                        {i.closesAt ? ` · Closes ${new Date(i.closesAt).toLocaleDateString("en-IN")}` : ""}
                      </p>
                      {i.eligibility && <p className="mt-1 text-xs text-slate-600">{i.eligibility}</p>}
                      {i.feeSummary && <p className="mt-1 text-xs font-medium text-[#183451]">{i.feeSummary}</p>}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-4 border-t border-slate-100 pt-5">
                <legend className="font-heading text-lg font-bold text-[#183451]">2. Applicant details</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">
                    Student full name *
                    <input required value={applicantName} onChange={(e) => setApplicantName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium">
                    Date of birth *
                    <input required type="date" value={applicantDob} onChange={(e) => setApplicantDob(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium">
                    Gender (optional)
                    <select value={gender} onChange={(e) => setGender(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3">
                      <option value="">Prefer not to say</option>
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label className="block text-sm font-medium">
                    Previous school (if any)
                    <input value={previousSchool} onChange={(e) => setPreviousSchool(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                </div>
              </fieldset>

              <fieldset className="space-y-4 border-t border-slate-100 pt-5">
                <legend className="font-heading text-lg font-bold text-[#183451]">3. Parent / guardian &amp; contact</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">
                    Parent / guardian name *
                    <input required value={guardianName} onChange={(e) => setGuardianName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium">
                    Phone number *
                    <input required type="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium sm:col-span-2">
                    Email (optional)
                    <input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium sm:col-span-2">
                    Home address *
                    <textarea required rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3" />
                  </label>
                </div>
              </fieldset>

              <fieldset className="space-y-3 border-t border-slate-100 pt-5">
                <legend className="font-heading text-lg font-bold text-[#183451]">4. Declaration &amp; submit</legend>
                {selectedIntake?.payableOnApply && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                    An application fee of ₹{(selectedIntake.applicationFeePaise / 100).toLocaleString("en-IN")} applies. No online payment is taken here — the school office handles verification before enrolment.
                  </p>
                )}
                <label className="flex items-start gap-2.5 text-sm text-slate-700">
                  <input type="checkbox" required checked={declaration} onChange={(e) => setDeclaration(e.target.checked)} className="mt-1" />
                  <span>I confirm the details above are accurate and understand that submitting this application does not guarantee a seat until the school issues an offer.</span>
                </label>
                <button
                  type="submit"
                  disabled={submitting || !intakeId}
                  className="min-h-[48px] rounded-lg bg-[#183451] px-6 text-base font-semibold text-white hover:bg-[#10263d] disabled:opacity-60"
                >
                  {submitting ? "Submitting..." : "Submit Application"}
                </button>
              </fieldset>
            </form>
          )
        ) : (
          <div className="space-y-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                checkStatus("view");
              }}
              className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
            >
              <h2 className="font-heading text-lg font-bold text-[#183451]">Track your application securely</h2>
              <p className="text-sm text-slate-600">
                Both your reference code and private tracking code are required. If you lost your tracking code, contact the school office for a fresh link.
              </p>
              {statusErr && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{statusErr}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  Reference code
                  <input required value={refInput} onChange={(e) => setRefInput(e.target.value)} placeholder="APP-XXX-XXX" className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono" />
                </label>
                <label className="block text-sm font-medium">
                  Private tracking code
                  <input required value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono text-xs" />
                </label>
              </div>
              <button type="submit" disabled={statusLoading} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
                <Search className="h-4 w-4" aria-hidden="true" />
                {statusLoading ? "Checking..." : "View status"}
              </button>
            </form>

            {record && (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-slate-500">{record.referenceCode}</p>
                    <h3 className="font-heading text-2xl font-bold text-[#183451]">{record.applicantName}</h3>
                    <p className="text-sm text-slate-600">{record.className}</p>
                  </div>
                  <span className="rounded-full bg-[#f3f6fa] border border-[#183451]/20 px-4 py-1.5 text-sm font-semibold text-[#183451]">
                    {STATUS_LABELS[record.status] || record.status}
                  </span>
                </div>

                {record.familyMessage && (
                  <p className="rounded-lg bg-[#f3f6fa] p-4 text-sm text-[#172b40]">{record.familyMessage}</p>
                )}

                {record.status === "offered" && (
                  <div className="flex flex-wrap gap-3">
                    <button type="button" onClick={() => checkStatus("accept_offer")} className="min-h-[44px] rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white">Accept offer</button>
                    <button type="button" onClick={() => checkStatus("decline_offer")} className="min-h-[44px] rounded-lg border border-red-300 px-5 text-sm font-semibold text-red-700">Decline offer</button>
                  </div>
                )}

                {record.status === "correction_requested" && (
                  <button type="button" onClick={() => checkStatus("resubmit")} className="min-h-[44px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
                    Confirm corrections &amp; resubmit
                  </button>
                )}

                <form onSubmit={uploadDoc} className="space-y-3 border-t border-slate-100 pt-5">
                  <h4 className="font-semibold text-[#183451] flex items-center gap-2">
                    <Upload className="h-4 w-4 text-[#c59b27]" aria-hidden="true" />
                    Upload private supporting document (PDF, JPG, PNG, WebP — max 5 MB)
                  </h4>
                  <div className="flex flex-wrap gap-3 items-center">
                    <select value={docType} onChange={(e) => setDocType(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm">
                      <option value="birth_certificate">Birth certificate</option>
                      <option value="transfer_certificate">Transfer certificate</option>
                      <option value="previous_marksheet">Previous marksheet</option>
                      <option value="passport_photo">Passport photo</option>
                      <option value="address_proof">Address proof</option>
                      <option value="other">Other document</option>
                    </select>
                    <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} className="text-sm" />
                    <button type="submit" disabled={!docFile} className="min-h-[44px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white disabled:opacity-50">
                      Upload
                    </button>
                  </div>
                  {docMsg && <p className="text-sm text-slate-700">{docMsg}</p>}
                  {record.documents.length > 0 && (
                    <ul className="space-y-1 text-sm text-slate-700">
                      {record.documents.map((d) => (
                        <li key={d.id}>
                          • {d.original_filename} — <span className="capitalize">{d.validation_status.replace("_", " ")}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </form>

                {record.timeline.length > 0 && (
                  <div className="border-t border-slate-100 pt-5">
                    <h4 className="mb-2 font-semibold text-[#183451]">Updates</h4>
                    <ul className="space-y-2 text-sm">
                      {record.timeline.map((ev, i) => (
                        <li key={i} className="rounded-lg bg-[#f3f6fa] px-3 py-2">
                          <span className="font-semibold">{STATUS_LABELS[ev.to_status] || ev.to_status}</span>
                          {ev.reason ? ` — ${ev.reason}` : ""}
                          <span className="block text-xs text-slate-500">{new Date(ev.occurred_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
