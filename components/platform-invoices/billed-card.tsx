"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, Download, MoreHorizontal, Search } from "lucide-react";
import { PdfFileIcon } from "@/components/icons/pdf-file-icon";
import { usePdfPreview, type PdfPreviewItem } from "@/components/pdf-viewer";
import { buildPlatformInvoicePdfFile, downloadPlatformInvoicePdf } from "@/components/platform-invoices/invoice-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useAllPlatformInvoices,
  useCancelPlatformInvoice,
  useCorrectionRequests,
  useResolvePlatformInvoiceCorrection,
  useSetPlatformInvoicePaid,
} from "@/hooks/usePlatformInvoices";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import { fillTemplate, formatDateDE, todayISO } from "@/lib/format";
import {
  isSepaDebit,
  platformInvoiceErrorCode,
  type PlatformInvoice,
  type PlatformInvoiceCorrectionRequest,
} from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

type Filter = "all" | "open" | "paid" | "cancelled";

function bucket(invoice: PlatformInvoice): Exclude<Filter, "all"> {
  if (invoice.kind === "cancellation" || invoice.status === "cancelled") return "cancelled";
  return invoice.status === "paid" ? "paid" : "open";
}

function errorText(e: unknown): string {
  const L = t.platformInvoices;
  const code = platformInvoiceErrorCode(e) as keyof typeof L.errors;
  return L.errors[code] ?? L.errors.generic;
}

function StatusBadge({ invoice }: { invoice: PlatformInvoice }) {
  const L = t.platformInvoices;
  if (invoice.kind === "cancellation") return <Badge variant="outline">{L.kindCancellation}</Badge>;
  const b = bucket(invoice);
  if (b === "cancelled") return <Badge variant="destructive">{L.statusCancelled}</Badge>;
  if (b === "paid") {
    return (
      <Badge variant="outline" className="border-transparent bg-success-bg text-success">
        {L.statusPaid}
      </Badge>
    );
  }
  return <Badge variant="outline">{L.statusIssued}</Badge>;
}

interface MenuItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
}

