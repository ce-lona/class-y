"use client";

import Link from "next/link";
import { Info } from "lucide-react";
import { formatMonth } from "@/lib/billingExport";
import { fillTemplate } from "@/lib/format";
import type { PlatformInvoice } from "@/lib/platformInvoices";
import { t } from "@/i18n";

const L = t.platformInvoices;

/**
 * Hinweis für die Company: Der Monat ist von class-y abgerechnet, bleibt aber bearbeitbar.
 * Nachträglich aktive Personen kommen als Nachberechnung auf die nächste Rechnung
 * (Migration 20261207210000; die frühere Sperre aus 20261130160000 ist entfallen).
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
      className="flex items-start gap-2.5 rounded-xl border border-info/30 bg-info-bg px-4 py-3 text-sm"
      data-testid="invoiced-month-notice"
    >
      <Info className="mt-0.5 size-4 shrink-0 text-info" />
      <div className="space-y-1">
        <p className="font-semibold">{L.lockTitle}</p>
        <p className="text-muted-foreground">
          {invoice
            ? fillTemplate(L.lockBody, {
                month: formatMonth(invoice.period_month.slice(0, 7)),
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
