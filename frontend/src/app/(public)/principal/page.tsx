import type { Metadata } from "next";
import Link from "next/link";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool } from "@/lib/public-data";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { pText } from "@/lib/i18n/public-locale";

export const metadata: Metadata = {
  title: "Principal's Desk",
  description: "Message from the Principal of SKP Sainik Public School, Manihari, Salempur, Deoria.",
};

export const dynamic = "force-dynamic";

export default async function PrincipalPage() {
  const supabase = createSupabasePublicClient();
  const [{ school }, locale] = await Promise.all([
    fetchPublicSchool(supabase),
    getServerPublicLocale(),
  ]);

  return (
    <div className="bg-[#f3f6fa] px-6 py-14 text-[#172b40]">
      <div className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 md:p-10">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#c59b27]">
          {pText(locale, "Leadership", "नेतृत्व")}
        </p>
        <h1 className="mt-2 font-heading text-3xl font-bold text-[#183451]">
          {pText(locale, "Principal's Desk", "प्रधानाचार्य संदेश")}
        </h1>
        {school.principalName ? (
          <p className="mt-1 text-base font-medium text-slate-700">{school.principalName}</p>
        ) : (
          <p className="mt-1 text-sm text-slate-500">
            {pText(
              locale,
              "Official principal details will be published by the school office.",
              "प्रधानाचार्य विवरण शीघ्र स्कूल कार्यालय द्वारा प्रकाशित किए जाएंगे।"
            )}
          </p>
        )}

        <div className="mt-6 space-y-4 text-base leading-relaxed text-slate-700">
          <p>
            {locale === "hi"
              ? `${school.schoolName}, ${school.village || "मनिहारी"}, ${school.blockCity || "सलेमपुर"} में आपका स्वागत है। हमारा मानना है कि अच्छी शिक्षा दैनिक अनुशासन, सम्मानजनक कक्षाओं और शिक्षकों व अभिभावकों के स्पष्ट संवाद से शुरू होती है।`
              : `Welcome to ${school.schoolName}, ${school.village || "Manihari"}, ${school.blockCity || "Salempur"}. We believe strong learning begins with daily consistency, respectful classrooms, and clear communication between teachers and parents.`}
          </p>
          <p>
            {pText(
              locale,
              "Families are encouraged to visit the campus, speak directly with our school office about admissions and academic programmes, and review published notices and calendars on this website.",
              "अभिभावकों से अनुरोध है कि वे परिसर का भ्रमण करें, प्रवेश व शैक्षणिक कार्यक्रमों की जानकारी कार्यालय से प्राप्त करें और प्रकाशित सूचनाएँ व कैलेंडर देखें।"
            )}
          </p>
        </div>

        <div className="mt-8 flex flex-wrap gap-3 border-t border-slate-100 pt-6">
          <Link href="/admission" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
            {pText(locale, "Admissions Information", "प्रवेश जानकारी")}
          </Link>
          <Link href="/contact" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
            {pText(locale, "Contact Office", "कार्यालय से संपर्क करें")}
          </Link>
        </div>
      </div>
    </div>
  );
}
