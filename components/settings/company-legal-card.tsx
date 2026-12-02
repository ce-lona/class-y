"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCheck2,
  FilePlus2,
  FileText,
  Scale,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LegalDocumentDrawer } from "@/components/legal/legal-document-drawer";
import { useCompanyLegalDocuments } from "@/hooks/useLegalDocuments";
import type { CompanyLegalDocument } from "@/lib/legalDocuments";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const DOCS = [
  { href: "/agb", key: "agb" },
  { href: "/avv", key: "avv" },
  { href: "/datenschutz", key: "datenschutz" },
  { href: "/impressum", key: "impressum" },
] as const;

const V = t.legal.versions;

/** Eine Zeile: Icon | Titel + Meta | Status | Aktion. Status und Aktion sind über alle Zeilen bündig. */
const ROW =
  "grid w-full grid-cols-[28px_minmax(0,1fr)_auto_28px] items-center gap-x-2.5 px-4 py-2 text-left transition-colors hover:bg-muted/60 sm:grid-cols-[28px_minmax(0,1fr)_104px_28px]";

function DocIcon({ tone, children }: { tone: "neutral" | "open" | "accepted"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "flex size-7 items-center justify-center rounded-md [&_svg]:size-3.5",
        tone === "neutral" && "bg-muted text-muted-foreground",
        tone === "open" && "bg-warning-bg text-warning",
        tone === "accepted" && "bg-success/15 text-success",
      )}
    >
      {children}
    </span>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return <h3 className="px-4 pt-2 pb-1 text-xs font-bold text-muted-foreground">{children}</h3>;
}

/**
 * Einstellungen › Firma (und Plattform › Einstellungen): Card „Dokumente“ mit den aktuellen
 * Rechtstexten (AGB, AVV, Datenschutzerklärung, Impressum) und versionierten Nachträgen inkl.
 * verbindlicher Klick-Annahme. Offene Nachträge stehen gesammelt als Hinweis oben.
 * Sichtbar nur für Firmen- und Plattform-Admins (Tab „Firma“ bzw. Plattform-Einstellungen,
 * RLS über `can_read_legal_documents`); annehmen können nur Firmen-Admins.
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
  const [showSuperseded, setShowSuperseded] = useState(false);

  const title = platform ? t.legal.platformCardTitle : t.legal.companyCardTitle;
  const hint = platform
    ? t.legal.platformCardHint
    : fillTemplate(t.legal.companyCardHint, { company: companyName ?? "" });

  const isPending = (d: CompanyLegalDocument) => d.requires_acceptance && !d.acceptance && !d.superseded_at;
  const pending = versionedDocs.filter(isPending);
  const current = [...versionedDocs.filter((d) => !d.superseded_at)].sort(
    (a, b) => Number(isPending(b)) - Number(isPending(a)),
  );
  const superseded = versionedDocs.filter((d) => d.superseded_at);
  const metaKey = platform ? "platformMeta" : "companyMeta";

  return (
    <>
      <section
        id="company-legal"
        data-testid="company-legal-card"
        className="flex scroll-mt-6 flex-col overflow-hidden rounded-xl border border-border bg-card"
      >
        <div className="flex items-start gap-2.5 p-5 pb-3">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
            <Scale className="size-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-heading text-base font-bold">{title}</h2>
            <p className="text-sm text-muted-foreground">{hint}</p>
          </div>
        </div>

        {!platform && pending.length > 0 && (
          <div
            data-testid="company-legal-pending"
            className="mx-5 mb-3 flex items-center gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning"
          >
            <FilePlus2 className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="font-bold">
                {fillTemplate(pending.length === 1 ? V.pendingOne : V.pendingMany, { count: pending.length })}
              </span>
              {pending.length === 1 && (
                <> · {fillTemplate(V.effectiveFrom, { date: formatDateDE(pending[0].effective_from) })}</>
              )}
            </span>
            <button
              type="button"
              onClick={() => setOpenDoc(pending[0])}
              className="shrink-0 font-bold underline underline-offset-2"
            >
              {V.reviewAction}
            </button>
          </div>
        )}

        <GroupLabel>{t.legal.groupTexts}</GroupLabel>
        <ul className="divide-y divide-border border-y border-border">
          {DOCS.map(({ href, key }) => (
            <li key={href} className={ROW}>
              <DocIcon tone="neutral">
                <FileText />
              </DocIcon>
              <Link href={href} className="min-w-0 hover:underline">
                <div className="truncate text-sm font-semibold">{t.legal[key]}</div>
                <div className="truncate text-xs text-muted-foreground">{t.legal[metaKey][key]}</div>
              </Link>
              <span />
              <Link
                href={`${href}?print=1`}
                target="_blank"
                rel="noopener"
                aria-label={fillTemplate(t.legal.printDoc, { title: t.legal[key] })}
                title={fillTemplate(t.legal.printDoc, { title: t.legal[key] })}
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-primary hover:ring-1 hover:ring-border"
              >
                <FileText className="size-3.5" />
              </Link>
            </li>
          ))}
        </ul>

        {!platform && versionedDocs.length > 0 && (
          <>
            <GroupLabel>{V.sectionTitle}</GroupLabel>
            <ul className="divide-y divide-border border-t border-border">
              {[...current, ...(showSuperseded ? superseded : [])].map((doc) => {
                const open = isPending(doc);
                const accepted = Boolean(doc.acceptance);
                return (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => setOpenDoc(doc)}
                      className={cn(ROW, open && "bg-warning-bg/50")}
                    >
                      <DocIcon tone={open ? "open" : accepted ? "accepted" : "neutral"}>
                        {accepted ? <FileCheck2 /> : open ? <FilePlus2 /> : <FileText />}
                      </DocIcon>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{doc.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {doc.acceptance
                            ? fillTemplate(V.acceptedShort, {
                                name: doc.acceptance.signer_name,
                                date: formatDateDE(doc.acceptance.accepted_at.slice(0, 10)),
                              })
                            : fillTemplate(V.versionMeta, {
                                version: doc.version,
                                date: formatDateDE(doc.effective_from),
                              })}
                        </span>
                      </span>
                      <span className="justify-self-start">
                        {doc.superseded_at ? (
                          <Badge variant="outline" className="text-[11px]">
                            {V.statusSuperseded}
                          </Badge>
                        ) : accepted ? (
                          <Badge variant="secondary" className="gap-1 bg-success/15 text-[11px] text-success">
                            <CheckCircle2 className="size-3" />
                            {V.statusAccepted}
                          </Badge>
                        ) : open ? (
                          <Badge variant="secondary" className="bg-warning-bg text-[11px] text-warning">
                            {V.statusOpen}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[11px]">
                            {V.statusInfo}
                          </Badge>
                        )}
                      </span>
                      <span className="flex size-7 items-center justify-center text-muted-foreground">
                        <FileText className="size-3.5" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {superseded.length > 0 && (
              <button
                type="button"
                onClick={() => setShowSuperseded((v) => !v)}
                className="flex items-center gap-1 border-t border-border px-4 py-2 text-xs text-muted-foreground transition-colors hover:text-primary"
              >
                {showSuperseded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                {showSuperseded
                  ? V.hideSuperseded
                  : fillTemplate(superseded.length === 1 ? V.showSupersededOne : V.showSupersededMany, {
                      count: superseded.length,
                    })}
              </button>
            )}
          </>
        )}
        <div className="h-1" />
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
