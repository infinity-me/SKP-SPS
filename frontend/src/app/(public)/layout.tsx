import { cookies } from "next/headers";
import Navbar from "@/components/Navbar";
import NoticeBar from "@/components/NoticeBar";
import HomePopup from "@/components/HomePopup";
import ChatWidget from "@/components/ChatWidget";
import { PublicFooter } from "@/components/PublicFooter";
import { SiteSettingsProvider } from "@/context/SiteSettingsContext";
import { PublicLocaleProvider } from "@/context/PublicLocaleContext";
import { PublicCapabilitiesProvider } from "@/context/PublicCapabilitiesContext";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool } from "@/lib/public-data";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { isInformationalPreviewMode } from "@/lib/preview-policy";

export default async function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const informationalPreview = isInformationalPreviewMode();
  const supabase = createSupabasePublicClient();
  const [{ school }, locale, cookieStore] = await Promise.all([
    fetchPublicSchool(supabase),
    getServerPublicLocale(),
    informationalPreview ? Promise.resolve(null) : cookies(),
  ]);
  const hasAuthCookie = cookieStore
    ? cookieStore
        .getAll()
        .some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token") && Boolean(c.value))
    : false;

  return (
    <PublicCapabilitiesProvider informationalPreview={informationalPreview}>
      <PublicLocaleProvider initialLocale={locale}>
        <SiteSettingsProvider initialSchool={school}>
          <HomePopup />
          <header className="sticky top-0 z-50 flex flex-col bg-[#183451]">
            <Navbar initialHasAuthCookie={hasAuthCookie} />
            <NoticeBar />
          </header>
          <main id="main-content" className="min-h-[60vh]">
            {children}
          </main>
          <PublicFooter />
          <ChatWidget />
        </SiteSettingsProvider>
      </PublicLocaleProvider>
    </PublicCapabilitiesProvider>
  );
}
