"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, ArrowLeft, Eye, EyeOff } from "lucide-react";
import { isSafeInternalPath } from "@/lib/school";
import { broadcastAuthStateChange } from "@/lib/auth/notify-tabs";
import { OfficeLocaleProvider, useOfficeLocale } from "@/components/office/LocaleContext";

function MfaContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale, setLocale, t } = useOfficeLocale();
  const nextRaw = searchParams.get("next");
  const safeNext = isSafeInternalPath(nextRaw) ? nextRaw : null;

  const [factorId, setFactorId] = useState<string | null>(null);
  const [alreadyEnrolled, setAlreadyEnrolled] = useState(false);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [qrUri, setQrUri] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    fetch("/api/v1/auth/mfa", { credentials: "same-origin", cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          router.replace("/login?reason=session_expired");
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          verifiedFactors?: Array<{ id: string }>;
        } | null;

        if (!res.ok || !data?.success) {
          setError(t("We could not check your verification app right now. Please try again.", "अभी आपका सत्यापन ऐप जाँचा नहीं जा सका। कृपया फिर से कोशिश करें।"));
          return;
        }

        const existing = data.verifiedFactors?.[0];
        if (existing) {
          setFactorId(existing.id);
          setAlreadyEnrolled(true);
        }
      })
      .catch(() => {
        setError(t("Could not reach the server. Please check your connection.", "सर्वर से संपर्क नहीं हो पाया।"));
      })
      .finally(() => setChecking(false));
  }, [router, t]);

  const handleEnroll = async () => {
    setError("");
    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/auth/mfa/enroll", {
        method: "POST",
        credentials: "same-origin",
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        code?: string;
        factorId?: string;
        qrCode?: string;
        secret?: string;
      } | null;

      if (res.status === 409 && data?.code === "MFA_ALREADY_ENROLLED") {
        window.location.reload();
        return;
      }

      if (!res.ok || !data?.success || !data.factorId) {
        setError(t("Could not start authenticator setup. Please try again.", "ऑथेंटिकेटर सेटअप शुरू नहीं हो सका। कृपया फिर से कोशिश करें।"));
        return;
      }
      setFactorId(data.factorId);
      setAlreadyEnrolled(false);
      setQrUri(data.qrCode ?? null);
      setTotpSecret(data.secret ?? null);
      setShowSecret(false);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setError("");
    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/auth/mfa/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId, code: code.trim() }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        dashboardRoute?: string;
      } | null;

      if (!res.ok || !data?.success) {
        setError(t("That six-digit code did not match. Check the time on your phone and try again.", "यह 6 अंकों का कोड मेल नहीं खाया। फ़ोन का समय जाँचकर फिर कोशिश करें।"));
        return;
      }

      broadcastAuthStateChange("mfa");
      router.replace(safeNext || data.dashboardRoute || "/admin");
    } finally {
      setIsLoading(false);
    }
  };

  const heading = alreadyEnrolled
    ? t("Enter your six-digit code", "अपना 6 अंकों का कोड दर्ज करें")
    : t("Set up your authenticator", "अपना ऑथेंटिकेटर सेट करें");

  return (
    <div className="min-h-screen bg-[#F3F6FA] flex items-center justify-center p-4 sm:p-6 text-[#172B40]">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl shadow-sm p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#183451]/10 text-[#183451] flex items-center justify-center shrink-0">
              <ShieldCheck size={22} aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-[20px] font-bold text-[#183451] leading-snug">{heading}</h1>
              <p className="text-[14px] text-[#475569]">
                {t("Extra security for school office staff.", "स्कूल कार्यालय स्टाफ़ की अतिरिक्त सुरक्षा।")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLocale(locale === "en" ? "hi" : "en")}
            className="min-h-[36px] rounded-lg border border-slate-200 px-2.5 text-[13px] font-semibold text-[#183451]"
          >
            {locale === "en" ? "हिन्दी" : "English"}
          </button>
        </div>

        {checking ? (
          <p role="status" className="text-[15px] text-[#475569]">
            {t("Checking your account…", "खाता जाँचा जा रहा है…")}
          </p>
        ) : (
          <>
            <p className="text-[15px] leading-relaxed text-[#334155]">
              {alreadyEnrolled
                ? t(
                    "Open your authenticator app and enter the current six-digit code to open school records.",
                    "स्कूल रिकॉर्ड खोलने के लिए अपने ऑथेंटिकेटर ऐप का वर्तमान 6 अंकों का कोड दर्ज करें।"
                  )
                : factorId
                ? t(
                    "Scan this code with your phone's authenticator app, then enter the six-digit code shown there.",
                    "अपने फ़ोन के ऑथेंटिकेटर ऐप से इस कोड को स्कैन करें और फिर दिखने वाला 6 अंकों का कोड दर्ज करें।"
                  )
                : t(
                    "Set up an authenticator app on your phone (for example, Google Authenticator or Microsoft Authenticator) to protect school records.",
                    "स्कूल रिकॉर्ड सुरक्षित रखने के लिए अपने फ़ोन पर कोई ऑथेंटिकेटर ऐप सेट करें।"
                  )}
            </p>

            {error && (
              <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-[14px]">
                {error}
              </div>
            )}

            {!factorId ? (
              <button
                type="button"
                disabled={isLoading}
                onClick={handleEnroll}
                className="w-full min-h-[44px] bg-[#183451] text-white rounded-xl font-semibold text-[15px] hover:bg-[#12273d] disabled:opacity-50"
              >
                {isLoading ? t("Preparing…", "तैयार हो रहा है…") : t("Set up your authenticator", "ऑथेंटिकेटर शुरू करें")}
              </button>
            ) : (
              <form onSubmit={handleVerify} className="space-y-4">
                {qrUri && (
                  <div className="p-4 border border-slate-200 rounded-xl bg-[#F3F6FA] text-center space-y-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrUri} alt={t("Authenticator setup QR code", "ऑथेंटिकेटर सेटअप QR कोड")} className="mx-auto w-44 h-44 bg-white p-2 rounded-lg" />
                    {totpSecret && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => setShowSecret((s) => !s)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 text-[14px] font-semibold text-[#183451] hover:underline"
                        >
                          {showSecret ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                          <span>
                            {showSecret
                              ? t("Hide setup key", "सेटअप कुंजी छुपाएँ")
                              : t("Show setup key instead", "QR नहीं चल रहा? सेटअप कुंजी दिखाएँ")}
                          </span>
                        </button>
                        {showSecret && (
                          <p className="text-[13px] font-mono break-all bg-white border border-slate-200 rounded-lg p-2.5 text-[#172B40] select-all">
                            {totpSecret}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="mfa-code" className="block text-[14px] font-semibold text-[#172B40]">
                    {t("Six-digit code", "6 अंकों का कोड")}
                  </label>
                  <input
                    id="mfa-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="123456"
                    className="w-full min-h-[48px] bg-white border border-slate-300 rounded-xl py-2.5 px-4 text-center tracking-[0.4em] font-mono text-[20px] text-[#183451]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isLoading || code.length !== 6}
                  className="w-full min-h-[44px] bg-[#183451] text-white rounded-xl font-semibold text-[15px] hover:bg-[#12273d] disabled:opacity-50"
                >
                  {isLoading ? t("Checking code…", "कोड जाँचा जा रहा है…") : t("Verify now", "अभी सत्यापित करें")}
                </button>
              </form>
            )}
          </>
        )}

        <Link href="/login" className="inline-flex min-h-[40px] items-center gap-2 text-[14px] font-semibold text-[#183451] hover:underline">
          <ArrowLeft size={15} aria-hidden="true" />
          {t("Back to sign in", "साइन इन पर वापस जाएँ")}
        </Link>
      </div>
    </div>
  );
}

export default function MfaPage() {
  return (
    <OfficeLocaleProvider>
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[#F3F6FA]">Loading…</div>}>
        <MfaContent />
      </Suspense>
    </OfficeLocaleProvider>
  );
}
