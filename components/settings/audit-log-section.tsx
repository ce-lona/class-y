"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { SearchInput } from "@/components/list-toolbar";
import { TrainerFilterCombobox } from "@/components/trainer-filter-combobox";
import { useAuditLog, useAuditLogActors, useAuditLogAreaCounts } from "@/hooks/useAuditLog";
import { getAuditLogAll, type AuditArea, type AuditFilter } from "@/lib/auditLog";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";
import { PILL_ACTIVE, PILL_ACTIVE_COUNT } from "@/lib/pillStyles";

const AREAS: AuditArea[] = ["contract", "plan", "course_type", "course", "permissions", "team", "billing", "studio", "platform"];

type RangeKey = "all" | "7d" | "30d" | "12m" | "custom";
const RANGES: RangeKey[] = ["all", "7d", "30d", "12m", "custom"];

function formatStamp(iso: string) {
  return new Date(iso).toLocaleString(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Lokale Mitternacht von „YYYY-MM-DD“ (plus Tage) als ISO-Zeitpunkt. */
function localMidnight(isoDate: string, plusDays = 0): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d + plusDays).toISOString();
}

/** Zeitraum → [von, bis); feste Grenzen ab Tagesbeginn, damit der Query-Key stabil bleibt. */
function rangeBounds(range: RangeKey, customFrom: string, customTo: string): { from: string | null; to: string | null } {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysBack = (n: number) =>
    new Date(startOfToday.getFullYear(), startOfToday.getMonth(), startOfToday.getDate() - n).toISOString();
  switch (range) {
    case "7d":
      return { from: daysBack(6), to: null };
    case "30d":
      return { from: daysBack(29), to: null };
    case "12m":
      return {
        from: new Date(startOfToday.getFullYear() - 1, startOfToday.getMonth(), startOfToday.getDate() + 1).toISOString(),
        to: null,
      };
    case "custom":
      return {
        from: customFrom ? localMidnight(customFrom) : null,
        to: customTo ? localMidnight(customTo, 1) : null,
      };
    default:
      return { from: null, to: null };
  }
}

const pillClass = (selected: boolean) =>
  cn(
    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13.5px] font-semibold",
    selected
      ? PILL_ACTIVE
      : "border-border bg-card text-foreground/80 hover:border-muted-foreground"
  );

/**
 * Einstellungen › Verlauf: Änderungen der Company, je 50 Einträge mit „Ältere laden“.
 * Filter nach Bereich, Person, Zeitraum und Suche laufen auf dem Server; CSV exportiert alle Treffer.
 */
export function AuditLogSection({ companyId, companyName }: { companyId: string; companyName: string }) {
  const [area, setArea] = useState<AuditArea | "all">("all");
  const [actor, setActor] = useState<string | null>(null);
  const [range, setRange] = useState<RangeKey>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  const { from, to } = useMemo(() => rangeBounds(range, customFrom, customTo), [range, customFrom, customTo]);
  const baseFilter = useMemo(() => ({ actor, from, to, search }), [actor, from, to, search]);
  const filter: AuditFilter = useMemo(() => ({ ...baseFilter, area: area === "all" ? null : area }), [baseFilter, area]);

  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } = useAuditLog(companyId, filter);
  const { data: counts } = useAuditLogAreaCounts(companyId, baseFilter);
  const { data: actors } = useAuditLogActors(companyId);

  const rows = useMemo(() => data?.pages.flatMap((p) => p.entries) ?? [], [data]);
  const totalAll = AREAS.reduce((sum, a) => sum + (counts?.[a] ?? 0), 0);
  const total = area === "all" ? totalAll : (counts?.[area] ?? 0);
  // Bereiche mit Einträgen, der gewählte bleibt sichtbar, auch wenn er gerade 0 hat.
  const usedAreas = AREAS.filter((a) => (counts?.[a] ?? 0) > 0 || a === area);

  const actorOptions = useMemo(
    () =>
      (actors ?? []).map((a) => ({
        id: a.actor_id ?? "system",
        name: a.actor_name ?? t.auditLog.system,
      })),
    [actors]
  );

  const columns = [t.auditLog.colTime, t.auditLog.colPerson, t.auditLog.colArea, t.auditLog.colChange];

  async function exportCsv() {
    setExporting(true);
    setExportError(false);
    try {
      const all = await getAuditLogAll(companyId, filter);
      downloadCsv(
        `verlauf-${companyName}`,
        columns,
        all.map((e) => [formatStamp(e.created_at), e.actor_name ?? t.auditLog.system, t.auditLog.areas[e.area], e.summary])
      );
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="audit-log">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-lg font-bold">{t.auditLog.title}</h2>
        <div className="flex items-center gap-2">
          {exportError && <span className="text-[13px] text-destructive">{t.auditLog.csvError}</span>}
          <Button
            size="sm"
            variant="outline"
            disabled={rows.length === 0 || exporting}
            disabledReason={rows.length === 0 ? t.hints.auditEmpty : undefined}
            onClick={exportCsv}
            className="gap-1.5"
          >
            <Download className="size-3.5" />
            {t.auditLog.csv}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <TrainerFilterCombobox
          options={actorOptions}
          value={actor}
          onChange={setActor}
          labels={t.auditLog.person}
          testId="audit-person-filter"
        />
        <div role="group" aria-label={t.auditLog.rangeLabel} className="flex flex-wrap gap-1.5">
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)} className={pillClass(range === r)}>
              {t.auditLog.ranges[r]}
            </button>
          ))}
        </div>
        {range === "custom" && (
          <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <span>{t.auditLog.rangeFrom}</span>
            <DateInput value={customFrom} onChange={setCustomFrom} max={customTo || undefined} className="w-36" aria-label={t.auditLog.rangeFrom} />
            <span>{t.auditLog.rangeTo}</span>
            <DateInput value={customTo} onChange={setCustomTo} min={customFrom || undefined} className="w-36" aria-label={t.auditLog.rangeTo} />
          </div>
        )}
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder={t.auditLog.searchPlaceholder}
          className="sm:ml-auto sm:w-64"
        />
      </div>

      <div role="group" aria-label={t.auditLog.filterLabel} className="flex flex-wrap gap-1.5">
        {(["all", ...usedAreas] as const).map((a) => {
          const selected = area === a;
          const count = a === "all" ? totalAll : (counts?.[a] ?? 0);
          return (
            <button key={a} type="button" aria-pressed={selected} onClick={() => setArea(a)} className={pillClass(selected)}>
              {a === "all" ? t.auditLog.all : t.auditLog.areas[a]}
              {counts && (
                <span className={cn("font-bold tabular-nums", selected ? PILL_ACTIVE_COUNT : "text-muted-foreground")}>
                  {count}
                </span>
              )}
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
                {columns.map((h) => (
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

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground tabular-nums" data-testid="audit-log-count">
            {fillTemplate(t.auditLog.shownOf, { shown: rows.length, total: Math.max(total, rows.length) })}
          </p>
          {hasNextPage && (
            <Button size="sm" variant="outline" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
              {isFetchingNextPage ? t.auditLog.loadingMore : t.auditLog.loadMore}
            </Button>
          )}
        </div>
      )}
      <p className="text-[13px] text-muted-foreground">{t.auditLog.retention}</p>
    </div>
  );
}
