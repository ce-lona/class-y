import { cookies } from "next/headers";
import { DEFAULT_LOCALE, getDictionary, isLocale, LOCALE_COOKIE, type Locale } from "@/i18n";

/**
 * Sprache für Server Components (die nie im Browser neu rendern) aus dem Cookie.
 * Macht die Seite dynamisch, deshalb nur dort nutzen, wo es wirklich nötig ist.
 */
export async function getServerLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export async function getServerT() {
  return getDictionary(await getServerLocale());
}
