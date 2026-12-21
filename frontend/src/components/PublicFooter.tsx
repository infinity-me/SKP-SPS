"use client";

import Link from "next/link";
import { MapPin, Phone, Mail, Clock } from "lucide-react";
import { useSiteSettings } from "@/context/SiteSettingsContext";
import { BrandLogo } from "@/components/brand/BrandLogo";

export function PublicFooter() {
  const s = useSiteSettings();
  const socialEntries = Object.entries(s.socialLinks ?? {}).filter(
    ([, url]) => typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"))
  );

  return (
    <footer className="border-t border-[#c59b27]/25 bg-[#183451] px-6 py-14 text-white">
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <div className="flex items-center gap-3">
            <BrandLogo variant="transparent" size={52} alt="" className="h-13 w-13" />
            <div>
              <h2 className="font-heading text-xl font-bold text-white">{s.schoolName}</h2>
              {s.affiliationCode && (
                <p className="text-xs text-white/75">Affiliation: {s.affiliationCode}</p>
              )}
              {s.academicSession && (
                <p className="text-xs text-[#e5c158]">Session {s.academicSession}</p>
              )}
            </div>
          </div>

          <div className="mt-5 space-y-2 text-sm text-white/85">
            <p className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#c59b27]" aria-hidden="true" />
              <span>{s.formattedAddress}</span>
            </p>
            {s.phone && (
              <p className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
                  {s.phone}
                </a>
              </p>
            )}
            {s.email && (
              <p className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <a href={`mailto:${s.email}`} className="hover:underline">
                  {s.email}
                </a>
              </p>
            )}
            {s.officeHours && (
              <p className="flex items-center gap-2.5">
                <Clock className="h-4 w-4 shrink-0 text-[#c59b27]" aria-hidden="true" />
                <span>{s.officeHours}</span>
              </p>
            )}
          </div>
        </div>

        <div>
          <h3 className="mb-3 font-heading text-sm font-semibold uppercase tracking-wide text-[#e5c158]">
            School
          </h3>
          <ul className="space-y-2 text-sm text-white/85">
            <li><Link href="/about" className="hover:underline">About Us</Link></li>
            <li><Link href="/principal" className="hover:underline">Principal&apos;s Desk</Link></li>
            <li><Link href="/academics" className="hover:underline">Academics</Link></li>
            <li><Link href="/facilities" className="hover:underline">Facilities</Link></li>
            <li><Link href="/faculty" className="hover:underline">Faculty</Link></li>
            <li><Link href="/gallery" className="hover:underline">Gallery</Link></li>
            <li><Link href="/achievements" className="hover:underline">Achievements</Link></li>
            <li><Link href="/careers" className="hover:underline">Careers</Link></li>
            <li><Link href="/alumni" className="hover:underline">Alumni</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="mb-3 font-heading text-sm font-semibold uppercase tracking-wide text-[#e5c158]">
            Families &amp; Info
          </h3>
          <ul className="space-y-2 text-sm text-white/85">
            <li><Link href="/admission" className="hover:underline">Admissions</Link></li>
            <li><Link href="/visit" className="hover:underline">Book a Campus Visit</Link></li>
            <li><Link href="/fees" className="hover:underline">Fee Structure</Link></li>
            <li><Link href="/pay-fees" className="hover:underline">Fee Payments Info</Link></li>
            <li><Link href="/notices" className="hover:underline">Notices</Link></li>
            <li><Link href="/circulars" className="hover:underline">Circulars</Link></li>
            <li><Link href="/calendar" className="hover:underline">School Calendar</Link></li>
            <li><Link href="/disclosures" className="hover:underline">Mandatory Disclosures</Link></li>
            <li><Link href="/policies" className="hover:underline">Policies &amp; Rules</Link></li>
            <li><Link href="/faq" className="hover:underline">FAQ</Link></li>
            <li><Link href="/login" className="hover:underline">Sign In</Link></li>
          </ul>
          {socialEntries.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {socialEntries.map(([name, url]) => (
                <a
                  key={name}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-white/25 px-3 py-1 text-xs capitalize hover:bg-white/10"
                >
                  {name}
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto mt-12 flex max-w-7xl flex-col items-start justify-between gap-2 border-t border-white/15 pt-6 text-xs text-white/70 sm:flex-row sm:items-center">
        <p>© {new Date().getFullYear()} {s.schoolName}. All rights reserved.</p>
        <p>Vill. Manihari, Deoria Road, Salempur, Deoria, UP 274509</p>
      </div>
    </footer>
  );
}
