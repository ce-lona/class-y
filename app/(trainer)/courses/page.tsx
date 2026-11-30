"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Building2,
  CalendarCheck,
  CalendarDays,
  List,
  CalendarRange,
  Check,
  Clock,
  FileText,
  Pencil,
  MapPin,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useActingUserId } from "@/hooks/useViewAs";
import { useMyContracts } from "@/hooks/useContracts";
import {
  useCancelTeamTeach,
  useDeleteCourseSession,
  useInviteTeamTeach,
  useLogCourseSession,
  useMyBilledMonths,
  useMyCourseSessions,
  useMyTeamTeachInvites,
  useRespondTeamTeach,
  useTrainerStudios,
  useTrainerStudioSlots,
  useUpdateCourseSessionStatus,
  useUpdateParticipantCount,
} from "@/hooks/useCourseSessions";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { isCourseTypeAvailableInStudio } from "@/lib/courseTypes";
import {
  ParticipantsField,
  TeamTeachField,
  parseParticipants,
  participantsError,
} from "@/components/session-extra-fields";
import {
  useCancelSubstitutionRequest,
  useCompanyColleagues,
  useMySubstitutions,
  useRequestSubstitution,
  useOpenSubstitution,
  useOpenSubstitutions,
  useTakeOpenSubstitution,
  useRespondSubstitution,
} from "@/hooks/useSubstitutions";
import {
  courseSessionErrorCode,
  hasCourseStarted,
  isSessionBilled,
  type MyCourseSession,
  type TrainerStudio,
  type TrainerStudioSlot,
} from "@/lib/courseSessions";
import { substitutionErrorCode, type MySubstitution } from "@/lib/substitutions";
import {
  fillTemplate,
  formatDateDE,
  formatShortDayMonth,
  formatTimeShort,
  getCourseTypeAccent,
  getIsoWeekday,
  toLocalISO,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { CourseTypeIcon } from "@/components/course-type-icon";
import { PeriodControl } from "@/components/period-control";
import { DEFAULT_PERIOD, getDaysInRange, isoWeek, mondayOf, type Period } from "@/lib/period";
import { useWorkspace } from "@/hooks/useWorkspace";
import { t } from "@/i18n";


interface WeekSlotOccurrence {
  key: string;
  slot: TrainerStudioSlot;
  isoDate: string;
  isToday: boolean;
  session: MyCourseSession | null;
  outgoingSubstitution: MySubstitution | null;
  incomingAcceptedSubstitution: MySubstitution | null;
  /** Team Teach laut Plan: Name der anderen Person (nur eigene Slots). */
  planPartnerName?: string | null;
}

/** Anzeigename eines Slots: bei Kursspecials der Titel, sonst der Kurstyp. */
function slotName(slot: TrainerStudioSlot): string {
  if (slot.is_special) return slot.title || slot.course_type_name || t.plans.specialDefaultTitle;
  return slot.course_type_name ?? "";
}

function SessionStatusBadge({ status }: { status: MyCourseSession["status"] }) {
  if (status === "completed") {
    return (
      <Badge className="gap-1.5 bg-success-bg text-success">
        <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
        <span>{t.trainer.statusCompleted}</span>
      </Badge>
    );
  }
  if (status === "cancelled") {
    return (
      <Badge className="gap-1.5 bg-destructive-bg text-destructive">
        <span className="size-1.5 rounded-full bg-destructive" aria-hidden="true" />
        <span>{t.trainer.statusCancelled}</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1.5">
      <span className="size-1.5 rounded-full bg-muted-foreground" aria-hidden="true" />
      <span>{t.trainer.statusPlanned}</span>
    </Badge>
  );
}

function SubstitutionRequestDrawer({
  item,
  currentUserId,
  onClose,
}: {
  item: WeekSlotOccurrence | null;
  currentUserId: string;
  onClose: () => void;
}) {
  const companyId = item?.slot.company_id ?? "";
  const { data: colleagues, isLoading } = useCompanyColleagues(companyId);
  const requestSub = useRequestSubstitution();
  const openSub = useOpenSubstitution();
  // „An alle ausschreiben“ (offene Vertretung) oder eine bestimmte Person fragen
  const [mode, setMode] = useState<"open" | "person">("open");
  const [selectedTrainerId, setSelectedTrainerId] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Bei Team Teach im Plan gibt die andere Person den Kurs ohnehin: nicht als Vertretung anbieten.
  const eligibleColleagues = (colleagues ?? []).filter(
    (c) =>
      c.trainer_id !== currentUserId &&
      c.trainer_id !== item?.slot.scheduled_trainer_id &&
      c.trainer_id !== item?.slot.team_teach_trainer_id
  );
  const effectiveTrainerId =
    selectedTrainerId || eligibleColleagues[0]?.trainer_id || "";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!item) return;
    setErrorMsg(null);
    if (mode === "open") {
      try {
        await openSub.mutateAsync({ slotId: item.slot.slot_id, date: item.isoDate, notes });
        setNotes("");
        onClose();
      } catch (error) {
        console.error(error);
        setErrorMsg(
          substitutionErrorCode(error).includes("substitution_already_exists")
            ? t.openSubs.errorExists
            : t.trainer.substitutionRequestError
        );
      }
      return;
    }
    if (!effectiveTrainerId) return;
    try {
      await requestSub.mutateAsync({
        slotId: item.slot.slot_id,
        date: item.isoDate,
        substituteTrainerId: effectiveTrainerId,
        notes,
      });
      setSelectedTrainerId("");
      setNotes("");
      onClose();
    } catch (error) {
      console.error(error);
      setErrorMsg(t.trainer.substitutionRequestError);
    }
  }

  return (
    <Drawer
      open={Boolean(item)}
      onClose={() => {
        setErrorMsg(null);
        onClose();
      }}
      title={t.trainer.substitutionRequestTitle}
      description={
        item
          ? `${item.slot.course_type_name} · ${formatDateDE(item.isoDate)}, ${formatTimeShort(item.slot.start_time)} – ${formatTimeShort(item.slot.end_time)} · ${item.slot.company_name} · ${item.slot.studio_name}`
          : undefined
      }
    >
      {item && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div role="radiogroup" aria-label={t.openSubs.modeLabel} className="space-y-2">
            {(
              [
                { key: "open", label: t.openSubs.modeOpen, hint: t.openSubs.modeOpenHint },
                { key: "person", label: t.openSubs.modePerson, hint: t.trainer.substitutionRequestHint },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                role="radio"
                aria-checked={mode === opt.key}
                onClick={() => setMode(opt.key)}
                className={cn(
                  "flex w-full flex-col items-start rounded-[10px] border px-3 py-2.5 text-left",
                  mode === opt.key
                    ? "border-primary bg-accent ring-1 ring-primary ring-inset"
                    : "border-border bg-card hover:bg-muted/50"
                )}
              >
                <span className="font-bold">{opt.label}</span>
                <span className="text-[13px] text-muted-foreground">{opt.hint}</span>
              </button>
            ))}
          </div>

          {mode === "open" ? (
            <div className="space-y-1.5">
              <Label htmlFor="sub-open-notes">{t.trainer.notes}</Label>
              <Input
                id="sub-open-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.trainer.notesPlaceholder}
              />
            </div>
          ) : isLoading ? (
            <p className="text-sm text-muted-foreground">{t.common.loading}</p>
          ) : eligibleColleagues.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              {t.trainer.substitutionNoColleagues}
            </p>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="sub-colleague">{t.trainer.substitutionSelectColleague}</Label>
                <Select
                  value={effectiveTrainerId}
                  onValueChange={(v) => v && setSelectedTrainerId(v)}
                >
                  <SelectTrigger id="sub-colleague" className="w-full">
                    <SelectValue placeholder={t.trainer.substitutionSelectPlaceholder}>
                      {(value: string) =>
                        eligibleColleagues.find((c) => c.trainer_id === value)?.display_name ??
                        t.trainer.substitutionSelectPlaceholder
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleColleagues.map((colleague) => (
                      <SelectItem key={colleague.trainer_id} value={colleague.trainer_id}>
                        {colleague.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sub-notes">{t.trainer.notes}</Label>
                <Input
                  id="sub-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t.trainer.notesPlaceholder}
                />
              </div>
            </>
          )}

          {errorMsg && <p className="text-sm text-destructive">{errorMsg}</p>}

          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button
              type="submit"
              disabled={
                mode === "open"
                  ? openSub.isPending
                  : requestSub.isPending || eligibleColleagues.length === 0
              }
              disabledReason={
                mode !== "open" && eligibleColleagues.length === 0 ? t.hints.substitutionNoColleagues : null
              }
              className="flex-1 gap-1.5"
            >
              <Repeat className="size-4" />
              <span>{mode === "open" ? t.openSubs.submitOpen : t.trainer.substitutionSendRequest}</span>
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              {t.common.cancel}
            </Button>
          </div>
        </form>
      )}
    </Drawer>
  );
}

function PlannedCourseCard({
  item,
  studio,
  currentUserId,
  highlighted = false,
  onLogged,
  onRequestSubstitute,
}: {
  item: WeekSlotOccurrence;
  /** Studio inkl. Company-Einstellungen (Teilnehmerzahl, Team Teach). */
  studio: TrainerStudio | undefined;
  currentUserId: string | undefined;
  highlighted?: boolean;
  onLogged: (error: string | null) => void;
  onRequestSubstitute: (item: WeekSlotOccurrence) => void;
}) {
  const logSession = useLogCourseSession();
  const updateStatus = useUpdateCourseSessionStatus();
  const inviteTeamTeach = useInviteTeamTeach();
  const cancelSub = useCancelSubstitutionRequest();
  const [cancelling, setCancelling] = useState(false);
  const [cancelNote, setCancelNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [participants, setParticipants] = useState("");
  const [courseTypeId, setCourseTypeId] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const accent = getCourseTypeAccent(item.slot.course_type_id ?? "special");
  const participantsMode = studio?.participants_mode ?? "off";
  const teamTeach = studio?.team_teach ?? false;
  const needsCourseType = !item.slot.course_type_id;
  // Ohne Zusatzangaben genügt ein Klick auf „Gegeben“.
  const needsDetails = participantsMode !== "off" || teamTeach || needsCourseType;
  const { data: allCourseTypes } = useCourseTypes(needsCourseType ? item.slot.company_id : "", {
    approvedOnly: true,
  });
  const courseTypes = (allCourseTypes ?? []).filter((ct) =>
    isCourseTypeAvailableInStudio(ct, item.slot.studio_id),
  );
  const effectiveCourseTypeId = courseTypeId || courseTypes[0]?.id || "";

  const dayLabel = item.isToday
    ? t.trainer.today
    : `${t.plans.weekdaysShort[item.slot.weekday as keyof typeof t.plans.weekdaysShort]}, ${formatShortDayMonth(item.isoDate)}`;

  const isIncomingAccepted = Boolean(item.incomingAcceptedSubstitution);
  // „Gegeben“ erst ab Kursbeginn; ein geplanter Eintrag wird dann hier bestätigt.
  const hasStarted = hasCourseStarted(item.isoDate, formatTimeShort(item.slot.start_time));
  const plannedSession = item.session?.status === "planned" ? item.session : null;
  const saving = logSession.isPending || updateStatus.isPending;
  const outgoing = item.outgoingSubstitution;
  const isRelievedBySubstitute = outgoing?.status === "accepted";
  const isPendingSubstitute = outgoing?.status === "pending";
  const isDeclinedSubstitute = outgoing?.status === "declined";

  async function submitStatus(status: "completed" | "cancelled") {
    onLogged(null);
    setConfirmError(null);
    if (status === "completed") {
      const tnError = participantsError(participantsMode, participants);
      if (tnError) {
        setConfirmError(tnError);
        return;
      }
      if (needsCourseType && !effectiveCourseTypeId) {
        setConfirmError(t.trainer.courseTypeRequired);
        return;
      }
    }
    try {
      let sessionId: string;
      if (plannedSession) {
        sessionId = plannedSession.id;
        await updateStatus.mutateAsync({
          sessionId,
          status,
          notes: status === "cancelled" ? cancelNote : undefined,
          participant_count:
            status === "completed" && participantsMode !== "off" ? parseParticipants(participants) : null,
          course_type_id: needsCourseType ? effectiveCourseTypeId || null : undefined,
        });
      } else sessionId = await logSession.mutateAsync({
        studio_id: item.slot.studio_id,
        course_plan_slot_id: item.slot.slot_id,
        course_type_id: item.slot.course_type_id ?? (effectiveCourseTypeId || null),
        date: item.isoDate,
        start_time: formatTimeShort(item.slot.start_time),
        end_time: formatTimeShort(item.slot.end_time),
        is_substitution: isIncomingAccepted,
        status,
        notes: status === "cancelled" ? cancelNote : null,
        participant_count:
          status === "completed" && participantsMode !== "off" ? parseParticipants(participants) : null,
      });
      if (status === "completed" && teamTeach && partnerId) {
        try {
          await inviteTeamTeach.mutateAsync({ sessionId, partnerId });
        } catch (inviteError) {
          console.error(inviteError);
        }
      }
      setCancelling(false);
      setCancelNote("");
      setConfirming(false);
    } catch (error) {
      console.error(error);
      const code = courseSessionErrorCode(error);
      const message =
        code === "participants_required"
          ? t.trainer.participantsRequired
          : code === "course_type_required"
            ? t.trainer.courseTypeRequired
            : code === "course_not_started"
              ? t.trainer.courseNotStarted
              : code === "month_invoiced"
                ? t.platformInvoices.lockErrorTrainer
                : t.trainer.saveError;
      if (confirming) setConfirmError(message);
      else onLogged(message);
    }
  }

  async function handleWithdrawSubstitution() {
    if (!outgoing) return;
    onLogged(null);
    try {
      await cancelSub.mutateAsync(outgoing.id);
    } catch (error) {
      console.error(error);
      onLogged(t.trainer.respondSubstitutionError);
    }
  }

  return (
    <div
      className={cn(
        "rounded-2xl border p-4 shadow-xs transition-colors sm:p-5",
        highlighted
          ? cn(
              "border-primary bg-primary text-primary-foreground",
              // Dark Mode: keine Vollfläche in hellem Teal, sondern dunkle Karte
              // mit Teal-Rand, Akzentleiste und leichtem Teal-Schimmer.
              "dark:border-primary/50 dark:border-l-4 dark:border-l-primary dark:bg-[color-mix(in_oklab,var(--primary)_10%,var(--card))] dark:text-foreground"
            )
          : cn("border-border border-l-4 bg-card", accent.border)
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {highlighted && (
            <p className="mb-1 text-xs font-semibold text-primary-foreground/80 dark:text-primary">
              {t.trainer.nextCourseToday}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {item.slot.is_special ? (
              <Sparkles className={cn("size-4", highlighted ? "text-primary-foreground dark:text-primary" : "text-primary")} />
            ) : (
              <CourseTypeIcon
                courseTypeId={item.slot.course_type_id ?? "special"}
                name={item.slot.course_type_name ?? ""}
                inverted={highlighted}
                className={highlighted ? "dark:bg-primary/15 dark:text-primary" : undefined}
              />
            )}
            <h2
              className={cn(
                "font-heading text-base font-bold",
                highlighted ? "text-primary-foreground dark:text-foreground" : "text-foreground"
              )}
            >
              {slotName(item.slot) || t.trainer.adHocBadge}
            </h2>
            {item.session && !item.session.course_plan_slot_id && (
              <Badge variant="outline">{t.trainer.adHocBadge}</Badge>
            )}
            {item.session?.is_substitution && !isIncomingAccepted && (
              <Badge className="bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-200">
                {item.session.scheduled_trainer_name
                  ? `${t.trainer.substitutionFor} ${item.session.scheduled_trainer_name}`
                  : t.trainer.substitutionBadge}
              </Badge>
            )}
            {isIncomingAccepted && item.incomingAcceptedSubstitution && (
              <Badge
                className={cn(
                  "gap-1",
                  highlighted
                    ? "bg-white/20 text-primary-foreground dark:bg-link-500/15 dark:text-link-400"
                    : "bg-link-500/15 text-link-600 dark:text-link-400"
                )}
              >
                <Repeat className="size-3" />
                <span>
                  {t.trainer.substitutionFor}{" "}
                  {item.incomingAcceptedSubstitution.original_trainer_name}
                </span>
              </Badge>
            )}
            {item.isToday && !item.session && !highlighted && !isRelievedBySubstitute && (
              <Badge className="bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-200">
                {t.trainer.today}
              </Badge>
            )}
          </div>
          <p
            className={cn(
              "mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm",
              highlighted ? "text-primary-foreground/85 dark:text-muted-foreground" : "text-muted-foreground"
            )}
          >
            <span className="inline-flex items-center gap-1 font-medium tabular-nums">
              <Clock className="size-3.5" />
              <span>
                {dayLabel}, {formatTimeShort(item.slot.start_time)} –{" "}
                {formatTimeShort(item.slot.end_time)}
              </span>
            </span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-0.5",
                highlighted
                  ? "bg-white/15 text-primary-foreground dark:bg-muted/70 dark:text-foreground"
                  : "bg-muted/70 text-foreground"
              )}
            >
              <Building2 className="size-3 shrink-0" />
              <span>{item.slot.company_name}</span>
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1",
                highlighted ? "text-primary-foreground/85 dark:text-muted-foreground" : "text-muted-foreground"
              )}
            >
              <MapPin className="size-3 shrink-0" />
              <span>{item.slot.studio_name}</span>
            </span>
          </div>
        </div>

        {item.session ? (
          <SessionStatusBadge status={item.session.status} />
        ) : isRelievedBySubstitute && outgoing ? (
          <Badge className="gap-1 bg-link-500/15 text-link-600 dark:text-link-400">
            <Repeat className="size-3" />
            <span>
              {t.trainer.substitutionAcceptedBadge} {outgoing.substitute_trainer_name}
            </span>
          </Badge>
        ) : isPendingSubstitute && outgoing ? (
          <Badge className="gap-1 bg-warning-bg text-warning">
            <Repeat className="size-3" />
            <span>
              {outgoing.substitute_trainer_name
                ? `${t.trainer.substitutionPendingBadge}: ${outgoing.substitute_trainer_name}`
                : t.openSubs.badgeOpen}
            </span>
          </Badge>
        ) : null}
      </div>

      {isDeclinedSubstitute && outgoing && !item.session && (
        <p className="mt-2.5 rounded-lg bg-destructive-bg px-3 py-2 text-xs font-medium text-destructive">
          {t.trainer.substitutionDeclinedHint} {outgoing.substitute_trainer_name}
        </p>
      )}

      {isPendingSubstitute && outgoing && !item.session && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning-bg px-3.5 py-2.5 text-xs text-warning">
          <span className="font-medium">
            {outgoing.substitute_trainer_name
              ? `${t.trainer.substitutionPendingBadge} (${outgoing.substitute_trainer_name})`
              : t.openSubs.pendingOpenHint}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cancelSub.isPending}
            onClick={handleWithdrawSubstitution}
            className="h-7 text-xs"
          >
            {t.trainer.substitutionWithdraw}
          </Button>
        </div>
      )}

      {item.session?.notes && (
        <p className="mt-2.5 rounded-lg bg-background/70 px-3 py-2 text-xs text-muted-foreground">
          {item.session.notes}
        </p>
      )}

      {(!item.session || plannedSession) && !isRelievedBySubstitute && !isPendingSubstitute && (
        <div className="mt-4 space-y-2.5">
          {confirming ? (
            <div
              className="space-y-3 rounded-xl border border-border bg-card p-3 text-foreground"
              data-testid="confirm-course-panel"
            >
              {needsCourseType && (
                <div className="space-y-1.5">
                  <Label htmlFor={`ct-${item.key}`}>{t.trainer.specialCourseType}</Label>
                  <Select value={effectiveCourseTypeId} onValueChange={(v) => v && setCourseTypeId(v)}>
                    <SelectTrigger id={`ct-${item.key}`} className="w-full">
                      <SelectValue placeholder={t.trainer.selectCourseType}>
                        {(value: string) =>
                          courseTypes.find((ct) => ct.id === value)?.name ?? t.trainer.selectCourseType
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {courseTypes.map((ct) => (
                        <SelectItem key={ct.id} value={ct.id}>
                          {ct.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <ParticipantsField
                id={`tn-${item.key}`}
                mode={participantsMode}
                value={participants}
                onChange={setParticipants}
              />
              {teamTeach && (
                <TeamTeachField
                  id={`tt-${item.key}`}
                  companyId={item.slot.company_id}
                  studioId={item.slot.studio_id}
                  selfId={currentUserId}
                  value={partnerId}
                  onChange={setPartnerId}
                />
              )}
              {confirmError && <p className="text-sm text-destructive">{confirmError}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={() => submitStatus("completed")}
                  className="gap-1.5"
                >
                  <Check className="size-4" />
                  <span>{t.trainer.confirmCompleted}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setConfirming(false);
                    setConfirmError(null);
                  }}
                >
                  {t.common.cancel}
                </Button>
              </div>
            </div>
          ) : cancelling ? (
            <div className="space-y-2.5 rounded-xl border border-border bg-card p-3 text-foreground">
              <Input
                value={cancelNote}
                onChange={(e) => setCancelNote(e.target.value)}
                placeholder={t.trainer.cancelNotePlaceholder}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={saving}
                  onClick={() => submitStatus("cancelled")}
                  className="gap-1.5"
                >
                  <XCircle className="size-4" />
                  <span>{t.trainer.confirmCancelled}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCancelling(false);
                    setCancelNote("");
                  }}
                >
                  {t.common.cancel}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {hasStarted && (
                <Button
                  type="button"
                  size="lg"
                  variant={highlighted ? "secondary" : "default"}
                  disabled={saving}
                  onClick={() => (needsDetails ? setConfirming(true) : submitStatus("completed"))}
                  className={cn(
                    "h-11 flex-1 gap-2 sm:flex-none sm:px-6",
                    highlighted &&
                      "bg-white text-primary-800 hover:bg-white/90 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"
                  )}
                >
                  <Check className="size-4" />
                  <span>{t.trainer.markCompleted}</span>
                </Button>
              )}
              {!isIncomingAccepted && !item.session && (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={saving}
                  onClick={() => onRequestSubstitute(item)}
                  className={cn(
                    "h-11 gap-1.5",
                    highlighted &&
                      "border-white/30 bg-white/15 text-primary-foreground hover:bg-white/25 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted"
                  )}
                >
                  <Repeat
                    className={cn(
                      "size-4",
                      highlighted
                        ? "text-primary-foreground dark:text-link-400"
                        : "text-link-600 dark:text-link-400"
                    )}
                  />
                  <span>{t.trainer.markSubstituted}</span>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={saving}
                onClick={() => setCancelling(true)}
                className={cn(
                  "h-11 gap-1.5",
                  highlighted &&
                    "border-white/30 bg-white/10 text-primary-foreground hover:bg-white/20 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-muted"
                )}
              >
                <XCircle
                  className={cn(
                    "size-4",
                    highlighted
                      ? "text-primary-foreground dark:text-muted-foreground"
                      : "text-muted-foreground"
                  )}
                />
                <span>{t.trainer.markCancelled}</span>
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Zustand eines Termins in der Zeitleiste „Meine Kurse“. */
type OccurrenceState = "open" | "planned" | "done" | "cancelled" | "away";

function occurrenceState(item: WeekSlotOccurrence): OccurrenceState {
  const s = item.session;
  if (s?.status === "completed") return "done";
  if (s?.status === "cancelled") return "cancelled";
  const out = item.outgoingSubstitution?.status;
  if (!s && (out === "accepted" || out === "pending")) return "away";
  return hasCourseStarted(item.isoDate, formatTimeShort(item.slot.start_time)) ? "open" : "planned";
}

type StateFilter = Exclude<OccurrenceState, "away">;

const stateLabel: Record<OccurrenceState, string> = {
  open: t.trainer.statOpen,
  planned: t.trainer.statusPlanned,
  done: t.trainer.statusCompleted,
  cancelled: t.trainer.statusCancelled,
  away: t.trainer.substitutionBadge,
};

const statePill: Record<OccurrenceState, string> = {
  open: "bg-warning-bg text-warning",
  planned: "bg-muted text-muted-foreground",
  done: "bg-success-bg text-success",
  cancelled: "bg-destructive-bg text-destructive",
  away: "bg-link-500/12 text-link-600 dark:text-link-400",
};

function StatePill({ state, className }: { state: OccurrenceState; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap",
        statePill[state],
        className
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {stateLabel[state]}
    </span>
  );
}

/** Kennzeichen eines Termins: Vertretung, Ad-hoc, Team Teach, Teilnehmerzahl. */
function occurrenceBadges(item: WeekSlotOccurrence): { key: string; label: string; className: string }[] {
  const s = item.session;
  const out: { key: string; label: string; className: string }[] = [];
  const subFor =
    item.incomingAcceptedSubstitution?.original_trainer_name ??
    (s?.is_substitution ? s.scheduled_trainer_name : null);
  if (item.incomingAcceptedSubstitution || s?.is_substitution) {
    out.push({
      key: "sub",
      label: subFor ? `${t.trainer.substitutionFor} ${subFor}` : t.trainer.substitutionBadge,
      className: "border-transparent bg-link-500/12 text-link-600 dark:text-link-400",
    });
  }
  if (s && !s.course_plan_slot_id) {
    out.push({ key: "adhoc", label: t.trainer.adHocBadge, className: "border-dashed" });
  }
  if (s?.team_teach_lead_name) {
    out.push({
      key: "tt",
      label: fillTemplate(t.trainer.teamTeachLead, { name: s.team_teach_lead_name }),
      className: "border-transparent bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-200",
    });
  } else if (s?.team_teach_partner_name) {
    out.push({
      key: "tt",
      label: fillTemplate(
        s.team_teach_status === "accepted"
          ? t.trainer.teamTeachWith
          : s.team_teach_status === "declined"
            ? t.trainer.teamTeachWithDeclined
            : t.trainer.teamTeachWithPending,
        { name: s.team_teach_partner_name }
      ),
      className: "border-transparent bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-200",
    });
  } else if (!s && item.planPartnerName) {
    out.push({
      key: "tt",
      label: fillTemplate(t.trainer.teamTeachWith, { name: item.planPartnerName }),
      className: "border-transparent bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-200",
    });
  }
  if (s?.participant_count != null) {
    out.push({
      key: "tn",
      label: fillTemplate(t.trainer.participantsShort, { count: s.participant_count }),
      className: "tabular-nums text-foreground",
    });
  }
  return out;
}

/** Aktionen der Zeilen: Details öffnen, Vertretung anfragen, als ausgefallen markieren. */
type RowActions = {
  onOpen: (key: string) => void;
  onSubstitute: (item: WeekSlotOccurrence) => void;
  onCancel: (item: WeekSlotOccurrence) => void;
  /** „Gegeben“ direkt aus der Zeile, mit Teilnehmerzahl, falls die Firma sie erfasst. */
  onConfirm: (item: WeekSlotOccurrence, participants: number | null) => void;
  participantsMode: (studioId: string) => TrainerStudio["participants_mode"];
  /** Teilnehmerzahl eines gegebenen Kurses ändern; true bei Erfolg. */
  onEditParticipants: (item: WeekSlotOccurrence, participants: number | null) => Promise<boolean>;
  /** Abgerechnet (Gutschrift/Abrechnung vorhanden): Teilnehmerzahl gesperrt. */
  isBilled: (item: WeekSlotOccurrence) => boolean;
  busy: boolean;
};

/**
 * Eine Zeile der Liste: Uhrzeit | Kurs + Kennzeichen | Status + Schnellaktionen.
 * Klick auf die Zeile öffnet die Details. „Vertreten“ und „Ausgefallen“ gehen auch vor
 * Kursbeginn, „Gegeben“ erst ab Beginn (DB-Trigger course_not_started).
 */
function CourseRow({ item, actions }: { item: WeekSlotOccurrence; actions: RowActions }) {
  const state = occurrenceState(item);
  const canAct = state === "open" || state === "planned";
  const canSubstitute = canAct && !item.session && !item.incomingAcceptedSubstitution;
  // Direkt bestätigen geht, wenn der Kurs begonnen hat und keine Kursart fehlt (Kursspecial).
  const canQuickConfirm =
    state === "open" && Boolean(item.slot.course_type_id) && (!item.session || item.session.status === "planned");
  const tnMode = actions.participantsMode(item.slot.studio_id);
  const [tn, setTn] = useState("");
  const [tnError, setTnError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // Gegebene Kurse: TN-Zahl nachträglich bearbeiten, solange noch kein Beleg existiert.
  const canEditTn = state === "done" && tnMode !== "off" && !actions.isBilled(item);

  const showTnInput = canQuickConfirm && tnMode !== "off";
  const tnInput = (className: string) => (
    <Input
      value={tn}
      onChange={(e) => {
        setTn(e.target.value);
        setTnError(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && confirm()}
      inputMode="numeric"
      placeholder={t.trainer.participantsColumn}
      aria-label={t.trainer.participantsLabel}
      aria-invalid={Boolean(tnError)}
      title={tnError ?? undefined}
      className={cn("relative z-10 h-7 w-14 px-2 text-xs tabular-nums", className)}
    />
  );

  function confirm() {
    const err = participantsError(tnMode, tn);
    setTnError(err);
    if (err) return;
    if (editing) {
      void actions.onEditParticipants(item, parseParticipants(tn)).then((ok) => ok && setEditing(false));
      return;
    }
    actions.onConfirm(item, tnMode === "off" ? null : parseParticipants(tn));
  }
  const accent = getCourseTypeAccent(item.slot.course_type_id ?? item.session?.id ?? "special");
  const outgoing = item.outgoingSubstitution;
  const where = [item.slot.studio_name, item.slot.company_name];
  if (state === "away" && outgoing) {
    where.push(
      outgoing.status === "accepted"
        ? `${t.trainer.substitutionAcceptedBadge} ${outgoing.substitute_trainer_name ?? ""}`.trim()
        : outgoing.substitute_trainer_name
          ? `${t.trainer.substitutionPendingBadge}: ${outgoing.substitute_trainer_name}`
          : t.openSubs.badgeOpen
    );
  }
  return (
    <li
      data-testid="course-row"
      className="relative grid w-full grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 px-3.5 py-3 text-left transition-colors hover:bg-muted/50 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:px-4 lg:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,14rem)_auto] lg:items-center"
    >
      {/* Ganze Zeile klickbar; die Schnellaktionen liegen darüber (z-10). */}
      <button
        type="button"
        onClick={() => actions.onOpen(item.key)}
        aria-label={`${slotName(item.slot) || t.trainer.adHocBadge}, ${formatTimeShort(item.slot.start_time)}`}
        className="absolute inset-0 rounded-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      />
        <span className="flex items-center gap-2 text-sm leading-5 font-bold tabular-nums">
          <span className={cn("size-2.5 shrink-0 rounded-[3px]", accent.dot)} aria-hidden="true" />
          <span>
            {formatTimeShort(item.slot.start_time)}
            <span className="hidden sm:inline">–{formatTimeShort(item.slot.end_time)}</span>
          </span>
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "font-heading text-[15px] leading-5 font-bold",
                state === "cancelled" && "line-through decoration-muted-foreground"
              )}
            >
              {slotName(item.slot) || t.trainer.adHocBadge}
            </span>
            {occurrenceBadges(item).map((b) => (
              <Badge
                key={b.key}
                variant="outline"
                className={cn("font-semibold", b.className)}
              >
                {b.label}
              </Badge>
            ))}
          </span>
        </span>
        {/* Studio · Firma: unter dem Kursnamen, ab lg in eigener Spalte */}
        <span className="col-start-2 row-start-2 text-[13px] text-muted-foreground lg:col-start-3 lg:row-start-1 lg:truncate">
          {where.filter(Boolean).join(" · ")}
          {item.session?.notes ? ` · „${item.session.notes}“` : ""}
        </span>
        <span className="col-start-2 row-start-3 flex flex-wrap items-center gap-1.5 sm:col-start-3 sm:row-start-1 sm:row-span-2 sm:justify-end lg:col-start-4 lg:row-span-1">
          {/* „Zu bestätigen“ zeigen Gruppe und Bestätigen-Knopf schon */}
          {state === "done" ? (
            // „Gegeben“ nur als Häkchen; der Text bleibt für Screenreader
            <span className="inline-flex items-center text-success" title={stateLabel.done}>
              <Check className="size-4" aria-hidden="true" />
              <span className="sr-only">{stateLabel.done}</span>
            </span>
          ) : (
            state !== "open" && <StatePill state={state} />
          )}
          {canSubstitute && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={actions.busy}
              onClick={() => actions.onSubstitute(item)}
              className="relative z-10 h-7 gap-1 px-2 text-xs"
            >
              <Repeat className="size-3.5 text-link-600 dark:text-link-400" />
              <span>{t.trainer.markSubstituted}</span>
            </Button>
          )}
          {canAct && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={actions.busy}
              onClick={() => actions.onCancel(item)}
              className="relative z-10 h-7 gap-1 px-2 text-xs"
            >
              <XCircle className="size-3.5 text-muted-foreground" />
              <span>{t.trainer.markCancelled}</span>
            </Button>
          )}
          {(showTnInput || editing) && tnInput("")}
          {editing && (
            <>
              <Button
                type="button"
                size="sm"
                disabled={actions.busy}
                onClick={confirm}
                className="relative z-10 h-7 px-2.5 text-xs"
              >
                {t.common.save}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing(false);
                  setTnError(null);
                }}
                className="relative z-10 h-7 px-2 text-xs"
              >
                {t.common.cancel}
              </Button>
            </>
          )}
          {canEditTn && !editing && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={actions.busy}
              onClick={() => {
                setTn(item.session?.participant_count != null ? String(item.session.participant_count) : "");
                setTnError(null);
                setEditing(true);
              }}
              className="relative z-10 h-7 gap-1 px-2 text-xs"
            >
              <Pencil className="size-3.5 text-muted-foreground" />
              <span>{t.trainer.editParticipants}</span>
            </Button>
          )}
          {state === "open" && (
            <Button
              type="button"
              size="sm"
              disabled={actions.busy}
              onClick={() => (canQuickConfirm ? confirm() : actions.onOpen(item.key))}
              className="relative z-10 h-7 px-2.5 text-xs"
            >
              {t.trainer.confirmShort}
            </Button>
          )}
          {tnError && <span className="w-full text-xs text-destructive sm:text-right">{tnError}</span>}
        </span>
    </li>
  );
}

/** Tage untereinander, links das Datum, rechts die Kurse des Tages. */
function DayBlocks({
  items,
  todayIso,
  actions,
}: {
  items: WeekSlotOccurrence[];
  todayIso: string;
  actions: RowActions;
}) {
  const days = Array.from(new Set(items.map((i) => i.isoDate))).sort();
  return (
    <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      {days.map((iso) => {
        const isToday = iso === todayIso;
        const weekday = getIsoWeekday(iso) as keyof typeof t.plans.weekdaysShort;
        return (
          <div key={iso} className="sm:grid sm:grid-cols-[6.5rem_minmax(0,1fr)]">
            <div
              className={cn(
                "px-3.5 pt-3 text-sm leading-5 font-bold sm:px-4 sm:py-3",
                isToday && "text-primary"
              )}
            >
              {isToday ? t.trainer.today : `${t.plans.weekdaysShort[weekday]}, ${formatShortDayMonth(iso)}`}
              {isToday && (
                <span className="ml-1.5 font-semibold text-muted-foreground sm:ml-0 sm:block">
                  {t.plans.weekdaysShort[weekday]}, {formatShortDayMonth(iso)}
                </span>
              )}
            </div>
            <ul className="divide-y divide-dashed divide-border">
              {items
                .filter((i) => i.isoDate === iso)
                .map((item) => (
                  <CourseRow key={item.key} item={item} actions={actions} />
                ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export default function TrainerCoursesPage() {
  // Bei „Als Person ansehen“ die angesehene Person (für „mein Slot“-Vergleiche).
  const actingUserId = useActingUserId();
  const { showTrainerArea } = useWorkspace();
  const { data: myContracts, isLoading: contractsLoading } = useMyContracts();
  const { data: studioSlots, isLoading: slotsLoading } = useTrainerStudioSlots();
  const { data: mySessions, isLoading: sessionsLoading } = useMyCourseSessions();
  const { data: mySubstitutions } = useMySubstitutions();
  const { data: trainerStudios } = useTrainerStudios();
  const { data: teamTeachInvites } = useMyTeamTeachInvites();
  const deleteSession = useDeleteCourseSession();
  const logAll = useLogCourseSession();
  const updateSessionStatus = useUpdateCourseSessionStatus();
  const updateParticipants = useUpdateParticipantCount();
  const { data: billedMonths } = useMyBilledMonths();
  const respondSub = useRespondSubstitution();
  const respondTeamTeach = useRespondTeamTeach();
  const cancelTeamTeach = useCancelTeamTeach();

  const [companyFilter, setCompanyFilter] = useState<string>("all");
  const [studioFilter, setStudioFilter] = useState<string>("all");
  const [actionError, setActionError] = useState<string | null>(null);
  const [subDrawerItem, setSubDrawerItem] = useState<WeekSlotOccurrence | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [stateFilter, setStateFilter] = useState<StateFilter | null>(null);
  // Zeitraum-Steuerung: Tag/Woche/Monat/Quartal/Jahr, unbegrenzt zurück und vor.
  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD);
  const [view, setView] = useState<"list" | "calendar">("list");

  const hasActiveContract = (myContracts ?? []).some((c) => c.status === "active");
  const weekDays = getDaysInRange(period);
  const weekStart = weekDays[0].isoDate;
  const weekEnd = weekDays[weekDays.length - 1].isoDate;
  const todayIso = toLocalISO(new Date());

  const incomingPendingRequests = (mySubstitutions ?? []).filter(
    (s) => s.direction === "incoming" && s.status === "pending"
  );

  // Eigene Slots, auch als zweite Trainer:in (Team Teach im Plan).
  const ownSlots = (studioSlots ?? []).filter(
    (sl) =>
      sl.scheduled_trainer_id === actingUserId ||
      (!!actingUserId && sl.team_teach_trainer_id === actingUserId)
  );

  // Filter-Optionen aus eigenen Slots, Vertretungen & erfassten Kursen sammeln
  const companyMap = new Map<string, string>();
  const studioEntries: { id: string; name: string; companyId: string }[] = [];
  const seenStudios = new Set<string>();
  const addStudio = (id: string, name: string, companyId: string, companyName: string) => {
    companyMap.set(companyId, companyName);
    if (seenStudios.has(id)) return;
    seenStudios.add(id);
    studioEntries.push({ id, name, companyId });
  };
  for (const sl of ownSlots) addStudio(sl.studio_id, sl.studio_name, sl.company_id, sl.company_name);
  for (const sub of mySubstitutions ?? []) addStudio(sub.studio_id, sub.studio_name, sub.company_id, sub.company_name);
  for (const ms of mySessions ?? []) addStudio(ms.studio_id, ms.studio_name, ms.company_id, ms.company_name);

  const companies = Array.from(companyMap.entries()).sort((a, b) => a[1].localeCompare(b[1], "de"));
  const studios = studioEntries
    .filter((st) => companyFilter === "all" || st.companyId === companyFilter)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  const matchesFilter = (companyId: string, studioId: string) =>
    (companyFilter === "all" || companyId === companyFilter) &&
    (studioFilter === "all" || studioId === studioFilter);

  // 1. Plan-Termine (eigene Slots) im Zeitraum, mit Eintrag und ausgehender Vertretung
  const occurrences: WeekSlotOccurrence[] = [];
  const addedKeys = new Set<string>();

  for (const day of weekDays) {
    const daySlots = ownSlots.filter(
      (sl) =>
        sl.weekday === day.weekday &&
        sl.plan_valid_from <= day.isoDate &&
        matchesFilter(sl.company_id, sl.studio_id)
    );
    for (const slot of daySlots) {
      const key = `${slot.slot_id}-${day.isoDate}`;
      addedKeys.add(key);
      const existing =
        (mySessions ?? []).find(
          (s) => s.course_plan_slot_id === slot.slot_id && s.date === day.isoDate
        ) ?? null;

      // Neueste ausgehende Vertretung für diesen Termin finden (accepted/pending priorisiert)
      const outgoingList = (mySubstitutions ?? []).filter(
        (sub) =>
          sub.direction === "outgoing" &&
          sub.course_plan_slot_id === slot.slot_id &&
          sub.date === day.isoDate &&
          sub.status !== "cancelled"
      );
      const outgoing =
        outgoingList.find((sub) => sub.status === "accepted") ??
        outgoingList.find((sub) => sub.status === "pending") ??
        outgoingList[0] ??
        null;

      occurrences.push({
        key,
        slot,
        isoDate: day.isoDate,
        isToday: day.isToday,
        session: existing,
        outgoingSubstitution: outgoing,
        incomingAcceptedSubstitution: null,
        planPartnerName: slot.team_teach_trainer_id
          ? slot.scheduled_trainer_id === actingUserId
            ? slot.team_teach_trainer_name
            : slot.scheduled_trainer_name
          : null,
      });
    }
  }

  // 2. Angenommene eingehende Vertretungen im Zeitraum
  for (const sub of mySubstitutions ?? []) {
    if (
      sub.direction !== "incoming" ||
      sub.status !== "accepted" ||
      sub.date < weekStart ||
      sub.date > weekEnd ||
      !matchesFilter(sub.company_id, sub.studio_id)
    )
      continue;
    const key = `${sub.course_plan_slot_id}-${sub.date}`;
    if (addedKeys.has(key)) continue;
    addedKeys.add(key);
    const existing =
      (mySessions ?? []).find(
        (s) => s.course_plan_slot_id === sub.course_plan_slot_id && s.date === sub.date
      ) ?? null;

    occurrences.push({
      key,
      slot: {
        slot_id: sub.course_plan_slot_id,
        studio_id: sub.studio_id,
        studio_name: sub.studio_name,
        company_id: sub.company_id,
        company_name: sub.company_name,
        course_plan_id: "",
        plan_valid_from: sub.date,
        weekday: sub.weekday,
        start_time: sub.start_time,
        end_time: sub.end_time,
        course_type_id: sub.course_type_id,
        course_type_name: sub.course_type_name,
        scheduled_trainer_id: sub.original_trainer_id,
        scheduled_trainer_name: sub.original_trainer_name,
        is_special: false,
        title: null,
        team_teach_trainer_id: null,
        team_teach_trainer_name: null,
      },
      isoDate: sub.date,
      isToday: sub.date === todayIso,
      session: existing,
      outgoingSubstitution: null,
      incomingAcceptedSubstitution: sub,
    });
  }

  // 3. Erfasste Kurse ohne eigenen Plan-Termin (Ad-hoc, spontane Vertretung, Slot eines
  // archivierten Plans), sonst „verschwinden“ sie nach dem Eintragen.
  const coveredSessionIds = new Set(
    occurrences.map((item) => item.session?.id).filter((id): id is string => Boolean(id))
  );
  for (const s of mySessions ?? []) {
    if (coveredSessionIds.has(s.id)) continue;
    if (s.date < weekStart || s.date > weekEnd) continue;
    if (!matchesFilter(s.company_id, s.studio_id)) continue;
    const day = weekDays.find((d) => d.isoDate === s.date);
    if (!day) continue;
    occurrences.push({
      key: `session-${s.id}`,
      slot: {
        slot_id: s.course_plan_slot_id ?? "",
        studio_id: s.studio_id,
        studio_name: s.studio_name,
        company_id: s.company_id,
        company_name: s.company_name,
        course_plan_id: "",
        plan_valid_from: s.date,
        weekday: day.weekday,
        start_time: s.start_time,
        end_time: s.end_time,
        course_type_id: s.course_type_id,
        course_type_name: s.course_type_name,
        scheduled_trainer_id: s.trainer_id,
        scheduled_trainer_name: s.scheduled_trainer_name,
        is_special: false,
        title: null,
        team_teach_trainer_id: null,
        team_teach_trainer_name: null,
      },
      isoDate: s.date,
      isToday: day.isToday,
      session: s,
      outgoingSubstitution: null,
      incomingAcceptedSubstitution: null,
    });
  }

  occurrences.sort((a, b) => {
    const dateCmp = a.isoDate.localeCompare(b.isoDate);
    if (dateCmp !== 0) return dateCmp;
    return formatTimeShort(a.slot.start_time).localeCompare(formatTimeShort(b.slot.start_time));
  });

  const counts: Record<StateFilter, number> = { open: 0, planned: 0, done: 0, cancelled: 0 };
  for (const item of occurrences) {
    const st = occurrenceState(item);
    if (st !== "away") counts[st] += 1;
  }
  const visible = stateFilter
    ? occurrences.filter((item) => occurrenceState(item) === stateFilter)
    : occurrences;
  const toConfirm = occurrences.filter((item) => occurrenceState(item) === "open");
  const listRest = stateFilter ? visible : visible.filter((item) => occurrenceState(item) !== "open");

  const openItem = openKey ? (occurrences.find((item) => item.key === openKey) ?? null) : null;

  // Ohne Zusatzangaben erfassbar: noch kein Eintrag, Kurs hat begonnen, keine Pflicht-Teilnehmerzahl,
  // kein Kursspecial ohne Format.
  const quickConfirmable = toConfirm.filter(
    (item) =>
      !item.session &&
      item.slot.slot_id &&
      item.slot.course_type_id &&
      trainerStudios?.find((st) => st.studio_id === item.slot.studio_id)?.participants_mode !== "required"
  );

  /** Mehrfachauswahl: alle offenen, begonnenen Plan-Kurse auf einmal als gegeben erfassen. */
  async function markAllGiven() {
    setActionError(null);
    try {
      for (const item of quickConfirmable) {
        await logAll.mutateAsync({
          studio_id: item.slot.studio_id,
          course_plan_slot_id: item.slot.slot_id,
          course_type_id: item.slot.course_type_id,
          date: item.isoDate,
          start_time: formatTimeShort(item.slot.start_time),
          end_time: formatTimeShort(item.slot.end_time),
          is_substitution: Boolean(item.incomingAcceptedSubstitution),
          status: "completed",
          notes: null,
        });
      }
    } catch (error) {
      console.error(error);
      setActionError(t.trainer.saveError);
    }
  }

  /** Schnellaktion „Bestätigen“ aus der Liste: als gegeben erfassen, ggf. mit Teilnehmerzahl. */
  async function quickConfirm(item: WeekSlotOccurrence, participants: number | null) {
    setActionError(null);
    try {
      if (item.session?.status === "planned") {
        await updateSessionStatus.mutateAsync({
          sessionId: item.session.id,
          status: "completed",
          participant_count: participants,
        });
      } else {
        await logAll.mutateAsync({
          studio_id: item.slot.studio_id,
          course_plan_slot_id: item.slot.slot_id,
          course_type_id: item.slot.course_type_id,
          date: item.isoDate,
          start_time: formatTimeShort(item.slot.start_time),
          end_time: formatTimeShort(item.slot.end_time),
          is_substitution: Boolean(item.incomingAcceptedSubstitution),
          status: "completed",
          notes: null,
          participant_count: participants,
        });
      }
    } catch (error) {
      console.error(error);
      const code = courseSessionErrorCode(error);
      setActionError(
        code === "participants_required"
          ? t.trainer.participantsRequired
          : code === "course_not_started"
            ? t.trainer.courseNotStarted
            : code === "month_invoiced"
              ? t.platformInvoices.lockErrorTrainer
              : t.trainer.saveError
      );
    }
  }

  /** Teilnehmerzahl eines gegebenen Kurses nachträglich ändern (gesperrt nach Gutschrift). */
  async function editParticipants(item: WeekSlotOccurrence, participants: number | null): Promise<boolean> {
    if (!item.session) return false;
    setActionError(null);
    try {
      await updateParticipants.mutateAsync({ sessionId: item.session.id, count: participants });
      return true;
    } catch (error) {
      console.error(error);
      const code = courseSessionErrorCode(error);
      setActionError(
        code === "course_session_billed"
          ? t.trainer.participantsBilled
          : code === "participants_required"
            ? t.trainer.participantsRequired
            : t.trainer.saveError
      );
      return false;
    }
  }

  /** Schnellaktion „Ausgefallen“ aus der Liste (ohne Notiz; die geht im Detail). */
  async function quickCancel(item: WeekSlotOccurrence) {
    setActionError(null);
    try {
      if (item.session?.status === "planned") {
        await updateSessionStatus.mutateAsync({ sessionId: item.session.id, status: "cancelled" });
      } else {
        await logAll.mutateAsync({
          studio_id: item.slot.studio_id,
          course_plan_slot_id: item.slot.slot_id,
          course_type_id: item.slot.course_type_id,
          date: item.isoDate,
          start_time: formatTimeShort(item.slot.start_time),
          end_time: formatTimeShort(item.slot.end_time),
          is_substitution: Boolean(item.incomingAcceptedSubstitution),
          status: "cancelled",
          notes: null,
        });
      }
    } catch (error) {
      console.error(error);
      setActionError(
        courseSessionErrorCode(error) === "month_invoiced" ? t.platformInvoices.lockErrorTrainer : t.trainer.saveError
      );
    }
  }

  const rowActions: RowActions = {
    onOpen: setOpenKey,
    onSubstitute: setSubDrawerItem,
    onCancel: quickCancel,
    onConfirm: quickConfirm,
    onEditParticipants: editParticipants,
    isBilled: (item) =>
      isSessionBilled(billedMonths, {
        company_id: item.slot.company_id,
        studio_id: item.slot.studio_id,
        isoDate: item.isoDate,
      }),
    participantsMode: (studioId) =>
      trainerStudios?.find((st) => st.studio_id === studioId)?.participants_mode ?? "off",
    busy: logAll.isPending || updateSessionStatus.isPending || updateParticipants.isPending,
  };

  async function handleRemove(sessionId: string) {
    setActionError(null);
    try {
      await deleteSession.mutateAsync(sessionId);
      setOpenKey(null);
    } catch (error) {
      console.error(error);
      setActionError(t.trainer.deleteError);
    }
  }

  async function handleTeamTeachRespond(inviteId: string, accept: boolean) {
    setActionError(null);
    try {
      await respondTeamTeach.mutateAsync({ inviteId, accept });
    } catch (error) {
      console.error(error);
      setActionError(t.trainer.teamTeachRespondError);
    }
  }

  async function handleTeamTeachWithdraw(inviteId: string) {
    setActionError(null);
    try {
      await cancelTeamTeach.mutateAsync(inviteId);
    } catch (error) {
      console.error(error);
      setActionError(t.trainer.teamTeachRespondError);
    }
  }

  async function handleRespond(assignmentId: string, decision: "accepted" | "declined") {
    setActionError(null);
    try {
      await respondSub.mutateAsync({ assignmentId, decision });
    } catch (error) {
      console.error(error);
      setActionError(t.trainer.respondSubstitutionError);
    }
  }

  if (contractsLoading) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  if (!hasActiveContract) {
    return (
      <div className="mx-auto max-w-md py-10">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-8 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
            <FileText className="size-5" />
          </div>
          <h1 className="font-heading text-xl font-extrabold">{t.trainer.noActiveContracts}</h1>
          <p className="text-sm text-muted-foreground">{t.trainer.noActiveContractsHint}</p>
          <Link
            href="/profile?tab=contracts"
            className={cn(buttonVariants({ size: "lg" }), "mt-2 w-full")}
          >
            {t.trainer.goToContracts}
          </Link>
        </div>
      </div>
    );
  }

  const chipClass = (selected: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
      selected
        ? "border-primary/40 bg-accent text-accent-foreground"
        : "border-border bg-card text-foreground/80 hover:border-muted-foreground"
    );

  const loading = slotsLoading || sessionsLoading;
  const groupByWeek = period.unit !== "day" && period.unit !== "week";

  function renderTimeline(items: WeekSlotOccurrence[], heading: string) {
    if (items.length === 0) return null;
    if (!groupByWeek) {
      return (
        <section className="space-y-2">
          <h2 className="font-heading text-sm font-extrabold">{heading}</h2>
          <DayBlocks items={items} todayIso={todayIso} actions={rowActions} />
        </section>
      );
    }
    const weeks = new Map<string, WeekSlotOccurrence[]>();
    for (const item of items) {
      const monday = toLocalISO(mondayOf(new Date(`${item.isoDate}T00:00:00`)));
      weeks.set(monday, [...(weeks.get(monday) ?? []), item]);
    }
    return Array.from(weeks.entries()).map(([monday, list]) => {
      const start = new Date(`${monday}T00:00:00`);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return (
        <section key={monday} className="space-y-2">
          <h2 className="flex flex-wrap items-baseline gap-x-2.5 font-heading text-sm font-extrabold">
            <span>{fillTemplate(t.trainer.weekHeading, { week: isoWeek(start) })}</span>
            <span className="font-sans text-[13px] font-semibold text-muted-foreground tabular-nums">
              {formatShortDayMonth(monday)} – {formatShortDayMonth(toLocalISO(end))} ·{" "}
              {fillTemplate(list.length === 1 ? t.trainer.coursesCountOne : t.trainer.coursesCount, {
                count: list.length,
              })}
            </span>
          </h2>
          <DayBlocks items={list} todayIso={todayIso} actions={rowActions} />
        </section>
      );
    });
  }

  return (
    <div className={cn("mx-auto space-y-5", view === "list" ? "max-w-5xl" : "max-w-6xl")}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.trainer.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t.trainer.timelineHint}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PeriodControl value={period} onChange={setPeriod} />
          <Link
            href="/courses/schedule"
            className={cn(buttonVariants({ variant: "outline", size: "default" }), "gap-1.5")}
          >
            <CalendarRange className="size-4" />
            <span>{t.trainer.navSchedule}</span>
          </Link>
          {/* Trainer:innen haben „Kurs eintragen“ in der Sidebar bzw. Bottom-Bar */}
          {!showTrainerArea && (
            <Link href="/courses/log" className={cn(buttonVariants(), "gap-1.5")}>
              <Plus className="size-4" />
              <span>{t.shell.trainerLogCourse}</span>
            </Link>
          )}
        </div>
      </div>

      {/* Team-Teach-Anfragen: Kolleg:in hat eingetragen, dass wir zusammen gegeben haben */}
      {(teamTeachInvites?.length ?? 0) > 0 && (
        <section
          className="space-y-2.5 rounded-2xl border border-primary/30 bg-primary-50/60 p-4 dark:bg-primary-950/40"
          data-testid="team-teach-invites"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-primary">
            <Users className="size-4 shrink-0" />
            <span>
              {t.trainer.teamTeachInvitesTitle} ({teamTeachInvites?.length})
            </span>
          </div>
          <div className="grid gap-2.5 xl:grid-cols-2">
            {(teamTeachInvites ?? []).map((inv) => (
              <div key={inv.invite_id} className="rounded-xl border border-border bg-card p-3.5 text-foreground">
                <p className="font-heading text-sm font-bold">{inv.course_type_name}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatDateDE(inv.date)}, {formatTimeShort(inv.start_time)} – {formatTimeShort(inv.end_time)} ·{" "}
                  {inv.studio_name}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {fillTemplate(t.trainer.teamTeachInviteText, { name: inv.lead_name })}
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={respondTeamTeach.isPending}
                    onClick={() => handleTeamTeachRespond(inv.invite_id, true)}
                    className="flex-1 gap-1.5"
                  >
                    <Check className="size-3.5" />
                    <span>{t.trainer.teamTeachAccept}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={respondTeamTeach.isPending}
                    onClick={() => handleTeamTeachRespond(inv.invite_id, false)}
                    className="gap-1.5"
                  >
                    <X className="size-3.5" />
                    <span>{t.trainer.teamTeachDecline}</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Offene Vertretungen in Studios, für die ich freigegeben bin: wer zuerst übernimmt */}
      <OpenSubstitutionsPanel onError={setActionError} />

      {/* Eingehende offene Vertretungsanfragen (immer pending bis zur Annahme) */}
      {incomingPendingRequests.length > 0 && (
        <section className="space-y-2.5 rounded-2xl border border-warning/35 bg-warning-bg p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-warning">
            <Repeat className="size-4 shrink-0" />
            <span>
              {t.trainer.incomingRequestsTitle} ({incomingPendingRequests.length})
            </span>
          </div>
          <div className="grid gap-2.5 xl:grid-cols-2">
            {incomingPendingRequests.map((req) => (
              <div key={req.id} className="rounded-xl border border-border bg-card p-3.5 text-foreground">
                <div className="space-y-1">
                  <p className="font-heading text-sm font-bold">{req.course_type_name}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {formatDateDE(req.date)}, {formatTimeShort(req.start_time)} –{" "}
                    {formatTimeShort(req.end_time)}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted/70 px-2 py-0.5 text-foreground">
                      <Building2 className="size-3 shrink-0" />
                      <span>{req.company_name}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <MapPin className="size-3 shrink-0" />
                      <span>{req.studio_name}</span>
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t.trainer.incomingRequestFor}{" "}
                    <strong className="font-semibold text-foreground">{req.original_trainer_name}</strong>
                  </p>
                  {req.notes && (
                    <p className="rounded-md bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                      {req.notes}
                    </p>
                  )}
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={respondSub.isPending}
                    onClick={() => handleRespond(req.id, "accepted")}
                    className="flex-1 gap-1.5"
                  >
                    <Check className="size-3.5" />
                    <span>{t.trainer.acceptSubstitution}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={respondSub.isPending}
                    onClick={() => handleRespond(req.id, "declined")}
                    className="gap-1.5"
                  >
                    <X className="size-3.5" />
                    <span>{t.trainer.declineSubstitution}</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Status-Pills mit Anzahl, darunter Firma/Studio als Filter-Chips; rechts Liste | Kalender */}
      <div className="flex flex-wrap items-start justify-between gap-2.5" data-testid="my-courses-toolbar">
        <div className="flex flex-col gap-2">
        <div role="group" aria-label={t.trainer.filterState} className="flex flex-wrap gap-1.5" data-testid="my-courses-state-pills">
          {(
            [
              { key: null, label: t.trainer.filterAll, count: occurrences.length },
              { key: "open", label: t.trainer.statOpen, count: counts.open },
              { key: "planned", label: t.trainer.statusPlanned, count: counts.planned },
              { key: "done", label: t.trainer.statusCompleted, count: counts.done },
              { key: "cancelled", label: t.trainer.statusCancelled, count: counts.cancelled },
            ] as const
          ).map((p) => (
            <button
              key={p.key ?? "all"}
              type="button"
              aria-pressed={stateFilter === p.key}
              onClick={() => setStateFilter(p.key)}
              className={cn(chipClass(stateFilter === p.key), "inline-flex items-center gap-1.5")}
            >
              <span>{p.label}</span>
              <span
                className={cn(
                  "tabular-nums",
                  stateFilter === p.key ? "text-accent-foreground/70" : "text-muted-foreground"
                )}
              >
                {loading ? "–" : p.count}
              </span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
          {companies.length > 1 && (
            <div role="group" aria-label={t.trainer.filterCompany} className="flex flex-wrap gap-1.5">
              {[["all", t.trainer.filterAll] as const, ...companies].map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={companyFilter === id}
                  onClick={() => {
                    setCompanyFilter(id);
                    setStudioFilter("all");
                  }}
                  className={chipClass(companyFilter === id)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {studios.length > 1 && (
            <div role="group" aria-label={t.trainer.filterStudio} className="flex flex-wrap items-center gap-1.5">
              <MapPin className="ml-1 size-3.5 text-muted-foreground" aria-hidden="true" />
              {[{ id: "all", name: t.trainer.filterAll }, ...studios].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={studioFilter === st.id}
                  onClick={() => setStudioFilter(st.id)}
                  className={chipClass(studioFilter === st.id)}
                >
                  {st.name}
                </button>
              ))}
            </div>
          )}
        </div>
        </div>
        <div role="tablist" aria-label={t.trainer.viewLabel} className="inline-flex rounded-[9px] border border-border bg-card p-0.5">
          {(
            [
              { key: "list", label: t.trainer.viewList, Icon: List },
              { key: "calendar", label: t.trainer.viewWeek, Icon: CalendarDays },
            ] as const
          ).map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1.5 text-[13.5px] font-semibold",
                view === key ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl bg-destructive-bg px-4 py-3 text-sm text-destructive">{actionError}</div>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      ) : view === "calendar" ? (
        <TrainerCalendar days={weekDays} items={visible} onOpen={setOpenKey} />
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <div className="flex size-11 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
            <CalendarCheck className="size-5" />
          </div>
          <div className="space-y-1">
            <p className="font-heading text-base font-bold">
              {stateFilter ? t.trainer.emptyFilter : t.trainer.emptyPeriod}
            </p>
            <p className="max-w-sm text-sm text-muted-foreground">{t.trainer.emptyWeekHint}</p>
          </div>
          <Link href="/courses/log" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-1 gap-1.5")}>
            <Plus className="size-4" />
            <span>{t.trainer.logCourse}</span>
          </Link>
        </div>
      ) : (
        <div className="space-y-6" data-testid="my-courses-list">
          {!stateFilter && toConfirm.length > 0 && (
            <section className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="flex flex-wrap items-baseline gap-x-2.5 font-heading text-sm font-extrabold text-warning">
                  <span>{t.trainer.sectionToConfirm}</span>
                  <span className="font-sans text-[13px] font-semibold text-muted-foreground">
                    {t.trainer.sectionToConfirmHint}
                  </span>
                </h2>
                {quickConfirmable.length > 1 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={logAll.isPending}
                    onClick={markAllGiven}
                    className="gap-1.5 border-success/30 bg-success-bg text-success hover:bg-success-bg/80 hover:text-success"
                  >
                    <Check className="size-3.5" />
                    {fillTemplate(t.bulk.markGiven, { count: quickConfirmable.length })}
                  </Button>
                )}
              </div>
              <DayBlocks items={toConfirm} todayIso={todayIso} actions={rowActions} />
            </section>
          )}
          {renderTimeline(
            listRest,
            stateFilter ? stateLabel[stateFilter] : t.trainer.allCoursesInPeriod
          )}
        </div>
      )}

      <Drawer
        open={Boolean(openItem)}
        onClose={() => setOpenKey(null)}
        title={openItem ? slotName(openItem.slot) || t.trainer.adHocBadge : ""}
        description={
          openItem
            ? `${formatDateDE(openItem.isoDate)}, ${formatTimeShort(openItem.slot.start_time)} – ${formatTimeShort(openItem.slot.end_time)}`
            : undefined
        }
      >
        {openItem && (
          <div className="space-y-4" data-testid="course-detail">
            <PlannedCourseCard
              item={openItem}
              studio={trainerStudios?.find((st) => st.studio_id === openItem.slot.studio_id)}
              currentUserId={actingUserId}
              onLogged={setActionError}
              onRequestSubstitute={(item) => {
                setOpenKey(null);
                setSubDrawerItem(item);
              }}
            />
            {openItem.session?.team_teach_status === "pending" && openItem.session.team_teach_invite_id && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={cancelTeamTeach.isPending}
                onClick={() => handleTeamTeachWithdraw(openItem.session!.team_teach_invite_id!)}
              >
                {t.trainer.teamTeachWithdraw}
              </Button>
            )}
            {openItem.session?.logged_by_name && (
              <p className="text-xs text-muted-foreground">
                {fillTemplate(t.resolveOverdue.loggedBy, { name: openItem.session.logged_by_name })}
              </p>
            )}
            {openItem.session && !openItem.session.locked_at && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={deleteSession.isPending}
                onClick={() => handleRemove(openItem.session!.id)}
                className="gap-1.5 text-muted-foreground hover:bg-destructive-bg hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
                <span>{t.trainer.removeEntry}</span>
              </Button>
            )}
          </div>
        )}
      </Drawer>

      <SubstitutionRequestDrawer
        item={subDrawerItem}
        currentUserId={actingUserId ?? ""}
        onClose={() => setSubDrawerItem(null)}
      />
    </div>
  );
}

/** Kalender „Meine Kurse“: Woche als Spalten, Monat/Quartal/Jahr als Monatsraster. */
function TrainerCalendar({
  days,
  items,
  onOpen,
}: {
  days: { weekday: number; isoDate: string; isToday: boolean }[];
  items: WeekSlotOccurrence[];
  onOpen: (key: string) => void;
}) {
  const compact = days.length > 7;
  const lead = compact ? days[0].weekday - 1 : 0;
  return (
    <div className="overflow-x-auto pb-1" data-testid="trainer-week-grid">
      {compact && (
        <div className="mb-1.5 grid min-w-[640px] grid-cols-7 gap-1.5 px-1 text-xs font-bold tracking-wide text-muted-foreground uppercase">
          {[1, 2, 3, 4, 5, 6, 7].map((wd) => (
            <span key={wd}>{t.plans.weekdaysShort[wd as keyof typeof t.plans.weekdaysShort]}</span>
          ))}
        </div>
      )}
      <div className={cn("grid grid-cols-7", compact ? "min-w-[640px] gap-1.5" : "min-w-[910px] gap-2.5")}>
        {Array.from({ length: lead }, (_, i) => (
          <div key={`lead-${i}`} />
        ))}
        {days.map((day) => {
          const list = items.filter((item) => item.isoDate === day.isoDate);
          return (
            <div
              key={day.isoDate}
              className={cn(
                "flex flex-col rounded-xl border border-border bg-card",
                compact ? "min-h-24 gap-1 p-1.5" : "min-h-40",
                day.isToday && "border-primary ring-1 ring-primary ring-inset"
              )}
            >
              {compact ? (
                <span className="px-0.5 text-xs font-bold tabular-nums">{Number(day.isoDate.slice(8))}</span>
              ) : (
                <div className="flex items-baseline justify-between border-b border-border/60 px-3 py-2">
                  <b className="font-heading text-sm">
                    {t.plans.weekdaysShort[day.weekday as keyof typeof t.plans.weekdaysShort]}{" "}
                    {formatShortDayMonth(day.isoDate)}
                  </b>
                  <span className="text-xs text-muted-foreground">{list.length || ""}</span>
                </div>
              )}
              {list.map((item) => {
                const accent = getCourseTypeAccent(item.slot.course_type_id ?? item.session?.id ?? "special");
                const state = occurrenceState(item);
                const adhocPlanned = item.session && !item.session.course_plan_slot_id && state === "planned";
                if (compact) {
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onOpen(item.key)}
                      title={`${formatTimeShort(item.slot.start_time)} ${slotName(item.slot)} · ${stateLabel[state]}`}
                      className={cn(
                        "flex min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-left text-xs leading-tight hover:bg-muted",
                        state === "open" ? "bg-warning-bg" : "bg-muted/60"
                      )}
                    >
                      <span className={cn("size-1.5 shrink-0 rounded-full", accent.dot)} aria-hidden="true" />
                      <b className="tabular-nums">{formatTimeShort(item.slot.start_time)}</b>
                      <span
                        className={cn(
                          "truncate",
                          state === "cancelled" && "text-muted-foreground line-through"
                        )}
                      >
                        {slotName(item.slot) || t.trainer.adHocBadge}
                      </span>
                    </button>
                  );
                }
                const tn = item.session?.participant_count;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onOpen(item.key)}
                    className={cn(
                      "mx-2 mt-2 rounded-lg border-l-[3px] px-2.5 py-2 text-left transition-colors hover:bg-muted",
                      adhocPlanned ? "border border-dashed border-border bg-transparent" : "bg-background",
                      accent.border
                    )}
                  >
                    <div className="font-heading text-sm font-bold tabular-nums">
                      {formatTimeShort(item.slot.start_time)}–{formatTimeShort(item.slot.end_time)}
                    </div>
                    <div
                      className={cn(
                        "text-sm leading-tight font-semibold",
                        state === "cancelled" && "line-through decoration-muted-foreground"
                      )}
                    >
                      {slotName(item.slot) || t.trainer.adHocBadge}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {[
                        item.slot.studio_name,
                        item.session && !item.session.course_plan_slot_id ? t.trainer.adHocBadge : null,
                        item.incomingAcceptedSubstitution || item.session?.is_substitution
                          ? t.trainer.substitutionBadge
                          : null,
                        tn != null ? fillTemplate(t.trainer.participantsShort, { count: tn }) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    <StatePill state={state} className="mt-1 text-[11px]" />
                  </button>
                );
              })}
              {!compact && <div className="pb-2" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Offene Vertretungen anderer: „Übernehmen“, wer zuerst klickt, bekommt den Kurs. */
function OpenSubstitutionsPanel({ onError }: { onError: (message: string | null) => void }) {
  const { data: open } = useOpenSubstitutions();
  const take = useTakeOpenSubstitution();
  if (!open || open.length === 0) return null;

  async function handleTake(id: string) {
    onError(null);
    try {
      await take.mutateAsync(id);
    } catch (error) {
      console.error(error);
      onError(
        substitutionErrorCode(error).includes("already_taken") ? t.openSubs.errorTaken : t.trainer.saveError
      );
    }
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="open-substitutions">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
        <h2 className="font-heading text-base font-bold">{t.openSubs.panelTitle}</h2>
        <span className="rounded-md bg-link-500/12 px-2 text-[12.5px] font-bold text-link-600 dark:text-link-400">
          {open.length}
        </span>
      </div>
      <ul className="divide-y divide-border/60">
        {open.map((o) => (
          <li key={o.id} className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5">
            <div>
              <div className="font-heading text-base font-extrabold tabular-nums">{formatTimeShort(o.start_time)}</div>
              <div className="text-xs text-muted-foreground">{formatShortDayMonth(o.date)}</div>
            </div>
            <div className="min-w-0">
              <p className="font-bold">
                {o.course_type_name} · {o.studio_name}
              </p>
              <p className="text-[13px] text-muted-foreground">
                {fillTemplate(t.openSubs.from, { name: o.original_trainer_name, company: o.company_name })}
                {o.notes ? ` · ${o.notes}` : ""}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={take.isPending}
              onClick={() => handleTake(o.id)}
              className="gap-1.5"
            >
              <Check className="size-3.5" />
              {t.openSubs.take}
            </Button>
          </li>
        ))}
      </ul>
      <p className="px-4 pt-1 pb-3 text-[13px] text-muted-foreground">{t.openSubs.panelHint}</p>
    </section>
  );
}
