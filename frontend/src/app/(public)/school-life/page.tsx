import Link from "next/link";

export default function SchoolLifePage() {
  return (
    <div className="bg-[#f3f6fa] px-6 py-14 text-[#172b40]">
      <div className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 space-y-4">
        <h1 className="font-heading text-3xl font-bold text-[#183451]">School Life</h1>
        <p className="leading-relaxed text-slate-700">
          Updates on daily routines, assemblies, annual events, and approved student activities are
          shared through the school calendar, notices, and consented campus gallery.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link href="/calendar" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">School Calendar</Link>
          <Link href="/gallery" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">Campus Gallery</Link>
        </div>
      </div>
    </div>
  );
}
