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
import { fetchOpenAdmissionIntakes } from "@/lib/admissions/intakes";
import { asAnyClient } from "@/lib/phase3/server-db";
import { getSchoolTodayIso } from "@/lib/school";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { PUBLIC_COPY, pText } from "@/lib/i18n/public-locale";
import { isInformationalPreviewMode } from "@/lib/preview-policy";

export const dynamic = "force-dynamic";

function formatShortDate(iso: string | null, locale: "en" | "hi") {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export default async function Home() {
  const supabase = createSupabasePublicClient();
  const db = supabase ? asAnyClient(supabase) : null;
  const today = getSchoolTodayIso();
  const locale = await getServerPublicLocale();

  const [schoolRes, noticesRes, calendarRes, intakeRes] = await Promise.all([
    fetchPublicSchool(supabase),
    fetchPublishedNotices(supabase, { locale, limit: 4 }),
    fetchPublishedCalendar(supabase, { from: today, limit: 4 }),
    fetchOpenAdmissionIntakes(supabase),
  ]);

  // If Hindi notices are absent, show English published notices with a clear fallback label
  const finalNotices =
    locale === "hi" && noticesRes.items.length === 0
      ? { ...(await fetchPublishedNotices(supabase, { limit: 4 })), fallbackFromEnglish: true }
      : { ...noticesRes, fallbackFromEnglish: false };

  let achievements: Array<{
    id: string;
    title: string;
    year_label: string;
    honoree_display_name: string | null;
    score_summary: string | null;
  }> = [];
  if (db) {
    const achR = await db
      .from("achievements")
      .select("id, title, year_label, honoree_display_name, score_summary")
      .eq("status", "published")
      .eq("consent_verified", true)
      .order("year_label", { ascending: false })
      .limit(4);
    if (!achR.error && achR.data) achievements = achR.data;
  }

  const s = schoolRes.school;
  const openIntakeCount = intakeRes.openCount;
  const informationalPreview = isInformationalPreviewMode();

  return (
    <div className="bg-[#f3f6fa] text-[#172b40]">
      <Hero
        schoolName={s.schoolName}
        formattedAddress={s.formattedAddress}
        academicSession={s.academicSession}
        openIntakeCount={openIntakeCount}
        principalName={s.principalName}
        phone={s.phone}
        locale={locale}
        informationalPreview={informationalPreview}
      />

      {/* Quick family tasks */}
      <section className="border-b border-slate-200 bg-white px-6 py-8">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            {
              label:
                !informationalPreview && openIntakeCount > 0
                  ? pText(locale, PUBLIC_COPY.applyNow.en, PUBLIC_COPY.applyNow.hi)
                  : pText(locale, PUBLIC_COPY.quickAdmissions.en, PUBLIC_COPY.quickAdmissions.hi),
              href: "/admission",
              icon: FileText,
            },
            {
              label: pText(locale, PUBLIC_COPY.quickNotices.en, PUBLIC_COPY.quickNotices.hi),
              href: "/notices",
              icon: Bell,
            },
            {
              label: pText(locale, PUBLIC_COPY.quickFees.en, PUBLIC_COPY.quickFees.hi),
              href: "/fees",
              icon: BookOpen,
            },
            {
              label: pText(locale, PUBLIC_COPY.quickContact.en, PUBLIC_COPY.quickContact.hi),
              href: "/contact",
              icon: MapPin,
            },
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
              {pText(locale, PUBLIC_COPY.quickNotices.en, PUBLIC_COPY.quickNotices.hi)}
            </h2>
            <Link href="/notices" className="text-sm font-semibold text-[#183451] hover:underline">
              {pText(locale, PUBLIC_COPY.viewAll.en, PUBLIC_COPY.viewAll.hi)}
            </Link>
          </div>
          {finalNotices.fallbackFromEnglish && finalNotices.items.length > 0 && (
            <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              हिन्दी सूचना उपलब्ध नहीं है — नीचे अंग्रेज़ी में प्रकाशित सूचनाएँ दिखाई गई हैं।
            </p>
          )}
          {finalNotices.items.length === 0 ? (
            <p className="rounded-lg bg-[#f3f6fa] p-4 text-sm text-slate-600">
              {pText(locale, PUBLIC_COPY.emptyNotices.en, PUBLIC_COPY.emptyNotices.hi)}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {finalNotices.items.map((n) => (
                <li key={n.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="font-semibold text-[#172b40]">{n.title}</p>
                  <p className="mt-1 line-clamp-2 text-sm text-slate-600">{n.body}</p>
                  <p className="mt-1 text-xs text-slate-500">{formatShortDate(n.publishedAt, locale)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-heading text-xl font-bold text-[#183451]">
              <CalendarDays className="h-5 w-5 text-[#c59b27]" aria-hidden="true" />
              {pText(locale, PUBLIC_COPY.upcomingCalendar.en, PUBLIC_COPY.upcomingCalendar.hi)}
            </h2>
            <Link href="/calendar" className="text-sm font-semibold text-[#183451] hover:underline">
              {pText(locale, PUBLIC_COPY.fullCalendar.en, PUBLIC_COPY.fullCalendar.hi)}
            </Link>
          </div>
          {calendarRes.items.length === 0 ? (
            <p className="rounded-lg bg-[#f3f6fa] p-4 text-sm text-slate-600">
              {pText(locale, PUBLIC_COPY.emptyCalendar.en, PUBLIC_COPY.emptyCalendar.hi)}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {calendarRes.items.map((ev) => (
                <li key={ev.id} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="font-semibold text-[#172b40]">{ev.title}</p>
                    <p className="text-xs capitalize text-slate-500">
                      {ev.type}
                      {ev.isSchoolClosed
                        ? ` · ${pText(locale, PUBLIC_COPY.schoolClosed.en, PUBLIC_COPY.schoolClosed.hi)}`
                        : ""}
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
              {pText(locale, PUBLIC_COPY.aboutEyebrow.en, PUBLIC_COPY.aboutEyebrow.hi)}
            </p>
            <h2 className="font-heading text-2xl font-bold text-[#183451] md:text-3xl">
              {pText(locale, PUBLIC_COPY.aboutHeadline.en, PUBLIC_COPY.aboutHeadline.hi)}
            </h2>
            <p className="text-base leading-relaxed text-slate-700">
              {pText(locale, PUBLIC_COPY.aboutBody.en, PUBLIC_COPY.aboutBody.hi)}
            </p>
            {s.principalName && (
              <p className="rounded-lg border-l-4 border-[#c59b27] bg-[#f3f6fa] px-4 py-3 text-sm text-[#172b40]">
                <span className="font-semibold">
                  {pText(locale, PUBLIC_COPY.principal.en, PUBLIC_COPY.principal.hi)}:
                </span>{" "}
                {s.principalName}
              </p>
            )}
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/about"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#183451] px-5 text-sm font-semibold text-white hover:bg-[#10263d]"
              >
                {pText(locale, PUBLIC_COPY.aboutBtn.en, PUBLIC_COPY.aboutBtn.hi)}{" "}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/principal"
                className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-[#183451] hover:bg-[#f3f6fa]"
              >
                {pText(locale, PUBLIC_COPY.principalDeskBtn.en, PUBLIC_COPY.principalDeskBtn.hi)}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Consented achievements */}
      {achievements.length > 0 && (
        <section className="mx-auto max-w-7xl px-6 py-12">
          <div className="mb-6 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-heading text-2xl font-bold text-[#183451]">
              <Trophy className="h-5 w-5 text-[#c59b27]" aria-hidden="true" />
              {pText(locale, PUBLIC_COPY.approvedAchievements.en, PUBLIC_COPY.approvedAchievements.hi)}
            </h2>
            <Link href="/achievements" className="text-sm font-semibold text-[#183451] hover:underline">
              {pText(locale, PUBLIC_COPY.seeAll.en, PUBLIC_COPY.seeAll.hi)}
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
            <h2 className="font-heading text-xl font-bold text-[#183451]">
              {pText(locale, PUBLIC_COPY.campusPreview.en, PUBLIC_COPY.campusPreview.hi)}
            </h2>
            <Link href="/gallery" className="text-sm font-semibold text-[#183451] hover:underline">
              {pText(locale, PUBLIC_COPY.openGallery.en, PUBLIC_COPY.openGallery.hi)}
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/campus-hero-768.webp"
              alt="SKP Sainik Public School main building"
              loading="lazy"
              width={768}
              height={422}
              className="aspect-[16/10] w-full rounded-lg object-cover"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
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
            <h2 className="font-heading text-xl font-bold">
              {pText(locale, PUBLIC_COPY.visitOrContact.en, PUBLIC_COPY.visitOrContact.hi)}
            </h2>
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
              {informationalPreview
                ? pText(locale, "Office & Directions", "कार्यालय व दिशा-निर्देश")
                : pText(locale, PUBLIC_COPY.sendEnquiry.en, PUBLIC_COPY.sendEnquiry.hi)}
            </Link>
            <Link
              href="/disclosures"
              className="flex min-h-[44px] items-center justify-center rounded-lg border border-white/25 text-sm font-medium text-white hover:bg-white/10"
            >
              {pText(locale, PUBLIC_COPY.disclosuresPolicies.en, PUBLIC_COPY.disclosuresPolicies.hi)}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
