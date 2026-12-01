"use client";

import { Suspense, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCheck, Download, MessageSquare, Plus, Sparkles, X } from "lucide-react";
import { BulkBar, BulkButton } from "@/components/bulk-bar";
import { downloadCsv } from "@/lib/csv";
import { Badge } from "@/components/ui/badge";
import { useStudioFilter } from "@/hooks/useStudioFilter";
import { CourseReviewList } from "@/components/course-review-list";
import { CourseReviewPanel } from "@/components/course-review-panel";
import { ResolveOverdueDrawer } from "@/components/resolve-overdue-drawer";
import { AdminLogCourseDrawer } from "@/components/admin-log-course-drawer";
import { hasCourseStarted } from "@/lib/courseSessions";
import { Button } from "@/components/ui/button";
import { PeriodControl } from "@/components/period-control";
import {
  ColumnFilter,
  FilterBar,
  ListAvatar,
  ListCell,
  ListEmptyRow,
  ListHeader,
  ListPage,
  ListRow,
  ListTable,
  ListTh,
  useListFilters,
} from "@/components/list-page";
import { StatusTag } from "@/components/status-tag";
import { DEFAULT_PERIOD, getRange, type Period } from "@/lib/period";
import { useCompanyMonitoring } from "@/hooks/useMonitoring";
import { type MonitoringRow, type MonitoringStatus } from "@/lib/monitoring";
import { groupMonitoringRows, type CourseGroup } from "@/lib/monitoringGroups";
import type { FilterColumn, FilterPreset, FilterState, TagColor } from "@/lib/listFilters";
import {
  fillTemplate,
  formatShortDayMonth,
  formatTimeShort,
  getInitials,
  getIsoWeekday,
} from "@/lib/format";
import { matchesSearch } from "@/components/list-toolbar";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

type MonitoringTab = "courses" | "review";

/** Status-Werte der Liste; „Vertretung“ kommt zusätzlich zum eigentlichen Status vor. */
type StatusValue = MonitoringStatus | "substitution";

const STATUS_COLOR: Record<StatusValue, TagColor> = {
  completed: "sage",
  overdue: "sand",
  planned: "gray",
  cancelled: "coral",
  not_given: "gray",
  substitution: "lavender",
};

const STATUS_VALUES: StatusValue[] = ["completed", "overdue", "planned", "cancelled", "not_given", "substitution"];

const statusLabel: Record<StatusValue, string> = {
  completed: t.courses.chipCompleted,
  overdue: t.courses.chipOverdue,
  planned: t.courses.chipPlanned,
  cancelled: t.courses.chipCancelled,
  not_given: t.courses.chipNotGiven,
  substitution: t.courses.chipSubstitutions,
};

function formatCourseDateCell(row: MonitoringRow): string {
  const wd =
    t.plans.weekdaysShort[getIsoWeekday(row.course_date) as keyof typeof t.plans.weekdaysShort];
  return `${wd} ${formatShortDayMonth(row.course_date)} · ${formatTimeShort(row.start_time)}`;
}

const courseName = (row: MonitoringRow) => row.course_type_name ?? row.slot_title ?? t.plans.specialDefaultTitle;

/** Alte Links (Übersicht: ?status=overdue|substitutions …) setzen den Statusfilter. */
function initialFilters(status: string | null, trainer: string | null): FilterState {
  const state: Record<string, string[]> = {};
  const value = status === "substitutions" ? "substitution" : status;
  if (value && (STATUS_VALUES as string[]).includes(value)) state.status = [value];
  if (trainer) state.trainer = [trainer];
  return state;
}

export default function MonitoringPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">{t.common.loading}</p>}>
      <CoursesView />
    </Suspense>
  );
}

/**
 * „Kurse“ (bisher Monitoring) im Listen-Schema: Kopf mit Zeitraum, Prüf-Card (Abweichungen vom
 * Kursplan), Status-Pills als Shortcuts, Spaltenfilter für Kurs, Studio, Trainer:in und Status.
 * `?view=review` zeigt den Prüf-Verlauf.
 */
