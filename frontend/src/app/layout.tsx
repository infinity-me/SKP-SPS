import type { Metadata, Viewport } from "next";
import { Inter, Outfit } from "next/font/google";
import "./globals.css";
import { BRAND_ASSETS } from "@/components/brand/BrandLogo";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { isInformationalPreviewMode } from "@/lib/preview-policy";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
});

const appOrigin = process.env.NEXT_PUBLIC_APP_ORIGIN || "https://skpsps.in";
const isProdOrigin =
  !isInformationalPreviewMode() &&
  appOrigin.includes("skpsps.in") &&
  !appOrigin.includes("staging") &&
  !appOrigin.includes("workers.dev");

export const metadata: Metadata = {
  metadataBase: new URL(appOrigin),
  title: {
    default: "SKP Sainik Public School | Manihari, Salempur, Deoria",
    template: "%s | SKP Sainik Public School",
  },
  description:
    "Official website of SKP Sainik Public School, Vill. Manihari, Deoria Road, Salempur, District Deoria, Uttar Pradesh 274509, India.",
  manifest: "/manifest.webmanifest?v=3",
  robots: isProdOrigin ? { index: true, follow: true } : { index: false, follow: false },
  icons: {
    icon: [
      { url: BRAND_ASSETS.faviconSvg, type: "image/svg+xml" },
      { url: BRAND_ASSETS.faviconIco, sizes: "16x16 32x32 48x48", type: "image/x-icon" },
    ],
    apple: [{ url: BRAND_ASSETS.appleTouchIcon, sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    siteName: "SKP Sainik Public School",
    title: "SKP Sainik Public School | Manihari, Salempur, Deoria",
    description:
      "Official school portal for SKP Sainik Public School, Vill. Manihari, Deoria Road, Salempur, Deoria, UP 274509.",
    images: [{ url: BRAND_ASSETS.ogCampus, width: 1200, height: 630, alt: "SKP Sainik Public School campus" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#183451",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getServerPublicLocale();
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className={`${inter.variable} ${outfit.variable} antialiased`}>
        {children}
      </body>
    </html>
  );
}
