"use client";

import { DurationChoice, keptDuration } from "@/components/duration-choice";
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Dialog } from "@base-ui/react/dialog";
import { Popover } from "@base-ui/react/popover";
import { AlertCircle, AlertTriangle, Calendar, Check, Eye, Info, Plus, Sparkles, Trash2, Undo2, X } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { SearchSelect, type SearchSelectOption } from "@/components/search-select";
import { useStudios } from "@/hooks/useStudios";
import { useCompanyContracts } from "@/hooks/useContracts";
import { diffPlan, overlaps, type PlanDiff } from "@/lib/planDiff";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WeeklyTimetable, type TimetableSlot } from "@/components/weekly-timetable";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useCourseSettings } from "@/hooks/useCourseSettings";
import {
  useCompanyActiveSlots,
  useCompanyActiveTrainers,
  usePublishCoursePlan,
} from "@/hooks/useCoursePlans";
import { isCourseTypeAvailableInStudio, type CourseType } from "@/lib/courseTypes";
import type { ActiveCompanyTrainer, CoursePlan, PlanSlotDetailed } from "@/lib/coursePlans";
import { addMinutesToTime, fillTemplate, formatDateDE, formatTimeShort, getInitials, todayISO } from "@/lib/format";
import { openSlotLabel } from "@/lib/courseSettings";
import { cn } from "@/lib/utils";
import { DateInput } from "@/components/ui/date-input";
import { TimeInput } from "@/components/ui/time-input";
import { t } from "@/i18n";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Name eines Slots für Listen: Kursspecial mit Titel, sonst Kurstyp. */
function slotLabel(s: TimetableSlot, specialName: string = t.plans.specialDefaultTitle): string {
  if (s.is_special) return s.title || s.course_type_name || specialName;
  return s.course_type_name ?? "";
}

/** Trainer:in eines Slots (bei Team Teach beide); offene Kursspecials haben keine. */
function trainerLabel(s: TimetableSlot): string {
  const main = s.trainer_name || s.trainer_email || t.plans.specialTrainerOpen;
  const partner = s.team_teach_trainer_id ? s.team_teach_trainer_name || s.team_teach_trainer_email : null;
  return partner ? `${main} + ${partner}` : main;
}
/** Auswahlwert für „offen“ bei Kursspecials (Kurstyp bzw. Trainer:in wird nicht festgelegt). */
const OPEN = "__open";

function minutesBetween(start: string, end: string): number | null {
  const a = /^(\d{1,2}):(\d{2})/.exec(start);
  const b = /^(\d{1,2}):(\d{2})/.exec(end);
  if (!a || !b) return null;
  return Number(b[1]) * 60 + Number(b[2]) - (Number(a[1]) * 60 + Number(a[2]));
}

function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return fillTemplate(t.plans.durationMinutes, { m });
  return m ? fillTemplate(t.plans.durationHoursMinutes, { h, m }) : fillTemplate(t.plans.durationHours, { h });
}

function trainerSearchOptions(list: ActiveCompanyTrainer[]): SearchSelectOption[] {
  return list.map((tr) => ({ value: tr.trainer_id, label: tr.full_name || tr.email, description: tr.email }));
}

type SlotDraft = Omit<TimetableSlot, "id">;

