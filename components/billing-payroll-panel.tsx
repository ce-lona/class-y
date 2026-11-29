"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { usePayroll } from "@/hooks/useBillingRules";
import { useCompanyContracts } from "@/hooks/useContracts";
import { usePaymentSettings } from "@/hooks/usePaymentSettings";
import { isBillingReadOnly } from "@/lib/billingAccess";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { formatEuro, formatMonth, getDefaultBillingMonth, getRecentMonths } from "@/lib/billingExport";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate as fill } from "@/lib/format";
import { payrollCsvRows, type PayrollRow } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

const L = t.billingBlocks.payroll;
const TYPES = ["minijob", "festangestellt"] as const;

const de2 = (n: number) =>
  new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

function typeLabel(type: string): string {
  return t.contracts.employmentTypes[type as keyof typeof t.contracts.employmentTypes] ?? type;
}

function studioLabel(r: PayrollRow): string {
  if (r.row_type === "provision") return L.provisionRow;
  if (r.row_type === "coordination") return fill(L.coordinationRow, { studio: r.studio_name ?? "" });
  return r.studio_name ?? "";
}

/** Abrechnung › Lohnliste (nur Company-Admins). */
export function BillingPayrollPanel({ company }: { company: ManagedCompany }) {
  const months = useMemo(() => getRecentMonths(13), []);
  const [month, setMonth] = useState<string>(() => getDefaultBillingMonth());
  const [files, setFiles] = useState<"one" | "per_type">("one");
  const payroll = usePayroll(company.id, month);
  const { data: rules } = usePaymentSettings(company.id);
  const rows = useMemo(() => payroll.data ?? [], [payroll.data]);
  // Ungeklärte Beschäftigungsart: weder Lohnliste noch Gutschrift, bis die Firma sie festlegt.
  const { data: contracts } = useCompanyContracts(company.id);
  const unresolvedNames = (contracts ?? [])
    .filter((c) => c.status === "active" && c.employment_type == null)
    .map((c) => c.trainer_name || c.trainer_email);

  function onDownload() {
    const labels = { employmentType: typeLabel, studio: studioLabel };
    const m = month.slice(0, 7);
    if (files === "one") {
      downloadCsv(fill(L.file, { month: m, suffix: "" }), [...L.csvHeader], payrollCsvRows(rows, labels));
      return;
    }
    for (const type of TYPES) {
      const part = rows.filter((r) => r.employment_type === type);
      if (part.length === 0) continue;
      downloadCsv(fill(L.file, { month: m, suffix: `-${type}` }), [...L.csvHeader], payrollCsvRows(part, labels));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Select value={month} onValueChange={(v) => v && setMonth(v)}>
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
          <div role="radiogroup" className="inline-flex rounded-lg border border-border bg-card p-1">
            {(["one", "per_type"] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={files === f}
                onClick={() => setFiles(f)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-semibold",
                  files === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f === "one" ? L.oneFile : L.perType}
              </button>
            ))}
          </div>
        </div>
        <Button className="gap-1.5" disabled={rows.length === 0} disabledReason={t.hints.payrollEmpty} onClick={onDownload} data-testid="download-payroll">
          <Download className="size-4" />
          {L.download}
        </Button>
      </div>

      {unresolvedNames.length > 0 && (
        <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning" data-testid="payroll-unresolved">
          {fill(t.employmentType.payrollHint, { names: unresolvedNames.join(", ") })}
        </p>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-5">
          {payroll.isLoading ? (
            <p className="text-sm text-muted-foreground">{t.common.loading}</p>
          ) : payroll.isError ? (
            <p className="text-sm text-destructive">{t.common.error}</p>
          ) : rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">
              {L.empty}
            </p>
          ) : (
            TYPES.map((type) => {
              const part = rows.filter((r) => r.employment_type === type);
              if (part.length === 0) return null;
              const persons = new Set(part.map((r) => r.trainer_id)).size;
              return (
                <section key={type} className="space-y-2">
                  <h3 className="font-heading text-base font-bold">
                    {typeLabel(type)}{" "}
                    <span className="text-sm font-semibold text-muted-foreground">
                      {persons === 1 ? L.personsOne : fill(L.persons, { count: persons })}
                    </span>
                  </h3>
                  <div className="overflow-x-auto rounded-xl border border-border bg-card">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="px-3.5">{L.colPersonnel}</TableHead>
                          <TableHead className="px-3">{L.colPerson}</TableHead>
                          <TableHead className="px-3">{L.colStudio}</TableHead>
                          <TableHead className="px-3 text-right">{L.colCourses}</TableHead>
                          <TableHead className="px-3 text-right">{L.colMinutes}</TableHead>
                          <TableHead className="px-3 text-right">{L.colHours}</TableHead>
                          <TableHead className="px-3 text-right">{L.colRate}</TableHead>
                          <TableHead className="px-3.5 text-right">{L.colAmount}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {part.map((r) => (
                          <TableRow key={`${r.trainer_id}-${r.row_type}-${r.studio_id ?? ""}`} data-testid="payroll-row">
                            <TableCell className="px-3.5 text-sm text-muted-foreground">
                              {r.personnel_number ?? "–"}
                            </TableCell>
                            <TableCell className="px-3 font-semibold">{r.trainer_name}</TableCell>
                            <TableCell className="px-3">
                              {r.row_type === "courses" ? (
                                r.studio_name
                              ) : (
                                <Badge className="bg-primary-50 text-primary dark:bg-primary-900/40">
                                  {studioLabel(r)}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              {r.row_type === "coordination" ? "—" : r.course_count}
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              {r.row_type === "courses" ? r.minutes : "—"}
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              {r.row_type === "coordination" ? "—" : de2(r.hours)}
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              {r.rate != null ? (
                                formatEuro(r.rate)
                              ) : (
                                <span className="text-muted-foreground">
                                  {r.row_type === "coordination" ? L.flat : L.fixed}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="px-3.5 text-right font-semibold tabular-nums">
                              {r.amount != null ? formatEuro(r.amount) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      <TableFooter>
                        <TableRow>
                          <TableCell colSpan={5} className="px-3.5 font-semibold">
                            {fill(L.sumType, { type: typeLabel(type) })}
                          </TableCell>
                          <TableCell className="px-3 text-right font-semibold tabular-nums">
                            {de2(part.filter((r) => r.row_type === "courses").reduce((acc, r) => acc + r.hours, 0))}
                          </TableCell>
                          <TableCell />
                          <TableCell className="px-3.5 text-right font-bold tabular-nums">
                            {formatEuro(part.reduce((acc, r) => acc + (r.amount ?? 0), 0))}
                          </TableCell>
                        </TableRow>
                      </TableFooter>
                    </Table>
                  </div>
                </section>
              );
            })
          )}
        </div>

        <section className="space-y-2 rounded-xl border border-border bg-card p-5 text-sm">
          <h2 className="font-heading text-base font-bold">{L.infoTitle}</h2>
          <p>{L.info}</p>
          <p>
            {rules?.round_45 ? L.roundingOn : L.roundingOff}{" "}
            {!isBillingReadOnly(company.role) && (
              <Link href="/settings?section=billing" className="font-semibold text-primary hover:underline">
                {L.change}
              </Link>
            )}
          </p>
          <p className="text-muted-foreground">{L.infoFixed}</p>
        </section>
      </div>
    </div>
  );
}
