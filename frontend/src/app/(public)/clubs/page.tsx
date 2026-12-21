import Link from "next/link";

export default function ClubsPage() {
  return (
    <div className="bg-[#f3f6fa] px-6 py-14 text-[#172b40]">
      <div className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 space-y-4">
        <h1 className="font-heading text-3xl font-bold text-[#183451]">Student Clubs &amp; Activities</h1>
        <p className="leading-relaxed text-slate-700">
          Approved clubs and co-curricular schedules will be listed here when confirmed by the
          academic office for the current session.
        </p>
        <Link href="/notices" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">View Notices</Link>
      </div>
    </div>
  );
}
