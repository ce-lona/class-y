"use client";

import { useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  getRange,
  isoWeek,
  mondayOf,
  periodContaining,
  periodLabel,
  periodStart,
  widestPeriodLabel,
  type Period,
  type PeriodUnit,
} from "@/lib/period";
import { toLocalISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DateInput } from "@/components/ui/date-input";
import { t } from "@/i18n";

export type StepUnit = Exclude<PeriodUnit, "custom">;

const units: { value: StepUnit; label: string }[] = [
  { value: "day", label: t.period.day },
  { value: "week", label: t.period.week },
  { value: "month", label: t.period.month },
  { value: "quarter", label: t.period.quarter },
  { value: "year", label: t.period.year },
];

const buttonClass =
  "grid h-7 min-w-7 place-items-center rounded-md px-1.5 text-sm font-semibold text-foreground/80 transition-colors hover:bg-muted";

/**
 * Zeitraum-Steuerung: ‹ › zum Blättern
 * (unbegrenzt) und ein Klick aufs Label öffnet die Auswahl (Kalender, KW, Monat, Quartal, Jahr).
 * Das Label hat je Einheit eine feste Breite, damit Pfeile und „Heute“ beim Blättern nicht springen.
 * Rechts daneben der Umschalter Tag | Woche | Monat | Quartal | Jahr, damit er nicht mitwandert.
 */
