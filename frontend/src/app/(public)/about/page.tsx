import type { Metadata } from "next";
import Link from "next/link";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool } from "@/lib/public-data";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { pText } from "@/lib/i18n/public-locale";
import { formatBoardAffiliationLabel } from "@/lib/school";
import { isInformationalPreviewMode } from "@/lib/preview-policy";

export const metadata: Metadata = {
  title: "About Us",
  description: "Learn about SKP Sainik Public School in Manihari, Salempur, Deoria, Uttar Pradesh.",
};

export const dynamic = "force-dynamic";

export default async function AboutPage() {
  const supabase = createSupabasePublicClient();
  const [{ school }, locale] = await Promise.all([
    fetchPublicSchool(supabase),
    getServerPublicLocale(),
  ]);
  const informationalPreview = isInformationalPreviewMode();

  return (
    <div className="bg-[#f3f6fa] text-[#172b40]">
      <section className="bg-[#183451] px-6 py-14 text-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 md:flex-row md:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#e5c158]">{pText(locale, "About Us", "हमारे बारे में")}</p>
            <h1 className="mt-1 font-heading text-3xl font-bold md:text-4xl">{school.schoolName}</h1>
            <p className="mt-2 max-w-2xl text-white/85">{school.formattedAddress}</p>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-6 py-12 lg:grid-cols-2">
        <div className="space-y-4">
          <h2 className="font-heading text-2xl font-bold text-[#183451]">{pText(locale, "Our Campus & Purpose", "हमारा परिसर व उद्देश्य")}</h2>
          <p className="leading-relaxed text-slate-700">
            {pText(
              locale,
              "SKP Sainik Public School serves families across Manihari, Salempur, and surrounding communities in Deoria district, Uttar Pradesh. Our focus is consistent teaching, clear school communication, safe student care, and strong daily habits.",
              "SKP Sainik Public School मनिहारी, सलेमपुर और देवरिया ज़िले के आस-पास के परिवारों को सेवा देता है। हमारा मुख्य लक्ष्य निरंतर शिक्षण, स्पष्ट संवाद, सुरक्षित देखभाल और अच्छे दैनिक संस्कार हैं।"
            )}
          </p>
          {formatBoardAffiliationLabel(school.affiliationCode, locale) && (
            <p className="text-sm text-slate-700">
              <strong>{formatBoardAffiliationLabel(school.affiliationCode, locale)}</strong>
            </p>
          )}
          {school.udiseCode && (
            <p className="text-sm text-slate-700">
              <strong>{pText(locale, "UDISE code", "यूडाइस कोड")}:</strong> {school.udiseCode}
            </p>
          )}
          {school.directorName && (
            <p className="text-sm text-slate-700">
              <strong>{pText(locale, "Director", "निदेशक")}:</strong> {school.directorName}
            </p>
          )}
          {school.principalName && (
            <p className="text-sm text-slate-700">
              <strong>{pText(locale, "Principal", "प्रधानाचार्य")}:</strong> {school.principalName}
            </p>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/principal" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
              {pText(locale, "Principal's Desk", "प्रधानाचार्य संदेश")}
            </Link>
            <Link href={informationalPreview ? "/contact" : "/visit"} className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-[#183451]">
              {informationalPreview
                ? pText(locale, "Office & Directions", "कार्यालय व दिशा-निर्देश")
                : pText(locale, "Book a Visit", "कैंपस भ्रमण बुक करें")}
            </Link>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <picture>
            <source
              type="image/webp"
              srcSet="/images/campus-front-480.webp 480w, /images/campus-front-768.webp 768w, /images/campus-front-1280.webp 1280w"
              sizes="(max-width: 1024px) 100vw, 50vw"
            />
            <img
              src="/images/campus-front-768.webp"
              alt="SKP Sainik Public School campus front view"
              width={768}
              height={432}
              className="aspect-video w-full object-cover"
            />
          </picture>
        </div>
      </section>
    </div>
  );
}
