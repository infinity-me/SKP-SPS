export const BRAND_ASSETS = Object.freeze({
  logoLight: "/brand/logo.svg?v=3",
  logoTransparent: "/brand/logo-transparent.svg?v=3",
  faviconSvg: "/brand/favicon.svg?v=3",
  faviconIco: "/favicon.ico?v=3",
  appleTouchIcon: "/brand/apple-touch-icon.png?v=3",
  icon192: "/brand/icon-192.png?v=3",
  icon512: "/brand/icon-512.png?v=3",
  icon512Maskable: "/brand/icon-512-maskable.png?v=3",
  crest128: "/brand/crest-128.png?v=3",
  ogCampus: "/brand/og-campus.jpg?v=3",
  hero480: "/images/campus-hero-480.webp",
  hero768: "/images/campus-hero-768.webp",
  hero1280: "/images/campus-hero-1280.webp",
  hero1920: "/images/campus-hero-1920.webp",
  front480: "/images/campus-front-480.webp",
  front768: "/images/campus-front-768.webp",
  front1280: "/images/campus-front-1280.webp",
  vertical480: "/images/campus-vertical-480.webp",
  vertical768: "/images/campus-vertical-768.webp",
  botIcon128: "/images/bot-icon-128.webp",
  botIcon256: "/images/bot-icon-256.webp",
});

interface BrandLogoProps {
  /** "transparent" for dark/colored/photo surfaces and compact nav; "solid" for white/print surfaces. */
  variant?: "transparent" | "solid";
  size?: number;
  className?: string;
  /** Leave empty when adjacent visible text already announces the school name. */
  alt?: string;
  priority?: boolean;
}

export function BrandLogo({
  variant = "transparent",
  size = 44,
  className = "",
  alt = "",
  priority = false,
}: BrandLogoProps) {
  const src = variant === "solid" ? BRAND_ASSETS.logoLight : BRAND_ASSETS.logoTransparent;
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      decoding={priority ? "sync" : "async"}
      loading={priority ? "eager" : "lazy"}
      className={`shrink-0 object-contain ${className}`}
    />
  );
}
