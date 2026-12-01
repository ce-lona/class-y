"use client";

import { addMinutesToTime } from "@/lib/format";
import type { CourseType } from "@/lib/courseTypes";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/** Minuten zwischen zwei Uhrzeiten „HH:MM“ (negativ, wenn das Ende vor dem Beginn liegt). */
export function minutesBetween(start: string, end: string): number | null {
  const a = /^(\d{1,2}):(\d{2})/.exec(start);
  const b = /^(\d{1,2}):(\d{2})/.exec(end);
  if (!a || !b) return null;
  return Number(b[1]) * 60 + Number(b[2]) - (Number(a[1]) * 60 + Number(a[2]));
}

/**
 * Dauer, die beim Ändern des Beginns erhalten bleibt: die bisherige, solange sie gültig ist, sonst
 * der Standard des Kurstyps.
 */
export function keptDuration(
  courseType: Pick<CourseType, "durations" | "default_duration_min">,
  start: string,
  end: string,
): number {
  const current = minutesBetween(start, end);
  return current !== null && current > 0 ? current : courseType.default_duration_min;
}

/**
 * Dauer nach Wahl eines Kurstyps: die bisherige, wenn sie eins seiner Zeitformate ist, sonst sein
 * Standard.
 */
export function durationForCourseType(
  courseType: Pick<CourseType, "durations" | "default_duration_min">,
  start: string,
  end: string,
): number {
  const current = minutesBetween(start, end);
  return current !== null && courseType.durations.includes(current) ? current : courseType.default_duration_min;
}

/**
 * Dauer-Shortcuts (Variante A): die üblichen Kurslängen der Firma als Zahl-Chips („30 · 45 · 60“),
 * die Längen des gewählten Kurstyps hervorgehoben, die aktuelle Dauer aktiv. Weicht die Dauer von
 * allen Chips ab, steht sie als zusätzliche aktive Pill dahinter. Ein Klick setzt Ende = Beginn + Minuten.
 */
export function DurationChoice({
  courseType,
  courseTypes,
  startTime,
  endTime,
  onPick,
  className,
}: {
  courseType: Pick<CourseType, "durations"> | null | undefined;
  /** Alle Kurstypen der Firma bzw. des Studios: ihre Längen sind die Chips. */
  courseTypes: Pick<CourseType, "durations">[] | null | undefined;
  startTime: string;
  endTime: string;
  onPick: (endTime: string) => void;
  className?: string;
}) {
  const typeDurations = courseType?.durations ?? [];
  const lengths = [...new Set([...(courseTypes ?? []).flatMap((ct) => ct.durations), ...typeDurations])]
    .filter((m) => m > 0)
    .sort((a, b) => a - b);
  const current = startTime && endTime ? minutesBetween(startTime, endTime) : null;
  const custom = current !== null && current > 0 && !lengths.includes(current) ? current : null;
  const invalid = current !== null && current <= 0;

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="text-sm leading-none font-medium">{t.courseTypes.durationLabel}</div>
      <div role="group" aria-label={t.courseTypes.durationLabel} className="flex flex-wrap gap-1.5">
        {lengths.map((min) => {
          const selected = current === min;
          const ofType = typeDurations.includes(min);
          return (
            <button
              key={min}
              type="button"
              aria-pressed={selected}
              aria-label={`${min} ${t.courseTypes.minutesUnit}`}
              disabled={!startTime}
              onClick={() => onPick(addMinutesToTime(startTime, min))}
              className={cn(
                "inline-flex h-10 min-w-11 items-center justify-center rounded-full border px-2.5 text-sm font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:h-[34px]",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : ofType
                    ? "border-transparent bg-primary-50 text-primary-700 hover:bg-primary-100 dark:bg-primary-950/60 dark:text-primary-200"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {min}
            </button>
          );
        })}
        {custom !== null && (
          <span
            data-testid="duration-custom"
            aria-label={`${custom} ${t.courseTypes.minutesUnit}`}
            className="inline-flex h-10 min-w-11 items-center justify-center rounded-full border border-primary bg-primary px-2.5 text-sm font-semibold text-primary-foreground tabular-nums sm:h-[34px]"
          >
            {custom}
          </span>
        )}
      </div>
      {invalid ? (
        <p role="alert" className="text-xs text-destructive">{t.courseTypes.durationEndBeforeStart}</p>
      ) : current === null ? (
        <p className="text-xs text-muted-foreground">{t.courseTypes.durationHint}</p>
      ) : null}
    </div>
  );
}
