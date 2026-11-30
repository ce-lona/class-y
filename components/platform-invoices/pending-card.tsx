"use client";

// Plattform-Rechnungen: Hilfen für die ausstehenden Rechnungen eines Monats (Monat verschieben,
// PDF-Entwurf, letzte Stornierung, Fehlertexte). Die Darstellung steht in platform-invoices-board.tsx.

import { getCompany } from "@/lib/companies";
import { getPlatformLogo } from "@/lib/companyLogo";
import { todayISO } from "@/lib/format";
import { buildPlatformInvoicePdf } from "@/lib/platformInvoicePdf";
import {
  draftPlatformInvoice,
  getPlatformInvoiceIssuer,
  getPlatformInvoicePreview,
  platformInvoiceErrorCode,
  type PlatformInvoice,
} from "@/lib/platformInvoices";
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

/** Fehlertext zu einer Plattform-Rechnung (Problem oder Fehlercode). */
export function invoiceErrorText(e: unknown): string {
  const L = t.platformInvoices;
  const code = platformInvoiceErrorCode(e);
  return L.problems[code as keyof typeof L.problems] ?? L.errors[code as keyof typeof L.errors] ?? L.errors.generic;
}

/** PDF-Entwurf aus der aktuellen Vorschau (Rechnungs-PDFs bleiben Deutsch). */
export async function buildDraftPdf(companyId: string, month: string) {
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
export function lastCancelled(invoices: PlatformInvoice[] | undefined, companyId: string, month: string) {
  const key = month.slice(0, 7);
  return invoices?.find(
    (i) =>
      i.kind === "invoice" &&
      i.status === "cancelled" &&
      i.company_id === companyId &&
      i.period_month.slice(0, 7) === key,
  );
}
