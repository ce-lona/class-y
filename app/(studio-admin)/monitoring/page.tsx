"use client";

import { Suspense, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCheck, Download, MessageSquare, Pencil, Plus, Repeat, Sparkles, X } from "lucide-react";
import { BulkBar, BulkButton } from "@/components/bulk-bar";
import { downloadCsv } from "@/lib/csv";
import { Badge } from "@/components/ui/badge";
import { useStudioFilter } from "@/hooks/useStudioFilter";
import { CourseReviewList } from "@/components/course-review-list";
import { CourseReviewPanel } from "@/components/course-review-panel";
import { SubstitutionReportsAdmin, useOpenSubstitutionReportCount } from "@/components/substitution-reports-admin";
import { PILL_ACTIVE } from "@/lib/pillStyles";
import { ResolveOverdueDrawer } from "@/components/resolve-overdue-drawer";
import { AdminLogCourseDrawer } from "@/components/admin-log-course-drawer";
import { AdminEditCourseDrawer } from "@/components/admin-edit-course-drawer";
import { FindSubstituteDrawer, type FindSubstituteTarget } from "@/components/find-substitute-drawer";
import { hasCourseStarted } from "@/lib/courseSessions";
import { Button } from "@/components/ui/button";
import { PeriodControl } from "@/components/period-control";
import { Drawer } from "@/components/ui/drawer";
import {
  CalendarDayList,
  CalendarLegend,
  CourseCalendar,
  ViewToggle,
  calendarDayTitleLong,
  coursesCountLabel,
  type CalendarEntry,
  type CalendarTone,
} from "@/components/course-calendar";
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
import {
  CALENDAR_UNITS,
  DEFAULT_PERIOD,
  getDaysInRange,
  getRange,
  periodContaining,
  toCalendarPeriod,
  type Period,
} from "@/lib/period";
import { useCompanyMonitoring } from "@/hooks/useMonitoring";
import { type MonitoringRow, type MonitoringStatus } from "@/lib/monitoring";
import { groupMonitoringRows, type CourseGroup } from "@/lib/monitoringGroups";
import type { FilterColumn, FilterPreset, FilterState, TagColor } from "@/lib/listFilters";
import {
  fillTemplate,
  formatDateDE,
  formatShortDayMonth,
  formatTimeShort,
  getInitials,
  getIsoWeekday,
  toLocalISO,
} from "@/lib/format";
import { matchesSearch } from "@/components/list-toolbar";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

