import Link from "next/link";

export default function AcademicsPage() {
  return (
    <div className="bg-[#f3f6fa] px-6 py-14 text-[#172b40]">
      <div className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 space-y-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#c59b27]">Academics</p>
        <h1 className="font-heading text-3xl font-bold text-[#183451]">Academic Programmes</h1>
        <p className="leading-relaxed text-slate-700">
          Detailed class-wise curricula, subject combinations, and session schedules are published by
          the school office before each academic term. Please visit the school office or check
          current notices for approved subject details.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link href="/admission" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">Admissions</Link>
          <Link href="/calendar" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">School Calendar</Link>
          <Link href="/contact" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">Ask the Office</Link>
        </div>
      </div>
    </div>
  );
}
