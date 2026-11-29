"use client";

import { addMinutesToTime } from "@/lib/format";
import type { CourseType } from "@/lib/courseTypes";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

function minutesBetween(start: string, end: string): number | null {
  const a = /^(\d{2}):(\d{2})/.exec(start);
  const b = /^(\d{2}):(\d{2})/.exec(end);
  if (!a || !b) return null;
  return Number(b[1]) * 60 + Number(b[2]) - (Number(a[1]) * 60 + Number(a[2]));
}

/**
 * Dauer, die beim Ändern des Beginns erhalten bleiben soll: die bisher gewählte, wenn sie eins der
 * Zeitformate des Kurstyps ist, sonst der Standard.
 */
export function keptDuration(
  courseType: Pick<CourseType, "durations" | "default_duration_min">,
  start: string,
  end: string,
): number {
  const current = minutesBetween(start, end);
  return current !== null && courseType.durations.includes(current)
    ? current
    : courseType.default_duration_min;
}

/**
 * Zeitformate eines Kurstyps als Auswahl („45 Min. → 18:45“). Erscheint nur, wenn der Kurstyp
 * mehr als ein Format hat; ein Klick setzt die Endzeit.
 */
export function DurationChoice({
  courseType,
  startTime,
  endTime,
  onPick,
}: {
  courseType: Pick<CourseType, "durations" | "default_duration_min"> | null | undefined;
  startTime: string;
  endTime: string;
  onPick: (endTime: string) => void;
}) {
  if (!courseType || courseType.durations.length < 2 || !startTime) return null;
  const current = minutesBetween(startTime, endTime);
  return (
    <div role="group" aria-label={t.courseTypes.durationPick} className="flex flex-wrap gap-1.5">
      {courseType.durations.map((min) => {
        const end = addMinutesToTime(startTime, min);
        const selected = current === min;
        return (
          <button
            key={min}
            type="button"
            aria-pressed={selected}
            onClick={() => onPick(end)}
            className={cn(
              "inline-flex h-8 items-center rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors",
              selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {min} {t.courseTypes.minutesUnit} → {end}
          </button>
        );
      })}
    </div>
  );
}
