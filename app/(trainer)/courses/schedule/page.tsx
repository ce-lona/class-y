"use client";

import { useState } from "react";
import { CalendarDays, CalendarRange, ChevronRight, List } from "lucide-react";
import { WeeklyTimetable, type TimetableSlot } from "@/components/weekly-timetable";
import { SelectPill } from "@/components/choice-pills";
import { FunnelIcon } from "@/components/list-page";
import { CourseTypeIcon } from "@/components/course-type-icon";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { MobileHeaderActions } from "@/components/app-shell/mobile-header-actions";
import { useActingUserId } from "@/hooks/useViewAs";
import { useTrainerStudioSlots } from "@/hooks/useCourseSessions";
import { hasCourseStarted, type TrainerStudioSlot } from "@/lib/courseSessions";
import { fillTemplate, formatShortDayMonth, formatTimeShort, getCourseTypeAccent, toLocalISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Anzeigename eines Slots: bei Kursspecials der Titel, sonst der Kurstyp. */
function slotName(sl: TrainerStudioSlot) {
  return sl.is_special ? sl.title || sl.course_type_name || t.plans.specialDefaultTitle : (sl.course_type_name ?? "");
}

/** Nächster Termin eines Wochentags ab heute (heute nur, wenn der Kurs noch nicht begonnen hat). */
function nextDate(weekday: number, startTime: string): string {
  const now = new Date();
  const todayWd = ((now.getDay() + 6) % 7) + 1;
  let diff = (weekday - todayWd + 7) % 7;
  if (diff === 0 && hasCourseStarted(toLocalISO(now), formatTimeShort(startTime))) diff = 7;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  return toLocalISO(d);
}

/**
 * Mein Stundenplan: nur die festen Kurse aus den Plänen (keine Erfassung hier, das geht über das
 * + bzw. „Meine Kurse“). Alle Studios, filterbar über die Pill „Studio“ (ab zwei Studios).
 * Handy: Liste der ganzen Woche oder Woche als Zeitraster mit Kursart-Icons; Tippen zeigt Infos.
 * Prototyp: design/prototypes/trainer-mobil.html.
 */
export default function TrainerSchedulePage() {
  const actingUserId = useActingUserId();
  const { data: studioSlots, isLoading } = useTrainerStudioSlots();

  const [companyFilter, setCompanyFilter] = useState<string>("all");
  const [studioFilter, setStudioFilter] = useState<string>("all");
  const [view, setView] = useState<"list" | "week">("list");
  const [openSlot, setOpenSlot] = useState<TrainerStudioSlot | null>(null);

  const ownSlots = (studioSlots ?? []).filter(
    (sl) =>
      sl.scheduled_trainer_id === actingUserId ||
      (!!actingUserId && sl.team_teach_trainer_id === actingUserId)
  );

  const companies = Array.from(
    new Map(ownSlots.map((sl) => [sl.company_id, sl.company_name])).entries()
  ).sort((a, b) => a[1].localeCompare(b[1], "de"));

  const studios = Array.from(
    new Map(
      ownSlots
        .filter((sl) => companyFilter === "all" || sl.company_id === companyFilter)
        .map((sl) => [sl.studio_id, sl.studio_name])
    ).entries()
  ).sort((a, b) => a[1].localeCompare(b[1], "de"));

  const visibleSlots = ownSlots
    .filter((sl) => {
      if (companyFilter !== "all" && sl.company_id !== companyFilter) return false;
      if (studioFilter !== "all" && sl.studio_id !== studioFilter) return false;
      return true;
    })
    .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));

  const filteredSlots: TimetableSlot[] = visibleSlots.map((sl) => ({
    id: sl.slot_id,
    weekday: sl.weekday,
    start_time: sl.start_time,
    end_time: sl.end_time,
    course_type_id: sl.course_type_id,
    course_type_name: sl.course_type_name,
    trainer_id: sl.scheduled_trainer_id,
    trainer_name: sl.scheduled_trainer_name,
    trainer_email: "",
    team_teach_trainer_id: sl.team_teach_trainer_id,
    team_teach_trainer_name: sl.team_teach_trainer_name,
    is_special: sl.is_special,
    title: sl.title,
    company_name: sl.company_name,
    studio_name: sl.studio_name,
  }));

  const countLabel = fillTemplate(
    visibleSlots.length === 1 ? t.trainer.schedulePerWeekOne : t.trainer.schedulePerWeek,
    { count: visibleSlots.length }
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 max-md:space-y-3">
      <div className="max-md:hidden">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.trainer.scheduleTitle}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t.trainer.scheduleSubtitle}</p>
      </div>

      <MobileHeaderActions>
        <div role="tablist" aria-label={t.trainer.viewLabel} className="inline-flex rounded-[9px] border border-border bg-card p-0.5">
          {(
            [
              { key: "list", label: t.trainer.viewList, Icon: List },
              { key: "week", label: t.trainer.scheduleViewWeek, Icon: CalendarDays },
            ] as const
          ).map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              aria-label={label}
              title={label}
              onClick={() => setView(key)}
              className={cn(
                "grid size-7 place-items-center rounded-[7px]",
                view === key ? "bg-accent text-accent-foreground" : "text-muted-foreground"
              )}
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </MobileHeaderActions>

      {/* Filter: alle Studios als Standard, Pill erst ab zwei Studios bzw. Firmen */}
      {(companies.length > 1 || studios.length > 1 || ownSlots.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="schedule-filters">
          {(companies.length > 1 || studios.length > 1) && (
            <FunnelIcon className="mr-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          {companies.length > 1 && (
            <SelectPill
              testId="schedule-filter-company"
              title={t.trainer.filterCompanyPill}
              placeholder={t.trainer.filterCompanyPill}
              allValue="all"
              value={companyFilter}
              onChange={(v) => {
                setCompanyFilter(v);
                setStudioFilter("all");
              }}
              options={[{ value: "all", label: t.trainer.allCompanies }, ...companies.map(([id, name]) => ({ value: id, label: name }))]}
            />
          )}
          {studios.length > 1 && (
            <SelectPill
              testId="schedule-filter-studio"
              title={t.trainer.filterStudioPill}
              placeholder={t.trainer.filterStudioPill}
              allValue="all"
              value={studioFilter}
              onChange={setStudioFilter}
              options={[
                { value: "all", label: t.trainer.allStudios, count: ownSlots.length },
                ...studios.map(([id, name]) => ({
                  value: id,
                  label: name,
                  count: ownSlots.filter((sl) => sl.studio_id === id).length,
                })),
              ]}
            />
          )}
          <span className="ml-auto text-[13px] text-muted-foreground tabular-nums md:ml-1">{countLabel}</span>
        </div>
      )}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      ) : filteredSlots.length > 0 ? (
        <>
          <div className="max-md:hidden">
            <WeeklyTimetable slots={filteredSlots} hideTrainer />
          </div>
          {view === "list" ? (
            <ScheduleList slots={visibleSlots} onOpen={setOpenSlot} />
          ) : (
            <ScheduleWeekGrid slots={visibleSlots} onOpen={setOpenSlot} />
          )}
        </>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-10 text-center">
          <div className="flex size-11 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
            <CalendarRange className="size-5" />
          </div>
          <p className="text-sm text-muted-foreground">
            {ownSlots.length === 0 ? t.trainer.emptyWeek : t.trainer.noScheduledCourses}
          </p>
        </div>
      )}

      <BottomSheet open={Boolean(openSlot)} onClose={() => setOpenSlot(null)} title={openSlot ? slotName(openSlot) : ""} testId="schedule-slot-sheet">
        {openSlot && <SlotInfo slot={openSlot} selfId={actingUserId} />}
      </BottomSheet>
    </div>
  );
}

