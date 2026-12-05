"use client";

import { DurationChoice, durationForCourseType, keptDuration } from "@/components/duration-choice";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  Plus,
  Repeat,
  Sparkles,
  StickyNote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { ChoicePills, SelectPill, type ChoiceOption } from "@/components/choice-pills";
import { PILL_ACTIVE } from "@/lib/pillStyles";
import { useActingUserId } from "@/hooks/useViewAs";
import {
  useInviteTeamTeach,
  useLogCourseSession,
  useTrainerStudios,
  useTrainerStudioSlots,
} from "@/hooks/useCourseSessions";
import {
  ParticipantsField,
  TeamTeachField,
  parseParticipants,
  participantsError,
} from "@/components/session-extra-fields";
import { courseSessionErrorCode, hasCourseStarted } from "@/lib/courseSessions";
import { useMySubstitutions } from "@/hooks/useSubstitutions";
import { useReportSubstitution } from "@/hooks/useSubstitutionReports";
import { useCourseSettings } from "@/hooks/useCourseSettings";
import { firstName, substitutionReportErrorMessage } from "@/lib/substitutionReports";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import {
  addMinutesToTime,
  fillTemplate,
  formatShortDayMonth,
  formatTimeShort,
  getCourseTypeAccent,
  getIsoWeekday,
  toLocalISO,
  todayISO,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { CourseTypeIcon } from "@/components/course-type-icon";
import { CalendarGrid, DateInput } from "@/components/ui/date-input";
import { TimeInput } from "@/components/ui/time-input";
import { t } from "@/i18n";

type LogMode = "planned" | "adhoc";

/**
 * Formular „Kurs eintragen“. Datum als Pills (Heute, Gestern, Datum → Kalender-Modal), darunter
 * die eigenen Kurse des Tages (der zuletzt begonnene ist vorausgewählt), aufklappbar „Kurs von
 * Kolleg:innen vertreten“ und „Kurs ohne Plan erfassen“. Der Status ergibt sich aus der Zeit
 * (vorbei → gegeben, später → geplant) und steht nur im Speichern-Knopf; Ausfälle meldet man in
 * „Meine Kurse“. Wird im Bottom-Sheet (components/log-course-sheet.tsx) und auf /courses/log
 * genutzt. Prototyp: design/prototypes/trainer-mobil.html.
 */
export function LogCourseForm({
  embedded = false,
  onDone,
  onCancel,
}: {
  /** Im Drawer: ohne Zurück-Link und Seitenüberschrift. */
  embedded?: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  // Bei „Als Person ansehen“ die angesehene Person (für „mein Slot“-Vergleiche).
  const actingUserId = useActingUserId();
  const { data: studios, isLoading: studiosLoading } = useTrainerStudios();
  const { data: studioSlots, isLoading: slotsLoading } =
    useTrainerStudioSlots();
  const logSession = useLogCourseSession();
  const inviteTeamTeach = useInviteTeamTeach();
  const reportSubstitution = useReportSubstitution();

  const [mode, setMode] = useState<LogMode>("planned");
  const [date, setDate] = useState(todayISO());
  const [selectedSlotId, setSelectedSlotId] = useState<string>("");
  const [colleaguesOpen, setColleaguesOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);

  // Ad-hoc fields
  const [studioId, setStudioId] = useState<string>("");
  const [startTime, setStartTime] = useState<string>("18:00");
  const [endTime, setEndTime] = useState<string>("19:00");
  const [courseTypeId, setCourseTypeId] = useState<string>("");

  // Shared fields
  const [notes, setNotes] = useState<string>("");
  const [participants, setParticipants] = useState<string>("");
  // Team Teach: eigene Auswahl je Slot (bzw. Ad-hoc); ohne Auswahl gilt der Vorschlag aus dem Plan.
  const [partnerChoice, setPartnerChoice] = useState<{ key: string; value: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveStudio =
    studios?.find((st) => st.studio_id === studioId) ?? studios?.[0] ?? null;
  const effectiveStudioId = effectiveStudio?.studio_id ?? "";

  const selectedWeekday = getIsoWeekday(date);
  const selfId = actingUserId;
  const isOwnSlot = (sl: { scheduled_trainer_id: string | null; team_teach_trainer_id: string | null }) =>
    !!selfId && (sl.scheduled_trainer_id === selfId || sl.team_teach_trainer_id === selfId);
  const daySlots = (studioSlots ?? [])
    .filter((sl) => sl.weekday === selectedWeekday)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const ownSlots = daySlots.filter(isOwnSlot);
  const colleagueSlots = daySlots.filter((sl) => !isOwnSlot(sl));
  // Vorauswahl: der zuletzt begonnene eigene Kurs des Tages, sonst der erste.
  const defaultSlot =
    [...ownSlots].reverse().find((sl) => hasCourseStarted(date, formatTimeShort(sl.start_time))) ?? ownSlots[0] ?? null;
  const activeSlot =
    mode === "planned"
      ? (daySlots.find((sl) => sl.slot_id === selectedSlotId) ?? (selectedSlotId ? null : defaultSlot))
      : null;

  // Studio, um das es gerade geht: beim geplanten Kurs das des Slots, sonst die Auswahl.
  const contextStudio =
    mode === "planned"
      ? (studios?.find((st) => st.studio_id === activeSlot?.studio_id) ?? null)
      : effectiveStudio;
  const participantsMode = contextStudio?.participants_mode ?? "off";
  const teamTeachEnabled = contextStudio?.team_teach ?? false;

  // Team Teach im Plan: Wer von den beiden einträgt, bekommt die andere Person als
  // „Team Teach mit“ vorgeschlagen. Sie bestätigt die Anfrage wie beim normalen Team Teach.
  const planPartnerId =
    mode === "planned" && activeSlot?.team_teach_trainer_id && selfId
      ? activeSlot.scheduled_trainer_id === selfId
        ? activeSlot.team_teach_trainer_id
        : activeSlot.team_teach_trainer_id === selfId
          ? (activeSlot.scheduled_trainer_id ?? "")
          : ""
      : "";
  const planPartnerName =
    planPartnerId && activeSlot
      ? planPartnerId === activeSlot.team_teach_trainer_id
        ? activeSlot.team_teach_trainer_name
        : activeSlot.scheduled_trainer_name
      : null;
  const partnerKey = mode === "planned" ? `slot:${activeSlot?.slot_id ?? ""}` : "adhoc";
  const partnerId =
    partnerChoice && partnerChoice.key === partnerKey ? partnerChoice.value : planPartnerId;
  const setPartnerId = (value: string) => setPartnerChoice({ key: partnerKey, value });
  // „Gegeben“ erst ab Kursbeginn: vorher wird der Kurs als geplant eingetragen (DB prüft das auch).
  const courseStart = mode === "planned" ? (activeSlot ? formatTimeShort(activeSlot.start_time) : "") : startTime;
  const notStarted = Boolean(date && courseStart) && !hasCourseStarted(date, courseStart);
  // Status aus der Zeit: vorbei bzw. begonnen → gegeben, später → geplant.
  const effectiveStatus: "completed" | "planned" = notStarted ? "planned" : "completed";
  // Vertretung für eine Kolleg:in (Slot mit eingeteilter Person, keine angenommene Vertretungsanfrage
  // an mich): wird als Meldung gespeichert, die Kolleg:in bestätigt (Migration 20261205120000).
  const { data: mySubstitutions } = useMySubstitutions({ from: date, to: date });
  const acceptedForMe =
    !!activeSlot &&
    (mySubstitutions ?? []).some(
      (s) =>
        s.direction === "incoming" &&
        s.status === "accepted" &&
        s.course_plan_slot_id === activeSlot.slot_id &&
        s.date === date,
    );
  const reportMode =
    mode === "planned" &&
    !!activeSlot &&
    activeSlot.scheduled_trainer_id !== null &&
    !isOwnSlot(activeSlot) &&
    !acceptedForMe;
  const reportOriginalName = reportMode ? firstName(activeSlot?.scheduled_trainer_name) : "";
  const { data: reportCompanySettings } = useCourseSettings(reportMode ? contextStudio?.company_id : undefined);
  const studioApproval = reportCompanySettings?.substitution_studio_approval ?? true;
  // Kursspecial ohne festes Format: Kurstyp wird hier gewählt.
  const needsCourseType = mode === "adhoc" || (activeSlot !== null && !activeSlot.course_type_id);

  const { data: allCourseTypes } = useCourseTypes(
    contextStudio?.company_id ?? "",
    { approvedOnly: true },
  );
  const courseTypes = allCourseTypes?.filter((ct) =>
    isCourseTypeAvailableInStudio(ct, contextStudio?.studio_id ?? ""),
  );
  const effectiveCourseType =
    courseTypes?.find((ct) => ct.id === courseTypeId) ??
    courseTypes?.[0] ??
    null;
  const effectiveCourseTypeId = effectiveCourseType?.id ?? "";

  function handleCourseTypeChange(nextId: string | null) {
    if (!nextId) return;
    setCourseTypeId(nextId);
    const ct = courseTypes?.find((item) => item.id === nextId);
    if (ct && startTime) {
      setEndTime(addMinutesToTime(startTime, durationForCourseType(ct, startTime, endTime)));
    }
  }

  function handleStartTimeChange(nextStart: string) {
    setStartTime(nextStart);
    if (effectiveCourseType && nextStart) {
      setEndTime(
        addMinutesToTime(nextStart, keptDuration(effectiveCourseType, startTime, endTime)),
      );
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (effectiveStatus === "completed") {
      const tnError = participantsError(participantsMode, participants);
      if (tnError) {
        setErrorMsg(tnError);
        return;
      }
    }
    const participantCount = participantsMode === "off" ? null : parseParticipants(participants);

    try {
      let sessionId: string;
      if (mode === "planned") {
        if (!activeSlot) {
          setErrorMsg(t.trainer.noSlotsForDay);
          return;
        }
        if (needsCourseType && !effectiveCourseTypeId) {
          setErrorMsg(t.trainer.courseTypeRequired);
          return;
        }
        if (reportMode) {
          if (notStarted) {
            setErrorMsg(t.substReports.logNotStarted);
            return;
          }
          try {
            await reportSubstitution.mutateAsync({
              slotId: activeSlot.slot_id,
              date,
              direction: "i_substituted",
              note: notes,
              participantCount,
              courseTypeId: needsCourseType ? effectiveCourseTypeId : null,
            });
          } catch (reportError) {
            console.error(reportError);
            setErrorMsg(substitutionReportErrorMessage(reportError));
            return;
          }
          onDone();
          return;
        }
        const sub =
          activeSlot.scheduled_trainer_id !== null &&
          activeSlot.scheduled_trainer_id !== actingUserId &&
          activeSlot.team_teach_trainer_id !== actingUserId;
        sessionId = await logSession.mutateAsync({
          studio_id: activeSlot.studio_id,
          course_plan_slot_id: activeSlot.slot_id,
          course_type_id: activeSlot.course_type_id ?? effectiveCourseTypeId,
          date,
          start_time: formatTimeShort(activeSlot.start_time),
          end_time: formatTimeShort(activeSlot.end_time),
          is_substitution: sub,
          status: effectiveStatus,
          notes,
          participant_count: participantCount,
        });
      } else {
        if (!effectiveStudioId || !effectiveCourseTypeId) {
          setErrorMsg(t.trainer.saveError);
          return;
        }
        if (!startTime || !endTime || endTime <= startTime) {
          setErrorMsg(t.plans.invalidTimeRange);
          return;
        }
        sessionId = await logSession.mutateAsync({
          studio_id: effectiveStudioId,
          course_plan_slot_id: null,
          course_type_id: effectiveCourseTypeId,
          date,
          start_time: startTime,
          end_time: endTime,
          is_substitution: false,
          status: effectiveStatus,
          notes,
          participant_count: participantCount,
        });
      }

      if (teamTeachEnabled && partnerId && effectiveStatus === "completed") {
        try {
          await inviteTeamTeach.mutateAsync({ sessionId, partnerId });
        } catch (inviteError) {
          // Der Kurs ist gespeichert; die Einladung lässt sich in „Meine Kurse“ nicht nachholen,
          // deshalb nur protokollieren. Typischer Grund: Kolleg:in inzwischen ohne Freigabe.
          console.error(inviteError);
        }
      }

      onDone();
    } catch (error) {
      console.error(error);
      const code = courseSessionErrorCode(error);
      setErrorMsg(
        code === "duplicate"
          ? t.trainer.duplicateError
          : code === "participants_required"
            ? t.trainer.participantsRequired
            : code === "course_type_required"
              ? t.trainer.courseTypeRequired
              : code === "course_not_started"
                ? t.trainer.courseNotStarted
                : code === "month_invoiced"
                  ? t.platformInvoices.lockErrorTrainer
                  : t.trainer.saveError,
      );
    }
  }

  const today = todayISO();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = toLocalISO(yesterdayDate);
  const weekdayShort = t.plans.weekdaysShort[selectedWeekday as keyof typeof t.plans.weekdaysShort];
  const ownSlotWeekdays = new Set((studioSlots ?? []).filter(isOwnSlot).map((sl) => sl.weekday));

  function pickDate(iso: string) {
    setDate(iso);
    setSelectedSlotId("");
    setDatePickerOpen(false);
  }

  function pickSlot(slotId: string) {
    setErrorMsg(null);
    setMode("planned");
    setSelectedSlotId(slotId);
  }

  const courseLabel =
    mode === "adhoc"
      ? t.trainer.logAdHocCourse
      : activeSlot
        ? `${slotTitle(activeSlot)} ${formatTimeShort(activeSlot.start_time)}`
        : "";
  const saveLabel = reportMode ? t.substReports.logSave : fillTemplate(
    effectiveStatus === "planned" ? t.trainer.logSavePlanned : t.trainer.logSaveGiven,
    { course: courseLabel },
  );

  const studioOptions: ChoiceOption<string>[] = (studios ?? []).map((s) => ({
    value: s.studio_id,
    label: (studios ?? []).some((o) => o.company_id !== s.company_id) ? `${s.studio_name} (${s.company_name})` : s.studio_name,
  }));
  const courseTypeOptions: ChoiceOption<string>[] = (courseTypes ?? []).map((ct) => ({
    value: ct.id,
    label: ct.name,
    mark: <CourseTypeIcon courseTypeId={ct.id} name={ct.name} variant="plain" />,
  }));

  return (
    <div className={cn("space-y-4", !embedded && "mx-auto max-w-3xl")}>
      {!embedded && (
        <div>
          <Link
            href="/courses"
            className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-4" />
            <span>{t.trainer.backToCourses}</span>
          </Link>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.trainer.logTitle}</h1>
        </div>
      )}

      {studiosLoading ? (
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      ) : !studios || studios.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          {t.trainer.noStudiosYet}
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          className={cn("space-y-4", !embedded && "rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6")}
        >
          {/* Datum: Heute, Gestern, sonst Kalender im Modal */}
          <div role="group" aria-label={t.trainer.logDateGroup} className="flex flex-wrap gap-1.5" data-testid="log-date-pills">
            {[
              { iso: today, label: t.trainer.logToday },
              { iso: yesterday, label: t.trainer.logYesterday },
            ].map((d) => (
              <button
                key={d.iso}
                type="button"
                aria-pressed={date === d.iso}
                onClick={() => pickDate(d.iso)}
                className={cn(pillClass, date === d.iso ? PILL_ACTIVE : pillIdle)}
              >
                {d.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={date !== today && date !== yesterday}
              aria-haspopup="dialog"
              onClick={() => setDatePickerOpen(true)}
              className={cn(pillClass, date !== today && date !== yesterday ? PILL_ACTIVE : pillIdle)}
              data-testid="log-date-pick"
            >
              <CalendarDays className="size-3.5" />
              {date !== today && date !== yesterday && date
                ? `${weekdayShort} ${formatShortDayMonth(date)}`
                : t.trainer.logPickDate}
            </button>
          </div>
          <BottomSheet
            open={datePickerOpen}
            onClose={() => setDatePickerOpen(false)}
            title={t.trainer.logPickDateTitle}
            centered
            testId="log-date-modal"
          >
            <DateInput id="log-date" value={date} onChange={(iso) => iso && pickDate(iso)} aria-label={t.trainer.date} />
            <CalendarGrid
              value={date}
              onPick={pickDate}
              marked={(iso) => ownSlotWeekdays.has(getIsoWeekday(iso))}
            />
          </BottomSheet>

          {/* Eigene Kurse des Tages */}
          <section className="space-y-2">
            <h3 className="font-heading text-[13px] font-extrabold">
              {date === today
                ? t.trainer.logOwnToday
                : fillTemplate(t.trainer.logOwnOn, { date: `${weekdayShort} ${formatShortDayMonth(date)}` })}
            </h3>
            {slotsLoading ? (
              <p className="text-sm text-muted-foreground">{t.common.loading}</p>
            ) : ownSlots.length > 0 ? (
              <div className="grid gap-2 md:grid-cols-2">
                {ownSlots.map((sl) => (
                  <SlotOption
                    key={sl.slot_id}
                    slot={sl}
                    selected={mode === "planned" && activeSlot?.slot_id === sl.slot_id}
                    onPick={() => pickSlot(sl.slot_id)}
                    detail={
                      sl.team_teach_trainer_id
                        ? fillTemplate(t.trainer.teamTeachWith, {
                            name:
                              (sl.team_teach_trainer_id === selfId ? sl.scheduled_trainer_name : sl.team_teach_trainer_name) ?? "",
                          })
                        : hasCourseStarted(date, formatTimeShort(sl.start_time))
                          ? t.trainer.logPastAgo
                          : fillTemplate(t.trainer.logStartsLater, { time: formatTimeShort(sl.start_time) })
                    }
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border px-3 py-3 text-center text-sm text-muted-foreground">
                {t.trainer.logNoOwn}
              </p>
            )}
          </section>

          {/* Vertretung: Kurse von Kolleg:innen am selben Tag */}
          <Collapsible
            open={colleaguesOpen}
            onToggle={() => setColleaguesOpen((v) => !v)}
            icon={<Repeat className="size-4 text-link-600 dark:text-link-400" />}
            label={t.trainer.logColleagues}
            count={colleagueSlots.length}
            testId="log-colleagues"
          >
            {colleagueSlots.length > 0 ? (
              <div className="grid gap-2 md:grid-cols-2">
                {colleagueSlots.map((sl) => (
                  <SlotOption
                    key={sl.slot_id}
                    slot={sl}
                    selected={mode === "planned" && activeSlot?.slot_id === sl.slot_id}
                    onPick={() => pickSlot(sl.slot_id)}
                    detail={
                      sl.scheduled_trainer_id === null
                        ? t.trainer.openSpecialBadge
                        : `${t.trainer.substitutionFor} ${
                            sl.team_teach_trainer_name
                              ? `${sl.scheduled_trainer_name} + ${sl.team_teach_trainer_name}`
                              : sl.scheduled_trainer_name
                          }`
                    }
                    substitution={sl.scheduled_trainer_id !== null}
                  />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t.trainer.logColleaguesEmpty}</p>
            )}
          </Collapsible>

          {/* Ohne Plan (Ad-hoc): Studio, Zeit, Kursart */}
          <Collapsible
            open={mode === "adhoc"}
            onToggle={() => {
              setErrorMsg(null);
              setMode(mode === "adhoc" ? "planned" : "adhoc");
            }}
            icon={<Plus className="size-4 text-primary" />}
            label={t.trainer.logAdHoc}
            testId="log-adhoc"
          >
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <div className="text-sm font-semibold">{t.trainer.studio}</div>
                {studioOptions.length <= 3 ? (
                  <ChoicePills
                    label={t.trainer.studio}
                    value={effectiveStudioId}
                    onChange={(v) => {
                      setStudioId(v);
                      setCourseTypeId("");
                    }}
                    options={studioOptions}
                  />
                ) : (
                  <SelectPill
                    testId="adhoc-studio"
                    title={t.trainer.studio}
                    placeholder={t.trainer.selectStudio}
                    value={effectiveStudioId}
                    onChange={(v) => {
                      setStudioId(v);
                      setCourseTypeId("");
                    }}
                    options={studioOptions}
                  />
                )}
              </div>
              <div className="space-y-1.5">
                <div className="text-sm font-semibold">{t.trainer.courseType}</div>
                {courseTypeOptions.length <= 3 ? (
                  <ChoicePills
                    label={t.trainer.courseType}
                    value={effectiveCourseTypeId}
                    onChange={(v) => handleCourseTypeChange(v)}
                    options={courseTypeOptions}
                  />
                ) : (
                  <SelectPill
                    testId="adhoc-course-type"
                    title={t.trainer.courseType}
                    placeholder={t.trainer.logCourseTypePick}
                    value={courseTypeId ? effectiveCourseTypeId : null}
                    onChange={(v) => handleCourseTypeChange(v)}
                    options={courseTypeOptions}
                  />
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adhoc-start">{t.plans.startEnd}</Label>
                <div className="flex items-center gap-2">
                  <TimeInput id="adhoc-start" aria-label={t.trainer.startTime} value={startTime} onChange={handleStartTimeChange} className="text-center" />
                  <span className="text-muted-foreground">–</span>
                  <TimeInput id="adhoc-end" aria-label={t.trainer.endTime} value={endTime} onChange={setEndTime} className="text-center" />
                </div>
              </div>
              <DurationChoice
                courseType={effectiveCourseType}
                courseTypes={courseTypes}
                startTime={startTime}
                endTime={endTime}
                onPick={setEndTime}
              />
              <p className="text-xs text-muted-foreground">{t.trainer.adhocReviewHint}</p>
            </div>
          </Collapsible>

          {needsCourseType && activeSlot && (
            <div className="space-y-1.5">
              <div className="text-sm font-semibold">{t.trainer.specialCourseType}</div>
              <SelectPill
                testId="special-course-type"
                title={t.trainer.specialCourseType}
                placeholder={t.trainer.logCourseTypePick}
                value={courseTypeId ? effectiveCourseTypeId : null}
                onChange={setCourseTypeId}
                options={courseTypeOptions}
              />
            </div>
          )}

          {effectiveStatus === "completed" && (
            <ParticipantsField
              id="log-participants"
              mode={participantsMode}
              value={participants}
              onChange={setParticipants}
            />
          )}

          {effectiveStatus === "completed" && teamTeachEnabled && contextStudio && !reportMode && (
            <TeamTeachField
              id="log-team-teach"
              companyId={contextStudio.company_id}
              studioId={contextStudio.studio_id}
              selfId={actingUserId}
              value={partnerId}
              onChange={setPartnerId}
              hint={
                planPartnerId && partnerId === planPartnerId && planPartnerName
                  ? fillTemplate(t.trainer.teamTeachFromPlan, { name: planPartnerName })
                  : undefined
              }
            />
          )}

          {reportMode && (
            <div
              className="space-y-1 rounded-lg border border-link-500/30 bg-link-500/5 px-3.5 py-2.5 text-xs text-foreground/85"
              data-testid="log-report-info"
            >
              {notStarted ? (
                <p>{t.substReports.logNotStarted}</p>
              ) : (
                <>
                  <p className="font-semibold">{fillTemplate(t.substReports.logAsk, { name: reportOriginalName })}</p>
                  <p>
                    {fillTemplate(studioApproval ? t.substReports.logEffectStudio : t.substReports.logEffect, {
                      name: reportOriginalName,
                    })}
                  </p>
                  <p>{fillTemplate(t.substReports.logOnBehalf, { name: reportOriginalName })}</p>
                </>
              )}
            </div>
          )}

          {reportMode ? (
            <div className="space-y-1.5">
              <Label htmlFor="log-notes">
                {fillTemplate(t.substReports.logNoteFor, { name: reportOriginalName })}{" "}
                <span className="font-normal text-muted-foreground">{t.substReports.optional}</span>
              </Label>
              <textarea
                id="log-notes"
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={fillTemplate(t.substReports.logNotePlaceholder, { name: reportOriginalName })}
                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
              />
            </div>
          ) : noteOpen || notes ? (
            <div className="space-y-1.5">
              <Label htmlFor="log-notes">{t.trainer.notes}</Label>
              <textarea
                id="log-notes"
                rows={3}
                autoFocus={noteOpen && !notes}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.trainer.notesPlaceholder}
                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
            >
              <StickyNote className="size-4" />
              {t.trainer.logAddNote}
            </button>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive-bg px-3.5 py-2.5 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Speichern bleibt sichtbar: unten am Sheet festgeklebt */}
          <div
            className={cn(
              "space-y-2 bg-card pt-1",
              embedded && "sticky bottom-0 -mx-5 border-t border-border px-5 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]",
            )}
          >
            <Button
              type="submit"
              size="lg"
              data-testid="log-save"
              disabled={
                logSession.isPending ||
                reportSubstitution.isPending ||
                (mode === "planned"
                  ? !activeSlot || (needsCourseType && !effectiveCourseTypeId) || (reportMode && notStarted)
                  : !effectiveStudioId || !effectiveCourseTypeId)
              }
              disabledReason={
                logSession.isPending || reportSubstitution.isPending
                  ? null
                  : mode === "planned"
                    ? !activeSlot
                      ? t.hints.logNoSlot
                      : reportMode && notStarted
                        ? t.substReports.logNotStarted
                        : t.hints.logNoCourseType
                    : !effectiveStudioId
                      ? t.hints.logNoStudio
                      : t.hints.logNoCourseType
              }
              className="h-11 w-full gap-2"
            >
              <Check className="size-4" />
              <span className="truncate">{saveLabel}</span>
            </Button>
            {!embedded && (
              <Button type="button" variant="ghost" onClick={onCancel} className="w-full">
                {t.common.cancel}
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

const pillClass =
  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap transition-colors";
const pillIdle = "border-border bg-card text-foreground/85 hover:border-muted-foreground";

/** Anzeigename eines Slots: bei Kursspecials der Titel, sonst der Kurstyp. */
function slotTitle(sl: { is_special: boolean; title: string | null; course_type_name: string | null }) {
  return sl.is_special ? sl.title || sl.course_type_name || t.plans.specialDefaultTitle : (sl.course_type_name ?? "");
}

/** Auswählbarer Plan-Kurs (Radio-Optik): Zeit, Name, Studio und eine kurze Angabe. */
function SlotOption({
  slot,
  selected,
  onPick,
  detail,
  substitution = false,
}: {
  slot: {
    slot_id: string;
    course_type_id: string | null;
    course_type_name: string | null;
    is_special: boolean;
    title: string | null;
    start_time: string;
    end_time: string;
    studio_name: string;
  };
  selected: boolean;
  onPick: () => void;
  detail: string;
  substitution?: boolean;
}) {
  const accent = getCourseTypeAccent(slot.course_type_id ?? "special");
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onPick}
      data-testid="log-slot"
      className={cn(
        "flex w-full items-center gap-2.5 rounded-xl border border-l-4 px-3 py-2.5 text-left transition-colors",
        accent.border,
        selected ? "border-primary bg-accent" : "border-border bg-card hover:border-primary-300",
      )}
    >
      <span
        aria-hidden="true"
        className={cn("size-4 shrink-0 rounded-full border-2", selected ? "border-[5px] border-primary" : "border-border")}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-heading text-sm font-bold">
          {slot.is_special ? (
            <Sparkles className="size-4 text-primary" />
          ) : (
            <CourseTypeIcon courseTypeId={slot.course_type_id ?? "special"} name={slot.course_type_name ?? ""} variant="plain" />
          )}
          <span className="tabular-nums">{formatTimeShort(slot.start_time)}</span>
          <span className="truncate">{slotTitle(slot)}</span>
        </span>
        <span
          className={cn(
            "block truncate text-xs",
            substitution ? "text-link-600 dark:text-link-400" : "text-muted-foreground",
          )}
        >
          {slot.studio_name} · {detail}
        </span>
      </span>
    </button>
  );
}

/** Aufklappbare Zeile im Formular (Kolleg:innen, Ohne Plan). */
function Collapsible({
  open,
  onToggle,
  icon,
  label,
  count,
  testId,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  icon: ReactNode;
  label: string;
  count?: number;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border" data-testid={testId}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left font-heading text-sm font-bold"
      >
        {icon}
        <span className="min-w-0 flex-1">{label}</span>
        {count != null && <span className="font-sans text-xs font-semibold text-muted-foreground tabular-nums">{count}</span>}
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="border-t border-border px-3 pt-3 pb-3.5">{children}</div>}
    </div>
  );
}
