import Link from "next/link";
import { ArrowRight, Calendar, MapPin } from "lucide-react";

interface HeroProps {
  schoolName: string;
  formattedAddress: string;
  academicSession: string | null;
  openIntakeCount: number;
}

export default function Hero({
  schoolName,
  formattedAddress,
  academicSession,
  openIntakeCount,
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
      <div className="absolute inset-0 z-0 bg-gradient-to-r from-[#183451]/95 via-[#183451]/80 to-[#183451]/45" />

      <div className="relative z-10 mx-auto max-w-7xl px-6 py-16 md:py-24 lg:py-28">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#c59b27]/40 bg-[#c59b27]/15 px-3.5 py-1 text-xs font-semibold tracking-wide text-[#e5c158]">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            Manihari, Salempur, Deoria · UP 274509
          </span>

          <h1 className="mt-5 font-heading text-3xl font-bold leading-tight text-white sm:text-4xl md:text-5xl">
            {schoolName}
          </h1>

          <p className="mt-4 max-w-xl text-base leading-relaxed text-white/90 md:text-lg">
            Focused on disciplined learning, character, and steady academic growth for families in
            Salempur and Deoria district.
            {academicSession ? ` Academic session ${academicSession}.` : ""}
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {openIntakeCount > 0 ? (
              <Link
                href="/admission"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#c59b27] px-6 text-base font-semibold text-[#172b40] transition-colors hover:bg-[#d4af37]"
              >
                Apply for Admission <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                href="/admission"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#c59b27] px-6 text-base font-semibold text-[#172b40] transition-colors hover:bg-[#d4af37]"
              >
                Admissions Enquiry <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            <Link
              href="/visit"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-white/35 bg-white/10 px-6 text-base font-semibold text-white transition-colors hover:bg-white/20"
            >
              <Calendar className="h-4 w-4" aria-hidden="true" />
              Book a Campus Visit
            </Link>
          </div>

          <p className="mt-6 text-xs text-white/75">{formattedAddress}</p>
        </div>
      </div>
    </section>
  );
}