export function CoursePlanEditor({
  studioId,
  companyId,
  existingPlan,
  existingSlots,
  initialEditSlotId = null,
  onCancel,
  onPublished,
}: {
  studioId: string;
  companyId: string;
  existingPlan: CoursePlan | null;
  existingSlots: PlanSlotDetailed[];
  /** Slot, der beim Öffnen direkt im Bearbeiten-Dialog geladen wird (Klick auf einen Kurs im Stundenplan). */
  initialEditSlotId?: string | null;
  onCancel: () => void;
  onPublished: () => void;
}) {
  const { data: allCourseTypes, isLoading: typesLoading } = useCourseTypes(companyId, { approvedOnly: true });
  const courseTypes = allCourseTypes?.filter((ct) => isCourseTypeAvailableInStudio(ct, studioId));
  const { data: trainers, isLoading: trainersLoading } = useCompanyActiveTrainers(companyId);
  const publishPlan = usePublishCoursePlan(studioId);
  const { data: courseSettings } = useCourseSettings(companyId);

  const defaultValidFrom =
    existingPlan && existingPlan.valid_from > todayISO() ? existingPlan.valid_from : todayISO();

  const [validFrom, setValidFrom] = useState(defaultValidFrom);
  const originalSlots = useMemo<TimetableSlot[]>(
    () =>
      existingSlots.map((s) => ({
        id: s.id,
        weekday: s.weekday,
        start_time: formatTimeShort(s.start_time),
        end_time: formatTimeShort(s.end_time),
        course_type_id: s.course_type_id,
        course_type_name: s.course_type_name,
        trainer_id: s.trainer_id,
        trainer_name: s.trainer_name,
        trainer_email: s.trainer_email,
        team_teach_trainer_id: s.team_teach_trainer_id,
        team_teach_trainer_name: s.team_teach_trainer_name,
        team_teach_trainer_email: s.team_teach_trainer_email,
        is_special: s.is_special,
        title: s.title,
      })),
    [existingSlots]
  );
  const [previewOpen, setPreviewOpen] = useState(false);
  const [draftSlots, setDraftSlots] = useState<TimetableSlot[]>(originalSlots);

  // Slot, der gerade im Bearbeiten-Dialog offen ist.
  const [editingSlotId, setEditingSlotId] = useState<string | null>(() =>
    initialEditSlotId && originalSlots.some((s) => s.id === initialEditSlotId) ? initialEditSlotId : null
  );
  const editingSlot = editingSlotId ? (draftSlots.find((s) => s.id === editingSlotId) ?? null) : null;
  // Hinzufügen läuft über denselben Dialog wie Bearbeiten (ohne Löschen).
  const [addOpen, setAddOpen] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Konfliktprüfung: Trainer:in gleichzeitig in einem anderen Studio, doppelt im selben Studio
  // oder ohne Studio-Freigabe (Vertrag auf andere Studios beschränkt).
  const { data: allStudios } = useStudios(companyId);
  const { data: companySlots } = useCompanyActiveSlots(companyId, allStudios ?? []);
  const { data: contracts } = useCompanyContracts(companyId);
  const diff = useMemo(() => diffPlan(originalSlots, draftSlots), [originalSlots, draftSlots]);
  const warnings = useMemo(() => {
    const result: Record<string, string> = {};
    const people = (s: { trainer_id: string | null; team_teach_trainer_id?: string | null }) =>
      [s.trainer_id, s.team_teach_trainer_id].filter((id): id is string => !!id);
    for (const slot of draftSlots) {
      // Offene Kursspecials ohne Trainer:in können keinen Konflikt haben. Bei Team Teach werden
      // beide Trainer:innen geprüft.
      const persons = [
        { id: slot.trainer_id, name: slot.trainer_name || slot.trainer_email || "", email: slot.trainer_email },
        {
          id: slot.team_teach_trainer_id ?? null,
          name: slot.team_teach_trainer_name || slot.team_teach_trainer_email || "",
          email: slot.team_teach_trainer_email ?? null,
        },
      ];
      for (const person of persons) {
        if (!person.id || result[slot.id]) continue;
        const elsewhere = (companySlots ?? []).find(
          (o) =>
            o.studio_id !== studioId &&
            people(o).includes(person.id!) &&
            overlaps(slot, { ...o, start_time: formatTimeShort(o.start_time), end_time: formatTimeShort(o.end_time) })
        );
        const twice = draftSlots.find((o) => o.id !== slot.id && people(o).includes(person.id!) && overlaps(slot, o));
        const contract = (contracts ?? []).find(
          (c) => c.status === "active" && c.trainer_email.toLowerCase() === (person.email ?? "").toLowerCase()
        );
        const restricted = !!contract?.studio_ids?.length && !contract.studio_ids.includes(studioId);
        if (restricted) {
          result[slot.id] = fillTemplate(t.plans.conflictNotCleared, { name: person.name });
        } else if (elsewhere) {
          result[slot.id] = fillTemplate(t.plans.conflictOtherStudio, {
            name: person.name,
            studio: elsewhere.studio_name,
          });
        } else if (twice) {
          result[slot.id] = fillTemplate(t.plans.conflictSameStudio, { name: person.name });
        }
      }
    }
    return result;
  }, [draftSlots, companySlots, contracts, studioId]);

  function handleAddSlot(nextSlot: SlotDraft) {
    setPublishError(null);
    setDraftSlots((prev) => [
      ...prev,
      { ...nextSlot, id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` },
    ]);
    setAddOpen(false);
  }

  function handleUpdateSlot(id: string, nextSlot: SlotDraft) {
    setPublishError(null);
    setDraftSlots((prev) => prev.map((s) => (s.id === id ? { ...nextSlot, id } : s)));
    setEditingSlotId(null);
  }

  function handleRemoveSlot(id: string) {
    setPublishError(null);
    setDraftSlots((prev) => prev.filter((s) => s.id !== id));
    setEditingSlotId(null);
  }

  /** Eine Änderung zurücknehmen: neuer Kurs weg, geänderter wie vorher, gelöschter wieder da. */
  function handleUndo(slotId: string) {
    setPublishError(null);
    const original = originalSlots.find((s) => s.id === slotId);
    setDraftSlots((prev) => {
      const rest = prev.filter((s) => s.id !== slotId);
      return original ? [...rest, original] : rest;
    });
  }

  async function handlePublish() {
    setPublishError(null);
    if (!validFrom) {
      setPublishError(t.plans.validFromRequired);
      return;
    }
    if (draftSlots.length === 0) {
      setPublishError(t.plans.slotsRequired);
      return;
    }

    try {
      await publishPlan.mutateAsync({
        validFrom,
        slots: draftSlots.map((s) => ({
          weekday: s.weekday,
          start_time: s.start_time,
          end_time: s.end_time,
          course_type_id: s.course_type_id,
          trainer_id: s.trainer_id,
          team_teach_trainer_id: s.trainer_id ? (s.team_teach_trainer_id ?? null) : null,
          is_special: s.is_special ?? false,
          title: s.is_special ? (s.title ?? null) : null,
        })),
      });
      setPreviewOpen(false);
      onPublished();
    } catch (error) {
      console.error(error);
      const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? "");
      setPublishError(message.includes("team_teach_disabled") ? t.plans.teamTeachDisabledError : t.plans.publishError);
    }
  }

  const noCourseTypes = !typesLoading && (courseTypes?.length ?? 0) === 0;
  const noTrainers = !trainersLoading && (trainers?.length ?? 0) === 0;
  const formProps = {
    courseTypes,
    trainers,
    noCourseTypes,
    noTrainers,
    teamTeachAllowed: !!courseSettings?.team_teach,
    openSlotsAllowed: !!courseSettings?.open_slots,
    openSlotName: openSlotLabel(courseSettings),
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-primary-200 bg-primary-50/70 dark:border-primary-800 dark:bg-primary-950/50">
      <div className="flex flex-wrap items-start justify-between gap-4 p-4">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="max-w-2xl text-sm text-foreground">{t.plans.versionBanner}</p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="plan-valid-from" className="text-xs">
              {t.plans.validFrom}
            </Label>
            <DateInput
              id="plan-valid-from"
              value={validFrom}
              onChange={setValidFrom}
              className="w-40"
            />
          </div>

          <Button
            type="button"
            onClick={() => {
              setPublishError(null);
              if (!validFrom) setPublishError(t.plans.validFromRequired);
              else if (draftSlots.length === 0) setPublishError(t.plans.slotsRequired);
              else setPreviewOpen(true);
            }}
            disabled={publishPlan.isPending || draftSlots.length === 0}
            disabledReason={draftSlots.length === 0 ? t.hints.planNoSlots : null}
            className="gap-1.5"
          >
            <Eye className="size-4" />
            <span>{t.plans.previewAndPublish}</span>
          </Button>
          <Button type="button" variant="outline" onClick={onCancel} className="gap-1.5">
            <X className="size-4" />
            <span>{t.common.cancel}</span>
          </Button>
        </div>
      </div>
      {existingPlan && (
        <PendingChanges
          diff={diff}
          openSlotName={formProps.openSlotName}
          onUndo={handleUndo}
          onUndoAll={() => {
            setPublishError(null);
            setDraftSlots(originalSlots);
          }}
        />
      )}
      </div>

      {publishError && (
        <div className="flex items-center gap-2 rounded-xl bg-destructive-bg px-4 py-3 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{publishError}</span>
        </div>
      )}

      {(noCourseTypes || noTrainers) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-bg px-4 py-3 text-sm text-warning">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>
              {noCourseTypes ? t.plans.missingCourseTypes : t.plans.missingTrainers}
            </span>
          </div>
          <Link
            href={noCourseTypes ? "/settings?section=courseTypes" : "/trainers"}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {noCourseTypes ? t.plans.goToCourseTypes : t.plans.goToTrainers}
          </Link>
        </div>
      )}

      {/* Live-Vorschau als 7-Spalten-Stundenplan; Klick auf einen Kurs öffnet den Bearbeiten-Dialog. */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">
            <Calendar className="size-3.5 text-primary" />
            <span>{t.plans.editPreviewHint}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-muted-foreground">
              {draftSlots.length}{" "}
              {draftSlots.length === 1 ? t.plans.courseSingular : t.plans.coursesPerWeek}
            </span>
            <Button
              type="button"
              size="sm"
              variant={draftSlots.length === 0 ? "default" : "secondary"}
              onClick={() => setAddOpen(true)}
              className="gap-1.5"
            >
              <Plus className="size-4" />
              <span>{t.plans.addSlotTitle}</span>
            </Button>
          </div>
        </div>

        <WeeklyTimetable
          slots={draftSlots}
          onEditSlot={(slot) => setEditingSlotId(slot.id)}
          editingSlotId={editingSlotId}
          markers={existingPlan ? diff.markers : undefined}
          specialLabel={formProps.openSlotName}
          warnings={warnings}
        />
      </div>

      <SlotDialog
        open={addOpen || !!editingSlot}
        slot={editingSlot}
        formProps={formProps}
        onClose={() => {
          setAddOpen(false);
          setEditingSlotId(null);
        }}
        onAdd={handleAddSlot}
        onSave={handleUpdateSlot}
        onDelete={handleRemoveSlot}
      />

      <Drawer
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={t.plans.previewTitle}
        description={fillTemplate(t.plans.previewValidFrom, { date: validFrom ? formatDateDE(validFrom) : "–" })}
      >
        <PlanPreview
          diff={diff}
          hasExisting={!!existingPlan}
          warnings={Object.values(warnings)}
          publishing={publishPlan.isPending}
          error={publishError}
          onPublish={handlePublish}
          onCancel={() => setPreviewOpen(false)}
        />
      </Drawer>
    </div>
  );
}

type SlotFormData = {
  courseTypes: CourseType[] | undefined;
  trainers: ActiveCompanyTrainer[] | undefined;
  noCourseTypes: boolean;
  noTrainers: boolean;
  /** Einstellung „Team Teach erlauben“ der Company. */
  teamTeachAllowed: boolean;
  /** Einstellung „Offene Kursslots erlauben“ der Company und ihr Name (z. B. „Kursspecial“). */
  openSlotsAllowed: boolean;
  openSlotName: string;
};

/**
 * Felder eines Kurs-Slots (Wochentag, Zeit, Kurstyp, Trainer:in, Team Teach, Kursspecial).
 * Steht im Dialog zum Hinzufügen und Bearbeiten eines Kurses.
 */
function SlotForm({
  idPrefix,
  initial,
  courseTypes,
  trainers,
  noCourseTypes,
  noTrainers,
  teamTeachAllowed,
  openSlotsAllowed,
  openSlotName,
  onSubmit,
  renderActions,
}: SlotFormData & {
  /** Präfix für Feld-IDs (Hinzufügen und Bearbeiten nutzen eigene IDs). */
  idPrefix: string;
  initial: TimetableSlot | null;
  onSubmit: (slot: SlotDraft) => void;
  renderActions: (args: { submit: () => void; disabled: boolean; disabledReason: string | null }) => ReactNode;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  const [weekday, setWeekday] = useState<number>(initial?.weekday ?? 1);
  const [startTime, setStartTime] = useState<string>(initial ? formatTimeShort(initial.start_time) : "18:00");
  const [endTime, setEndTime] = useState<string>(initial ? formatTimeShort(initial.end_time) : "19:00");
  const [isSpecial, setIsSpecial] = useState<boolean>(initial?.is_special ?? false);
  const [title, setTitle] = useState<string>(initial?.title ?? "");
  const [courseTypeId, setCourseTypeId] = useState<string>(initial ? (initial.course_type_id ?? OPEN) : "");
  // Trainer:innen als Liste: erste = Trainer:in des Slots, zweite = Team Teach.
  const [trainerIds, setTrainerIds] = useState<string[]>(
    [initial?.trainer_id, initial?.team_teach_trainer_id].filter((x): x is string => !!x),
  );
  const [error, setError] = useState<string | null>(null);

  // Offene Kursslots: Option nur, wenn die Firma sie erlaubt (ein schon offener Slot bleibt bearbeitbar).
  const showSpecialOption = openSlotsAllowed || !!initial?.is_special;
  const courseTypeOpen = isSpecial && (courseTypeId === OPEN || !courseTypeId);
  const selectedCourseType = courseTypeOpen ? null : (courseTypes?.find((ct) => ct.id === courseTypeId) ?? null);
  const selectedTrainers = trainerIds
    .map((tid) => trainers?.find((tr) => tr.trainer_id === tid))
    .filter((tr): tr is ActiveCompanyTrainer => !!tr);
  const maxTrainers = teamTeachAllowed || trainerIds.length > 1 ? 2 : 1;
  const trainersFull = selectedTrainers.length >= maxTrainers;
  const addableTrainers = (trainers ?? []).filter((tr) => !trainerIds.includes(tr.trainer_id));

  const duration = minutesBetween(startTime, endTime);

  function handleSpecialChange(next: boolean) {
    setIsSpecial(next);
    if (next && !courseTypeId) setCourseTypeId(OPEN);
    if (!next && courseTypeId === OPEN) setCourseTypeId("");
  }

  function handleCourseTypeChange(nextId: string) {
    setCourseTypeId(nextId);
    const ct = courseTypes?.find((item) => item.id === nextId);
    if (ct) setEndTime(addMinutesToTime(startTime, ct.default_duration_min));
  }

  function handleStartTimeChange(nextStart: string) {
    setStartTime(nextStart);
    if (!nextStart) return;
    if (selectedCourseType) {
      setEndTime(addMinutesToTime(nextStart, keptDuration(selectedCourseType, startTime, endTime)));
    } else if (duration !== null && duration > 0) {
      setEndTime(addMinutesToTime(nextStart, duration));
    }
  }

  function submit() {
    setError(null);
    if (!courseTypeOpen && !selectedCourseType) {
      setError(noCourseTypes ? t.plans.missingCourseTypes : t.plans.courseTypeRequired);
      return;
    }
    if (!isSpecial && selectedTrainers.length === 0) {
      setError(noTrainers ? t.plans.missingTrainers : t.plans.trainerRequired);
      return;
    }
    if (!startTime || !endTime || endTime <= startTime) {
      setError(t.plans.invalidTimeRange);
      return;
    }
    const trimmedTitle = title.trim();
    if (isSpecial && trimmedTitle.length > 80) {
      setError(t.plans.specialTitleTooLong);
      return;
    }
    const [main, partner] = selectedTrainers;
    onSubmit({
      weekday,
      start_time: startTime,
      end_time: endTime,
      course_type_id: selectedCourseType?.id ?? null,
      course_type_name: selectedCourseType?.name ?? null,
      trainer_id: main?.trainer_id ?? null,
      trainer_name: main?.full_name ?? null,
      trainer_email: main?.email ?? null,
      team_teach_trainer_id: partner?.trainer_id ?? null,
      team_teach_trainer_name: partner?.full_name ?? null,
      team_teach_trainer_email: partner?.email ?? null,
      is_special: isSpecial,
      title: isSpecial ? trimmedTitle || null : null,
    });
  }

  const actions = renderActions({
    submit,
    disabled: !isSpecial && (noCourseTypes || noTrainers),
    disabledReason: noCourseTypes ? t.hints.slotNoCourseTypes : noTrainers ? t.hints.slotNoTrainers : null,
  });

  const optional = isSpecial ? <span className="font-normal text-muted-foreground">{t.plans.optionalSuffix}</span> : null;

  return (
    <>
      <div className="grid gap-3.5">
        {/* Wochentag und Zeit in einer Zeile */}
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.25fr)_auto]">
          <div className="space-y-1.5">
            <Label id={id("weekday-label")}>{t.plans.weekday}</Label>
            <div
              id={id("weekday")}
              role="radiogroup"
              aria-labelledby={id("weekday-label")}
              className="flex h-9 overflow-hidden rounded-lg border border-input"
            >
              {WEEKDAYS.map((day) => {
                const selected = weekday === day;
                return (
                  <button
                    key={day}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={t.plans.weekdays[day]}
                    title={t.plans.weekdays[day]}
                    onClick={() => setWeekday(day)}
                    className={cn(
                      "flex-1 border-l border-border/70 text-[13px] font-semibold transition-colors first:border-l-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                      selected ? "bg-primary text-primary-foreground" : "bg-card text-foreground/80 hover:bg-muted",
                    )}
                  >
                    {t.plans.weekdaysShort[day]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id("start")}>{t.plans.time}</Label>
            <div className="flex items-center gap-2">
              <TimeInput id={id("start")} aria-label={t.plans.startTime} value={startTime} onChange={handleStartTimeChange} className="w-[5.5rem] text-center" />
              <span className="text-muted-foreground">–</span>
              <TimeInput id={id("end")} aria-label={t.plans.endTime} value={endTime} onChange={setEndTime} className="w-[5.5rem] text-center" />
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs whitespace-nowrap tabular-nums",
                  duration !== null && duration <= 0 ? "bg-destructive-bg text-destructive" : "bg-muted text-muted-foreground",
                )}
              >
                {duration === null ? "–" : duration <= 0 ? t.plans.endBeforeStart : formatDuration(duration)}
              </span>
            </div>
          </div>
        </div>

        {/* Kurstyp, daneben der Schalter für offene Kursslots */}
        <div className="space-y-1.5">
          <Label htmlFor={id("course-type")} className="gap-1.5">
            {t.plans.courseType}
            {optional}
          </Label>
          <div className="flex items-start gap-2">
            <SearchSelect
              id={id("course-type")}
              className="flex-1"
              value={courseTypeOpen ? OPEN : courseTypeId}
              onValueChange={handleCourseTypeChange}
              disabled={noCourseTypes && !isSpecial}
              options={[
                ...(isSpecial ? [{ value: OPEN, label: t.plans.specialCourseTypeOpen }] : []),
                ...(courseTypes ?? []).map((ct) => ({
                  value: ct.id,
                  label: ct.name,
                  description: `${ct.durations.join(" · ")} ${t.courseTypes.minutesUnit}`,
                })),
              ]}
              placeholder={t.plans.selectCourseType}
              searchPlaceholder={t.plans.searchCourseType}
              emptyText={t.plans.searchCourseTypeEmpty}
            />
            {showSpecialOption && (
              <label
                htmlFor={id("special")}
                className={cn(
                  "group relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold whitespace-nowrap select-none transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                  isSpecial ? "border-transparent bg-warning-bg" : "border-input hover:bg-muted",
                )}
              >
                <input
                  id={id("special")}
                  type="checkbox"
                  checked={isSpecial}
                  onChange={(e) => handleSpecialChange(e.target.checked)}
                  aria-describedby={id("special-tip")}
                  className="size-4 accent-primary"
                />
                <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                <span className="max-w-40 truncate">{openSlotName}</span>
                {!isSpecial && (
                  <span
                    id={id("special-tip")}
                    role="tooltip"
                    className="pointer-events-none invisible absolute top-[calc(100%+8px)] right-0 z-20 w-64 rounded-lg bg-foreground px-3 py-2 text-xs font-normal whitespace-normal text-background opacity-0 shadow-md transition-opacity group-hover:visible group-hover:opacity-100 group-has-[:focus-visible]:visible group-has-[:focus-visible]:opacity-100"
                  >
                    {t.plans.specialHint}
                  </span>
                )}
              </label>
            )}
          </div>
          {isSpecial && <p className="text-xs text-warning">{t.plans.specialActiveHint}</p>}
          <DurationChoice courseType={selectedCourseType} startTime={startTime} endTime={endTime} onPick={setEndTime} />
        </div>

        {isSpecial && (
          <div className="space-y-1.5">
            <Label htmlFor={id("title")}>{t.plans.specialTitleLabel}</Label>
            <Input
              id={id("title")}
              value={title}
              maxLength={80}
              placeholder={t.plans.specialTitlePlaceholder}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
        )}

        {/* Trainer:innen als Chips, bis zu zwei (Team Teach) */}
        <div className="space-y-1.5">
          <Label htmlFor={id("trainer")} className="gap-1.5">
            {maxTrainers > 1 ? t.plans.trainers : t.plans.trainer}
            {optional}
          </Label>
          <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-card px-1.5 py-1">
            {selectedTrainers.map((tr) => {
              const name = tr.full_name || tr.email;
              return (
                <span
                  key={tr.trainer_id}
                  data-testid="slot-trainer-chip"
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary-50 py-0.5 pr-1 pl-0.5 text-sm font-semibold text-primary-700 dark:bg-primary-950/60 dark:text-primary-200"
                >
                  <span className="grid size-[22px] place-items-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                    {getInitials(tr.full_name, tr.email)}
                  </span>
                  {name}
                  <button
                    type="button"
                    onClick={() => setTrainerIds((prev) => prev.filter((x) => x !== tr.trainer_id))}
                    aria-label={fillTemplate(t.plans.removeTrainerNamed, { name })}
                    title={t.plans.removeTrainer}
                    className="grid size-5 place-items-center rounded-full opacity-70 hover:bg-foreground/10 hover:opacity-100"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
            {!trainersFull && (
              <SearchSelect
                id={id("trainer")}
                aria-label={selectedTrainers.length ? t.plans.addSecondTrainer : t.plans.selectTrainer}
                className="h-7 min-w-36 flex-1 border-0 bg-transparent px-1.5 focus-visible:ring-2"
                value=""
                onValueChange={(tid) => setTrainerIds((prev) => (prev.includes(tid) ? prev : [...prev, tid]))}
                disabled={noTrainers}
                options={trainerSearchOptions(addableTrainers)}
                placeholder={
                  selectedTrainers.length
                    ? t.plans.addSecondTrainer
                    : isSpecial
                      ? t.plans.trainerOpenOrSearch
                      : t.plans.searchTrainer
                }
                searchPlaceholder={t.plans.searchTrainer}
                emptyText={t.plans.searchTrainerEmpty}
              />
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {maxTrainers > 1 ? (trainersFull ? t.plans.trainersMaxReached : t.plans.trainersHint) : null}
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2.5 text-sm text-destructive">
          {error}
        </p>
      )}

      {actions}
    </>
  );
}

/**
 * Dialog zum Hinzufügen (`slot` = null) oder Bearbeiten eines Kurses aus der Live-Vorschau. Auf
 * dem Handy als Vollbild, ab `sm` zentriert. Esc und Klick auf den Hintergrund schließen ihn, der
 * Fokus geht zurück auf den auslösenden Button bzw. Kurs. „Löschen“ (nur beim Bearbeiten) fragt in
 * einem kleinen Popover nach (Popconfirm).
 */
function SlotDialog({
  open,
  slot,
  formProps,
  onClose,
  onAdd,
  onSave,
  onDelete,
}: {
  open: boolean;
  slot: TimetableSlot | null;
  formProps: SlotFormData;
  onClose: () => void;
  onAdd: (next: SlotDraft) => void;
  onSave: (id: string, next: SlotDraft) => void;
  onDelete: (id: string) => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setConfirmOpen(false);
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-neutral-950/35 backdrop-blur-[2px] transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          data-testid={slot ? "slot-edit-dialog" : "slot-add-dialog"}
          className={cn(
            "fixed inset-0 z-50 flex flex-col bg-card shadow-xl outline-none transition-[opacity,transform] duration-150",
            "data-[ending-style]:opacity-0 data-[starting-style]:opacity-0",
            "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[calc(100dvh-2rem)] sm:w-[min(36rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border sm:border-border"
          )}
        >
          {open && (
            <>
              <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
                <div className="min-w-0">
                  <Dialog.Title className="font-heading text-lg font-bold tracking-tight">
                    {slot ? t.plans.editSlotTitle : t.plans.addSlotTitle}
                  </Dialog.Title>
                  {slot && (
                    <Dialog.Description className="mt-0.5 truncate text-xs text-muted-foreground">
                      {t.plans.weekdays[slot.weekday as keyof typeof t.plans.weekdays]} {slot.start_time} –{" "}
                      {slot.end_time} · {slotLabel(slot, formProps.openSlotName)}
                    </Dialog.Description>
                  )}
                </div>
                <Dialog.Close
                  render={<Button type="button" variant="ghost" size="icon-sm" aria-label={t.common.close} />}
                >
                  <X className="size-4" />
                </Dialog.Close>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4">
                <SlotForm
                  key={slot?.id ?? "new"}
                  idPrefix={slot ? "edit-slot" : "slot"}
                  initial={slot}
                  {...formProps}
                  onSubmit={(next) => (slot ? onSave(slot.id, next) : onAdd(next))}
                  renderActions={({ submit, disabled, disabledReason }) => (
                    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                      {slot && (
                        <Popover.Root open={confirmOpen} onOpenChange={setConfirmOpen}>
                          <Popover.Trigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                className="gap-1.5 text-destructive hover:bg-destructive-bg hover:text-destructive"
                              />
                            }
                          >
                            <Trash2 className="size-4" />
                            <span>{t.plans.deleteSlot}</span>
                          </Popover.Trigger>
                          <Popover.Portal>
                            <Popover.Positioner side="top" align="start" sideOffset={6} className="isolate z-50">
                              <Popover.Popup
                                data-testid="slot-delete-confirm"
                                className="w-64 origin-(--transform-origin) rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
                              >
                                <Popover.Title className="text-sm font-semibold">{t.plans.deleteSlotConfirm}</Popover.Title>
                                <Popover.Description className="mt-1 text-xs text-muted-foreground">
                                  {t.plans.deleteSlotConfirmHint}
                                </Popover.Description>
                                <div className="mt-3 flex justify-end gap-2">
                                  <Popover.Close render={<Button type="button" variant="outline" size="sm" />}>
                                    {t.common.cancel}
                                  </Popover.Close>
                                  <Button
                                    type="button"
                                    variant="destructive"
                                    size="sm"
                                    onClick={() => {
                                      setConfirmOpen(false);
                                      onDelete(slot.id);
                                    }}
                                  >
                                    {t.plans.deleteSlot}
                                  </Button>
                                </div>
                              </Popover.Popup>
                            </Popover.Positioner>
                          </Popover.Portal>
                        </Popover.Root>
                      )}
                      <div className="ml-auto flex gap-2">
                        <Dialog.Close render={<Button type="button" variant="outline" />}>
                          {t.common.cancel}
                        </Dialog.Close>
                        <Button type="button" onClick={submit} disabled={disabled} disabledReason={disabledReason} className="gap-1.5">
                          {slot ? <Check className="size-4" /> : <Plus className="size-4" />}
                          <span>{slot ? t.plans.applySlotChange : t.plans.addSlot}</span>
                        </Button>
                      </div>
                    </div>
                  )}
                />
              </div>
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}


const weekdayLong = (day: number) => t.plans.weekdays[day as keyof typeof t.plans.weekdays];
const slotText = (slot: TimetableSlot) =>
  `${weekdayLong(slot.weekday)} ${slot.start_time}`;

/** Vorschau vor dem Veröffentlichen: Konflikte, Änderungen (+ − ~), betroffene Trainer:innen. */
function PlanPreview({
  diff,
  hasExisting,
  warnings,
  publishing,
  error,
  onPublish,
  onCancel,
}: {
  diff: PlanDiff;
  hasExisting: boolean;
  warnings: string[];
  publishing: boolean;
  error: string | null;
  onPublish: () => void;
  onCancel: () => void;
}) {
  const affected = new Map<string, string>();
  for (const s of [...diff.added, ...diff.removed, ...diff.changed.flatMap((c) => [c.before, c.after])]) {
    // Offene Kursspecials betreffen niemanden persönlich.
    if (s.trainer_id) affected.set(s.trainer_id, s.trainer_name || s.trainer_email || "");
    if (s.team_teach_trainer_id) {
      affected.set(s.team_teach_trainer_id, s.team_teach_trainer_name || s.team_teach_trainer_email || "");
    }
  }
  const noChanges = hasExisting && diff.added.length + diff.removed.length + diff.changed.length === 0;
  const row = (sign: string, cls: string, text: React.ReactNode, key: string) => (
    <li key={key} className="grid grid-cols-[22px_minmax(0,1fr)] gap-2 border-b border-border/60 py-2 text-sm last:border-b-0">
      <span className={`text-center font-heading text-[15px] font-extrabold ${cls}`}>{sign}</span>
      <span>{text}</span>
    </li>
  );
  return (
    <div className="space-y-5" data-testid="plan-preview">
      {warnings.length > 0 && (
        <section>
          <h3 className="mb-2 font-heading text-sm font-bold text-destructive">
            {warnings.length === 1
              ? t.plans.previewConflictsOne
              : fillTemplate(t.plans.previewConflicts, { count: warnings.length })}
          </h3>
          <ul>
            {warnings.map((w, i) => (
              <li key={i} className="flex items-start gap-2 py-1 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 className="mb-2 font-heading text-sm font-bold">{t.plans.previewChanges}</h3>
        {noChanges ? (
          <p className="text-sm text-muted-foreground">{t.plans.previewNoChanges}</p>
        ) : (
          <ul>
            {diff.added.map((s) =>
              row("+", "text-success", <><b>{slotText(s)}</b> {slotLabel(s)} {t.plans.previewWith} {trainerLabel(s)}</>, `a-${s.id}`)
            )}
            {diff.removed.map((s) =>
              row("−", "text-destructive", <><b>{slotText(s)}</b> {slotLabel(s)} {t.plans.previewWith} {trainerLabel(s)}</>, `r-${s.id}`)
            )}
            {diff.changed.map(({ before, after }) =>
              row(
                "~",
                "text-link-600 dark:text-link-400",
                <>
                  <b>{slotText(before)}</b> {slotLabel(before)}, {trainerLabel(before)} →{" "}
                  <b>{slotText(after)}</b> {slotLabel(after)}, {trainerLabel(after)}
                </>,
                `c-${after.id}`
              )
            )}
          </ul>
        )}
      </section>
      {affected.size > 0 && (
        <section>
          <h3 className="mb-1 font-heading text-sm font-bold">{t.plans.previewNotified}</h3>
          <p className="mb-2 text-[13px] text-muted-foreground">{t.plans.previewNotifiedHint}</p>
          <div className="flex flex-wrap gap-1.5">
            {[...affected.values()].map((name) => (
              <span key={name} className="rounded-full border border-border px-2.5 py-0.5 text-[13px] font-semibold">
                {name}
              </span>
            ))}
          </div>
        </section>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2 border-t border-border pt-4">
        <Button type="button" onClick={onPublish} disabled={publishing || noChanges} disabledReason={noChanges && !publishing ? t.hints.planNoChanges : null} className="flex-1 gap-1.5">
          <Check className="size-4" />
          {t.plans.previewPublish}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t.common.cancel}
        </Button>
      </div>
    </div>
  );
}

/** Unterschiede eines geänderten Kurses als „Feld: vorher → nachher“. */
function changeParts(before: TimetableSlot, after: TimetableSlot, openSlotName: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const line = (label: string, from: string, to: string) =>
    parts.push(
      <span key={label}>
        {label}: <s className="text-muted-foreground">{from}</s> → {to}
      </span>,
    );
  const people = (s: TimetableSlot) =>
    [s.trainer_name || s.trainer_email, s.team_teach_trainer_id ? s.team_teach_trainer_name || s.team_teach_trainer_email : null]
      .filter(Boolean)
      .join(" & ") || t.plans.specialTrainerOpen;
  if (before.weekday !== after.weekday) line(t.plans.weekday, weekdayLong(before.weekday), weekdayLong(after.weekday));
  if (before.start_time !== after.start_time || before.end_time !== after.end_time) {
    line(t.plans.time, `${before.start_time}–${before.end_time}`, `${after.start_time}–${after.end_time}`);
  }
  if ((before.course_type_id ?? "") !== (after.course_type_id ?? "")) {
    line(t.plans.courseType, before.course_type_name ?? t.plans.specialTrainerOpen, after.course_type_name ?? t.plans.specialTrainerOpen);
  }
  if (people(before) !== people(after)) {
    const many = !!before.team_teach_trainer_id || !!after.team_teach_trainer_id;
    line(many ? t.plans.trainers : t.plans.trainer, people(before), people(after));
  }
  if (!!before.is_special !== !!after.is_special) {
    parts.push(
      <span key="special">
        {fillTemplate(after.is_special ? t.plans.changeNowSpecial : t.plans.changeNoLongerSpecial, { name: openSlotName })}
      </span>,
    );
  }
  if ((before.title ?? "") !== (after.title ?? "") && after.is_special) {
    line(t.plans.specialTitleLabel, before.title || "–", after.title || "–");
  }
  return parts;
}

/**
 * „Noch nicht veröffentlicht“ im Bearbeiten-Banner: jede Änderung als schmale Karte mit Etikett
 * (Geändert/Neu/Gelöscht), vorher → nachher und „Rückgängig“; daneben „Alle verwerfen“.
 */
function PendingChanges({
  diff,
  openSlotName,
  onUndo,
  onUndoAll,
}: {
  diff: PlanDiff;
  openSlotName: string;
  onUndo: (slotId: string) => void;
  onUndoAll: () => void;
}) {
  type Item = { kind: "changed" | "added" | "removed"; slot: TimetableSlot; before?: TimetableSlot };
  const items: Item[] = [
    ...diff.changed.map((c) => ({ kind: "changed" as const, slot: c.after, before: c.before })),
    ...diff.added.map((slot) => ({ kind: "added" as const, slot })),
    ...diff.removed.map((slot) => ({ kind: "removed" as const, slot })),
  ].sort((a, b) => a.slot.weekday - b.slot.weekday || a.slot.start_time.localeCompare(b.slot.start_time));

  const badge: Record<Item["kind"], { label: string; cls: string }> = {
    changed: { label: t.plans.changeEdited, cls: "bg-warning-bg text-warning" },
    added: { label: t.plans.changeAdded, cls: "bg-success-bg text-success" },
    removed: { label: t.plans.changeRemoved, cls: "bg-destructive-bg text-destructive" },
  };
  const people = (s: TimetableSlot) =>
    [s.trainer_name || s.trainer_email, s.team_teach_trainer_id ? s.team_teach_trainer_name || s.team_teach_trainer_email : null]
      .filter(Boolean)
      .join(" & ") || t.plans.specialTrainerOpen;

  return (
    <div className="border-t border-primary-200 px-4 pt-2.5 pb-3 dark:border-primary-800" data-testid="plan-pending-changes">
      <div className="mb-1.5 flex items-center gap-2.5">
        <b className="text-sm">{t.plans.pendingTitle}</b>
        {items.length > 0 && (
          <>
            <span className="rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground tabular-nums">{items.length}</span>
            <Button type="button" variant="ghost" size="xs" onClick={onUndoAll} className="text-muted-foreground">
              {t.plans.pendingUndoAll}
            </Button>
          </>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.plans.pendingEmpty}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),25rem))] gap-2">
          {items.map((item) => {
            const s = item.slot;
            const name = slotLabel(s, openSlotName);
            const detail =
              item.kind === "changed" && item.before
                ? changeParts(item.before, s, openSlotName)
                : item.kind === "added"
                  ? [<span key="a">{`${s.start_time}–${s.end_time}, ${people(s)}`}</span>]
                  : [<span key="r">{t.plans.changeRemovedHint}</span>];
            return (
              <li
                key={`${item.kind}-${s.id}`}
                data-testid="plan-pending-change"
                className="grid grid-cols-[minmax(0,1fr)_auto] content-start items-start gap-x-2 gap-y-0.5 rounded-lg border border-border bg-card py-2 pr-2 pl-3"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className={cn("shrink-0 rounded-md px-1.5 text-[11.5px] font-bold", badge[item.kind].cls)}>
                    {badge[item.kind].label}
                  </span>
                  <span className="truncate text-sm font-semibold">
                    {t.plans.weekdaysShort[s.weekday as keyof typeof t.plans.weekdaysShort]} {s.start_time}{" "}
                    <span className="font-normal text-muted-foreground">·</span> {name}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => onUndo(s.id)}
                  title={t.plans.pendingUndoHint}
                  className="gap-1 text-primary"
                >
                  <Undo2 className="size-3.5" />
                  {t.plans.pendingUndo}
                </Button>
                <p className="col-span-2 text-[13px] leading-snug text-foreground/80">
                  {detail.map((part, i) => (
                    <span key={i}>
                      {i > 0 && <span className="text-muted-foreground"> · </span>}
                      {part}
                    </span>
                  ))}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
