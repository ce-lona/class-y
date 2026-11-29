"use client";

import { useMemo } from "react";
import Link from "next/link";
import { AlertTriangle, Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BillingBlock, BillingRow, BlockEmpty, MiniLine, Stats } from "@/components/billing/billing-ui";
import { usePayroll } from "@/hooks/useBillingRules";
import { useCompanyContracts } from "@/hooks/useContracts";
import { useBillingDocuments } from "@/hooks/useCreditNotes";
import { usePaymentSettings } from "@/hooks/usePaymentSettings";
import { isBillingReadOnly } from "@/lib/billingAccess";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate as fill } from "@/lib/format";
import { payrollCsvRows, type PayrollRow } from "@/lib/payroll";
import { intlLocale, t } from "@/i18n";

const L = t.billingBlocks.payroll;
const Y = t.billingPage.payroll;
const B = t.billingPage;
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
  personnelNumber: string | null;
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
        personnelNumber: r.personnel_number,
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
 * Rechte Spalte unter Angestellte: Kennzahlen, Liste je Person (optional), Hinweise und die
 * CSV-Downloads für das Lohnbüro (je Beschäftigungsart und alle, untereinander in voller Breite).
 */
export function BillingPayrollCard({
  company,
  month,
  showList = true,
  statements = false,
}: {
  company: ManagedCompany;
  month: string;
  showList?: boolean;
  statements?: boolean;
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
          { label: Y.csvMinijob, type: "minijob", primary: false },
          { label: Y.csvFest, type: "festangestellt", primary: false },
          {
            label: Y.csvAll,
            type: null,
            primary: true,
            testId: "download-payroll",
          },
        ];

  return (
    <BillingBlock icon={<Download />} title={Y.title} hint={formatMonth(month)} testId="billing-payroll">
      <div className="flex flex-col gap-3 px-4 py-3.5 text-sm">
        {payroll.isLoading ? (
          <p className="text-muted-foreground">{t.common.loading}</p>
        ) : payroll.isError ? (
          <p className="text-destructive">{t.common.error}</p>
        ) : (
          <>
            <Stats
              items={[
                { label: Y.persons, value: people.length },
                {
                  label: Y.sum,
                  value: formatEuro(total),
                  testId: "payroll-total",
                },
              ]}
            />
            {showList && people.length > 0 && (
              <div>
                {people.map((p) => (
                  <MiniLine
                    key={p.trainerId}
                    testId="payroll-row"
                    label={
                      <>
                        {p.name} <span className="text-muted-foreground">· {typeLabel(p.type)}</span>
                      </>
                    }
                    value={formatEuro(p.total)}
                  />
                ))}
              </div>
            )}
            {people.length === 0 && <p className="text-xs text-muted-foreground">{Y.empty}</p>}
            {pendingStatements > 0 && (
              <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {pendingStatements === 1 ? Y.waitingOne : fill(Y.waiting, { count: pendingStatements })}
              </p>
            )}
            {unresolvedNames.length > 0 && (
              <p className="rounded-lg bg-warning-bg px-3 py-2 text-xs text-warning" data-testid="payroll-unresolved">
                {fill(t.employmentType.payrollHint, {
                  names: unresolvedNames.join(", "),
                })}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {Y.info} {rules?.round_45 ? L.roundingOn : L.roundingOff}{" "}
              {!isBillingReadOnly(company.role) && (
                <Link href="/settings?section=billing" className="font-semibold text-primary hover:underline">
                  {L.change}
                </Link>
              )}
            </p>
            <div className="grid gap-1.5">
              {buttons.map((b) => (
                <Button
                  key={b.label}
                  size="sm"
                  variant={b.primary ? "default" : "outline"}
                  className="w-full justify-center gap-1.5"
                  disabled={rows.length === 0}
                  disabledReason={t.hints.payrollEmpty}
                  onClick={() => download(b.type)}
                  data-testid={b.testId}
                >
                  <Download className="size-3.5" />
                  {b.label}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </BillingBlock>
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
                            {[p.personnelNumber, p.studios.join(", ")].filter(Boolean).join(" · ")}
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