export function PeriodControl({
  value,
  onChange,
  className,
  allowedUnits,
}: {
  value: Period;
  onChange: (period: Period) => void;
  className?: string;
  /** Nur diese Einheiten anbieten (z. B. Kalender: Tag, Woche, Monat). */
  allowedUnits?: StepUnit[];
}) {
  const [open, setOpen] = useState(false);

  function changeUnit(unit: StepUnit) {
    // Beim Wechsel der Einheit den Zeitraum behalten, der den aktuellen Start enthält.
    const start = periodStart(value);
    const today = new Date();
    const inCurrent = value.unit !== "custom" && value.offset === 0;
    onChange(inCurrent ? { unit, offset: 0 } : periodContaining(unit, start, today));
  }

  function startCustom() {
    const range = getRange(value);
    onChange({ unit: "custom", offset: 0, from: range.from, to: range.to });
    setOpen(false);
  }

  return (
    <div
      role="group"
      aria-label={t.period.label}
      data-testid="period-control"
      className={cn(
        "inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-border bg-card p-0.5",
        className,
      )}
    >
      {value.unit === "custom" ? (
        <>
          <DateInput
            aria-label={t.period.from}
            value={value.from ?? ""}
            onChange={(iso) => iso && onChange({ ...value, from: iso })}
            className="w-36 [&_input]:h-7 [&_input]:rounded-md [&_input]:text-sm"
          />
          <span className="px-1 text-sm text-muted-foreground">–</span>
          <DateInput
            aria-label={t.period.to}
            value={value.to ?? ""}
            min={value.from}
            onChange={(iso) => iso && onChange({ ...value, to: iso })}
            className="w-36 [&_input]:h-7 [&_input]:rounded-md [&_input]:text-sm"
          />
        </>
      ) : (
        <>
          <button
            type="button"
            aria-label={t.period.prev}
            onClick={() => onChange({ ...value, offset: value.offset - 1 })}
            className={buttonClass}
          >
            <ChevronLeft className="size-4" />
          </button>
          <Popover.Root open={open} onOpenChange={setOpen}>
            <Popover.Trigger
              aria-label={t.period.pick}
              className="inline-grid h-7 place-items-center rounded-md px-2 text-sm font-bold whitespace-nowrap tabular-nums transition-colors hover:bg-muted data-[popup-open]:bg-muted"
            >
              {/* Unsichtbarer Platzhalter mit der größten Breite je Einheit: hält die Breite fest. */}
              <span aria-hidden className="invisible col-start-1 row-start-1">
                {widestPeriodLabel(value.unit)}
              </span>
              <span className="col-start-1 row-start-1" data-testid="period-label">
                {periodLabel(value)}
              </span>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner sideOffset={6} align="center" className="isolate z-50">
                <Popover.Popup className="w-72 origin-(--transform-origin) rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
                  <PeriodPicker
                    value={value}
                    onPick={(p) => {
                      onChange(p);
                      setOpen(false);
                    }}
                  />
                  {!allowedUnits && (
                    <button
                      type="button"
                      onClick={startCustom}
                      className="mt-3 w-full rounded-md border-t border-border pt-2 text-left text-sm text-muted-foreground hover:text-foreground"
                    >
                      {t.period.customHint}
                    </button>
                  )}
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
          <button
            type="button"
            aria-label={t.period.next}
            onClick={() => onChange({ ...value, offset: value.offset + 1 })}
            className={buttonClass}
          >
            <ChevronRight className="size-4" />
          </button>
          {/* Immer da (nur unsichtbar bei heute), damit nichts nachrückt. */}
          <button
            type="button"
            onClick={() => onChange({ ...value, offset: 0 })}
            className={cn(buttonClass, value.offset === 0 && "invisible")}
            aria-hidden={value.offset === 0}
            tabIndex={value.offset === 0 ? -1 : undefined}
          >
            {t.period.today}
          </button>
        </>
      )}
      <div className="inline-flex items-center gap-0.5 rounded-md bg-muted p-0.5">
        {units.filter((u) => !allowedUnits || allowedUnits.includes(u.value)).map((u) => {
          const active = value.unit === u.value;
          return (
            <button
              key={u.value}
              type="button"
              aria-pressed={active}
              onClick={() => changeUnit(u.value)}
              className={cn(
                "h-6 rounded px-2 text-sm font-semibold transition-colors",
                active
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {u.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Auswahl im Popover ─────────────────────────────────────────── */

function PeriodPicker({ value, onPick }: { value: Period; onPick: (p: Period) => void }) {
  const unit = value.unit as StepUnit;
  const selected = periodStart(value);
  if (unit === "day" || unit === "week") {
    return <CalendarPicker unit={unit} selected={selected} onPick={onPick} />;
  }
  if (unit === "month" || unit === "quarter") {
    return <MonthPicker unit={unit} selected={selected} onPick={onPick} />;
  }
  return <YearPicker selected={selected} onPick={onPick} />;
}

function PickerHeader({
  title,
  prevLabel,
  nextLabel,
  onPrev,
  onNext,
}: {
  title: string;
  prevLabel: string;
  nextLabel: string;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <button type="button" aria-label={prevLabel} onClick={onPrev} className={buttonClass}>
        <ChevronLeft className="size-4" />
      </button>
      <span className="text-sm font-bold tabular-nums">{title}</span>
      <button type="button" aria-label={nextLabel} onClick={onNext} className={buttonClass}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

const cellBase = "h-8 rounded-md text-sm tabular-nums transition-colors";
const cellSelected = "bg-primary text-primary-foreground font-semibold";

function CalendarPicker({
  unit,
  selected,
  onPick,
}: {
  unit: "day" | "week";
  selected: Date;
  onPick: (p: Period) => void;
}) {
  const [cursor, setCursor] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  const todayIso = toLocalISO(new Date());
  const selectedIso = toLocalISO(selected);
  const firstMonday = mondayOf(cursor);
  const weeks = Array.from({ length: 6 }, (_, w) =>
    Array.from(
      { length: 7 },
      (_, d) => new Date(firstMonday.getFullYear(), firstMonday.getMonth(), firstMonday.getDate() + w * 7 + d),
    ),
  );
  const weekdays = [1, 2, 3, 4, 5, 6, 7] as const;
  const isWeek = unit === "week";

  return (
    <div>
      <PickerHeader
        title={`${t.period.months[cursor.getMonth()]} ${cursor.getFullYear()}`}
        prevLabel={t.period.prevMonth}
        nextLabel={t.period.nextMonth}
        onPrev={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
        onNext={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
      />
      <div className={cn("grid gap-0.5 text-center", isWeek ? "grid-cols-8" : "grid-cols-7")}>
        {isWeek && <span className="text-xs text-muted-foreground">{t.period.weekShort}</span>}
        {weekdays.map((d) => (
          <span key={d} className="text-xs text-muted-foreground">
            {t.plans.weekdaysShort[d]}
          </span>
        ))}
      </div>
      <div className="mt-1 space-y-0.5">
        {weeks.map((days) => {
          const mondayIso = toLocalISO(days[0]);
          if (isWeek) {
            const active = mondayIso === selectedIso;
            return (
              <button
                key={mondayIso}
                type="button"
                onClick={() => onPick(periodContaining("week", days[0]))}
                className={cn(
                  "grid w-full grid-cols-8 gap-0.5 rounded-md text-center",
                  active ? cellSelected : "hover:bg-muted",
                )}
              >
                <span className={cn(cellBase, "grid place-items-center text-xs font-semibold", !active && "text-muted-foreground")}>
                  {isoWeek(days[0])}
                </span>
                {days.map((day) => (
                  <span
                    key={day.getTime()}
                    className={cn(
                      cellBase,
                      "grid place-items-center",
                      !active && day.getMonth() !== cursor.getMonth() && "text-muted-foreground/60",
                      toLocalISO(day) === todayIso && "underline underline-offset-4",
                    )}
                  >
                    {day.getDate()}
                  </span>
                ))}
              </button>
            );
          }
          return (
            <div key={mondayIso} className="grid grid-cols-7 gap-0.5">
              {days.map((day) => {
                const iso = toLocalISO(day);
                const active = iso === selectedIso;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => onPick(periodContaining("day", day))}
                    className={cn(
                      cellBase,
                      active ? cellSelected : "hover:bg-muted",
                      !active && day.getMonth() !== cursor.getMonth() && "text-muted-foreground/60",
                      !active && iso === todayIso && "ring-1 ring-primary ring-inset",
                    )}
                  >
                    {day.getDate()}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MonthPicker({
  unit,
  selected,
  onPick,
}: {
  unit: "month" | "quarter";
  selected: Date;
  onPick: (p: Period) => void;
}) {
  const [year, setYear] = useState(selected.getFullYear());
  const now = new Date();
  const items =
    unit === "month"
      ? t.period.months.map((name, m) => ({ label: name.slice(0, 3), month: m }))
      : [0, 1, 2, 3].map((q) => ({ label: `Q${q + 1}`, month: q * 3 }));

  return (
    <div>
      <PickerHeader
        title={String(year)}
        prevLabel={t.period.prevYear}
        nextLabel={t.period.nextYear}
        onPrev={() => setYear(year - 1)}
        onNext={() => setYear(year + 1)}
      />
      <div className={cn("grid gap-1", unit === "month" ? "grid-cols-3" : "grid-cols-2")}>
        {items.map((it) => {
          const active = year === selected.getFullYear() && it.month === selected.getMonth();
          const span = unit === "month" ? 1 : 3;
          const isNow =
            year === now.getFullYear() && now.getMonth() >= it.month && now.getMonth() < it.month + span;
          return (
            <button
              key={it.month}
              type="button"
              onClick={() => onPick(periodContaining(unit, new Date(year, it.month, 1), now))}
              className={cn(
                cellBase,
                "h-9",
                active ? cellSelected : "hover:bg-muted",
                !active && isNow && "ring-1 ring-primary ring-inset",
              )}
            >
              {it.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function YearPicker({ selected, onPick }: { selected: Date; onPick: (p: Period) => void }) {
  const [first, setFirst] = useState(selected.getFullYear() - 4);
  const now = new Date();
  const years = Array.from({ length: 12 }, (_, i) => first + i);

  return (
    <div>
      <PickerHeader
        title={`${years[0]}–${years[years.length - 1]}`}
        prevLabel={t.period.prevYears}
        nextLabel={t.period.nextYears}
        onPrev={() => setFirst(first - 12)}
        onNext={() => setFirst(first + 12)}
      />
      <div className="grid grid-cols-3 gap-1">
        {years.map((y) => {
          const active = y === selected.getFullYear();
          return (
            <button
              key={y}
              type="button"
              onClick={() => onPick(periodContaining("year", new Date(y, 0, 1), now))}
              className={cn(
                cellBase,
                "h-9",
                active ? cellSelected : "hover:bg-muted",
                !active && y === now.getFullYear() && "ring-1 ring-primary ring-inset",
              )}
            >
              {y}
            </button>
          );
        })}
      </div>
    </div>
  );
}
