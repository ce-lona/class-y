"use client";

import { useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import type { MonthStatus } from "@/components/month-picker";
import { useCompanyContracts } from "@/hooks/useContracts";
import { useBilledMonths } from "@/hooks/useCreditNotes";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { billingStartMonth, getRecentMonths, monthOf, nextUnbilledMonth } from "@/lib/billingExport";
import {
  getBillingDocuments,
  getBillingPreview,
  type BillingDocumentListItem,
  type BillingPreviewRow,
} from "@/lib/creditNotes";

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
 * Standard: der neueste abgeschlossene Monat, in dem bei den Gutschriften noch etwas offen ist
 * (isBillingMonthOpen); ist nirgends etwas offen, wie bisher der nächste noch nicht abgerechnete
 * Monat. Ein ausdrücklich gewählter Monat (`requested`, z. B. aus der URL) hat Vorrang. Der
 * Standard wird einmal festgelegt und springt nach Aktionen (Erstellen, Freigeben) nicht mehr.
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
  const billedRecent = useBilledMonths(company.id, recentMonths);
  const billedShown = useBilledMonths(company.id, shownMonths);

  // Offene Monate: Belege und Vorschau je Monat (gleiche Query-Keys wie die Seite, also geteilt und
  // nach Aktionen automatisch aktuell).
  const docQueries = useQueries({
    queries: recentMonths.map((m) => ({
      queryKey: ["billing-documents", company.id, m],
      queryFn: () => getBillingDocuments(company.id, m),
      enabled: !!company.id,
    })),
  });
  const previewQueries = useQueries({
    queries: recentMonths.map((m) => ({
      queryKey: ["billing-preview", company.id, m],
      queryFn: () => getBillingPreview({ companyId: company.id, month: m }),
      enabled: !!company.id && canPreview === true,
      retry: false,
    })),
  });
  const openByMonth = new Map<string, boolean>();
  recentMonths.forEach((m, i) => {
    openByMonth.set(m, isBillingMonthOpen(docQueries[i]?.data, canPreview ? previewQueries[i]?.data : undefined));
  });
  const statesLoaded =
    canPreview !== undefined &&
    startMonth !== undefined &&
    docQueries.every((q) => !q.isLoading) &&
    (!canPreview || previewQueries.every((q) => !q.isLoading));

  const lastBilled =
    Array.from(billedRecent.billed)
      .filter((m) => m < currentMonth)
      .sort()
      .at(-1) ?? null;

  // Standardmonat einmal festlegen, sobald alles geladen ist.
  const [defaultMonth, setDefaultMonth] = useState<string | null>(null);
  const computedDefault = statesLoaded && !billedRecent.isLoading
    ? (recentMonths.filter((m) => m < currentMonth && openByMonth.get(m)).sort().at(-1) ?? nextUnbilledMonth(lastBilled))
    : null;
  // Während des Renderns anpassen (React-Muster „State aus vorherigem Render“), kein Effect nötig.
  if (defaultMonth == null && computedDefault != null) setDefaultMonth(computedDefault);

  const [picked, setPicked] = useState<string | null>(null);
  const validRequested = requested && /^\d{4}-\d{2}-01$/.test(requested) && requested <= currentMonth ? requested : null;
  const month = picked ?? validRequested ?? defaultMonth ?? computedDefault ?? nextUnbilledMonth(lastBilled);

  // Nicht in den letzten 13 Monaten (ältere Jahre im Monatswähler): eigene Abfrage für den Punkt.
  const outside = !recentMonths.includes(month);
  const [monthDocs] = useQueries({
    queries: [
      {
        queryKey: ["billing-documents", company.id, month],
        queryFn: () => getBillingDocuments(company.id, month),
        enabled: !!company.id && outside,
      },
    ],
  });
  const [monthPreview] = useQueries({
    queries: [
      {
        queryKey: ["billing-preview", company.id, month],
        queryFn: () => getBillingPreview({ companyId: company.id, month }),
        enabled: !!company.id && outside && canPreview === true,
        retry: false,
      },
    ],
  });
  const hasDocs = outside
    ? (monthDocs.data ?? []).length > 0
    : (docQueries[recentMonths.indexOf(month)]?.data ?? []).length > 0;
  const selectedOpen = outside
    ? isBillingMonthOpen(monthDocs.data, canPreview ? monthPreview.data : undefined)
    : (openByMonth.get(month) ?? false);
  const selectedLoaded = outside
    ? !monthDocs.isLoading && (!canPreview || !monthPreview.isLoading)
    : !docQueries[recentMonths.indexOf(month)]?.isLoading &&
      (!canPreview || !previewQueries[recentMonths.indexOf(month)]?.isLoading);

  const monthStatus = (m: string): MonthStatus =>
    billedRecent.billed.has(m) || billedShown.billed.has(m) || (m === month && hasDocs)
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
