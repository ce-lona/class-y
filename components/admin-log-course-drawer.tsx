"use client";

import { useState } from "react";
import { AlertCircle, Building2, CalendarDays, Check, Clock, Dumbbell, Info, StickyNote, UserRound, Users } from "lucide-react";
import { DurationChoice, keptDuration } from "@/components/duration-choice";
import { ChoicePills } from "@/components/choice-pills";
import { SearchSelect } from "@/components/search-select";
import { TrainerChipsField } from "@/components/trainer-chips-field";
import { CourseTypeIcon } from "@/components/course-type-icon";
import {
  ParticipantsField,
  parseParticipants,
  participantsError,
} from "@/components/session-extra-fields";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Drawer } from "@/components/ui/drawer";
import { Label } from "@/components/ui/label";
import { TimeInput } from "@/components/ui/time-input";
import { useCompanyActiveTrainers } from "@/hooks/useCoursePlans";
import { useCourseSettings } from "@/hooks/useCourseSettings";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useLogCourseForTrainer } from "@/hooks/useMonitoring";
import { courseSessionErrorCode, hasCourseStarted } from "@/lib/courseSessions";
import { isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import { addMinutesToTime, todayISO } from "@/lib/format";
import { t } from "@/i18n";

const L = t.adminLogCourse;
/** Icons vor den Feldbeschriftungen. */
const ICON = "size-4 text-muted-foreground";
/** Ab so vielen Kurstypen eine Suche statt Pills. */
const MAX_TYPE_PILLS = 6;

/**
 * „Kurs für Trainer:in eintragen“: Plattform-, Firmen- und Studio-Admins tragen einen gegebenen
 * Kurs ohne Plan-Termin (z. B. Zusatzkurs) für eine Trainer:in ein. Plan-Termine laufen über
 * „Erledigen“ in der Kursliste.
 */
export function AdminLogCourseDrawer({
  open,
  onClose,
  companyId,
  studios,
  defaultStudioId,
}: {
  open: boolean;
  onClose: () => void;
  companyId: string;
  /** Studios, für die die Person eintragen darf (Studio-Admins: nur die eigenen). */
  studios: { id: string; name: string }[];
  defaultStudioId: string | null;
}) {
  return (
    <Drawer open={open} onClose={onClose} title={L.title} description={L.description}>
      {open && (
        <AdminLogCourseForm
          companyId={companyId}
          studios={studios}
          defaultStudioId={defaultStudioId}
          onDone={onClose}
        />
      )}
    </Drawer>
  );
}

function AdminLogCourseForm({
  companyId,
  studios,
  defaultStudioId,
  onDone,
}: {
  companyId: string;
  studios: { id: string; name: string }[];
  defaultStudioId: string | null;
  onDone: () => void;
}) {
  // Erste Person gibt den Kurs, eine zweite im Team Teach (eigener Eintrag).
  const [trainerIds, setTrainerIds] = useState<string[]>([]);
  const [studioId, setStudioId] = useState(
    defaultStudioId ?? (studios.length === 1 ? studios[0].id : ""),
  );
  const [date, setDate] = useState(todayISO());
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [courseTypeId, setCourseTypeId] = useState("");
  const [participants, setParticipants] = useState("");
  const [notes, setNotes] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: trainers } = useCompanyActiveTrainers(companyId);
  const { data: settings } = useCourseSettings(companyId);
  const { data: allCourseTypes } = useCourseTypes(companyId, { approvedOnly: true });
  const logCourse = useLogCourseForTrainer();

  const participantsMode = settings?.participants_mode ?? "off";
  const effectiveStudioId = studios.some((s) => s.id === studioId) ? studioId : "";
  const courseTypes = (allCourseTypes ?? []).filter((ct) =>
    isCourseTypeAvailableInStudio(ct, effectiveStudioId),
  );
  const courseType = courseTypes.find((ct) => ct.id === courseTypeId) ?? null;

  const teamTeach = !!settings?.team_teach;
  const courseTypeOptions = courseTypes.map((ct) => ({
    value: ct.id,
    label: ct.name,
    icon: <CourseTypeIcon courseTypeId={ct.id} name={ct.name} variant="plain" />,
  }));
  const courseTypePills = courseTypes.map((ct) => ({
    value: ct.id,
    label: ct.name,
    mark: <CourseTypeIcon courseTypeId={ct.id} name={ct.name} variant="plain" />,
  }));

  function pickCourseType(nextId: string) {
    setCourseTypeId(nextId);
    const ct = courseTypes.find((item) => item.id === nextId);
    if (ct && startTime) setEndTime(addMinutesToTime(startTime, ct.default_duration_min));
  }

  function changeStart(nextStart: string) {
    setStartTime(nextStart);
    if (courseType && nextStart) {
      setEndTime(addMinutesToTime(nextStart, keptDuration(courseType, startTime, endTime)));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const [trainerId, partnerId] = trainerIds;
    if (!trainerId) return setErrorMsg(L.errors.trainer_required);
    if (!effectiveStudioId) return setErrorMsg(L.errors.studio_required);
    if (!date) return setErrorMsg(L.errors.date_required);
    if (!courseType) return setErrorMsg(L.errors.course_type_required);
    if (!startTime || !endTime || endTime <= startTime) return setErrorMsg(L.errors.invalid_time_range);
    if (!hasCourseStarted(date, startTime)) return setErrorMsg(L.errors.course_not_started);
    const tnError = participantsError(participantsMode, participants);
    if (tnError) return setErrorMsg(tnError);

    try {
      await logCourse.mutateAsync({
        studioId: effectiveStudioId,
        trainerId,
        teamTeachTrainerId: partnerId ?? null,
        date,
        startTime,
        endTime,
        courseTypeId: courseType.id,
        participantCount: participantsMode === "off" ? null : parseParticipants(participants),
        notes,
      });
      onDone();
    } catch (err) {
      const code = courseSessionErrorCode(err);
      setErrorMsg(
        code === "month_invoiced"
          ? t.platformInvoices.lockError
          : code === "team_teach_disabled"
            ? t.resolveOverdue.errors.team_teach_disabled
          : code in L.errors
            ? L.errors[code as keyof typeof L.errors]
            : L.errors.generic,
      );
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" data-testid="admin-log-course-form">
      <p className="flex items-start gap-2 rounded-lg bg-muted/60 px-3.5 py-2.5 text-xs text-muted-foreground">
        <Info className="mt-px size-3.5 shrink-0" />
        <span>{L.planHint}</span>
      </p>

      <div className="space-y-1.5">
        <Label htmlFor="admin-log-trainer">
          <UserRound className={ICON} aria-hidden="true" />
          {L.trainerLabel}
        </Label>
        <TrainerChipsField
          id="admin-log-trainer"
          trainers={trainers ?? []}
          value={trainerIds}
          onChange={setTrainerIds}
          max={teamTeach || trainerIds.length > 1 ? 2 : 1}
          emptyPlaceholder={L.trainerPlaceholder}
          searchPlaceholder={L.trainerSearch}
          emptyText={trainers && trainers.length === 0 ? L.noTrainers : L.trainerEmpty}
        />
        {teamTeach && <p className="text-xs text-muted-foreground">{t.plans.trainersHint}</p>}
      </div>

      {/* Nur bei mehreren Studios eine Auswahl, sonst ist das Studio klar. */}
      {studios.length > 1 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Building2 className={ICON} aria-hidden="true" />
            {L.studioLabel}
          </div>
          <ChoicePills
            label={L.studioLabel}
            value={effectiveStudioId || null}
            onChange={(v) => {
              setStudioId(v);
              setCourseTypeId("");
            }}
            options={studios.map((s) => ({ value: s.id, label: s.name }))}
          />
        </div>
      )}

      <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="admin-log-date">
            <CalendarDays className={ICON} aria-hidden="true" />
            {L.dateLabel}
          </Label>
          <DateInput id="admin-log-date" value={date} onChange={setDate} max={todayISO()} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-log-start">
            <Clock className={ICON} aria-hidden="true" />
            {L.startLabel}
          </Label>
          <TimeInput id="admin-log-start" value={startTime} onChange={changeStart} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-log-end">
            <Clock className={ICON} aria-hidden="true" />
            {L.endLabel}
          </Label>
          <TimeInput id="admin-log-end" value={endTime} onChange={setEndTime} />
        </div>
      </div>

      {/* Kurstyp und Teilnehmerzahl in einer Zeile */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="admin-log-course-type">
          <Dumbbell className={ICON} aria-hidden="true" />
          {L.courseTypeLabel}
        </Label>
        {courseTypeOptions.length <= MAX_TYPE_PILLS ? (
          <ChoicePills
            label={L.courseTypeLabel}
            value={courseType?.id ?? null}
            onChange={pickCourseType}
            options={courseTypePills}
          />
        ) : (
          <SearchSelect
            id="admin-log-course-type"
            value={courseType?.id ?? ""}
            onValueChange={pickCourseType}
            options={courseTypeOptions}
            placeholder={L.courseTypePlaceholder}
            searchPlaceholder={L.courseTypeSearch}
            emptyText={L.courseTypeEmpty}
          />
        )}
        <DurationChoice courseType={courseType} startTime={startTime} endTime={endTime} onPick={setEndTime} />
      </div>

      <div className="shrink-0">
        <ParticipantsField
          id="admin-log-participants"
          mode={participantsMode}
          value={participants}
          onChange={setParticipants}
          labelIcon={<Users className={ICON} aria-hidden="true" />}
        />
      </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="admin-log-notes">
          <StickyNote className={ICON} aria-hidden="true" />
          {t.resolveOverdue.notesLabel}{" "}
          <span className="font-normal text-muted-foreground">({t.trainer.optional})</span>
        </Label>
        <textarea
          id="admin-log-notes"
          rows={3}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={L.notesPlaceholder}
          className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg bg-destructive-bg px-3.5 py-2.5 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Mobil: Eintragen oben, volle Breite. Desktop: Abbrechen links, Eintragen rechts. */}
      <div className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-between">
        <Button type="submit" size="lg" disabled={logCourse.isPending} className="h-11 w-full gap-2 sm:w-auto">
          <Check className="size-4" />
          <span>{L.save}</span>
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} className="w-full sm:w-auto">
          {t.common.cancel}
        </Button>
      </div>
    </form>
  );
}
