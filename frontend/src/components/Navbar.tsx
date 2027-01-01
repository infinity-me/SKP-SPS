"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, Menu, X, Globe, Search } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { usePublicLocale } from "@/context/PublicLocaleContext";
import { usePublicCapabilities } from "@/context/PublicCapabilitiesContext";
import { isPreviewAllowedHref } from "@/lib/preview-policy";
import { PUBLIC_COPY } from "@/lib/i18n/public-locale";
import { cn } from "@/lib/utils";

const MORE_LINKS = [
  { name: "About Us", hi: "हमारे बारे में", href: "/about" },
  { name: "Principal's Desk", hi: "प्रधानाचार्य संदेश", href: "/principal" },
  { name: "Academics", hi: "शिक्षण कार्यक्रम", href: "/academics" },
  { name: "Facilities", hi: "सुविधाएं", href: "/facilities" },
  { name: "Faculty", hi: "शिक्षक वर्ग", href: "/faculty" },
  { name: "Gallery", hi: "गैलरी", href: "/gallery" },
  { name: "Achievements", hi: "उपलब्धियाँ", href: "/achievements" },
  { name: "Calendar", hi: "कैलेंडर", href: "/calendar" },
  { name: "Circulars", hi: "परिपत्र", href: "/circulars" },
  { name: "Disclosures & Policies", hi: "प्रकटीकरण व नीतियाँ", href: "/disclosures" },
  { name: "FAQ", hi: "अक्सर पूछे जाने वाले प्रश्न", href: "/faq" },
  { name: "Careers", hi: "भर्ती", href: "/careers" },
  { name: "Stationery Store", hi: "स्टेशनरी स्टोर", href: "/store" },
];

const PRIMARY_LINKS = [
  { name: "Home", hi: "होम", href: "/" },
  { name: "Admissions", hi: "प्रवेश", href: "/admission" },
  { name: "Notices", hi: "सूचनाएँ", href: "/notices" },
  { name: "Fees", hi: "शुल्क", href: "/fees" },
  { name: "Contact", hi: "संपर्क", href: "/contact" },
];

export default function Navbar({ initialHasAuthCookie = false }: { initialHasAuthCookie?: boolean }) {
  const pathname = usePathname();
  const { informationalPreview } = usePublicCapabilities();
  const { locale: lang, toggleLocale, tr } = usePublicLocale();
  const visibleMoreLinks = informationalPreview
    ? MORE_LINKS.filter((item) => isPreviewAllowedHref(item.href))
    : MORE_LINKS;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (informationalPreview || !initialHasAuthCookie) return;
    let active = true;
    fetch("/api/v1/me", { credentials: "same-origin", cache: "no-store" })
      .then((res) => {
        if (active) setSignedIn(res.ok);
      })
      .catch(() => {
        if (active) setSignedIn(false);
      });
    return () => {
      active = false;
    };
  }, [informationalPreview, initialHasAuthCookie]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <nav
      aria-label={tr("Primary navigation", "मुख्य नेविगेशन")}
      className="relative z-50 border-b border-[#c59b27]/25 bg-[#183451] text-white"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-[100] focus:rounded-lg focus:bg-[#c59b27] focus:px-4 focus:py-2 focus:font-semibold focus:text-[#172b40]"
      >
        {tr(PUBLIC_COPY.skipToMain.en, PUBLIC_COPY.skipToMain.hi)}
      </a>

      <div ref={menuRef} className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 md:px-6">
        <Link href="/" className="flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-[#c59b27]">
          <BrandLogo variant="transparent" size={44} alt="" priority className="h-10 w-10 md:h-11 md:w-11" />
          <div className="min-w-0">
            <span className="block truncate font-heading text-sm font-bold tracking-tight text-white md:text-base">
              SKP Sainik Public School
            </span>
            <span className="block truncate text-[11px] font-medium text-white/75">
              Manihari, Salempur, Deoria
            </span>
          </div>
        </Link>

        <div className="hidden items-center gap-1 lg:flex">
          {PRIMARY_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                "flex min-h-[40px] items-center rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#c59b27]",
                pathname === link.href ? "bg-white/10 text-[#e5c158]" : "text-white/90 hover:bg-white/10 hover:text-white"
              )}
            >
              {lang === "hi" ? link.hi : link.name}
            </Link>
          ))}

          <div className="relative">
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className="flex min-h-[40px] items-center gap-1 rounded-lg px-3 text-sm font-medium text-white/90 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#c59b27]"
            >
              {lang === "hi" ? "अधिक" : "Explore"}
              <ChevronDown className={cn("h-4 w-4 transition-transform", moreOpen && "rotate-180")} aria-hidden="true" />
            </button>
            {moreOpen && (
              <div className="absolute right-0 top-full mt-2 grid w-64 grid-cols-1 rounded-xl border border-slate-200 bg-white py-2 text-[#172b40] shadow-xl">
                {visibleMoreLinks.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    className="flex min-h-[40px] items-center px-4 text-sm font-medium hover:bg-[#f3f6fa] hover:text-[#183451]"
                  >
                    {lang === "hi" ? item.hi : item.name}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="hidden items-center gap-2 lg:flex">
          <Link
            href="/search"
            aria-label={tr(PUBLIC_COPY.searchLabel.en, PUBLIC_COPY.searchLabel.hi)}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-white/85 hover:bg-white/10"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={lang === "en" ? "Switch language to Hindi" : "Switch language to English"}
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/25 px-3 text-xs font-semibold text-white hover:bg-white/10"
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            {lang === "en" ? "हिन्दी" : "EN"}
          </button>
          {!informationalPreview && (
            <Link
              href={signedIn ? "/dashboard" : "/login"}
              className="flex min-h-[40px] items-center rounded-lg bg-[#c59b27] px-4 text-sm font-semibold text-[#172b40] hover:bg-[#d4af37]"
            >
              {signedIn ? tr("Dashboard", "मेरा पोर्टल") : tr("Sign In", "साइन इन")}
            </Link>
          )}
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <Link
            href="/search"
            aria-label={tr(PUBLIC_COPY.searchLabel.en, PUBLIC_COPY.searchLabel.hi)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg hover:bg-white/10"
          >
            <Search className="h-5 w-5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={lang === "en" ? "Switch language to Hindi" : "Switch language to English"}
            className="flex min-h-[44px] items-center rounded-lg border border-white/25 px-2.5 text-xs font-semibold"
          >
            {lang === "en" ? "हिं" : "EN"}
          </button>
          <button
            type="button"
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? tr("Close menu", "मेनू बंद करें") : tr("Open menu", "मेनू खोलें")}
            onClick={() => setMobileOpen((v) => !v)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg hover:bg-white/10"
          >
            {mobileOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="max-h-[80vh] overflow-y-auto border-t border-white/15 bg-[#183451] px-4 pb-6 pt-3 lg:hidden">
          <div className="flex flex-col gap-1">
            {[...PRIMARY_LINKS, ...visibleMoreLinks].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-base font-medium text-white/90 hover:bg-white/10"
              >
                {lang === "hi" ? link.hi : link.name}
              </Link>
            ))}
          </div>
          {!informationalPreview && (
            <div className="mt-4 flex flex-col gap-2 border-t border-white/15 pt-4">
              <Link
                href={signedIn ? "/dashboard" : "/login"}
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[44px] items-center justify-center rounded-lg bg-[#c59b27] text-base font-semibold text-[#172b40]"
              >
                {signedIn ? tr("Dashboard", "मेरा पोर्टल") : tr("Sign In", "साइन इन")}
              </Link>
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
