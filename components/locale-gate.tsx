"use client";

import { Fragment, useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/store/authStore";
import { getMyProfile } from "@/lib/profiles";
import {
  DEFAULT_LOCALE,
  getPreferredLocale,
  isLocale,
  persistLocale,
  setRenderingLocale,
  subscribeLocale,
} from "@/i18n";

const serverLocale = () => DEFAULT_LOCALE;

/**
 * Rendert die UI in der gewählten Sprache: während der Hydration Deutsch wie der Server, danach
 * einmal neu in der gewählten Sprache. Gleicht die Sprache nach dem Login mit `profiles.locale`
 * ab. Siehe i18n/index.ts.
 */
export function LocaleGate({ children }: { children: React.ReactNode }) {
  const locale = useSyncExternalStore(subscribeLocale, getPreferredLocale, serverLocale);
  // Vor den Kindern setzen, damit `t` beim Rendern der Kinder schon die richtige Sprache liefert.
  setRenderingLocale(locale);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const session = useAuthStore((s) => s.session);
  const { data: profile } = useQuery({
    queryKey: ["profile", "me"],
    queryFn: getMyProfile,
    enabled: !!session,
  });

  // Anderes Gerät oder Sprache woanders umgestellt: das Profil gewinnt.
  const profileLocale = profile?.locale;
  useEffect(() => {
    if (!isLocale(profileLocale) || profileLocale === getPreferredLocale()) return;
    if (persistLocale(profileLocale)) window.location.reload();
  }, [profileLocale]);

  return <Fragment key={locale}>{children}</Fragment>;
}
