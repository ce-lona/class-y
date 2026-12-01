"use client";

import { useState } from "react";
import { Download, FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useExportCompanyData } from "@/hooks/useGdpr";
import { slugify } from "@/lib/gdpr";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Einstellungen › Firma: Datenexport der ganzen Firma (DSGVO). Datenauskunft und Konto löschen
 * je Person liegen im Personen-Panel unter Personal.
 */
export function CompanyExportCard({
  companyId,
  companyName,
  stacked = false,
}: {
  companyId: string;
  companyName: string;
  /** Schmale Spalte: Knöpfe unter dem Text statt rechts daneben. */
  stacked?: boolean;
}) {
  const exportCompany = useExportCompanyData();
  const [error, setError] = useState<string | null>(null);

  async function run(format: "json" | "csv") {
    setError(null);
    try {
      await exportCompany.mutateAsync({ companyId, fileName: `datenexport-${slugify(companyName)}`, format });
    } catch (e) {
      console.error(e);
      setError(t.privacy.exportError);
    }
  }

  return (
    <section
      id="company-export"
      className={cn(
        "flex scroll-mt-6 flex-col gap-3 rounded-xl border border-border bg-card p-5",
        !stacked && "sm:flex-row sm:items-center sm:justify-between",
      )}
    >
      <div className="flex items-start gap-2.5">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <FileDown className="size-4" />
        </div>
        <div>
          <h2 className="font-heading text-base font-bold">{t.privacy.companyExportTitle}</h2>
          <p className="text-sm text-muted-foreground">{t.privacy.companyExportHint}</p>
          {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
        </div>
      </div>
      <div className={cn("flex shrink-0 items-center gap-1.5", stacked && "pl-[42px]")}>
        {(["json", "csv"] as const).map((format) => (
          <Button
            key={format}
            type="button"
            variant="outline"
            size="sm"
            disabled={exportCompany.isPending}
            onClick={() => run(format)}
            aria-label={`${t.privacy.companyExportTitle} ${format.toUpperCase()}`}
          >
            <Download className="size-3.5" />
            <span>{format === "json" ? t.privacy.exportJson : t.privacy.exportCsv}</span>
          </Button>
        ))}
      </div>
    </section>
  );
}
