"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { formatDateDE, toLocalISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/*
 * Eigene Datums-/Monatsfelder statt <input type="date|month">: Die nativen Felder zeigen
 * Monatsnamen und Datumsformat in der Sprache des Browsers („October 2026“, „10/29/2026“),
 * nicht in der Sprache der Seite. Diese Felder sind immer deutsch.
 */

const months = t.period.months;
const weekdays = [1, 2, 3, 4, 5, 6, 7] as const;

export const fieldClass =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-card text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm";
const navButton =
  "grid size-7 place-items-center rounded-md text-foreground/80 transition-colors hover:bg-muted disabled:opacity-40";
const cell = "h-8 rounded-md text-sm tabular-nums transition-colors disabled:pointer-events-none disabled:opacity-35";
const cellSelected = "bg-primary text-primary-foreground font-semibold";
export const popupClass =
  "w-72 origin-(--transform-origin) rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95";

/** „29.10.2026“, „29.10.26“, „2026-10-29“ → „2026-10-29“; sonst null. */
export function parseDateInput(text: string): string | null {
  const s = text.trim();
  let y: number, m: number, d: number;
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (de) {
    d = Number(de[1]);
    m = Number(de[2]);
    y = Number(de[3].length === 2 ? `20${de[3]}` : de[3]);
  } else if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else {
    return null;
  }
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return toLocalISO(date);
}

function isoToDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function Header({
  title,
  titleLabel,
  onTitle,
  prevLabel,
  nextLabel,
  onPrev,
  onNext,
}: {
  title: string;
  titleLabel?: string;
  onTitle?: () => void;
  prevLabel: string;
  nextLabel: string;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <button type="button" aria-label={prevLabel} onClick={onPrev} className={navButton}>
        <ChevronLeft className="size-4" />
      </button>
      {onTitle ? (
        <button
          type="button"
          aria-label={titleLabel}
          onClick={onTitle}
          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-sm font-bold tabular-nums hover:bg-muted"
        >
          {title}
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </button>
      ) : (
        <span className="text-sm font-bold tabular-nums">{title}</span>
      )}
      <button type="button" aria-label={nextLabel} onClick={onNext} className={navButton}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

/** Jahr blättern, Monat anklicken. `value`/`onPick` im Format „YYYY-MM“. */
function MonthGrid({
  value,
  initialYear,
  onPick,
  min,
  max,
}: {
  value: string;
  initialYear: number;
  onPick: (ym: string) => void;
  min?: string;
  max?: string;
}) {
  const [year, setYear] = React.useState(initialYear);
  const now = new Date();
  return (
    <div>
      <Header
        title={String(year)}
        prevLabel={t.period.prevYear}
        nextLabel={t.period.nextYear}
        onPrev={() => setYear(year - 1)}
        onNext={() => setYear(year + 1)}
      />
      <div className="grid grid-cols-3 gap-1">
        {months.map((name, m) => {
          const ym = `${year}-${String(m + 1).padStart(2, "0")}`;
          const active = ym === value;
          const isNow = year === now.getFullYear() && m === now.getMonth();
          const disabled = (min && ym < min.slice(0, 7)) || (max && ym > max.slice(0, 7));
          return (
            <button
              key={m}
              type="button"
              aria-label={`${name} ${year}`}
              aria-pressed={active}
              disabled={!!disabled}
              onClick={() => onPick(ym)}
              className={cn(
                cell,
                "h-9",
                active ? cellSelected : "hover:bg-muted",
                !active && isNow && "ring-1 ring-primary ring-inset",
              )}
            >
              {name.slice(0, 3)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Monatskalender (auch einzeln nutzbar, z. B. im Modal „Datum“). `marked` = Punkt unter dem Tag. */
export function CalendarGrid({
  value,
  min,
  max,
  onPick,
  marked,
}: {
  value: string;
  min?: string;
  max?: string;
  onPick: (iso: string) => void;
  marked?: (iso: string) => boolean;
}) {
  return <DayGrid value={value} min={min} max={max} onPick={onPick} marked={marked} />;
}

function DayGrid({
  value,
  min,
  max,
  onPick,
  marked,
}: {
  value: string;
  min?: string;
  max?: string;
  onPick: (iso: string) => void;
  marked?: (iso: string) => boolean;
}) {
  const selected = isoToDate(value);
  const start = selected ?? isoToDate(min ?? "") ?? new Date();
  const [cursor, setCursor] = React.useState(() => new Date(start.getFullYear(), start.getMonth(), 1));
  const [view, setView] = React.useState<"days" | "months">("days");
  const todayIso = toLocalISO(new Date());

  if (view === "months") {
    const ym = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`;
    return (
      <MonthGrid
        value={ym}
        initialYear={cursor.getFullYear()}
        onPick={(picked) => {
          const [y, m] = picked.split("-").map(Number);
          setCursor(new Date(y, m - 1, 1));
          setView("days");
        }}
      />
    );
  }

  // Raster ab dem Montag vor (oder am) Monatsersten, 6 Wochen.
  const offset = (cursor.getDay() + 6) % 7;
  const days = Array.from(
    { length: 42 },
    (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), 1 - offset + i),
  );

  return (
    <div>
      <Header
        title={`${months[cursor.getMonth()]} ${cursor.getFullYear()}`}
        titleLabel={t.dateInput.pickYear}
        onTitle={() => setView("months")}
        prevLabel={t.period.prevMonth}
        nextLabel={t.period.nextMonth}
        onPrev={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
        onNext={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
      />
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {weekdays.map((d) => (
          <span key={d} className="text-xs text-muted-foreground">
            {t.plans.weekdaysShort[d]}
          </span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-0.5">
        {days.map((day) => {
          const iso = toLocalISO(day);
          const active = iso === value;
          const disabled = (min && iso < min) || (max && iso > max);
          return (
            <button
              key={iso}
              type="button"
              aria-label={formatDateDE(iso)}
              aria-pressed={active}
              disabled={!!disabled}
              onClick={() => onPick(iso)}
              className={cn(
                cell,
                active ? cellSelected : "hover:bg-muted",
                !active && day.getMonth() !== cursor.getMonth() && "text-muted-foreground/60",
                !active && iso === todayIso && "ring-1 ring-primary ring-inset",
                marked && "relative",
              )}
            >
              {day.getDate()}
              {marked?.(iso) && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full",
                    active ? "bg-primary-foreground" : "bg-primary",
                  )}
                />
              )}
            </button>
          );
        })}
      </div>
      {!(min && todayIso < min) && !(max && todayIso > max) && (
        <button
          type="button"
          onClick={() => onPick(todayIso)}
          className="mt-2 w-full border-t border-border pt-2 text-left text-sm text-muted-foreground hover:text-foreground"
        >
          {t.dateInput.today}
        </button>
      )}
    </div>
  );
}

type DateInputProps = Omit<
  React.ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "onChange" | "min" | "max"
> & {
  /** ISO-Datum „YYYY-MM-DD“ oder „“. */
  value: string;
  /** Liefert ein gültiges ISO-Datum oder „“, solange die Eingabe leer/unvollständig ist. */
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
};

/**
 * Datumsfeld auf Deutsch: Eingabe als „TT.MM.JJJJ“ (ISO wird auch verstanden) und daneben
 * ein Kalender-Popover. Wert nach außen immer ISO („YYYY-MM-DD“).
 */
export function DateInput({ value, onChange, min, max, className, onBlur, disabled, ...props }: DateInputProps) {
  const [text, setText] = React.useState(() => (value ? formatDateDE(value) : ""));
  const [open, setOpen] = React.useState(false);
  const lastEmitted = React.useRef(value);

  // Wert von außen (z.B. Formular-Reset) übernehmen, eigene Eingaben aber nicht überschreiben.
  React.useEffect(() => {
    if (value !== lastEmitted.current) {
      lastEmitted.current = value;
      setText(value ? formatDateDE(value) : "");
    }
  }, [value]);

  function emit(iso: string) {
    lastEmitted.current = iso;
    if (iso !== value) onChange(iso);
  }

  return (
    <div className={cn("relative", className)}>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={t.dateInput.placeholder}
        value={text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          emit(parseDateInput(e.target.value) ?? "");
        }}
        onBlur={(e) => {
          const iso = parseDateInput(text);
          if (iso) setText(formatDateDE(iso));
          onBlur?.(e);
        }}
        className={cn(fieldClass, "py-1.5 pr-10 pl-3 tabular-nums placeholder:text-muted-foreground")}
        {...props}
      />
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          aria-label={t.dateInput.openCalendar}
          disabled={disabled}
          className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-r-lg text-muted-foreground hover:text-foreground data-[popup-open]:text-foreground"
        >
          <CalendarDays className="size-4" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6} align="end" className="isolate z-50">
            <Popover.Popup className={popupClass}>
              <DayGrid
                value={value}
                min={min}
                max={max}
                onPick={(iso) => {
                  setText(formatDateDE(iso));
                  emit(iso);
                  setOpen(false);
                }}
              />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

type MonthInputProps = {
  id?: string;
  /** „YYYY-MM“ oder „“. */
  value: string;
  onChange: (ym: string) => void;
  /** Erlaubt „Kein Monat“ (Wert „“). */
  clearable?: boolean;
  min?: string;
  max?: string;
  disabled?: boolean;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

/** Monatsfeld auf Deutsch („Oktober 2026“) mit Monatsauswahl im Popover. Wert „YYYY-MM“. */
export function MonthInput({
  id,
  value,
  onChange,
  clearable,
  min,
  max,
  disabled,
  className,
  ...aria
}: MonthInputProps) {
  const [open, setOpen] = React.useState(false);
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  const label = match ? `${months[Number(match[2]) - 1]} ${match[1]}` : null;
  const year = match ? Number(match[1]) : new Date().getFullYear();

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        id={id}
        disabled={disabled}
        data-value={value}
        className={cn(
          fieldClass,
          "inline-flex items-center justify-between gap-2 px-3 text-left data-[popup-open]:border-ring",
          className,
        )}
        {...aria}
      >
        <span className={cn("truncate", !label && "text-muted-foreground")}>
          {label ?? (clearable ? t.dateInput.noMonth : t.dateInput.pickMonth)}
        </span>
        <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="isolate z-50">
          <Popover.Popup className={popupClass}>
            <MonthGrid
              value={value}
              initialYear={year}
              min={min}
              max={max}
              onPick={(ym) => {
                onChange(ym);
                setOpen(false);
              }}
            />
            {clearable && value && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className="mt-2 w-full border-t border-border pt-2 text-left text-sm text-muted-foreground hover:text-foreground"
              >
                {t.dateInput.clear}
              </button>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
