"use client";

import { useMemo, useState } from "react";
import type { MonthStatus } from "@/components/month-picker";
import { useCompanyContracts } from "@/hooks/useContracts";
import { useBillingMonthStates } from "@/hooks/useCreditNotes";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { billingStartMonth, getRecentMonths, monthOf, nextUnbilledMonth } from "@/lib/billingExport";
import type { BillingDocumentListItem, BillingPreviewRow } from "@/lib/creditNotes";

/**
 * Ist im Monat bei den Gutschriften noch etwas offen? Neu zu erstellen, Korrekturen, Personen ohne
 * Gutschrift (Vorschau) sowie Gutschriften in Prüfung, mit Korrekturwunsch oder freigegeben, aber
 * noch nicht bezahlt.
 */
export function isBillingMonthOpen(
  documents: BillingDocumentListItem[] | undefined,
  preview: BillingPreviewRow[] | undefined,
): boolean {
  const docOpen = (documents ?? []).some(
    (d) =>
      d.kind === "credit_note" &&
      (d.status === "open" ||
        d.status === "correction_requested" ||
        ((d.status === "approved" || d.status === "auto_approved") && !d.paid_at)),
  );
  const previewOpen = (preview ?? []).some(
    (r) => r.kind === "credit_note" && (r.skip_reasons.length > 0 || r.change === "new" || r.change === "changed"),
  );
  return docOpen || previewOpen;
}

/**
 * Ein Monat für die ganze Abrechnungsseite (Freelancer und Angestellte).
 *
 * Standard: der neueste abgeschlossene Monat, in dem bei den Gutschriften noch etwas offen ist;
 * ist nirgends etwas offen, wie bisher der nächste noch nicht abgerechnete Monat. Ein ausdrücklich
 * gewählter Monat (`requested`, z. B. aus der URL) hat Vorrang. Der Standard wird einmal
 * festgelegt und springt nach Aktionen (Erstellen, Freigeben) nicht mehr.
 *
 * `canPreview`: darf die Person die Abrechnungsvorschau lesen (Admins, Koordination mit Recht)?
 * `undefined` = noch unbekannt (Rechte laden), dann wartet der Standardmonat.
 */
export function useBillingMonth(
  company: ManagedCompany,
  options: { requested?: string | null; canPreview?: boolean; onPick?: (month: string) => void } = {},
) {
  const { requested = null, canPreview, onPick } = options;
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

  // Eine gebündelte Abfrage für die letzten bis zu 13 Monate (has_docs + is_open).
  const recentStates = useBillingMonthStates(
    startMonth !== undefined ? company.id : undefined,
    recentMonths,
    canPreview,
  );
  // Ältere Jahre im Monatswähler: eine gebündelte Abfrage, sobald ein früheres Jahr aufgeklappt wird.
  const olderStates = useBillingMonthStates(
    startMonth !== undefined ? company.id : undefined,
    shownMonths,
    canPreview,
  );

  const stateByMonth = useMemo(() => {
    const map = new Map<string, { has_docs: boolean; is_open: boolean }>();
    for (const row of recentStates.data ?? []) map.set(row.month, row);
    for (const row of olderStates.data ?? []) map.set(row.month, row);
    return map;
  }, [recentStates.data, olderStates.data]);

  const statesLoaded = canPreview !== undefined && startMonth !== undefined && !recentStates.isLoading;

  const lastBilled =
    recentMonths
      .filter((m) => m < currentMonth && stateByMonth.get(m)?.has_docs)
      .sort()
      .at(-1) ?? null;

  // Standardmonat einmal festlegen, sobald alles geladen ist.
  const [defaultMonth, setDefaultMonth] = useState<string | null>(null);
  const computedDefault = statesLoaded
    ? (recentMonths.filter((m) => m < currentMonth && stateByMonth.get(m)?.is_open).sort().at(-1) ??
        nextUnbilledMonth(lastBilled))
    : null;
  // Während des Renderns anpassen (React-Muster „State aus vorherigem Render“), kein Effect nötig.
  if (defaultMonth == null && computedDefault != null) setDefaultMonth(computedDefault);

  const [picked, setPicked] = useState<string | null>(null);
  const validRequested = requested && /^\d{4}-\d{2}-01$/.test(requested) && requested <= currentMonth ? requested : null;
  const month = picked ?? validRequested ?? defaultMonth ?? computedDefault ?? nextUnbilledMonth(lastBilled);

  // Gewählter Monat außerhalb der letzten 13 Monate (z. B. Deep-Link ?month=…): eigene 1-Monats-Abfrage.
  const outside = !recentMonths.includes(month) && !shownMonths.includes(month);
  const outsideMonths = useMemo(() => (outside ? [month] : []), [outside, month]);
  const outsideState = useBillingMonthStates(
    outside ? company.id : undefined,
    outsideMonths,
    canPreview,
  );

  const activeState = outside ? outsideState.data?.[0] : stateByMonth.get(month);
  const selectedOpen = activeState?.is_open ?? false;
  const selectedLoaded = outside
    ? !outsideState.isLoading
    : recentMonths.includes(month)
      ? !recentStates.isLoading
      : !olderStates.isLoading;

  const monthStatus = (m: string): MonthStatus =>
    stateByMonth.get(m)?.has_docs || (m === month && activeState?.has_docs)
      ? "billed"
      : m === currentMonth
        ? "current"
        : "open";

  function pick(m: string) {
    setPicked(m);
    onPick?.(m);
  }

  return {
    month,
    setMonth: pick,
    /** Standardmonat steht erst fest, wenn Status und Rechte geladen sind (oder ein Monat gewählt ist). */
    ready: picked != null || validRequested != null || defaultMonth != null || computedDefault != null,
    pickerProps: {
      value: month,
      min: startMonth,
      max: currentMonth,
      monthStatus,
      /** Punkt am Monat: orange = noch etwas offen, grün = fertig. */
      indicator: selectedLoaded ? (selectedOpen ? ("open" as const) : ("done" as const)) : null,
      onYearShown: (y: number) => setShownYears((ys) => (ys.includes(y) ? ys : [...ys, y])),
      onChange: pick,
    },
  };
}
