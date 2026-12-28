import { cookies } from "next/headers";
import { normalizePublicLocale, PUBLIC_LOCALE_COOKIE, type PublicLocale } from "./public-locale";

export async function getServerPublicLocale(): Promise<PublicLocale> {
  try {
    const store = await cookies();
    return normalizePublicLocale(store.get(PUBLIC_LOCALE_COOKIE)?.value);
  } catch {
    return "en";
  }
}
