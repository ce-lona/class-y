"use client";

import Link from "next/link";
import { ChevronRight, Scale } from "lucide-react";
import { fillTemplate } from "@/lib/format";
import { t } from "@/i18n";

const DOCS = [
  { href: "/agb", key: "agb" },
  { href: "/avv", key: "avv" },
  { href: "/datenschutz", key: "datenschutz" },
  { href: "/impressum", key: "impressum" },
] as const;

/**
 * Einstellungen › Firma (und Plattform › Einstellungen): gesammelter Zugriff auf die
 * aktuellen Rechtstexte (AGB, AVV-Vorlage, Datenschutzerklärung, Impressum).
 * Nur für Firmen- und Plattform-Admins (nicht für Trainer:innen/Buchhaltung).
 */
export function CompanyLegalCard({
  companyName,
  platform = false,
}: {
  companyName?: string;
  platform?: boolean;
}) {
  const title = platform ? t.legal.platformCardTitle : t.legal.companyCardTitle;
  const hint = platform
    ? t.legal.platformCardHint
    : fillTemplate(t.legal.companyCardHint, { company: companyName ?? "" });

  return (
    <section
      id="company-legal"
      data-testid="company-legal-card"
      className="flex scroll-mt-6 flex-col gap-3 rounded-xl border border-border bg-card p-5"
    >
      <div className="flex items-start gap-2.5">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <Scale className="size-4" />
        </div>
        <div className="min-w-0">
          <h2 className="font-heading text-base font-bold">{title}</h2>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
      </div>

      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {DOCS.map(({ href, key }) => (
          <li key={href}>
            <Link
              href={href}
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium transition-colors hover:bg-muted/60"
            >
              <span>{t.legal[key]}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
