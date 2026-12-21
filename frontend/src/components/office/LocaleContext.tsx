"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { OfficeLocale } from "@/lib/i18n/school-labels";

interface LocaleContextValue {
  locale: OfficeLocale;
  setLocale: (next: OfficeLocale) => void;
  t: (en: string, hi: string) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  setLocale: () => {},
  t: (en) => en,
});

const STORAGE_KEY = "skp_office_locale";

export function OfficeLocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<OfficeLocale>("en");

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return;
    }
    if (saved === "hi" || saved === "en") {
      document.documentElement.lang = saved;
      const timer = window.setTimeout(() => setLocaleState(saved as OfficeLocale), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  const setLocale = useCallback((next: OfficeLocale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors.
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
  }, []);

  const t = useCallback((en: string, hi: string) => (locale === "hi" ? hi : en), [locale]);

  return (
    <LocaleContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useOfficeLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}
