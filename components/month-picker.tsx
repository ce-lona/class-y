"use client";

import { useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMonth, monthOf, shiftMonth } from "@/lib/billingExport";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

export type MonthStatus = "billed" | "current" | "open";

const STATUS_CLASS: Record<MonthStatus, string> = {
  billed: "text-success",
  current: "text-primary",
  open: "text-muted-foreground",
};

/**
 * Monatsauswahl `‹ November 2026 ›`: Pfeile blättern einen Monat, ein Klick auf den Monat öffnet
 * ein Jahresraster (Jahr mit ‹ › wechseln, 12 Monate als Kacheln). Monate außerhalb von
 * `min`…`max` (YYYY-MM-01) sind gesperrt und erklären sich. `monthStatus` zeigt je Kachel einen
 * kleinen Status; `onYearShown` meldet das sichtbare Jahr, damit der Aufrufer Status nachladen kann.
 */
export function MonthPicker({
  value,
  onChange,
  min,
  max = monthOf(new Date()),
  label = t.billing.monthLabel,
  monthStatus,
  indicator,
  onYearShown,
  className,
}: {
  value: string;
  onChange: (month: string) => void;
  min?: string;
  max?: string;
  label?: string;
  monthStatus?: (month: string) => MonthStatus | null;
  /** Punkt vor dem gewählten Monat: orange = noch etwas offen, grün = fertig. */
  indicator?: "open" | "done" | null;
  onYearShown?: (year: number) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(() => Number(value.slice(0, 4)));
  const prev = shiftMonth(value, -1);
  const next = shiftMonth(value, 1);
  const minYear = min ? Number(min.slice(0, 4)) : null;
  const maxYear = Number(max.slice(0, 4));

  function showYear(y: number) {
    setYear(y);
    onYearShown?.(y);
  }

  function reasonFor(month: string): string | null {
    if (month > max) return t.hints.monthFuture;
    if (min && month < min) return t.hints.monthBeforeStart;
    return null;
  }

  return (
    <div
      role="group"
      aria-label={label}
      data-testid="month-picker"
      className={cn("inline-flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5", className)}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t.period.prevMonth}
        disabled={!!reasonFor(prev)}
        disabledReason={reasonFor(prev)}
        onClick={() => onChange(prev)}
      >
        <ChevronLeft />
      </Button>
      <Popover.Root
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) showYear(Number(value.slice(0, 4)));
        }}
      >
        <Popover.Trigger
          aria-label={`${t.period.pickMonth}: ${formatMonth(value)}`}
          className="h-8 min-w-36 rounded-md px-2.5 text-sm font-bold whitespace-nowrap tabular-nums transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-[popup-open]:bg-muted"
          data-testid="month-picker-label"
        >
          <span className="inline-flex items-center justify-center gap-1.5">
            {indicator && (
              <span
                aria-hidden="true"
                title={indicator === "open" ? t.billingColumns.monthDotOpen : t.billingColumns.monthDotDone}
                className={cn("size-2 shrink-0 rounded-full", indicator === "open" ? "bg-warning" : "bg-success")}
                data-testid={`month-indicator-${indicator}`}
              />
            )}
            {formatMonth(value)}
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6} align="center" className="isolate z-50">
            <Popover.Popup
              aria-label={t.period.pickMonth}
              className="w-[min(18rem,calc(100vw-1rem))] origin-(--transform-origin) rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
            >
              <div className="mb-2 flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.period.prevYear}
                  disabled={minYear != null && year <= minYear}
                  disabledReason={t.hints.monthBeforeStart}
                  onClick={() => showYear(year - 1)}
                >
                  <ChevronLeft />
                </Button>
                <span className="text-sm font-bold tabular-nums" data-testid="month-picker-year">
                  {year}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.period.nextYear}
                  disabled={year >= maxYear}
                  disabledReason={t.hints.monthFuture}
                  onClick={() => showYear(year + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {t.period.months.map((name, i) => {
                  const month = `${year}-${String(i + 1).padStart(2, "0")}-01`;
                  const reason = reasonFor(month);
                  const active = month === value;
                  const status = reason ? null : (monthStatus?.(month) ?? null);
                  return (
                    <Button
                      key={month}
                      variant="ghost"
                      aria-label={[formatMonth(month), status && t.period.monthStatus[status]]
                        .filter(Boolean)
                        .join(", ")}
                      aria-pressed={active}
                      disabled={!!reason}
                      disabledReason={reason}
                      onClick={() => {
                        onChange(month);
                        setOpen(false);
                      }}
                      className={cn(
                        "h-12 flex-col gap-0 px-1 py-1 font-semibold",
                        active && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground",
                      )}
                      data-testid="month-picker-month"
                    >
                      <span className="text-sm">{name.slice(0, 3)}</span>
                      <span
                        className={cn(
                          "text-[0.6875rem] leading-tight font-medium",
                          active ? "text-primary-foreground/85" : status ? STATUS_CLASS[status] : "invisible",
                        )}
                      >
                        {status ? t.period.monthStatus[status] : "–"}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t.period.nextMonth}
        disabled={!!reasonFor(next)}
        disabledReason={reasonFor(next)}
        onClick={() => onChange(next)}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}
