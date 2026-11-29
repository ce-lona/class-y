"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ChevronRight, Download, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMarkDocumentsPaid, usePaymentDocuments } from "@/hooks/useBillingRules";
import { usePaymentSettings } from "@/hooks/usePaymentSettings";
import { isBillingReadOnly } from "@/lib/billingAccess";
import { useBillingPreview } from "@/hooks/useCreditNotes";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { formatIban } from "@/lib/creditNotes";
import {
  downloadFile,
  formatEuro,
  formatMonth,
  getDefaultBillingMonth,
  getRecentMonths,
  isMonthOpen,
} from "@/lib/billingExport";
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
import { cn } from "@/lib/utils";
import { DateInput } from "@/components/ui/date-input";
import { t } from "@/i18n";

const P = t.billingBlocks.payment;

function maskIban(iban: string | null): string {
  if (!iban) return "";
  const clean = iban.replace(/\s+/g, "");
  return `${clean.slice(0, 4)} •••• •••• ${clean.slice(-4)}`;
}

function reasonText(item: PaymentItem): string {
  switch (item.reason) {
    case "in_review":
      return fill(P.reason.in_review, { date: item.reviewDue ? formatDateDE(item.reviewDue) : "" });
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

/** Abrechnung › Überweisung (Company-Admins; Buchhaltung nur Download, ohne „bezahlt“). */
export function BillingPaymentPanel({ company }: { company: ManagedCompany }) {
  const months = useMemo(() => getRecentMonths(13), []);
  const [month, setMonth] = useState<string>(() => getDefaultBillingMonth());
  const [executionDate, setExecutionDate] = useState<string>(() => nextBusinessDay());
  const [exported, setExported] = useState(false);
  const [markedCount, setMarkedCount] = useState<number | null>(null);
  const documents = usePaymentDocuments(company.id, month);
  const readOnly = isBillingReadOnly(company.role);
  // Vorschau (übersprungene Personen) nur für Admins; die Buchhaltung darf sie nicht lesen.
  const preview = useBillingPreview({
    companyId: company.id,
    month,
    enabled: !readOnly && !isMonthOpen(month),
  });
  const { data: rules } = usePaymentSettings(company.id);
  const markPaid = useMarkDocumentsPaid(company.id);

  const today = todayISO();
  const run = useMemo(() => {
    const skipped = (preview.data ?? [])
      .filter((r) => r.kind === "credit_note" && r.skip_reasons.length > 0)
      .map((r) => ({ trainer_id: r.trainer_id, trainer_name: r.trainer_name, skip_reasons: r.skip_reasons }));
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
      : fill(P.reference, { numbers: tr.numbers.join(", "), month: monthLabel });

  const inReview = run.items.filter((i) => i.reason === "in_review");
  const lastReview = inReview.reduce<string | null>(
    (max, i) => (i.reviewDue && (!max || i.reviewDue > max) ? i.reviewDue : max),
    null,
  );
  const excluded = run.items.filter((i) => i.state === "excluded");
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
    setExported(true);
    setMarkedCount(null);
  }

  function onCsv() {
    downloadCsv(fill(P.fileCsv, { month: fileMonth }), [...P.csvHeader], paymentCsvRows(run.transfers, reference));
    setExported(true);
    setMarkedCount(null);
  }

  async function onMarkPaid() {
    try {
      const count = await markPaid.mutateAsync(run.transfers.flatMap((tr) => tr.documentIds));
      setMarkedCount(count);
    } catch {
      // Fehler unten
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {documents.data && documents.data.length > 0 ? (
          <div
            className={cn(
              "flex flex-1 items-start gap-2.5 rounded-xl border px-4 py-3 text-sm",
              inReview.length > 0 ? "border-warning/40 bg-warning-bg" : "border-border bg-muted/40",
            )}
          >
            <Info className="mt-0.5 size-4 shrink-0 text-primary" />
            <p>
              {inReview.length > 0
                ? fill(P.bannerInReview, {
                    count: inReview.length,
                    date: lastReview ? formatDateDE(lastReview) : "",
                  })
                : P.bannerReady}
            </p>
          </div>
        ) : (
          <span />
        )}
        <Select
          value={month}
          onValueChange={(v) => {
            if (!v) return;
            setMonth(v);
            setExported(false);
            setMarkedCount(null);
          }}
        >
          <SelectTrigger aria-label={t.billing.monthLabel} className="min-w-40">
            <SelectValue>{(value: string) => formatMonth(value)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {months.map((m) => (
              <SelectItem key={m} value={m}>
                {formatMonth(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-3">
          <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm" data-testid="payment-stats">
            <span>
              {run.transfers.length === 1 ? P.transfersOne : fill(P.transfers, { count: run.transfers.length })}
            </span>
            <span className="font-semibold">{fill(P.total, { amount: formatEuro(run.total) })}</span>
            <span className="text-muted-foreground">{fill(P.excluded, { count: excluded.length })}</span>
          </p>
          {documents.isLoading ? (
            <p className="text-sm text-muted-foreground">{t.common.loading}</p>
          ) : documents.isError ? (
            <p className="text-sm text-destructive">{t.common.error}</p>
          ) : run.items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">
              {P.empty}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-3.5">{P.colRecipient}</TableHead>
                    <TableHead className="px-3">{P.colIban}</TableHead>
                    <TableHead className="px-3">{P.colDocument}</TableHead>
                    <TableHead className="px-3 text-right">{P.colAmount}</TableHead>
                    <TableHead className="px-3.5">{P.colStatus}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {run.items.map((item) => (
                    <TableRow
                      key={item.key}
                      data-testid="payment-row"
                      className={cn(item.state === "excluded" && "opacity-70")}
                    >
                      <TableCell className="px-3.5">
                        <span className="font-semibold">{item.name}</span>
                        {item.purpose === "coordination" && (
                          <span className="block text-xs text-muted-foreground">
                            {t.billingBlocks.coordination.purpose}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="px-3 text-sm whitespace-nowrap">
                        {item.iban ? (
                          maskIban(item.iban)
                        ) : (
                          <span className="text-destructive">{P.ibanMissing}</span>
                        )}
                      </TableCell>
                      <TableCell className="px-3 text-sm tabular-nums">
                        {item.number ?? "–"}
                        {item.kind === "cancellation" && (
                          <span className="ml-1 text-xs text-muted-foreground">({t.creditNotes.kind.cancellation})</span>
                        )}
                      </TableCell>
                      <TableCell className="px-3 text-right font-semibold tabular-nums">
                        {item.kind === "skipped"
                          ? "–"
                          : `${item.amount < 0 ? "− " : ""}${formatEuro(Math.abs(item.amount))}`}
                      </TableCell>
                      <TableCell className="px-3.5">
                        {item.state === "included" && (
                          <Badge className="bg-success-bg text-success">{P.state.included}</Badge>
                        )}
                        {item.state === "paid" && (
                          <Badge className="bg-success-bg text-success">{P.state.paid}</Badge>
                        )}
                        {item.state === "netted" && (
                          <>
                            <Badge className="bg-link-500/15 text-link-600 dark:text-link-400">{P.state.netted}</Badge>
                            <span className="block text-xs text-muted-foreground">{P.nettedHint}</span>
                          </>
                        )}
                        {item.state === "excluded" && (
                          <>
                            <Badge className="bg-muted text-muted-foreground">{P.state.excluded}</Badge>
                            <span className="block text-xs text-muted-foreground">{reasonText(item)}</span>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3} className="px-3.5 font-semibold">
                      {P.sum}
                    </TableCell>
                    <TableCell className="px-3 text-right font-bold tabular-nums" data-testid="payment-total">
                      {formatEuro(run.total)}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{P.note}</p>
        </div>

        <div className="space-y-4">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="mb-3 font-heading text-base font-bold">{P.fileTitle}</h2>
            {payerReady ? (
              <dl className="grid grid-cols-[100px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">{P.payer}</dt>
                <dd className="m-0 font-semibold">{rules?.payer_name}</dd>
                <dt className="text-muted-foreground">{P.account}</dt>
                <dd className="m-0 font-semibold" title={formatIban(rules?.payer_iban)}>
                  {maskIban(rules?.payer_iban ?? null)}
                </dd>
              </dl>
            ) : (
              // Fließtext: Icon, Hinweis und Link stehen in einer Zeile und brechen nur bei Bedarf um.
              <p className="text-sm text-warning" data-testid="payer-missing">
                <AlertTriangle className="mr-1.5 inline-block size-4 align-[-3px]" />
                {P.payerMissing}
                {!readOnly && (
                  <>
                    {" "}
                    <Link
                      href="/settings?section=company#payer-account"
                      className="font-semibold whitespace-nowrap underline"
                    >
                      {P.payerLink}
                    </Link>
                  </>
                )}
              </p>
            )}
            <div className="mt-3 space-y-1">
              <Label htmlFor="execution-date">{P.execution}</Label>
              <DateInput
                id="execution-date"
                value={executionDate}
                min={today}
                onChange={setExecutionDate}
                className="w-44"
              />
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <Button
                className="justify-center gap-1.5"
                disabled={!!xmlBlockedReason}
                disabledReason={xmlBlockedReason}
                onClick={onXml}
                data-testid="download-sepa"
              >
                <Download className="size-4" />
                {P.downloadXml}
              </Button>
              <Button
                variant="outline"
                className="justify-center gap-1.5"
                disabled={!!noTransfersReason}
                disabledReason={noTransfersReason}
                onClick={onCsv}
                data-testid="download-payment-csv"
              >
                <Download className="size-4" />
                {P.downloadCsv}
              </Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {run.transfers.length === 0 ? P.noTransfers : P.fileHint}
            </p>
          </section>

          {exported && !readOnly && (
            <section className="rounded-xl border border-border bg-card p-5 text-sm">
              <h2 className="mb-2 font-heading text-base font-bold">{P.exportedTitle}</h2>
              <p className="mb-3">{P.exportedText}</p>
              <Button
                size="sm"
                className="gap-1.5"
                disabled={markPaid.isPending || markedCount != null || run.transfers.length === 0}
                disabledReason={markedCount != null ? P.disabledMarked : noTransfersReason}
                onClick={onMarkPaid}
                data-testid="mark-paid"
              >
                <Check className="size-3.5" />
                {P.markPaid}
              </Button>
              {markedCount != null && (
                <p className="mt-2 font-medium text-success">{fill(P.markedPaid, { count: markedCount })}</p>
              )}
              {markPaid.isError && <p className="mt-2 text-destructive">{t.billingBlocks.errors.generic}</p>}
              <p className="mt-2 text-xs text-muted-foreground">{P.paidHint}</p>
            </section>
          )}

          <section className="rounded-xl border border-border bg-card p-5 text-sm">
            <h2 className="mb-2 font-heading text-base font-bold">{P.missingTitle}</h2>
            {excluded.length === 0 ? (
              <p className="text-muted-foreground">{P.missingNone}</p>
            ) : (
              <ul className="space-y-1.5">
                {excluded.map((i) => (
                  <li key={i.key}>
                    <span className="font-semibold">{i.name}</span>
                    <span className="text-muted-foreground"> · {reasonText(i)}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link
              href="/billing"
              className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
            >
              {P.toDocuments}
              <ChevronRight className="size-4" />
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
