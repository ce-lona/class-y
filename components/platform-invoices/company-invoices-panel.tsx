"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FileText, MessageSquare, RefreshCw } from "lucide-react";
import { BillingBlock, BlockEmpty, IconAction, MiniLine, PdfIcon, Tag } from "@/components/billing/billing-ui";
import { usePdfPreview, type PdfPreviewItem } from "@/components/pdf-viewer";
import {
  buildPlatformInvoicePdfFile,
  CorrectionRequestDrawer,
  RequestStatus,
} from "@/components/platform-invoices/invoice-list";
import { InvoicedMonthNotice } from "@/components/platform-invoices/invoiced-month-notice";
import { SepaMandateCard } from "@/components/platform-invoices/sepa-mandate-card";
import {
  useCompanyPlatformInvoiceAdjustments,
  useCompanyPlatformInvoiceEstimate,
  useCompanyPricingSummary,
  useCompanyPlatformInvoices,
  useCorrectionRequests,
} from "@/hooks/usePlatformInvoices";
import { canReadCompanyBilling } from "@/lib/billingAccess";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { fillTemplate as fill, formatDateDE } from "@/lib/format";
import {
  invoiceDiscountPercent,
  isSepaDebit,
  type PlatformInvoice,
  type PlatformInvoiceLine,
} from "@/lib/platformInvoices";
import { intlLocale, t } from "@/i18n";

const L = t.platformInvoices;
const U = t.billingPage.usage;

function lineLabel(line: PlatformInvoiceLine): string {
  if (line.key === "discount") {
    const percent = new Intl.NumberFormat(intlLocale(), {
      maximumFractionDigits: 2,
    }).format(Number(line.percent ?? 0));
    return fill(line.base_only ? L.lines.discountBase : L.lines.discount, { label: line.label ?? "", percent });
  }
  if (line.key === "adjustment") {
    return fill(L.lines.adjustment, {
      month: line.period_month ? formatMonth(line.period_month.slice(0, 7)) : "",
      number: line.adjusts_number ?? "",
      kind: line.person_kind ? L.adjustmentKinds[line.person_kind] : "",
    });
  }
  return L.lines[line.key as keyof typeof L.lines] ?? line.key;
}

function discountText(baseOnly: boolean, limited: boolean): string {
  if (baseOnly) return limited ? U.discountBaseUntil : U.discountBaseOpen;
  return limited ? U.discountUntil : U.discountOpen;
}

const pct = (n: number) => new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 2 }).format(n);

/** „Okt. 2026“: kurzer Monat für die einzeiligen Rechnungszeilen. */
function shortMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(intlLocale(), {
    month: "short",
    year: "numeric",
  }).format(new Date(y, m - 1, 1));
}

function InvoiceTag({ invoice }: { invoice: PlatformInvoice }) {
  if (invoice.kind === "cancellation") return <Tag tone="muted">{U.cancellation}</Tag>;
  if (invoice.status === "cancelled") return <Tag tone="muted">{U.cancelled}</Tag>;
  if (invoice.status === "paid")
    return (
      <Tag tone="paid" title={invoice.paid_on ? formatDateDE(invoice.paid_on) : undefined}>
        {U.paid}
      </Tag>
    );
  const debit = isSepaDebit(invoice) ? invoice.snapshot.payment?.debit_date : null;
  if (debit) {
    return (
      <Tag
        tone="warn"
        title={fill(L.debitHint, {
          date: formatDateDE(debit),
          reference: invoice.snapshot.payment?.mandate_reference ?? "",
        })}
      >
        {fill(U.debit, { date: formatDateDE(debit).slice(0, 6) })}
      </Tag>
    );
  }
  return (
    <Tag tone="warn" title={formatDateDE(invoice.due_date)}>
      {U.open}
    </Tag>
  );
}

const GRID = "grid grid-cols-[72px_minmax(0,1fr)_128px_96px_64px] items-center gap-2";

/**
 * Abrechnung › Nutzungsgebühren: laufender Monat (voraussichtliche Rechnung), Rechnungen von class-y
 * an die eigene Firma (einzeilig, ohne Monatsfilter) sowie Lastschrift-Mandat und Rechnungsempfänger.
 */