/** Handy, Liste: ganze Woche Mo–So untereinander, freie Tage als dünne Zeile. */
function ScheduleList({ slots, onOpen }: { slots: TrainerStudioSlot[]; onOpen: (slot: TrainerStudioSlot) => void }) {
  const todayWd = ((new Date().getDay() + 6) % 7) + 1;
  return (
    <div className="space-y-2 md:hidden" data-testid="schedule-list">
      {WEEKDAYS.map((wd) => {
        const list = slots.filter((sl) => sl.weekday === wd);
        if (list.length === 0) {
          return (
            <div key={wd} className="flex justify-between px-0.5 py-1 text-xs text-muted-foreground">
              <span>{t.plans.weekdays[wd]}</span>
              <span>{t.trainer.scheduleFree}</span>
            </div>
          );
        }
        const next = nextDate(wd, list[0].start_time);
        return (
          <section key={wd} className="pt-1">
            <h3
              className={cn(
                "mb-1.5 flex items-baseline justify-between px-0.5 font-heading text-[13px] font-extrabold",
                wd === todayWd && "text-primary"
              )}
            >
              <span>{t.plans.weekdays[wd]}</span>
              <span className="font-sans text-xs font-semibold text-muted-foreground">
                {wd === todayWd && next === toLocalISO(new Date())
                  ? t.trainer.scheduleToday
                  : fillTemplate(t.trainer.scheduleNext, { date: formatShortDayMonth(next) })}
              </span>
            </h3>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {list.map((sl) => {
                const accent = getCourseTypeAccent(sl.course_type_id ?? "special");
                return (
                  <li key={sl.slot_id}>
                    <button
                      type="button"
                      onClick={() => onOpen(sl)}
                      className="grid w-full grid-cols-[4px_2.75rem_minmax(0,1fr)_auto] items-center gap-x-2.5 py-2.5 pr-3 text-left"
                    >
                      <span className={cn("h-full min-h-9 rounded-r-sm", accent.dot)} aria-hidden="true" />
                      <span className="font-heading text-[13px] leading-tight font-extrabold tabular-nums">
                        {formatTimeShort(sl.start_time)}
                        <span className="block font-sans text-[11px] font-semibold text-muted-foreground">
                          {formatTimeShort(sl.end_time)}
                        </span>
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-heading text-sm leading-tight font-bold">{slotName(sl)}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {sl.studio_name}
                          {sl.team_teach_trainer_id ? ` · ${t.trainer.scheduleTeamTeach}` : ""}
                        </span>
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const GRID_FROM = 7;
const GRID_TO = 22;
const HOUR_PX = 26;

/** Handy, Woche: Zeitraster Mo–So, je Kurs ein pastelliger Block mit Kursart-Icon, Legende darunter. */
function ScheduleWeekGrid({ slots, onOpen }: { slots: TrainerStudioSlot[]; onOpen: (slot: TrainerStudioSlot) => void }) {
  const todayWd = ((new Date().getDay() + 6) % 7) + 1;
  const toHours = (time: string) => Number(time.slice(0, 2)) + Number(time.slice(3, 5)) / 60;
  const from = Math.min(GRID_FROM, ...slots.map((sl) => Math.floor(toHours(sl.start_time))));
  const to = Math.max(GRID_TO, ...slots.map((sl) => Math.ceil(toHours(sl.end_time))));
  const height = (to - from) * HOUR_PX;
  const types = Array.from(
    new Map(slots.map((sl) => [sl.course_type_id ?? `special-${slotName(sl)}`, sl])).values()
  );
  return (
    <div className="md:hidden" data-testid="schedule-week">
      <div className="grid grid-cols-[1.5rem_repeat(7,minmax(0,1fr))]">
        <span />
        {WEEKDAYS.map((wd) => (
          <span
            key={wd}
            className={cn(
              "pb-1 text-center text-[10.5px] font-bold tracking-wide uppercase",
              wd === todayWd ? "text-primary" : "text-muted-foreground"
            )}
          >
            {t.plans.weekdaysShort[wd]}
          </span>
        ))}
        <div className="relative" style={{ height }}>
          {Array.from({ length: Math.floor((to - from) / 2) + 1 }, (_, i) => from + i * 2).map((h) => (
            <span
              key={h}
              className="absolute right-1 -translate-y-1.5 text-[9px] font-semibold text-muted-foreground tabular-nums"
              style={{ top: (h - from) * HOUR_PX }}
            >
              {h}
            </span>
          ))}
        </div>
        {WEEKDAYS.map((wd) => (
          <div
            key={wd}
            className={cn("relative border-l border-border", wd === todayWd && "bg-accent/50")}
            style={{ height }}
          >
            {Array.from({ length: Math.floor((to - from) / 2) + 1 }, (_, i) => from + i * 2).map((h) => (
              <span
                key={h}
                className="absolute inset-x-0 border-t border-dashed border-border"
                style={{ top: (h - from) * HOUR_PX }}
              />
            ))}
            {slots
              .filter((sl) => sl.weekday === wd)
              .map((sl) => {
                const start = toHours(sl.start_time);
                const end = toHours(sl.end_time);
                const accent = getCourseTypeAccent(sl.course_type_id ?? "special");
                return (
                  <button
                    key={sl.slot_id}
                    type="button"
                    onClick={() => onOpen(sl)}
                    aria-label={`${formatTimeShort(sl.start_time)} ${slotName(sl)}, ${sl.studio_name}`}
                    title={`${formatTimeShort(sl.start_time)}–${formatTimeShort(sl.end_time)} ${slotName(sl)}`}
                    className={cn("absolute inset-x-0.5 grid place-items-center overflow-hidden rounded-md", accent.tile)}
                    style={{ top: (start - from) * HOUR_PX + 1, height: Math.max(20, (end - start) * HOUR_PX - 2) }}
                  >
                    <CourseTypeIcon
                      courseTypeId={sl.course_type_id ?? "special"}
                      name={sl.course_type_name ?? sl.title ?? ""}
                      variant="plain"
                    />
                  </button>
                );
              })}
          </div>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-muted-foreground" aria-label={t.trainer.courseType}>
        {types.map((sl) => {
          const accent = getCourseTypeAccent(sl.course_type_id ?? "special");
          return (
            <li key={sl.slot_id} className="inline-flex items-center gap-1.5">
              <span className={cn("grid size-5 place-items-center rounded-md", accent.tile)}>
                <CourseTypeIcon courseTypeId={sl.course_type_id ?? "special"} name={sl.course_type_name ?? sl.title ?? ""} variant="plain" />
              </span>
              {slotName(sl)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Infos zu einem Plan-Kurs (nur lesen): Zeit, Studio, Firma, Team Teach, nächster Termin. */
function SlotInfo({ slot, selfId }: { slot: TrainerStudioSlot; selfId: string | undefined }) {
  const next = nextDate(slot.weekday, slot.start_time);
  const partner = slot.team_teach_trainer_id
    ? slot.team_teach_trainer_id === selfId
      ? slot.scheduled_trainer_name
      : slot.team_teach_trainer_name
    : null;
  const rows: [string, string][] = [
    [
      t.trainer.scheduleTime,
      `${t.plans.weekdays[slot.weekday as keyof typeof t.plans.weekdays]}, ${formatTimeShort(slot.start_time)} – ${formatTimeShort(slot.end_time)}`,
    ],
    [t.trainer.scheduleNextDate, `${t.plans.weekdaysShort[slot.weekday as keyof typeof t.plans.weekdaysShort]} ${formatShortDayMonth(next)}`],
    [t.trainer.scheduleStudio, slot.studio_name],
    [t.trainer.scheduleCompany, slot.company_name],
    ...(partner ? ([[t.trainer.scheduleTeamTeach, partner]] as [string, string][]) : []),
  ];
  return (
    <dl className="divide-y divide-border">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 py-2 text-sm">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
