"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, Download, MoreHorizontal, Plus, Tag } from "lucide-react";
import { PdfFileIcon } from "@/components/icons/pdf-file-icon";
import { usePdfPreview, type PdfPreviewItem } from "@/components/pdf-viewer";
import { buildPlatformInvoicePdfFile, downloadPlatformInvoicePdf } from "@/components/platform-invoices/invoice-list";
import { PlatformInvoiceIssuerBar, SepaSummaryBar } from "@/components/platform-invoices/issuer-bar";
import {
  buildDraftPdf,
  invoiceErrorText,
  lastCancelled,
  shiftMonthInput,
} from "@/components/platform-invoices/pending-card";
import {
  ColumnFilter,
  FilterBar,
  ListCell,
  ListEmptyRow,
  ListRow,
  ListTable,
  ListTh,
  ReviewButton,
  ReviewCard,
  ReviewMeta,
  ReviewRow,
  reviewLinkClass,
  useListFilters,
} from "@/components/list-page";
import { matchesSearch } from "@/components/list-toolbar";
import { HintBadge, StatusTag } from "@/components/status-tag";
import { Button } from "@/components/ui/button";
import {
  useAllPlatformInvoices,
  useCancelPlatformInvoice,
  useCorrectionRequests,
  useIssuePlatformInvoice,
  usePlatformInvoiceIssuer,
  usePlatformInvoiceOverview,
  useResolvePlatformInvoiceCorrection,
  useSetPlatformInvoicePaid,
} from "@/hooks/usePlatformInvoices";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import { fillTemplate, formatDateDE, todayISO } from "@/lib/format";
import type { FilterColumn, FilterPreset, TagColor } from "@/lib/listFilters";
import {
  isPlatformInvoiceIssuerComplete,
  isSepaDebit,
  type PlatformInvoice,
  type PlatformInvoiceCorrectionRequest,
  type PlatformInvoiceOverviewRow,
} from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

type InvoiceStatus = "open" | "debit" | "paid" | "cancelled";
const STATUS_VALUES: InvoiceStatus[] = ["open", "debit", "paid", "cancelled"];
/** Plattform-Rechnungen: Offen=grau, Lastschrift=himmelblau, Bezahlt=salbei; Storno ohne Farbe. */
const STATUS_COLOR: Record<InvoiceStatus, TagColor | undefined> = {
  open: "gray",
  debit: "sky",
  paid: "sage",
  cancelled: undefined,
};

