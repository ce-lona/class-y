"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { BillingBlock, MiniLine, Stats } from "@/components/billing/billing-ui";
import { useMarkDocumentsPaid, usePaymentDocuments } from "@/hooks/useBillingRules";
import { useBillingPreview } from "@/hooks/useCreditNotes";
import { usePaymentSettings } from "@/hooks/usePaymentSettings";
import { isBillingReadOnly } from "@/lib/billingAccess";
import { downloadFile, formatEuro, formatMonth, isMonthOpen } from "@/lib/billingExport";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate as fill, formatDateDE, todayISO } from "@/lib/format";
import {
  buildPaymentRun,
  buildSepaXml,
  nextBusinessDay,
  paymentCsvRows,
  type PaymentItem,
  type PaymentTransfer,
} from "@/lib/paymentRun";
import { t } from "@/i18n";

const P = t.billingBlocks.payment;
const T = t.billingPage.transfer;

function maskIban(iban: string | null | undefined): string {
  if (!iban) return "";
  const clean = iban.replace(/\s+/g, "");
  return `${clean.slice(0, 4)} …${clean.slice(-4)}`;
}

function reasonText(item: PaymentItem): string {
  switch (item.reason) {
    case "in_review":
      return fill(P.reason.in_review, {
        date: item.reviewDue ? formatDateDE(item.reviewDue) : "",
      });
    case "skipped":
      return fill(P.reason.skipped, {
        reasons: item.skipReasons
          .map((r) => t.creditNotes.skipReasons[r as keyof typeof t.creditNotes.skipReasons] ?? r)
          .join(", "),
      });
    case null:
      return "";
    default:
      return P.reason[item.reason];
  }
}

/**
 * Abrechnung › Freelancer, rechte Spalte: Überweisungsdatei (SEPA-XML, CSV als Link) für den Monat
 * der Seite. Company-Admins und Buchhaltung; „als bezahlt markieren“ nur Admins.
 */
