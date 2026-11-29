"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useIssuePlatformInvoice,
  usePlatformInvoiceOverview,
  usePlatformInvoicePreview,
} from "@/hooks/usePlatformInvoices";
import { formatEuro, formatMonthDE } from "@/lib/billingExport";
import { fillTemplate } from "@/lib/format";
import { platformInvoiceLineLabel } from "@/lib/platformInvoicePdf";
import {
  monthFromInput,
  platformInvoiceErrorCode,
  type PlatformInvoiceOverviewRow,
} from "@/lib/platformInvoices";
import { t } from "@/i18n/de";

const L = t.platformInvoices;

function previousMonthInput(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function PreviewRow({ row, month, colSpan }: { row: PlatformInvoiceOverviewRow; month: string; colSpan: number }) {
  const { data: preview, isLoading, isError } = usePlatformInvoicePreview(row.company_id, month);
  const issue = useIssuePlatformInvoice();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function onIssue() {
    if (!preview) return;
    const confirmed = window.confirm(
      fillTemplate(L.issueConfirm, {
        company: row.company_name,
        month: formatMonthDE(month.slice(0, 7)),
        total: formatEuro(Number(preview.total)),
      }),
    );
    if (!confirmed) return;
    setMessage(null);
    try {
      await issue.mutateAsync({ companyId: row.company_id, month });
      setMessage({ ok: true, text: L.issued });
    } catch (e) {
      const code = platformInvoiceErrorCode(e);
      const text =
        L.problems[code as keyof typeof L.problems] ?? L.errors[code as keyof typeof L.errors] ?? L.errors.generic;
      setMessage({ ok: false, text });
    }
  }

  return (
    <TableRow className="bg-muted/20 hover:bg-muted/20">
      <TableCell colSpan={colSpan} className="p-4">
        {isLoading && <p className="text-sm text-muted-foreground">{t.common.loading}</p>}
        {isError && <p className="text-sm text-destructive">{L.errors.generic}</p>}
        {preview && (
          <div className="max-w-2xl space-y-3">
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
            {preview.problems.length > 0 && (
              <ul className="space-y-1">
                {preview.problems.map((p) => (
                  <li key={p} className="flex items-start gap-2 text-sm text-destructive">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>{L.problems[p] ?? p}</span>
                  </li>
                ))}
              </ul>
            )}
            {message && (
              <p className={message.ok ? "text-sm text-success" : "text-sm text-destructive"}>{message.text}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={preview.problems.length > 0 || issue.isPending} onClick={onIssue}>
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
          <Input
            id="invoice-month"
            type="month"
            value={monthInput}
            onChange={(e) => {
              setMonthInput(e.target.value);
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
