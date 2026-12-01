"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  Building2,
  CalendarDays,
  Check,
  Clock,
  Dumbbell,
  Info,
  ListChecks,
  StickyNote,
  UserRound,
  Users,
} from "lucide-react";
import { DurationChoice, durationForCourseType, keptDuration } from "@/components/duration-choice";
import { ChoicePills } from "@/components/choice-pills";
import { SearchSelect } from "@/components/search-select";
import { TrainerChipsField, type TrainerChipOption } from "@/components/trainer-chips-field";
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
import {
  useCompanyMonitoring,
  useCourseEntryContractInfo,
  useLogCourseForTrainer,
  useResolveOverdueCourse,
} from "@/hooks/useMonitoring";
import { formatMonth } from "@/lib/billingExport";
import { courseSessionErrorCode, hasCourseStarted } from "@/lib/courseSessions";
import { isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import type { MonitoringRow } from "@/lib/monitoring";
import { addMinutesToTime, fillTemplate, formatDateDE, formatTimeShort, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const L = t.adminLogCourse;
/** Icons vor den Feldbeschriftungen. */
const ICON = "size-4 text-muted-foreground";
/** Auswahlwert „Zusatzkurs“ (nicht im Kursplan). */
const EXTRA = "__extra";

/** Ein Termin aus dem Kursplan am gewählten Tag. */
interface PlanSlot {
  slotId: string;
  /** Noch nicht eingetragener Termin (bzw. bei Team Teach für eine Person noch offen). */
  open: MonitoringRow | null;
  /** Schon eingetragener Termin (für Anzeige „Erfasst“). */
  logged: MonitoringRow | null;
}

/** Plan-Termine des Tags aus der Kursliste: offen oder schon erfasst, nach Beginn sortiert. */
function planSlotsOf(rows: MonitoringRow[]): PlanSlot[] {
  const map = new Map<string, PlanSlot>();
  for (const row of rows) {
    if (!row.course_plan_slot_id) continue;
    const entry = map.get(row.course_plan_slot_id) ?? { slotId: row.course_plan_slot_id, open: null, logged: null };
    if (row.session_id) {
      // Eintrag der ersten Person zählt (Team-Teach-Einträge der zweiten Person tragen team_teach_lead_name).
      if (!entry.logged || (entry.logged.team_teach_lead_name && !row.team_teach_lead_name)) entry.logged = row;
    } else {
      entry.open = row;
    }
    map.set(row.course_plan_slot_id, entry);
  }
  const sample = (s: PlanSlot) => (s.open ?? s.logged)!;
  return [...map.values()].sort((a, b) => sample(a).start_time.localeCompare(sample(b).start_time));
}

/**
 * „Kurs für Trainer:in eintragen“: Plattform-, Firmen- und Studio-Admins tragen einen Kurs für eine
 * Trainer:in ein, entweder einen Termin aus dem Kursplan (gegeben oder ausgefallen; Vertretung wird
 * erkannt) oder einen Zusatzkurs. Vor Beginn der Vereinbarung wird der Kurs zur Nachmeldung.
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
    <Drawer open={open} onClose={onClose} title={L.title} description={L.description} className="max-w-lg">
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
  // Gewählter Plan-Termin (slot id), EXTRA oder noch nichts.
  const [pick, setPick] = useState<string | null>(null);
  const [status, setStatus] = useState<"completed" | "cancelled">("completed");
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
  const resolve = useResolveOverdueCourse();

  const participantsMode = settings?.participants_mode ?? "off";
  const effectiveStudioId = studios.some((s) => s.id === studioId) ? studioId : "";
  const courseTypes = (allCourseTypes ?? []).filter((ct) =>
    isCourseTypeAvailableInStudio(ct, effectiveStudioId),
  );
  const courseType = courseTypes.find((ct) => ct.id === courseTypeId) ?? null;

  // Kursplan des Tags (gleiche Daten wie die Kursliste).
  const { data: dayRows, isLoading: slotsLoading } = useCompanyMonitoring({
    companyId,
    from: effectiveStudioId ? date : "",
    to: effectiveStudioId ? date : "",
    studioId: effectiveStudioId || null,
  });
  const slots = effectiveStudioId && date ? planSlotsOf(dayRows ?? []) : [];
  const slotsReady = !!effectiveStudioId && !!date && !slotsLoading;
  // Ohne Plan-Termine an dem Tag ist es ein Zusatzkurs.
  const effectivePick = pick ?? (slotsReady && slots.length === 0 ? EXTRA : null);
  const isExtra = effectivePick === EXTRA;
  const slot = slots.find((s) => s.slotId === effectivePick && s.open)?.open ?? null;
  const isCancelled = !!slot && status === "cancelled";

  const teamTeach = !!settings?.team_teach;
  const trainerId = trainerIds[0] ?? "";

  // Geplante Personen immer wählbar, auch wenn ihre Vereinbarung inzwischen beendet ist.
  const trainerOptions: TrainerChipOption[] = [...(trainers ?? [])];
  for (const s of slots) {
    const row = s.open;
    if (!row) continue;
    for (const [id, name] of [
      [row.trainer_id, row.trainer_name],
      [row.team_teach_partner_id ?? null, row.team_teach_partner_name ?? null],
    ] as const) {
      if (id && !trainerOptions.some((o) => o.trainer_id === id)) {
        trainerOptions.push({ trainer_id: id, full_name: name, email: "" });
      }
    }
  }
  const nameOf = (id: string) => {
    const o = trainerOptions.find((x) => x.trainer_id === id);
    return o?.full_name || o?.email || "";
  };

  // Vertretung: andere Person als im Plan, oder die angenommene Vertretung selbst.
  const plannedIds = slot ? [slot.trainer_id, slot.team_teach_partner_id ?? null].filter(Boolean) : [];
  const substitutionFor =
    slot && trainerId && slot.trainer_id && !plannedIds.includes(trainerId)
      ? { name: slot.trainer_name ?? "", accepted: false }
      : slot && trainerId === slot.trainer_id && slot.is_substitution && slot.scheduled_trainer_name
        ? { name: slot.scheduled_trainer_name, accepted: true }
        : null;

  // Vereinbarung am Kurstag bzw. Nachmeldung
  const { data: contractInfo } = useCourseEntryContractInfo({
    studioId: effectiveStudioId,
    trainerId,
    date,
  });
  const notCleared = !!contractInfo && !contractInfo.cleared && !contractInfo.late_month;
  const lateInfo = contractInfo?.late_month && !isCancelled ? contractInfo : null;
  const notClearedReason = notCleared ? fillTemplate(L.notClearedReason, { name: nameOf(trainerId) }) : null;

  const courseTypeOptions = courseTypes.map((ct) => ({
    value: ct.id,
    label: ct.name,
    icon: <CourseTypeIcon courseTypeId={ct.id} name={ct.name} variant="plain" />,
  }));
  // Kursspecials im Plan dürfen das Format offen lassen.
  const needsCourseType = isExtra || (!!slot && !slot.course_type_id);

  function pickSlot(next: string) {
    setPick(next);
    setStatus("completed");
    setErrorMsg(null);
    const row = slots.find((s) => s.slotId === next)?.open;
    // Noch niemand gewählt: Person(en) aus dem Plan übernehmen.
    if (row && trainerIds.length === 0 && row.trainer_id) {
      setTrainerIds(
        row.team_teach_partner_id && teamTeach ? [row.trainer_id, row.team_teach_partner_id] : [row.trainer_id],
      );
    }
  }

  function resetPick() {
    setPick(null);
    setStatus("completed");
  }

  function pickCourseType(nextId: string) {
    setCourseTypeId(nextId);
    const ct = courseTypes.find((item) => item.id === nextId);
    if (isExtra && ct && startTime) setEndTime(addMinutesToTime(startTime, durationForCourseType(ct, startTime, endTime)));
  }

  function changeStart(nextStart: string) {
    setStartTime(nextStart);
    if (courseType && nextStart) {
      setEndTime(addMinutesToTime(nextStart, keptDuration(courseType, startTime, endTime)));
    }
  }

  function errorText(err: unknown): string {
    const code = courseSessionErrorCode(err);
    if (code === "month_invoiced") return t.platformInvoices.lockError;
    if (slot && code === "already_logged") return L.errors.slot_already_logged;
    if (code === "not_overdue") return L.errors.course_not_started;
    return code in L.errors ? L.errors[code as keyof typeof L.errors] : L.errors.generic;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const partnerId = trainerIds[1] ?? null;
    if (!trainerId) return setErrorMsg(L.errors.trainer_required);
    if (!effectiveStudioId) return setErrorMsg(L.errors.studio_required);
    if (!date) return setErrorMsg(L.errors.date_required);
    if (!slot && !isExtra) return setErrorMsg(L.errors.course_required);
    if (needsCourseType && !courseType) return setErrorMsg(L.errors.course_type_required);
    if (!isCancelled) {
      const tnError = participantsError(participantsMode, participants);
      if (tnError) return setErrorMsg(tnError);
    }

    try {
      if (slot) {
        if (!hasCourseStarted(date, slot.start_time)) return setErrorMsg(L.errors.course_not_started);
        await resolve.mutateAsync({
          slotId: slot.course_plan_slot_id!,
          date,
          status,
          trainerId,
          // Ausgefallen zählt nur der eine Eintrag der ersten Person.
          teamTeachTrainerId: isCancelled ? null : partnerId,
          courseTypeId: needsCourseType ? courseType!.id : null,
          participantCount: participantsMode === "off" || isCancelled ? null : parseParticipants(participants),
          notes,
        });
      } else {
        if (!startTime || !endTime || endTime <= startTime) return setErrorMsg(L.errors.invalid_time_range);
        if (!hasCourseStarted(date, startTime)) return setErrorMsg(L.errors.course_not_started);
        await logCourse.mutateAsync({
          studioId: effectiveStudioId,
          trainerId,
          teamTeachTrainerId: partnerId,
          date,
          startTime,
          endTime,
          courseTypeId: courseType!.id,
          participantCount: participantsMode === "off" ? null : parseParticipants(participants),
          notes,
        });
      }
      onDone();
    } catch (err) {
      setErrorMsg(errorText(err));
    }
  }

  const pending = logCourse.isPending || resolve.isPending;

  return (
    <form onSubmit={handleSubmit} className="space-y-5" data-testid="admin-log-course-form">
      <div className="space-y-1.5">
        <Label htmlFor="admin-log-trainer">
          <UserRound className={ICON} aria-hidden="true" />
          {L.trainerLabel}
        </Label>
        <TrainerChipsField
          id="admin-log-trainer"
          trainers={trainerOptions}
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
              resetPick();
            }}
            options={studios.map((s) => ({ value: s.id, label: s.name }))}
          />
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="admin-log-date">
          <CalendarDays className={ICON} aria-hidden="true" />
          {L.dateLabel}
        </Label>
        <DateInput
          id="admin-log-date"
          value={date}
          onChange={(v) => {
            setDate(v);
            resetPick();
          }}
          max={todayISO()}
          className="max-w-[200px]"
        />
      </div>

      {/* Welcher Kurs? Termine des Kursplans an dem Tag oder Zusatzkurs */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-sm font-medium" id="admin-log-which">
          <ListChecks className={ICON} aria-hidden="true" />
          {L.whichCourse}
        </div>
        {!effectiveStudioId ? (
          <Hint>{L.pickStudioFirst}</Hint>
        ) : !slotsReady ? (
          <Hint>{L.slotsLoading}</Hint>
        ) : (
          <div
            role="radiogroup"
            aria-labelledby="admin-log-which"
            className="overflow-hidden rounded-lg border border-border"
          >
            {slots.map((s) => (
              <SlotOption
                key={s.slotId}
                slot={s}
                date={date}
                checked={effectivePick === s.slotId}
                onPick={() => pickSlot(s.slotId)}
              />
            ))}
            <OptionRow checked={isExtra} onPick={() => pickSlot(EXTRA)}>
              <span className="font-semibold">{L.extraTitle}</span>
              <span className="min-w-0">
                {L.extraLabel}
                <span className="block text-xs text-muted-foreground">{L.extraSub}</span>
              </span>
            </OptionRow>
          </div>
        )}
      </div>

      {slot && substitutionFor && (
        <p className="flex items-start gap-2 rounded-lg bg-note-bg px-3.5 py-2.5 text-xs text-note">
          <ArrowLeftRight className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {fillTemplate(substitutionFor.accepted ? L.substitutionAcceptedHint : L.substitutionHint, {
              name: substitutionFor.name,
            })}
          </span>
        </p>
      )}

      {slot && (
        <>
          <div className="space-y-1.5">
            <div className="text-sm font-medium">{L.statusQuestion}</div>
            <ChoicePills
              label={L.statusQuestion}
              value={status}
              onChange={setStatus}
              options={[
                { value: "completed", label: L.statusGiven },
                { value: "cancelled", label: L.statusCancelled },
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              {needsCourseType ? (
                <CourseTypeSelect value={courseType?.id ?? ""} onChange={pickCourseType} options={courseTypeOptions} />
              ) : (
                <>
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Dumbbell className={ICON} aria-hidden="true" />
                    {L.courseTypeLabel}
                  </div>
                  <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">{slot.course_type_name}</p>
                </>
              )}
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Clock className={ICON} aria-hidden="true" />
                {t.plans.startEnd}
              </div>
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm tabular-nums">
                {fillTemplate(L.planTime, {
                  start: formatTimeShort(slot.start_time),
                  end: formatTimeShort(slot.end_time),
                })}
              </p>
            </div>
          </div>
        </>
      )}

      {isExtra && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <CourseTypeSelect value={courseType?.id ?? ""} onChange={pickCourseType} options={courseTypeOptions} />
            </div>
          </div>
          {/* Beginn – Ende | Dauer */}
          <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
            <div className="space-y-1.5">
              <Label htmlFor="admin-log-start">
                <Clock className={ICON} aria-hidden="true" />
                {t.plans.startEnd}
              </Label>
              <div className="flex items-center gap-2">
                <TimeInput id="admin-log-start" aria-label={L.startLabel} value={startTime} onChange={changeStart} className="w-24 text-center" />
                <span className="text-muted-foreground">–</span>
                <TimeInput id="admin-log-end" aria-label={L.endLabel} value={endTime} onChange={setEndTime} className="w-24 text-center" />
              </div>
            </div>
            <DurationChoice courseType={courseType} courseTypes={courseTypes} startTime={startTime} endTime={endTime} onPick={setEndTime} />
          </div>
        </>
      )}

      {!slot && !isExtra && slotsReady && <Hint>{L.pickHint}</Hint>}

      {(slot || isExtra) && lateInfo && lateInfo.late_month && (
        <p className="flex items-start gap-2 rounded-lg bg-accent px-3.5 py-2.5 text-xs text-accent-foreground">
          <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {fillTemplate(L.lateHint, {
              name: nameOf(trainerId),
              from: lateInfo.contract_from ? formatDateDE(lateInfo.contract_from) : "",
              month: formatMonth(lateInfo.late_month.slice(0, 7)),
            })}
          </span>
        </p>
      )}

      {notCleared && (
        <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-3.5 py-2.5 text-xs text-warning">
          <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>{fillTemplate(L.notClearedHint, { name: nameOf(trainerId), date: formatDateDE(date) })}</span>
        </p>
      )}

      {(slot || isExtra) && !isCancelled && (
        <ParticipantsField
          id="admin-log-participants"
          mode={participantsMode}
          value={participants}
          onChange={setParticipants}
          labelIcon={<Users className={ICON} aria-hidden="true" />}
        />
      )}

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
          placeholder={slot ? L.notesPlaceholderPlan : L.notesPlaceholder}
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
        <Button
          type="submit"
          size="lg"
          disabled={pending || notCleared}
          disabledReason={notClearedReason}
          className="h-11 w-full gap-2 sm:w-auto"
        >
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

function Hint({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-muted/60 px-3.5 py-2.5 text-xs text-muted-foreground">
      <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function CourseTypeSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (id: string) => void;
  options: { value: string; label: string; icon: React.ReactNode }[];
}) {
  return (
    <>
      <Label htmlFor="admin-log-course-type">
        <Dumbbell className={ICON} aria-hidden="true" />
        {L.courseTypeLabel}
      </Label>
      <SearchSelect
        id="admin-log-course-type"
        value={value}
        onValueChange={onChange}
        options={options}
        placeholder={L.courseTypePlaceholder}
        searchPlaceholder={L.courseTypeSearch}
        emptyText={L.courseTypeEmpty}
      />
    </>
  );
}

/** Zeile der Auswahlliste „Welcher Kurs?“ (Radio). */
function OptionRow({
  checked,
  disabled = false,
  onPick,
  children,
  tag,
}: {
  checked: boolean;
  disabled?: boolean;
  onPick: () => void;
  children: React.ReactNode;
  tag?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onPick()}
      className={cn(
        "grid w-full grid-cols-[16px_76px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1 border-t border-border px-3 py-2.5 text-left text-sm first:border-t-0 sm:grid-cols-[16px_84px_minmax(0,1fr)_auto]",
        checked ? "bg-accent" : disabled ? "cursor-default text-muted-foreground" : "bg-card hover:bg-muted/50",
      )}
    >
      <span
        className={cn(
          "grid size-4 place-items-center rounded-full border-[1.5px]",
          checked ? "border-primary" : "border-input",
        )}
        aria-hidden="true"
      >
        {checked && <span className="size-2 rounded-full bg-primary" />}
      </span>
      {children}
      {tag ? <span className="col-start-3 justify-self-start sm:col-start-auto">{tag}</span> : <span className="hidden sm:block" />}
    </button>
  );
}

function SlotTag({ tone, children }: { tone: "ok" | "warn" | "note" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "whitespace-nowrap rounded-md px-1.5 text-xs font-semibold leading-5",
        tone === "ok" && "bg-success-bg text-success",
        tone === "warn" && "bg-warning-bg text-warning",
        tone === "note" && "bg-note-bg text-note",
        tone === "muted" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function SlotOption({
  slot,
  date,
  checked,
  onPick,
}: {
  slot: PlanSlot;
  date: string;
  checked: boolean;
  onPick: () => void;
}) {
  const row = (slot.open ?? slot.logged)!;
  const open = slot.open;
  const started = hasCourseStarted(date, row.start_time);
  // Erfasst oder noch nicht begonnen: nicht wählbar, der Grund steht im Tag daneben.
  const disabled = !open || !started;
  const title = row.course_type_name ?? row.slot_title ?? t.plans.specialDefaultTitle;
  // Wer laut Plan dran ist (bei angenommener Vertretung die ursprüngliche Person).
  const plannedNames = open
    ? [open.scheduled_trainer_name ?? open.trainer_name, open.team_teach_partner_name].filter(Boolean).join(" + ")
    : (row.scheduled_trainer_name ?? row.trainer_name ?? "");
  const firstName = (name: string | null) => (name ?? "").split(" ")[0];

  const tag = !open ? (
    <SlotTag tone={row.status === "cancelled" ? "muted" : "ok"}>
      {row.status === "cancelled" ? L.tagCancelled : L.tagLogged}
    </SlotTag>
  ) : !started ? (
    <SlotTag tone="muted">{fillTemplate(L.tagStartsAt, { time: formatTimeShort(row.start_time) })}</SlotTag>
  ) : open.is_substitution ? (
    <SlotTag tone="note">{fillTemplate(L.tagSubstitute, { name: firstName(open.trainer_name) })}</SlotTag>
  ) : open.status === "overdue" ? (
    <SlotTag tone="warn">{L.tagOverdue}</SlotTag>
  ) : (
    <SlotTag tone="warn">{L.tagOpen}</SlotTag>
  );

  return (
    <OptionRow checked={checked} disabled={disabled} onPick={onPick} tag={tag}>
      <span className="whitespace-nowrap font-semibold tabular-nums">
        {formatTimeShort(row.start_time)} – {formatTimeShort(row.end_time)}
      </span>
      <span className="min-w-0">
        {title}
        <span className="block text-xs text-muted-foreground">
          {plannedNames ? fillTemplate(L.slotSub, { names: plannedNames }) : L.slotSubOpen}
        </span>
      </span>
    </OptionRow>
  );
}
