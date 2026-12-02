"use client";

import { useState } from "react";
import { Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LegalDocumentDrawer } from "@/components/legal/legal-document-drawer";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useCompanyLegalDocuments } from "@/hooks/useLegalDocuments";
import type { CompanyLegalDocument } from "@/lib/legalDocuments";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { t } from "@/i18n";

const V = t.legal.versions;

/**
 * Dezenter Hinweis-Banner für Company-Admins, sobald ein verbindliches AGB-/AVV-Update oder ein
 * Nachtrag auf Bestätigung wartet. Für Trainer:innen, Koordination und Buchhaltung unsichtbar.
 */
export function CompanyLegalBanner() {
  const { myCompany, viewingPerson } = useWorkspace();
  const isCompanyAdmin = myCompany?.role === "company_admin";
  const { data: docs } = useCompanyLegalDocuments(myCompany?.id, isCompanyAdmin && !viewingPerson);
  const [openDoc, setOpenDoc] = useState<CompanyLegalDocument | null>(null);

  if (!myCompany || !isCompanyAdmin || viewingPerson) return null;

  const pending = (docs ?? []).filter((d) => d.requires_acceptance && !d.acceptance && !d.superseded_at);
  if (pending.length === 0) return null;

  const first = pending[0];
  const text =
    pending.length === 1
      ? fillTemplate(V.bannerSingle, {
          title: first.title,
          version: first.version,
          date: formatDateDE(first.effective_from),
        })
      : fillTemplate(V.bannerMultiple, { count: pending.length });

  return (
    <>
      <div
        data-testid="company-legal-banner"
        className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-warning/30 bg-warning-bg px-5 py-2 text-sm text-foreground sm:px-8"
      >
        <Scale className="size-4 shrink-0 text-warning" />
        <span className="min-w-0 flex-1 font-medium">{text}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpenDoc(first)}>
          {V.bannerAction}
        </Button>
      </div>
      <LegalDocumentDrawer
        doc={openDoc}
        companyId={myCompany.id}
        companyName={myCompany.name}
        canAccept={!viewingPerson}
        onClose={() => setOpenDoc(null)}
      />
    </>
  );
}
