import Link from "next/link";
import { isInformationalPreviewMode } from "@/lib/preview-policy";

export const dynamic = "force-dynamic";

export default function FacilitiesPage() {
  const informationalPreview = isInformationalPreviewMode();
  return (
    <div className="bg-[#f3f6fa] px-6 py-14 text-[#172b40]">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#c59b27]">Campus</p>
          <h1 className="font-heading text-3xl font-bold text-[#183451]">Facilities</h1>
          <p className="mt-2 max-w-2xl text-slate-600">
            Verified campus photos are shown below. Additional facility descriptions are published
            by the school office once approved.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <figure className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <img src="/images/campus-front-768.webp" alt="SKP Sainik Public School front building and entrance" loading="lazy" className="aspect-video w-full object-cover" />
            <figcaption className="p-4 text-sm text-slate-700">Main campus building on Deoria Road, Manihari, Salempur.</figcaption>
          </figure>
          <figure className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <img src="/images/campus-hero-768.webp" alt="SKP Sainik Public School academic block" loading="lazy" className="aspect-video w-full object-cover" />
            <figcaption className="p-4 text-sm text-slate-700">Classroom block view from the campus grounds.</figcaption>
          </figure>
        </div>
        <Link href={informationalPreview ? "/contact" : "/visit"} className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
          {informationalPreview ? "Office & Directions" : "Book a Campus Visit"}
        </Link>
      </div>
    </div>
  );
}
