"use client";

import { cn } from "@/lib/utils";
import { t } from "@/i18n";

export type BillingTab = "freelancer" | "employees" | "invoices";

/**
 * Umschalter auf der Abrechnungsseite: Freelancer | Angestellte | Nutzungsgebühren. Die Zahl am Tab
 * zeigt, wie viele Belege zu erstellen sind. Nutzungsgebühren nur für Company-Admins und Buchhaltung.
 */
export function BillingTabs({
  value,
  onChange,
  showInvoices = false,
  counts = {},
}: {
  value: BillingTab;
  onChange: (tab: BillingTab) => void;
  showInvoices?: boolean;
  counts?: Partial<Record<BillingTab, number>>;
}) {
  const tabs: { key: BillingTab; label: string }[] = [
    { key: "freelancer", label: t.billingPage.tabs.freelancer },
    { key: "employees", label: t.billingPage.tabs.employees },
    ...(showInvoices ? [{ key: "invoices" as const, label: t.billingPage.tabs.usage }] : []),
  ];
  return (
    <div role="tablist" className="inline-flex flex-wrap gap-0.5 rounded-xl border border-border bg-muted p-1">
      {tabs.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors",
            value === key
              ? "bg-card text-foreground shadow-sm ring-1 ring-border"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span>{label}</span>
          {!!counts[key] && (
            <span className="rounded-full bg-warning-bg px-1.5 text-[11px] text-warning tabular-nums">
              {counts[key]}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
