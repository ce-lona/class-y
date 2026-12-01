"use client";

import { useState } from "react";
import { AlertTriangle, Building2, Clock, MapPin } from "lucide-react";
import { fillTemplate, formatTimeShort, getCourseTypeAccent, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CourseTypeIcon } from "@/components/course-type-icon";
import { t } from "@/i18n";

/** Markierung im Bearbeiten-Modus (Kursplan-Version gegenüber der aktiven Version). */
export type SlotMarker = "new" | "changed";

export interface TimetableSlot {
  id: string;
  weekday: number;
  start_time: string;
  end_time: string;
  /** Bei Kursspecials optional (Format wird beim Eintragen gewählt). */
  course_type_id: string | null;
  course_type_name: string | null;
  /** Bei Kursspecials optional (wer den Kurs gibt, trägt ihn ein). */
  trainer_id: string | null;
  trainer_name: string | null;
  trainer_email: string | null;
  /** Team Teach im Plan: zweite Trainer:in, die den Kurs regelmäßig mitgibt. */
  team_teach_trainer_id?: string | null;
  team_teach_trainer_name?: string | null;
  team_teach_trainer_email?: string | null;
  is_special?: boolean;
  title?: string | null;
  studio_name?: string | null;
  company_name?: string | null;
  /** Für kombinierte Ansichten: Studio und ursprüngliche Slot-ID, um zum Bearbeiten zu springen. */
  studio_id?: string;
  source_slot_id?: string;
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function sortSlots(slots: TimetableSlot[]): TimetableSlot[] {
  return [...slots].sort((a, b) => {
    const startCmp = formatTimeShort(a.start_time).localeCompare(formatTimeShort(b.start_time));
    if (startCmp !== 0) return startCmp;
    return formatTimeShort(a.end_time).localeCompare(formatTimeShort(b.end_time));
  });
}

function SlotCard({
  slot,
  onEdit,
  isEditing,
  hideTrainer,
  marker,
  warning,
  specialLabel = t.plans.specialDefaultTitle,
}: {
  /** Name offener Kursslots in der Firma (Einstellung), Standard „Kursspecial“. */
  specialLabel?: string;
  slot: TimetableSlot;
  onEdit?: (slot: TimetableSlot) => void;
  isEditing?: boolean;
  hideTrainer?: boolean;
  marker?: SlotMarker;
  warning?: string;
}) {
  const accent = getCourseTypeAccent(slot.course_type_id ?? "special");
  const partnerName = slot.team_teach_trainer_id
    ? slot.team_teach_trainer_name || slot.team_teach_trainer_email || ""
    : "";
  const trainerName = slot.trainer_name || slot.trainer_email || t.plans.specialTrainerOpen;
  const displayName = partnerName ? `${trainerName} + ${partnerName}` : trainerName;
  const heading = slot.is_special
    ? slot.title || slot.course_type_name || specialLabel
    : (slot.course_type_name ?? "");

  return (
    <div
      className={cn(
        "group relative rounded-lg border border-border border-l-[3px] bg-background/60 p-2.5 transition-colors dark:bg-card/80",
        onEdit &&
          "cursor-pointer hover:border-primary-300 has-[[data-slot-edit]:focus-visible]:ring-2 has-[[data-slot-edit]:focus-visible]:ring-ring/60 dark:hover:border-primary-700",
        accent.border,
        slot.is_special && "border-dashed bg-primary-50/50 dark:bg-primary-950/30",
        marker === "new" && "border-dashed bg-success-bg/60 dark:bg-success-bg",
        marker === "changed" && "bg-link-500/8",
        isEditing && "ring-2 ring-primary ring-offset-1 ring-offset-card"
      )}
      data-marker={marker}
    >
      {/* Ganze Karte klickbar: unsichtbarer Button über der Karte (gültiges HTML, per Tab erreichbar). */}
      {onEdit && (
        <button
          type="button"
          data-slot-edit
          onClick={() => onEdit(slot)}
          aria-label={fillTemplate(t.plans.editSlotAria, {
            course: heading,
            day: t.plans.weekdays[slot.weekday as keyof typeof t.plans.weekdays] ?? "",
            time: `${formatTimeShort(slot.start_time)}–${formatTimeShort(slot.end_time)}`,
          })}
          aria-haspopup="dialog"
          title={t.plans.editSlot}
          className="absolute inset-0 z-10 rounded-lg outline-none"
        />
      )}
      <div className="flex items-center justify-between gap-1">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold tracking-tight text-muted-foreground tabular-nums">
          <Clock className="size-3 shrink-0" />
          <span className="whitespace-nowrap">
            {formatTimeShort(slot.start_time)} – {formatTimeShort(slot.end_time)}
          </span>
          {marker && (
            <span
              className={cn(
                "rounded px-1 text-[10px] font-bold",
                marker === "new" ? "bg-success-bg text-success" : "bg-link-500/12 text-link-600 dark:text-link-400"
              )}
            >
              {marker === "new" ? t.plans.markerNew : t.plans.markerChanged}
            </span>
          )}
        </span>
      </div>

      {/* Kursspecial-Hinweis nur, solange das Format offen ist. Mit Kurstyp sieht der Slot aus wie ein normaler Kurs. */}
      {slot.is_special && !slot.course_type_id && (
        <p className="mt-1 text-[10px] font-extrabold tracking-wide text-primary uppercase">
          {specialLabel}
        </p>
      )}
      <p className="mt-1 flex items-start gap-1.5 font-heading text-sm font-bold leading-snug text-foreground">
        <CourseTypeIcon
          courseTypeId={slot.course_type_id ?? "special"}
          name={slot.course_type_name ?? slot.title ?? ""}
          variant="plain"
          className="mt-0.5"
        />
        <span className="min-w-0">{heading}</span>
      </p>
      {slot.is_special && (
        <p className="mt-0.5 text-xs text-muted-foreground">
          {slot.course_type_name
            ? slot.title
              ? slot.course_type_name
              : null
            : t.plans.specialFormatOpen}
        </p>
      )}

      {hideTrainer && partnerName && (
        <p className="mt-1.5 truncate text-xs text-muted-foreground" data-testid="slot-team-teach">
          {t.plans.teamTeachPartner} {displayName}
        </p>
      )}

      {!hideTrainer && (
        <div className="mt-2 flex items-center gap-1.5">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-100 text-[10px] font-bold text-primary-700 dark:bg-primary-900/60 dark:text-primary-200">
            {slot.trainer_id ? getInitials(slot.trainer_name, slot.trainer_email ?? "") : "?"}
          </span>
          <span className="truncate text-xs text-muted-foreground">{displayName}</span>
        </div>
      )}

      {warning && (
        <p className="mt-1.5 flex items-start gap-1 text-[11.5px] leading-tight font-semibold text-destructive">
          <AlertTriangle className="mt-px size-3 shrink-0" />
          <span>{warning}</span>
        </p>
      )}

      {(slot.company_name || slot.studio_name) && (
        <div className="mt-2 space-y-0.5 border-t border-border/70 pt-1.5 text-[11px] text-muted-foreground">
          {slot.company_name && (
            <p className="flex items-center gap-1 truncate font-semibold text-foreground/85">
              <Building2 className="size-3 shrink-0 text-primary" />
              <span className="truncate">{slot.company_name}</span>
            </p>
          )}
          {slot.studio_name && (
            <p className="flex items-center gap-1 truncate">
              <MapPin className="size-3 shrink-0" />
              <span className="truncate">{slot.studio_name}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function WeeklyTimetable({
  slots,
  onEditSlot,
  editingSlotId,
  hideTrainer = false,
  markers,
  warnings,
  specialLabel,
  header,
}: {
  slots: TimetableSlot[];
  /** Klick auf einen Kurs (ganze Karte ist ein Button). */
  onEditSlot?: (slot: TimetableSlot) => void;
  editingSlotId?: string | null;
  hideTrainer?: boolean;
  markers?: Record<string, SlotMarker>;
  warnings?: Record<string, string>;
  /** Name offener Kursslots in der Firma (Einstellung „Offene Kursslots“). */
  specialLabel?: string;
  /** Optionale Kopfzeile innerhalb der Karte (z. B. Status und Aktionen des Plans). */
  header?: React.ReactNode;
}) {
  const firstDayWithSlots = WEEKDAYS.find((day) => slots.some((s) => s.weekday === day)) ?? 1;
  const [selectedDay, setSelectedDay] = useState<number>(firstDayWithSlots);

  const byDay = new Map<number, TimetableSlot[]>();
  for (const day of WEEKDAYS) {
    byDay.set(day, sortSlots(slots.filter((s) => s.weekday === day)));
  }

  const mobileDaySlots = byDay.get(selectedDay) ?? [];

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {header && <div className="border-b border-border">{header}</div>}
      {/* Desktop: 7-Spalten-Wochenplan (Mo–So) */}
      <div className="hidden lg:grid lg:grid-cols-7 lg:divide-x lg:divide-border">
        {WEEKDAYS.map((day) => {
          const daySlots = byDay.get(day) ?? [];
          return (
            <div key={day} className="flex min-w-0 flex-col">
              <div className="flex items-center justify-between gap-1 border-b border-border bg-muted/35 px-3 py-2.5">
                <span className="font-heading text-xs font-bold tracking-wide text-foreground uppercase">
                  {t.plans.weekdays[day]}
                </span>
                {daySlots.length > 0 && (
                  <span className="rounded-full bg-primary-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-primary-700 dark:bg-primary-900/60 dark:text-primary-200">
                    {daySlots.length}
                  </span>
                )}
              </div>

              <div className="flex min-h-[210px] flex-1 flex-col gap-2 p-2.5">
                {daySlots.length > 0 ? (
                  daySlots.map((slot) => (
                    <SlotCard
                      key={slot.id}
                      slot={slot}
                      onEdit={onEditSlot}
                      isEditing={editingSlotId === slot.id}
                      hideTrainer={hideTrainer}
                      marker={markers?.[slot.id]}
                      warning={warnings?.[slot.id]}
                      specialLabel={specialLabel}
                    />
                  ))
                ) : (
                  <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground/50">
                    —
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Mobile / Tablet: Tages-Tabs Mo–So */}
      <div className="lg:hidden">
        <div className="grid grid-cols-7 gap-1 border-b border-border bg-muted/35 p-2">
          {WEEKDAYS.map((day) => {
            const count = (byDay.get(day) ?? []).length;
            const active = selectedDay === day;
            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                className={cn(
                  "flex flex-col items-center justify-center gap-1 rounded-lg py-2 text-xs font-bold transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <span>{t.plans.weekdaysShort[day]}</span>
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    count === 0
                      ? "bg-transparent"
                      : active
                        ? "bg-primary-foreground"
                        : "bg-primary"
                  )}
                />
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5 p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-sm font-bold">
              {t.plans.weekdays[selectedDay as keyof typeof t.plans.weekdays]}
            </h3>
            <span className="text-xs text-muted-foreground">
              {mobileDaySlots.length}{" "}
              {mobileDaySlots.length === 1 ? t.plans.courseSingular : t.plans.coursesPerWeek}
            </span>
          </div>

          {mobileDaySlots.length > 0 ? (
            <div className="space-y-2.5">
              {mobileDaySlots.map((slot) => (
                <SlotCard
                  key={slot.id}
                  slot={slot}
                  onEdit={onEditSlot}
                  isEditing={editingSlotId === slot.id}
                  hideTrainer={hideTrainer}
                  marker={markers?.[slot.id]}
                  warning={warnings?.[slot.id]}
                />
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
              {t.plans.noCoursesOnDay}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
