"use client";

import Link from "next/link";
import { MapPin, Phone, Mail, Clock } from "lucide-react";
import { useSiteSettings } from "@/context/SiteSettingsContext";
import { usePublicLocale } from "@/context/PublicLocaleContext";
import { usePublicCapabilities } from "@/context/PublicCapabilitiesContext";
import { isPreviewAllowedHref } from "@/lib/preview-policy";
import { PUBLIC_COPY } from "@/lib/i18n/public-locale";
import { BrandLogo } from "@/components/brand/BrandLogo";

export function PublicFooter() {
  const s = useSiteSettings();
  const { informationalPreview } = usePublicCapabilities();
  const { tr } = usePublicLocale();
  const allow = (href: string) => !informationalPreview || isPreviewAllowedHref(href);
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
                <p className="text-xs text-white/75">
                  {/^affiliated\b/i.test(s.affiliationCode.trim())
                    ? s.affiliationCode
                    : `${tr("Board affiliation", "बोर्ड संबद्धता")}: ${s.affiliationCode}`}
                </p>
              )}
              {s.academicSession && (
                <p className="text-xs text-[#e5c158]">
                  {tr("Session", "सत्र")} {s.academicSession}
                </p>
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
            {tr(PUBLIC_COPY.footerSchool.en, PUBLIC_COPY.footerSchool.hi)}
          </h3>
          <ul className="space-y-2 text-sm text-white/85">
            <li><Link href="/about" className="hover:underline">{tr("About Us", "हमारे बारे में")}</Link></li>
            <li><Link href="/principal" className="hover:underline">{tr("Principal's Desk", "प्रधानाचार्य संदेश")}</Link></li>
            <li><Link href="/academics" className="hover:underline">{tr("Academics", "शिक्षण कार्यक्रम")}</Link></li>
            <li><Link href="/facilities" className="hover:underline">{tr("Facilities", "सुविधाएं")}</Link></li>
            <li><Link href="/faculty" className="hover:underline">{tr("Faculty", "शिक्षक वर्ग")}</Link></li>
            <li><Link href="/gallery" className="hover:underline">{tr("Gallery", "गैलरी")}</Link></li>
            <li><Link href="/achievements" className="hover:underline">{tr("Achievements", "उपलब्धियाँ")}</Link></li>
            {allow("/careers") && <li><Link href="/careers" className="hover:underline">{tr("Careers", "भर्ती")}</Link></li>}
            <li><Link href="/alumni" className="hover:underline">{tr("Alumni", "पूर्व छात्र")}</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="mb-3 font-heading text-sm font-semibold uppercase tracking-wide text-[#e5c158]">
            {tr(PUBLIC_COPY.footerFamilies.en, PUBLIC_COPY.footerFamilies.hi)}
          </h3>
          <ul className="space-y-2 text-sm text-white/85">
            <li><Link href="/admission" className="hover:underline">{tr("Admissions", "प्रवेश")}</Link></li>
            {!informationalPreview && <li><Link href="/visit" className="hover:underline">{tr("Book a Campus Visit", "कैंपस भ्रमण बुक करें")}</Link></li>}
            <li><Link href="/fees" className="hover:underline">{tr("Fee Structure", "शुल्क संरचना")}</Link></li>
            {allow("/pay-fees") && <li><Link href="/pay-fees" className="hover:underline">{tr("Fee Payments Info", "शुल्क भुगतान जानकारी")}</Link></li>}
            <li><Link href="/notices" className="hover:underline">{tr("Notices", "सूचनाएँ")}</Link></li>
            <li><Link href="/circulars" className="hover:underline">{tr("Circulars", "परिपत्र")}</Link></li>
            <li><Link href="/calendar" className="hover:underline">{tr("School Calendar", "स्कूल कैलेंडर")}</Link></li>
            <li><Link href="/disclosures" className="hover:underline">{tr("Mandatory Disclosures", "अनिवार्य प्रकटीकरण")}</Link></li>
            <li><Link href="/policies" className="hover:underline">{tr("Policies & Rules", "नीतियाँ व नियम")}</Link></li>
            <li><Link href="/faq" className="hover:underline">{tr("FAQ", "अक्सर पूछे जाने वाले प्रश्न")}</Link></li>
            <li><Link href="/search" className="hover:underline">{tr("Search", "खोजें")}</Link></li>
            {allow("/login") && <li><Link href="/login" className="hover:underline">{tr("Sign In", "साइन इन")}</Link></li>}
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
        <p>© {new Date().getFullYear()} {s.schoolName}. {tr(PUBLIC_COPY.allRights.en, PUBLIC_COPY.allRights.hi)}</p>
        <p>Vill. Manihari, Deoria Road, Salempur, Dist. Deoria, Uttar Pradesh 274509, India</p>
      </div>
    </footer>
  );
}
