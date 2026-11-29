"use client";

import { useMemo, useState } from "react";
import { Download, Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { usePdfPreview, type PdfFile, type PdfPreviewItem } from "@/components/pdf-viewer";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCancelPlatformInvoice, useSetPlatformInvoicePaid } from "@/hooks/usePlatformInvoices";
import { downloadFile, formatEuro, formatMonthDE } from "@/lib/billingExport";
import { fillTemplate, formatDateDE, todayISO } from "@/lib/format";
import { getPlatformLogo } from "@/lib/companyLogo";
import { buildPlatformInvoicePdf } from "@/lib/platformInvoicePdf";
import { pdfFileName, platformInvoiceErrorCode, type PlatformInvoice } from "@/lib/platformInvoices";
import { t } from "@/i18n/de";

const L = t.platformInvoices;

export async function buildPlatformInvoicePdfFile(invoice: PlatformInvoice): Promise<PdfFile> {
  const logo = await getPlatformLogo();
  return { bytes: buildPlatformInvoicePdf(invoice, logo), fileName: pdfFileName(invoice) };
}

export async function downloadPlatformInvoicePdf(invoice: PlatformInvoice) {
  const file = await buildPlatformInvoicePdfFile(invoice);
  downloadFile(file.bytes, file.fileName, "application/pdf");
}

function StatusBadge({ invoice }: { invoice: PlatformInvoice }) {
  if (invoice.kind === "cancellation") return <Badge variant="outline">{L.kindCancellation}</Badge>;
  if (invoice.status === "paid") return <Badge variant="secondary">{L.statusPaid}</Badge>;
  if (invoice.status === "cancelled") return <Badge variant="destructive">{L.statusCancelled}</Badge>;
  return <Badge variant="outline">{L.statusIssued}</Badge>;
}

/**
 * Liste der class-y-Rechnungen. Company-Ansicht nur lesend mit PDF; mit `manage` zusätzlich
 * Zahlungseingang und Storno für Plattform-Admins.
 */
export function PlatformInvoiceList({
  invoices,
  manage = false,
  showCompany = false,
}: {
  invoices: PlatformInvoice[];
  manage?: boolean;
  showCompany?: boolean;
}) {
  const cancel = useCancelPlatformInvoice();
  const setPaid = useSetPlatformInvoicePaid();
  const [error, setError] = useState<string | null>(null);
  const pdfPreview = usePdfPreview();
  const previewItems = useMemo<PdfPreviewItem[]>(
    () =>
      invoices.map((invoice) => ({
        id: `platform-invoice:${invoice.id}`,
        title: `${invoice.kind === "cancellation" ? L.kindCancellation : L.overviewInvoice} ${invoice.number}`,
        subtitle: [
          showCompany ? invoice.snapshot.recipient.display_name : null,
          formatMonthDE(invoice.period_month.slice(0, 7)),
        ]
          .filter(Boolean)
          .join(" · "),
        load: () => buildPlatformInvoicePdfFile(invoice),
      })),
    [invoices, showCompany],
  );

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      const code = platformInvoiceErrorCode(e) as keyof typeof L.errors;
      setError(L.errors[code] ?? L.errors.generic);
    }
  }

  if (invoices.length === 0) {
    return <p className="text-sm text-muted-foreground">{L.companyEmpty}</p>;
  }

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{L.number}</TableHead>
            {showCompany && <TableHead>{L.overviewCompany}</TableHead>}
            <TableHead>{L.period}</TableHead>
            <TableHead>{L.issueDate}</TableHead>
            <TableHead>{L.dueDate}</TableHead>
            <TableHead className="text-right">{L.total}</TableHead>
            <TableHead>{L.status}</TableHead>
            <TableHead className="text-right" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoices.map((invoice) => (
            <TableRow key={invoice.id}>
              <TableCell className="font-medium tabular-nums">{invoice.number}</TableCell>
              {showCompany && <TableCell>{invoice.snapshot.recipient.display_name}</TableCell>}
              <TableCell>{formatMonthDE(invoice.period_month.slice(0, 7))}</TableCell>
              <TableCell className="tabular-nums">{formatDateDE(invoice.issue_date)}</TableCell>
              <TableCell className="tabular-nums">
                {invoice.kind === "invoice" ? formatDateDE(invoice.due_date) : "–"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatEuro(invoice.total)}</TableCell>
              <TableCell>
                <div className="flex flex-col gap-0.5">
                  <StatusBadge invoice={invoice} />
                  {invoice.paid_on && (
                    <span className="text-xs text-muted-foreground">
                      {fillTemplate(L.paidOn, { date: formatDateDE(invoice.paid_on) })}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell className="text-right">
                <div className="flex flex-wrap justify-end gap-2">
                  {manage && invoice.kind === "invoice" && invoice.status !== "cancelled" && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={setPaid.isPending}
                        onClick={() =>
                          run(() =>
                            setPaid.mutateAsync({
                              id: invoice.id,
                              paidOn: invoice.status === "paid" ? null : todayISO(),
                            }),
                          )
                        }
                      >
                        {invoice.status === "paid" ? L.markUnpaid : L.markPaid}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={cancel.isPending}
                        onClick={() => {
                          if (window.confirm(fillTemplate(L.cancelConfirm, { number: invoice.number }))) {
                            run(() => cancel.mutateAsync(invoice.id));
                          }
                        }}
                      >
                        {L.cancel}
                      </Button>
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      pdfPreview.open(
                        previewItems,
                        invoices.findIndex((i) => i.id === invoice.id),
                      )
                    }
                    data-testid="pdf-preview"
                  >
                    <Eye className="size-4" />
                    <span>{t.pdfViewer.preview}</span>
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => downloadPlatformInvoicePdf(invoice)}>
                    <Download className="size-4" />
                    <span>{L.downloadPdf}</span>
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pdfPreview.viewer}
    </div>
  );
}
