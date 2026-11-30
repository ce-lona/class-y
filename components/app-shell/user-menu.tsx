"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { ChevronsUpDown, LogOut, Monitor, Moon, Sun, User } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useMyProfile, useUpdateMyLocale } from "@/hooks/useProfile";
import { signOut } from "@/lib/auth";
import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getPreferredLocale, LOCALES, persistLocale, t, type Locale } from "@/i18n";

/** Sprache wählen: in profiles.locale speichern, Cookie setzen und neu laden (auch im Profil mobil). */
export function useLocaleChoice() {
  const { data: profile } = useMyProfile();
  const [localeError, setLocaleError] = useState(false);
  const updateLocale = useUpdateMyLocale();
  const currentLocale = getPreferredLocale();

  async function chooseLocale(locale: Locale) {
    if (locale === currentLocale || updateLocale.isPending) return;
    setLocaleError(false);
    try {
      await updateLocale.mutateAsync(locale);
    } catch (error) {
      // Ohne Spalte profiles.locale (Migration noch nicht eingespielt) gilt die Wahl nur lokal.
      if (profile && "locale" in profile) {
        console.error(error);
        setLocaleError(true);
        return;
      }
    }
    // Reload, damit auch einmalig berechnete Texte umschalten. Ohne Cookie schaltet nur diese Seite.
    if (persistLocale(locale)) window.location.reload();
  }

  return { currentLocale, chooseLocale, localeError, pending: updateLocale.isPending };
}

export const themes = [
  { value: "light", label: t.theme.light, Icon: Sun },
  { value: "dark", label: t.theme.dark, Icon: Moon },
  { value: "system", label: t.theme.system, Icon: Monitor },
] as const;

/** Avatar unten in der Sidebar: Profil, Darstellung (Hell/Dunkel/System), Sprache, Abmelden. */
export function UserMenu({
  roleLabel,
  collapsed,
  compact = false,
}: {
  roleLabel: string;
  collapsed: boolean;
  /** Nur der runde Avatar (mobile Kopfleiste der Trainer:innen). */
  compact?: boolean;
}) {
  const session = useAuthStore((s) => s.session);
  const { data: profile } = useMyProfile();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const { currentLocale, chooseLocale, localeError, pending: localePending } = useLocaleChoice();
  const { showTrainerSection } = useWorkspace();
  const ref = useRef<HTMLButtonElement>(null);

  const name = profile?.full_name || session?.user.email || "";
  const initials = getInitials(profile?.full_name, session?.user.email);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = ref.current?.getBoundingClientRect();
    if (rect) {
      setPos(
        compact
          ? { right: Math.max(12, window.innerWidth - rect.right), top: rect.bottom + 6 }
          : { left: rect.left, bottom: window.innerHeight - rect.top + 6 },
      );
    }
    setOpen(true);
  }

  const itemClass =
    "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm font-semibold hover:bg-muted";

  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={toggle}
        data-tour="/profile"
        aria-label={t.userMenu.label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={name}
        className={cn(
          compact
            ? "grid size-8 place-items-center rounded-full"
            : "flex w-full items-center gap-2.5 rounded-[10px] p-2 text-left hover:bg-muted",
          collapsed && !compact && "justify-center px-0",
        )}
      >
        <span className="grid size-[30px] shrink-0 place-items-center rounded-full bg-primary font-heading text-xs font-extrabold text-primary-foreground">
          {initials}
        </span>
        {!collapsed && !compact && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm leading-tight font-bold">{name}</span>
              <span className="block truncate text-[12.5px] leading-tight text-muted-foreground">
                {roleLabel}
              </span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
          </>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            role="menu"
            aria-label={t.userMenu.label}
            style={pos}
            className="fixed z-50 w-60 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
          >
            <Link href="/profile" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
              <User className="size-4" />
              {t.userMenu.profile}
            </Link>
            {compact && showTrainerSection && (
              <p data-testid="admin-on-desktop-hint" className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
                <Monitor className="mr-1 inline size-3.5 align-[-2px]" />
                {t.shell.adminOnDesktop}
              </p>
            )}
            <div className="px-2 pt-2 pb-1 text-xs font-bold text-muted-foreground">
              {t.userMenu.appearance}
            </div>
            {themes.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={cn(itemClass, theme === value && "bg-accent text-accent-foreground")}
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
            <div className="px-2 pt-2 pb-1 text-xs font-bold text-muted-foreground">
              {t.userMenu.language}
            </div>
            {LOCALES.map((locale) => (
              <button
                key={locale}
                type="button"
                role="menuitemradio"
                lang={locale}
                aria-checked={currentLocale === locale}
                disabled={localePending}
                onClick={() => chooseLocale(locale)}
                className={cn(itemClass, currentLocale === locale && "bg-accent text-accent-foreground")}
              >
                <span className="grid size-4 place-items-center text-[10px] font-extrabold uppercase">
                  {locale}
                </span>
                {t.languages[locale]}
              </button>
            ))}
            {localeError && (
              <p role="alert" className="px-2 pt-1 text-xs text-destructive">
                {t.userMenu.languageError}
              </p>
            )}
            <div className="my-1 border-t border-border" />
            <button type="button" role="menuitem" onClick={() => signOut()} className={itemClass}>
              <LogOut className="size-4" />
              {t.auth.logout}
            </button>
          </div>
        </>
      )}
    </>
  );
}
