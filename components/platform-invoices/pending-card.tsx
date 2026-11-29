"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, Tag } from "lucide-react";
import { PdfFileIcon } from "@/components/icons/pdf-file-icon";
import { usePdfPreview } from "@/components/pdf-viewer";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useAllPlatformInvoices,
  useIssuePlatformInvoice,
  usePlatformInvoiceIssuer,
  usePlatformInvoiceOverview,
} from "@/hooks/usePlatformInvoices";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import { getCompany } from "@/lib/companies";
import { getPlatformLogo } from "@/lib/companyLogo";
import { fillTemplate, todayISO } from "@/lib/format";
import { buildPlatformInvoicePdf } from "@/lib/platformInvoicePdf";
import {
  draftPlatformInvoice,
  getPlatformInvoiceIssuer,
  getPlatformInvoicePreview,
  isPlatformInvoiceIssuerComplete,
  platformInvoiceErrorCode,
  type PlatformInvoice,
  type PlatformInvoiceOverviewRow,
} from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { de } from "@/i18n/de";
import { t } from "@/i18n";

/** "2026-10" ± n Monate. */
export function shiftMonthInput(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function previousMonthInput(): string {
  return shiftMonthInput(todayISO().slice(0, 7), -1);
}

function errorText(e: unknown): string {
  const L = t.platformInvoices;
  const code = platformInvoiceErrorCode(e);
  return L.problems[code as keyof typeof L.problems] ?? L.errors[code as keyof typeof L.errors] ?? L.errors.generic;
}

/** PDF-Entwurf aus der aktuellen Vorschau (Rechnungs-PDFs bleiben Deutsch). */
async function buildDraftPdf(companyId: string, month: string) {
  const [preview, issuer, company, logo] = await Promise.all([
    getPlatformInvoicePreview(companyId, month),
    getPlatformInvoiceIssuer(),
    getCompany(companyId),
    getPlatformLogo(),
  ]);
  const draft = draftPlatformInvoice(
    preview,
    issuer,
    company,
    de.platformInvoices.board.previewDraftNumber,
    todayISO(),
  );
  return {
    bytes: buildPlatformInvoicePdf(draft, logo),
    fileName: `Rechnung_${company.name.replace(/[^\p{L}\p{N}]+/gu, "_")}_${month.slice(0, 7)}_Entwurf.pdf`,
  };
}

/** Zuletzt stornierte Rechnung einer Firma für den Monat (für den Hinweis „Neu nach Storno“). */
function lastCancelled(invoices: PlatformInvoice[] | undefined, companyId: string, month: string) {
  const key = month.slice(0, 7);
  return invoices?.find(
    (i) =>
      i.kind === "invoice" &&
      i.status === "cancelled" &&
      i.company_id === companyId &&
      i.period_month.slice(0, 7) === key,
  );
}

const GROUP_BADGE = "border-transparent font-semibold";

/**
 * Plattform-Admin: Karte „Ausstehend“. Zeigt je Monat nur Firmen ohne gültige Rechnung,
 * gruppiert in „Daten fehlen“ und „Bereit zum Erstellen“.
 */
export function PlatformInvoicePendingCard({
  monthInput,
  onMonthChange,
}: {
  monthInput: string;
  onMonthChange: (ym: string) => void;
}) {
  const L = t.platformInvoices;
  const B = L.board;
  const month = `${monthInput}-01`;
  const monthLabel = formatMonth(monthInput);
  const { data: rows, isLoading, isError } = usePlatformInvoiceOverview(month);
  const { data: invoices } = useAllPlatformInvoices();
  const { data: issuer, isLoading: issuerLoading } = usePlatformInvoiceIssuer();
  const issue = useIssuePlatformInvoice();
  const pdfPreview = usePdfPreview();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const monthOpen = monthInput >= todayISO().slice(0, 7);
  const issuerComplete = issuerLoading || isPlatformInvoiceIssuerComplete(issuer);

  const { missing, ready, billedCount, total } = useMemo(() => {
    const all = rows ?? [];
    const pending = all.filter((r) => !r.invoice_id);
    return {
      missing: pending.filter((r) => !r.pricing_configured),
      ready: pending.filter((r) => r.pricing_configured),
      billedCount: all.length - pending.length,
      total: all.reduce((sum, r) => sum + Number(r.invoice_id ? (r.invoice_total ?? 0) : r.preview_total), 0),
    };
  }, [rows]);
  const pendingCount = missing.length + ready.length;

  const createReason = monthOpen ? B.disabledMonthOpen : !issuerComplete ? B.disabledIssuer : null;
  const busy = busyId !== null || issue.isPending;

  function changeMonth(delta: number) {
    setNotice(null);
    setError(null);
    onMonthChange(shiftMonthInput(monthInput, delta));
  }

  function openPreview(row: PlatformInvoiceOverviewRow) {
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
      setError(`${row.company_name}: ${errorText(e)}`);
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
        firstError ??= `${row.company_name}: ${errorText(e)}`;
      }
    }
    setBusyId(null);
    if (firstError) {
      setError(fillTemplate(B.createdSome, { ok, count: ready.length, error: firstError }));
    } else {
      setNotice(fillTemplate(B.createdAll, { count: ok }));
    }
  }

  function renderRow(row: PlatformInvoiceOverviewRow, kind: "missing" | "ready") {
    const previous = lastCancelled(invoices, row.company_id, month);
    const previousTitle = previous
      ? fillTemplate(L.diffPrevious, {
          number: previous.number,
          total: formatEuro(previous.total),
          newTotal: formatEuro(Number(row.preview_total)),
          diff: `${Number(row.preview_total) - previous.total > 0 ? "+" : ""}${formatEuro(Number(row.preview_total) - previous.total)}`,
        })
      : undefined;
    return (
      <TableRow key={row.company_id} className="h-[46px]" data-testid="pending-row">
        <TableCell className="py-1.5 font-medium">
          {row.company_name}
          {row.studio_code && <span className="ml-2 text-xs font-normal text-muted-foreground">{row.studio_code}</span>}
        </TableCell>
        <TableCell className="py-1.5 text-center tabular-nums text-muted-foreground" title={B.colCountsTitle}>
          {row.studios} · {row.freelancers} · {row.employees}
        </TableCell>
        <TableCell className="py-1.5 text-right tabular-nums">{formatEuro(Number(row.preview_total))}</TableCell>
        <TableCell className="py-1.5">
          {kind === "missing" ? (
            <Badge variant="outline" className={cn(GROUP_BADGE, "bg-warning-bg text-warning")}>
              {B.hintNoPricing}
            </Badge>
          ) : previous ? (
            <Badge variant="outline" className={GROUP_BADGE} title={previousTitle}>
              {B.hintAfterCancel}
            </Badge>
          ) : null}
        </TableCell>
        <TableCell className="py-1.5">
          <div className="grid grid-cols-[6.75rem_7rem] justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => openPreview(row)}
              aria-label={fillTemplate(B.previewAria, { company: row.company_name })}
              title={fillTemplate(B.previewAria, { company: row.company_name })}
              data-testid="pending-preview"
            >
              <PdfFileIcon />
              <span>{B.preview}</span>
            </Button>
            {kind === "missing" ? (
              <Link
                href={`/companies/${row.company_id}`}
                className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
                aria-label={fillTemplate(B.pricingAria, { company: row.company_name })}
                title={fillTemplate(B.pricingAria, { company: row.company_name })}
              >
                <Tag aria-hidden="true" />
                <span>{B.pricing}</span>
              </Link>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="text-primary hover:text-primary"
                disabled={busy || !!createReason}
                disabledReason={createReason}
                onClick={() => onCreate(row)}
                aria-label={fillTemplate(B.createAria, { company: row.company_name })}
                data-testid="pending-create"
              >
                <Plus aria-hidden="true" />
                <span>{B.create}</span>
              </Button>
            )}
          </div>
        </TableCell>
      </TableRow>
    );
  }

  function groupHeader(label: string, badgeClass: string, action?: ReactNode) {
    return (
      <TableRow className="bg-muted/25 hover:bg-muted/25">
        <TableCell colSpan={5} className="py-1.5">
          <div className="flex items-center justify-between gap-3">
            <Badge variant="outline" className={cn(GROUP_BADGE, badgeClass)}>
              {label}
            </Badge>
            {action}
          </div>
        </TableCell>
      </TableRow>
    );
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6" data-testid="pending-card">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="font-heading text-lg font-bold">{B.pendingTitle}</h2>
        <div className="flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => changeMonth(-1)}
            aria-label={B.prevMonth}
            title={B.prevMonth}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span className="min-w-32 text-center text-sm font-semibold tabular-nums" aria-live="polite">
            {monthLabel}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => changeMonth(1)}
            aria-label={B.nextMonth}
            title={B.nextMonth}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        {rows && (
          <p className="text-sm text-muted-foreground tabular-nums sm:ml-auto" title={B.summaryTitle}>
            {fillTemplate(B.summary, { pending: pendingCount, billed: billedCount, total: formatEuro(total) })}
          </p>
        )}
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">{t.common.loading}</p>}
      {isError && <p className="text-sm text-destructive">{L.errors.generic}</p>}
      {notice && <p className="text-sm text-success">{notice}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}

      {rows && pendingCount === 0 && (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          {fillTemplate(B.pendingEmpty, { month: monthLabel })}
        </p>
      )}

      {rows && pendingCount > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{B.colCompany}</TableHead>
              <TableHead className="text-center" title={B.colCountsTitle}>
                {B.colCounts}
              </TableHead>
              <TableHead className="text-right">{B.colAmount}</TableHead>
              <TableHead>{B.colHint}</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">{B.colActions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {missing.length > 0 && (
              <Fragment>
                {groupHeader(fillTemplate(B.groupMissing, { count: missing.length }), "bg-warning-bg text-warning")}
                {missing.map((row) => renderRow(row, "missing"))}
              </Fragment>
            )}
            {ready.length > 0 && (
              <Fragment>
                {groupHeader(
                  fillTemplate(B.groupReady, { count: ready.length }),
                  "bg-primary/10 text-primary",
                  ready.length > 1 ? (
                    <Button
                      size="sm"
                      variant="link"
                      className="h-7 px-1 hover:no-underline hover:opacity-80"
                      disabled={busy || !!createReason}
                      disabledReason={createReason}
                      onClick={onCreateAll}
                      data-testid="pending-create-all"
                    >
                      <Plus aria-hidden="true" />
                      <span>{fillTemplate(B.createAll, { count: ready.length })}</span>
                    </Button>
                  ) : undefined,
                )}
                {ready.map((row) => renderRow(row, "ready"))}
              </Fragment>
            )}
          </TableBody>
        </Table>
      )}
      {pdfPreview.viewer}
    </section>
  );
}
