"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ChevronRight, Download, Landmark } from "lucide-react";
import { Modal } from "@/components/billing/billing-ui";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { useMarkDocumentsPaid, usePaymentDocuments } from "@/hooks/useBillingRules";
import { usePaymentSettings } from "@/hooks/usePaymentSettings";
import { isBillingReadOnly } from "@/lib/billingAccess";
import { downloadFile, formatEuro, formatMonth } from "@/lib/billingExport";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate as fill, todayISO } from "@/lib/format";
import {
  buildPaymentRun,
  buildSepaXml,
  logPaymentExport,
  nextBusinessDay,
  paymentCsvRows,
  paymentQontoCsvRows,
  QONTO_CSV_HEADER,
  type PaymentTransfer,
} from "@/lib/paymentRun";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const P = t.billingBlocks.payment;
const T = t.billingColumns.transfer;

/** Filter der Mitte, die eine Legendenzeile setzt. */
export type TransferFilter = "paid" | "approved" | "open";

function maskIban(iban: string | null | undefined): string {
  if (!iban) return "";
  const clean = iban.replace(/\s+/g, "");
  return `${clean.slice(0, 4)} …${clean.slice(-4)}`;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const signedEuro = (n: number) => (n > 0 ? `+${formatEuro(n)}` : formatEuro(n));

/** Einstellungen › Firma, Bank-Kachel (öffnet sich über den Anker direkt zum Bearbeiten). */
const PAYER_SETTINGS_HREF = "/settings?section=company#payer-account";

/**
 * Abrechnung › Freelancer, rechte Spalte: Betrag „Bereit zur Überweisung“, gestapelter Balken
 * (Bezahlt / Bereit / Noch in Prüfung, Zeilen filtern die Liste in der Mitte), SEPA-Datei und CSV,
 * „Als bezahlt markieren“ (nur Admins, nach dem Erstellen einer Datei). Keine Empfängerliste.
 */
export function BillingTransferCard({
  company,
  month,
  onFilter,
}: {
  company: ManagedCompany;
  month: string;
  onFilter?: (filter: TransferFilter) => void;
}) {
  const readOnly = isBillingReadOnly(company.role);
  // Firmenkonto-Einstellungen öffnen nur Firmen-Admins.
  const canEditSettings = company.role === "company_admin";
  const [executionDate, setExecutionDate] = useState<string>(() => nextBusinessDay());
  const [exportedFor, setExportedFor] = useState<string | null>(null);
  const [markedCount, setMarkedCount] = useState<number | null>(null);
  const [sepaOpen, setSepaOpen] = useState(false);
  const documents = usePaymentDocuments(company.id, month);
  const { data: rules } = usePaymentSettings(company.id);
  const markPaid = useMarkDocumentsPaid(company.id);
  const exported = exportedFor === month;

  const today = todayISO();
  // Übersprungene Personen stehen links unter „Zu prüfen“, hier nur die Belege.
  const run = useMemo(() => buildPaymentRun(documents.data ?? [], [], today), [documents.data, today]);

  const credits = run.items.filter((i) => i.kind === "credit_note");
  const paid = credits.filter((i) => i.state === "paid");
  const review = credits.filter((i) => i.reason === "in_review" || i.reason === "correction_requested");
  const excluded = run.items.filter((i) => i.reason === "iban_missing" || i.reason === "carried_over");
  const sum = (items: { amount: number }[]) => cents(items.reduce((acc, i) => acc + i.amount, 0));
  const paidSum = sum(paid);
  const reviewSum = sum(review);
  const total = paidSum + run.total + reviewSum || 1;

  const monthLabel = formatMonth(month);
  const reference = (tr: PaymentTransfer) =>
    tr.offsetNumbers.length > 0
      ? fill(P.referenceOffset, { numbers: tr.numbers.join(", "), offsets: tr.offsetNumbers.join(", "), month: monthLabel })
      : fill(P.reference, { numbers: tr.numbers.join(", "), month: monthLabel });

  const payerReady = !!rules?.payer_iban && !!rules?.payer_name;
  const noTransfersReason = run.transfers.length === 0 ? P.disabledNoTransfers : null;
  const xmlBlockedReason = !payerReady ? P.disabledPayer : noTransfersReason;
  const executionBlockedReason = !executionDate || executionDate < today ? P.disabledExecution : null;

  function openSepa() {
    // Nicht in der Vergangenheit: ein alter Wert springt auf den nächsten Bankarbeitstag.
    if (!executionDate || executionDate < today) setExecutionDate(nextBusinessDay());
    setSepaOpen(true);
  }
  const fileMonth = month.slice(0, 7);

  // Verlauf: Fehler beim Protokollieren halten den Download nicht auf.
  function logExport(format: "sepa" | "csv", execution?: string) {
    // Anzahl = Überweisungen in der Datei (Kurse und Kurskoordination je Person getrennt).
    logPaymentExport(company.id, month, format, run.transfers.length, run.total, execution).catch(() => {});
  }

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
    logExport("sepa", executionDate);
    setSepaOpen(false);
    setExportedFor(month);
    setMarkedCount(null);
  }

  function onCsv() {
    downloadCsv(fill(P.fileCsv, { month: fileMonth }), [...P.csvHeader], paymentCsvRows(run.transfers, reference));
    logExport("csv");
    setExportedFor(month);
    setMarkedCount(null);
  }

  function onQontoCsv() {
    downloadCsv(fill(P.fileQonto, { month: fileMonth }), QONTO_CSV_HEADER, paymentQontoCsvRows(run.transfers, reference), {
      separator: ",",
      bom: false,
    });
    logExport("csv");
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

  const segment = (value: number, className: string) =>
    value > 0 ? <i className={cn("block h-full", className)} style={{ width: `${(value / total) * 100}%` }} /> : null;

  const legend = (dot: string, label: string, count: number, value: number, filter: TransferFilter) => (
    <button
      type="button"
      title={T.showInList}
      onClick={() => onFilter?.(filter)}
      className="-mx-1.5 grid w-[calc(100%+12px)] grid-cols-[auto_minmax(0,1fr)_auto_88px] items-center gap-2 rounded-md px-1.5 py-0.5 text-left text-xs transition-colors hover:bg-muted"
      data-testid={`transfer-legend-${filter}`}
    >
      <span className={cn("size-2 rounded-full", dot)} />
      <span>{label}</span>
      <span className="text-muted-foreground tabular-nums">{count}</span>
      <b className="text-right font-semibold tabular-nums">{formatEuro(value)}</b>
    </button>
  );

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="billing-transfer">
      {documents.isLoading ? (
        <p className="px-4 py-3.5 text-sm text-muted-foreground">{t.common.loading}</p>
      ) : documents.isError ? (
        <p className="px-4 py-3.5 text-sm text-destructive">{t.common.error}</p>
      ) : (
        <>
          <div className="px-4 pt-4 pb-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
              <Landmark className="size-4" />
              {T.ready}
            </div>
            <div className="mt-1 mb-0.5 font-heading text-[30px] font-extrabold tracking-tight tabular-nums" data-testid="payment-total">
              {formatEuro(run.total)}
            </div>
            <div className="mb-3 text-xs text-muted-foreground">
              {run.transfers.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onFilter?.("approved")}
                  className="inline-flex items-center font-semibold text-primary hover:underline"
                  data-testid="payment-count"
                >
                  {run.recipientCount === 1 ? T.recipientsOne : fill(T.recipients, { count: run.recipientCount })}
                  <ChevronRight className="size-3.5" />
                </button>
              ) : (
                <span data-testid="payment-count">{T.noRecipients}</span>
              )}
              <br />
              {payerReady ? (
                <span data-testid="payer-account">
                  {fill(T.from, { name: rules?.payer_name ?? "", iban: maskIban(rules?.payer_iban) })}
                  {canEditSettings && (
                    <>
                      {" · "}
                      <Link
                        href={PAYER_SETTINGS_HREF}
                        title={T.changePayerTitle}
                        className="hover:text-foreground hover:underline"
                        data-testid="payer-change"
                      >
                        {T.changePayer}
                      </Link>
                    </>
                  )}
                </span>
              ) : (
                <span className="text-warning" data-testid="payer-missing">
                  <AlertTriangle className="mr-1 inline-block size-3.5 align-[-2px]" />
                  {P.payerMissing}
                  {canEditSettings && (
                    <>
                      {" "}
                      <Link href={PAYER_SETTINGS_HREF} className="font-semibold underline">
                        {P.payerLink}
                      </Link>
                    </>
                  )}
                </span>
              )}
            </div>
            <div className="mb-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted">
              {segment(paidSum, "bg-primary")}
              {segment(run.total, "bg-tag-sage")}
              {segment(reviewSum, "bg-border")}
            </div>
            {legend("bg-primary", T.legendPaid, paid.length, paidSum, "paid")}
            {legend("bg-tag-sage", T.legendReady, run.transfers.length, run.total, "approved")}
            {legend("bg-border", T.legendReview, review.length, reviewSum, "open")}
            {run.carryIn.length > 0 && (
              <div className="mt-2.5 rounded-lg bg-muted/60 px-2.5 py-2 text-xs" data-testid="payment-from-earlier">
                <p className="font-semibold" title={T.fromEarlierHint}>
                  {fill(T.fromEarlier, { sum: signedEuro(sum(run.carryIn)) })}
                </p>
                <ul className="mt-1 space-y-0.5">
                  {run.carryIn.map((c) => (
                    <li
                      key={`${c.trainerId}-${c.month}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 text-muted-foreground"
                    >
                      <span className="truncate">
                        {c.name} · {formatMonth(c.month.slice(0, 7))} ·{" "}
                        {c.amount >= 0 ? T.earlierCorrection : T.earlierOverpaid}
                      </span>
                      <b className="font-semibold whitespace-nowrap text-foreground tabular-nums">{signedEuro(c.amount)}</b>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {excluded.length > 0 && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-warning" data-testid="payment-excluded">
                <AlertTriangle className="mt-px size-3.5 shrink-0" />
                {fill(T.excluded, {
                  names: excluded.map((i) => `${i.name} (${P.reason[i.reason as "iban_missing" | "carried_over"]})`).join(", "),
                })}
              </p>
            )}
          </div>
          <div className="flex flex-col items-center gap-2 border-t border-border px-4 pt-3 pb-3.5">
            <div className="grid w-full grid-cols-[1fr_auto_auto] gap-2">
              <Button
                className="gap-1.5"
                disabled={!!xmlBlockedReason}
                disabledReason={xmlBlockedReason}
                onClick={openSepa}
                data-testid="download-sepa"
              >
                <Download className="size-4" />
                {T.sepa}
              </Button>
              <Button
                variant="outline"
                className="gap-1.5"
                disabled={!!noTransfersReason}
                disabledReason={noTransfersReason}
                onClick={onCsv}
                data-testid="download-payment-csv"
              >
                <Download className="size-4" />
                {T.csv}
              </Button>
              <Button
                variant="outline"
                className="gap-1.5"
                title={T.csvQontoTitle}
                disabled={!!noTransfersReason}
                disabledReason={noTransfersReason}
                onClick={onQontoCsv}
                data-testid="download-payment-qonto"
              >
                <Download className="size-4" />
                {T.csvQonto}
              </Button>
            </div>
            {!readOnly && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1 text-primary hover:text-primary"
                disabled={!exported || markPaid.isPending || markedCount != null || run.transfers.length === 0}
                disabledReason={
                  markPaid.isPending
                    ? null
                    : markedCount != null
                      ? P.disabledMarked
                      : noTransfersReason ?? (!exported ? t.billingPage.transfer.disabledNotExported : null)
                }
                onClick={onMarkPaid}
                data-testid="mark-paid"
              >
                <Check className="size-4" />
                {T.markPaid}
              </Button>
            )}
            {markedCount != null && (
              <p className="text-xs font-medium text-success">{fill(P.markedPaid, { count: markedCount })}</p>
            )}
            {markPaid.isError && <p className="text-xs text-destructive">{t.billingBlocks.errors.generic}</p>}
            {review.length > 0 && <p className="text-center text-[11.5px] text-muted-foreground">{T.reviewHint}</p>}
          </div>
        </>
      )}
      {sepaOpen && (
        <Modal title={T.sepaTitle} onClose={() => setSepaOpen(false)}>
          <div className="space-y-3 text-sm" data-testid="sepa-dialog">
            <label className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">{T.execution}</span>
              <DateInput id="execution-date" value={executionDate} min={today} onChange={setExecutionDate} className="w-40" />
            </label>
            <div className="rounded-lg bg-muted px-3 py-2 text-[13px]">
              <p className="font-semibold tabular-nums" data-testid="sepa-summary">
                {fill(run.transfers.length === 1 ? T.sepaSummaryOne : T.sepaSummary, {
                  count: run.transfers.length,
                  amount: formatEuro(run.total),
                })}
              </p>
              <p className="text-muted-foreground">
                {fill(T.sepaFrom, { name: rules?.payer_name ?? "", iban: maskIban(rules?.payer_iban) })}
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setSepaOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button
                className="gap-1.5"
                disabled={!!executionBlockedReason || !!xmlBlockedReason}
                disabledReason={executionBlockedReason ?? xmlBlockedReason}
                onClick={onXml}
                data-testid="confirm-sepa"
              >
                <Download className="size-4" />
                {T.sepaCreate}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