function CoursesView() {
  const searchParams = useSearchParams();
  const { companyId, queryStudioId, scopeLabel, studios } = useStudioFilter();

  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD);
  const router = useRouter();
  const pathname = usePathname();
  // Prüf-Verlauf über ?view=review (Link aus der Prüf-Card), zurück zur Liste ohne Parameter.
  const tab: MonitoringTab = searchParams.get("view") === "review" ? "review" : "courses";
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  // Checkboxen nur im Export-Modus (Knopf neben der Monatsauswahl), da der Export selten gebraucht wird.
  const [exportMode, setExportMode] = useState(false);
  const endExport = () => {
    setExportMode(false);
    setSelected([]);
  };
  const [resolveRow, setResolveRow] = useState<MonitoringRow | null>(null);
  const [logOpen, setLogOpen] = useState(false);

  const range = useMemo(() => getRange(period), [period]);
  const { data: rows, isLoading, isError } = useCompanyMonitoring({
    companyId,
    from: range.from,
    to: range.to,
    studioId: queryStudioId,
  });

  const searched = useMemo(
    () =>
      (rows ?? []).filter((r) =>
        matchesSearch(
          search,
          r.course_type_name,
          r.trainer_name,
          r.trainer_email,
          r.studio_name,
          r.scheduled_trainer_name,
          r.team_teach_partner_name,
          r.notes,
        ),
      ),
    [rows, search],
  );

  // Trainer:innen im Zeitraum als Filterwerte (ID → Name); offene Slots unter „offen“.
  const trainerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows ?? []) {
      map.set(r.trainer_id ?? "open", r.trainer_id ? r.trainer_name || r.trainer_email || "" : t.courses.openTrainer);
    }
    const trainerParam = searchParams.get("trainer");
    if (trainerParam && !map.has(trainerParam)) map.set(trainerParam, t.courses.trainerFilterUnknown);
    return [...map.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], "de", { sensitivity: "base" }))
      .map(([value, label]) => ({ value, label }));
  }, [rows, searchParams]);

  const multiStudio = studios.length > 1;
  const columns: FilterColumn<MonitoringRow>[] = [
    { key: "course", label: t.monitoring.colCourse, values: (r) => [courseName(r)] },
    ...(multiStudio ? [{ key: "studio", label: t.monitoring.colStudio, values: (r: MonitoringRow) => [r.studio_name] }] : []),
    { key: "trainer", label: t.monitoring.colTrainer, values: (r) => [r.trainer_id ?? "open"], options: trainerOptions },
    {
      key: "status",
      label: t.monitoring.colStatus,
      values: (r) => (r.is_substitution ? [r.status, "substitution"] : [r.status]),
      options: STATUS_VALUES.map((v) => ({ value: v, label: statusLabel[v], color: STATUS_COLOR[v] })),
    },
  ];
  const presets: FilterPreset[] = STATUS_VALUES.map((v) => ({
    id: v,
    label: statusLabel[v],
    color: STATUS_COLOR[v],
    set: { status: [v] },
  }));
  const list = useListFilters({
    rows: searched,
    columns,
    presets,
    initial: () => initialFilters(searchParams.get("status"), searchParams.get("trainer")),
  });

  // Noch nicht bestätigte (überfällige) Kurse zuerst, damit sie geprüft werden.
  const filteredRows = [...list.filtered].sort(
    (a, b) => (a.status === "overdue" ? 0 : 1) - (b.status === "overdue" ? 0 : 1),
  );
  // Team Teach: eine Zeile pro Kurs mit allen Personen. Passt eine Person zum Filter, erscheint der ganze Kurs.
  const groupByRow = useMemo(() => {
    const map = new Map<string, CourseGroup>();
    for (const g of groupMonitoringRows(rows ?? [])) for (const r of g.rows) map.set(r.row_key, g);
    return map;
  }, [rows]);
  const filteredGroups = [...new Set(filteredRows.map((r) => groupByRow.get(r.row_key)).filter((g) => g != null))];
  const colCount = (multiStudio ? 7 : 6) + (exportMode ? 1 : 0);

  return (
    <ListPage width={1200}>
      <ListHeader
        title={t.courses.title}
        subtitle={fillTemplate(t.courses.subtitle, { scope: scopeLabel })}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" className="gap-1.5" onClick={() => setLogOpen(true)}>
              <Plus className="size-4" />
              <span>{t.adminLogCourse.action}</span>
            </Button>
            {tab === "courses" && (
              <Button
                type="button"
                variant={exportMode ? "secondary" : "outline"}
                className="gap-1.5"
                aria-pressed={exportMode}
                onClick={() => (exportMode ? endExport() : setExportMode(true))}
              >
                {exportMode ? <X className="size-4" /> : <Download className="size-4" />}
                <span>{exportMode ? t.monitoring.exportEnd : t.bulk.export}</span>
              </Button>
            )}
            <PeriodControl value={period} onChange={setPeriod} />
          </div>
        }
      />

      {tab === "review" ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => router.replace(pathname, { scroll: false })}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            {t.reviews.backToCourses}
          </button>
          <CourseReviewList companyId={companyId} studioId={queryStudioId} />
        </div>
      ) : (
        <>
          <CourseReviewPanel companyId={companyId} studioId={queryStudioId} />

          <FilterBar
            list={list}
            pillsLabel={t.monitoring.colStatus}
            search={search}
            onSearch={setSearch}
            searchPlaceholder={t.monitoring.searchPlaceholder}
          />

          {isLoading ? (
            <p className="text-sm text-muted-foreground">{t.common.loading}</p>
          ) : isError ? (
            <p className="text-sm text-destructive">{t.common.error}</p>
          ) : (
            <ListTable layout="auto" minWidth={multiStudio ? 1000 : 860} testId="monitoring-list">
              <thead>
                <tr>
                  {exportMode && (
                    <th className="h-11 border-b border-border pl-4 text-left">
                      <input
                        type="checkbox"
                        data-ro-allow
                        aria-label={t.bulk.selectAll}
                        className="size-[18px] cursor-pointer align-middle accent-primary"
                        checked={filteredGroups.length > 0 && filteredGroups.every((g) => selected.includes(g.key))}
                        onChange={(e) => setSelected(e.target.checked ? filteredGroups.map((g) => g.key) : [])}
                      />
                    </th>
                  )}
                  <ListTh>{t.monitoring.colDate}</ListTh>
                  <ListTh filter={<ColumnFilter list={list} column="course" />}>{t.monitoring.colCourse}</ListTh>
                  {multiStudio && (
                    <ListTh filter={<ColumnFilter list={list} column="studio" />}>{t.monitoring.colStudio}</ListTh>
                  )}
                  <ListTh filter={<ColumnFilter list={list} column="trainer" />}>{t.monitoring.colTrainer}</ListTh>
                  <ListTh>{t.monitoring.colParticipants}</ListTh>
                  <ListTh filter={<ColumnFilter list={list} column="status" />}>{t.monitoring.colStatus}</ListTh>
                  <ListTh>{t.monitoring.colNotes}</ListTh>
                </tr>
              </thead>
              <tbody>
                {filteredGroups.length === 0 ? (
                  list.active || search.trim() ? (
                    <ListEmptyRow
                      colSpan={colCount}
                      onReset={() => {
                        list.clear();
                        setSearch("");
                      }}
                    />
                  ) : (
                    <ListEmptyRow colSpan={colCount}>{t.monitoring.emptyCourses}</ListEmptyRow>
                  )
                ) : (
                  filteredGroups.map((group) => (
                    <CourseRow
                      key={group.key}
                      group={group}
                      multiStudio={multiStudio}
                      selectable={exportMode}
                      selected={selected.includes(group.key)}
                      onSelect={(on) =>
                        setSelected((prev) => (on ? [...prev, group.key] : prev.filter((k) => k !== group.key)))
                      }
                      onResolve={setResolveRow}
                    />
                  ))
                )}
              </tbody>
            </ListTable>
          )}
        </>
      )}
      <ResolveOverdueDrawer companyId={companyId} row={resolveRow} onClose={() => setResolveRow(null)} />
      <AdminLogCourseDrawer
        open={logOpen}
        onClose={() => setLogOpen(false)}
        companyId={companyId}
        studios={studios}
        defaultStudioId={queryStudioId}
      />
      {tab === "courses" && (
        <BulkBar count={selected.length} onClear={endExport}>
          <BulkButton
            primary
            onClick={() => {
              const chosen = [...new Set(groupByRow.values())].filter((g) => selected.includes(g.key));
              downloadCsv(
                `kurse-${range.from}-${range.to}`,
                [
                  t.monitoring.colDate,
                  t.monitoring.colCourse,
                  t.monitoring.colStudio,
                  t.monitoring.colTrainer,
                  t.monitoring.colParticipants,
                  t.monitoring.colStatus,
                ],
                chosen.map((g) => [
                  formatCourseDateCell(g.main),
                  courseName(g.main),
                  g.main.studio_name,
                  g.people
                    .filter((p) => !p.absent)
                    .map((p) => p.name || p.email)
                    .join(" + "),
                  groupParticipants(g) ?? "",
                  t.monitoring.status[g.status],
                ]),
              );
            }}
          >
            <Download className="size-3.5" />
            {t.bulk.export}
          </BulkButton>
        </BulkBar>
      )}
    </ListPage>
  );
}

