import type { Metadata } from "next";
import Link from "next/link";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool } from "@/lib/public-data";

export const metadata: Metadata = {
  title: "Principal's Desk",
  description: "Message from the Principal of SKP Sainik Public School, Manihari, Salempur, Deoria.",
};

export const dynamic = "force-dynamic";

export default async function PrincipalPage() {
  const supabase = createSupabasePublicClient();
  const { school } = await fetchPublicSchool(supabase);

  return (
    <div className="bg-[#f3f6fa] px-6 py-14 text-[#172b40]">
      <div className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 md:p-10">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#c59b27]">Leadership</p>
        <h1 className="mt-2 font-heading text-3xl font-bold text-[#183451]">Principal&apos;s Desk</h1>
        {school.principalName ? (
          <p className="mt-1 text-base font-medium text-slate-700">{school.principalName}</p>
        ) : (
          <p className="mt-1 text-sm text-slate-500">Official principal details will be published by the school office.</p>
        )}

        <div className="mt-6 space-y-4 text-base leading-relaxed text-slate-700">
          <p>
            Welcome to {school.schoolName}, {school.village || "Manihari"}, {school.blockCity || "Salempur"}.
            We believe strong learning begins with daily consistency, respectful classrooms, and clear
            communication between teachers and parents.
          </p>
          <p>
            Families are encouraged to visit the campus, speak directly with our school office about
            admissions and academic programmes, and review published notices and calendars on this
            website.
          </p>
        </div>

        <div className="mt-8 flex flex-wrap gap-3 border-t border-slate-100 pt-6">
          <Link href="/admission" className="inline-flex min-h-[44px] items-center rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white">
            Admissions Information
          </Link>
          <Link href="/contact" className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451]">
            Contact Office
          </Link>
        </div>
      </div>
    </div>
  );
}
