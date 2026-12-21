import Link from "next/link";

export default function ScholarshipsPage() {
  return (
    <div className="bg-[#f3f6fa] px-6 py-14 text-[#172b40]">
      <div className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 space-y-4">
        <h1 className="font-heading text-3xl font-bold text-[#183451]">Scholarships &amp; Fee Support</h1>
        <p className="leading-relaxed text-slate-700">
          Scholarship criteria and eligibility rules are published only when approved by school
          management. Please enquire at the school office for official fee support policies.
        </p>
        <Link href="/contact" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">Contact School Office</Link>
      </div>
    </div>
  );
}
