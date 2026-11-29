"use client";

import { Download, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePlatformInvoiceIssuer } from "@/hooks/usePlatformInvoices";
import { useActiveSepaMandates } from "@/hooks/useSepaMandates";
import { formatIban } from "@/lib/creditNotes";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate as fill, formatDateDE, todayISO } from "@/lib/format";
import { t } from "@/i18n/de";

const S = t.platformInvoices.sepa;

/** Plattform › Rechnungen: aktive Lastschriftmandate der Firmen und CSV zum Anlegen in Qonto. */
export function SepaMandatesPanel() {
  const { data: issuer } = usePlatformInvoiceIssuer();
  const { data: mandates, isLoading } = useActiveSepaMandates();
  const list = mandates ?? [];

  function onCsv() {
    downloadCsv(
      fill(S.csvFile, { date: todayISO() }),
      [...S.csvHeader],
      list.map((m) => [
        m.company?.legal_name ?? m.company?.name ?? "",
        m.account_holder,
        m.iban,
        m.bic ?? "",
        m.reference,
        m.signed_at.slice(0, 10),
        "CORE",
      ]),
    );
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6" data-testid="sepa-mandates-panel">
      <div className="flex flex-wrap items-start gap-3.5">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <Landmark className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-lg font-bold">{S.platformTitle}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {issuer && !issuer.creditor_id ? S.platformNoCreditor : S.platformHint}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          disabled={list.length === 0}
          disabledReason={S.disabledNoMandates}
          onClick={onCsv}
          data-testid="sepa-mandates-csv"
        >
          <Download className="size-3.5" />
          {S.downloadCsv}
        </Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">{S.platformEmpty}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{S.colCompany}</TableHead>
              <TableHead>{S.accountHolder}</TableHead>
              <TableHead>{S.iban}</TableHead>
              <TableHead>{S.reference}</TableHead>
              <TableHead>{S.colSigned}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-medium">{m.company?.name ?? "–"}</TableCell>
                <TableCell>{m.account_holder}</TableCell>
                <TableCell className="tabular-nums">{formatIban(m.iban)}</TableCell>
                <TableCell className="font-mono">{m.reference}</TableCell>
                <TableCell className="tabular-nums">{formatDateDE(m.signed_at.slice(0, 10))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
