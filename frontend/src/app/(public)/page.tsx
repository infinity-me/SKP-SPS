import Link from "next/link";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  MapPin,
  Phone,
  Mail,
  FileText,
  Trophy,
  BookOpen,
  ShieldCheck,
} from "lucide-react";
import Hero from "@/components/Hero";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool, fetchPublishedCalendar, fetchPublishedNotices } from "@/lib/public-data";
import { asAnyClient } from "@/lib/phase3/server-db";
import { getSchoolTodayIso } from "@/lib/school";

export const dynamic = "force-dynamic";

function formatShortDate(iso: string | null) {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
      new Date(iso)
    );
  } catch {
    return iso.slice(0, 10);
  }
}

export default async function Home() {
  const supabase = createSupabasePublicClient();
  const db = supabase ? asAnyClient(supabase) : null;
  const today = getSchoolTodayIso();
  const nowIso = new Date().toISOString();

  const [schoolRes, noticesRes, calendarRes] = await Promise.all([
    fetchPublicSchool(supabase),
    fetchPublishedNotices(supabase, { limit: 4 }),
    fetchPublishedCalendar(supabase, { from: today, limit: 4 }),
  ]);

  let openIntakeCount = 0;
  let achievements: Array<{ id: string; title: string; year_label: string; honoree_display_name: string | null; score_summary: string | null }> = [];
  if (db) {
    const [intR, achR] = await Promise.all([
      db
        .from("admission_intakes")
        .select("id", { count: "exact", head: true })
        .eq("status", "open")
        .or(`closes_at.is.null,closes_at.gt.${nowIso}`),
      db
        .from("achievements")
        .select("id, title, year_label, honoree_display_name, score_summary")
        .eq("status", "published")
        .eq("consent_verified", true)
        .order("year_label", { ascending: false })
        .limit(4),
    ]);
    openIntakeCount = intR.count ?? 0;
    if (!achR.error && achR.data) achievements = achR.data;
  }

  const s = schoolRes.school;

  return (
    <div className="bg-[#f3f6fa] text-[#172b40]">
      <Hero
        schoolName={s.schoolName}
        formattedAddress={s.formattedAddress}
        academicSession={s.academicSession}
        openIntakeCount={openIntakeCount}
        principalName={s.principalName}
        phone={s.phone}
      />

      {/* Quick family tasks */}
      <section className="border-b border-slate-200 bg-white px-6 py-8">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: openIntakeCount > 0 ? "Apply Now" : "Admissions Info", href: "/admission", icon: FileText },
            { label: "Latest Notices", href: "/notices", icon: Bell },
            { label: "Fee Structure", href: "/fees", icon: BookOpen },
            { label: "Directions & Contact", href: "/contact", icon: MapPin },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex min-h-[56px] items-center gap-3 rounded-xl border border-slate-200 bg-[#f3f6fa]/60 px-4 py-3 text-sm font-semibold text-[#183451] transition-colors hover:border-[#183451] hover:bg-white"
              >
                <Icon className="h-5 w-5 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Latest notices & upcoming events */}
      <section className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-6 py-12 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-heading text-xl font-bold text-[#183451]">
              <Bell className="h-5 w-5 text-[#c59b27]" aria-hidden="true" />
              Latest Notices
            </h2>
            <Link href="/notices" className="text-sm font-semibold text-[#183451] hover:underline">
              View all
            </Link>
          </div>
          {noticesRes.items.length === 0 ? (
            <p className="rounded-lg bg-[#f3f6fa] p-4 text-sm text-slate-600">
              No published notices right now. Check back soon or contact the school office for updates.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {noticesRes.items.map((n) => (
                <li key={n.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="font-semibold text-[#172b40]">{n.title}</p>
                  <p className="mt-1 line-clamp-2 text-sm text-slate-600">{n.body}</p>
                  <p className="mt-1 text-xs text-slate-500">{formatShortDate(n.publishedAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-heading text-xl font-bold text-[#183451]">
              <CalendarDays className="h-5 w-5 text-[#c59b27]" aria-hidden="true" />
              Upcoming Calendar
            </h2>
            <Link href="/calendar" className="text-sm font-semibold text-[#183451] hover:underline">
              Full calendar
            </Link>
          </div>
          {calendarRes.items.length === 0 ? (
            <p className="rounded-lg bg-[#f3f6fa] p-4 text-sm text-slate-600">
              Upcoming school events and holidays will appear here once published by the office.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {calendarRes.items.map((ev) => (
                <li key={ev.id} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="font-semibold text-[#172b40]">{ev.title}</p>
                    <p className="text-xs capitalize text-slate-500">
                      {ev.type}
                      {ev.isSchoolClosed ? " · School closed" : ""}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md bg-[#f3f6fa] px-2.5 py-1 text-xs font-medium text-[#183451]">
                    {ev.startsOn}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Principal & campus preview */}
      <section className="bg-white px-6 py-12">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 lg:grid-cols-2">
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <picture>
              <source
                type="image/webp"
                srcSet="/images/campus-front-480.webp 480w, /images/campus-front-768.webp 768w, /images/campus-front-1280.webp 1280w"
                sizes="(max-width: 1024px) 100vw, 50vw"
              />
              <img
                src="/images/campus-front-768.webp"
                alt="Front view of SKP Sainik Public School campus and entrance signboard"
                loading="lazy"
                width={768}
                height={432}
                className="aspect-video w-full object-cover"
              />
            </picture>
          </div>
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#c59b27]">
              About Our School
            </p>
            <h2 className="font-heading text-2xl font-bold text-[#183451] md:text-3xl">
              Committed to discipline, clarity, and student care
            </h2>
            <p className="text-base leading-relaxed text-slate-700">
              Located on Deoria Road in Manihari, Salempur, SKP Sainik Public School provides a calm,
              structured environment where students learn strong fundamentals, personal discipline,
              and respect for community.
            </p>
            {s.principalName && (
              <p className="rounded-lg border-l-4 border-[#c59b27] bg-[#f3f6fa] px-4 py-3 text-sm text-[#172b40]">
                <span className="font-semibold">Principal:</span> {s.principalName}
              </p>
            )}
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/about"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white hover:bg-[#10263d]"
              >
                About Us <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/principal"
                className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451] hover:bg-[#f3f6fa]"
              >
                Principal&apos;s Desk
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Consented achievements (shown only when real approved rows exist) */}
      {achievements.length > 0 && (
        <section className="mx-auto max-w-7xl px-6 py-12">
          <div className="mb-6 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-heading text-2xl font-bold text-[#183451]">
              <Trophy className="h-5 w-5 text-[#c59b27]" aria-hidden="true" />
              Approved Achievements
            </h2>
            <Link href="/achievements" className="text-sm font-semibold text-[#183451] hover:underline">
              See all
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {achievements.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-semibold text-[#c59b27]">{a.year_label}</p>
                <p className="mt-1 font-semibold text-[#172b40]">{a.title}</p>
                {a.honoree_display_name && (
                  <p className="mt-1 text-sm text-slate-600">{a.honoree_display_name}</p>
                )}
                {a.score_summary && (
                  <p className="mt-2 text-xs font-medium text-[#183451]">{a.score_summary}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Verified campus gallery preview + contact card */}
      <section className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-6 py-12 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-heading text-xl font-bold text-[#183451]">Campus Preview</h2>
            <Link href="/gallery" className="text-sm font-semibold text-[#183451] hover:underline">
              Open gallery
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <img
              src="/images/campus-hero-768.webp"
              alt="SKP Sainik Public School main building"
              loading="lazy"
              width={768}
              height={422}
              className="aspect-[16/10] w-full rounded-lg object-cover"
            />
            <img
              src="/images/campus-vertical-480.webp"
              alt="SKP Sainik Public School view from Deoria Road"
              loading="lazy"
              width={480}
              height={853}
              className="aspect-[16/10] w-full rounded-lg object-cover"
            />
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-[#183451] p-6 text-white">
          <div className="space-y-3">
            <ShieldCheck className="h-6 w-6 text-[#c59b27]" aria-hidden="true" />
            <h2 className="font-heading text-xl font-bold">Visit or Contact Office</h2>
            <p className="text-sm leading-relaxed text-white/85">{s.formattedAddress}</p>
            {s.phone && (
              <p className="flex items-center gap-2 text-sm text-white/90">
                <Phone className="h-4 w-4 text-[#c59b27]" aria-hidden="true" />
                <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
                  {s.phone}
                </a>
              </p>
            )}
            {s.email && (
              <p className="flex items-center gap-2 text-sm text-white/90">
                <Mail className="h-4 w-4 text-[#c59b27]" aria-hidden="true" />
                <a href={`mailto:${s.email}`} className="hover:underline">
                  {s.email}
                </a>
              </p>
            )}
          </div>
          <div className="mt-6 flex flex-col gap-2">
            <Link
              href="/contact"
              className="flex min-h-[44px] items-center justify-center rounded-lg bg-[#c59b27] text-sm font-semibold text-[#172b40] hover:bg-[#d4af37]"
            >
              Send an Enquiry
            </Link>
            <Link
              href="/disclosures"
              className="flex min-h-[44px] items-center justify-center rounded-lg border border-white/25 text-sm font-medium text-white hover:bg-white/10"
            >
              Disclosures &amp; Policies
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
