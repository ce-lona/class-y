"use client";

import { useState } from "react";
import { AlertCircle, Check, Info } from "lucide-react";
import { DurationChoice, keptDuration } from "@/components/duration-choice";
import { ChoicePills } from "@/components/choice-pills";
import { SearchSelect } from "@/components/search-select";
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
  const [trainerId, setTrainerId] = useState("");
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

  const trainerOptions = (trainers ?? [])
    .map((tr) => ({ value: tr.trainer_id, label: tr.full_name || tr.email, description: tr.email }))
    .sort((a, b) => a.label.localeCompare(b.label, "de", { sensitivity: "base" }));
  const courseTypeOptions = courseTypes.map((ct) => ({ value: ct.id, label: ct.name }));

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
        <Label htmlFor="admin-log-trainer">{L.trainerLabel}</Label>
        <SearchSelect
          id="admin-log-trainer"
          value={trainerId}
          onValueChange={setTrainerId}
          options={trainerOptions}
          placeholder={L.trainerPlaceholder}
          searchPlaceholder={L.trainerSearch}
          emptyText={trainers && trainers.length === 0 ? L.noTrainers : L.trainerEmpty}
        />
      </div>

      {/* Nur bei mehreren Studios eine Auswahl, sonst ist das Studio klar. */}
      {studios.length > 1 && (
        <div className="space-y-1.5">
          <div className="text-sm font-semibold">{L.studioLabel}</div>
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
          <Label htmlFor="admin-log-date">{L.dateLabel}</Label>
          <DateInput id="admin-log-date" value={date} onChange={setDate} max={todayISO()} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-log-start">{L.startLabel}</Label>
          <TimeInput id="admin-log-start" value={startTime} onChange={changeStart} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-log-end">{L.endLabel}</Label>
          <TimeInput id="admin-log-end" value={endTime} onChange={setEndTime} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="admin-log-course-type">{L.courseTypeLabel}</Label>
        {courseTypeOptions.length <= MAX_TYPE_PILLS ? (
          <ChoicePills
            label={L.courseTypeLabel}
            value={courseType?.id ?? null}
            onChange={pickCourseType}
            options={courseTypeOptions}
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

      <ParticipantsField
        id="admin-log-participants"
        mode={participantsMode}
        value={participants}
        onChange={setParticipants}
      />

      <div className="space-y-1.5">
        <Label htmlFor="admin-log-notes">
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

      <div className="space-y-2">
        <Button type="submit" size="lg" disabled={logCourse.isPending} className="h-11 w-full gap-2">
          <Check className="size-4" />
          <span>{L.save}</span>
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} className="w-full">
          {t.common.cancel}
        </Button>
      </div>
    </form>
  );
}