function statusOf(invoice: PlatformInvoice): InvoiceStatus {
  if (invoice.kind === "cancellation" || invoice.status === "cancelled") return "cancelled";
  if (invoice.status === "paid") return "paid";
  return isSepaDebit(invoice) ? "debit" : "open";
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
        size="icon-sm"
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

/** Monat der ausstehenden Rechnungen (‹ Oktober 2026 ›), steht rechts im Seitenkopf. */
export function InvoiceMonthNav({ monthInput, onChange }: { monthInput: string; onChange: (ym: string) => void }) {
  const B = t.platformInvoices.board;
  const { data: rows } = usePlatformInvoiceOverview(`${monthInput}-01`);
  const summary = useMemo(() => {
    if (!rows) return null;
    const pending = rows.filter((r) => !r.invoice_id).length;
    const total = rows.reduce((sum, r) => sum + Number(r.invoice_id ? (r.invoice_total ?? 0) : r.preview_total), 0);
    return fillTemplate(B.summary, { pending, billed: rows.length - pending, total: formatEuro(total) });
  }, [rows, B.summary]);
  return (
    <>
      {summary && (
        <span className="text-[13px] text-muted-foreground tabular-nums" title={B.summaryTitle}>
          {summary}
        </span>
      )}
      <div className="flex items-center rounded-[10px] border border-border bg-card p-0.5">
        <Button size="icon-sm" variant="ghost" onClick={() => onChange(shiftMonthInput(monthInput, -1))} aria-label={B.prevMonth} title={B.prevMonth}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <span className="min-w-32 text-center text-sm font-bold tabular-nums" aria-live="polite">
          {formatMonth(monthInput)}
        </span>
        <Button size="icon-sm" variant="ghost" onClick={() => onChange(shiftMonthInput(monthInput, 1))} aria-label={B.nextMonth} title={B.nextMonth}>
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </>
  );
}

/**
 * Plattform-Rechnungen im Listen-Schema: Prüf-Card mit den noch nicht erstellten Rechnungen des
 * gewählten Monats (ohne Preis / bereit) und offenen Korrekturwünschen, darunter alle abgerechneten
 * Rechnungen als Liste mit Spaltenfiltern Monat, Firma und Status. Absender und Lastschrift stehen
 * als eigene Leisten unter der Liste.
 */
export function PlatformInvoicesBoard({
  monthInput,
  onMonthChange,
}: {
  monthInput: string;
  onMonthChange: (ym: string) => void;
}) {
  const L = t.platformInvoices;
  const B = L.board;
  const LS = t.listSchema.invoices;
  const month = `${monthInput}-01`;
  const monthLabel = formatMonth(monthInput);
  const { data: rows, isError: pendingError } = usePlatformInvoiceOverview(month);
  const { data: invoices, isLoading, isError } = useAllPlatformInvoices();
  const { data: requests } = useCorrectionRequests(undefined);
  const { data: issuer, isLoading: issuerLoading } = usePlatformInvoiceIssuer();
  const issue = useIssuePlatformInvoice();
  const cancel = useCancelPlatformInvoice();
  const setPaid = useSetPlatformInvoicePaid();
  const resolve = useResolvePlatformInvoiceCorrection();
  const pdfPreview = usePdfPreview();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const monthOpen = monthInput >= todayISO().slice(0, 7);
  const issuerComplete = issuerLoading || isPlatformInvoiceIssuerComplete(issuer);
  const createReason = monthOpen ? B.disabledMonthOpen : !issuerComplete ? B.disabledIssuer : null;
  const busy = busyId !== null || issue.isPending || cancel.isPending || setPaid.isPending || resolve.isPending;

  const pending = (rows ?? []).filter((r) => !r.invoice_id && matchesSearch(search, r.company_name, r.studio_code));
  const missing = pending.filter((r) => !r.pricing_configured);
  const ready = pending.filter((r) => r.pricing_configured);
  const all = useMemo(() => invoices ?? [], [invoices]);
  const openRequests = (requests ?? []).filter((r) => r.status === "open");
  const invoiceById = new Map(all.map((i) => [i.id, i]));
  const openRequest = (invoiceId: string): PlatformInvoiceCorrectionRequest | undefined =>
    openRequests.find((r) => r.invoice_id === invoiceId);
  const requestRows = openRequests
    .map((r) => ({ request: r, invoice: invoiceById.get(r.invoice_id) }))
    .filter(
      (x): x is { request: PlatformInvoiceCorrectionRequest; invoice: PlatformInvoice } =>
        !!x.invoice && matchesSearch(search, x.invoice.number, x.invoice.snapshot.recipient.display_name),
    );

  async function run(action: () => Promise<unknown>, success?: string) {
    setNotice(null);
    setError(null);
    try {
      await action();
      if (success) setNotice(success);
    } catch (e) {
      setError(invoiceErrorText(e));
    }
  }

  function openDraft(row: PlatformInvoiceOverviewRow) {
    pdfPreview.open(
      [
        {
          id: `platform-invoice-draft:${row.company_id}:${monthInput}`,
          title: fillTemplate(B.previewTitle, { company: row.company_name }),
          subtitle: monthLabel,
          load: () => buildDraftPdf(row.company_id, month),
        },
      ],
      0,
    );
  }

  async function onCreate(row: PlatformInvoiceOverviewRow) {
    const confirmed = window.confirm(
      fillTemplate(L.issueConfirm, {
        company: row.company_name,
        month: monthLabel,
        total: formatEuro(Number(row.preview_total)),
      }),
    );
    if (!confirmed) return;
    setNotice(null);
    setError(null);
    setBusyId(row.company_id);
    try {
      await issue.mutateAsync({ companyId: row.company_id, month });
      setNotice(L.issued);
    } catch (e) {
      setError(`${row.company_name}: ${invoiceErrorText(e)}`);
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateAll() {
    const sum = ready.reduce((s, r) => s + Number(r.preview_total), 0);
    const confirmed = window.confirm(
      fillTemplate(B.createAllConfirm, { count: ready.length, month: monthLabel, total: formatEuro(sum) }),
    );
    if (!confirmed) return;
    setNotice(null);
    setError(null);
    setBusyId("all");
    let ok = 0;
    let firstError: string | null = null;
    // Nacheinander, damit die Rechnungsnummern in Reihenfolge der Liste vergeben werden.
    for (const row of ready) {
      try {
        await issue.mutateAsync({ companyId: row.company_id, month });
        ok += 1;
      } catch (e) {
        firstError ??= `${row.company_name}: ${invoiceErrorText(e)}`;
      }
    }
    setBusyId(null);
    if (firstError) {
      setError(fillTemplate(B.createdSome, { ok, count: ready.length, error: firstError }));
    } else {
      setNotice(fillTemplate(B.createdAll, { count: ok }));
    }
  }

  function onCorrect(invoice: PlatformInvoice) {
    const ym = invoice.period_month.slice(0, 7);
    const label = formatMonth(ym);
    if (!window.confirm(fillTemplate(B.correctConfirm, { number: invoice.number, month: label }))) return;
    run(async () => {
      await cancel.mutateAsync(invoice.id);
      onMonthChange(ym);
    }, fillTemplate(B.corrected, { month: label }));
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

  // Liste: alle abgerechneten Rechnungen, Suche nach Nummer oder Firma.
  const searched = all.filter((i) =>
    matchesSearch(search, i.number, i.snapshot.recipient.display_name, i.snapshot.recipient.studio_code),
  );
  const monthOptions = [...new Set(all.map((i) => i.period_month.slice(0, 7)))]
    .sort((a, b) => b.localeCompare(a))
    .map((ym) => ({ value: ym, label: formatMonth(ym) }));
  const statusLabel: Record<InvoiceStatus, string> = {
    open: LS.statusOpen,
    debit: LS.statusDebit,
    paid: LS.statusPaid,
    cancelled: LS.statusCancelled,
  };
  const columns: FilterColumn<PlatformInvoice>[] = [
    { key: "month", label: LS.colMonth, values: (i) => [i.period_month.slice(0, 7)], options: monthOptions },
    { key: "company", label: LS.colCompany, values: (i) => [i.snapshot.recipient.display_name] },
    {
      key: "status",
      label: LS.colStatus,
      values: (i) => [statusOf(i)],
      options: STATUS_VALUES.map((v) => ({ value: v, label: statusLabel[v], color: STATUS_COLOR[v] })),
    },
  ];
  const presets: FilterPreset[] = STATUS_VALUES.map((v) => ({
    id: v,
    label: statusLabel[v],
    color: STATUS_COLOR[v],
    set: { status: [v] },
    hideEmpty: v === "cancelled",
  }));
  const list = useListFilters({ rows: searched, columns, presets });
  const visible = list.filtered;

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

  const counts = (row: PlatformInvoiceOverviewRow) =>
    fillTemplate(LS.countsText, { studios: row.studios, freelancers: row.freelancers, employees: row.employees });
  const previewButton = (row: PlatformInvoiceOverviewRow) => (
    <ReviewButton
      onClick={() => openDraft(row)}
      aria-label={fillTemplate(B.previewAria, { company: row.company_name })}
      title={fillTemplate(B.previewAria, { company: row.company_name })}
      data-testid="pending-preview"
    >
      <PdfFileIcon />
      {B.preview}
    </ReviewButton>
  );
  const companyWhat = (name: string, code: string | null | undefined, meta?: string) => (
    <>
      <span className="font-semibold">{name}</span>
      {code && <span className="ml-1.5 text-xs text-muted-foreground">{code}</span>}
      {meta && <ReviewMeta>{meta}</ReviewMeta>}
    </>
  );

  const reviewRows = [
    ...missing.map((row) => (
      <ReviewRow
        key={`missing-${row.company_id}`}
        testId="pending-row"
        what={companyWhat(row.company_name, row.studio_code, monthLabel)}
        who={<HintBadge tone="warn">{LS.tagNoPricing}</HintBadge>}
        hint={
          <span className="truncate text-[13px] text-muted-foreground tabular-nums" title={B.colCountsTitle}>
            {counts(row)} · {formatEuro(Number(row.preview_total))}
          </span>
        }
        actions={
          <>
            {previewButton(row)}
            <Link
              href={`/companies/${row.company_id}`}
              className={reviewLinkClass(true)}
              aria-label={fillTemplate(B.pricingAria, { company: row.company_name })}
              title={fillTemplate(B.pricingAria, { company: row.company_name })}
            >
              <Tag aria-hidden="true" />
              {B.pricing}
            </Link>
          </>
        }
      />
    )),
    ...ready.map((row) => {
      const previous = lastCancelled(invoices, row.company_id, month);
      return (
        <ReviewRow
          key={`ready-${row.company_id}`}
          testId="pending-row"
          what={companyWhat(row.company_name, row.studio_code, monthLabel)}
          who={
            previous ? (
              <HintBadge
                tone="info"
                title={fillTemplate(L.diffPrevious, {
                  number: previous.number,
                  total: formatEuro(previous.total),
                  newTotal: formatEuro(Number(row.preview_total)),
                  diff: `${Number(row.preview_total) - previous.total > 0 ? "+" : ""}${formatEuro(Number(row.preview_total) - previous.total)}`,
                })}
              >
                {LS.tagAfterCancel}
              </HintBadge>
            ) : (
              <HintBadge tone="info">{LS.tagNotCreated}</HintBadge>
            )
          }
          hint={
            <span className="truncate text-[13px] text-muted-foreground tabular-nums" title={B.colCountsTitle}>
              {counts(row)} · {formatEuro(Number(row.preview_total))}
            </span>
          }
          actions={
            <>
              {previewButton(row)}
              <ReviewButton
                primary
                disabled={busy || !!createReason}
                disabledReason={createReason}
                onClick={() => onCreate(row)}
                aria-label={fillTemplate(B.createAria, { company: row.company_name })}
                data-testid="pending-create"
              >
                <Plus aria-hidden="true" />
                {B.create}
              </ReviewButton>
            </>
          }
        />
      );
    }),
    ...requestRows.map(({ request, invoice }) => (
      <ReviewRow
        key={`request-${request.id}`}
        testId="correction-row"
        what={companyWhat(
          invoice.snapshot.recipient.display_name,
          invoice.snapshot.recipient.studio_code,
          formatMonth(invoice.period_month.slice(0, 7)),
        )}
        who={<HintBadge tone="warn">{LS.tagCorrection}</HintBadge>}
        hint={
          <span className="truncate text-[13px] text-muted-foreground" title={request.message}>
            „{request.message}“
          </span>
        }
        actions={
          <>
            <ReviewButton disabled={busy} onClick={() => onResolve(request, "declined")}>
              {B.requestDecline}
            </ReviewButton>
            <ReviewButton disabled={busy} onClick={() => onResolve(request, "done")}>
              {B.requestDone}
            </ReviewButton>
            <ReviewButton primary disabled={busy} onClick={() => onCorrect(invoice)}>
              {B.correct}
            </ReviewButton>
          </>
        }
      />
    )),
  ];

  return (
    <>
      {pendingError && <p className="text-sm text-destructive">{L.errors.generic}</p>}
      {(notice || error) && (
        <p className={cn("text-sm", error ? "text-destructive" : "text-success")}>{error ?? notice}</p>
      )}

      <ReviewCard
        testId="pending-card"
        title={
          reviewRows.length === 1 ? LS.reviewTitleOne : fillTemplate(LS.reviewTitle, { count: reviewRows.length })
        }
        reason={monthLabel}
        expanded={search.trim() !== ""}
        actions={
          ready.length > 1 ? (
            <ReviewButton
              primary
              disabled={busy || !!createReason}
              disabledReason={createReason}
              onClick={onCreateAll}
              data-testid="pending-create-all"
            >
              <Check aria-hidden="true" />
              {fillTemplate(B.createAll, { count: ready.length })}
            </ReviewButton>
          ) : undefined
        }
      >
        {reviewRows}
      </ReviewCard>

      <FilterBar list={list} search={search} onSearch={setSearch} searchPlaceholder={B.search} />

      <ListTable minWidth={760} testId="billed-card">
        <colgroup>
          <col className="w-[16%]" />
          <col />
          <col className="w-[15%]" />
          <col className="w-[19%]" />
          <col className="w-[12%]" />
          <col className="w-[156px]" />
        </colgroup>
        <thead>
          <tr>
            <ListTh filter={<ColumnFilter list={list} column="month" />}>{LS.colMonth}</ListTh>
            <ListTh filter={<ColumnFilter list={list} column="company" />}>{LS.colCompany}</ListTh>
            <ListTh>{LS.colNumber}</ListTh>
            <ListTh filter={<ColumnFilter list={list} column="status" />}>{LS.colStatus}</ListTh>
            <ListTh align="right">{LS.colAmount}</ListTh>
            <ListTh srOnly>{B.colActions}</ListTh>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <ListEmptyRow colSpan={6}>{t.common.loading}</ListEmptyRow>
          ) : isError ? (
            <ListEmptyRow colSpan={6}>
              <span className="text-destructive">{L.errors.generic}</span>
            </ListEmptyRow>
          ) : all.length === 0 ? (
            <ListEmptyRow colSpan={6}>{B.billedEmpty}</ListEmptyRow>
          ) : visible.length === 0 ? (
            <ListEmptyRow
              colSpan={6}
              onReset={() => {
                list.clear();
                setSearch("");
              }}
            />
          ) : (
            visible.map((invoice, index) => {
              const status = statusOf(invoice);
              const request = openRequest(invoice.id);
              const items = menuItems(invoice);
              const debit = isSepaDebit(invoice);
              const canMarkPaid = invoice.kind === "invoice" && invoice.status === "issued";
              const markLabel = fillTemplate(debit ? B.markDebitedAria : B.markPaidAria, { number: invoice.number });
              const statusText =
                invoice.kind === "cancellation"
                  ? L.kindCancellation
                  : status === "paid" && invoice.paid_on
                    ? fillTemplate(LS.paidOn, { date: formatDateDE(invoice.paid_on) })
                    : status === "debit" && invoice.snapshot.payment
                      ? fillTemplate(LS.debitOn, { date: formatDateDE(invoice.snapshot.payment.debit_date) })
                      : statusLabel[status];
              return (
                <ListRow key={invoice.id} testId="billed-row" muted={status === "cancelled"}>
                  <ListCell className="font-semibold text-foreground">
                    {formatMonth(invoice.period_month.slice(0, 7))}
                  </ListCell>
                  <ListCell>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{invoice.snapshot.recipient.display_name}</span>
                      {invoice.snapshot.recipient.studio_code && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {invoice.snapshot.recipient.studio_code}
                        </span>
                      )}
                      {request && (
                        <HintBadge tone="danger" title={request.message}>
                          {B.requestBadge}
                        </HintBadge>
                      )}
                    </span>
                  </ListCell>
                  <ListCell
                    className="text-muted-foreground tabular-nums"
                    title={`${formatDateDE(invoice.issue_date)}${invoice.kind === "invoice" ? ` → ${formatDateDE(invoice.due_date)}` : ""}`}
                  >
                    {invoice.number}
                  </ListCell>
                  <ListCell>
                    <StatusTag
                      color={STATUS_COLOR[status]}
                      title={
                        debit && invoice.snapshot.payment
                          ? fillTemplate(L.debitHint, {
                              date: formatDateDE(invoice.snapshot.payment.debit_date),
                              reference: invoice.snapshot.payment.mandate_reference,
                            })
                          : undefined
                      }
                    >
                      {statusText}
                    </StatusTag>
                  </ListCell>
                  <ListCell align="right" className="font-semibold">
                    {formatEuro(invoice.total)}
                  </ListCell>
                  <ListCell className="px-2">
                    <span className="grid grid-cols-[repeat(4,2rem)] justify-end gap-0.5">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => pdfPreview.open(previewItems, index)}
                        aria-label={fillTemplate(B.viewAria, { number: invoice.number })}
                        title={fillTemplate(B.viewAria, { number: invoice.number })}
                        data-testid="pdf-preview"
                      >
                        <PdfFileIcon />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => downloadPlatformInvoicePdf(invoice)}
                        aria-label={fillTemplate(B.downloadAria, { number: invoice.number })}
                        title={fillTemplate(B.downloadAria, { number: invoice.number })}
                      >
                        <Download aria-hidden="true" />
                      </Button>
                      {canMarkPaid ? (
                        <Button
                          size="icon-sm"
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
                        <span className="size-8" aria-hidden="true" />
                      )}
                      {items.length > 0 ? (
                        <RowMenu label={fillTemplate(B.moreAria, { number: invoice.number })} items={items} disabled={busy} />
                      ) : (
                        <span className="size-8" aria-hidden="true" />
                      )}
                    </span>
                  </ListCell>
                </ListRow>
              );
            })
          )}
        </tbody>
      </ListTable>

      {/* Seitenspezifisches: Absender und Lastschrift als eigene Leisten unter der Liste */}
      <div className="grid gap-2.5 lg:grid-cols-2">
        <PlatformInvoiceIssuerBar />
        <SepaSummaryBar />
      </div>
      {pdfPreview.viewer}
    </>
  );
}
