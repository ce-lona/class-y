"use client";

import { DurationChoice, keptDuration } from "@/components/duration-choice";
import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarClock,
  Check,
  ChevronLeft,
  Clock,
  MapPin,
  Repeat,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import {
  addMinutesToTime,
  fillTemplate,
  formatTimeShort,
  getCourseTypeAccent,
  getIsoWeekday,
  todayISO,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { CourseTypeIcon } from "@/components/course-type-icon";
import { DateInput } from "@/components/ui/date-input";
import { TimeInput } from "@/components/ui/time-input";
import { t } from "@/i18n";

type LogMode = "planned" | "adhoc";

/**
 * Formular „Kurs eintragen“ (geplanter Kurs oder Ad-hoc). Wird im Drawer/Bottom-Sheet
 * (components/log-course-sheet.tsx) und auf der Fallback-Seite /courses/log genutzt.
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

  const [mode, setMode] = useState<LogMode>("planned");
  const [date, setDate] = useState(todayISO());
  const [showAllWeekdays, setShowAllWeekdays] = useState(false);
  const [selectedSlotId, setSelectedSlotId] = useState<string>("");

  // Ad-hoc fields
  const [studioId, setStudioId] = useState<string>("");
  const [startTime, setStartTime] = useState<string>("18:00");
  const [endTime, setEndTime] = useState<string>("19:00");
  const [courseTypeId, setCourseTypeId] = useState<string>("");
  const [isSubstitution, setIsSubstitution] = useState<boolean>(false);

  // Shared fields
  const [status, setStatus] = useState<"completed" | "cancelled">("completed");
  const [notes, setNotes] = useState<string>("");
  const [participants, setParticipants] = useState<string>("");
  // Team Teach: eigene Auswahl je Slot (bzw. Ad-hoc); ohne Auswahl gilt der Vorschlag aus dem Plan.
  const [partnerChoice, setPartnerChoice] = useState<{ key: string; value: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveStudio =
    studios?.find((st) => st.studio_id === studioId) ?? studios?.[0] ?? null;
  const effectiveStudioId = effectiveStudio?.studio_id ?? "";

  const selectedWeekday = getIsoWeekday(date);
  const visibleSlots = (studioSlots ?? []).filter((sl) =>
    showAllWeekdays ? true : sl.weekday === selectedWeekday,
  );
  const activeSlot =
    visibleSlots.find((sl) => sl.slot_id === selectedSlotId) ??
    visibleSlots[0] ??
    null;

  // Studio, um das es gerade geht: beim geplanten Kurs das des Slots, sonst die Auswahl.
  const contextStudio =
    mode === "planned"
      ? (studios?.find((st) => st.studio_id === activeSlot?.studio_id) ?? null)
      : effectiveStudio;
  const participantsMode = contextStudio?.participants_mode ?? "off";
  const teamTeachEnabled = contextStudio?.team_teach ?? false;

  // Team Teach im Plan: Wer von den beiden einträgt, bekommt die andere Person als
  // „Team Teach mit“ vorgeschlagen. Sie bestätigt die Anfrage wie beim normalen Team Teach.
  const selfId = actingUserId;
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
  const effectiveStatus = status === "completed" && notStarted ? "planned" : status;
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
    if (ct) {
      setEndTime(addMinutesToTime(startTime, ct.default_duration_min));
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
          is_substitution: isSubstitution,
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

  return (
    <div className={cn("space-y-5", !embedded && "mx-auto max-w-3xl")}>
      {!embedded && (
        <div>
          <Link
            href="/courses"
            className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-4" />
            <span>{t.trainer.backToCourses}</span>
          </Link>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">
            {t.trainer.logTitle}
          </h1>
        </div>
      )}

      {/* Mode Switcher: Geplanter Kurs (inkl. spontane Vertretung) vs. Ad-hoc */}
      <div
        role="tablist"
        className="grid grid-cols-2 rounded-xl border border-border bg-muted/60 p-1 md:max-w-sm"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "planned"}
          onClick={() => {
            setErrorMsg(null);
            setMode("planned");
          }}
          className={cn(
            "rounded-lg py-2 text-sm font-semibold transition-colors",
            mode === "planned"
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t.trainer.modePlanned}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === "adhoc"}
          onClick={() => {
            setErrorMsg(null);
            setMode("adhoc");
          }}
          className={cn(
            "rounded-lg py-2 text-sm font-semibold transition-colors",
            mode === "adhoc"
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t.trainer.modeAdHoc}
        </button>
      </div>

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
          className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6"
        >
          {mode === "planned" ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="log-date">{t.trainer.date}</Label>
                <DateInput
                  id="log-date"
                  value={date}
                  onChange={(iso) => {
                    setDate(iso);
                    setSelectedSlotId("");
                  }}
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t.trainer.selectSlotHint}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAllWeekdays((v) => !v)}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    {showAllWeekdays
                      ? t.trainer.showSelectedWeekday
                      : t.trainer.showAllWeekdays}
                  </button>
                </div>

                {slotsLoading ? (
                  <p className="text-sm text-muted-foreground">
                    {t.common.loading}
                  </p>
                ) : visibleSlots.length > 0 ? (
                  <div className="grid gap-2 md:grid-cols-2">
                    {visibleSlots.map((sl) => {
                      const isOpen = sl.scheduled_trainer_id === null;
                      const isPartner = !!selfId && sl.team_teach_trainer_id === selfId;
                      const isSub =
                        !isOpen && sl.scheduled_trainer_id !== selfId && !isPartner;
                      const plannedNames = sl.team_teach_trainer_name
                        ? `${sl.scheduled_trainer_name} + ${sl.team_teach_trainer_name}`
                        : sl.scheduled_trainer_name;
                      const teamTeachWith = sl.team_teach_trainer_id
                        ? isPartner
                          ? sl.scheduled_trainer_name
                          : sl.team_teach_trainer_name
                        : null;
                      const selected = activeSlot?.slot_id === sl.slot_id;
                      const accent = getCourseTypeAccent(sl.course_type_id ?? "special");
                      const slotName = sl.is_special
                        ? sl.title || sl.course_type_name || t.plans.specialDefaultTitle
                        : (sl.course_type_name ?? "");
                      return (
                        <button
                          key={sl.slot_id}
                          type="button"
                          onClick={() => setSelectedSlotId(sl.slot_id)}
                          className={cn(
                            "w-full rounded-xl border border-l-4 p-3.5 text-left transition-all",
                            accent.border,
                            selected
                              ? "border-primary bg-primary-50/70 ring-2 ring-primary/20 dark:bg-primary-950/50"
                              : "border-border bg-background/50 hover:border-primary-300",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-heading text-sm font-bold text-foreground">
                              {sl.is_special ? (
                                <Sparkles className="size-4 text-primary" />
                              ) : (
                                <CourseTypeIcon
                                  courseTypeId={sl.course_type_id ?? "special"}
                                  name={sl.course_type_name ?? ""}
                                  variant="plain"
                                />
                              )}
                              {slotName}
                            </span>
                            {isOpen ? (
                              <Badge variant="outline" className="border-primary/40 text-primary">
                                {t.trainer.openSpecialBadge}
                              </Badge>
                            ) : isSub ? (
                              <Badge className="gap-1 bg-primary-100 text-primary-700 dark:bg-primary-900/60 dark:text-primary-200">
                                <Repeat className="size-3" />
                                <span>
                                  {t.trainer.substitutionFor}{" "}
                                  {plannedNames}
                                </span>
                              </Badge>
                            ) : teamTeachWith ? (
                              <Badge variant="outline">
                                {fillTemplate(t.trainer.teamTeachWith, { name: teamTeachWith })}
                              </Badge>
                            ) : (
                              <Badge variant="outline">
                                {t.trainer.ownSlotLabel}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="size-3" />
                              <span>
                                {
                                  t.plans.weekdaysShort[
                                    sl.weekday as keyof typeof t.plans.weekdaysShort
                                  ]
                                }
                                , {formatTimeShort(sl.start_time)} –{" "}
                                {formatTimeShort(sl.end_time)}
                              </span>
                            </span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="size-3" />
                              <span>{sl.studio_name}</span>
                            </span>
                            {sl.is_special && !sl.course_type_id && (
                              <>
                                <span>·</span>
                                <span>{t.plans.specialFormatOpen}</span>
                              </>
                            )}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
                    <p>{t.trainer.noSlotsForDay}</p>
                    <div className="mt-3 flex flex-wrap justify-center gap-2">
                      {!showAllWeekdays && (studioSlots?.length ?? 0) > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setShowAllWeekdays(true)}
                        >
                          {t.trainer.showAllWeekdays}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setMode("adhoc")}
                      >
                        {t.trainer.modeAdHoc}
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {activeSlot && (() => {
                const isPartner = !!selfId && activeSlot.team_teach_trainer_id === selfId;
                const isOpen = activeSlot.scheduled_trainer_id === null;
                const isSub = !isOpen && activeSlot.scheduled_trainer_id !== selfId && !isPartner;
                return (
                  <p
                    data-testid="log-slot-summary"
                    className={cn(
                      "flex items-start gap-2 rounded-lg px-3 py-2 text-sm",
                      isSub
                        ? "bg-link-500/12 text-link-600 dark:text-link-400"
                        : "bg-primary-50 text-primary-700 dark:bg-primary-950/50 dark:text-primary-200",
                    )}
                  >
                    {isSub ? <Repeat className="mt-0.5 size-4 shrink-0" /> : <Check className="mt-0.5 size-4 shrink-0" />}
                    <span>
                      {isSub
                        ? fillTemplate(t.trainer.pickedSubstitution, {
                            name: activeSlot.team_teach_trainer_name
                              ? `${activeSlot.scheduled_trainer_name} + ${activeSlot.team_teach_trainer_name}`
                              : (activeSlot.scheduled_trainer_name ?? ""),
                          })
                        : isOpen
                          ? t.trainer.pickedOpenSlot
                          : fillTemplate(t.trainer.pickedOwnSlot, {
                              studio: activeSlot.studio_name,
                              time: `${formatTimeShort(activeSlot.start_time)} – ${formatTimeShort(activeSlot.end_time)}`,
                            })}
                    </span>
                  </p>
                );
              })()}

              {needsCourseType && activeSlot && (
                <div className="space-y-1.5">
                  <Label htmlFor="special-course-type">{t.trainer.specialCourseType}</Label>
                  <Select
                    value={effectiveCourseTypeId}
                    onValueChange={(v) => v && setCourseTypeId(v)}
                    disabled={!courseTypes || courseTypes.length === 0}
                  >
                    <SelectTrigger id="special-course-type" className="w-full">
                      <SelectValue placeholder={t.trainer.selectCourseType}>
                        {(value: string) =>
                          courseTypes?.find((ct) => ct.id === value)?.name ??
                          t.trainer.selectCourseType
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(courseTypes ?? []).map((ct) => (
                        <SelectItem key={ct.id} value={ct.id}>
                          {ct.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="adhoc-studio">{t.trainer.studio}</Label>
                <Select
                  value={effectiveStudioId}
                  onValueChange={(v) => {
                    if (!v) return;
                    setStudioId(v);
                    setCourseTypeId("");
                  }}
                >
                  <SelectTrigger id="adhoc-studio" className="w-full">
                    <SelectValue placeholder={t.trainer.selectStudio}>
                      {(value: string) =>
                        studios.find((s) => s.studio_id === value)
                          ?.studio_name ?? t.trainer.selectStudio
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {studios.map((s) => (
                      <SelectItem key={s.studio_id} value={s.studio_id}>
                        {s.studio_name} ({s.company_name})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="adhoc-date">{t.trainer.date}</Label>
                <DateInput id="adhoc-date" value={date} onChange={setDate} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="adhoc-start">{t.trainer.startTime}</Label>
                  <TimeInput id="adhoc-start" value={startTime} onChange={handleStartTimeChange} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="adhoc-end">{t.trainer.endTime}</Label>
                  <TimeInput id="adhoc-end" value={endTime} onChange={setEndTime} />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="adhoc-course-type">
                  {t.trainer.courseType}
                </Label>
                <Select
                  value={effectiveCourseTypeId}
                  onValueChange={handleCourseTypeChange}
                  disabled={!courseTypes || courseTypes.length === 0}
                >
                  <SelectTrigger id="adhoc-course-type" className="w-full">
                    <SelectValue placeholder={t.trainer.selectCourseType}>
                      {(value: string) =>
                        courseTypes?.find((ct) => ct.id === value)?.name ??
                        t.trainer.selectCourseType
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(courseTypes ?? []).map((ct) => (
                      <SelectItem key={ct.id} value={ct.id}>
                        {ct.name} ({ct.durations.join(" · ")}{" "}
                        {t.courseTypes.minutesUnit})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <DurationChoice
                  courseType={effectiveCourseType}
                  startTime={startTime}
                  endTime={endTime}
                  onPick={setEndTime}
                />
              </div>

              <label
                htmlFor="adhoc-substitution"
                className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background/60 p-3.5"
              >
                <input
                  id="adhoc-substitution"
                  type="checkbox"
                  checked={isSubstitution}
                  onChange={(e) => setIsSubstitution(e.target.checked)}
                  className="size-4 rounded border-input accent-primary"
                />
                <span className="text-sm font-medium">
                  {t.trainer.wasSubstitution}
                </span>
              </label>
            </div>
          )}

          {mode === "adhoc" && (
            <p className="text-xs text-muted-foreground">{t.trainer.adhocReviewHint}</p>
          )}

          {/* Status & Notizen */}
          <div className="space-y-4 border-t border-border pt-4">
            <div className="space-y-1.5">
              <Label>{t.trainer.statusLabel}</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStatus("completed")}
                  className={cn(
                    "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold transition-colors",
                    effectiveStatus === "planned"
                      ? "border-primary bg-primary-50 text-primary dark:bg-primary-900/40"
                      : status === "completed"
                        ? "border-success bg-success-bg text-success"
                        : "border-border bg-background/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {notStarted ? <CalendarClock className="size-4" /> : <Check className="size-4" />}
                  <span>{notStarted ? t.trainer.statusPlanned : t.trainer.statusCompleted}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatus("cancelled")}
                  className={cn(
                    "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold transition-colors",
                    status === "cancelled"
                      ? "border-destructive bg-destructive-bg text-destructive"
                      : "border-border bg-background/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <XCircle className="size-4" />
                  <span>{t.trainer.statusCancelled}</span>
                </button>
              </div>
            </div>

            {effectiveStatus === "planned" && (
              <p className="text-xs text-muted-foreground" data-testid="planned-not-started-hint">
                {t.trainer.plannedNotStartedHint}
              </p>
            )}

            {effectiveStatus === "completed" && (
              <ParticipantsField
                id="log-participants"
                mode={participantsMode}
                value={participants}
                onChange={setParticipants}
              />
            )}

            {effectiveStatus === "completed" && teamTeachEnabled && contextStudio && (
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

            <div className="space-y-1.5">
              <Label htmlFor="log-notes">{t.trainer.notes}</Label>
              <textarea
                id="log-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.trainer.notesPlaceholder}
                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive-bg px-3.5 py-2.5 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-2 pt-1">
            <Button
              type="submit"
              size="lg"
              disabled={
                logSession.isPending ||
                (mode === "planned"
                  ? !activeSlot || (needsCourseType && !effectiveCourseTypeId)
                  : !effectiveStudioId || !effectiveCourseTypeId)
              }
              disabledReason={
                logSession.isPending
                  ? null
                  : mode === "planned"
                    ? !activeSlot
                      ? t.hints.logNoSlot
                      : t.hints.logNoCourseType
                    : !effectiveStudioId
                      ? t.hints.logNoStudio
                      : t.hints.logNoCourseType
              }
              className="h-11 w-full gap-2"
            >
              <Check className="size-4" />
              <span>{t.trainer.saveCourse}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={onCancel}
              className="w-full"
            >
              {t.common.cancel}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
