// Einstieg für alle UI-Texte: `import { t } from "@/i18n"`.
//
// `t` ist ein Proxy, der jeden Zugriff erst beim Lesen in der aktiven Sprache auflöst. Deshalb
// funktionieren auch Aliase auf Modulebene wie `const B = t.contractBoard` weiter. Die Sprache
// kommt aus einem Cookie (gesetzt beim Umschalten im Benutzermenü und beim Login aus
// `profiles.locale`). Der Server rendert immer Deutsch; im Browser bleibt es während der
// Hydration bei Deutsch, danach rendert <LocaleGate> den Baum einmal in der gewählten Sprache neu.
// Texte, die auf Modulebene einmalig gelesen werden, sind sofort in der gewählten Sprache. In
// Komponenten, die schon auf dem Server sichtbar sind (Login, Startseite), Texte deshalb erst beim
// Rendern lesen, sonst passt die Hydration nicht.
// Sprachwechsel lädt die Seite neu, damit auch einmalig berechnete Texte (z.B. Zod-Meldungen)
// stimmen.
//
// Verbindliche Dokumente (Gutschrift-/Rechnungs-PDFs, Abrechnungsexport) und die Rechtstexte
// bleiben Deutsch und importieren dafür `de` direkt aus `@/i18n/de`.

import { de } from "./de";
import { en } from "./en";
import type { Locale, Messages } from "./types";

export type { Locale, Messages } from "./types";

export const LOCALES = ["de", "en"] as const satisfies readonly Locale[];
export const DEFAULT_LOCALE: Locale = "de";
export const LOCALE_COOKIE = "classy_locale";

const dictionaries: Record<Locale, Messages> = { de, en };

export function isLocale(value: unknown): value is Locale {
  return value === "de" || value === "en";
}

export function getDictionary(locale: Locale): Messages {
  return dictionaries[locale];
}

function readCookieLocale(): Locale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]+)`));
  const value = match?.[1];
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** Gewählte Sprache dieses Browsers (Cookie). Auf dem Server immer Deutsch. */
let preferred: Locale = readCookieLocale();
/**
 * Sprache, in der gerade gerendert wird. Startet mit der gewählten Sprache, damit Texte, die beim
 * Laden eines Moduls einmalig gelesen werden (z.B. Optionslisten, Zod-Meldungen), schon stimmen.
 * <LocaleGate> setzt sie beim Rendern: während der Hydration Deutsch (wie der Server), danach die
 * gewählte Sprache.
 */
let rendering: Locale = preferred;
const listeners = new Set<() => void>();

/** Sprache, in der gerade gerendert wird. */
export function getLocale(): Locale {
  return rendering;
}

/** Gewählte Sprache, unabhängig von der Hydration (für Umschalter und Profil-Abgleich). */
export function getPreferredLocale(): Locale {
  return preferred;
}

/** Nur für <LocaleGate>. */
export function setRenderingLocale(locale: Locale): void {
  rendering = locale;
}

/** Für useSyncExternalStore in <LocaleGate>. */
export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Locale-String für Intl/toLocale*String passend zur aktiven Sprache. */
export function intlLocale(): string {
  return getLocale() === "en" ? "en-GB" : "de-DE";
}

/**
 * Speichert die Sprache im Cookie. Gibt false zurück, wenn der Browser das Cookie nicht
 * annimmt; dann schaltet nur die laufende Seite um (kein Reload, sonst droht eine Schleife).
 */
export function persistLocale(locale: Locale): boolean {
  if (typeof document === "undefined") return false;
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; SameSite=Lax`;
  preferred = locale;
  const stored = readCookieLocale() === locale;
  if (!stored) listeners.forEach((listener) => listener());
  return stored;
}

type Node = Record<PropertyKey, unknown>;

function resolve(path: readonly PropertyKey[]): Node {
  let value: unknown = dictionaries[getLocale()];
  for (const key of path) value = (value as Node)[key];
  return value as Node;
}

const nodes = new Map<string, object>();

function node(path: readonly PropertyKey[]): object {
  const cacheKey = path.join("\u0000");
  const cached = nodes.get(cacheKey);
  if (cached) return cached;

  let shape: unknown = de;
  for (const key of path) shape = (shape as Node)[key];

  const get = (prop: PropertyKey): unknown => {
    const value = resolve(path)[prop];
    if (typeof prop === "string" && value !== null && typeof value === "object") {
      return node([...path, prop]);
    }
    return value;
  };

  const target: object = Array.isArray(shape) ? [] : {};
  const proxy = new Proxy(target, {
    get(_target, prop) {
      return get(prop);
    },
    has(_target, prop) {
      return prop in resolve(path);
    },
    ownKeys() {
      return Reflect.ownKeys(resolve(path));
    },
    getOwnPropertyDescriptor(target, prop) {
      const descriptor = Reflect.getOwnPropertyDescriptor(resolve(path), prop);
      if (!descriptor) return undefined;
      if (prop === "length" && Array.isArray(target)) {
        return { ...descriptor, value: (resolve(path) as unknown as unknown[]).length };
      }
      return { ...descriptor, configurable: true, value: get(prop) };
    },
  });
  nodes.set(cacheKey, proxy);
  return proxy;
}

/** Alle UI-Texte in der aktiven Sprache. Typisiert wie das deutsche Original. */
export const t = node([]) as typeof de;
