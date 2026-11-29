"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Lock,
  MessageSquareWarning,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { usePdfPreview } from "@/components/pdf-viewer";
import { buildPlatformInvoicePdfFile } from "@/components/platform-invoices/invoice-list";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useAllPlatformInvoices,
  useCancelPlatformInvoice,
  useCorrectionRequests,
  useIssuePlatformInvoice,
  usePlatformInvoiceOverview,
  usePlatformInvoicePreview,
  useReissuePlatformInvoice,
  useResolvePlatformInvoiceCorrection,
} from "@/hooks/usePlatformInvoices";
import { formatEuro, formatMonthDE } from "@/lib/billingExport";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { platformInvoiceLineLabel } from "@/lib/platformInvoicePdf";
import {
  monthFromInput,
  platformInvoiceErrorCode,
  type PlatformInvoiceCorrectionRequest,
  type PlatformInvoiceCounts,
  type PlatformInvoiceOverviewRow,
  type PlatformInvoicePreview,
} from "@/lib/platformInvoices";
import { MonthInput } from "@/components/ui/date-input";
import { t } from "@/i18n/de";

const L = t.platformInvoices;

function previousMonthInput(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function signedEuro(amount: number): string {
  return `${amount > 0 ? "+" : ""}${formatEuro(amount)}`;
}

function countsLabel(counts: PlatformInvoiceCounts | undefined): string {
  return fillTemplate(L.countsShort, {
    freelancers: counts?.freelancers ?? 0,
    employees: counts?.employees ?? 0,
  });
}

function sameCounts(a: PlatformInvoiceCounts | undefined, b: PlatformInvoiceCounts | undefined): boolean {
  return (a?.freelancers ?? 0) === (b?.freelancers ?? 0) && (a?.employees ?? 0) === (b?.employees ?? 0);
}

function errorText(e: unknown): string {
  const code = platformInvoiceErrorCode(e);
  return L.problems[code as keyof typeof L.problems] ?? L.errors[code as keyof typeof L.errors] ?? L.errors.generic;
}

function PreviewLines({ preview }: { preview: PlatformInvoicePreview }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {preview.lines.map((line) => (
          <tr key={line.key}>
            <td className="py-0.5 pr-4">{platformInvoiceLineLabel(line)}</td>
            <td className="py-0.5 pr-4 text-right tabular-nums text-muted-foreground">
              {line.quantity} × {formatEuro(Number(line.unit_price))}
            </td>
            <td className="py-0.5 text-right tabular-nums">{formatEuro(Number(line.amount))}</td>
          </tr>
        ))}
        <tr className="border-t border-border font-semibold">
          <td className="pt-1.5">{L.pdf.total}</td>
          <td />
          <td className="pt-1.5 text-right tabular-nums">{formatEuro(Number(preview.total))}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Offene Nachreichungs-Anfragen zu einer Rechnung: lesen, erledigen oder ablehnen. */
function OpenRequests({ requests, onError }: { requests: PlatformInvoiceCorrectionRequest[]; onError: (t: string) => void }) {
  const resolve = useResolvePlatformInvoiceCorrection();
  if (requests.length === 0) return null;

  async function onResolve(id: string, status: "done" | "declined") {
    let response: string | null = null;
    if (status === "declined") {
      const answer = window.prompt(L.requestDeclinePrompt, "");
      if (answer === null) return;
      response = answer;
    }
    try {
      await resolve.mutateAsync({ id, status, response });
    } catch (e) {
      onError(errorText(e));
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-warning/40 bg-warning-bg p-3" data-testid="invoice-correction-requests">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <MessageSquareWarning className="size-4 shrink-0" />
        {L.requestsTitle}
      </p>
      {requests.map((r) => (
        <div key={r.id} className="space-y-1.5">
          <p className="text-xs text-muted-foreground">
            {fillTemplate(L.requestFrom, { date: formatDateDE(r.created_at.slice(0, 10)) })}
          </p>
          <p className="whitespace-pre-wrap text-sm">{r.message}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={resolve.isPending} onClick={() => onResolve(r.id, "done")}>
              {L.requestDone}
            </Button>
            <Button size="sm" variant="ghost" disabled={resolve.isPending} onClick={() => onResolve(r.id, "declined")}>
              {L.requestDecline}
            </Button>
          </div>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{L.requestHint}</p>
    </div>
  );
}

function PreviewRow({ row, month, colSpan }: { row: PlatformInvoiceOverviewRow; month: string; colSpan: number }) {
  const { data: preview, isLoading, isError } = usePlatformInvoicePreview(row.company_id, month);
  const { data: invoices } = useAllPlatformInvoices();
  const { data: requests } = useCorrectionRequests(undefined);
  const issue = useIssuePlatformInvoice();
  const cancel = useCancelPlatformInvoice();
  const reissue = useReissuePlatformInvoice();
  const pdfPreview = usePdfPreview();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = issue.isPending || cancel.isPending || reissue.isPending;

  const existing = preview?.existing_invoice ?? null;
  const existingInvoice = existing ? invoices?.find((i) => i.id === existing.id) : undefined;
  const openRequests = existing ? (requests ?? []).filter((r) => r.invoice_id === existing.id && r.status === "open") : [];
  // „Schon ausgestellt“ ist kein Fehler, sondern der Ausgestellt-Zustand unten.
  const problems = (preview?.problems ?? []).filter((p) => p !== "already_issued");

  async function run(action: () => Promise<unknown>, success: string) {
    setNotice(null);
    setError(null);
    try {
      await action();
      setNotice(success);
    } catch (e) {
      setError(errorText(e));
    }
  }

  function onIssue() {
    if (!preview) return;
    const confirmed = window.confirm(
      fillTemplate(L.issueConfirm, {
        company: row.company_name,
        month: formatMonthDE(month.slice(0, 7)),
        total: formatEuro(Number(preview.total)),
      }),
    );
    if (confirmed) run(() => issue.mutateAsync({ companyId: row.company_id, month }), L.issued);
  }

  function onCancel() {
    if (!existing) return;
    if (window.confirm(fillTemplate(L.cancelConfirm, { number: existing.number }))) {
      run(() => cancel.mutateAsync(existing.id), L.cancelled);
    }
  }

  function onReissue() {
    if (!existing || !preview) return;
    const confirmed = window.confirm(
      fillTemplate(L.reissueConfirm, { number: existing.number, total: formatEuro(Number(preview.total)) }),
    );
    if (confirmed) run(() => reissue.mutateAsync(existing.id), L.reissued);
  }

  function onViewPdf() {
    if (!existingInvoice) return;
    pdfPreview.open(
      [
        {
          id: `platform-invoice:${existingInvoice.id}`,
          title: `${L.overviewInvoice} ${existingInvoice.number}`,
          subtitle: [row.company_name, formatMonthDE(month.slice(0, 7))].join(" · "),
          load: () => buildPlatformInvoicePdfFile(existingInvoice),
        },
      ],
      0,
    );
  }

  return (
    <TableRow className="bg-muted/20 hover:bg-muted/20">
      <TableCell colSpan={colSpan} className="p-4">
        {isLoading && <p className="text-sm text-muted-foreground">{t.common.loading}</p>}
        {isError && <p className="text-sm text-destructive">{L.errors.generic}</p>}
        {preview && existing && (
          <div className="max-w-2xl space-y-3" data-testid="invoice-issued-state">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="gap-1">
                <CheckCircle2 className="size-3.5" />
                {existing.status === "paid" ? L.statusPaid : L.issuedState}
              </Badge>
              <span className="text-sm font-medium tabular-nums">
                {fillTemplate(L.issuedMeta, {
                  number: existing.number,
                  date: formatDateDE(existing.issue_date),
                  total: formatEuro(existing.total),
                })}
              </span>
            </div>
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Lock className="mt-0.5 size-4 shrink-0" />
              <span>{L.issuedLocked}</span>
            </p>
            <div className="text-sm">
              {Number(preview.total) === existing.total && sameCounts(preview.counts, existing.counts) ? (
                <p className="text-muted-foreground">{L.diffSame}</p>
              ) : (
                <div className="space-y-0.5">
                  <p className="font-medium">
                    {fillTemplate(L.diffChanged, {
                      total: formatEuro(Number(preview.total)),
                      diff: signedEuro(Number(preview.total) - existing.total),
                    })}
                  </p>
                  {!sameCounts(preview.counts, existing.counts) && (
                    <p className="text-muted-foreground">
                      {fillTemplate(L.diffCounts, {
                        from: countsLabel(existing.counts),
                        to: countsLabel(preview.counts),
                      })}
                    </p>
                  )}
                </div>
              )}
            </div>
            <OpenRequests requests={openRequests} onError={setError} />
            {notice && <p className="text-sm text-success">{notice}</p>}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" disabled={!existingInvoice} onClick={onViewPdf}>
                <Eye className="size-4" />
                <span>{L.viewPdf}</span>
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>
                {L.cancel}
              </Button>
              <Button size="sm" variant="outline" disabled={busy || problems.length > 0} onClick={onReissue}>
                <RefreshCw className="size-4" />
                <span>{L.reissue}</span>
              </Button>
              <Link
                href={`/companies/${row.company_id}`}
                className="inline-flex items-center text-sm font-semibold text-primary hover:underline"
              >
                {L.pricingTitle}
              </Link>
            </div>
          </div>
        )}
        {preview && !existing && (
          <div className="max-w-2xl space-y-3">
            <PreviewLines preview={preview} />
            {preview.previous_invoice && (
              <p className="text-sm text-muted-foreground">
                {fillTemplate(L.diffPrevious, {
                  number: preview.previous_invoice.number,
                  total: formatEuro(preview.previous_invoice.total),
                  newTotal: formatEuro(Number(preview.total)),
                  diff: signedEuro(Number(preview.total) - preview.previous_invoice.total),
                })}
                {!sameCounts(preview.counts, preview.previous_invoice.counts) &&
                  ` ${fillTemplate(L.diffCounts, {
                    from: countsLabel(preview.previous_invoice.counts),
                    to: countsLabel(preview.counts),
                  })}`}
              </p>
            )}
            {problems.length > 0 && (
              <ul className="space-y-1">
                {problems.map((p) => (
                  <li key={p} className="flex items-start gap-2 text-sm text-destructive">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>{L.problems[p] ?? p}</span>
                  </li>
                ))}
              </ul>
            )}
            {notice && <p className="text-sm text-success">{notice}</p>}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={problems.length > 0 || busy} onClick={onIssue}>
                {L.issue}
              </Button>
              <Link
                href={`/companies/${row.company_id}`}
                className="inline-flex items-center text-sm font-semibold text-primary hover:underline"
              >
                {L.pricingTitle}
              </Link>
            </div>
          </div>
        )}
        {pdfPreview.viewer}
      </TableCell>
    </TableRow>
  );
}

/** Plattform-Admin: Monatsübersicht aller Companies mit Vorschau und Ausstellen. */
export function PlatformInvoiceOverviewPanel() {
  const [monthInput, setMonthInput] = useState(previousMonthInput);
  const month = monthFromInput(monthInput);
  const { data: rows, isLoading, isError } = usePlatformInvoiceOverview(month);
  const [open, setOpen] = useState<string | null>(null);
  const colSpan = 5;

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="invoice-month">{L.monthLabel}</Label>
          <MonthInput
            id="invoice-month"
            value={monthInput}
            onChange={(ym) => {
              setMonthInput(ym);
              setOpen(null);
            }}
            className="w-44"
          />
        </div>
      </div>
      {isLoading && <p className="text-sm text-muted-foreground">{t.common.loading}</p>}
      {isError && <p className="text-sm text-destructive">{L.errors.generic}</p>}
      {rows && month && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{L.overviewCompany}</TableHead>
              <TableHead className="text-right">{L.overviewCounts}</TableHead>
              <TableHead className="text-right">{L.overviewPreview}</TableHead>
              <TableHead>{L.overviewInvoice}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <Fragment key={row.company_id}>
                <TableRow>
                  <TableCell className="font-medium">
                    {row.company_name}
                    {row.studio_code && <span className="ml-2 text-xs text-muted-foreground">{row.studio_code}</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.studios} / {row.freelancers} / {row.employees}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatEuro(row.preview_total)}
                    {!row.pricing_configured && (
                      <span className="block text-xs text-muted-foreground">{L.overviewNoPricing}</span>
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {row.invoice_number ? `${row.invoice_number} · ${formatEuro(row.invoice_total ?? 0)}` : "–"}
                    {row.open_requests > 0 && (
                      <Badge variant="destructive" className="ml-2">
                        {L.overviewRequestBadge}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setOpen(open === row.company_id ? null : row.company_id)}
                      aria-expanded={open === row.company_id}
                    >
                      {open === row.company_id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      <span>{L.preview}</span>
                    </Button>
                  </TableCell>
                </TableRow>
                {open === row.company_id && <PreviewRow row={row} month={month} colSpan={colSpan} />}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
