"use client";

import { useState } from "react";
import { CheckCircle2, Printer, ShieldCheck } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LegalMarkdown } from "@/components/legal-markdown";
import { useAcceptLegalDocument } from "@/hooks/useLegalDocuments";
import type { CompanyLegalDocument } from "@/lib/legalDocuments";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { t } from "@/i18n";

const V = t.legal.versions;

/**
 * Drawer zum Prüfen und verbindlichen Annehmen einer Dokumentversion (AGB-/AVV-Update oder Nachtrag).
 * Zeigt den unveränderlichen Markdown-Snapshot, SHA-256-Prüfsumme und ggf. den gespeicherten Nachweis.
 */
export function LegalDocumentDrawer({
  doc,
  companyId,
  companyName,
  canAccept,
  onClose,
}: {
  doc: CompanyLegalDocument | null;
  companyId: string;
  companyName: string;
  canAccept: boolean;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accept = useAcceptLegalDocument(companyId);

  if (!doc) return null;

  const isAccepted = Boolean(doc.acceptance);
  const needsAction = doc.requires_acceptance && !isAccepted && !doc.superseded_at && canAccept;
  const consentText = fillTemplate(V.consentText, {
    company: companyName,
    title: doc.title,
    version: doc.version,
    date: formatDateDE(doc.effective_from),
  });

  async function handleAccept() {
    if (!doc || !checked || accept.isPending) return;
    setError(null);
    try {
      await accept.mutateAsync({ documentVersionId: doc.id, consentText });
      setChecked(false);
      onClose();
    } catch (e) {
      console.error(e);
      setError(V.acceptError);
    }
  }

  return (
    <Drawer
      open={Boolean(doc)}
      onClose={() => {
        setChecked(false);
        setError(null);
        onClose();
      }}
      title={doc.title}
      description={fillTemplate(V.versionMeta, {
        version: doc.version,
        date: formatDateDE(doc.effective_from),
      })}
      className="max-w-2xl"
      footer={
        needsAction ? (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-foreground">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 size-4 rounded border-input accent-primary"
              />
              <span>{consentText}</span>
            </label>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="size-3.5" />
                <span>{t.legal.print}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!checked || accept.isPending}
                disabledReason={!checked ? V.acceptDisabledReason : undefined}
                onClick={() => void handleAccept()}
              >
                <ShieldCheck className="size-4" />
                <span>{V.acceptButton}</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="size-3.5" />
              <span>{t.legal.print}</span>
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {t.common.close}
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{V.types[doc.doc_type]}</Badge>
          {isAccepted ? (
            <Badge variant="secondary" className="gap-1 bg-success/15 text-success">
              <CheckCircle2 className="size-3" />
              {V.statusAccepted}
            </Badge>
          ) : doc.superseded_at ? (
            <Badge variant="outline">{V.statusSuperseded}</Badge>
          ) : doc.requires_acceptance ? (
            <Badge variant="secondary" className="bg-warning-bg text-warning">
              {V.statusOpen}
            </Badge>
          ) : (
            <Badge variant="outline">{V.statusInfo}</Badge>
          )}
          <span
            className="ml-auto font-mono text-[11px] text-muted-foreground"
            title={`${V.hashLabel}: ${doc.content_sha256}`}
          >
            SHA-256: {doc.content_sha256.slice(0, 12)}…
          </span>
        </div>

        {doc.acceptance && (
          <div className="rounded-lg border border-success/30 bg-success/5 px-3.5 py-2.5 text-xs text-foreground">
            <p className="font-semibold text-success">
              {fillTemplate(V.acceptedProof, {
                name: doc.acceptance.signer_name,
                email: doc.acceptance.signer_email,
                date: formatDateDE(doc.acceptance.accepted_at.slice(0, 10)),
              })}
            </p>
            <p className="mt-1 text-muted-foreground">{doc.acceptance.consent_text}</p>
          </div>
        )}

        {doc.summary && (
          <div className="rounded-lg border border-border bg-muted/60 px-3.5 py-2.5 text-sm">
            <p className="text-xs font-bold text-muted-foreground">{V.summaryTitle}</p>
            <p className="mt-1 whitespace-pre-line">{doc.summary}</p>
          </div>
        )}

        <div className="rounded-lg border border-border bg-background p-4">
          <LegalMarkdown source={doc.content_md} className="space-y-3 text-sm leading-relaxed" />
        </div>
      </div>
    </Drawer>
  );
}
