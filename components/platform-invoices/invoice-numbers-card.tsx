"use client";

import { useState } from "react";
import { exampleText, NumberTemplateEditor } from "@/components/number-template-editor";
import {
  useCompanyCodes,
  usePlatformInvoiceIssuer,
  useSavePlatformNumberSettings,
} from "@/hooks/usePlatformInvoices";
import { formatEuro } from "@/lib/billingExport";
import { formatDateDE } from "@/lib/format";
import { issueDateFor, renderNumberTemplate, type IssueDateMode } from "@/lib/numberTemplates";
import type { PlatformInvoiceIssuer, PlatformNumberSettings } from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.billingSettings;
const P = t.platformAdmin;

function current(issuer: PlatformInvoiceIssuer | null | undefined): PlatformNumberSettings {
  return {
    number_template: issuer?.number_template ?? "CY-{FK}-{YYYY}-{MM}",
    cancellation_template: issuer?.cancellation_template ?? "{NUMMER}-S{N}",
    correction_template: issuer?.correction_template ?? "{NUMMER}-{N:2}",
    issue_date_mode: issuer?.issue_date_mode ?? "first",
    freelancer_min_net: Number(issuer?.freelancer_min_net ?? 50),
  };
}

/** Plattform › Einstellungen: Nummern, Rechnungsdatum und Freigrenze der class-y-Rechnungen. */
export function PlatformInvoiceNumbersCard() {
  const { data: issuer, isLoading } = usePlatformInvoiceIssuer();
  const { data: companies } = useCompanyCodes();
  const save = useSavePlatformNumberSettings();
  const [limitDraft, setLimitDraft] = useState<string | null>(null);
  const [limitState, setLimitState] = useState<string | null>(null);

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  const settings = current(issuer);
  const month = new Date().toISOString().slice(0, 7);
  const codes = (companies ?? []).map((c) => (c.studio_code ?? "").trim().toUpperCase());
  const sample = codes.find(Boolean) ?? "BFCN";
  const missing = (companies ?? []).filter((c) => !(c.studio_code ?? "").trim());
  const dupes = [...new Set(codes.filter((c, i) => c && codes.indexOf(c) !== i))];
  const original = (d: Record<string, string>) => renderNumberTemplate(d.number_template, { month, fk: sample });
  const follow = (tpl: string, d: Record<string, string>) =>
    exampleText(
      renderNumberTemplate(tpl, { month, nummer: original(d), n: 1 }),
      renderNumberTemplate(tpl, { month, nummer: original(d), n: 2 }),
    );

  async function patch(p: Partial<PlatformNumberSettings>) {
    await save.mutateAsync({ ...settings, ...p });
  }

  const limitText = limitDraft ?? String(settings.freelancer_min_net).replace(".", ",");
  const limitValue = Number(limitText.replace(",", "."));
  const limitOk = /^\d{1,5}([.,]\d{1,2})?$/.test(limitText.trim()) && limitValue >= 0;
  const monthLabel = new Date().toLocaleDateString("de-DE", { month: "long" });

  return (
    <section className="flex min-w-0 flex-col gap-3" data-testid="platform-invoice-numbers">
      <div className="px-0.5 text-xs font-semibold text-muted-foreground">{P.invoiceNumbersTitle}</div>
      <NumberTemplateEditor
        testId="platform-numbers-editor"
        placeholders={["YYYY", "YY", "MM", "FK", "NUMMER", "N", "N2"]}
        fields={[
          {
            key: "number_template",
            label: P.invoiceNumber,
            role: "platform",
            example: (d) =>
              exampleText(
                [...new Set(codes.filter(Boolean))]
                  .slice(0, 2)
                  .map((fk) => renderNumberTemplate(d.number_template, { month, fk }))
                  .join(", ") || original(d),
              ),
          },
          {
            key: "cancellation_template",
            label: T.numbersCancellation,
            role: "follow",
            example: (d) => follow(d.cancellation_template, d),
          },
          {
            key: "correction_template",
            label: T.numbersCorrection,
            role: "follow",
            example: (d) => follow(d.correction_template, d),
            extraProblem: (d) =>
              d.correction_template.trim() === d.cancellation_template.trim() ? "same_as_cancellation" : null,
          },
        ]}
        values={{
          number_template: settings.number_template,
          cancellation_template: settings.cancellation_template,
          correction_template: settings.correction_template,
        }}
        canEdit
        saving={save.isPending}
        onSave={async (d) => patch(d as Partial<PlatformNumberSettings>)}
        after={
          <>
            {(missing.length > 0 || dupes.length > 0) && (
              <div className="flex flex-col gap-1 border-t border-border px-4 py-2 text-xs">
                {dupes.map((code) => (
                  <p key={code} className="text-destructive">
                    {P.codesDuplicate.replace("{code}", code).replace(
                      "{names}",
                      (companies ?? [])
                        .filter((c) => (c.studio_code ?? "").trim().toUpperCase() === code)
                        .map((c) => c.name)
                        .join(", "),
                    )}
                  </p>
                ))}
                {missing.length > 0 && (
                  <p className="text-warning">
                    <b>{P.codesMissing.replace("{count}", String(missing.length))}</b> {missing.map((c) => c.name).join(", ")}
                  </p>
                )}
              </div>
            )}
          </>
        }
      />

      <div className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <div className="text-sm font-semibold">{P.invoiceDate}</div>
          <div className="text-xs text-muted-foreground">
            {T.issueDateDesc
              .replace("{month}", monthLabel)
              .replace(
                "{date}",
                settings.issue_date_mode === "created"
                  ? T.issueDateCreatedExample
                  : formatDateDE(issueDateFor(settings.issue_date_mode, month, "")),
              )}
          </div>
          <div
            role="radiogroup"
            aria-label={P.invoiceDate}
            className="mt-1.5 inline-flex flex-wrap gap-0.5 rounded-[9px] border border-border bg-muted p-[2px]"
          >
            {(["last", "first", "created"] as IssueDateMode[]).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={settings.issue_date_mode === v}
                disabled={save.isPending}
                onClick={() => {
                  if (settings.issue_date_mode !== v) void patch({ issue_date_mode: v });
                }}
                className={cn(
                  "cursor-pointer rounded-[7px] px-2.5 py-0.5 text-xs font-semibold disabled:cursor-default",
                  settings.issue_date_mode === v
                    ? "bg-card text-foreground shadow-sm ring-1 ring-border"
                    : "text-muted-foreground",
                )}
              >
                {v === "last" ? T.issueDateLast : v === "first" ? T.issueDateFirst : T.issueDateCreated}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <label htmlFor="platform-min-net" className="text-sm font-semibold">
              {P.minNetTitle}
            </label>
            <div className={cn("text-xs", limitOk ? "text-muted-foreground" : "text-destructive")}>
              {limitOk ? (limitState ?? P.minNetHint) : P.minNetInvalid}
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm">
            <input
              id="platform-min-net"
              value={limitText}
              inputMode="decimal"
              aria-invalid={!limitOk}
              onChange={(e) => {
                setLimitDraft(e.target.value);
                setLimitState(null);
              }}
              onBlur={async () => {
                if (!limitOk || limitValue === settings.freelancer_min_net) return;
                try {
                  await patch({ freelancer_min_net: limitValue });
                  setLimitDraft(null);
                  setLimitState(`${T.saved}: ${formatEuro(limitValue)}`);
                } catch {
                  setLimitState(T.saveError);
                }
              }}
              className={cn(
                "h-8 w-20 rounded-lg border border-input bg-card px-2 text-right tabular-nums outline-none focus:border-ring focus:ring-3 focus:ring-ring/50",
                !limitOk && "border-destructive",
              )}
            />
            €
          </span>
        </div>
      </div>
    </section>
  );
}
