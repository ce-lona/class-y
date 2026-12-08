"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CalendarDays,
  ChevronRight,
  Clock,
  Dumbbell,
  Info,
  MessageSquare,
  StickyNote,
  UserRound,
  Users,
} from "lucide-react";
import { ChoicePills } from "@/components/choice-pills";
import { CourseTypeIcon } from "@/components/course-type-icon";
import { DurationChoice, durationForCourseType, keptDuration } from "@/components/duration-choice";
import { SearchSelect } from "@/components/search-select";
import { ParticipantsField, parseParticipants, participantsError } from "@/components/session-extra-fields";
import { TrainerChipsField, type TrainerChipOption } from "@/components/trainer-chips-field";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Drawer } from "@/components/ui/drawer";
import { Label } from "@/components/ui/label";
import { TimeInput } from "@/components/ui/time-input";
import { useCompanyActiveTrainers } from "@/hooks/useCoursePlans";
import { useCourseSettings } from "@/hooks/useCourseSettings";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useAdminUpdateCourseSession, useCompanyMonitoring, useCourseSessionForEdit } from "@/hooks/useMonitoring";
import { courseSessionErrorCode } from "@/lib/courseSessions";
import { isCourseTypeApproved, isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import {
  addMinutesToTime,
  fillTemplate as fill,
  formatDateDE,
  formatShortDayMonth,
  formatTimeShort,
  toLocalISO,
  todayISO,
} from "@/lib/format";
import type { CourseSessionForEdit, MonitoringRow } from "@/lib/monitoring";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const E = t.editCourse;
const L = t.adminLogCourse;
const ICON = "size-4 text-muted-foreground";

/** Korrekturwunsch einer Trainer:in, aus dem heraus ein Kurs bearbeitet wird. */
export interface CorrectionRequestContext {
  trainerId: string;
  trainerName: string;
  body: string;
  createdAt: string;
  number: string | null;
  /** Monat der Gutschrift (YYYY-MM-01). */
  month: string;
}

/** Erstes Datum „14.10.“ bzw. „14.10.2026“ im Text, falls es im Monat liegt (YYYY-MM-DD). */
export function dateFromText(text: string, month: string): string | null {
  const year = Number(month.slice(0, 4));
  const monthNo = Number(month.slice(5, 7));
  for (const m of text.matchAll(/\b(\d{1,2})\.\s?(\d{1,2})\.(\d{2,4})?/g)) {
    const day = Number(m[1]);
    const mon = Number(m[2]);
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : year;
    if (mon === monthNo && y === year && day >= 1 && day <= 31) {
      const iso = `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (iso.startsWith(month.slice(0, 7))) return iso;
    }
  }
  return null;
}

function CommentBox({ request }: { request: CorrectionRequestContext }) {
  return (
    <div className="rounded-xl bg-warning-bg px-3.5 py-2.5 text-sm" data-testid="edit-course-request">
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-warning">
        <MessageSquare className="size-3.5" />
        {fill(E.requestFrom, { name: request.trainerName, date: formatDateDE(request.createdAt.slice(0, 10)) })}
      </div>
      <p className="whitespace-pre-wrap text-foreground">{request.body}</p>
    </div>
  );
}

/**
 * Admin-Seitenleiste „Kurs bearbeiten“ für einen eingetragenen Kurs (Korrektur). Aus einem
 * Korrekturwunsch heraus (ohne `sessionId`) wählt der Admin zuerst den betroffenen Kurs des Monats;
 * überfällige Termine gehen an „Erledigen“ (`onResolveOverdue`). Nach dem Speichern erkennt die
 * Abrechnung die Änderung selbst (Karte „Korrekturen“).
 */
export function AdminEditCourseDrawer({
  open,
  onClose,
  companyId,
  studios,
  sessionId,
  request,
  knownNames,
  onResolveOverdue,
}: {
  open: boolean;
  onClose: () => void;
  companyId: string;
  studios: { id: string; name: string }[];
  sessionId?: string | null;
  request?: CorrectionRequestContext | null;
  /** Namen von Personen, die nicht (mehr) aktiv sind, damit ihr Chip lesbar bleibt. */
  knownNames?: Record<string, string>;
  onResolveOverdue?: (row: MonitoringRow) => void;
}) {
  const [picked, setPicked] = useState<{ id: string; names: Record<string, string> } | null>(null);
  const currentId = sessionId ?? picked?.id ?? null;

  function close() {
    setPicked(null);
    onClose();
  }

  return (
    <Drawer
      open={open}
      onClose={close}
      title={E.title}
      description={
        request && !request.body
          ? fill(E.descriptionAdmin, { number: request.number ?? "" })
          : request
            ? fill(request.number ? E.descriptionRequest : E.descriptionRequestNoNumber, { number: request.number ?? "" })
            : E.description
      }
      className="max-w-lg"
    >
      {open && (
        <div className="space-y-5" data-testid="admin-edit-course">
          {request?.body && <CommentBox request={request} />}
          {currentId ? (
            <>
              {!sessionId && (
                <button
                  type="button"
                  onClick={() => setPicked(null)}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="size-4" />
                  {E.otherCourse}
                </button>
              )}
              <EditLoader
                key={currentId}
                sessionId={currentId}
                companyId={companyId}
                studios={studios}
                knownNames={{ ...knownNames, ...picked?.names }}
                onDone={close}
              />
            </>
          ) : request ? (
            <CoursePicker
              companyId={companyId}
              request={request}
              multiStudio={studios.length > 1}
              onPick={(row) => setPicked({ id: row.session_id!, names: row.trainer_id && row.trainer_name ? { [row.trainer_id]: row.trainer_name } : {} })}
              onResolveOverdue={(row) => {
                setPicked(null);
                onResolveOverdue?.(row);
              }}
            />
          ) : null}
        </div>
      )}
    </Drawer>
  );
}

/** Kurs des Monats wählen: Kurse der Person oder alle Kurse eines Tages. */
function CoursePicker({
  companyId,
  request,
  multiStudio,
  onPick,
  onResolveOverdue,
}: {
  companyId: string;
  request: CorrectionRequestContext;
  multiStudio: boolean;
  onPick: (row: MonitoringRow) => void;
  onResolveOverdue: (row: MonitoringRow) => void;
}) {
  const from = request.month;
  const to = toLocalISO(new Date(Number(from.slice(0, 4)), Number(from.slice(5, 7)), 0));
  const mentioned = useMemo(() => dateFromText(request.body, request.month), [request.body, request.month]);
  const [mode, setMode] = useState<"person" | "day">(mentioned ? "day" : "person");
  const [day, setDay] = useState(mentioned ?? request.month);
  const monitoring = useCompanyMonitoring({ companyId, from, to });
  const firstName = request.trainerName.split(/\s+/)[0] || request.trainerName;

  const rows = (monitoring.data ?? [])
    .filter((r) => (r.status === "completed" && r.session_id) || r.status === "overdue")
    .filter((r) => (mode === "person" ? r.trainer_id === request.trainerId : r.course_date === day))
    .sort((a, b) => a.course_date.localeCompare(b.course_date) || a.start_time.localeCompare(b.start_time));

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{E.pickTitle}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <ChoicePills
          label={E.pickTitle}
          value={mode}
          onChange={setMode}
          options={[
            { value: "person", label: fill(E.pickPerson, { name: firstName }) },
            { value: "day", label: E.pickDay },
          ]}
        />
        {mode === "day" && (
          <DateInput id="edit-course-pick-day" value={day} onChange={setDay} min={from} max={to} className="w-40" />
        )}
      </div>
      <div className="overflow-hidden rounded-xl border border-border" data-testid="edit-course-pick-list">
        {monitoring.isLoading ? (
          <p className="px-3.5 py-3 text-sm text-muted-foreground">{t.common.loading}</p>
        ) : monitoring.isError ? (
          <p className="px-3.5 py-3 text-sm text-destructive">{t.common.error}</p>
        ) : rows.length === 0 ? (
          <p className="px-3.5 py-3 text-sm text-muted-foreground">{E.pickEmpty}</p>
        ) : (
          rows.map((r) => {
            const overdue = r.status === "overdue";
            const own = r.trainer_id === request.trainerId;
            return (
              <button
                key={r.row_key}
                type="button"
                onClick={() => (overdue ? onResolveOverdue(r) : onPick(r))}
                className="flex w-full items-center gap-3 border-t border-border px-3.5 py-2.5 text-left text-sm transition-colors first:border-t-0 hover:bg-muted"
                data-testid="edit-course-pick-row"
              >
                <span className="w-24 shrink-0 tabular-nums">
                  <span className="block font-semibold">{formatShortDayMonth(r.course_date)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatTimeShort(r.start_time)} – {formatTimeShort(r.end_time)}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">
                    {r.course_type_name ?? r.slot_title ?? t.plans.specialDefaultTitle}
                  </span>
                  <span className={cn("block truncate text-xs", own ? "text-foreground" : "text-muted-foreground")}>
                    {[r.trainer_name ?? E.nobody, multiStudio ? r.studio_name : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {overdue ? (
                  <span className="shrink-0 text-xs font-semibold text-warning">{E.overdueResolve}</span>
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                )}
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}

function EditLoader({
  sessionId,
  companyId,
  studios,
  knownNames,
  onDone,
}: {
  sessionId: string;
  companyId: string;
  studios: { id: string; name: string }[];
  knownNames: Record<string, string>;
  onDone: () => void;
}) {
  const session = useCourseSessionForEdit(sessionId);
  if (session.isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  if (session.isError || !session.data) return <p className="text-sm text-destructive">{t.common.error}</p>;
  if (session.data.status !== "completed") {
    return <p className="text-sm text-muted-foreground">{E.notCompleted}</p>;
  }
  return (
    <EditForm
      session={session.data}
      companyId={companyId}
      studios={studios}
      knownNames={knownNames}
      onDone={onDone}
    />
  );
}

function EditForm({
  session,
  companyId,
  studios,
  knownNames,
  onDone,
}: {
  session: CourseSessionForEdit;
  companyId: string;
  studios: { id: string; name: string }[];
  knownNames: Record<string, string>;
  onDone: () => void;
}) {
  const fromPlan = !!session.course_plan_slot_id;
  const [trainerIds, setTrainerIds] = useState<string[]>(
    [session.trainer_id, session.team_teach_trainer_id].filter((v): v is string => !!v),
  );
  const [studioId, setStudioId] = useState(session.studio_id);
  const [date, setDate] = useState(session.date);
  const [startTime, setStartTime] = useState(session.start_time);
  const [endTime, setEndTime] = useState(session.end_time);
  const [courseTypeId, setCourseTypeId] = useState(session.course_type_id ?? "");
  const [participants, setParticipants] = useState(
    session.participant_count == null ? "" : String(session.participant_count),
  );
  const [notes, setNotes] = useState(session.notes ?? "");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: activeTrainers } = useCompanyActiveTrainers(companyId);
  const { data: settings } = useCourseSettings(companyId);
  const { data: allCourseTypes } = useCourseTypes(companyId);
  const update = useAdminUpdateCourseSession();

  // Personen ohne aktive Vereinbarung behalten ihren Chip (Name aus der Abrechnung bzw. Kursliste).
  const trainers = useMemo<TrainerChipOption[]>(() => {
    const list = [...(activeTrainers ?? [])];
    for (const id of [session.trainer_id, session.team_teach_trainer_id]) {
      if (id && !list.some((tr) => tr.trainer_id === id)) {
        list.push({ trainer_id: id, full_name: knownNames[id] ?? E.unknownPerson, email: "" });
      }
    }
    return list;
  }, [activeTrainers, session.trainer_id, session.team_teach_trainer_id, knownNames]);

  const participantsMode = settings?.participants_mode ?? "off";
  const courseTypes = (allCourseTypes ?? []).filter(
    (ct) =>
      ct.id === session.course_type_id ||
      (isCourseTypeApproved(ct) && isCourseTypeAvailableInStudio(ct, studioId)),
  );
  const courseType = courseTypes.find((ct) => ct.id === courseTypeId) ?? null;
  const teamTeach = !!settings?.team_teach;
  const courseTypeOptions = courseTypes.map((ct) => ({
    value: ct.id,
    label: ct.name,
    icon: <CourseTypeIcon courseTypeId={ct.id} name={ct.name} variant="plain" />,
  }));

  function pickCourseType(nextId: string) {
    setCourseTypeId(nextId);
    const ct = courseTypes.find((item) => item.id === nextId);
    if (ct && startTime) setEndTime(addMinutesToTime(startTime, durationForCourseType(ct, startTime, endTime)));
  }

  function changeStart(nextStart: string) {
    setStartTime(nextStart);
    if (courseType && nextStart) setEndTime(addMinutesToTime(nextStart, keptDuration(courseType, startTime, endTime)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const [trainerId, partnerId] = trainerIds;
    if (!trainerId) return setErrorMsg(L.errors.trainer_required);
    if (!date) return setErrorMsg(L.errors.date_required);
    if (!courseType) return setErrorMsg(L.errors.course_type_required);
    if (!startTime || !endTime || endTime <= startTime) return setErrorMsg(L.errors.invalid_time_range);
    const tnError = participantsError(participantsMode, participants);
    if (tnError) return setErrorMsg(tnError);

    try {
      await update.mutateAsync({
        sessionId: session.id,
        trainerId,
        teamTeachTrainerId: partnerId ?? null,
        studioId,
        courseTypeId: courseType.id,
        date,
        startTime,
        endTime,
        participantCount: participantsMode === "off" ? session.participant_count : parseParticipants(participants),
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
            : code in E.errors
              ? E.errors[code as keyof typeof E.errors]
              : code in L.errors
                ? L.errors[code as keyof typeof L.errors]
                : L.errors.generic,
      );
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" data-testid="admin-edit-course-form">
      {fromPlan && (
        <p className="flex items-start gap-2 rounded-lg bg-muted/60 px-3.5 py-2.5 text-xs text-muted-foreground">
          <Info className="mt-px size-3.5 shrink-0" />
          <span>{E.planHint}</span>
        </p>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="edit-course-trainer">
          <UserRound className={ICON} aria-hidden="true" />
          {L.trainerLabel}
        </Label>
        <TrainerChipsField
          id="edit-course-trainer"
          trainers={trainers}
          value={trainerIds}
          onChange={setTrainerIds}
          max={teamTeach || trainerIds.length > 1 ? 2 : 1}
          emptyPlaceholder={L.trainerPlaceholder}
          searchPlaceholder={L.trainerSearch}
          emptyText={L.trainerEmpty}
        />
        {teamTeach && <p className="text-xs text-muted-foreground">{t.plans.trainersHint}</p>}
      </div>

      {studios.length > 1 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Building2 className={ICON} aria-hidden="true" />
            {L.studioLabel}
          </div>
          {fromPlan ? (
            <p className="text-sm">{studios.find((s) => s.id === studioId)?.name ?? "–"}</p>
          ) : (
            <ChoicePills
              label={L.studioLabel}
              value={studioId}
              onChange={(v) => {
                setStudioId(v);
                const ct = courseTypes.find((item) => item.id === courseTypeId);
                if (ct && !isCourseTypeAvailableInStudio(ct, v)) setCourseTypeId("");
              }}
              options={studios.map((s) => ({ value: s.id, label: s.name }))}
            />
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="edit-course-type">
            <Dumbbell className={ICON} aria-hidden="true" />
            {L.courseTypeLabel}
          </Label>
          <SearchSelect
            id="edit-course-type"
            value={courseType?.id ?? ""}
            onValueChange={pickCourseType}
            options={courseTypeOptions}
            placeholder={L.courseTypePlaceholder}
            searchPlaceholder={L.courseTypeSearch}
            emptyText={L.courseTypeEmpty}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-course-date">
            <CalendarDays className={ICON} aria-hidden="true" />
            {L.dateLabel}
          </Label>
          {fromPlan ? (
            <p className="flex h-9 items-center text-sm">{formatDateDE(date)}</p>
          ) : (
            <DateInput id="edit-course-date" value={date} onChange={setDate} max={todayISO()} />
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div className="space-y-1.5">
          <Label htmlFor="edit-course-start">
            <Clock className={ICON} aria-hidden="true" />
            {t.plans.startEnd}
          </Label>
          <div className="flex items-center gap-2">
            <TimeInput
              id="edit-course-start"
              aria-label={L.startLabel}
              value={startTime}
              onChange={changeStart}
              className="w-24 text-center"
            />
            <span className="text-muted-foreground">–</span>
            <TimeInput
              id="edit-course-end"
              aria-label={L.endLabel}
              value={endTime}
              onChange={setEndTime}
              className="w-24 text-center"
            />
          </div>
        </div>
        <DurationChoice
          courseType={courseType}
          courseTypes={courseTypes}
          startTime={startTime}
          endTime={endTime}
          onPick={setEndTime}
        />
      </div>

      <ParticipantsField
        id="edit-course-participants"
        mode={participantsMode}
        value={participants}
        onChange={setParticipants}
        labelIcon={<Users className={ICON} aria-hidden="true" />}
      />

      <div className="space-y-1.5">
        <Label htmlFor="edit-course-notes">
          <StickyNote className={ICON} aria-hidden="true" />
          {t.resolveOverdue.notesLabel}{" "}
          <span className="font-normal text-muted-foreground">({t.trainer.optional})</span>
        </Label>
        <textarea
          id="edit-course-notes"
          rows={2}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      </div>

      <p className="text-xs text-muted-foreground">{E.billingHint}</p>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg bg-destructive-bg px-3.5 py-2.5 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-between">
        <Button
          type="submit"
          size="lg"
          disabled={update.isPending}
          className="h-11 w-full sm:w-auto"
          data-testid="edit-course-save"
        >
          {E.save}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} className="w-full sm:w-auto">
          {t.common.cancel}
        </Button>
      </div>
    </form>
  );
}
