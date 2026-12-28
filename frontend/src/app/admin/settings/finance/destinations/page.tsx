"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Landmark, ShieldAlert, CheckCircle2, RotateCcw, Ban, RefreshCw } from "lucide-react";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface DestRow {
  id: string;
  version_no: number;
  receiving_account_key: string;
  beneficiary_name: string;
  bank_name: string;
  account_number_masked: string;
  ifsc_code: string;
  upi_id: string | null;
  branch_label: string | null;
  allowed_modes: string[];
  reference_instructions: string;
  help_contact: string | null;
  effective_from: string;
  effective_to: string | null;
  status: string;
  review_reason: string | null;
  disable_reason: string | null;
  bank_confirmation_ref: string | null;
  version: number;
  qrSvg: string | null;
}

const STATUS_BADGE: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700",
  in_review: "bg-amber-100 text-amber-900",
  approved: "bg-emerald-100 text-emerald-900",
  returned: "bg-orange-100 text-orange-900",
  disabled: "bg-red-100 text-red-900",
  superseded: "bg-slate-100 text-slate-500",
};

export default function PaymentDestinationsPage() {
  const { t } = useOfficeLocale();
  const [items, setItems] = useState<DestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reasonById, setReasonById] = useState<Record<string, string>>({});

  // Form
  const [beneficiaryName, setBeneficiaryName] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountNumberConfirm, setAccountNumberConfirm] = useState("");
  const [ifscCode, setIfscCode] = useState("");
  const [upiId, setUpiId] = useState("");
  const [branchLabel, setBranchLabel] = useState("Manihari, Salempur");
  const [allowedModes, setAllowedModes] = useState<string[]>(["upi", "bank_transfer"]);
  const [referenceInstructions, setReferenceInstructions] = useState(
    "Enter the instruction reference code shown on your screen inside the payment remarks."
  );
  const [helpContact, setHelpContact] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [bankConfirmationRef, setBankConfirmationRef] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/finance/destinations", { credentials: "same-origin", cache: "no-store" });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.message || t("You do not have permission to view receiving bank accounts.", "आपको प्राप्ति बैंक खाते देखने की अनुमति नहीं है।"));
        setItems([]);
      } else {
        setItems(data?.items ?? []);
      }
    } catch {
      setError(t("Unable to load receiving accounts right now.", "बैंक खाते लोड नहीं हो सके।"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleMode = (m: string) => {
    setAllowedModes((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/finance/destinations", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          beneficiaryName,
          bankName,
          accountNumber,
          accountNumberConfirm,
          ifscCode: ifscCode.trim().toUpperCase(),
          upiId: upiId.trim(),
          branchLabel,
          allowedModes,
          referenceInstructions,
          helpContact,
          effectiveFrom,
          bankConfirmationRef,
          submitForReview: true,
          reauthConfirmed: true,
        }),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.message || t("Could not submit bank account proposal.", "बैंक खाता प्रस्ताव जमा नहीं हो सका।"));
      } else {
        setNotice(t("Submitted for independent approval. The current approved account remains active until approved.", "स्वतंत्र मंज़ूरी के लिए भेजा गया। मंज़ूरी तक वर्तमान सक्रिय खाता जारी रहेगा।"));
        setAccountNumber("");
        setAccountNumberConfirm("");
        await load();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecide = async (row: DestRow, action: "approve" | "return" | "disable") => {
    const reason = (reasonById[row.id] || "").trim();
    if (reason.length < 3) {
      setError(t("Enter a short reason before approving, returning, or disabling an account.", "मंज़ूरी, वापसी या बंद करने से पहले कारण लिखें।"));
      return;
    }
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/v1/finance/destinations/${row.id}/approve`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, expectedVersion: row.version, reason }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t("Action could not be completed.", "कार्य पूरा नहीं हो सका।"));
    } else {
      setNotice(
        action === "approve"
          ? t("Receiving account approved and active from its effective date.", "प्राप्ति खाता मंज़ूर हुआ।")
          : action === "disable"
            ? t("Receiving account disabled immediately and leadership alerted.", "प्राप्ति खाता तुरंत बंद किया गया।")
            : t("Draft returned with reason.", "ड्राफ़्ट कारण सहित लौटाया गया।")
      );
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-[#183451] flex items-center gap-2">
            <Landmark className="h-6 w-6 text-[#c59b27]" aria-hidden="true" />
            {t("Receiving bank accounts", "प्राप्ति बैंक खाते")}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              "The accountant proposes an account. A different Principal or Director must approve it before parents can see it. Full account numbers are never shown back on screen.",
              "लेखाकार खाता प्रस्तावित करते हैं। अभिभावकों को दिखाने से पहले किसी अन्य प्रधानाचार्य या निदेशक की मंज़ूरी आवश्यक है।"
            )}
          </p>
        </div>
        <button type="button" onClick={load} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#183451]">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t("Refresh", "ताज़ा करें")}
        </button>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 flex items-start gap-3">
        <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
        <p>
          {t(
            "Live fee collections stay turned off until the school owner and accounts complete their trial-day approval. A single administrator cannot approve their own bank account proposal.",
            "ट्रायल-डे मंज़ूरी पूरी होने तक लाइव शुल्क संग्रह बंद रहेगा। एक ही प्रशासक अपने बैंक प्रस्ताव को स्वयं मंज़ूर नहीं कर सकते।"
          )}
        </p>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{notice}</div>}

      {/* Masked comparison list */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[#183451]">{t("Configured accounts & versions", "कॉन्फ़िगर किए गए खाते व संस्करण")}</h2>
        {loading ? (
          <p className="text-sm text-slate-500">{t("Loading accounts…", "खाते लोड हो रहे हैं…")}</p>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            {t("No receiving bank account has been configured yet.", "अभी तक कोई प्राप्ति बैंक खाता जोड़ा नहीं गया है।")}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((row) => (
              <div key={row.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#183451]">{row.beneficiary_name}</p>
                    <p className="text-xs text-slate-600">{row.bank_name} · v{row.version_no}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${STATUS_BADGE[row.status] || "bg-slate-100 text-slate-700"}`}>
                    {row.status.replace("_", " ")}
                  </span>
                </div>

                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">{t("Account (masked)", "खाता (मास्क)")}</dt>
                    <dd className="font-mono font-semibold">{row.account_number_masked}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">IFSC</dt>
                    <dd className="font-mono font-semibold">{row.ifsc_code}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">UPI ID</dt>
                    <dd className="font-mono text-xs">{row.upi_id || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">{t("Effective from", "प्रभावी तिथि")}</dt>
                    <dd>{row.effective_from}{row.effective_to ? ` → ${row.effective_to}` : ""}</dd>
                  </div>
                </dl>

                {row.qrSvg && (
                  <div className="flex items-center gap-3 rounded-lg bg-[#f3f6fa] p-3">
                    <div className="h-24 w-24 shrink-0 overflow-hidden rounded bg-white p-1" dangerouslySetInnerHTML={{ __html: row.qrSvg }} />
                    <p className="text-xs text-slate-600">
                      {t("Preview generated locally from the approved UPI ID. Label alone does not verify bank ownership.", "स्थानीय रूप से तैयार QR पूर्वावलोकन। केवल लेबल बैंक स्वामित्व सिद्ध नहीं करता।")}
                    </p>
                  </div>
                )}

                {row.review_reason && <p className="text-xs text-slate-600">{t("Review note:", "समीक्षा टिप्पणी:")} {row.review_reason}</p>}
                {row.disable_reason && <p className="text-xs text-red-700">{t("Disabled reason:", "बंद करने का कारण:")} {row.disable_reason}</p>}

                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <input
                    type="text"
                    value={reasonById[row.id] || ""}
                    onChange={(e) => setReasonById((p) => ({ ...p, [row.id]: e.target.value }))}
                    placeholder={t("Enter decision / disable reason", "निर्णय या बंद करने का कारण लिखें")}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <div className="flex flex-wrap gap-2">
                    {row.status === "in_review" && (
                      <>
                        <button type="button" onClick={() => handleDecide(row, "approve")} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("Approve", "मंज़ूर करें")}
                        </button>
                        <button type="button" onClick={() => handleDecide(row, "return")} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-400 px-3 text-xs font-semibold text-amber-900">
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("Return", "लौटाएँ")}
                        </button>
                      </>
                    )}
                    {row.status === "approved" && (
                      <button type="button" onClick={() => handleDecide(row, "disable")} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-red-700 px-3 text-xs font-semibold text-white">
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("Disable immediately", "तुरंत बंद करें")}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Propose new receiving account */}
      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-lg font-bold text-[#183451]">{t("Propose a receiving account", "नया प्राप्ति खाता प्रस्तावित करें")}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm font-medium">
            {t("Beneficiary name", "लाभार्थी नाम")}
            <input required value={beneficiaryName} onChange={(e) => setBeneficiaryName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
          <label className="text-sm font-medium">
            {t("Bank name", "बैंक का नाम")}
            <input required value={bankName} onChange={(e) => setBankName(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
          <label className="text-sm font-medium">
            {t("Account number", "खाता संख्या")}
            <input required autoComplete="off" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono" />
          </label>
          <label className="text-sm font-medium">
            {t("Confirm account number", "खाता संख्या पुनः लिखें")}
            <input required autoComplete="off" value={accountNumberConfirm} onChange={(e) => setAccountNumberConfirm(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono" />
          </label>
          <label className="text-sm font-medium">
            {t("IFSC code", "IFSC कोड")}
            <input required maxLength={11} value={ifscCode} onChange={(e) => setIfscCode(e.target.value.toUpperCase())} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono" />
          </label>
          <label className="text-sm font-medium">
            {t("UPI ID (optional)", "UPI ID (वैकल्पिक)")}
            <input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="name@bank" className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono" />
          </label>
          <label className="text-sm font-medium">
            {t("Effective start date", "प्रभावी तिथि")}
            <input required type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
          <label className="text-sm font-medium">
            {t("Branch label", "शाखा लेबल")}
            <input value={branchLabel} onChange={(e) => setBranchLabel(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
          <label className="text-sm font-medium">
            {t("Help contact for payers", "भुगतान सहायता संपर्क")}
            <input value={helpContact} onChange={(e) => setHelpContact(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
          <label className="text-sm font-medium">
            {t("Bank confirmation note", "बैंक पुष्टि संदर्भ")}
            <input value={bankConfirmationRef} onChange={(e) => setBankConfirmationRef(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
          </label>
        </div>

        <label className="block text-sm font-medium">
          {t("Reference instructions for families", "अभिभावकों के लिए भुगतान निर्देश")}
          <input required value={referenceInstructions} onChange={(e) => setReferenceInstructions(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3" />
        </label>

        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="font-medium mb-1">{t("Allowed modes", "अनुमत माध्यम")}</legend>
          <label className="inline-flex items-center gap-2 min-h-[44px]">
            <input type="checkbox" checked={allowedModes.includes("upi")} onChange={() => toggleMode("upi")} /> UPI
          </label>
          <label className="inline-flex items-center gap-2 min-h-[44px]">
            <input type="checkbox" checked={allowedModes.includes("bank_transfer")} onChange={() => toggleMode("bank_transfer")} /> Bank Transfer (NEFT / IMPS / RTGS)
          </label>
        </fieldset>

        <button type="submit" disabled={submitting} className="min-h-[44px] rounded-xl bg-[#183451] px-6 text-sm font-semibold text-white disabled:opacity-50">
          {submitting ? t("Submitting…", "भेजा जा रहा है…") : t("Submit for independent approval", "स्वतंत्र मंज़ूरी के लिए भेजें")}
        </button>
      </form>
    </div>
  );
}
