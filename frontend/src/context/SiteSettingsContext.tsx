"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { CONFIRMED_SCHOOL_INFO, type PublicSchoolProjection } from "@/lib/school";

export interface SiteSettings {
  schoolName: string;
  formattedAddress: string;
  village: string | null;
  road: string | null;
  blockCity: string | null;
  district: string | null;
  state: string | null;
  pinCode: string | null;
  country: string;
  phone: string | null;
  email: string | null;
  officeHours: string | null;
  directorName: string | null;
  principalName: string | null;
  affiliationCode: string | null;
  udiseCode: string | null;
  academicSession: string | null;
  socialLinks: Record<string, string>;
  publishedRowPresent: boolean;
  loading: boolean;
  source: "supabase" | "confirmed_identity_fallback";
}

const DEFAULTS: SiteSettings = {
  schoolName: CONFIRMED_SCHOOL_INFO.schoolName,
  formattedAddress: CONFIRMED_SCHOOL_INFO.formattedAddress,
  village: CONFIRMED_SCHOOL_INFO.village,
  road: CONFIRMED_SCHOOL_INFO.road,
  blockCity: CONFIRMED_SCHOOL_INFO.blockCity,
  district: CONFIRMED_SCHOOL_INFO.district,
  state: CONFIRMED_SCHOOL_INFO.state,
  pinCode: CONFIRMED_SCHOOL_INFO.pinCode,
  country: CONFIRMED_SCHOOL_INFO.country,
  phone: null,
  email: null,
  officeHours: null,
  directorName: null,
  principalName: null,
  affiliationCode: null,
  udiseCode: null,
  academicSession: null,
  socialLinks: {},
  publishedRowPresent: false,
  loading: true,
  source: "confirmed_identity_fallback",
};

const SiteSettingsContext = createContext<SiteSettings>(DEFAULTS);

export function SiteSettingsProvider({
  children,
  initialSchool,
}: {
  children: ReactNode;
  initialSchool?: PublicSchoolProjection | null;
}) {
  const [settings, setSettings] = useState<SiteSettings>(() =>
    initialSchool
      ? {
          schoolName: initialSchool.schoolName,
          formattedAddress: initialSchool.formattedAddress,
          village: initialSchool.village,
          road: initialSchool.road,
          blockCity: initialSchool.blockCity,
          district: initialSchool.district,
          state: initialSchool.state,
          pinCode: initialSchool.pinCode,
          country: initialSchool.country,
          phone: initialSchool.phone,
          email: initialSchool.email,
          officeHours: initialSchool.officeHours,
          directorName: initialSchool.directorName,
          principalName: initialSchool.principalName,
          affiliationCode: initialSchool.affiliationCode,
          udiseCode: initialSchool.udiseCode,
          academicSession: initialSchool.academicSession,
          socialLinks: initialSchool.socialLinks ?? {},
          publishedRowPresent: initialSchool.publishedRowPresent,
          loading: false,
          source: initialSchool.publishedRowPresent ? "supabase" : "confirmed_identity_fallback",
        }
      : DEFAULTS
  );

  useEffect(() => {
    if (initialSchool) return;
    let active = true;
    fetch("/api/v1/public/school", { headers: { Accept: "application/json" } })
      .then((res) => (res.ok ? (res.json() as Promise<any>) : null))
      .then((json) => {
        if (!active || !json?.school) {
          if (active) setSettings((prev) => ({ ...prev, loading: false }));
          return;
        }
        const s = json.school as PublicSchoolProjection;
        setSettings({
          schoolName: s.schoolName || CONFIRMED_SCHOOL_INFO.schoolName,
          formattedAddress: s.formattedAddress || CONFIRMED_SCHOOL_INFO.formattedAddress,
          village: s.village,
          road: s.road,
          blockCity: s.blockCity,
          district: s.district,
          state: s.state,
          pinCode: s.pinCode,
          country: s.country || "India",
          phone: s.phone,
          email: s.email,
          officeHours: s.officeHours,
          directorName: s.directorName,
          principalName: s.principalName,
          affiliationCode: s.affiliationCode,
          udiseCode: s.udiseCode,
          academicSession: s.academicSession,
          socialLinks: s.socialLinks ?? {},
          publishedRowPresent: Boolean(s.publishedRowPresent),
          loading: false,
          source: json.source === "supabase" ? "supabase" : "confirmed_identity_fallback",
        });
      })
      .catch(() => {
        if (active) setSettings((prev) => ({ ...prev, loading: false }));
      });
    return () => {
      active = false;
    };
  }, [initialSchool]);

  return <SiteSettingsContext.Provider value={settings}>{children}</SiteSettingsContext.Provider>;
}

export const useSiteSettings = () => useContext(SiteSettingsContext);
