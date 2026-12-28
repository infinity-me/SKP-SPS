import Navbar from "@/components/Navbar";
import NoticeBar from "@/components/NoticeBar";
import HomePopup from "@/components/HomePopup";
import ChatWidget from "@/components/ChatWidget";
import { PublicFooter } from "@/components/PublicFooter";
import { SiteSettingsProvider } from "@/context/SiteSettingsContext";
import { PublicLocaleProvider } from "@/context/PublicLocaleContext";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool } from "@/lib/public-data";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";

export default async function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const supabase = createSupabasePublicClient();
  const [{ school }, locale] = await Promise.all([
    fetchPublicSchool(supabase),
    getServerPublicLocale(),
  ]);

  return (
    <PublicLocaleProvider initialLocale={locale}>
      <SiteSettingsProvider initialSchool={school}>
        <HomePopup />
        <header className="sticky top-0 z-50 flex flex-col bg-[#183451]">
          <Navbar />
          <NoticeBar />
        </header>
        <main id="main-content" className="min-h-[60vh]">
          {children}
        </main>
        <PublicFooter />
        <ChatWidget />
      </SiteSettingsProvider>
    </PublicLocaleProvider>
  );
}
