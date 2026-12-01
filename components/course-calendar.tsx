"use client";

import type { CSSProperties, ReactNode } from "react";
import { CalendarDays, Check, List, X } from "lucide-react";
import { fillTemplate, formatShortDayMonth, getCourseTypeAccent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Kalender der Kurse, gemeinsam für die Admin-Kursliste und „Meine Kurse“ (Trainer:innen):
 * - Woche: Studio × Tag (eine Zeile je Studio, eine Spalte je Tag); bei nur einem Studio ohne Studio-Spalte.
 * - Tag: Zeitraster mit Uhrzeiten links, eine Spalte je Studio.
 * - Monat: je Tag Anzahl, Statusbalken und bis zu drei Einträge (Handlungsbedarf zuerst), Rest „+N weitere“.
 * Einträge sind zweizeilig (Zeit + Kurs, darunter wer bzw. „mit …“/„für …“), der Farbstreifen zeigt den
 * Kurstyp, überfällige Einträge sind gelb hinterlegt.
 */

const C = t.courseCalendar;

export type CalendarUnit = "day" | "week" | "month";
export type CalendarTone = "completed" | "overdue" | "planned" | "cancelled";

export interface CalendarEntry {
  key: string;
  /** ISO-Datum */
  date: string;
  /** HH:MM */
  start: string;
  end: string;
  studioId: string;
  studioName: string;
  name: string;
  /** Zeile 2: Trainer:innen (Admins) bzw. „mit …“, „für …“ oder Studio (Trainer:innen). */
  who: string;
  /** Schlüssel für die Farbe des Kurstyps. */
  accentKey: string;
  tone: CalendarTone;
  /** Durchgestrichen (ausgefallen / nicht gegeben). */
  struck?: boolean;
  substitution?: boolean;
  pendingSubstitution?: boolean;
  participants?: number | null;
  tooltip?: string;
}

export interface CalendarStudio {
  id: string;
  name: string;
}

export interface CalendarDay {
  weekday: number;
  isoDate: string;
  isToday: boolean;
}

/** Texte, die bei Trainer:innen anders heißen (z. B. „zu bestätigen“ statt „überfällig“). */
export type CalendarAudience = "admin" | "trainer";

const weekdayShort = (wd: number) => t.plans.weekdaysShort[wd as keyof typeof t.plans.weekdaysShort];
const weekdayLong = (wd: number) => t.plans.weekdays[wd as keyof typeof t.plans.weekdays];
const isoWeekday = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`).getDay();
  return d === 0 ? 7 : d;
};
export const calendarDayTitle = (iso: string) => `${weekdayShort(isoWeekday(iso))} ${formatShortDayMonth(iso)}`;
export const calendarDayTitleLong = (iso: string) =>
  `${weekdayLong(isoWeekday(iso))}, ${formatShortDayMonth(iso)}${iso.slice(0, 4)}`;

export const coursesCountLabel = (n: number) =>
  n === 1 ? C.coursesCountOne : fillTemplate(C.coursesCount, { count: n });

function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

const byStart = (a: CalendarEntry, b: CalendarEntry) =>
  a.start.localeCompare(b.start) || a.studioName.localeCompare(b.studioName, "de");

/**
 * Kurze Studio-Namen ohne gemeinsamen Anfang („beneFit City Nord“ → „City Nord“) und ein Kürzel
 * aus den Anfangsbuchstaben („CN“).
 */
export function studioLabels(studios: CalendarStudio[]): Map<string, { short: string; abbr: string }> {
  const words = studios.map((s) => s.name.split(/\s+/));
  let common = 0;
  if (studios.length > 1) {
    while (
      words.every((w) => w.length > common + 1 && w[common] === words[0][common])
    ) {
      common += 1;
    }
  }
  const map = new Map<string, { short: string; abbr: string }>();
  studios.forEach((s, i) => {
    const rest = words[i].slice(common);
    const short = rest.join(" ") || s.name;
    const abbr =
      rest.length > 1
        ? rest
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase()
        : short.slice(0, 2).toUpperCase();
    map.set(s.id, { short, abbr });
  });
  return map;
}

/** Studios für Zeilen/Spalten: die übergebenen plus alle, die in den Einträgen vorkommen. */
function scopeStudios(studios: CalendarStudio[], entries: CalendarEntry[]): CalendarStudio[] {
  const out = [...studios];
  for (const e of entries) {
    if (!out.some((s) => s.id === e.studioId)) out.push({ id: e.studioId, name: e.studioName });
  }
  return out;
}

const toneClass: Record<CalendarTone, string> = {
  completed: "bg-background hover:bg-muted",
  cancelled: "bg-background hover:bg-muted",
  overdue: "bg-warning-bg hover:brightness-[0.97]",
  planned: "bg-card ring-1 ring-border ring-inset hover:bg-muted",
};

function StatusMark({ entry }: { entry: CalendarEntry }) {
  if (entry.pendingSubstitution) {
    return (
      <span className="shrink-0 text-[11px] font-bold text-warning" title={C.legendPendingSubstitution}>
        ↻?
      </span>
    );
  }
  if (entry.tone === "completed") return <Check className="size-3 shrink-0 text-success" strokeWidth={3} />;
  if (entry.tone === "overdue") return <span className="w-3 shrink-0 text-center text-[11px] font-extrabold text-warning">!</span>;
  if (entry.tone === "cancelled") return <X className="size-3 shrink-0 text-destructive" strokeWidth={3} />;
  return null;
}

function StudioBadge({ abbr, title }: { abbr: string; title: string }) {
  return (
    <span
      title={title}
      className="inline-flex h-4 min-w-[22px] shrink-0 items-center justify-center rounded bg-muted px-1 text-[10.5px] font-bold text-muted-foreground"
    >
      {abbr}
    </span>
  );
}

/** Ein Kurs im Kalender: Zeile 1 Zeit + Kurs + Status, Zeile 2 wer + TN. */
export function CalendarEntryButton({
  entry,
  onOpen,
  oneLine = false,
  studioAbbr,
  className,
  style,
}: {
  entry: CalendarEntry;
  onOpen: (key: string) => void;
  oneLine?: boolean;
  /** Studio-Kürzel anzeigen (nur, wo das Studio nicht schon aus Zeile/Spalte hervorgeht). */
  studioAbbr?: string | null;
  className?: string;
  style?: CSSProperties;
}) {
  const accent = getCourseTypeAccent(entry.accentKey);
  return (
    <button
      type="button"
      data-testid="calendar-entry"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(entry.key);
      }}
      title={entry.tooltip}
      style={style}
      className={cn(
        "block w-full min-w-0 rounded-md border-l-[3px] px-1.5 py-1 text-left text-foreground transition-colors",
        accent.border,
        toneClass[entry.tone],
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-1 text-[13px] leading-[17px]">
        <b className="shrink-0 tabular-nums">{entry.start}</b>
        <span
          className={cn(
            "min-w-0 flex-1 truncate font-semibold",
            entry.struck && "text-muted-foreground line-through",
          )}
        >
          {entry.name}
          {oneLine && entry.who && <span className="font-normal text-muted-foreground"> · {entry.who}</span>}
        </span>
        {studioAbbr && <StudioBadge abbr={studioAbbr} title={entry.studioName} />}
        <StatusMark entry={entry} />
      </span>
      {!oneLine && (
        <span className="mt-px flex min-w-0 items-center gap-1 text-xs leading-4 text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            {entry.substitution && "↻ "}
            {entry.who}
          </span>
          {entry.participants != null && <span className="shrink-0 tabular-nums">{entry.participants}</span>}
        </span>
      )}
    </button>
  );
}

function CountLabel({ entries }: { entries: CalendarEntry[] }) {
  const overdue = entries.filter((e) => e.tone === "overdue").length;
  return (
    <span className="text-xs font-semibold text-muted-foreground tabular-nums">
      {entries.length || ""}
      {overdue > 0 && <span className="text-warning"> · {overdue} !</span>}
    </span>
  );
}

/* ── Umschalter Liste | Kalender ─────────────────────────────── */

export function ViewToggle({
  value,
  onChange,
  className,
}: {
  value: "list" | "calendar";
  onChange: (v: "list" | "calendar") => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={C.viewLabel}
      className={cn("inline-flex rounded-lg border border-border bg-card p-0.5", className)}
    >
      {(
        [
          { key: "list", label: C.viewList, Icon: List },
          { key: "calendar", label: C.viewCalendar, Icon: CalendarDays },
        ] as const
      ).map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13.5px] font-semibold",
            value === key ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" />
          {label}
        </button>
      ))}
    </div>
  );
}

/* ── Studio-Umschalter und Legende über dem Kalender ─────────── */

export function CalendarLegend({
  studios,
  studioId,
  onStudio,
  audience,
}: {
  /** Auswahl „Alle Studios / …“; nur bei mehreren Studios sichtbar. */
  studios: CalendarStudio[];
  studioId: string;
  onStudio?: (id: string) => void;
  audience: CalendarAudience;
}) {
  const labels = studioLabels(studios);
  const trainer = audience === "trainer";
  const swatch = "inline-block h-2.5 w-3.5 rounded-[3px]";
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-[13px] text-muted-foreground" data-testid="calendar-legend">
      {onStudio && studios.length > 1 && (
        <div role="group" aria-label={C.studioSwitchLabel} className="mr-1.5 inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5">
          {[{ id: "all", label: C.allStudios }, ...studios.map((s) => ({ id: s.id, label: labels.get(s.id)?.short ?? s.name }))].map(
            (o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={studioId === o.id}
                onClick={() => onStudio(o.id)}
                className={cn(
                  "h-7 rounded-md px-2.5 text-[13px] font-semibold",
                  studioId === o.id ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {o.label}
              </button>
            ),
          )}
        </div>
      )}
      <span className="inline-flex items-center gap-1.5">
        <Check className="size-3 text-success" strokeWidth={3} />
        {trainer ? C.legendCompletedTrainer : C.legendCompleted}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className={cn(swatch, "bg-warning-bg ring-1 ring-warning/30")} />
        {trainer ? C.legendOverdueTrainer : C.legendOverdue}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className={cn(swatch, "bg-card ring-1 ring-border")} />
        {C.legendPlanned}
      </span>
      <span className="line-through">{trainer ? C.legendCancelledTrainer : C.legendCancelled}</span>
      <span>↻ {C.legendSubstitution}</span>
      <span>
        <b className="text-warning">↻?</b> {C.legendPendingSubstitution}
      </span>
    </div>
  );
}

/* ── Kalender ────────────────────────────────────────────────── */

export function CourseCalendar({
  unit,
  days,
  entries,
  studios,
  onOpen,
  onOpenDay,
  monthTwoLines = false,
  testId,
}: {
  unit: CalendarUnit;
  days: CalendarDay[];
  entries: CalendarEntry[];
  /** Studios im Blick (eine Zeile/Spalte je Studio, bei einem Studio ohne). */
  studios: CalendarStudio[];
  onOpen: (key: string) => void;
  /** Tag anklicken (Monat, Kopf der Woche): Tagesliste in der Seitenleiste. */
  onOpenDay: (iso: string) => void;
  /** Monat: Einträge zweizeilig (Trainer:innen), sonst einzeilig mit Studio-Kürzel. */
  monthTwoLines?: boolean;
  testId?: string;
}) {
  const scope = scopeStudios(studios, entries);
  const sorted = [...entries].sort(byStart);
  const byDay = new Map<string, CalendarEntry[]>();
  for (const e of sorted) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const dayEntries = (iso: string) => byDay.get(iso) ?? [];

  return (
    <div data-testid={testId}>
      {unit === "month" ? (
        <MonthGrid days={days} dayEntries={dayEntries} studios={scope} onOpen={onOpen} onOpenDay={onOpenDay} twoLines={monthTwoLines} />
      ) : unit === "day" ? (
        <TimeGrid day={days[0]} entries={dayEntries(days[0].isoDate)} studios={scope} onOpen={onOpen} />
      ) : (
        <StudioWeek days={days} dayEntries={dayEntries} studios={scope} onOpen={onOpen} onOpenDay={onOpenDay} />
      )}
    </div>
  );
}

function StudioWeek({
  days,
  dayEntries,
  studios,
  onOpen,
  onOpenDay,
}: {
  days: CalendarDay[];
  dayEntries: (iso: string) => CalendarEntry[];
  studios: CalendarStudio[];
  onOpen: (key: string) => void;
  onOpenDay: (iso: string) => void;
}) {
  const multi = studios.length > 1;
  const labels = studioLabels(studios);
  const rows: (CalendarStudio | null)[] = multi ? studios : [null];
  const cell = "min-w-0 border-b border-l border-border/60 p-1.5";
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <div
        className="grid"
        style={{
          gridTemplateColumns: multi ? `120px repeat(${days.length}, minmax(0, 1fr))` : `repeat(${days.length}, minmax(0, 1fr))`,
          minWidth: multi ? 1100 : 980,
        }}
      >
        {multi && <div className="border-b border-border" />}
        {days.map((d, i) => (
          <button
            key={d.isoDate}
            type="button"
            onClick={() => onOpenDay(d.isoDate)}
            title={fillTemplate(C.openDay, { day: calendarDayTitle(d.isoDate) })}
            className={cn(
              "flex items-baseline justify-between gap-1 border-b border-border px-2.5 py-2 text-left text-sm font-bold hover:bg-muted/60",
              (multi || i > 0) && "border-l border-l-border/60",
              d.isToday && "text-primary",
            )}
          >
            <span>{calendarDayTitle(d.isoDate)}</span>
            <CountLabel entries={dayEntries(d.isoDate)} />
          </button>
        ))}
        {rows.map((studio) => {
          const inRow = (iso: string) => dayEntries(iso).filter((e) => !studio || e.studioId === studio.id);
          return (
            <div key={studio?.id ?? "all"} className="contents">
              {studio && (
                <div className="flex flex-col gap-1 border-b border-border/60 p-2.5">
                  <span className="text-[13.5px] font-bold">{labels.get(studio.id)?.short ?? studio.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {coursesCountLabel(days.reduce((n, d) => n + inRow(d.isoDate).length, 0))}
                  </span>
                </div>
              )}
              {days.map((d, i) => (
                <div
                  key={d.isoDate}
                  className={cn(cell, "flex min-h-[90px] flex-col gap-[3px]", !multi && i === 0 && "border-l-0", d.isToday && "bg-primary/[0.04]")}
                >
                  {inRow(d.isoDate).map((e) => (
                    <CalendarEntryButton key={e.key} entry={e} onOpen={onOpen} />
                  ))}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const HOUR_PX = 64;

/**
 * Wie in Kalender-Apps: Kurse, die (fast) gleichzeitig beginnen (< 40 Min.), teilen sich die Breite.
 * Wer später beginnt, während andere noch laufen, wird eingerückt und liegt darüber.
 */
function layoutCascade(list: CalendarEntry[]) {
  const items = list
    .map((c) => ({ c, s: toMin(c.start), e: Math.max(toMin(c.end), toMin(c.start) + 15), left: 0, idx: 0, n: 1, z: 1 }))
    .sort((x, y) => x.s - y.s || y.e - x.e);
  const buckets: { s: number; e: number; depth: number; items: typeof items }[] = [];
  for (const it of items) {
    const b = buckets[buckets.length - 1];
    if (b && it.s - b.s < 40 && it.s < b.e) {
      b.items.push(it);
      b.e = Math.max(b.e, it.e);
    } else buckets.push({ s: it.s, e: it.e, depth: 0, items: [it] });
  }
  buckets.forEach((b, i) => {
    const running = buckets.slice(0, i).filter((o) => o.e > b.s);
    b.depth = running.length ? Math.max(...running.map((o) => o.depth)) + 1 : 0;
    const left = Math.min(b.depth * 14, 42);
    b.items.forEach((it, j) => {
      it.left = left;
      it.idx = j;
      it.n = b.items.length;
      it.z = b.depth + 1;
    });
  });
  return items;
}

function TimeGrid({
  day,
  entries,
  studios,
  onOpen,
}: {
  day: CalendarDay;
  entries: CalendarEntry[];
  studios: CalendarStudio[];
  onOpen: (key: string) => void;
}) {
  const labels = studioLabels(studios);
  const cols: (CalendarStudio | null)[] = studios.length > 1 ? studios : [null];
  let h0 = 7;
  let h1 = 21;
  if (entries.length) {
    h0 = Math.max(0, Math.floor(Math.min(...entries.map((e) => toMin(e.start))) / 60));
    h1 = Math.min(24, Math.ceil(Math.max(...entries.map((e) => Math.max(toMin(e.end), toMin(e.start) + 15))) / 60));
    if (h1 - h0 < 8) h1 = Math.min(24, h0 + 8);
  }
  const height = (h1 - h0) * HOUR_PX;
  const hours = Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i);
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const showNow = day.isToday && nowMin >= h0 * 60 && nowMin <= h1 * 60;

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <div className="grid" style={{ gridTemplateColumns: "52px minmax(0, 1fr)", minWidth: cols.length > 1 ? 900 : 520 }}>
        <div className="border-b border-border" />
        <div className="grid border-b border-border" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}>
          {cols.map((s) => {
            const list = entries.filter((e) => !s || e.studioId === s.id);
            return (
              <div key={s?.id ?? "all"} className="flex items-baseline justify-between gap-1 border-l border-border/60 px-2.5 py-2 text-sm font-bold">
                <span>{s ? (labels.get(s.id)?.short ?? s.name) : calendarDayTitle(day.isoDate)}</span>
                <CountLabel entries={list} />
              </div>
            );
          })}
        </div>
        <div className="relative my-2.5" style={{ height }}>
          {hours.map((h) => (
            <div
              key={h}
              className="absolute right-2 -translate-y-[7px] text-[11.5px] text-muted-foreground tabular-nums"
              style={{ top: (h - h0) * HOUR_PX }}
            >
              {h}:00
            </div>
          ))}
        </div>
        <div className="relative my-2.5 grid" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))`, height }}>
          {hours.map((h) => (
            <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-border/60" style={{ top: (h - h0) * HOUR_PX }} />
          ))}
          {cols.map((s) => {
            const list = entries.filter((e) => !s || e.studioId === s.id);
            return (
              <div key={s?.id ?? "all"} className={cn("relative border-l border-border/60", day.isToday && "bg-primary/[0.03]")}>
                {layoutCascade(list).map((it) => {
                  const top = ((it.s - h0 * 60) / 60) * HOUR_PX + 1;
                  const ht = Math.max(((it.e - it.s) / 60) * HOUR_PX - 3, 22);
                  return (
                    <CalendarEntryButton
                      key={it.c.key}
                      entry={it.c}
                      onOpen={onOpen}
                      oneLine={ht < 34}
                      className="absolute overflow-hidden shadow-[0_0_0_1.5px_var(--card)] hover:!z-20"
                      style={{
                        top,
                        height: ht,
                        zIndex: it.z,
                        left: `calc(${it.left}px + (100% - ${it.left}px) * ${it.idx} / ${it.n} + 2px)`,
                        width: `calc((100% - ${it.left}px) / ${it.n} - 4px)`,
                      }}
                    />
                  );
                })}
                {showNow && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-destructive/70"
                    style={{ top: ((nowMin - h0 * 60) / 60) * HOUR_PX }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MonthGrid({
  days,
  dayEntries,
  studios,
  onOpen,
  onOpenDay,
  twoLines,
}: {
  days: CalendarDay[];
  dayEntries: (iso: string) => CalendarEntry[];
  studios: CalendarStudio[];
  onOpen: (key: string) => void;
  onOpenDay: (iso: string) => void;
  twoLines: boolean;
}) {
  const labels = studioLabels(studios);
  const multi = studios.length > 1;
  const lead = days[0] ? days[0].weekday - 1 : 0;
  // Handlungsbedarf zuerst (überfällig, Vertretung angefragt), dann nach Uhrzeit.
  const prio = (e: CalendarEntry) => (e.tone === "overdue" ? 0 : e.pendingSubstitution ? 1 : 2);
  return (
    <div className="overflow-x-auto pb-1">
      <div className="mb-1.5 grid min-w-[760px] grid-cols-7 gap-1.5 px-1 text-xs font-bold tracking-wide text-muted-foreground uppercase">
        {[1, 2, 3, 4, 5, 6, 7].map((wd) => (
          <span key={wd}>{weekdayShort(wd)}</span>
        ))}
      </div>
      <div className="grid min-w-[760px] grid-cols-7 gap-1.5">
        {Array.from({ length: lead }, (_, i) => (
          <div key={`lead-${i}`} className="rounded-xl border border-dashed border-border/70" />
        ))}
        {days.map((d) => {
          const list = dayEntries(d.isoDate);
          const cnt = { completed: 0, overdue: 0, planned: 0, cancelled: 0 } as Record<CalendarTone, number>;
          for (const e of list) cnt[e.tone] += 1;
          const show = [...list].sort((a, b) => prio(a) - prio(b) || byStart(a, b)).slice(0, 3);
          return (
            <div
              key={d.isoDate}
              onClick={() => onOpenDay(d.isoDate)}
              className={cn(
                "flex min-h-[132px] min-w-0 cursor-pointer flex-col gap-1 rounded-xl border border-border bg-card p-1.5 hover:border-foreground/25",
                d.isToday && "border-primary ring-1 ring-primary ring-inset",
              )}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDay(d.isoDate);
                }}
                title={fillTemplate(C.openDay, { day: calendarDayTitle(d.isoDate) })}
                className="flex items-baseline justify-between px-0.5 text-left"
              >
                <span className="text-sm font-bold tabular-nums">{Number(d.isoDate.slice(8))}</span>
                <span className="text-xs font-semibold text-muted-foreground">{list.length ? coursesCountLabel(list.length) : ""}</span>
              </button>
              {list.length > 0 && (
                <>
                  <div className="flex h-1.5 gap-px overflow-hidden rounded-full bg-muted">
                    {cnt.completed > 0 && <i className="block bg-success/70" style={{ flex: cnt.completed }} />}
                    {cnt.overdue > 0 && <i className="block bg-warning" style={{ flex: cnt.overdue }} />}
                    {cnt.cancelled > 0 && <i className="block bg-destructive/60" style={{ flex: cnt.cancelled }} />}
                    {cnt.planned > 0 && <i className="block bg-muted-foreground/35" style={{ flex: cnt.planned }} />}
                  </div>
                  <div className="flex flex-wrap gap-x-2 px-0.5 text-xs font-semibold text-muted-foreground tabular-nums">
                    {cnt.completed > 0 && (
                      <span className="inline-flex items-center gap-0.5">
                        <Check className="size-3 text-success" strokeWidth={3} />
                        {cnt.completed}
                      </span>
                    )}
                    {cnt.overdue > 0 && <span className="text-warning">! {cnt.overdue}</span>}
                    {cnt.planned > 0 && <span>○ {cnt.planned}</span>}
                    {cnt.cancelled > 0 && <span className="text-destructive">✕ {cnt.cancelled}</span>}
                  </div>
                </>
              )}
              {show.map((e) => (
                <CalendarEntryButton
                  key={e.key}
                  entry={e}
                  onOpen={onOpen}
                  oneLine={!twoLines}
                  studioAbbr={!twoLines && multi ? (labels.get(e.studioId)?.abbr ?? null) : null}
                  className="py-0.5"
                />
              ))}
              {list.length > 3 && (
                <span className="mt-auto px-0.5 text-xs font-semibold text-primary">
                  {fillTemplate(C.more, { count: list.length - 3 })}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Tagesliste (Seitenleiste) ───────────────────────────────── */

/** Alle Kurse eines Tages, nach Studio gruppiert (bei mehreren Studios). */
export function CalendarDayList({
  entries,
  studios,
  onOpen,
  summary,
}: {
  entries: CalendarEntry[];
  studios: CalendarStudio[];
  onOpen: (key: string) => void;
  /** Status-Zusammenfassung oben (z. B. Tags). */
  summary?: ReactNode;
}) {
  const scope = scopeStudios(studios, entries);
  const labels = studioLabels(scope);
  const sorted = [...entries].sort(byStart);
  const groups: (CalendarStudio | null)[] = scope.length > 1 ? scope : [null];
  return (
    <div className="space-y-4" data-testid="calendar-day-list">
      {summary}
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">{C.noCourses}</p>
      ) : (
        groups.map((s) => {
          const list = sorted.filter((e) => !s || e.studioId === s.id);
          if (!list.length) return null;
          return (
            <div key={s?.id ?? "all"} className="space-y-1.5">
              {s && (
                <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                  {labels.get(s.id)?.short ?? s.name} · {list.length}
                </p>
              )}
              <div className="flex flex-col gap-1">
                {list.map((e) => (
                  <CalendarEntryButton key={e.key} entry={e} onOpen={onOpen} className="px-2 py-1.5" />
                ))}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
