"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, AlertTriangle, Calendar, Check, Eye, Info, Pencil, Plus, Sparkles, X } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { useStudios } from "@/hooks/useStudios";
import { useCompanyContracts } from "@/hooks/useContracts";
import { diffPlan, overlaps, type PlanDiff } from "@/lib/planDiff";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WeeklyTimetable, type TimetableSlot } from "@/components/weekly-timetable";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useCourseSettings } from "@/hooks/useCourseSettings";
import {
  useCompanyActiveSlots,
  useCompanyActiveTrainers,
  usePublishCoursePlan,
} from "@/hooks/useCoursePlans";
import { isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import type { CoursePlan, PlanSlotDetailed } from "@/lib/coursePlans";
import { addMinutesToTime, fillTemplate, formatDateDE, formatTimeShort, todayISO } from "@/lib/format";
import { t } from "@/i18n/de";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Name eines Slots für Listen: Kursspecial mit Titel, sonst Kurstyp. */
function slotLabel(s: TimetableSlot): string {
  if (s.is_special) return s.title || s.course_type_name || t.plans.specialDefaultTitle;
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
/** Auswahlwert für „kein Team Teach“. */
const NO_PARTNER = "__none";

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
  /** Slot, der beim Öffnen direkt zum Bearbeiten geladen wird (z. B. Stift-Icon im Stundenplan). */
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
  const [draftSlots, setDraftSlots] = useState<TimetableSlot[]>(() =>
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
    }))
  );

  const initialEditSlot = initialEditSlotId
    ? (draftSlots.find((s) => s.id === initialEditSlotId) ?? null)
    : null;

  const [editingSlotId, setEditingSlotId] = useState<string | null>(initialEditSlot?.id ?? null);
  const [weekday, setWeekday] = useState<string>(String(initialEditSlot?.weekday ?? 1));
  const [startTime, setStartTime] = useState<string>(initialEditSlot?.start_time ?? "18:00");
  const [endTime, setEndTime] = useState<string>(initialEditSlot?.end_time ?? "19:00");
  const [isSpecial, setIsSpecial] = useState<boolean>(initialEditSlot?.is_special ?? false);
  const [title, setTitle] = useState<string>(initialEditSlot?.title ?? "");
  const [courseTypeId, setCourseTypeId] = useState<string>(
    initialEditSlot ? (initialEditSlot.course_type_id ?? OPEN) : "",
  );
  const [trainerId, setTrainerId] = useState<string>(
    initialEditSlot ? (initialEditSlot.trainer_id ?? OPEN) : "",
  );
  const [partnerId, setPartnerId] = useState<string>(
    initialEditSlot?.team_teach_trainer_id ?? NO_PARTNER,
  );
  const [slotError, setSlotError] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Bei Kursspecials sind „offen“ (OPEN) und damit kein Kurstyp bzw. keine Trainer:in erlaubt.
  const courseTypeOpen = isSpecial && courseTypeId === OPEN;
  const trainerOpen = isSpecial && trainerId === OPEN;
  const selectedCourseType = courseTypeOpen
    ? null
    : (courseTypes?.find((ct) => ct.id === courseTypeId) ?? courseTypes?.[0] ?? null);
  const effectiveCourseTypeId = courseTypeOpen ? OPEN : courseTypeId && courseTypeId !== OPEN ? courseTypeId : selectedCourseType?.id || "";

  const selectedTrainer = trainerOpen
    ? null
    : (trainers?.find((tr) => tr.trainer_id === trainerId) ?? trainers?.[0] ?? null);
  const effectiveTrainerId = trainerOpen ? OPEN : trainerId && trainerId !== OPEN ? trainerId : selectedTrainer?.trainer_id || "";

  // Team Teach im Plan: nur mit fester erster Trainer:in und wenn die Einstellung „Team Teach
  // erlauben“ an ist. Eine schon gesetzte zweite Trainer:in bleibt sichtbar, damit sie sich
  // entfernen lässt.
  const partnerOptions = (trainers ?? []).filter((tr) => tr.trainer_id !== selectedTrainer?.trainer_id);
  const selectedPartner =
    trainerOpen || partnerId === NO_PARTNER
      ? null
      : (partnerOptions.find((tr) => tr.trainer_id === partnerId) ?? null);
  const showPartner = !trainerOpen && (!!courseSettings?.team_teach || partnerId !== NO_PARTNER);

  function handleSpecialChange(next: boolean) {
    setIsSpecial(next);
    if (next) {
      setCourseTypeId(OPEN);
      setTrainerId(OPEN);
    } else {
      if (courseTypeId === OPEN) setCourseTypeId("");
      if (trainerId === OPEN) setTrainerId("");
    }
  }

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

  function handleCourseTypeChange(nextId: string | null) {
    if (!nextId) return;
    setCourseTypeId(nextId);
    const ct = courseTypes?.find((item) => item.id === nextId);
    if (ct) {
      setEndTime(addMinutesToTime(startTime, ct.default_duration_min));
    }
  }

  function handleStartTimeChange(nextStart: string) {
    setStartTime(nextStart);
    if (selectedCourseType && nextStart) {
      setEndTime(addMinutesToTime(nextStart, selectedCourseType.default_duration_min));
    }
  }

  function handleAddSlot() {
    setSlotError(null);
    setPublishError(null);

    if (!courseTypeOpen && !selectedCourseType) {
      setSlotError(t.plans.missingCourseTypes);
      return;
    }
    if (!trainerOpen && !selectedTrainer) {
      setSlotError(t.plans.missingTrainers);
      return;
    }
    if (!startTime || !endTime || endTime <= startTime) {
      setSlotError(t.plans.invalidTimeRange);
      return;
    }
    const trimmedTitle = title.trim();
    if (isSpecial && trimmedTitle.length > 80) {
      setSlotError(t.plans.specialTitleTooLong);
      return;
    }

    const nextSlot: Omit<TimetableSlot, "id"> = {
      weekday: Number(weekday),
      start_time: startTime,
      end_time: endTime,
      course_type_id: selectedCourseType?.id ?? null,
      course_type_name: selectedCourseType?.name ?? null,
      trainer_id: selectedTrainer?.trainer_id ?? null,
      trainer_name: selectedTrainer?.full_name ?? null,
      trainer_email: selectedTrainer?.email ?? null,
      team_teach_trainer_id: selectedPartner?.trainer_id ?? null,
      team_teach_trainer_name: selectedPartner?.full_name ?? null,
      team_teach_trainer_email: selectedPartner?.email ?? null,
      is_special: isSpecial,
      title: isSpecial ? trimmedTitle || null : null,
    };

    if (editingSlotId) {
      setDraftSlots((prev) =>
        prev.map((s) => (s.id === editingSlotId ? { ...nextSlot, id: s.id } : s))
      );
      setEditingSlotId(null);
      return;
    }

    setDraftSlots((prev) => [
      ...prev,
      { ...nextSlot, id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` },
    ]);
  }

  function handleRemoveSlot(id: string) {
    setDraftSlots((prev) => prev.filter((s) => s.id !== id));
    if (editingSlotId === id) setEditingSlotId(null);
  }

  function handleEditSlot(slot: TimetableSlot) {
    setSlotError(null);
    setEditingSlotId(slot.id);
    setWeekday(String(slot.weekday));
    setStartTime(formatTimeShort(slot.start_time));
    setEndTime(formatTimeShort(slot.end_time));
    setIsSpecial(slot.is_special ?? false);
    setTitle(slot.title ?? "");
    setCourseTypeId(slot.course_type_id ?? OPEN);
    setTrainerId(slot.trainer_id ?? OPEN);
    setPartnerId(slot.team_teach_trainer_id ?? NO_PARTNER);
    document.getElementById("plan-slot-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function cancelSlotEdit() {
    setEditingSlotId(null);
    setSlotError(null);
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-primary-200 bg-primary-50/70 p-4 dark:border-primary-800 dark:bg-primary-950/50">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="max-w-2xl text-sm text-foreground">{t.plans.versionBanner}</p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="plan-valid-from" className="text-xs">
              {t.plans.validFrom}
            </Label>
            <Input
              id="plan-valid-from"
              type="date"
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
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

      {/* Quick-Add-Leiste zum Hinzufügen bzw. Bearbeiten eines Slots */}
      <div
        id="plan-slot-form"
        className={
          editingSlotId
            ? "rounded-xl border border-primary-300 bg-card p-5 ring-2 ring-primary/15 dark:border-primary-700"
            : "rounded-xl border border-border bg-card p-5"
        }
      >
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {editingSlotId ? (
              <Pencil className="size-4 text-primary" />
            ) : (
              <Plus className="size-4 text-primary" />
            )}
            <h3 className="font-heading text-sm font-bold">
              {editingSlotId ? t.plans.editSlotTitle : t.plans.addSlotTitle}
            </h3>
          </div>
          {editingSlotId && (
            <Button type="button" variant="ghost" size="sm" onClick={cancelSlotEdit} className="gap-1">
              <X className="size-3.5" />
              <span>{t.plans.cancelSlotEdit}</span>
            </Button>
          )}
        </div>

        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[135px_108px_108px_1fr_1fr_auto]">
          <div className="space-y-1.5">
            <Label htmlFor="slot-weekday">{t.plans.weekday}</Label>
            <Select value={weekday} onValueChange={(v) => v && setWeekday(v)}>
              <SelectTrigger id="slot-weekday" className="w-full">
                <SelectValue>
                  {(value: string) =>
                    t.plans.weekdays[Number(value) as keyof typeof t.plans.weekdays]
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {WEEKDAYS.map((day) => (
                  <SelectItem key={day} value={String(day)}>
                    {t.plans.weekdays[day]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="slot-start">{t.plans.startTime}</Label>
            <Input
              id="slot-start"
              type="time"
              value={startTime}
              onChange={(e) => handleStartTimeChange(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="slot-end">{t.plans.endTime}</Label>
            <Input
              id="slot-end"
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="slot-course-type">{t.plans.courseType}</Label>
            <Select
              value={effectiveCourseTypeId}
              onValueChange={handleCourseTypeChange}
              disabled={noCourseTypes && !isSpecial}
            >
              <SelectTrigger id="slot-course-type" className="w-full">
                <SelectValue placeholder={t.plans.selectCourseType}>
                  {(value: string) =>
                    value === OPEN
                      ? t.plans.specialCourseTypeOpen
                      : (courseTypes?.find((ct) => ct.id === value)?.name ?? t.plans.selectCourseType)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {isSpecial && <SelectItem value={OPEN}>{t.plans.specialCourseTypeOpen}</SelectItem>}
                {(courseTypes ?? []).map((ct) => (
                  <SelectItem key={ct.id} value={ct.id}>
                    {ct.name} ({ct.default_duration_min} {t.courseTypes.minutesUnit})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="slot-trainer">{t.plans.trainer}</Label>
            <Select
              value={effectiveTrainerId}
              onValueChange={(v) => v && setTrainerId(v)}
              disabled={noTrainers && !isSpecial}
            >
              <SelectTrigger id="slot-trainer" className="w-full">
                <SelectValue placeholder={t.plans.selectTrainer}>
                  {(value: string) => {
                    if (value === OPEN) return t.plans.specialTrainerOpen;
                    const tr = trainers?.find((item) => item.trainer_id === value);
                    return tr ? tr.full_name || tr.email : t.plans.selectTrainer;
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {isSpecial && <SelectItem value={OPEN}>{t.plans.specialTrainerOpen}</SelectItem>}
                {(trainers ?? []).map((tr) => (
                  <SelectItem key={tr.trainer_id} value={tr.trainer_id}>
                    {tr.full_name ? `${tr.full_name} (${tr.email})` : tr.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            variant={editingSlotId ? "default" : "secondary"}
            onClick={handleAddSlot}
            disabled={!isSpecial && (noCourseTypes || noTrainers)}
            className="gap-1.5"
          >
            {editingSlotId ? <Check className="size-4" /> : <Plus className="size-4" />}
            <span>{editingSlotId ? t.plans.applySlotChange : t.plans.addSlot}</span>
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-border pt-3">
          <label htmlFor="slot-special" className="flex cursor-pointer items-start gap-2.5">
            <input
              id="slot-special"
              type="checkbox"
              checked={isSpecial}
              onChange={(e) => handleSpecialChange(e.target.checked)}
              className="mt-0.5 size-4 accent-primary"
            />
            <span>
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="size-3.5 text-primary" />
                {t.plans.specialLabel}
              </span>
              <span className="block max-w-md text-xs text-muted-foreground">{t.plans.specialHint}</span>
            </span>
          </label>
          {showPartner && (
            <div className="min-w-56 flex-1 space-y-1.5 sm:max-w-xs">
              <Label htmlFor="slot-team-teach">{t.plans.teamTeachPartner}</Label>
              <Select value={selectedPartner?.trainer_id ?? NO_PARTNER} onValueChange={(v) => v && setPartnerId(v)}>
                <SelectTrigger id="slot-team-teach" className="w-full">
                  <SelectValue>
                    {(value: string) => {
                      if (value === NO_PARTNER) return t.plans.teamTeachNone;
                      const tr = partnerOptions.find((item) => item.trainer_id === value);
                      return tr ? tr.full_name || tr.email : t.plans.teamTeachNone;
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PARTNER}>{t.plans.teamTeachNone}</SelectItem>
                  {partnerOptions.map((tr) => (
                    <SelectItem key={tr.trainer_id} value={tr.trainer_id}>
                      {tr.full_name ? `${tr.full_name} (${tr.email})` : tr.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t.plans.teamTeachPartnerHint}</p>
            </div>
          )}
          {isSpecial && (
            <div className="min-w-56 flex-1 space-y-1.5 sm:max-w-xs">
              <Label htmlFor="slot-title">{t.plans.specialTitleLabel}</Label>
              <Input
                id="slot-title"
                value={title}
                maxLength={80}
                placeholder={t.plans.specialTitlePlaceholder}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          )}
        </div>

        {slotError && <p className="mt-2.5 text-sm text-destructive">{slotError}</p>}
      </div>

      {/* Live-Vorschau als 7-Spalten-Stundenplan mit Entfernen-Icons */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">
            <Calendar className="size-3.5 text-primary" />
            <span>{t.plans.editPreviewHint}</span>
          </div>
          <span className="text-xs font-semibold text-muted-foreground">
            {draftSlots.length}{" "}
            {draftSlots.length === 1 ? t.plans.courseSingular : t.plans.coursesPerWeek}
          </span>
        </div>

        <WeeklyTimetable
          slots={draftSlots}
          onRemoveSlot={handleRemoveSlot}
          onEditSlot={handleEditSlot}
          editingSlotId={editingSlotId}
          markers={existingPlan ? diff.markers : undefined}
          warnings={warnings}
        />
        {existingPlan && diff.removed.length > 0 && (
          <div className="mt-3 rounded-xl border border-dashed border-border bg-card p-3" data-testid="plan-removed">
            <p className="mb-2 text-xs font-bold text-muted-foreground">{t.plans.removedTitle}</p>
            <ul className="flex flex-wrap gap-2">
              {diff.removed.map((slot) => (
                <li key={slot.id} className="rounded-lg bg-muted px-2.5 py-1 text-[13px] text-muted-foreground line-through">
                  {t.plans.weekdaysShort[slot.weekday as keyof typeof t.plans.weekdaysShort]}{" "}
                  {slot.start_time} {slotLabel(slot)} · {trainerLabel(slot)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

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
        <Button type="button" onClick={onPublish} disabled={publishing || noChanges} className="flex-1 gap-1.5">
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