/** Kleines Aktionsmenü (⋯) je Zeile; fixed positioniert, damit es nicht im Scroll-Container der Tabelle abgeschnitten wird. */
function RowMenu({ label, items, disabled }: { label: string; items: MenuItem[]; disabled?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);

  function toggle() {
    if (pos) {
      setPos(null);
      return;
    }
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const openUp = r.bottom + 180 > window.innerHeight;
    setPos({
      right: Math.max(8, window.innerWidth - r.right),
      ...(openUp ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
  }

  return (
    <>
      <Button
        ref={ref}
        size="icon"
        variant="ghost"
        onClick={toggle}
        disabled={disabled}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={!!pos}
      >
        <MoreHorizontal aria-hidden="true" />
      </Button>
      {pos && (
        <>
          <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setPos(null)} />
          <div
            role="menu"
            aria-label={label}
            style={pos}
            className="fixed z-50 min-w-48 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
            onKeyDown={(e) => e.key === "Escape" && setPos(null)}
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setPos(null);
                  item.onSelect();
                }}
                className={cn(
                  "flex w-full items-center rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted",
                  item.destructive && "text-destructive",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/**
 * Plattform-Admin: Karte „Abgerechnet“ mit allen Rechnungen aller Monate, Filter nach Status und
 * Suche nach Nummer oder Firma. „Korrigieren“ storniert und springt in „Ausstehend“ zum Monat.
 */
export function PlatformInvoiceBilledCard({ onCorrected }: { onCorrected: (monthInput: string) => void }) {
  const L = t.platformInvoices;
  const B = L.board;
  const { data: invoices, isLoading, isError } = useAllPlatformInvoices();
  const { data: requests } = useCorrectionRequests(undefined);
  const cancel = useCancelPlatformInvoice();
  const setPaid = useSetPlatformInvoicePaid();
  const resolve = useResolvePlatformInvoiceCorrection();
  const pdfPreview = usePdfPreview();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = cancel.isPending || setPaid.isPending || resolve.isPending;

  const all = useMemo(() => invoices ?? [], [invoices]);
  const counts = useMemo(() => {
    const c = { all: all.length, open: 0, paid: 0, cancelled: 0 };
    for (const i of all) c[bucket(i)] += 1;
    return c;
  }, [all]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter(
      (i) =>
        (filter === "all" || bucket(i) === filter) &&
        (!q ||
          i.number.toLowerCase().includes(q) ||
          i.snapshot.recipient.display_name.toLowerCase().includes(q) ||
          (i.snapshot.recipient.studio_code ?? "").toLowerCase().includes(q)),
    );
  }, [all, filter, query]);

  const previewItems = useMemo<PdfPreviewItem[]>(
    () =>
      visible.map((invoice) => ({
        id: `platform-invoice:${invoice.id}`,
        title: `${invoice.kind === "cancellation" ? L.kindCancellation : L.overviewInvoice} ${invoice.number}`,
        subtitle: [invoice.snapshot.recipient.display_name, formatMonth(invoice.period_month.slice(0, 7))].join(" · "),
        load: () => buildPlatformInvoicePdfFile(invoice),
      })),
    [visible, L],
  );

  // Anfragen kommen neueste zuerst.
  const openRequest = (invoiceId: string): PlatformInvoiceCorrectionRequest | undefined =>
    (requests ?? []).find((r) => r.invoice_id === invoiceId && r.status === "open");

  async function run(action: () => Promise<unknown>, success?: string) {
    setNotice(null);
    setError(null);
    try {
      await action();
      if (success) setNotice(success);
    } catch (e) {
      setError(errorText(e));
    }
  }

  function onCorrect(invoice: PlatformInvoice) {
    const ym = invoice.period_month.slice(0, 7);
    const month = formatMonth(ym);
    if (!window.confirm(fillTemplate(B.correctConfirm, { number: invoice.number, month }))) return;
    run(async () => {
      await cancel.mutateAsync(invoice.id);
      onCorrected(ym);
    }, fillTemplate(B.corrected, { month }));
  }

  function onCancel(invoice: PlatformInvoice) {
    if (!window.confirm(fillTemplate(L.cancelConfirm, { number: invoice.number }))) return;
    run(() => cancel.mutateAsync(invoice.id), B.cancelled);
  }

  function onResolve(request: PlatformInvoiceCorrectionRequest, status: "done" | "declined") {
    let response: string | null = null;
    if (status === "declined") {
      const answer = window.prompt(L.requestDeclinePrompt, "");
      if (answer === null) return;
      response = answer;
    }
    run(() => resolve.mutateAsync({ id: request.id, status, response }));
  }

  function menuItems(invoice: PlatformInvoice): MenuItem[] {
    if (invoice.kind !== "invoice" || invoice.status === "cancelled") return [];
    const items: MenuItem[] = [];
    const request = openRequest(invoice.id);
    if (request) {
      items.push({ label: B.requestDone, onSelect: () => onResolve(request, "done") });
      items.push({ label: B.requestDecline, onSelect: () => onResolve(request, "declined") });
    }
    if (invoice.status === "paid") {
      items.push({
        label: B.markUnpaid,
        onSelect: () => run(() => setPaid.mutateAsync({ id: invoice.id, paidOn: null })),
      });
    }
    items.push({ label: B.correct, onSelect: () => onCorrect(invoice) });
    items.push({ label: L.cancel, onSelect: () => onCancel(invoice), destructive: true });
    return items;
  }

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: B.filterAll },
    { key: "open", label: B.filterOpen },
    { key: "paid", label: B.filterPaid },
    { key: "cancelled", label: B.filterCancelled },
  ];

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6" data-testid="billed-card">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 className="font-heading text-lg font-bold">{B.billedTitle}</h2>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={B.filterLabel}>
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] font-semibold transition-colors",
                filter === f.key
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted",
              )}
            >
              {f.label}
              <span className={cn("tabular-nums", filter === f.key ? "opacity-80" : "text-muted-foreground")}>
                {counts[f.key]}
              </span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:ml-auto sm:w-56">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={B.search}
            aria-label={B.searchLabel}
            className="h-8 pl-8"
          />
        </div>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">{t.common.loading}</p>}
      {isError && <p className="text-sm text-destructive">{L.errors.generic}</p>}
      {notice && <p className="text-sm text-success">{notice}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}

      {invoices && all.length === 0 && <p className="text-sm text-muted-foreground">{B.billedEmpty}</p>}
      {invoices && all.length > 0 && visible.length === 0 && (
        <p className="text-sm text-muted-foreground">{B.billedNoMatch}</p>
      )}

      {visible.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{B.colNumber}</TableHead>
              <TableHead>{B.colCompany}</TableHead>
              <TableHead>{B.colPeriod}</TableHead>
              <TableHead>{B.colDates}</TableHead>
              <TableHead>{B.colPaidOn}</TableHead>
              <TableHead className="text-right">{B.colAmount}</TableHead>
              <TableHead>{B.colStatus}</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">{B.colActions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((invoice, index) => {
              const debit = isSepaDebit(invoice);
              const request = openRequest(invoice.id);
              const items = menuItems(invoice);
              const canMarkPaid = invoice.kind === "invoice" && invoice.status === "issued";
              const markLabel = fillTemplate(debit ? B.markDebitedAria : B.markPaidAria, { number: invoice.number });
              return (
                <TableRow key={invoice.id} className="h-[46px]" data-testid="billed-row">
                  <TableCell className="py-1.5 font-medium tabular-nums">{invoice.number}</TableCell>
                  <TableCell className="py-1.5">
                    <span>{invoice.snapshot.recipient.display_name}</span>
                    {invoice.snapshot.recipient.studio_code && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {invoice.snapshot.recipient.studio_code}
                      </span>
                    )}
                    {request && (
                      <Badge variant="destructive" className="ml-2" title={request.message}>
                        {B.requestBadge}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-1.5">{formatMonth(invoice.period_month.slice(0, 7))}</TableCell>
                  <TableCell className="py-1.5 tabular-nums">
                    {formatDateDE(invoice.issue_date)}
                    {invoice.kind === "invoice" && (
                      <span className="text-muted-foreground"> → {formatDateDE(invoice.due_date)}</span>
                    )}
                  </TableCell>
                  <TableCell className="py-1.5 tabular-nums">
                    {invoice.paid_on ? formatDateDE(invoice.paid_on) : <span className="text-muted-foreground">–</span>}
                  </TableCell>
                  <TableCell className="py-1.5 text-right tabular-nums">{formatEuro(invoice.total)}</TableCell>
                  <TableCell className="py-1.5">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge invoice={invoice} />
                      {debit && (
                        <Badge
                          variant="secondary"
                          title={
                            invoice.snapshot.payment
                              ? fillTemplate(L.debitHint, {
                                  date: formatDateDE(invoice.snapshot.payment.debit_date),
                                  reference: invoice.snapshot.payment.mandate_reference,
                                })
                              : undefined
                          }
                        >
                          {L.sepa.badge}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="py-1">
                    <div className="grid grid-cols-[repeat(4,2.25rem)] justify-end gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => pdfPreview.open(previewItems, index)}
                        aria-label={fillTemplate(B.viewAria, { number: invoice.number })}
                        title={fillTemplate(B.viewAria, { number: invoice.number })}
                        data-testid="pdf-preview"
                      >
                        <PdfFileIcon />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => downloadPlatformInvoicePdf(invoice)}
                        aria-label={fillTemplate(B.downloadAria, { number: invoice.number })}
                        title={fillTemplate(B.downloadAria, { number: invoice.number })}
                      >
                        <Download aria-hidden="true" />
                      </Button>
                      {canMarkPaid ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-success hover:text-success"
                          disabled={busy}
                          onClick={() => run(() => setPaid.mutateAsync({ id: invoice.id, paidOn: todayISO() }))}
                          aria-label={markLabel}
                          title={markLabel}
                          data-testid="billed-mark-paid"
                        >
                          <Check aria-hidden="true" />
                        </Button>
                      ) : (
                        <span className="size-9" aria-hidden="true" />
                      )}
                      {items.length > 0 ? (
                        <RowMenu
                          label={fillTemplate(B.moreAria, { number: invoice.number })}
                          items={items}
                          disabled={busy}
                        />
                      ) : (
                        <span className="size-9" aria-hidden="true" />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {pdfPreview.viewer}
    </section>
  );
}
