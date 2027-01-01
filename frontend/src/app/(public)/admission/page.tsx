"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Upload, Printer, Search, Info, Eye } from "lucide-react";
import { usePublicLocale } from "@/context/PublicLocaleContext";
import { usePublicCapabilities } from "@/context/PublicCapabilitiesContext";
import { PREVIEW_UNAVAILABLE_COPY } from "@/lib/preview-policy";
import { formatIstDisplay } from "@/lib/cms/ist";
import { ApplicantFeePanel } from "@/components/public/ApplicantFeePanel";

interface IntakeItem {
  id: string;
  academicYearCode: string;
  className: string;
  opensAt: string | null;
  closesAt: string | null;
  eligibility: string | null;
  requiredDocs: string[];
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
  requiredDocs: string[];
  offerExpiresAt: string | null;
  timeline: Array<{ to_status: string; reason: string | null; occurred_at: string }>;
  documents: Array<{
    id: string;
    doc_type: string;
    original_filename: string;
    validation_status: string;
    reviewer_note: string | null;
    version_no: number;
  }>;
}

const STATUS_LABELS_EN: Record<string, string> = {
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

const STATUS_LABELS_HI: Record<string, string> = {
  submitted: "प्राप्त हुआ",
  under_review: "समीक्षाधीन",
  correction_requested: "सुधार आवश्यक",
  assessment: "साक्षात्कार / मूल्यांकन",
  offered: "सीट प्रस्तावित",
  waitlisted: "प्रतीक्षा सूची में",
  accepted: "प्रस्ताव स्वीकार",
  payment_pending: "शुल्क सत्यापन लंबित",
  enrolled: "नामांकित",
  expired: "प्रस्ताव समाप्त",
  declined: "बंद / अस्वीकृत",
  withdrawn: "वापस लिया गया",
};

function makeClientRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function AdmissionPage() {
  const { informationalPreview } = usePublicCapabilities();
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const statusLabels = hi ? STATUS_LABELS_HI : STATUS_LABELS_EN;

  const [tab, setTab] = useState<"apply" | "status">("apply");
  const [intakes, setIntakes] = useState<IntakeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);

  // In-memory only — NEVER persist student PII in localStorage or URL params!
  const [clientRequestId, setClientRequestId] = useState<string>(() => makeClientRequestId());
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
  const [receipt, setReceipt] = useState<{
    referenceCode: string;
    statusAccessToken: string | null;
    deliveryNote: string;
    paymentPending: boolean;
  } | null>(null);

  // Status check
  const [refInput, setRefInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [resubmitNote, setResubmitNote] = useState("");
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [record, setRecord] = useState<StatusRecord | null>(null);
  const [docType, setDocType] = useState("birth_certificate");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docMsg, setDocMsg] = useState<string | null>(null);

  const loadIntakes = () => {
    setLoading(true);
    setLoadErr(false);
    fetch("/api/v1/admissions/intakes")
      .then((res) => (res.ok ? (res.json() as Promise<{ intakes?: IntakeItem[] }>) : Promise.reject(new Error("failed"))))
      .then((json) => {
        const list = json.intakes ?? [];
        setIntakes(list);
        const firstOpen = list.find((i) => i.capacityState === "open" || i.capacityState === "waitlist");
        if (firstOpen) setIntakeId(firstOpen.id);
      })
      .catch(() => {
        setIntakes([]);
        setLoadErr(true);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (informationalPreview) {
      setLoading(false);
      return;
    }
    loadIntakes();
  }, [informationalPreview]);

  const openList = intakes.filter((i) => i.capacityState === "open" || i.capacityState === "waitlist");
  const upcomingList = intakes.filter((i) => i.capacityState === "upcoming");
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
          clientRequestId,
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
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        referenceCode?: string;
        statusAccessToken?: string | null;
        deliveryNote?: string;
        paymentPending?: boolean;
      };
      if (!res.ok) {
        setFormErr(json.message || (hi ? "कृपया सभी आवश्यक विवरण जाँचें।" : "Please check all required fields."));
      } else {
        setReceipt({
          referenceCode: json.referenceCode || "",
          statusAccessToken: json.statusAccessToken ?? null,
          deliveryNote: json.deliveryNote || "",
          paymentPending: Boolean(json.paymentPending),
        });
        setClientRequestId(makeClientRequestId());
      }
    } catch {
      setFormErr(hi ? "नेटवर्क समस्या। कृपया पुनः प्रयास करें (दोहरी प्रविष्टि नहीं बनेगी)।" : "Network issue. Please try submitting again (retries will not create a duplicate).");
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
        body: JSON.stringify({
          referenceCode: refInput.trim(),
          accessToken: tokenInput.trim(),
          action,
          ...(action === "resubmit" && resubmitNote.trim() ? { note: resubmitNote.trim() } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        application?: StatusRecord;
      };
      if (!res.ok) {
        if (action === "view") setRecord(null);
        setStatusErr(json.message || (hi ? "विवरण सत्यापित नहीं हो सका।" : "Could not verify those details."));
      } else if (json.application) {
        setRecord(json.application);
        if (action === "resubmit") setResubmitNote("");
      }
    } catch {
      setStatusErr(hi ? "स्थिति जाँचते समय नेटवर्क समस्या आई।" : "Network error while checking status.");
    } finally {
      setStatusLoading(false);
    }
  };

  const uploadDoc = async (e: FormEvent) => {
    e.preventDefault();
    if (!docFile || !record) return;
    setDocMsg(hi ? "दस्तावेज़ सुरक्षित रूप से अपलोड हो रहा है..." : "Uploading document securely...");
    const fd = new FormData();
    fd.append("referenceCode", refInput.trim() || record.referenceCode);
    fd.append("accessToken", tokenInput.trim());
    fd.append("docType", docType);
    fd.append("file", docFile);
    try {
      const res = await fetch("/api/v1/admissions/documents", { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) setDocMsg(json.message || (hi ? "अपलोड विफल हुआ।" : "Upload failed."));
      else {
        setDocMsg(hi ? "दस्तावेज़ निजी रूप से अपलोड हो गया और कार्यालय समीक्षा हेतु भेजा गया।" : "Document uploaded privately and queued for office review.");
        setDocFile(null);
        await checkStatus("view");
      }
    } catch {
      setDocMsg(hi ? "नेटवर्क त्रुटि के कारण अपलोड विफल।" : "Upload failed due to a network error.");
    }
  };

  const openOwnDoc = async (docId: string) => {
    if (!record) return;
    const res = await fetch("/api/v1/admissions/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "signed_url",
        referenceCode: refInput.trim() || record.referenceCode,
        accessToken: tokenInput.trim(),
        docId,
      }),
    });
    const j = (await res.json().catch(() => ({}))) as { signedUrl?: string; message?: string };
    if (res.ok && j.signedUrl) {
      window.open(j.signedUrl, "_blank", "noopener,noreferrer");
    } else {
      setDocMsg(j.message || (hi ? "दस्तावेज़ नहीं खुल सका।" : "Could not open document."));
    }
  };

  if (informationalPreview) {
    return (
      <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
        <div className="mx-auto max-w-4xl space-y-6">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">
              {hi ? "प्रवेश जानकारी (Admissions)" : "Admissions Information"}
            </h1>
            <p className="mt-2 text-slate-600">
              {hi
                ? "ऑनलाइन आवेदन फ़िलहाल उपलब्ध नहीं हैं।"
                : "Online applications are currently unavailable."}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm leading-relaxed text-amber-950">
            <p>{hi ? PREVIEW_UNAVAILABLE_COPY.admissions.hi : PREVIEW_UNAVAILABLE_COPY.admissions.en}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/contact"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white"
            >
              {hi ? "कार्यालय व दिशा-निर्देश" : "Office & Directions"}
            </Link>
            <Link
              href="/fees"
              className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-[#183451]"
            >
              {hi ? "शुल्क जानकारी" : "Fee Information"}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "प्रवेश (Admissions)" : "Admissions"}</h1>
            <p className="mt-2 text-slate-600">
              {hi
                ? "खुली कक्षाएँ देखें, आवेदन जमा करें या अपने निजी कोड से स्थिति जाँचें।"
                : "Review open classes below, submit an application, or check your private application status."}
            </p>
          </div>
          <div className="flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setTab("apply")}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold ${tab === "apply" ? "bg-[#183451] text-white" : "text-slate-700"}`}
            >
              {hi ? "खुले प्रवेश व आवेदन" : "Open intakes & apply"}
            </button>
            <button
              type="button"
              onClick={() => setTab("status")}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold ${tab === "status" ? "bg-[#183451] text-white" : "text-slate-700"}`}
            >
              {hi ? "स्थिति जाँचें" : "Check status"}
            </button>
          </div>
        </div>

        {tab === "apply" ? (
          loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              {hi ? "प्रवेश सत्र जाँचे जा रहे हैं..." : "Checking configured admissions..."}
            </div>
          ) : loadErr ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
              {hi ? "अभी प्रवेश जानकारी लोड नहीं हो सकी।" : "Could not load admission intakes right now."}
              <button type="button" onClick={loadIntakes} className="ml-3 font-semibold underline">
                {hi ? "पुनः प्रयास करें" : "Try again"}
              </button>
            </div>
          ) : openList.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 space-y-4">
              <div className="flex items-start gap-3">
                <Info className="h-6 w-6 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <div>
                  <h2 className="font-heading text-xl font-bold text-[#183451]">
                    {hi ? "अभी कोई ऑनलाइन प्रवेश खुला नहीं है" : "No online intake is open right now"}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700">
                    {hi
                      ? "विद्यालय कार्यालय द्वारा वर्तमान सत्र के लिए अभी ऑनलाइन प्रवेश नहीं खोला गया है। आप नीचे से पूछताछ भेज सकते हैं या विद्यालय भ्रमण बुक कर सकते हैं।"
                      : "The school office has not opened an online admission window for the current session yet. You can send an admission enquiry or book a campus visit below."}
                  </p>
                </div>
              </div>
              {upcomingList.length > 0 && (
                <div className="rounded-lg bg-[#f3f6fa] p-4 text-sm">
                  <p className="font-semibold text-[#183451]">{hi ? "आगामी प्रवेश तिथियाँ" : "Upcoming intakes"}</p>
                  <ul className="mt-1 space-y-1 text-slate-700">
                    {upcomingList.map((u) => (
                      <li key={u.id}>
                        • {u.className} ({u.academicYearCode}) — {u.opensAt ? formatIstDisplay(u.opensAt) : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap gap-3 pt-2">
                <Link href="/contact" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
                  {hi ? "प्रवेश पूछताछ भेजें" : "Send an Admission Enquiry"}
                </Link>
                <Link href="/visit" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
                  {hi ? "विद्यालय भ्रमण बुक करें" : "Book a Campus Visit"}
                </Link>
              </div>
            </div>
          ) : receipt ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 space-y-4 text-emerald-950">
              <div className="flex items-center justify-between gap-4">
                <p className="flex items-center gap-2 text-lg font-bold">
                  <CheckCircle2 className="h-6 w-6 text-emerald-700" aria-hidden="true" />
                  {hi ? "आवेदन प्राप्त हुआ" : "Application received"}
                </p>
                <button type="button" onClick={() => window.print()} className="print:hidden inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-700 px-3 text-sm font-semibold">
                  <Printer className="h-4 w-4" aria-hidden="true" /> {hi ? "प्रिंट करें" : "Print"}
                </button>
              </div>
              <p className="text-sm">
                {hi
                  ? "नीचे दिए दोनों कोड सुरक्षित रखें। केवल नाम या फ़ोन से फ़ाइल नहीं खुलेगी।"
                  : "Save both values below privately. Neither your name nor phone alone can open your file."}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-300 bg-white p-3">
                  <p className="text-xs text-slate-500">{hi ? "आवेदन संदर्भ संख्या" : "Application reference"}</p>
                  <p className="font-mono text-lg font-bold text-[#183451]">{receipt.referenceCode}</p>
                </div>
                {receipt.statusAccessToken && (
                  <div className="rounded-lg border border-emerald-300 bg-white p-3">
                    <p className="text-xs text-slate-500">{hi ? "निजी ट्रैकिंग कोड (30 दिन मान्य)" : "Private tracking code (valid 30 days)"}</p>
                    <p className="break-all font-mono text-xs font-bold text-[#183451]">{receipt.statusAccessToken}</p>
                  </div>
                )}
              </div>
              {receipt.paymentPending && (
                <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                  <strong>{hi ? "शुल्क सत्यापन लंबित:" : "Payment verification pending:"}</strong>{" "}
                  {hi
                    ? "ऑनलाइन भुगतान सत्यापन आगामी चरण में खुलेगा। नामांकन से पहले विद्यालय कार्यालय शुल्क सत्यापित करेगा।"
                    : "Online payment verification opens in a future release. Any required fee is verified directly by the school office before enrolment."}
                </p>
              )}
              <p className="text-sm">{receipt.deliveryNote}</p>
              {receipt.statusAccessToken && (
                <button
                  type="button"
                  onClick={() => {
                    setRefInput(receipt.referenceCode);
                    setTokenInput(receipt.statusAccessToken ?? "");
                    setTab("status");
                  }}
                  className="min-h-[44px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white"
                >
                  {hi ? "दस्तावेज़ अपलोड करें व स्थिति देखें" : "Upload documents & track status"}
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={submitApp} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
              {/* Guided 4-step strip */}
              <div className="flex flex-wrap gap-2 text-xs font-semibold text-[#183451]">
                <span className="rounded-full bg-[#f3f6fa] px-3 py-1">1. {hi ? "कक्षा" : "Class"}</span>
                <span className="rounded-full bg-[#f3f6fa] px-3 py-1">2. {hi ? "छात्र विवरण" : "Student"}</span>
                <span className="rounded-full bg-[#f3f6fa] px-3 py-1">3. {hi ? "अभिभावक" : "Guardian"}</span>
                <span className="rounded-full bg-[#f3f6fa] px-3 py-1">4. {hi ? "पुष्टि" : "Confirm"}</span>
              </div>
              <p className="text-xs text-slate-500">
                {hi
                  ? "गोपनीयता: यह फ़ॉर्म आपके ब्राउज़र के लोकल स्टोरेज में सहेजा नहीं जाता।"
                  : "Privacy: form entries remain only in this tab until submitted and are never saved in browser local storage."}
              </p>

              {formErr && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{formErr}</p>
              )}
              <fieldset className="space-y-3">
                <legend className="font-heading text-lg font-bold text-[#183451]">{hi ? "1. सत्र व कक्षा चुनें" : "1. Choose school year & class"}</legend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {openList.map((i) => (
                    <label key={i.id} className={`cursor-pointer rounded-xl border p-4 ${intakeId === i.id ? "border-[#183451] bg-[#f3f6fa]" : "border-slate-200"}`}>
                      <div className="flex items-center gap-2">
                        <input type="radio" name="intake" checked={intakeId === i.id} onChange={() => setIntakeId(i.id)} />
                        <span className="font-semibold text-[#183451]">{i.className} ({i.academicYearCode})</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {i.capacityState === "waitlist"
                          ? hi ? "प्रतीक्षा सूची में आवेदन स्वीकार्य" : "Currently accepting waitlist applications"
                          : hi ? "खुला है" : "Open"}
                        {i.closesAt ? ` · ${hi ? "अंतिम तिथि" : "Closes"} ${formatIstDisplay(i.closesAt)}` : ""}
                      </p>
                      {i.eligibility && <p className="mt-1 text-xs text-slate-600">{i.eligibility}</p>}
                      {i.feeSummary && <p className="mt-1 text-xs font-medium text-[#183451]">{i.feeSummary}</p>}
                    </label>
                  ))}
                </div>
                {selectedIntake && selectedIntake.requiredDocs.length > 0 && (
                  <p className="rounded-lg bg-[#f3f6fa] p-3 text-xs text-slate-700">
                    <strong>{hi ? "आवश्यक दस्तावेज़:" : "Required documents:"}</strong> {selectedIntake.requiredDocs.join(", ")}
                  </p>
                )}
              </fieldset>

              <fieldset className="space-y-4 border-t border-slate-100 pt-5">
                <legend className="font-heading text-lg font-bold text-[#183451]">{hi ? "2. छात्र का विवरण" : "2. Applicant details"}</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">
                    {hi ? "छात्र का पूरा नाम *" : "Student full name *"}
                    <input required value={applicantName} onChange={(e) => setApplicantName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium">
                    {hi ? "जन्म तिथि *" : "Date of birth *"}
                    <input required type="date" value={applicantDob} onChange={(e) => setApplicantDob(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium">
                    {hi ? "लिंग (वैकल्पिक)" : "Gender (optional)"}
                    <select value={gender} onChange={(e) => setGender(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3">
                      <option value="">{hi ? "उल्लेख नहीं करना चाहते" : "Prefer not to say"}</option>
                      <option value="female">{hi ? "बालिका" : "Female"}</option>
                      <option value="male">{hi ? "बालक" : "Male"}</option>
                      <option value="other">{hi ? "अन्य" : "Other"}</option>
                    </select>
                  </label>
                  <label className="block text-sm font-medium">
                    {hi ? "पिछला विद्यालय (यदि हो)" : "Previous school (if any)"}
                    <input value={previousSchool} onChange={(e) => setPreviousSchool(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                </div>
              </fieldset>

              <fieldset className="space-y-4 border-t border-slate-100 pt-5">
                <legend className="font-heading text-lg font-bold text-[#183451]">{hi ? "3. अभिभावक व संपर्क" : "3. Parent / guardian & contact"}</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">
                    {hi ? "माता-पिता / अभिभावक का नाम *" : "Parent / guardian name *"}
                    <input required value={guardianName} onChange={(e) => setGuardianName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium">
                    {hi ? "फ़ोन नंबर *" : "Phone number *"}
                    <input required type="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium sm:col-span-2">
                    {hi ? "ईमेल (वैकल्पिक)" : "Email (optional)"}
                    <input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                  <label className="block text-sm font-medium sm:col-span-2">
                    {hi ? "घर का पता *" : "Home address *"}
                    <textarea required rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3" />
                  </label>
                </div>
              </fieldset>

              <fieldset className="space-y-3 border-t border-slate-100 pt-5">
                <legend className="font-heading text-lg font-bold text-[#183451]">{hi ? "4. घोषणा व जमा करें" : "4. Declaration & submit"}</legend>
                {selectedIntake?.payableOnApply && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                    {hi
                      ? `आवेदन शुल्क ₹${(selectedIntake.applicationFeePaise / 100).toLocaleString("en-IN")} लागू है। अभी ऑनलाइन भुगतान नहीं लिया जाता — नामांकन से पहले विद्यालय कार्यालय सत्यापन करेगा।`
                      : `An application fee of ₹${(selectedIntake.applicationFeePaise / 100).toLocaleString("en-IN")} applies. No online payment is taken here — the school office handles verification before enrolment.`}
                  </p>
                )}
                <label className="flex items-start gap-2.5 text-sm text-slate-700">
                  <input type="checkbox" required checked={declaration} onChange={(e) => setDeclaration(e.target.checked)} className="mt-1" />
                  <span>
                    {hi
                      ? "मैं पुष्टि करता/करती हूँ कि उपरोक्त विवरण सही हैं और यह आवेदन सीट की गारंटी नहीं है।"
                      : "I confirm the details above are accurate and understand that submitting this application does not guarantee a seat until the school issues an offer."}
                  </span>
                </label>
                <button
                  type="submit"
                  disabled={submitting || !intakeId}
                  className="min-h-[48px] rounded-lg bg-[#183451] px-6 text-base font-semibold text-white hover:bg-[#10263d] disabled:opacity-60"
                >
                  {submitting ? (hi ? "जमा हो रहा है..." : "Submitting...") : hi ? "आवेदन जमा करें" : "Submit Application"}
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
              <h2 className="font-heading text-lg font-bold text-[#183451]">
                {hi ? "सुरक्षित रूप से आवेदन की स्थिति देखें" : "Track your application securely"}
              </h2>
              <p className="text-sm text-slate-600">
                {hi
                  ? "संदर्भ कोड और निजी ट्रैकिंग कोड दोनों आवश्यक हैं। कोड खो जाने पर विद्यालय कार्यालय से संपर्क करें।"
                  : "Both your reference code and private tracking code are required. If you lost your tracking code, contact the school office for a fresh link."}
              </p>
              {statusErr && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{statusErr}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  {hi ? "संदर्भ कोड" : "Reference code"}
                  <input required value={refInput} onChange={(e) => setRefInput(e.target.value)} placeholder="APP-XXX-XXX" className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono" />
                </label>
                <label className="block text-sm font-medium">
                  {hi ? "निजी ट्रैकिंग कोड" : "Private tracking code"}
                  <input required value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono text-xs" />
                </label>
              </div>
              <button type="submit" disabled={statusLoading} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
                <Search className="h-4 w-4" aria-hidden="true" />
                {statusLoading ? (hi ? "जाँच हो रही है..." : "Checking...") : hi ? "स्थिति देखें" : "View status"}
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
                    {statusLabels[record.status] || record.status}
                  </span>
                </div>

                {record.offerExpiresAt && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                    {hi ? "प्रस्ताव समाप्त होने की तिथि:" : "Offer expires:"} <strong>{formatIstDisplay(record.offerExpiresAt)}</strong>
                  </p>
                )}

                {record.familyMessage && (
                  <p className="rounded-lg bg-[#f3f6fa] p-4 text-sm text-[#172b40]">{record.familyMessage}</p>
                )}

                {record.status === "offered" && (
                  <div className="flex flex-wrap gap-3">
                    <button type="button" onClick={() => checkStatus("accept_offer")} className="min-h-[44px] rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white">
                      {hi ? "प्रस्ताव स्वीकार करें" : "Accept offer"}
                    </button>
                    <button type="button" onClick={() => checkStatus("decline_offer")} className="min-h-[44px] rounded-lg border border-red-300 px-5 text-sm font-semibold text-red-700">
                      {hi ? "प्रस्ताव अस्वीकार करें" : "Decline offer"}
                    </button>
                  </div>
                )}

                {record.status === "correction_requested" && (
                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <label className="block text-sm font-medium text-amber-950">
                      {hi ? "संशोधन टिप्पणी (वैकल्पिक)" : "Correction note (optional)"}
                      <input value={resubmitNote} onChange={(e) => setResubmitNote(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-amber-300 bg-white px-3 text-sm" />
                    </label>
                    <button type="button" onClick={() => checkStatus("resubmit")} className="min-h-[44px] rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
                      {hi ? "सुधार की पुष्टि व पुनः जमा करें" : "Confirm corrections & resubmit"}
                    </button>
                  </div>
                )}

                <form onSubmit={uploadDoc} className="space-y-3 border-t border-slate-100 pt-5">
                  <h4 className="font-semibold text-[#183451] flex items-center gap-2">
                    <Upload className="h-4 w-4 text-[#c59b27]" aria-hidden="true" />
                    {hi ? "निजी सहायक दस्तावेज़ अपलोड करें (PDF, JPG, PNG, WebP — अधिकतम 5 MB)" : "Upload private supporting document (PDF, JPG, PNG, WebP — max 5 MB)"}
                  </h4>
                  <div className="flex flex-wrap gap-3 items-center">
                    <select value={docType} onChange={(e) => setDocType(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm">
                      <option value="birth_certificate">{hi ? "जन्म प्रमाणपत्र" : "Birth certificate"}</option>
                      <option value="transfer_certificate">{hi ? "स्थानांतरण प्रमाणपत्र (TC)" : "Transfer certificate"}</option>
                      <option value="previous_marksheet">{hi ? "पिछली अंकतालिका" : "Previous marksheet"}</option>
                      <option value="passport_photo">{hi ? "पासपोर्ट फ़ोटो" : "Passport photo"}</option>
                      <option value="address_proof">{hi ? "पता प्रमाण" : "Address proof"}</option>
                      <option value="other">{hi ? "अन्य दस्तावेज़" : "Other document"}</option>
                    </select>
                    <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} className="text-sm" />
                    <button type="submit" disabled={!docFile} className="min-h-[44px] rounded-lg bg-[#183451] px-4 text-sm font-semibold text-white disabled:opacity-50">
                      {hi ? "अपलोड करें" : "Upload"}
                    </button>
                  </div>
                  {docMsg && <p className="text-sm text-slate-700">{docMsg}</p>}
                  {record.documents.length > 0 && (
                    <ul className="space-y-2 text-sm text-slate-700">
                      {record.documents.map((d) => (
                        <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f3f6fa] px-3 py-2">
                          <div>
                            <span className="font-medium">{d.original_filename}</span> (v{d.version_no}) —{" "}
                            <span className="capitalize font-semibold">{d.validation_status.replace(/_/g, " ")}</span>
                            {d.reviewer_note && <span className="block text-xs text-amber-900">{d.reviewer_note}</span>}
                          </div>
                          <button type="button" onClick={() => openOwnDoc(d.id)} className="inline-flex min-h-[32px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold">
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" /> {hi ? "देखें" : "View"}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </form>

                <ApplicantFeePanel referenceCode={record.referenceCode} accessToken={tokenInput} hi={hi} />

                {record.timeline.length > 0 && (
                  <div className="border-t border-slate-100 pt-5">
                    <h4 className="mb-2 font-semibold text-[#183451]">{hi ? "अपडेट्स" : "Updates"}</h4>
                    <ul className="space-y-2 text-sm">
                      {record.timeline.map((ev, i) => (
                        <li key={i} className="rounded-lg bg-[#f3f6fa] px-3 py-2">
                          <span className="font-semibold">{statusLabels[ev.to_status] || ev.to_status}</span>
                          {ev.reason ? ` — ${ev.reason}` : ""}
                          <span className="block text-xs text-slate-500">{formatIstDisplay(ev.occurred_at)}</span>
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
