import Link from "next/link";
import { ArrowRight, Bell, BookOpen, Calendar, MapPin, Phone, UserCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { PUBLIC_COPY, pText, type PublicLocale } from "@/lib/i18n/public-locale";

interface HeroProps {
  schoolName: string;
  formattedAddress: string;
  academicSession: string | null;
  openIntakeCount: number;
  principalName?: string | null;
  phone?: string | null;
  locale?: PublicLocale;
  informationalPreview?: boolean;
}

export default function Hero({
  schoolName,
  formattedAddress,
  academicSession,
  openIntakeCount,
  principalName = null,
  phone = null,
  locale = "en",
  informationalPreview = false,
}: HeroProps) {
  return (
    <section className="relative overflow-hidden bg-[#183451] text-white">
      <picture className="absolute inset-0 z-0">
        <source
          type="image/webp"
          srcSet="/images/campus-hero-480.webp 480w, /images/campus-hero-768.webp 768w, /images/campus-hero-1280.webp 1280w, /images/campus-hero-1920.webp 1920w"
          sizes="100vw"
        />
        <img
          src="/images/campus-hero-1280.webp"
          alt="SKP Sainik Public School building in Manihari, Salempur, Deoria"
          width={1280}
          height={704}
          fetchPriority="high"
          decoding="sync"
          className="h-full w-full object-cover opacity-40"
        />
      </picture>
      <div className="absolute inset-0 z-0 bg-gradient-to-r from-[#183451]/92 via-[#183451]/78 to-[#183451]/58" />

      <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-10 px-6 py-14 md:py-20 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12 lg:py-24 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#c59b27]/40 bg-[#c59b27]/15 px-3.5 py-1 text-xs font-semibold tracking-wide text-[#e5c158]">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Manihari, Salempur, Deoria · UP 274509
          </span>

          <h1 className="mt-5 font-heading text-3xl font-bold leading-tight text-white sm:text-4xl md:text-5xl lg:text-[3.35rem]">
            {schoolName}
          </h1>

          <p className="mt-4 max-w-2xl text-base leading-relaxed text-white/90 md:text-lg">
            {pText(locale, PUBLIC_COPY.heroTagline.en, PUBLIC_COPY.heroTagline.hi)}
            {academicSession
              ? ` ${pText(locale, PUBLIC_COPY.academicSessionPrefix.en, PUBLIC_COPY.academicSessionPrefix.hi)} ${academicSession}.`
              : ""}
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link
              href="/admission"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#c59b27] px-6 text-base font-semibold text-[#172b40] transition-colors hover:bg-[#d4af37]"
            >
              {!informationalPreview && openIntakeCount > 0
                ? pText(locale, PUBLIC_COPY.applyNow.en, PUBLIC_COPY.applyNow.hi)
                : pText(locale, PUBLIC_COPY.admissionsEnquiry.en, PUBLIC_COPY.admissionsEnquiry.hi)}{" "}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href={informationalPreview ? "/contact" : "/visit"}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-white/35 bg-white/10 px-6 text-base font-semibold text-white transition-colors hover:bg-white/20"
            >
              <Calendar className="h-4 w-4" aria-hidden="true" />
              {informationalPreview
                ? pText(locale, "Office & Directions", "कार्यालय व दिशा-निर्देश")
                : pText(locale, PUBLIC_COPY.bookVisit.en, PUBLIC_COPY.bookVisit.hi)}
            </Link>
          </div>

          <p className="mt-6 text-xs text-white/75">{formattedAddress}</p>
        </div>

        <aside
          aria-label={pText(locale, "School highlights", "विद्यालय प्रमुख जानकारी")}
          className="rounded-2xl border border-white/20 bg-[#10263d]/70 p-6 shadow-xl backdrop-blur-sm"
        >
          <div className="flex items-center gap-4 border-b border-white/15 pb-4">
            <BrandLogo variant="transparent" size={64} alt="" className="h-16 w-16 shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#e5c158]">
                {openIntakeCount > 0
                  ? pText(locale, PUBLIC_COPY.admissionsOpen.en, PUBLIC_COPY.admissionsOpen.hi)
                  : pText(locale, PUBLIC_COPY.enquiriesOpen.en, PUBLIC_COPY.enquiriesOpen.hi)}
              </p>
              <p className="mt-0.5 font-heading text-lg font-bold leading-snug text-white">
                {schoolName}
              </p>
              <p className="text-xs text-white/75">Deoria Road, Salempur</p>
            </div>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            {principalName && (
              <div className="flex items-start gap-2.5">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#e5c158]" aria-hidden="true" />
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-white/60">
                    {pText(locale, PUBLIC_COPY.principal.en, PUBLIC_COPY.principal.hi)}
                  </dt>
                  <dd className="font-medium text-white">{principalName}</dd>
                </div>
              </div>
            )}
            {phone && (
              <div className="flex items-start gap-2.5">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-[#e5c158]" aria-hidden="true" />
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-white/60">
                    {pText(locale, PUBLIC_COPY.schoolOffice.en, PUBLIC_COPY.schoolOffice.hi)}
                  </dt>
                  <dd>
                    <a
                      href={`tel:${phone.replace(/[^\d+]/g, "")}`}
                      className="font-medium text-white hover:text-[#e5c158] hover:underline"
                    >
                      {phone}
                    </a>
                  </dd>
                </div>
              </div>
            )}
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#e5c158]" aria-hidden="true" />
              <div>
                <dt className="text-[11px] uppercase tracking-wide text-white/60">
                  {pText(locale, PUBLIC_COPY.campus.en, PUBLIC_COPY.campus.hi)}
                </dt>
                <dd className="text-white/90">Manihari, Salempur, Deoria · 274509</dd>
              </div>
            </div>
          </dl>

          <div className="mt-5 grid grid-cols-2 gap-2 border-t border-white/15 pt-4">
            <Link
              href="/notices"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20"
            >
              <Bell className="h-3.5 w-3.5 text-[#e5c158]" aria-hidden="true" />
              {pText(locale, PUBLIC_COPY.notices.en, PUBLIC_COPY.notices.hi)}
            </Link>
            <Link
              href="/fees"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#e5c158]" aria-hidden="true" />
              {pText(locale, PUBLIC_COPY.feeInfo.en, PUBLIC_COPY.feeInfo.hi)}
            </Link>
          </div>
        </aside>
      </div>
    </section>
  );
}
