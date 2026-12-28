"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  normalizePublicLocale,
  PUBLIC_LOCALE_COOKIE,
  type PublicLocale,
} from "@/lib/i18n/public-locale";

interface PublicLocaleCtx {
  locale: PublicLocale;
  setLocale: (next: PublicLocale) => void;
  toggleLocale: () => void;
  tr: (en: string, hi: string) => string;
}

const Ctx = createContext<PublicLocaleCtx>({
  locale: "en",
  setLocale: () => {},
  toggleLocale: () => {},
  tr: (en) => en,
});

export function PublicLocaleProvider({
  initialLocale,
  children,
}: {
  initialLocale: PublicLocale;
  children: ReactNode;
}) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<PublicLocale>(normalizePublicLocale(initialLocale));

  const setLocale = useCallback(
    (next: PublicLocale) => {
      setLocaleState(next);
      try {
        document.cookie = `${PUBLIC_LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
        window.localStorage.setItem(PUBLIC_LOCALE_COOKIE, next);
        document.documentElement.lang = next;
      } catch {
        // Ignore storage errors in restricted browsers.
      }
      router.refresh();
    },
    [router]
  );

  const toggleLocale = useCallback(() => {
    setLocale(locale === "en" ? "hi" : "en");
  }, [locale, setLocale]);

  const tr = useCallback((en: string, hi: string) => (locale === "hi" ? hi : en), [locale]);

  return (
    <Ctx.Provider value={{ locale, setLocale, toggleLocale, tr }}>
      {children}
    </Ctx.Provider>
  );
}

export function usePublicLocale() {
  return useContext(Ctx);
}
