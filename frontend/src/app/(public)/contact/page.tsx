"use client";

import { FormEvent, useState } from "react";
import { MapPin, Phone, Mail, Clock, CheckCircle2 } from "lucide-react";
import { useSiteSettings } from "@/context/SiteSettingsContext";
import { usePublicLocale } from "@/context/PublicLocaleContext";
import { usePublicCapabilities } from "@/context/PublicCapabilitiesContext";
import { PREVIEW_UNAVAILABLE_COPY } from "@/lib/preview-policy";

export default function ContactPage() {
  const { informationalPreview } = usePublicCapabilities();
  const s = useSiteSettings();
  const { locale } = usePublicLocale();
  const hi = locale === "hi";
  const [category, setCategory] = useState<"general" | "admission" | "transport" | "callback">("general");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ referenceCode: string; deliveryNote: string } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/public/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "enquiry", category, name, phone, email, message }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        referenceCode?: string;
        deliveryNote?: string;
      };
      if (!res.ok) {
        setError(json.message || (hi ? "अभी पूछताछ नहीं भेजी जा सकी।" : "Could not send your enquiry right now."));
      } else {
        setReceipt({ referenceCode: json.referenceCode || "", deliveryNote: json.deliveryNote || "" });
        setName("");
        setPhone("");
        setEmail("");
        setMessage("");
      }
    } catch {
      setError(hi ? "नेटवर्क समस्या। कृपया पुनः प्रयास करें।" : "Network problem. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-6xl space-y-8">
        <div>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">{hi ? "संपर्क व दिशा-निर्देश" : "Contact & Directions"}</h1>
          <p className="mt-2 text-slate-600">
            {hi ? "विद्यालय कार्यालय से सीधे संपर्क करें या नीचे ट्रैक की गई पूछताछ भेजें।" : "Reach the school office directly or send a tracked enquiry below."}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2">
            <h2 className="font-heading text-lg font-bold text-[#183451]">{hi ? "कार्यालय विवरण" : "Office Details"}</h2>
            <p className="flex items-start gap-3 text-sm text-slate-700">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#c59b27]" aria-hidden="true" />
              <span>{s.formattedAddress}</span>
            </p>
            {s.phone && (
              <p className="flex items-center gap-3 text-sm text-slate-700">
                <Phone className="h-5 w-5 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} className="font-medium hover:underline">{s.phone}</a>
              </p>
            )}
            {s.email && (
              <p className="flex items-center gap-3 text-sm text-slate-700">
                <Mail className="h-5 w-5 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <a href={`mailto:${s.email}`} className="font-medium hover:underline">{s.email}</a>
              </p>
            )}
            {s.officeHours && (
              <p className="flex items-center gap-3 text-sm text-slate-700">
                <Clock className="h-5 w-5 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <span>{s.officeHours}</span>
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-3">
            <h2 className="font-heading text-lg font-bold text-[#183451]">{hi ? "पूछताछ भेजें" : "Send an Enquiry"}</h2>
            {informationalPreview ? (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
                <p>{hi ? PREVIEW_UNAVAILABLE_COPY.enquiry.hi : PREVIEW_UNAVAILABLE_COPY.enquiry.en}</p>
              </div>
            ) : receipt ? (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
                <p className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                  {hi ? "पूछताछ प्राप्त हुई" : "Enquiry received"}
                </p>
                <p className="mt-2 text-sm">
                  {hi ? "संदर्भ संख्या:" : "Reference number:"} <strong className="font-mono">{receipt.referenceCode}</strong>
                </p>
                <p className="mt-2 text-sm">{receipt.deliveryNote}</p>
                <button
                  type="button"
                  onClick={() => setReceipt(null)}
                  className="mt-4 min-h-[40px] rounded-lg border border-emerald-700 px-4 text-sm font-semibold text-emerald-900"
                >
                  {hi ? "एक और पूछताछ भेजें" : "Send another enquiry"}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                {error && (
                  <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
                    {error}
                  </p>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">
                    {hi ? "विषय" : "Topic"}
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as typeof category)}
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base"
                    >
                      <option value="general">{hi ? "सामान्य प्रश्न" : "General question"}</option>
                      <option value="admission">{hi ? "प्रवेश" : "Admissions"}</option>
                      <option value="transport">{hi ? "परिवहन मार्ग" : "Transport routes"}</option>
                      <option value="callback">{hi ? "कॉल बैक का अनुरोध" : "Request a call back"}</option>
                    </select>
                  </label>
                  <label className="block text-sm font-medium">
                    {hi ? "आपका नाम *" : "Your name *"}
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-base"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">
                    {hi ? "फ़ोन नंबर *" : "Phone number *"}
                    <input
                      required
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-base"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    {hi ? "ईमेल (वैकल्पिक)" : "Email (optional)"}
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-base"
                    />
                  </label>
                </div>
                <label className="block text-sm font-medium">
                  {hi ? "संदेश *" : "Message *"}
                  <textarea
                    required
                    rows={4}
                    minLength={5}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-base"
                  />
                </label>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] rounded-lg bg-[#183451] px-6 text-sm font-semibold text-white hover:bg-[#10263d] disabled:opacity-60"
                >
                  {submitting ? (hi ? "भेजा जा रहा है..." : "Sending...") : hi ? "पूछताछ भेजें" : "Submit Enquiry"}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
