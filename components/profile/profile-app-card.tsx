"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import { KeyRound, LogOut, Monitor, Smartphone } from "lucide-react";
import { ChoicePills } from "@/components/choice-pills";
import { SectionHeading } from "@/components/profile/profile-parts";
import { themes, useLocaleChoice } from "@/components/app-shell/user-menu";
import { useHasMobileHeader } from "@/components/app-shell/mobile-header-actions";
import { useViewedPerson } from "@/hooks/useViewAs";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Button, buttonVariants } from "@/components/ui/button";
import { LegalLinks } from "@/components/legal-links";
import { signOut } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { LOCALES, t, type Locale } from "@/i18n";

/**
 * Handy (mit Trainer-Leiste): Darstellung, Sprache und Abmelden aus dem früheren Avatar-Menü,
 * unten im Profil. Je zwei bzw. drei Optionen als Pills. Auf dem Desktop bleibt das Menü.
 */
export function ProfileAppCard() {
  const hasMobileHeader = useHasMobileHeader();
  const viewed = useViewedPerson();
  const { theme, setTheme } = useTheme();
  const { currentLocale, chooseLocale, localeError } = useLocaleChoice();
  const { showTrainerSection } = useWorkspace();
  if (!hasMobileHeader) return null;

  return (
    <section className="min-w-0 md:hidden" data-testid="profile-app">
      <SectionHeading icon={Smartphone} title={t.profileCards.appTitle} />
      <div className="space-y-3.5 rounded-xl border border-border bg-card p-4">
        {showTrainerSection && (
          <p data-testid="admin-on-desktop-hint" className="text-xs text-muted-foreground">
            <Monitor className="mr-1 inline size-3.5 align-[-2px]" />
            {t.shell.adminOnDesktop}
          </p>
        )}
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-muted-foreground">{t.userMenu.appearance}</div>
          <ChoicePills
            label={t.userMenu.appearance}
            value={(theme as (typeof themes)[number]["value"] | undefined) ?? "system"}
            onChange={setTheme}
            stretch
            options={themes.map(({ value, label, Icon }) => ({
              value,
              label,
              mark: <Icon className="size-3.5" />,
            }))}
          />
        </div>
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-muted-foreground">{t.userMenu.language}</div>
          <ChoicePills<Locale>
            label={t.userMenu.language}
            value={currentLocale}
            onChange={(l) => void chooseLocale(l)}
            stretch
            options={LOCALES.map((l) => ({ value: l, label: t.languages[l] }))}
          />
          {localeError && (
            <p role="alert" className="text-xs text-destructive">
              {t.userMenu.languageError}
            </p>
          )}
        </div>
        {!viewed && (
          <Link
            href="/reset-password"
            data-testid="profile-app-change-password"
            className={cn(buttonVariants({ variant: "outline" }), "w-full gap-2")}
          >
            <KeyRound className="size-4" />
            {t.profileCards.changePassword}
          </Link>
        )}
        <Button type="button" variant="outline" className="w-full gap-2 text-destructive" onClick={() => signOut()}>
          <LogOut className="size-4" />
          {t.auth.logout}
        </Button>
        <LegalLinks className="justify-center border-t border-border pt-3 text-xs text-muted-foreground" />
      </div>
    </section>
  );
}