type MonitoringTab = "courses" | "review" | "substitutions";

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
  const { companyId, queryStudioId, scopeLabel, studios, studioId, setStudioId } = useStudioFilter();

  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD);
  const router = useRouter();
  const pathname = usePathname();
  // Prüf-Verlauf über ?view=review (Link aus der Prüf-Card), zurück zur Liste ohne Parameter.
  // Vertretungsmeldungen über ?view=substitutions (Tab „Vertretungen“).
  const viewParam = searchParams.get("view");
  const tab: MonitoringTab = viewParam === "review" ? "review" : viewParam === "substitutions" ? "substitutions" : "courses";
  const openReportCount = useOpenSubstitutionReportCount(companyId, queryStudioId);
  function setTab(next: "courses" | "substitutions") {
    router.replace(next === "courses" ? pathname : `${pathname}?view=substitutions`, { scroll: false });
  }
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
  const [editCourse, setEditCourse] = useState<{ sessionId: string; names: Record<string, string> } | null>(null);
  const [findSub, setFindSub] = useState<FindSubstituteTarget | null>(null);
  // Liste oder Kalender (Tag/Woche/Monat); Filter, Suche und Studio gelten in beiden Ansichten.
  const [view, setViewState] = useState<"list" | "calendar">("list");
  const [dayOpen, setDayOpen] = useState<string | null>(null);
  const [courseOpen, setCourseOpen] = useState<{ key: string; fromDay: string | null } | null>(null);
  function setView(next: "list" | "calendar") {
    setViewState(next);
    if (next === "calendar") {
      setPeriod((p) => toCalendarPeriod(p));
      endExport();
    }
  }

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

  // Kalender: ein Eintrag je Kurs (Team Teach zusammengefasst).
  const calendarEntries = filteredGroups.map(groupToEntry);
  const groupByKey = new Map(filteredGroups.map((g) => [g.key, g]));
  const calendarStudios = queryStudioId ? studios.filter((s) => s.id === queryStudioId) : studios;
  const openGroup = courseOpen ? (groupByKey.get(courseOpen.key) ?? null) : null;
  function openCourse(key: string, fromDay: string | null = null) {
    const group = groupByKey.get(key);
    if (!group) return;
    const resolvable = resolvableRow(group);
    // Überfällig: direkt in der Seitenleiste eintragen.
    if (resolvable && group.status === "overdue") {
      setDayOpen(null);
      setCourseOpen(null);
      setResolveRow(resolvable);
      return;
    }
    setDayOpen(null);
    setCourseOpen({ key, fromDay });
  }

  return (
    <ListPage width={1040}>
      <ListHeader
        title={t.courses.title}
        subtitle={fillTemplate(t.courses.subtitle, { scope: scopeLabel })}
        actions={
          <>
            {tab === "courses" && view === "list" && (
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
            <Button type="button" className="gap-1.5" onClick={() => setLogOpen(true)}>
              <Plus className="size-4" />
              <span>{t.adminLogCourse.action}</span>
            </Button>
          </>
        }
      />

      {/* Tabs Kurse | Vertretungen, Ansicht, Zeitauswahl rechts */}
      <div className="flex flex-wrap items-center gap-2">
        {tab !== "review" && (
          <div role="tablist" aria-label={t.courses.title} className="inline-flex rounded-[9px] border border-border bg-card p-0.5" data-testid="courses-tabs">
            {(
              [
                { key: "courses", label: t.substReports.tabCourses },
                { key: "substitutions", label: t.substReports.tabReports, count: openReportCount },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => setTab(item.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1 text-[13px] font-semibold",
                  tab === item.key ? PILL_ACTIVE : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
                {"count" in item && item.count > 0 && (
                  <span className="min-w-4 rounded-full bg-warning px-1 text-[10px] leading-4 font-extrabold text-card tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
        {tab === "courses" && <ViewToggle value={view} onChange={setView} />}
        {tab !== "substitutions" && (
          <div className="ml-auto">
            <PeriodControl
              value={period}
              onChange={setPeriod}
              allowedUnits={view === "calendar" ? [...CALENDAR_UNITS] : undefined}
            />
          </div>
        )}
      </div>

      {tab === "substitutions" ? (
        <SubstitutionReportsAdmin companyId={companyId} studioId={queryStudioId} multiStudio={multiStudio} />
      ) : tab === "review" ? (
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
          {/* Hinweis auf offene Prüfungen nur in der Liste, nicht im Kalender */}
          {view === "list" && <CourseReviewPanel companyId={companyId} studioId={queryStudioId} />}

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
          ) : view === "calendar" && period.unit !== "custom" ? (
            <div className="space-y-3">
              <CalendarLegend studios={studios} studioId={studioId} onStudio={setStudioId} audience="admin" />
              <CourseCalendar
                testId="monitoring-calendar"
                unit={period.unit as "day" | "week" | "month"}
                days={getDaysInRange(period)}
                entries={calendarEntries}
                studios={calendarStudios}
                onOpen={(key) => openCourse(key)}
                onOpenDay={(iso) => {
                  setCourseOpen(null);
                  setDayOpen(iso);
                }}
              />
            </div>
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
                  <ListTh>{t.monitoring.colNotes}</ListTh>
                  <ListTh>{t.monitoring.colParticipants}</ListTh>
                  <ListTh filter={<ColumnFilter list={list} column="status" />}>{t.monitoring.colStatus}</ListTh>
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
      <Drawer
        open={!!dayOpen}
        onClose={() => setDayOpen(null)}
        title={
          dayOpen
            ? `${dayOpen === toLocalISO(new Date()) ? `${t.courseCalendar.today}, ` : ""}${calendarDayTitleLong(dayOpen)}`
            : ""
        }
        description={dayOpen ? dayDescription(calendarEntries.filter((e) => e.date === dayOpen)) : undefined}
      >
        {dayOpen && (
          <div className="space-y-5">
            <CalendarDayList
              entries={calendarEntries.filter((e) => e.date === dayOpen)}
              studios={calendarStudios}
              onOpen={(key) => openCourse(key, dayOpen)}
              summary={<DaySummary groups={filteredGroups.filter((g) => g.main.course_date === dayOpen)} />}
            />
            {period.unit !== "day" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPeriod(periodContaining("day", new Date(`${dayOpen}T12:00:00`)));
                  setDayOpen(null);
                }}
              >
                {t.courseCalendar.openInDayView}
              </Button>
            )}
          </div>
        )}
      </Drawer>
      <AdminCourseDrawer
        group={openGroup}
        fromDay={courseOpen?.fromDay ?? null}
        onBack={() => {
          setDayOpen(courseOpen?.fromDay ?? null);
          setCourseOpen(null);
        }}
        onClose={() => setCourseOpen(null)}
        onResolve={(row) => {
          setCourseOpen(null);
          setResolveRow(row);
        }}
        onEdit={(sessionId, names) => {
          setCourseOpen(null);
          setEditCourse({ sessionId, names });
        }}
        onFindSub={(target) => {
          setCourseOpen(null);
          setFindSub(target);
        }}
      />
      <FindSubstituteDrawer target={findSub} onClose={() => setFindSub(null)} />
      <AdminEditCourseDrawer
        open={!!editCourse}
        onClose={() => setEditCourse(null)}
        companyId={companyId}
        studios={studios}
        sessionId={editCourse?.sessionId ?? null}
        knownNames={editCourse?.names}
      />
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

/** Überfällig oder heute schon begonnen: Admins tragen den Plan-Termin für die Trainer:in ein. */
function resolvableRow(group: CourseGroup): MonitoringRow | undefined {
  return group.rows.find(
    (r) =>
      r.course_plan_slot_id &&
      (r.status === "overdue" ||
        (r.status === "planned" && hasCourseStarted(r.course_date, formatTimeShort(r.start_time)))),
  );
}

const TONE: Record<MonitoringStatus, CalendarTone> = {
  completed: "completed",
  overdue: "overdue",
  planned: "planned",
  cancelled: "cancelled",
  not_given: "cancelled",
};

/** Personen eines Kurses alphabetisch, alle gleichwertig (Team Teach ohne „Leitung“). */
function sortedPeople(group: CourseGroup) {
  return group.people
    .map((p) => ({ ...p, label: p.name || p.email || t.courses.openTrainer }))
    .sort((a, b) => Number(a.absent) - Number(b.absent) || a.label.localeCompare(b.label, "de"));
}

function groupToEntry(group: CourseGroup): CalendarEntry {
  const row = group.main;
  const people = sortedPeople(group);
  const present = people.filter((p) => !p.absent);
  const name = courseName(row);
  const participants = groupParticipants(group);
  const pending = group.rows.find((r) => r.pending_substitute_name)?.pending_substitute_name;
  return {
    key: group.key,
    date: row.course_date,
    start: formatTimeShort(row.start_time),
    end: formatTimeShort(row.end_time),
    studioId: row.studio_id,
    studioName: row.studio_name,
    name,
    who: (present.length ? present : people).map((p) => p.label.split(" ")[0]).join(" · "),
    accentKey: row.course_type_id ?? row.session_id ?? "special",
    tone: TONE[group.status],
    struck: group.status === "cancelled" || group.status === "not_given",
    substitution: group.rows.some((r) => r.is_substitution),
    pendingSubstitution: !!pending,
    participants,
    tooltip: [
      `${formatTimeShort(row.start_time)}–${formatTimeShort(row.end_time)} ${name} · ${row.studio_name}`,
      people.map((p) => p.label).join(", "),
      pending ? `${t.monitoring.pendingSubstitutionBadge}: ${pending}` : null,
      `${t.monitoring.status[group.status]}${participants != null ? ` · ${participants} ${t.monitoring.colParticipants}` : ""}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

function dayDescription(entries: CalendarEntry[]): string {
  const studioCount = new Set(entries.map((e) => e.studioId)).size;
  const base = coursesCountLabel(entries.length);
  return studioCount > 1 ? `${base} ${fillTemplate(t.courseCalendar.inStudios, { count: studioCount })}` : base;
}

/** Status-Tags mit Anzahl über der Tagesliste. */
function DaySummary({ groups }: { groups: CourseGroup[] }) {
  const counts = new Map<MonitoringStatus, number>();
  for (const g of groups) counts.set(g.status, (counts.get(g.status) ?? 0) + 1);
  if (!counts.size) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {(["completed", "overdue", "planned", "cancelled", "not_given"] as const)
        .filter((s) => counts.get(s))
        .map((s) => (
          <StatusTag key={s} color={STATUS_COLOR[s]}>
            {t.monitoring.status[s]} {counts.get(s)}
          </StatusTag>
        ))}
    </div>
  );
}

/** Kursdetail in der Seitenleiste (Kalender): Status, alle Trainer:innen gleichwertig, Angaben. */
function AdminCourseDrawer({
  group,
  fromDay,
  onBack,
  onClose,
  onResolve,
  onEdit,
  onFindSub,
}: {
  group: CourseGroup | null;
  fromDay: string | null;
  onBack: () => void;
  onClose: () => void;
  onResolve: (row: MonitoringRow) => void;
  /** Gegebenen Kurs bearbeiten (Admin-Seitenleiste „Kurs bearbeiten“). */
  onEdit: (sessionId: string, names: Record<string, string>) => void;
  /** Geplanter Kurs aus dem Kursplan: „Vertretung finden“ (ausschreiben oder bestimmte Person fragen). */
  onFindSub: (target: FindSubstituteTarget) => void;
}) {
  const C = t.courseCalendar;
  const row = group?.main;
  const people = group ? sortedPeople(group) : [];
  const resolvable = group ? resolvableRow(group) : undefined;
  // Bearbeiten: gegebener Kurs mit eigenem Eintrag (bei Team Teach der Eintrag der ersten Person).
  const editable = group?.status === "completed" ? group.rows.find((r) => r.status === "completed" && r.session_id) : undefined;
  const notes = group ? [...new Set(group.rows.map((r) => r.notes).filter(Boolean))].join(" · ") : "";
  const loggedBy = group ? [...new Set(group.rows.map((r) => r.logged_by_name).filter(Boolean))].join(", ") : "";
  const participants = group ? groupParticipants(group) : null;
  const pending = group?.rows.find((r) => r.pending_substitute_name)?.pending_substitute_name;
  // Vertretung finden: geplanter Termin aus dem Kursplan (mit Format), heute oder später, noch ohne Vertretung.
  const findSubRow =
    row &&
    row.status === "planned" &&
    row.course_plan_slot_id &&
    row.course_type_id &&
    row.trainer_id &&
    !row.is_substitution &&
    !pending &&
    row.course_date >= toLocalISO(new Date())
      ? row
      : undefined;
  return (
    <Drawer
      open={!!group}
      onClose={onClose}
      title={row ? courseName(row) : ""}
      description={
        row
          ? `${formatDateDE(row.course_date)}, ${formatTimeShort(row.start_time)} – ${formatTimeShort(row.end_time)}`
          : undefined
      }
    >
      {group && row && (
        <div className="space-y-5" data-testid="admin-course-detail">
          {fromDay && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              {fillTemplate(C.backToDay, { day: formatShortDayMonth(fromDay) })}
            </button>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusTag color={STATUS_COLOR[group.status]}>{t.monitoring.status[group.status]}</StatusTag>
            {group.rows.some((r) => r.is_substitution) && (
              <StatusTag color={STATUS_COLOR.substitution}>{t.trainer.substitutionBadge}</StatusTag>
            )}
            {row.is_ad_hoc && (
              <Badge variant="outline" className="text-[11px]">
                {t.trainer.adHocBadge}
              </Badge>
            )}
            {pending && (
              <Badge className="bg-warning-bg text-[11px] text-warning">
                {t.monitoring.pendingSubstitutionBadge}: {pending}
              </Badge>
            )}
          </div>
          {resolvable && (
            <Button type="button" className="gap-1.5" onClick={() => onResolve(resolvable)}>
              <CheckCheck className="size-4" />
              {t.resolveOverdue.action}
            </Button>
          )}
          {findSubRow && (
            <Button
              type="button"
              variant="outline"
              className="gap-1.5"
              onClick={() =>
                onFindSub({
                  slotId: findSubRow.course_plan_slot_id!,
                  date: findSubRow.course_date,
                  startTime: findSubRow.start_time,
                  endTime: findSubRow.end_time,
                  courseName: courseName(findSubRow),
                  studioName: findSubRow.studio_name,
                  trainerId: findSubRow.trainer_id!,
                  trainerName: findSubRow.trainer_name ?? findSubRow.trainer_email ?? "",
                })
              }
              data-testid="admin-course-find-sub"
            >
              <Repeat className="size-4" />
              {t.notify.findSub.action}
            </Button>
          )}
          {editable?.session_id && (
            <Button
              type="button"
              variant="outline"
              className="gap-1.5"
              onClick={() =>
                onEdit(
                  editable.session_id!,
                  Object.fromEntries(
                    group.rows
                      .filter((r) => r.trainer_id && r.trainer_name)
                      .map((r) => [r.trainer_id!, r.trainer_name!]),
                  ),
                )
              }
              data-testid="admin-course-edit"
            >
              <Pencil className="size-4" />
              {t.editCourse.edit}
            </Button>
          )}
          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-muted-foreground">
              {people.length > 1 ? fillTemplate(C.trainersMany, { count: people.length }) : C.trainerOne}
            </h3>
            <div className="space-y-2">
              {people.map((p, i) => (
                <div key={i} className="flex items-center gap-2.5">
                  <ListAvatar
                    initials={p.trainerId || p.name ? getInitials(p.name, p.email) : "?"}
                    className={cn("size-9 bg-accent text-accent-foreground", p.absent && "opacity-50")}
                  />
                  <span className="min-w-0">
                    <span className={cn("block font-semibold", p.absent && "text-muted-foreground line-through")}>
                      {p.label}
                    </span>
                    <span className="block text-[13px] text-muted-foreground">
                      {p.absent
                        ? t.monitoring.absentTag
                        : p.row.trainer_id === p.trainerId && p.row.is_substitution && p.row.scheduled_trainer_name
                          ? `${t.trainer.substitutionFor} ${p.row.scheduled_trainer_name}`
                          : group.isTeamTeach
                            ? C.roleTeamTeach
                            : C.roleTrainer}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </section>
          <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{C.factStudio}</dt>
            <dd>{row.studio_name}</dd>
            <dt className="text-muted-foreground">{C.factCourseType}</dt>
            <dd>{row.course_type_name ?? row.slot_title ?? t.plans.specialDefaultTitle}</dd>
            <dt className="text-muted-foreground">{C.factParticipants}</dt>
            <dd className="tabular-nums">{participants ?? "–"}</dd>
            <dt className="text-muted-foreground">{C.factNotes}</dt>
            <dd>{notes || "–"}</dd>
            {loggedBy && (
              <>
                <dt className="text-muted-foreground">{C.factLoggedBy}</dt>
                <dd>{fillTemplate(t.resolveOverdue.loggedBy, { name: loggedBy })}</dd>
              </>
            )}
          </dl>
        </div>
      )}
    </Drawer>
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
  const resolvable = resolvableRow(group);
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
    <ListRow selected={selected} className="h-[42px]">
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
                small
                initials={initials(p)}
                className={cn(
                  "bg-accent text-accent-foreground",
                  group.isTeamTeach && "ring-2 ring-card",
                  // Wenig Überlappung, damit beide Initialen lesbar bleiben.
                  i > 0 && "-ml-1.5",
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
      <ListCell fill title={details || undefined}>
        {details && (
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <MessageSquare className="size-3.5 shrink-0" aria-label={t.listSchema.courses.notesHint} />
            <span className="min-w-0 truncate">{details}</span>
          </span>
        )}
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
    </ListRow>
  );
}
