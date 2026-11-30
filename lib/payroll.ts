import { createClient } from "@/lib/supabase/client";

/**
 * Abrechnung → Lohnliste: nur Minijob und Festanstellung, je Person und Studio Kurse, Minuten,
 * Stunden (mit Rundung, falls eingeschaltet), Satz, Betrag. Dazu Zeilen für Provision und
 * Kurskoordination. Siehe get_payroll() in Migration 20261129160000_billing_blocks.sql.
 */

export type PayrollRowType = "courses" | "provision" | "coordination";

export interface PayrollRow {
  trainer_id: string;
  supplier_number: string | null;
  trainer_name: string;
  employment_type: "minijob" | "festangestellt";
  row_type: PayrollRowType;
  studio_id: string | null;
  studio_name: string | null;
  course_count: number;
  minutes: number;
  hours: number;
  rate_model: string | null;
  rate: number | null;
  amount: number | null;
}

export async function getPayroll(companyId: string, month: string): Promise<PayrollRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("get_payroll", {
    target_company_id: companyId,
    p_month: `${month.slice(0, 7)}-01`,
  });
  if (error) throw error;
  return ((data ?? []) as PayrollRow[]).map((r) => ({
    ...r,
    course_count: Number(r.course_count ?? 0),
    minutes: Number(r.minutes ?? 0),
    hours: Number(r.hours ?? 0),
    rate: r.rate == null ? null : Number(r.rate),
    amount: r.amount == null ? null : Number(r.amount),
  }));
}

const de2 = (n: number) =>
  new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(n);

/** CSV-Zeilen (Abrechnungsnummer, Name, Art, Studio, Kurse, Minuten, Stunden, Satz, Betrag). */
export function payrollCsvRows(
  rows: PayrollRow[],
  labels: {
    employmentType: (type: string) => string;
    studio: (row: PayrollRow) => string;
  },
): (string | number)[][] {
  return rows.map((r) => [
    r.supplier_number ?? "",
    r.trainer_name,
    labels.employmentType(r.employment_type),
    labels.studio(r),
    r.row_type === "coordination" ? "" : r.course_count,
    r.row_type === "courses" ? r.minutes : "",
    r.row_type === "coordination" ? "" : de2(r.hours),
    r.rate == null ? "" : de2(r.rate),
    r.amount == null ? "" : de2(r.amount),
  ]);
}