/** TN eines Kurses: bei Team Teach tragen beide meist dieselbe Zahl ein, es zählt die höchste. */
function groupParticipants(group: CourseGroup): number | null {
  const counts = group.rows.map((r) => r.participant_count).filter((n) => n != null);
  return counts.length ? Math.max(...counts) : null;
}

/**
 * Eine Kurszeile; Spalten so breit wie ihr Inhalt, Notizen und „eingetragen von“ füllen den Rest
 * (gekürzt, vollständig im Tooltip). Team Teach: alle Personen gleichwertig, Avatare überlappend,
 * Namen untereinander; wer nicht gegeben hat, steht durchgestrichen mit „Nicht dabei“.
 */
function CourseRow({
  group,
  multiStudio,
  selectable,
  selected,
  onSelect,
  onResolve,
}: {
  group: CourseGroup;
  multiStudio: boolean;
  selectable: boolean;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onResolve: (row: MonitoringRow) => void;
}) {
  const row = group.main;
  const details = [
    ...new Set(
      group.rows.flatMap((r) => [
        r.notes,
        r.logged_by_name ? fillTemplate(t.resolveOverdue.loggedBy, { name: r.logged_by_name }) : null,
      ]),
    ),
  ]
    .filter(Boolean)
    .join(" · ");
  const pendingReview = group.rows.some((r) => r.review_status === "pending");
  const rejectedReview = group.rows.some((r) => r.review_status === "rejected");
  const participants = groupParticipants(group);
  // Überfällig oder heute schon begonnen: Admins tragen den Plan-Termin für die Trainer:in ein.
  const resolvable = group.rows.find(
    (r) =>
      r.course_plan_slot_id &&
      (r.status === "overdue" ||
        (r.status === "planned" && hasCourseStarted(r.course_date, formatTimeShort(r.start_time)))),
  );
  const people = group.people.map((p) => {
    const extra = [
      // Vertretung gehört zur eigenen Zeile, nicht zur Partner:in aus dem Plan.
      p.row.trainer_id === p.trainerId && p.row.is_substitution
        ? `(${p.row.scheduled_trainer_name ? `${t.trainer.substitutionFor} ${p.row.scheduled_trainer_name}` : t.trainer.substitutionBadge})`
        : null,
    ]
      .filter(Boolean)
      .join(" ");
    return { ...p, label: p.name || p.email || t.courses.openTrainer, extra };
  });
  const trainerTitle = people
    .map((p) => [p.label, p.extra, p.absent ? `(${t.monitoring.absentTag})` : null].filter(Boolean).join(" "))
    .join(", ");
  const initials = (p: (typeof people)[number]) => (p.trainerId || p.name ? getInitials(p.name, p.email) : "?");

  return (
    <ListRow selected={selected}>
      {selectable && (
        <ListCell className="pr-0">
          <input
            type="checkbox"
            data-ro-allow
            aria-label={`${t.bulk.select}: ${courseName(row)} ${formatCourseDateCell(row)}`}
            className="size-[18px] cursor-pointer align-middle accent-primary"
            checked={selected}
            onChange={(e) => onSelect(e.target.checked)}
          />
        </ListCell>
      )}
      <ListCell className="text-muted-foreground tabular-nums">{formatCourseDateCell(row)}</ListCell>
      <ListCell>
        <span className="flex items-center gap-1.5">
          {row.is_special && <Sparkles className="size-3.5 shrink-0 text-primary" />}
          <span className="font-semibold text-foreground">{courseName(row)}</span>
          {group.isTeamTeach && (
            <Badge className="shrink-0 bg-accent text-[11px] text-accent-foreground">{t.monitoring.teamTeachTag}</Badge>
          )}
          {row.is_ad_hoc && (
            <Badge variant="outline" className="shrink-0 text-[11px]">
              {t.trainer.adHocBadge}
            </Badge>
          )}
          {pendingReview && (
            <Badge className="shrink-0 bg-warning-bg text-[11px] text-warning">{t.courses.reviewPendingBadge}</Badge>
          )}
          {rejectedReview && (
            <Badge className="shrink-0 bg-destructive-bg text-[11px] text-destructive">
              {t.courses.reviewRejectedBadge}
            </Badge>
          )}
        </span>
      </ListCell>
      {multiStudio && <ListCell className="text-muted-foreground">{row.studio_name}</ListCell>}
      <ListCell title={trainerTitle} className={group.isTeamTeach ? "py-2" : undefined}>
        <span className="flex items-center gap-2.5">
          <span className="flex shrink-0">
            {people.map((p, i) => (
              <ListAvatar
                key={i}
                initials={initials(p)}
                className={cn(
                  "bg-accent text-accent-foreground",
                  group.isTeamTeach && "ring-2 ring-card",
                  i > 0 && "-ml-2.5",
                  p.absent && "opacity-50",
                )}
              />
            ))}
          </span>
          <span className="flex flex-col leading-tight">
            {people.map((p, i) => (
              <span key={i}>
                <span
                  className={cn(
                    "font-medium",
                    p.absent ? "text-muted-foreground line-through" : "text-foreground",
                  )}
                >
                  {p.label}
                </span>
                {p.extra && <span className="ml-1.5 text-xs font-semibold text-muted-foreground">{p.extra}</span>}
                {p.absent && (
                  <Badge className="ml-1.5 bg-destructive-bg text-[11px] text-destructive">
                    {t.monitoring.absentTag}
                  </Badge>
                )}
                {p.row.trainer_id === p.trainerId && p.row.pending_substitute_name && (
                  <span className="ml-1.5 text-xs font-semibold text-warning">
                    {t.monitoring.pendingSubstitutionBadge}: {p.row.pending_substitute_name}
                  </span>
                )}
              </span>
            ))}
          </span>
        </span>
      </ListCell>
      <ListCell className="text-muted-foreground tabular-nums">{participants ?? ""}</ListCell>
      <ListCell>
        <span className="flex items-center gap-1.5">
          <StatusTag color={STATUS_COLOR[group.status]}>{t.monitoring.status[group.status]}</StatusTag>
          {group.rows.some((r) => r.is_substitution) && (
            <StatusTag color={STATUS_COLOR.substitution}>{t.trainer.substitutionBadge}</StatusTag>
          )}
          {resolvable && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={() => onResolve(resolvable)}
            >
              <CheckCheck className="size-3.5" />
              <span>{t.resolveOverdue.action}</span>
            </Button>
          )}
        </span>
      </ListCell>
      <ListCell fill title={details || undefined}>
        {details && (
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <MessageSquare className="size-3.5 shrink-0" aria-label={t.listSchema.courses.notesHint} />
            <span className="min-w-0 truncate">{details}</span>
          </span>
        )}
      </ListCell>
    </ListRow>
  );
}
