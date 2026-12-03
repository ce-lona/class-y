"use client";

import Link from "next/link";
import { Mail } from "lucide-react";
import { Logo } from "@/components/logo";
import { LegalLinks } from "@/components/legal-links";
import { LanguageSwitch } from "@/components/landing/landing-page";
import { buttonVariants } from "@/components/ui/button";
import { REFERRAL_BONUS_EUR, REFERRAL_EMAIL } from "@/constants/referral";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

/** Bonusbetrag ohne Nachkommastellen: „100 €“ bzw. „€100“. */
export function formatReferralAmount(): string {
  return new Intl.NumberFormat(intlLocale(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(REFERRAL_BONUS_EUR);
}

/** E-Mail-Link mit vorbereitetem Betreff und Text für die Meldung einer Empfehlung. */
export function referralMailto(): string {
  const r = t.referral;
  return `mailto:${REFERRAL_EMAIL}?subject=${encodeURIComponent(r.mailSubject)}&body=${encodeURIComponent(r.mailBody)}`;
}

/**
 * Öffentliche Seite /empfehlungsbonus: Angebot, Ablauf, Teilnahmebedingungen, Datenschutzhinweis.
 * Ziel des Buttons auf lonavel.com und von „Zeig mir mehr“ im Hinweis für Trainer:innen.
 * Texte erst beim Rendern lesen (Server rendert Deutsch, <LocaleGate> danach die gewählte Sprache).
 */
export function ReferralPage() {
  const r = t.referral;
  const values = { amount: formatReferralAmount(), email: REFERRAL_EMAIL };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <header className="flex h-16 items-center justify-between gap-4 border-b border-border px-5 sm:px-12">
        <Link href="/" className="text-xl">
          <Logo aria-hidden="true" />
          <span className="sr-only">{t.legal.backHome}</span>
        </Link>
        <Link href="/login" className={buttonVariants({ variant: "outline", size: "sm" })}>
          {r.login}
        </Link>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-10 sm:px-8 sm:py-14">
        <p className="text-sm font-semibold text-accent-foreground">{r.eyebrow}</p>
        <h1 className="mt-2 font-heading text-3xl leading-tight font-bold text-balance sm:text-4xl">
          {fillTemplate(r.headline, values)}
        </h1>
        <p className="mt-4 text-lg text-foreground">{fillTemplate(r.lead, values)}</p>

        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <a href={referralMailto()} data-testid="referral-mail" className={buttonVariants({ size: "lg" })}>
            <Mail className="size-4" />
            {r.recommendCta}
          </a>
          <span className="text-sm text-muted-foreground">{fillTemplate(r.recommendHint, values)}</span>
        </div>

        <section className="mt-10 rounded-xl border border-border bg-card p-5 sm:p-6" aria-labelledby="referral-steps">
          <h2 id="referral-steps" className="font-heading text-lg font-bold">
            {r.stepsTitle}
          </h2>
          <ol className="mt-4 grid gap-4 sm:grid-cols-3">
            {r.steps.map((step, index) => (
              <li key={step.title} className="flex gap-3 sm:flex-col sm:gap-2">
                <span
                  aria-hidden="true"
                  className="grid size-7 flex-none place-items-center rounded-full bg-count-bg font-heading text-sm font-bold text-count"
                >
                  {index + 1}
                </span>
                <div>
                  <p className="font-semibold">{fillTemplate(step.title, values)}</p>
                  <p className="text-sm text-muted-foreground">{fillTemplate(step.text, values)}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-10" aria-labelledby="referral-terms">
          <h2 id="referral-terms" className="font-heading text-xl font-bold">
            {r.termsTitle}
          </h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            {r.terms.map((term) => (
              <li key={term}>{fillTemplate(term, values)}</li>
            ))}
          </ul>
        </section>

        <section className="mt-10" aria-labelledby="referral-privacy">
          <h2 id="referral-privacy" className="font-heading text-xl font-bold">
            {r.privacyTitle}
          </h2>
          <p className="mt-3 text-muted-foreground">{r.privacyText}</p>
          <Link href="/datenschutz" className="mt-2 inline-block font-semibold text-primary hover:underline">
            {r.privacyLink}
          </Link>
        </section>
      </main>

      <footer
        className={cn(
          "flex flex-col gap-2 border-t border-border bg-card px-5 py-6 text-sm text-muted-foreground",
          "sm:flex-row sm:items-center sm:justify-between sm:px-12",
        )}
      >
        <p>{t.landing.footerCopyright}</p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <LegalLinks />
          <LanguageSwitch />
        </div>
      </footer>
    </div>
  );
}