export function BillingTransferCard({ company, month }: { company: ManagedCompany; month: string }) {
  const readOnly = isBillingReadOnly(company.role);
  const [executionDate, setExecutionDate] = useState<string>(() => nextBusinessDay());
  const [exportedFor, setExportedFor] = useState<string | null>(null);
  const [markedCount, setMarkedCount] = useState<number | null>(null);
  const documents = usePaymentDocuments(company.id, month);
  // Übersprungene Personen nur für Admins; die Buchhaltung darf die Vorschau nicht lesen.
  const preview = useBillingPreview({
    companyId: company.id,
    month,
    enabled: !readOnly && !isMonthOpen(month),
  });
  const { data: rules } = usePaymentSettings(company.id);
  const markPaid = useMarkDocumentsPaid(company.id);
  const exported = exportedFor === month;

  const today = todayISO();
  const run = useMemo(() => {
    const skipped = (preview.data ?? [])
      .filter((r) => r.kind === "credit_note" && r.skip_reasons.length > 0)
      .map((r) => ({
        trainer_id: r.trainer_id,
        trainer_name: r.trainer_name,
        skip_reasons: r.skip_reasons,
      }));
    return buildPaymentRun(documents.data ?? [], skipped, today);
  }, [documents.data, preview.data, today]);

  const monthLabel = formatMonth(month);
  const reference = (tr: PaymentTransfer) =>
    tr.offsetNumbers.length > 0
      ? fill(P.referenceOffset, {
          numbers: tr.numbers.join(", "),
          offsets: tr.offsetNumbers.join(", "),
          month: monthLabel,
        })
      : fill(P.reference, {
          numbers: tr.numbers.join(", "),
          month: monthLabel,
        });

  const waiting = run.items.filter((i) => i.reason === "in_review" || i.reason === "correction_requested");
  const excluded = run.items.filter((i) => i.state === "excluded" && !waiting.includes(i));
  const payerReady = !!rules?.payer_iban && !!rules?.payer_name;
  const noTransfersReason = run.transfers.length === 0 ? P.disabledNoTransfers : null;
  const xmlBlockedReason = !payerReady
    ? P.disabledPayer
    : (noTransfersReason ?? (!executionDate ? P.disabledExecution : null));
  const fileMonth = month.slice(0, 7);

  function onXml() {
    if (!rules?.payer_iban || !rules.payer_name) return;
    const content = buildSepaXml({
      transfers: run.transfers,
      payerName: rules.payer_name,
      payerIban: rules.payer_iban,
      payerBic: rules.payer_bic,
      executionDate,
      reference,
    });
    downloadFile(content, fill(P.fileXml, { month: fileMonth }), "application/xml");
    setExportedFor(month);
    setMarkedCount(null);
  }

  function onCsv() {
    downloadCsv(fill(P.fileCsv, { month: fileMonth }), [...P.csvHeader], paymentCsvRows(run.transfers, reference));
    setExportedFor(month);
    setMarkedCount(null);
  }

  async function onMarkPaid() {
    try {
      setMarkedCount(await markPaid.mutateAsync(run.transfers.flatMap((tr) => tr.documentIds)));
    } catch {
      // Fehler unten
    }
  }

  return (
    <BillingBlock icon={<Landmark />} title={T.title} hint={monthLabel} testId="billing-transfer">
      <div className="flex flex-col gap-3 px-4 py-3.5 text-sm">
        {documents.isLoading ? (
          <p className="text-muted-foreground">{t.common.loading}</p>
        ) : documents.isError ? (
          <p className="text-destructive">{t.common.error}</p>
        ) : run.items.length === 0 ? (
          <p className="text-xs text-muted-foreground">{T.empty}</p>
        ) : (
          <>
            <Stats
              items={[
                {
                  label: T.transfers,
                  value: run.transfers.length,
                  testId: "payment-count",
                },
                {
                  label: T.sum,
                  value: formatEuro(run.total),
                  testId: "payment-total",
                },
              ]}
            />
            {payerReady ? (
              <p className="text-xs text-muted-foreground">
                {fill(T.payer, {
                  name: rules?.payer_name ?? "",
                  iban: maskIban(rules?.payer_iban),
                })}
              </p>
            ) : (
              <p className="text-xs text-warning" data-testid="payer-missing">
                <AlertTriangle className="mr-1 inline-block size-3.5 align-[-2px]" />
                {P.payerMissing}
                {!readOnly && (
                  <>
                    {" "}
                    <Link href="/settings?section=company#payer-account" className="font-semibold underline">
                      {P.payerLink}
                    </Link>
                  </>
                )}
              </p>
            )}
            {run.items.some((i) => i.state === "included" || i.state === "paid" || i.state === "netted") && (
              <div>
                {run.items
                  .filter((i) => i.state !== "excluded")
                  .map((i) => (
                    <MiniLine
                      key={i.key}
                      testId="payment-row"
                      label={
                        <>
                          {i.name}
                          {i.state === "paid" && <span className="ml-1 text-xs text-success">· {P.state.paid}</span>}
                          {i.state === "netted" && (
                            <span className="ml-1 text-xs text-muted-foreground">· {P.state.netted}</span>
                          )}
                        </>
                      }
                      value={`${i.amount < 0 ? "− " : ""}${formatEuro(Math.abs(i.amount))}`}
                    />
                  ))}
              </div>
            )}
            {waiting.length > 0 && (
              <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {waiting.length === 1 ? T.waitingOne : fill(T.waiting, { count: waiting.length })}
              </p>
            )}
            {excluded.length > 0 && (
              <div className="text-xs">
                <p className="font-semibold text-muted-foreground">{T.excluded}</p>
                <ul className="mt-1 space-y-0.5">
                  {excluded.map((i) => (
                    <li key={i.key} data-testid="payment-row">
                      <span className="font-semibold">{i.name}</span>
                      <span className="text-muted-foreground"> · {reasonText(i)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Label htmlFor="execution-date" className="text-xs text-muted-foreground">
                {T.execution}
              </Label>
              <DateInput
                id="execution-date"
                value={executionDate}
                min={today}
                onChange={setExecutionDate}
                className="w-40"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                className="gap-1.5"
                disabled={!!xmlBlockedReason}
                disabledReason={xmlBlockedReason}
                onClick={onXml}
                data-testid="download-sepa"
              >
                <Landmark className="size-4" />
                {T.createFile}
              </Button>
              {!readOnly && (
                <Button
                  variant="outline"
                  className="gap-1.5"
                  disabled={!exported || markPaid.isPending || markedCount != null || run.transfers.length === 0}
                  disabledReason={
                    markPaid.isPending
                      ? null
                      : markedCount != null
                        ? P.disabledMarked
                        : !exported
                          ? T.disabledNotExported
                          : noTransfersReason
                  }
                  onClick={onMarkPaid}
                  data-testid="mark-paid"
                >
                  <Check className="size-4" />
                  {T.markPaid}
                </Button>
              )}
            </div>
            {run.transfers.length > 0 && (
              <button
                type="button"
                onClick={onCsv}
                className="self-start text-xs font-semibold text-primary hover:underline"
                data-testid="download-payment-csv"
              >
                {T.csv}
              </button>
            )}
            {markedCount != null && (
              <p className="font-medium text-success">{fill(P.markedPaid, { count: markedCount })}</p>
            )}
            {markPaid.isError && <p className="text-destructive">{t.billingBlocks.errors.generic}</p>}
            <p className="text-xs text-muted-foreground">{T.fileHint}</p>
          </>
        )}
      </div>
    </BillingBlock>
  );
}
