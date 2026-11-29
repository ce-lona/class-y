"use client";

import { Euro, FileSpreadsheet, FileText, Receipt, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

export type BillingTab = "documents" | "payment" | "payroll" | "export" | "invoices";

/**
 * Umschalter auf der Abrechnungsseite: Gutschriften & Nachweise | Überweisung | Lohnliste |
 * Monats-Export | class-y-Rechnungen. Überweisung, Lohnliste und class-y-Rechnungen nur für
 * Company-Admins und Buchhaltung.
 */
export function BillingTabs({
  value,
  onChange,
  showAdminTabs = false,
}: {
  value: BillingTab;
  onChange: (tab: BillingTab) => void;
  showAdminTabs?: boolean;
}) {
  const tabs = [
    { key: "documents" as const, label: t.creditNotes.tabDocuments, Icon: Receipt },
    ...(showAdminTabs
      ? [
          { key: "payment" as const, label: t.billingBlocks.tabs.payment, Icon: Euro },
          { key: "payroll" as const, label: t.billingBlocks.tabs.payroll, Icon: Users },
        ]
      : []),
    { key: "export" as const, label: t.creditNotes.tabExport, Icon: FileSpreadsheet },
    ...(showAdminTabs ? [{ key: "invoices" as const, label: t.platformInvoices.navCompany, Icon: FileText }] : []),
  ];
  return (
    <div role="tablist" className="inline-flex flex-wrap rounded-xl border border-border bg-card p-1">
      {tabs.map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors",
            value === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
