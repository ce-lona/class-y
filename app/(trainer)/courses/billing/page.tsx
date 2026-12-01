"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, FileSpreadsheet, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MobileHeaderActions } from "@/components/app-shell/mobile-header-actions";
import { BillingExportPanel } from "@/components/billing-export-panel";
import { MyBillingDocumentsPanel } from "@/components/my-billing-documents-panel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMyBillingCompanies } from "@/hooks/useBillingExport";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

type TrainerTab = "documents" | "export";

/** Umschalter für Trainer:innen: Gutschriften & Nachweise | Monats-Export. */
function TrainerBillingTabs({ value, onChange }: { value: TrainerTab; onChange: (tab: TrainerTab) => void }) {
  const tabs = [
    {
      key: "documents" as const,
      label: t.creditNotes.tabDocuments,
      Icon: Receipt,
    },
    {
      key: "export" as const,
      label: t.creditNotes.tabExport,
      Icon: FileSpreadsheet,
    },
  ];
  return (
    <div role="tablist" className="inline-flex flex-wrap rounded-xl border border-border bg-card p-1 max-md:hidden">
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

function TrainerBillingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab: TrainerTab = searchParams.get("tab") === "export" ? "export" : "documents";
  const { data: companies, isLoading } = useMyBillingCompanies();
  const [selected, setSelected] = useState<string | null>(null);

  if (isLoading) {
    return <p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>;
  }

  const list = companies ?? [];
  const company = list.find((c) => c.company_id === selected) ?? list[0];

  const switchTab = (next: TrainerTab) =>
    router.replace(next === "export" ? "/courses/billing?tab=export" : "/courses/billing", { scroll: false });
  // Handy: kein Tab, der Monats-Export liegt als Icon oben in der Kopfzeile.
  const mobileToggle = (
    <MobileHeaderActions>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => switchTab(tab === "export" ? "documents" : "export")}
        aria-label={tab === "export" ? t.creditNotes.tabDocuments : t.creditNotes.tabExport}
        title={tab === "export" ? t.creditNotes.tabDocuments : t.creditNotes.tabExport}
        className="text-muted-foreground"
        data-testid="billing-mobile-toggle"
      >
        {tab === "export" ? <Receipt className="size-[18px]" /> : <Download className="size-[18px]" />}
      </Button>
    </MobileHeaderActions>
  );

  const tabs = (
    <TrainerBillingTabs
      value={tab}
      onChange={(next) =>
        router.replace(next === "export" ? "/courses/billing?tab=export" : "/courses/billing", {
          scroll: false,
        })
      }
    />
  );

  if (tab === "documents") {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 max-md:hidden">
          <div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.billing.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t.creditNotes.subtitleTrainer}</p>
          </div>
          {tabs}
        </div>
        <MyBillingDocumentsPanel
          openPdfId={searchParams.get("pdf")}
          onPdfOpened={() => router.replace("/courses/billing", { scroll: false })}
        />
        {mobileToggle}
      </div>
    );
  }

  if (!company) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        {tabs}
        {mobileToggle}
        <div className="mx-auto flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-card p-8 text-center">
          <div className="flex size-11 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
            <Receipt className="size-5" />
          </div>
          <p className="text-sm text-muted-foreground">{t.billing.noCompanies}</p>
        </div>
      </div>
    );
  }

  const companySelect =
    list.length > 1 ? (
      <Select value={company.company_id} onValueChange={(v) => v && setSelected(v)}>
        <SelectTrigger aria-label={t.billing.companyLabel} className="min-w-44">
          <SelectValue>{(value: string) => list.find((c) => c.company_id === value)?.company_name ?? ""}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {list.map((c) => (
            <SelectItem key={c.company_id} value={c.company_id}>
              {c.company_name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : null;

  return (
    <BillingExportPanel
      key={company.company_id}
      scope="mine"
      companyId={company.company_id}
      companyName={company.company_name}
      extraControls={
        <>
          {mobileToggle}
          {tabs}
          {companySelect}
        </>
      }
    />
  );
}

export default function TrainerBillingPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>}>
      <TrainerBillingContent />
    </Suspense>
  );
}
