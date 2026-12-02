"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, FileCheck2, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCompanies } from "@/hooks/useCompanies";
import { usePlatformLegalDocuments, usePublishLegalDocument } from "@/hooks/useLegalDocuments";
import type { LegalDocType } from "@/lib/legalDocuments";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { t } from "@/i18n";

const V = t.legal.versions;

function defaultEffectiveDate(docType: LegalDocType): string {
  const days = docType === "agb" ? 45 : 30;
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Plattform › Einstellungen: versionierte AGB-/AVV-Updates und firmenspezifische Nachträge
 * unveränderlich veröffentlichen und Annahme-Status aller Firmen einsehen.
 */
export function PlatformLegalVersionsCard() {
  const { data: docs = [] } = usePlatformLegalDocuments();
  const { data: companies = [] } = useCompanies();
  const publish = usePublishLegalDocument();

  const [open, setOpen] = useState(false);
  const [docType, setDocType] = useState<LegalDocType>("avv");
  const [companyId, setCompanyId] = useState<string>("");
  const [version, setVersion] = useState("");
  const [title, setTitle] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(() => defaultEffectiveDate("avv"));
  const [summary, setSummary] = useState("");
  const [contentMd, setContentMd] = useState("");
  const [requiresAcceptance, setRequiresAcceptance] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const valid =
    version.trim().length > 0 &&
    title.trim().length > 0 &&
    effectiveFrom.trim().length > 0 &&
    contentMd.trim().length > 0;

  function openNew() {
    setDocType("avv");
    setCompanyId("");
    setVersion("");
    setTitle("");
    setEffectiveFrom(defaultEffectiveDate("avv"));
    setSummary("");
    setContentMd("");
    setRequiresAcceptance(true);
    setError(null);
    setOpen(true);
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || publish.isPending) return;
    setError(null);
    try {
      await publish.mutateAsync({
        docType,
        companyId: companyId || null,
        version: version.trim(),
        title: title.trim(),
        summary: summary.trim(),
        contentMd: contentMd.trim(),
        effectiveFrom,
        requiresAcceptance,
      });
      setOpen(false);
    } catch (err) {
      console.error(err);
      setError(V.publishError);
    }
  }

  return (
    <>
      <section
        data-testid="platform-legal-versions-card"
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
              <FileCheck2 className="size-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-heading text-base font-bold">{V.platformTitle}</h2>
              <p className="text-sm text-muted-foreground">{V.platformHint}</p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={openNew} className="shrink-0">
            <Plus className="size-3.5" />
            <span>{V.publishButton}</span>
          </Button>
        </div>

        {docs.length === 0 ? (
          <p className="text-xs text-muted-foreground">{V.empty}</p>
        ) : (
          <div className="space-y-2">
            {docs.map((doc) => (
              <details
                key={doc.id}
                className="group overflow-hidden rounded-lg border border-border bg-background"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-sm hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{doc.title}</span>
                      <Badge variant="secondary" className="text-[11px]">
                        {doc.version}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">
                        {doc.company_name ?? V.scopeGlobalBadge}
                      </Badge>
                      {doc.superseded_at && (
                        <Badge variant="outline" className="text-[11px] text-muted-foreground">
                          {V.statusSuperseded}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {fillTemplate(V.effectiveFrom, { date: formatDateDE(doc.effective_from) })} ·{" "}
                      {fillTemplate(V.acceptedCount, {
                        accepted: doc.accepted_count,
                        target: doc.target_companies,
                      })}
                    </p>
                  </div>
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-2 border-t border-border px-3.5 py-2.5 text-xs">
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {V.hashLabel}: {doc.content_sha256}
                  </p>
                  {doc.acceptances.length === 0 ? (
                    <p className="text-muted-foreground">{V.noAcceptancesYet}</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {doc.acceptances.map((a) => (
                        <li key={`${doc.id}-${a.company_id}`} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
                          <span>
                            <b>{a.company_name}</b> — {a.signer_name} ({a.signer_email}),{" "}
                            {formatDateDE(a.accepted_at.slice(0, 10))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}
      </section>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={V.publishDrawerTitle}
        description={V.publishDrawerDesc}
        className="max-w-xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="publish-legal-version-form"
              size="sm"
              disabled={!valid || publish.isPending}
              disabledReason={!valid ? V.publishMissingFields : undefined}
            >
              {V.publishSubmit}
            </Button>
          </div>
        }
      >
        <form id="publish-legal-version-form" onSubmit={(e) => void handlePublish(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="legal-doc-type">{V.typeLabel}</Label>
              <select
                id="legal-doc-type"
                value={docType}
                onChange={(e) => {
                  const next = e.target.value as LegalDocType;
                  setDocType(next);
                  setEffectiveFrom(defaultEffectiveDate(next));
                }}
                className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <option value="avv">{V.types.avv}</option>
                <option value="agb">{V.types.agb}</option>
                <option value="addendum">{V.types.addendum}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="legal-doc-scope">{V.scopeLabel}</Label>
              <select
                id="legal-doc-scope"
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <option value="">{V.scopeAll}</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="legal-doc-version">{V.versionLabel}</Label>
              <Input
                id="legal-doc-version"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder={V.versionPlaceholder}
                maxLength={40}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="legal-doc-effective">{V.effectiveFromLabel}</Label>
              <Input
                id="legal-doc-effective"
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{V.noticeHint}</p>

          <div className="space-y-1.5">
            <Label htmlFor="legal-doc-title">{V.titleLabel}</Label>
            <Input
              id="legal-doc-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={V.titlePlaceholder}
              maxLength={160}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="legal-doc-summary">{V.summaryLabel}</Label>
            <textarea
              id="legal-doc-summary"
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={V.summaryPlaceholder}
              maxLength={2000}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:ring-2 focus:ring-ring focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="legal-doc-content">{V.contentLabel}</Label>
            <textarea
              id="legal-doc-content"
              rows={10}
              value={contentMd}
              onChange={(e) => setContentMd(e.target.value)}
              placeholder={V.contentPlaceholder}
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs focus:ring-2 focus:ring-ring focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={requiresAcceptance}
              onChange={(e) => setRequiresAcceptance(e.target.checked)}
              className="size-4 rounded border-input accent-primary"
            />
            <span>{V.requiresAcceptanceLabel}</span>
          </label>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </form>
      </Drawer>
    </>
  );
}
