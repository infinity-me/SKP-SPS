"use client";

import { FormEvent, useEffect, useState } from "react";
import { Calendar, CheckCircle2 } from "lucide-react";
import { usePublicLocale } from "@/context/PublicLocaleContext";
import { usePublicCapabilities } from "@/context/PublicCapabilitiesContext";
import { PREVIEW_UNAVAILABLE_COPY } from "@/lib/preview-policy";

interface Slot { id: string; slotDate: string; startsAt: string; endsAt: string; seatsLeft: number }

export default function VisitPage() {
  const { informationalPreview } = usePublicCapabilities();
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);
  const [slotId, setSlotId] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [purpose, setPurpose] = useState("Campus tour");
  const [err, setErr] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ referenceCode: string; cancelToken: string; deliveryNote: string } | null>(null);

  const [cancelRef, setCancelRef] = useState("");
  const [cancelTok, setCancelTok] = useState("");
  const [cancelMsg, setCancelMsg] = useState<string | null>(null);

  const [reloadTick, setReloadTick] = useState(0);

  const load = () => {
    setLoading(true);
    setLoadErr(false);
    setReloadTick((n) => n + 1);
  };

  useEffect(() => {
    if (informationalPreview) {
      setLoading(false);
      return;
    }
    let active = true;
    fetch("/api/v1/public/directory?kind=visit-slots")
      .then((res) => (res.ok ? (res.json() as Promise<{ items?: Slot[] }>) : Promise.reject(new Error("failed"))))
      .then((json) => {
        if (active) {
          setSlots(json.items ?? []);
          setLoadErr(false);
        }
      })
      .catch(() => {
        if (active) {
          setSlots([]);
          setLoadErr(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [informationalPreview, reloadTick]);

  const book = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const res = await fetch("/api/v1/public/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "visit_book", slotId, visitorName, phone, email, purpose }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      message?: string;
      booking?: { referenceCode: string };
      cancelToken?: string;
      deliveryNote?: string;
    };
    if (!res.ok) setErr(json.message || (hi ? "भ्रमण बुक नहीं हो सका।" : "Could not book visit."));
    else if (json.booking) {
      setReceipt({ referenceCode: json.booking.referenceCode, cancelToken: json.cancelToken || "", deliveryNote: json.deliveryNote || "" });
    }
  };

  const cancel = async (e: FormEvent) => {
    e.preventDefault();
    setCancelMsg(hi ? "रद्द हो रहा है..." : "Cancelling...");
    const res = await fetch("/api/v1/public/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "visit_cancel", referenceCode: cancelRef, cancelToken: cancelTok }),
    });
    const json = (await res.json().catch(() => ({}))) as { message?: string };
    setCancelMsg(json.message || (res.ok ? (hi ? "रद्द किया गया।" : "Cancelled.") : (hi ? "रद्द नहीं हो सका।" : "Could not cancel booking.")));
    if (res.ok) load();
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "विद्यालय भ्रमण बुक करें" : "Book a Campus Visit"}</h1>
          <p className="mt-2 text-slate-600">
            {hi ? "विद्यालय कार्यालय द्वारा प्रकाशित उपलब्ध समय चुनें।" : "Select an available appointment slot published by the school office."}
          </p>
        </div>

        {informationalPreview ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
            <p>{hi ? PREVIEW_UNAVAILABLE_COPY.visit.hi : PREVIEW_UNAVAILABLE_COPY.visit.en}</p>
          </div>
        ) : (
          <>
        {receipt ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-950 space-y-2">
            <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="h-5 w-5" /> {hi ? "भ्रमण सुनिश्चित हुआ" : "Visit confirmed"}</p>
            <p className="text-sm">{hi ? "संदर्भ:" : "Booking reference:"} <strong className="font-mono">{receipt.referenceCode}</strong></p>
            <p className="text-sm">{hi ? "रद्द करने का कोड:" : "Cancel code:"} <strong className="break-all font-mono text-xs">{receipt.cancelToken}</strong></p>
            <p className="text-sm">{receipt.deliveryNote}</p>
          </div>
        ) : (
          <form onSubmit={book} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            {loading ? (
              <p className="text-sm text-slate-600">{hi ? "उपलब्ध स्लॉट लोड हो रहे हैं..." : "Loading available slots..."}</p>
            ) : loadErr ? (
              <div className="text-sm text-red-900">
                {hi ? "भ्रमण समय लोड नहीं हो सके।" : "Could not load visit slots right now."}
                <button type="button" onClick={load} className="ml-3 font-semibold underline">{hi ? "पुनः प्रयास" : "Retry"}</button>
              </div>
            ) : slots.filter((s) => s.seatsLeft > 0).length === 0 ? (
              <p className="text-sm text-slate-600">
                {hi
                  ? "अभी कोई भ्रमण स्लॉट प्रकाशित नहीं है। समय तय करने के लिए कृपया विद्यालय कार्यालय से संपर्क करें।"
                  : "No campus visit slots are published right now. Please contact the school office to arrange a time."}
              </p>
            ) : (
              <>
                {err && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{err}</p>}
                <label className="block text-sm font-medium">
                  {hi ? "उपलब्ध समय *" : "Available time slot *"}
                  <select required value={slotId} onChange={(e) => setSlotId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3">
                    <option value="">{hi ? "स्लॉट चुनें..." : "Select a slot..."}</option>
                    {slots.filter((s) => s.seatsLeft > 0).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.slotDate} · {s.startsAt.slice(0, 5)}–{s.endsAt.slice(0, 5)} ({s.seatsLeft} {hi ? "उपलब्ध" : "open"})
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">{hi ? "आपका नाम *" : "Your name *"}<input required value={visitorName} onChange={(e) => setVisitorName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                  <label className="block text-sm font-medium">{hi ? "फ़ोन *" : "Phone *"}<input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                  <label className="block text-sm font-medium">{hi ? "ईमेल (वैकल्पिक)" : "Email (optional)"}<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                  <label className="block text-sm font-medium">{hi ? "उद्देश्य" : "Purpose"}<input value={purpose} onChange={(e) => setPurpose(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" /></label>
                </div>
                <button type="submit" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#183451] px-6 text-sm font-semibold text-white">
                  <Calendar className="h-4 w-4" aria-hidden="true" /> {hi ? "भ्रमण बुक करें" : "Confirm Visit"}
                </button>
              </>
            )}
          </form>
        )}

        <form onSubmit={cancel} className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="font-heading text-lg font-bold text-[#183451]">{hi ? "मौजूदा बुकिंग रद्द करें" : "Cancel an existing booking"}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input required placeholder="Booking reference (VST-...)" value={cancelRef} onChange={(e) => setCancelRef(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 px-3 font-mono text-sm" />
            <input required placeholder={hi ? "रद्द कोड" : "Cancel code"} value={cancelTok} onChange={(e) => setCancelTok(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 px-3 font-mono text-xs" />
          </div>
          <button type="submit" className="min-h-[44px] rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">{hi ? "बुकिंग रद्द करें" : "Cancel Booking"}</button>
          {cancelMsg && <p className="text-sm text-slate-700">{cancelMsg}</p>}
        </form>
          </>
        )}
      </div>
    </div>
  );
}
