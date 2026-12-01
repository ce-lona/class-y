"use client";

import { useMemo } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, Download, FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BillingBlock, BillingRow, BlockEmpty } from "@/components/billing/billing-ui";
import { usePayroll } from "@/hooks/useBillingRules";
import { useCompanyContracts } from "@/hooks/useContracts";
import { useBillingDocuments } from "@/hooks/useCreditNotes";
import { usePaymentSettings } from "@/hooks/usePaymentSettings";
import { isBillingReadOnly } from "@/lib/billingAccess";
import { formatEuro } from "@/lib/billingExport";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate as fill } from "@/lib/format";
import { payrollCsvRows, type PayrollRow } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

const L = t.billingBlocks.payroll;
const Y = t.billingPage.payroll;
const B = t.billingPage;
const P = t.billingColumns.payroll;
const TYPES = ["minijob", "festangestellt"] as const;
type EmploymentType = (typeof TYPES)[number];

const hoursFmt = (n: number) => new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 2 }).format(n);

function typeLabel(type: string): string {
  return t.contracts.employmentTypes[type as keyof typeof t.contracts.employmentTypes] ?? type;
}

function studioLabel(r: PayrollRow): string {
  if (r.row_type === "provision") return L.provisionRow;
  if (r.row_type === "coordination") return fill(L.coordinationRow, { studio: r.studio_name ?? "" });
  return r.studio_name ?? "";
}

interface PayrollPerson {
  trainerId: string;
  name: string;
  type: EmploymentType;
  supplierNumber: string | null;
  studios: string[];
  courses: number;
  hours: number;
  rate: number | null;
  provision: number;
  total: number;
}

/** Zeilen je Person zusammengefasst (für Liste und Summen). */
function groupPeople(rows: PayrollRow[]): PayrollPerson[] {
  const map = new Map<string, PayrollPerson>();
  for (const r of rows) {
    const p =
      map.get(r.trainer_id) ??
      ({
        trainerId: r.trainer_id,
        name: r.trainer_name,
        type: r.employment_type,
        supplierNumber: r.supplier_number,
        studios: [],
        courses: 0,
        hours: 0,
        rate: null,
        provision: 0,
        total: 0,
      } satisfies PayrollPerson);
    if (r.row_type === "courses") {
      if (r.studio_name && !p.studios.includes(r.studio_name)) p.studios.push(r.studio_name);
      p.courses += r.course_count;
      p.hours += r.hours;
      p.rate = p.rate ?? r.rate;
    }
    if (r.row_type === "provision") p.provision += r.amount ?? 0;
    p.total += r.amount ?? 0;
    map.set(r.trainer_id, p);
  }
  return Array.from(map.values());
}

function usePayrollData(company: ManagedCompany, month: string) {
  const payroll = usePayroll(company.id, month);
  const rows = useMemo(() => payroll.data ?? [], [payroll.data]);
  const people = useMemo(() => groupPeople(rows), [rows]);
  return { payroll, rows, people };
}

function detailLine(p: PayrollPerson): string {
  const courses = p.courses === 1 ? B.coursesOne : fill(B.courses, { count: p.courses });
  return fill(Y.hoursRate, {
    courses,
    hours: hoursFmt(p.hours),
    rate: p.rate != null ? fill(Y.perHour, { rate: formatEuro(p.rate) }) : L.fixed,
  });
}

/**
 * Lohnliste im Stil der Überweisungs-Card: kleine Zeile „Lohnliste“, Summe groß, „N Personen ›“
 * (zeigt unter Angestellte mit Nachweisen alle Nachweise in der Mitte), Aufteilung Minijob /
 * Festanstellung als Balken mit Legende, Hinweise und die CSV-Downloads für das Lohnbüro.
 * Keine Personenliste (die steht in der Mitte bzw. ohne Nachweise in den Gruppen daneben).
 */
