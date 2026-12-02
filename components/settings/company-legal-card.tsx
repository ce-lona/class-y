"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, Scale } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LegalDocumentDrawer } from "@/components/legal/legal-document-drawer";
import { useCompanyLegalDocuments } from "@/hooks/useLegalDocuments";
import type { CompanyLegalDocument } from "@/lib/legalDocuments";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { t } from "@/i18n";

const DOCS = [
  { href: "/agb", key: "agb" },
  { href: "/avv", key: "avv" },
  { href: "/datenschutz", key: "datenschutz" },
  { href: "/impressum", key: "impressum" },
] as const;

const V = t.legal.versions;

/**
 * Einstellungen › Firma (und Plattform › Einstellungen): gesammelter Zugriff auf die
 * aktuellen Rechtstexte (AGB, AVV-Vorlage, Datenschutzerklärung, Impressum) sowie
 * versionierte Updates/Nachträge inkl. verbindlicher Klick-Annahme und Nachweis.
 * Nur für Firmen- und Plattform-Admins (nicht für Trainer:innen/Buchhaltung).
 */
export function CompanyLegalCard({
  companyId,
  companyName,
  canAccept = false,
  platform = false,
}: {
  companyId?: string;
  companyName?: string;
  canAccept?: boolean;
  platform?: boolean;
}) {
  const { data: versionedDocs = [] } = useCompanyLegalDocuments(companyId, !platform && Boolean(companyId));
  const [openDoc, setOpenDoc] = useState<CompanyLegalDocument | null>(null);

  const title = platform ? t.legal.platformCardTitle : t.legal.companyCardTitle;
  const hint = platform
    ? t.legal.platformCardHint
    : fillTemplate(t.legal.companyCardHint, { company: companyName ?? "" });

  return (
    <>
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

        {!platform && versionedDocs.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
              {V.sectionTitle}
            </h3>
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
              {versionedDocs.map((doc) => {
                const isAccepted = Boolean(doc.acceptance);
                const isOpen = doc.requires_acceptance && !isAccepted && !doc.superseded_at;
                return (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => setOpenDoc(doc)}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold">{doc.title}</span>
                          {isAccepted ? (
                            <Badge variant="secondary" className="gap-1 bg-success/15 text-[11px] text-success">
                              <CheckCircle2 className="size-3" />
                              {V.statusAccepted}
                            </Badge>
                          ) : isOpen ? (
                            <Badge variant="secondary" className="bg-warning-bg text-[11px] text-warning">
                              {V.statusOpen}
                            </Badge>
                          ) : doc.superseded_at ? (
                            <Badge variant="outline" className="text-[11px]">
                              {V.statusSuperseded}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {doc.acceptance
                            ? fillTemplate(V.acceptedProof, {
                                name: doc.acceptance.signer_name,
                                email: doc.acceptance.signer_email,
                                date: formatDateDE(doc.acceptance.accepted_at.slice(0, 10)),
                              })
                            : fillTemplate(V.versionMeta, {
                                version: doc.version,
                                date: formatDateDE(doc.effective_from),
                              })}
                        </p>
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      {companyId && (
        <LegalDocumentDrawer
          doc={openDoc}
          companyId={companyId}
          companyName={companyName ?? ""}
          canAccept={canAccept}
          onClose={() => setOpenDoc(null)}
        />
      )}
    </>
  );
}
