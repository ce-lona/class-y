"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Eye, FileSpreadsheet, FileText, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePdfPreview } from "@/components/pdf-viewer";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useBillingExport } from "@/hooks/useBillingExport";
import { useCourseReviews } from "@/hooks/useCourseReviews";
import {
  billingFileName,
  buildBillingPdf,
  buildDetailCsv,
  buildSummaryCsv,
  downloadFile,
  formatEuro,
  formatHours,
  formatMonth,
  getDefaultBillingMonth,
  getRecentMonths,
  isMonthOpen,
  summarizeBilling,
  type BillingScope,
} from "@/lib/billingExport";
import { formatShortDayMonth, formatTimeShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const ALL = "all";

/** Kategorien, nach denen die Pills filtern; Beschriftung wie die Tabellenspalten. */
type CategoryFilter = "given" | "substitution" | "cancelled" | "not_logged";
const CATEGORY_COL = {
  given: "given",
  substitution: "substitution",
  cancelled: "cancelled",
  not_logged: "notLogged",
} as const satisfies Record<CategoryFilter, keyof typeof t.billing.cols>;

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("not_authorized") ? t.billing.errors.not_authorized : t.billing.errors.generic;
}

export function BillingExportPanel({
  scope,
  companyId,
  companyName,
  extraControls,
}: {
  scope: BillingScope;
  companyId: string;
  companyName: string;
  /** Zusätzliche Auswahl links neben den Filtern, z.B. Company-Wahl für Trainer:innen. */
  extraControls?: ReactNode;
}) {
  const months = useMemo(() => getRecentMonths(13), []);
  const [month, setMonth] = useState<string>(() => getDefaultBillingMonth());
  const pdfPreview = usePdfPreview();
  const [studioFilter, setStudioFilter] = useState<string>(ALL);
  const [trainerFilter, setTrainerFilter] = useState<string>(ALL);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter | null>(null);

  const { data, isLoading, isError, error } = useBillingExport({ companyId, month, scope });
  const allRows = useMemo(() => data ?? [], [data]);

  const studioOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of allRows) map.set(r.studio_id, r.studio_name);
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) =>
      a.name.localeCompare(b.name, "de")
    );
  }, [allRows]);

  const trainerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of allRows) map.set(r.trainer_id, r.trainer_name);
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) =>
      a.name.localeCompare(b.name, "de")
    );
  }, [allRows]);

  // Filter, die im gewählten Monat nicht mehr vorkommen, fallen auf "Alle" zurück.
  const activeStudio = studioOptions.some((s) => s.id === studioFilter) ? studioFilter : ALL;
  const activeTrainer = trainerOptions.some((tr) => tr.id === trainerFilter) ? trainerFilter : ALL;

  // Studio/Trainer-gefiltert: Grundlage für die Zahlen an den Pills und die Warnungen.
  const baseRows = useMemo(
    () =>
      allRows.filter(
        (r) =>
          (activeStudio === ALL || r.studio_id === activeStudio) &&
          (activeTrainer === ALL || r.trainer_id === activeTrainer)
      ),
    [allRows, activeStudio, activeTrainer]
  );
  const baseSummary = useMemo(() => summarizeBilling(baseRows), [baseRows]);

  // Pill-Filter (Gegeben/Vertretungen/Ausgefallen/Nicht erfasst) wirkt auf Tabelle und Export.
  const filteredRows = useMemo(
    () => (categoryFilter ? baseRows.filter((r) => r.category === categoryFilter) : baseRows),
    [baseRows, categoryFilter]
  );
  const summary = useMemo(
    () => (categoryFilter ? summarizeBilling(filteredRows) : baseSummary),
    [baseSummary, categoryFilter, filteredRows]
  );

  // Warnungen nennen, wen es betrifft, statt nur zu zählen.
  const notLoggedNames = useMemo(
    () => affectedNames(baseRows.filter((r) => r.category === "not_logged")),
    [baseRows]
  );
  const missingRateNames = useMemo(
    () =>
      affectedNames(
        baseRows.filter((r) => (r.category === "given" || r.category === "substitution") && !r.rate_model)
      ),
    [baseRows]
  );

  // Ungeprüfte Kurse einzeln benennen: welcher Kurs, warum, und wo man ihn prüft.
  const pendingRows = useMemo(
    () =>
      baseRows
        .filter((r) => r.category === "review_pending")
        .sort((a, b) => (a.course_date + a.start_time).localeCompare(b.course_date + b.start_time)),
    [baseRows]
  );
  const { data: pendingReviews } = useCourseReviews(
    scope === "company" && pendingRows.length > 0 ? companyId : undefined,
    "pending"
  );
  const reasonsBySession = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of pendingReviews ?? []) {
      map.set(r.session_id, r.review_reasons.map((reason) => t.reviews.reasons[reason]).join(", "));
    }
    return map;
  }, [pendingReviews]);
  function pendingReason(row: (typeof pendingRows)[number]): string {
    const fromReview = row.session_id ? reasonsBySession.get(row.session_id) : undefined;
    if (fromReview) return fromReview;
    if (row.is_ad_hoc) return t.reviews.reasons.adhoc;
    if (row.substituted_trainer_name) return fill(t.billing.substitutionFor, { name: row.substituted_trainer_name });
    return t.billing.reviewDeviation;
  }
  const monthOpen = isMonthOpen(month);
  const hasFixed = baseSummary.trainers.some((tr) => tr.fixedAmount != null);

  const filterLabel = useMemo(() => {
    const parts: string[] = [];
    parts.push(
      activeStudio === ALL
        ? t.billing.allStudios
        : studioOptions.find((s) => s.id === activeStudio)?.name ?? ""
    );
    if (scope === "company") {
      parts.push(
        activeTrainer === ALL
          ? t.billing.allTrainers
          : trainerOptions.find((tr) => tr.id === activeTrainer)?.name ?? ""
      );
    }
    if (categoryFilter) parts.push(t.billing.cols[CATEGORY_COL[categoryFilter]]);
    return parts.filter(Boolean).join(" · ");
  }, [activeStudio, activeTrainer, categoryFilter, scope, studioOptions, trainerOptions]);

  const fileLabel = useMemo(() => {
    const parts = [companyName];
    if (scope === "mine" && summary.trainers[0]) parts.push(summary.trainers[0].trainer_name);
    if (activeTrainer !== ALL) parts.push(trainerOptions.find((tr) => tr.id === activeTrainer)?.name ?? "");
    if (activeStudio !== ALL) parts.push(studioOptions.find((s) => s.id === activeStudio)?.name ?? "");
    if (categoryFilter) parts.push(t.billing.cols[CATEGORY_COL[categoryFilter]]);
    return parts.filter(Boolean).join("-");
  }, [activeStudio, activeTrainer, categoryFilter, companyName, scope, studioOptions, summary.trainers, trainerOptions]);

  const canExport = !isLoading && !isError && filteredRows.length > 0;
  const exportBlockedReason = isLoading ? t.hints.loading : isError ? t.hints.loadError : t.hints.exportNoRows;

  function exportDetailCsv() {
    downloadFile(
      buildDetailCsv(summary),
      billingFileName(month, fileLabel, "kurse", "csv"),
      "text/csv;charset=utf-8"
    );
  }

  function exportSummaryCsv() {
    downloadFile(
      buildSummaryCsv(summary),
      billingFileName(month, fileLabel, "summen", "csv"),
      "text/csv;charset=utf-8"
    );
  }

  function exportPdf() {
    downloadFile(
      buildBillingPdf(summary, { month, companyName, filterLabel }),
      billingFileName(month, fileLabel, "", "pdf"),
      "application/pdf"
    );
  }

  function previewPdf() {
    const bytes = buildBillingPdf(summary, { month, companyName, filterLabel });
    const fileName = billingFileName(month, fileLabel, "", "pdf");
    pdfPreview.open([
      {
        // Daten können sich ändern: jede Vorschau ist ein eigenes Dokument.
        id: `billing-export:${Date.now()}`,
        title: `${t.billing.title} ${formatMonth(month)}`,
        subtitle: [companyName, filterLabel].filter(Boolean).join(" · "),
        load: async () => ({ bytes, fileName }),
      },
    ]);
  }

  const pills: { key: CategoryFilter; count: number }[] = (
    [
      { key: "given", count: baseSummary.given },
      { key: "substitution", count: baseSummary.substitution },
      { key: "cancelled", count: baseSummary.cancelled },
      { key: "not_logged", count: baseSummary.not_logged },
    ] as const
  ).filter((p) => p.count > 0 || p.key !== "not_logged" || categoryFilter === p.key);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.billing.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {scope === "company" ? t.billing.subtitleCompany : t.billing.subtitleTrainer}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {extraControls}

          <Select value={month} onValueChange={(v) => v && setMonth(v)}>
            <SelectTrigger aria-label={t.billing.monthLabel} className="min-w-40">
              <SelectValue>{(value: string) => formatMonth(value)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {months.map((m) => (
                <SelectItem key={m} value={m}>
                  {formatMonth(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {studioOptions.length > 1 && (
            <Select value={activeStudio} onValueChange={(v) => v && setStudioFilter(v)}>
              <SelectTrigger aria-label={t.billing.studioLabel} className="min-w-44">
                <SelectValue>
                  {(value: string) =>
                    value === ALL
                      ? t.billing.allStudios
                      : studioOptions.find((s) => s.id === value)?.name ?? t.billing.allStudios
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t.billing.allStudios}</SelectItem>
                {studioOptions.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {scope === "company" && trainerOptions.length > 1 && (
            <Select value={activeTrainer} onValueChange={(v) => v && setTrainerFilter(v)}>
              <SelectTrigger aria-label={t.billing.trainerLabel} className="min-w-44">
                <SelectValue>
                  {(value: string) =>
                    value === ALL
                      ? t.billing.allTrainers
                      : trainerOptions.find((tr) => tr.id === value)?.name ?? t.billing.allTrainers
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t.billing.allTrainers}</SelectItem>
                {trainerOptions.map((tr) => (
                  <SelectItem key={tr.id} value={tr.id}>
                    {tr.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {!isLoading && !isError && baseRows.length > 0 && (
        <div role="group" aria-label={t.billing.categoryFilterLabel} className="flex flex-wrap gap-1.5" data-testid="billing-category-pills">
          {[{ key: null, count: baseRows.length } as const, ...pills].map((p) => {
            const selected = categoryFilter === p.key;
            return (
              <button
                key={p.key ?? ALL}
                type="button"
                aria-pressed={selected}
                onClick={() => setCategoryFilter(p.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
                  selected
                    ? "border-primary/40 bg-accent text-accent-foreground"
                    : "border-border bg-card text-foreground/80 hover:border-muted-foreground"
                )}
              >
                <span>{p.key ? t.billing.cols[CATEGORY_COL[p.key]] : t.billing.filterAllCategories}</span>
                <span className={cn("tabular-nums", selected ? "text-accent-foreground/70" : "text-muted-foreground")}>
                  {p.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {(monthOpen || baseSummary.not_logged > 0 || baseSummary.missingRate > 0 || baseSummary.review_pending > 0) &&
        !isLoading &&
        !isError && (
        <div className="space-y-2">
          {monthOpen && (
            <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" />
              {t.billing.warnMonthOpen}
            </p>
          )}
          {baseSummary.not_logged > 0 && (
            <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                {fill(t.billing.warnNotLogged, { count: baseSummary.not_logged })}{" "}
                {fill(t.hints.affects, { names: notLoggedNames })}
              </span>
            </p>
          )}
          {baseSummary.review_pending > 0 && (
            <div className="space-y-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning" data-testid="billing-review-pending">
              <p className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{fill(t.billing.warnReviewPending, { count: baseSummary.review_pending })}</span>
              </p>
              <ul className="space-y-1 pl-6 text-foreground">
                {pendingRows.map((r) => (
                  <li key={r.row_key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-semibold tabular-nums">
                      {formatShortDayMonth(r.course_date)}, {formatTimeShort(r.start_time)} – {formatTimeShort(r.end_time)}
                    </span>
                    <span>{r.course_type_name}</span>
                    <span className="text-muted-foreground">
                      {[scope === "company" ? r.trainer_name : null, r.studio_name].filter(Boolean).join(" · ")}
                    </span>
                    <span className="rounded-md bg-card/70 px-1.5 py-0.5 text-xs font-semibold text-warning">
                      {pendingReason(r)}
                    </span>
                  </li>
                ))}
              </ul>
              {scope === "company" ? (
                <Link
                  href="/monitoring?view=review"
                  className="ml-6 inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline"
                >
                  {t.billing.goToReview}
                  <ArrowRight className="size-3.5" />
                </Link>
              ) : (
                <p className="pl-6 text-xs">{t.billing.reviewByStudio}</p>
              )}
            </div>
          )}
          {baseSummary.missingRate > 0 && (
            <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                {fill(t.billing.warnMissingRate, { count: baseSummary.missingRate })}{" "}
                {fill(t.hints.affects, { names: missingRateNames })}{" "}
                {scope === "company" && (
                  <Link href="/trainers" className="font-semibold underline">
                    {t.hints.checkContracts}
                  </Link>
                )}
              </span>
            </p>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {isLoading ? (
          <p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>
        ) : isError ? (
          <p className="p-6 text-sm text-destructive">{errorMessage(error)}</p>
        ) : filteredRows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            {allRows.length === 0 ? t.billing.empty : t.billing.emptyFilter}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {scope === "company" && <TableHead>{t.billing.cols.trainer}</TableHead>}
                  <TableHead>{t.billing.cols.studio}</TableHead>
                  <TableHead className="text-right">{t.billing.cols.given}</TableHead>
                  <TableHead className="text-right">{t.billing.cols.substitution}</TableHead>
                  <TableHead className="text-right">{t.billing.cols.cancelled}</TableHead>
                  <TableHead className="text-right">{t.billing.cols.notLogged}</TableHead>
                  <TableHead className="text-right">{t.billing.cols.hours}</TableHead>
                  <TableHead className="text-right">{t.billing.cols.feeShort}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.trainers.flatMap((trainer) => {
                  const lines = trainer.studios.map((studio, idx) => (
                    <TableRow key={`${trainer.trainer_id}:${studio.studio_id}`}>
                      {scope === "company" && (
                        <TableCell className="font-semibold">
                          {idx === 0 ? trainer.trainer_name : ""}
                        </TableCell>
                      )}
                      <TableCell>{studio.studio_name}</TableCell>
                      <TableCell className="text-right tabular-nums text-success">{studio.given}</TableCell>
                      <TableCell className="text-right tabular-nums">{studio.substitution}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {studio.cancelled}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right tabular-nums",
                          studio.not_logged > 0 ? "text-warning" : "text-muted-foreground"
                        )}
                      >
                        {studio.not_logged}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {formatHours(studio.minutes)} {t.billing.hoursUnit}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatEuro(studio.fee)}
                      </TableCell>
                    </TableRow>
                  ));
                  if (trainer.fixedAmount != null) {
                    lines.push(
                      <TableRow key={`${trainer.trainer_id}:fixed`}>
                        {scope === "company" && <TableCell />}
                        <TableCell className="text-muted-foreground" colSpan={6}>
                          {t.billing.fixedRateRow}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatEuro(trainer.fixedAmount)}
                        </TableCell>
                      </TableRow>
                    );
                  }
                  if (trainer.provision > 0) {
                    lines.push(
                      <TableRow key={`${trainer.trainer_id}:provision`}>
                        {scope === "company" && <TableCell />}
                        <TableCell className="text-muted-foreground" colSpan={6}>
                          {t.billing.provisionRow}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatEuro(trainer.provision)}
                        </TableCell>
                      </TableRow>
                    );
                  }
                  return lines;
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-bold" colSpan={scope === "company" ? 2 : 1}>
                    {t.billing.totalRow}
                  </TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{summary.given}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{summary.substitution}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{summary.cancelled}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{summary.not_logged}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">
                    {formatHours(summary.minutes)} {t.billing.hoursUnit}
                  </TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{formatEuro(summary.total)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="outline" onClick={previewPdf} disabled={!canExport} disabledReason={exportBlockedReason} data-testid="pdf-preview">
          <Eye className="size-4" />
          {t.pdfViewer.preview}
        </Button>
        <Button onClick={exportPdf} disabled={!canExport} disabledReason={exportBlockedReason}>
          <FileText className="size-4" />
          {t.billing.exportPdf}
        </Button>
        <Button variant="outline" onClick={exportDetailCsv} disabled={!canExport} disabledReason={exportBlockedReason}>
          <FileSpreadsheet className="size-4" />
          {t.billing.exportCsv}
        </Button>
        <Button variant="outline" onClick={exportSummaryCsv} disabled={!canExport} disabledReason={exportBlockedReason}>
          <FileSpreadsheet className="size-4" />
          {t.billing.exportCsvSummary}
        </Button>
        <span className="text-xs text-muted-foreground">{t.billing.exportHint}</span>
      </div>

      <p className="text-xs text-muted-foreground">
        {t.billing.hintCancelled}
        {hasFixed ? ` ${t.billing.hintFixed}` : ""}
      </p>
      {pdfPreview.viewer}
    </div>
  );
}

/** „Eva Kern (2), David Meier“ – wer von einer Warnung betroffen ist, alphabetisch. */
function affectedNames(rows: { trainer_name: string }[]): string {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.trainer_name, (counts.get(r.trainer_name) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "de"))
    .map(([name, n]) => (n > 1 ? `${name} (${n})` : name))
    .join(", ");
}
