"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuditLog } from "@/hooks/useAuditLog";
import type { AuditArea } from "@/lib/auditLog";
import { downloadCsv } from "@/lib/csv";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

const AREAS: AuditArea[] = ["contract", "plan", "course_type", "permissions", "team", "billing", "studio", "platform"];

function formatStamp(iso: string) {
  return new Date(iso).toLocaleString(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Einstellungen › Verlauf: Änderungen der Company mit Filter nach Bereich und CSV-Export. */
export function AuditLogSection({ companyId, companyName }: { companyId: string; companyName: string }) {
  const { data, isLoading, isError } = useAuditLog(companyId);
  const [area, setArea] = useState<AuditArea | "all">("all");
  const entries = data ?? [];
  const rows = area === "all" ? entries : entries.filter((e) => e.area === area);
  const usedAreas = AREAS.filter((a) => entries.some((e) => e.area === a));

  return (
    <div className="space-y-3" data-testid="audit-log">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-lg font-bold">{t.auditLog.title}</h2>
        <Button
          size="sm"
          variant="outline"
          disabled={rows.length === 0}
          disabledReason={t.hints.auditEmpty}
          onClick={() =>
            downloadCsv(
              `verlauf-${companyName}`,
              [t.auditLog.colTime, t.auditLog.colPerson, t.auditLog.colArea, t.auditLog.colChange],
              rows.map((e) => [formatStamp(e.created_at), e.actor_name ?? t.auditLog.system, t.auditLog.areas[e.area], e.summary])
            )
          }
          className="gap-1.5"
        >
          <Download className="size-3.5" />
          {t.auditLog.csv}
        </Button>
      </div>

      <div role="group" aria-label={t.auditLog.filterLabel} className="flex flex-wrap gap-1.5">
        {(["all", ...usedAreas] as const).map((a) => {
          const selected = area === a;
          const count = a === "all" ? entries.length : entries.filter((e) => e.area === a).length;
          return (
            <button
              key={a}
              type="button"
              aria-pressed={selected}
              onClick={() => setArea(a)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13.5px] font-semibold",
                selected
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-foreground/80 hover:border-muted-foreground"
              )}
            >
              {a === "all" ? t.auditLog.all : t.auditLog.areas[a]}
              <span className={cn("font-bold tabular-nums", selected ? "text-background/75" : "text-muted-foreground")}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        {isLoading ? (
          <p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>
        ) : isError ? (
          <p className="p-6 text-sm text-destructive">{t.common.error}</p>
        ) : rows.length === 0 ? (
          <p className="p-7 text-center text-sm text-muted-foreground">{t.auditLog.empty}</p>
        ) : (
          <table className="w-full border-collapse text-[14.5px]">
            <thead>
              <tr className="text-left text-[12.5px] font-bold text-muted-foreground">
                {[t.auditLog.colTime, t.auditLog.colPerson, t.auditLog.colArea, t.auditLog.colChange].map((h) => (
                  <th key={h} className="border-b border-border px-3.5 py-2.5 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="border-b border-border/60 last:border-b-0">
                  <td className="px-3.5 py-2.5 text-[13px] whitespace-nowrap text-muted-foreground">{formatStamp(e.created_at)}</td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    {e.actor_name ?? <span className="text-muted-foreground">{t.auditLog.system}</span>}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <span className="rounded-md bg-muted px-2 py-px text-[12.5px] font-bold">{t.auditLog.areas[e.area]}</span>
                  </td>
                  <td className="px-3.5 py-2.5">{e.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-[13px] text-muted-foreground">{t.auditLog.retention}</p>
    </div>
  );
}
