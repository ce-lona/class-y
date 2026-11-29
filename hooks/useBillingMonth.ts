"use client";

import { useMemo, useState } from "react";
import type { MonthStatus } from "@/components/month-picker";
import { useCompanyContracts } from "@/hooks/useContracts";
import { useBilledMonths, useBillingDocuments } from "@/hooks/useCreditNotes";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { billingStartMonth, getRecentMonths, monthOf, nextUnbilledMonth } from "@/lib/billingExport";

/**
 * Ein Monat für die ganze Abrechnungsseite (Freelancer und Angestellte). Standard: nächster noch
 * nicht abgerechneter Monat, ohne Abrechnung bisher der laufende. Liefert die Props für den
 * MonthPicker (frühester Monat, Status „abgerechnet“ je Kachel).
 */
export function useBillingMonth(company: ManagedCompany) {
  const isAdmin = company.role === "company_admin";
  const currentMonth = monthOf(new Date());
  // Frühester Monat: frühester Vertragsbeginn (nur Company-Admins sehen Verträge) bzw. Erstellung der
  // Firma, höchstens 24 Monate zurück. Solange die Verträge laden, ist nichts gesperrt.
  const contracts = useCompanyContracts(isAdmin ? company.id : undefined);
  const startMonth =
    isAdmin && contracts.isLoading
      ? undefined
      : billingStartMonth([company.created_at, ...(contracts.data ?? []).map((c) => c.valid_from)]);
  const recentMonths = useMemo(() => getRecentMonths(13).filter((m) => !startMonth || m >= startMonth), [startMonth]);
  const [shownYears, setShownYears] = useState<number[]>([]);
  const shownMonths = useMemo(
    () =>
      shownYears
        .flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}-01`))
        .filter((m) => m <= currentMonth && !recentMonths.includes(m) && (!startMonth || m >= startMonth)),
    [shownYears, currentMonth, recentMonths, startMonth],
  );
  const billedRecent = useBilledMonths(company.id, recentMonths);
  const billedShown = useBilledMonths(company.id, shownMonths);
  const [picked, setPicked] = useState<string | null>(null);
  const lastBilled =
    Array.from(billedRecent.billed)
      .filter((m) => m < currentMonth)
      .sort()
      .at(-1) ?? null;
  const month = picked ?? nextUnbilledMonth(lastBilled);
  const documents = useBillingDocuments(company.id, month);
  const hasDocs = (documents.data ?? []).length > 0;

  const monthStatus = (m: string): MonthStatus =>
    billedRecent.billed.has(m) || billedShown.billed.has(m) || (m === month && hasDocs)
      ? "billed"
      : m === currentMonth
        ? "current"
        : "open";

  return {
    month,
    setMonth: setPicked,
    /** Standardmonat steht erst fest, wenn die abgerechneten Monate geladen sind. */
    ready: picked != null || !billedRecent.isLoading,
    pickerProps: {
      value: month,
      min: startMonth,
      max: currentMonth,
      monthStatus,
      onYearShown: (y: number) => setShownYears((ys) => (ys.includes(y) ? ys : [...ys, y])),
      onChange: (m: string) => setPicked(m),
    },
  };
}