export function BillingPayrollCard({
  company,
  month,
  statements = false,
  onShowPeople,
}: {
  company: ManagedCompany;
  month: string;
  statements?: boolean;
  onShowPeople?: () => void;
}) {
  const { payroll, rows, people } = usePayrollData(company, month);
  const { data: rules } = usePaymentSettings(company.id);
  const documents = useBillingDocuments(statements ? company.id : undefined, month);
  const pendingStatements = (documents.data ?? []).filter(
    (d) => d.kind === "statement" && (d.status === "open" || d.status === "correction_requested"),
  ).length;
  const isAdmin = company.role === "company_admin";
  // Ungeklärte Beschäftigungsart: weder Lohnliste noch Gutschrift, bis die Firma sie festlegt.
  const { data: contracts } = useCompanyContracts(isAdmin ? company.id : undefined);
  const unresolvedNames = (contracts ?? [])
    .filter((c) => c.status === "active" && c.employment_type == null)
    .map((c) => c.trainer_name || c.trainer_email);
  const total = people.reduce((s, p) => s + p.total, 0);
  const types = TYPES.filter((type) => rows.some((r) => r.employment_type === type));
  const split = TYPES.map((type) => {
    const part = people.filter((p) => p.type === type);
    return { type, count: part.length, sum: part.reduce((s, p) => s + p.total, 0) };
  });
  const barTotal = total || 1;
  const TYPE_DOT: Record<EmploymentType, string> = { minijob: "bg-primary", festangestellt: "bg-tag-sage" };

  function download(type: EmploymentType | null) {
    const labels = { employmentType: typeLabel, studio: studioLabel };
    const part = type ? rows.filter((r) => r.employment_type === type) : rows;
    downloadCsv(
      fill(L.file, {
        month: month.slice(0, 7),
        suffix: type ? `-${type}` : "",
      }),
      [...L.csvHeader],
      payrollCsvRows(part, labels),
    );
  }

  const buttons: {
    label: string;
    type: EmploymentType | null;
    primary: boolean;
    testId?: string;
  }[] =
    types.length <= 1
      ? [
          {
            label: types[0] === "minijob" ? Y.csvMinijob : types[0] === "festangestellt" ? Y.csvFest : Y.csvOne,
            type: null,
            primary: true,
            testId: "download-payroll",
          },
        ]
      : [
          { label: Y.csvAll, type: null, primary: true, testId: "download-payroll" },
          { label: Y.csvMinijob, type: "minijob", primary: false },
          { label: Y.csvFest, type: "festangestellt", primary: false },
        ];

  const personsLabel =
    people.length === 0 ? P.noPersons : people.length === 1 ? P.personsOne : fill(P.persons, { count: people.length });

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="billing-payroll">
      {payroll.isLoading ? (
        <p className="px-4 py-3.5 text-sm text-muted-foreground">{t.common.loading}</p>
      ) : payroll.isError ? (
        <p className="px-4 py-3.5 text-sm text-destructive">{t.common.error}</p>
      ) : (
        <>
          <div className="px-4 pt-4 pb-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
              <FileSpreadsheet className="size-4" />
              {P.title}
            </div>
            <div
              className="mt-1 mb-0.5 font-heading text-[30px] font-extrabold tracking-tight tabular-nums"
              data-testid="payroll-total"
            >
              {formatEuro(total)}
            </div>
            <div className="mb-3 text-xs text-muted-foreground">
              {onShowPeople && people.length > 0 ? (
                <button
                  type="button"
                  title={P.showAll}
                  onClick={onShowPeople}
                  className="inline-flex items-center font-semibold text-primary hover:underline"
                  data-testid="payroll-count"
                >
                  {personsLabel}
                  <ChevronRight className="size-3.5" />
                </button>
              ) : (
                <span data-testid="payroll-count">{personsLabel}</span>
              )}
            </div>
            {people.length > 0 ? (
              <>
                <div className="mb-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted">
                  {split.map((x) =>
                    x.sum > 0 ? (
                      <i
                        key={x.type}
                        className={cn("block h-full", TYPE_DOT[x.type])}
                        style={{ width: `${(x.sum / barTotal) * 100}%` }}
                      />
                    ) : null,
                  )}
                </div>
                {split.map((x) => (
                  <div
                    key={x.type}
                    className="grid grid-cols-[auto_minmax(0,1fr)_auto_88px] items-center gap-2 py-0.5 text-xs"
                    data-testid={`payroll-legend-${x.type}`}
                  >
                    <span className={cn("size-2 rounded-full", TYPE_DOT[x.type])} />
                    <span>{typeLabel(x.type)}</span>
                    <span className="text-muted-foreground tabular-nums">{x.count}</span>
                    <b className="text-right font-semibold tabular-nums">{formatEuro(x.sum)}</b>
                  </div>
                ))}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">{Y.empty}</p>
            )}
            {pendingStatements > 0 && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-warning">
                <AlertTriangle className="mt-px size-3.5 shrink-0" />
                {pendingStatements === 1 ? Y.waitingOne : fill(Y.waiting, { count: pendingStatements })}
              </p>
            )}
            {unresolvedNames.length > 0 && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-warning" data-testid="payroll-unresolved">
                <AlertTriangle className="mt-px size-3.5 shrink-0" />
                {fill(t.employmentType.payrollHint, {
                  names: unresolvedNames.join(", "),
                })}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2 border-t border-border px-4 pt-3 pb-3.5">
            <div className={cn("grid w-full gap-2", buttons.length > 1 && "grid-cols-2")}>
              {buttons.map((b) => (
                <Button
                  key={b.label}
                  size="sm"
                  variant={b.primary ? "default" : "outline"}
                  className={cn("gap-1.5", b.primary && buttons.length > 1 && "col-span-2")}
                  disabled={rows.length === 0}
                  disabledReason={t.hints.payrollEmpty}
                  onClick={() => download(b.type)}
                  data-testid={b.testId}
                >
                  <Download className="size-4" />
                  {b.label}
                </Button>
              ))}
            </div>
            <p className="text-[11.5px] text-muted-foreground">
              {Y.info} {rules?.round_45 ? L.roundingOn : L.roundingOff}{" "}
              {!isBillingReadOnly(company.role) && (
                <Link href="/settings?section=billing" className="font-semibold text-primary hover:underline">
                  {L.change}
                </Link>
              )}
            </p>
          </div>
        </>
      )}
    </section>
  );
}

