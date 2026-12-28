import Link from "next/link";
import { ShieldCheck, Info } from "lucide-react";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { pText } from "@/lib/i18n/public-locale";

export default async function PayFeesPage() {
  const locale = await getServerPublicLocale();
  return (
    <div className="bg-[#f3f6fa] px-6 py-14 text-[#172b40]">
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-8 space-y-5">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-7 w-7 text-[#c59b27]" aria-hidden="true" />
          <h1 className="font-heading text-2xl font-bold text-[#183451]">
            {pText(locale, "Fee Payments Information", "शुल्क भुगतान जानकारी")}
          </h1>
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 flex items-start gap-3">
          <Info className="h-5 w-5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
          <p>
            {pText(
              locale,
              "Online payment submission and manual bank-transfer verification are scheduled for the next release. Please do not share bank references publicly. All fee payments are currently accepted and receipted directly at the school office counter.",
              "ऑनलाइन भुगतान और बैंक-ट्रांसफर सत्यापन अगले संस्करण में उपलब्ध होगा। कृपया बैंक संदर्भ संख्या सार्वजनिक रूप से साझा न करें। वर्तमान में सभी शुल्क सीधे स्कूल कार्यालय काउंटर पर लिए जाते हैं।"
            )}
          </p>
        </div>

        <p className="text-sm leading-relaxed text-slate-700">
          {pText(
            locale,
            "For privacy, individual student fee balances are never looked up by admission number on a public page. Signed-in families will view only their verified children's statements.",
            "गोपनीयता के लिए किसी भी विद्यार्थी का शुल्क विवरण सार्वजनिक पृष्ठ पर नहीं दिखाया जाता। लॉगिन के बाद परिवार केवल अपने सत्यापित बच्चों का विवरण देख सकेंगे।"
          )}
        </p>

        <div className="flex flex-wrap gap-3 pt-2">
          <Link href="/fees" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
            {pText(locale, "View Published Fee Structure", "प्रकाशित शुल्क संरचना देखें")}
          </Link>
          <Link href="/login" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
            {pText(locale, "Family Sign In", "परिवार साइन इन")}
          </Link>
          <Link href="/contact" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
            {pText(locale, "Contact Office", "कार्यालय से संपर्क करें")}
          </Link>
        </div>
      </div>
    </div>
  );
}
