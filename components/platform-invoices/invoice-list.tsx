"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Download, FileText, MessageSquarePlus } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { usePdfPreview, type PdfFile, type PdfPreviewItem } from "@/components/pdf-viewer";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useCancelPlatformInvoice,
  useRequestPlatformInvoiceCorrection,
  useSetPlatformInvoicePaid,
} from "@/hooks/usePlatformInvoices";
import { downloadFile, formatEuro, formatMonth } from "@/lib/billingExport";
import { fillTemplate, formatDateDE, todayISO } from "@/lib/format";
import { getPlatformLogo } from "@/lib/companyLogo";
import { buildPlatformInvoicePdf } from "@/lib/platformInvoicePdf";
import {
  isSepaDebit,
  pdfFileName,
  platformInvoiceErrorCode,
  type PlatformInvoice,
  type PlatformInvoiceCorrectionRequest,
} from "@/lib/platformInvoices";
import { t } from "@/i18n";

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
  const debit = isSepaDebit(invoice);
  if (invoice.status === "paid") return <Badge variant="secondary">{debit ? L.statusDebited : L.statusPaid}</Badge>;
  if (invoice.status === "cancelled") return <Badge variant="destructive">{L.statusCancelled}</Badge>;
  return <Badge variant="outline">{debit ? L.statusDebitPending : L.statusIssued}</Badge>;
}

/** Company-Admin: Korrektur einer ausgestellten Rechnung anfragen (Text an die Plattform). */
export function CorrectionRequestDrawer({
  invoice,
  onClose,
  onSent,
}: {
  invoice: PlatformInvoice | null;
  onClose: () => void;
  onSent: () => void;
}) {
  const request = useRequestPlatformInvoiceCorrection();
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!invoice) return;
    setError(null);
    try {
      await request.mutateAsync({ invoiceId: invoice.id, message });
      setMessage("");
      onSent();
    } catch (err) {
      const code = platformInvoiceErrorCode(err) as keyof typeof L.errors;
      setError(L.errors[code] ?? L.errors.generic);
    }
  }

  return (
    <Drawer open={!!invoice} onClose={onClose} title={L.requestTitle} description={L.requestDescription}>
      <form onSubmit={onSubmit} className="space-y-4">
        {invoice && (
          <p className="text-sm text-muted-foreground">
            {invoice.number} · {formatMonth(invoice.period_month.slice(0, 7))} · {formatEuro(invoice.total)}
          </p>
        )}
        <div className="grid gap-2">
          <Label htmlFor="invoice-correction-message">{L.requestLabel}</Label>
          <textarea
            id="invoice-correction-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={L.requestPlaceholder}
            rows={5}
            maxLength={2000}
            className="min-h-28 w-full resize-y rounded-lg border border-input bg-card px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" disabled={!message.trim() || request.isPending} disabledReason={!message.trim() ? t.hints.messageEmpty : null}>
            {L.requestSend}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

export function RequestStatus({ request }: { request: PlatformInvoiceCorrectionRequest }) {
  const text =
    request.status === "open"
      ? fillTemplate(L.requestStatusOpen, { date: formatDateDE(request.created_at.slice(0, 10)) })
      : request.status === "done"
        ? L.requestStatusDone
        : L.requestStatusDeclined;
  return (
    <span className="text-xs text-muted-foreground" title={request.message}>
      {text}
      {request.response && <span className="block">{fillTemplate(L.requestResponse, { text: request.response })}</span>}
    </span>
  );
}

/**
 * Liste der class-y-Rechnungen. Company-Ansicht lesend mit PDF; mit `canRequest` können
 * Company-Admins zu gültigen Rechnungen eine Korrektur anfragen. Mit `manage` zusätzlich
 * Zahlungseingang und Storno für Plattform-Admins.
 */
export function PlatformInvoiceList({
  invoices,
  manage = false,
  showCompany = false,
  canRequest = false,
  requests = [],
}: {
  invoices: PlatformInvoice[];
  manage?: boolean;
  showCompany?: boolean;
  canRequest?: boolean;
  requests?: PlatformInvoiceCorrectionRequest[];
}) {
  const [requestFor, setRequestFor] = useState<PlatformInvoice | null>(null);
  const [sent, setSent] = useState(false);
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
          formatMonth(invoice.period_month.slice(0, 7)),
        ]
          .filter(Boolean)
          .join(" · "),
        load: () => buildPlatformInvoicePdfFile(invoice),
      })),
    [invoices, showCompany],
  );

  // Anfragen kommen neueste zuerst.
  const latestRequest = (invoiceId: string) => requests.find((r) => r.invoice_id === invoiceId);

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
      {sent && <p className="text-sm text-success">{L.requestSent}</p>}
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
              <TableCell>{formatMonth(invoice.period_month.slice(0, 7))}</TableCell>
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
                      {fillTemplate(isSepaDebit(invoice) ? L.debitedOn : L.paidOn, {
                        date: formatDateDE(invoice.paid_on),
                      })}
                    </span>
                  )}
                  {!invoice.paid_on && invoice.status === "issued" && invoice.snapshot.payment && (
                    <span className="text-xs text-muted-foreground">
                      {fillTemplate(L.debitHint, {
                        date: formatDateDE(invoice.snapshot.payment.debit_date),
                        reference: invoice.snapshot.payment.mandate_reference,
                      })}
                    </span>
                  )}
                  {latestRequest(invoice.id) && <RequestStatus request={latestRequest(invoice.id)!} />}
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
                        {invoice.status === "paid" ? L.markUnpaid : isSepaDebit(invoice) ? L.markDebited : L.markPaid}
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
                  {canRequest &&
                    invoice.kind === "invoice" &&
                    invoice.status !== "cancelled" &&
                    latestRequest(invoice.id)?.status !== "open" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSent(false);
                          setRequestFor(invoice);
                        }}
                        data-testid="invoice-request-correction"
                      >
                        <MessageSquarePlus className="size-4" />
                        <span>{L.requestCorrection}</span>
                      </Button>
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
                    <FileText className="size-4" />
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
      {canRequest && (
        <CorrectionRequestDrawer
          invoice={requestFor}
          onClose={() => setRequestFor(null)}
          onSent={() => {
            setRequestFor(null);
            setSent(true);
          }}
        />
      )}
    </div>
  );
}