/** Angestellte ohne Tätigkeitsnachweise: Lohnliste je Beschäftigungsart als kompakte Zeilen. */
export function BillingPayrollGroups({ company, month }: { company: ManagedCompany; month: string }) {
  const { payroll, people } = usePayrollData(company, month);
  if (payroll.isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  if (payroll.isError) return <p className="text-sm text-destructive">{t.common.error}</p>;
  return (
    <>
      {TYPES.map((type) => {
        const part = people.filter((p) => p.type === type);
        return (
          <div key={type}>
            <BillingBlock icon={<FileText />} title={typeLabel(type)} count={part.length} testId={`payroll-${type}`}>
              {part.length === 0 ? (
                <BlockEmpty>{Y.empty}</BlockEmpty>
              ) : (
                <>
                  {part.map((p) => (
                    <BillingRow
                      key={p.trainerId}
                      testId="payroll-row"
                      name={p.name}
                      sub={
                        <>
                          <span className="block">
                            {[p.supplierNumber, p.studios.join(", ")].filter(Boolean).join(" · ")}
                          </span>
                          <span className="block">{detailLine(p)}</span>
                        </>
                      }
                      amount={
                        <>
                          <span>{formatEuro(p.total)}</span>
                          {p.provision > 0 && (
                            <span className="text-xs font-normal text-muted-foreground">
                              {fill(Y.inclProvision, {
                                amount: formatEuro(p.provision),
                              })}
                            </span>
                          )}
                        </>
                      }
                    />
                  ))}
                  <BillingRow name={Y.subtotal} amount={formatEuro(part.reduce((s, p) => s + p.total, 0))} />
                </>
              )}
            </BillingBlock>
          </div>
        );
      })}
    </>
  );
}
