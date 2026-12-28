import Link from "next/link";
import { ShieldCheck, Info, Lock } from "lucide-react";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { pText } from "@/lib/i18n/public-locale";

export default async function PayFeesPage() {
  const locale = await getServerPublicLocale();
  const liveCollectionsEnabled = process.env.ENABLE_LIVE_FINANCE === "true";

  return (
    <div className="bg-[#f3f6fa] px-4 sm:px-6 pt-10 sm:pt-14 pb-32 text-[#172b40]">
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 sm:p-8 pr-6 sm:pr-8 space-y-5">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-7 w-7 text-[#c59b27]" aria-hidden="true" />
          <h1 className="font-heading text-2xl font-bold text-[#183451]">
            {pText(locale, "Fee Payments", "शुल्क भुगतान")}
          </h1>
        </div>

        {!liveCollectionsEnabled ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 flex items-start gap-3">
            <Info className="h-5 w-5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">
                {pText(
                  locale,
                  "Online payment submissions are currently paused on this environment.",
                  "ऑनलाइन भुगतान जमा करने की सुविधा वर्तमान में इस वातावरण पर बंद है।"
                )}
              </p>
              <p>
                {pText(
                  locale,
                  "No live QR code or bank transfer details are shown here. Please pay and collect an official receipt directly at the school office counter, or contact the office before making any transfer.",
                  "यहाँ कोई लाइव QR कोड या बैंक खाता विवरण प्रदर्शित नहीं किया जाता। कृपया सीधे स्कूल कार्यालय काउंटर पर भुगतान कर रसीद प्राप्त करें या किसी भी ट्रांसफ़र से पहले कार्यालय से संपर्क करें।"
                )}
              </p>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-[#f3f6fa] p-4 text-sm text-slate-800 flex items-start gap-3">
            <Lock className="h-5 w-5 shrink-0 mt-0.5 text-[#183451]" aria-hidden="true" />
            <p>
              {pText(
                locale,
                "Sign in to your Family account to view approved school payment details, or open your private admission status link to pay an admission fee. Never share a PIN, OTP, card number, or bank login.",
                "स्कूल के स्वीकृत भुगतान विवरण देखने के लिए अपने परिवार खाते में साइन इन करें या प्रवेश शुल्क के लिए अपना निजी आवेदन ट्रैकिंग लिंक खोलें। कभी भी पिन, OTP, कार्ड नंबर या बैंक लॉगिन साझा न करें।"
              )}
            </p>
          </div>
        )}

        <p className="text-sm leading-relaxed text-slate-700">
          {pText(
            locale,
            "For privacy, individual student fee balances are never looked up by admission number, name, phone, or date of birth on a public page. Signed-in guardians see only their verified children's balances.",
            "गोपनीयता के लिए किसी भी विद्यार्थी का शुल्क विवरण सार्वजनिक पृष्ठ पर प्रवेश संख्या, नाम, फ़ोन या जन्म तिथि से नहीं दिखाया जाता। लॉगिन के बाद अभिभावक केवल अपने सत्यापित बच्चों का विवरण देख सकते हैं।"
          )}
        </p>

        <div className="flex flex-wrap gap-3 pt-2">
          <Link href="/login?next=/student/fees" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
            {pText(locale, "Family Sign In", "परिवार साइन इन")}
          </Link>
          <Link href="/admission" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
            {pText(locale, "Track Admission & Fee", "प्रवेश व शुल्क स्थिति")}
          </Link>
          <Link href="/fees" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
            {pText(locale, "Published Fee Structure", "प्रकाशित शुल्क संरचना")}
          </Link>
          <Link href="/contact" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
            {pText(locale, "Contact Office", "कार्यालय से संपर्क करें")}
          </Link>
        </div>
      </div>
    </div>
  );
}
