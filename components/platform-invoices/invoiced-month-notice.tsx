"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { formatMonthDE } from "@/lib/billingExport";
import { fillTemplate } from "@/lib/format";
import type { PlatformInvoice } from "@/lib/platformInvoices";
import { t } from "@/i18n/de";

const L = t.platformInvoices;

/**
 * Hinweis für die Company: Der Monat ist von class-y abgerechnet, Änderungen an der
 * Rechnungsgrundlage (aktive Personen) sind gesperrt. Durchgesetzt wird das in der Datenbank
 * (Migration 20261130160000), dieser Hinweis erklärt es nur.
 */
export function InvoicedMonthNotice({
  invoice,
  general = false,
  showLink = false,
}: {
  invoice?: PlatformInvoice | null;
  general?: boolean;
  showLink?: boolean;
}) {
  if (!general && !invoice) return null;
  return (
    <div
      className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-bg px-4 py-3 text-sm"
      data-testid="invoiced-month-notice"
    >
      <Lock className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="space-y-1">
        <p className="font-semibold">{L.lockTitle}</p>
        <p className="text-muted-foreground">
          {invoice
            ? fillTemplate(L.lockBody, {
                month: formatMonthDE(invoice.period_month.slice(0, 7)),
                number: invoice.number,
              })
            : L.lockBodyGeneral}
        </p>
        {showLink && (
          <Link href="/invoices" className="inline-block font-semibold text-primary hover:underline">
            {L.lockLink}
          </Link>
        )}
      </div>
    </div>
  );
}