export function CompanyInvoicesPanel({ company }: { company: ManagedCompany }) {
  const canRead = canReadCompanyBilling(company.role);
  const isAdmin = company.role === "company_admin";
  const { data: invoices, isLoading, isError } = useCompanyPlatformInvoices(canRead ? company.id : undefined);
  const { data: requests } = useCorrectionRequests(company.id, canRead);
  const estimate = useCompanyPlatformInvoiceEstimate(canRead ? company.id : undefined);
  const { data: pricing } = useCompanyPricingSummary(canRead ? company.id : undefined);
  const { data: adjustments } = useCompanyPlatformInvoiceAdjustments(canRead ? company.id : undefined);
  const pendingFor = (invoiceId: string) => {
    const lines = (adjustments ?? []).filter((l) => l.adjusts_invoice_id === invoiceId);
    if (lines.length === 0) return null;
    return {
      count: lines.reduce((sum, l) => sum + l.quantity, 0),
      amount: lines.reduce((sum, l) => sum + l.amount, 0),
    };
  };
  const pdfPreview = usePdfPreview();
  const [requestFor, setRequestFor] = useState<PlatformInvoice | null>(null);
  const [sent, setSent] = useState(false);
  const list = useMemo(() => invoices ?? [], [invoices]);
  const hasActive = list.some((i) => i.kind === "invoice" && i.status !== "cancelled");
  const latestRequest = (invoiceId: string) => (requests ?? []).find((r) => r.invoice_id === invoiceId);
  const previewItems = useMemo<PdfPreviewItem[]>(
    () =>
      list.map((invoice) => ({
        id: `platform-invoice:${invoice.id}`,
        title: `${invoice.kind === "cancellation" ? L.kindCancellation : L.overviewInvoice} ${invoice.number}`,
        subtitle: formatMonth(invoice.period_month.slice(0, 7)),
        load: () => buildPlatformInvoicePdfFile(invoice),
      })),
    [list],
  );

  if (!canRead) return <p className="text-sm text-muted-foreground">{L.noAccess}</p>;

  const address = [
    [company.street, company.house_number].filter(Boolean).join(" "),
    [company.postal_code, company.city].filter(Boolean).join(" "),
  ].filter(Boolean);
  const currentMonth = estimate.data ? formatMonth(estimate.data.period_month.slice(0, 7)) : "";

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,0.8fr)]">
      <BillingBlock icon={<RefreshCw />} title={U.currentTitle} hint={currentMonth} testId="usage-current">
        <div className="space-y-3 px-4 py-3.5">
          {estimate.isLoading ? (
            <p className="text-sm text-muted-foreground">{t.common.loading}</p>
          ) : estimate.isError || !estimate.data ? (
            <p className="text-sm text-destructive">{t.common.error}</p>
          ) : !estimate.data.pricing_configured ? (
            <p className="text-sm text-muted-foreground">{U.notConfigured}</p>
          ) : (
            <>
              <div>
                {estimate.data.lines.map((line, i) => (
                  <MiniLine
                    key={`${line.key}-${i}`}
                    label={
                      <>
                        {lineLabel(line)}
                        {line.key !== "base" && line.key !== "discount" && (
                          <span className="text-muted-foreground">
                            {" "}
                            · {line.quantity} × {formatEuro(line.unit_price)}
                          </span>
                        )}
                      </>
                    }
                    value={formatEuro(line.amount)}
                  />
                ))}
                <div className="mt-1 flex justify-between border-t border-border pt-1.5 text-[13px] font-bold">
                  <span>{U.expected}</span>
                  <span className="tabular-nums" data-testid="usage-expected">
                    {formatEuro(estimate.data.total)}
                  </span>
                </div>
              </div>
              {pricing && pricing.discount_percent > 0 && (
                <p className="text-xs font-semibold text-success" data-testid="usage-discount">
                  {fill(discountText(pricing.discount_base_only, !!pricing.discount_until), {
                    percent: pct(pricing.discount_percent),
                    label: pricing.discount_label ?? "",
                    until: pricing.discount_until ? formatMonth(pricing.discount_until.slice(0, 7)) : "",
                  })}
                </p>
              )}
              <p className="text-xs text-muted-foreground">{fill(U.currentHint, { month: currentMonth })}</p>
            </>
          )}
        </div>
      </BillingBlock>

      <BillingBlock
        icon={<FileText />}
        title={U.invoicesTitle}
        count={list.length}
        hint={U.asPdf}
        testId="usage-invoices"
      >
        {isLoading ? (
          <BlockEmpty>{t.common.loading}</BlockEmpty>
        ) : isError ? (
          <BlockEmpty>
            <span className="text-destructive">{L.errors.generic}</span>
          </BlockEmpty>
        ) : list.length === 0 ? (
          <BlockEmpty>{L.companyEmpty}</BlockEmpty>
        ) : (
          <>
            {hasActive && (
              <div className="px-4 pt-3">
                <InvoicedMonthNotice general />
              </div>
            )}
            {sent && <p className="px-4 pt-2 text-sm text-success">{L.requestSent}</p>}
            <div
              className={`${GRID} px-4 pt-2.5 pb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase`}
            >
              <span>{U.colMonth}</span>
              <span>{U.colNumber}</span>
              <span>{U.colStatus}</span>
              <span className="text-right">{U.colAmount}</span>
              <span />
            </div>
            {list.map((invoice) => {
              const request = latestRequest(invoice.id);
              const pending =
                invoice.kind === "invoice" && invoice.status !== "cancelled" ? pendingFor(invoice.id) : null;
              const canRequest =
                isAdmin && invoice.kind === "invoice" && invoice.status !== "cancelled" && request?.status !== "open";
              return (
                <div key={invoice.id} className="border-t border-border px-4 py-2" data-testid="platform-invoice-row">
                  <div className={`${GRID} text-[13px] whitespace-nowrap`}>
                    <b className="truncate">{shortMonth(invoice.period_month.slice(0, 7))}</b>
                    <span className="whitespace-normal leading-tight tabular-nums">{invoice.number}</span>
                    <span className="flex">
                      <InvoiceTag invoice={invoice} />
                    </span>
                    <span className="flex flex-col items-end">
                      <span className="font-semibold tabular-nums">{formatEuro(invoice.total)}</span>
                      {!!invoiceDiscountPercent(invoice) && (
                        <span className="text-[11px] text-muted-foreground">
                          {fill(U.inclDiscount, { percent: pct(invoiceDiscountPercent(invoice)!) })}
                        </span>
                      )}
                    </span>
                    <span className="flex justify-end">
                      <IconAction
                        label={t.pdfViewer.preview}
                        testId="pdf-preview"
                        onClick={() =>
                          pdfPreview.open(
                            previewItems,
                            previewItems.findIndex((p) => p.id === `platform-invoice:${invoice.id}`),
                          )
                        }
                      >
                        <PdfIcon />
                      </IconAction>
                      {canRequest && (
                        <IconAction
                          label={L.requestCorrection}
                          testId="invoice-request-correction"
                          onClick={() => {
                            setSent(false);
                            setRequestFor(invoice);
                          }}
                        >
                          <MessageSquare className="size-4" />
                        </IconAction>
                      )}
                    </span>
                  </div>
                  {pending && (
                    <p className="mt-0.5 text-[12px] text-info" data-testid="invoice-adjustment-pending">
                      {fill(L.adjustmentPending, { count: pending.count, amount: formatEuro(pending.amount) })}
                    </p>
                  )}
                  {request && (
                    <div className="mt-0.5">
                      <RequestStatus request={request} />
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </BillingBlock>

      <div className="space-y-4 lg:col-span-2 xl:col-span-1">
        <SepaMandateCard companyId={company.id} companyName={company.legal_name ?? company.name} canEdit={isAdmin} />
        <BillingBlock
          icon={<FileText />}
          title={U.recipientTitle}
          hint={
            isAdmin ? (
              <Link
                href="/settings?section=company#company-address"
                className="font-semibold text-primary hover:underline"
              >
                {U.change}
              </Link>
            ) : undefined
          }
          testId="usage-recipient"
        >
          <div className="space-y-2 px-4 py-3.5 text-sm">
            {address.length === 0 ? (
              <p className="text-warning">{U.recipientMissing}</p>
            ) : (
              <p>
                {company.legal_name ?? company.name}
                {address.map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </p>
            )}
            {company.invoice_email && (
              <p className="text-xs text-muted-foreground">{fill(U.mailTo, { email: company.invoice_email })}</p>
            )}
          </div>
        </BillingBlock>
      </div>

      {pdfPreview.viewer}
      {isAdmin && (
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
