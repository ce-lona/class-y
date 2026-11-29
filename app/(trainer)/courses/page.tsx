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
import { useAuthStore } from "@/store/authStore";
import { useMyContracts } from "@/hooks/useContracts";
import {
  useCancelTeamTeach,
  useDeleteCourseSession,
  useInviteTeamTeach,
  useLogCourseSession,
  useMyCourseSessions,
  useMyTeamTeachInvites,
  useRespondTeamTeach,
  useTrainerStudios,
  useTrainerStudioSlots,
  useUpdateCourseSessionStatus,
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
  toLocalISO,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { CourseTypeIcon } from "@/components/course-type-icon";
import { NoSearchResults, SearchInput, matchesSearch } from "@/components/list-toolbar";
import { PeriodControl } from "@/components/period-control";
import { DEFAULT_PERIOD, getDaysInRange, periodLabel, type Period } from "@/lib/period";
import { useWorkspace } from "@/hooks/useWorkspace";
import { t } from "@/i18n/de";

type CoursesTab = "upcoming" | "logged";


interface WeekSlotOccurrence {
  key: string;
  slot: TrainerStudioSlot;
  isoDate: string;
  isToday: boolean;
  session: MyCourseSession | null;
  outgoingSubstitution: MySubstitution | null;
  incomingAcceptedSubstitution: MySubstitution | null;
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
          ? "border-primary bg-primary text-primary-foreground"
          : cn("border-border border-l-4 bg-card", accent.border)
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {highlighted && (
            <p className="mb-1 text-xs font-semibold text-primary-foreground/80">
              {t.trainer.nextCourseToday}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {item.slot.is_special ? (
              <Sparkles className={cn("size-4", highlighted ? "text-primary-foreground" : "text-primary")} />
            ) : (
              <CourseTypeIcon
                courseTypeId={item.slot.course_type_id ?? "special"}
                name={item.slot.course_type_name ?? ""}
                inverted={highlighted}
              />
            )}
            <h2
              className={cn(
                "font-heading text-base font-bold",
                highlighted ? "text-primary-foreground" : "text-foreground"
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
                    ? "bg-white/20 text-primary-foreground"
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
              highlighted ? "text-primary-foreground/85" : "text-muted-foreground"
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
                  ? "bg-white/15 text-primary-foreground"
                  : "bg-muted/70 text-foreground"
              )}
            >
              <Building2 className="size-3 shrink-0" />
              <span>{item.slot.company_name}</span>
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1",
                highlighted ? "text-primary-foreground/85" : "text-muted-foreground"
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
                    "h-11 flex-1 gap-2",
                    highlighted && "bg-white text-primary-800 hover:bg-white/90"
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
                      "border-white/30 bg-white/15 text-primary-foreground hover:bg-white/25"
                  )}
                >
                  <Repeat
                    className={cn(
                      "size-4",
                      highlighted ? "text-primary-foreground" : "text-link-600 dark:text-link-400"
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
                    "border-white/30 bg-white/10 text-primary-foreground hover:bg-white/20"
                )}
              >
                <XCircle
                  className={cn(
                    "size-4",
                    highlighted ? "text-primary-foreground" : "text-muted-foreground"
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

export default function TrainerCoursesPage() {
  const session = useAuthStore((s) => s.session);
  const { showTrainerArea } = useWorkspace();
  const { data: myContracts, isLoading: contractsLoading } = useMyContracts();
  const { data: studioSlots, isLoading: slotsLoading } = useTrainerStudioSlots();
  const { data: mySessions, isLoading: sessionsLoading } = useMyCourseSessions();
  const { data: mySubstitutions } = useMySubstitutions();
  const { data: trainerStudios } = useTrainerStudios();
  const { data: teamTeachInvites } = useMyTeamTeachInvites();
  const deleteSession = useDeleteCourseSession();
  const logAll = useLogCourseSession();
  const respondSub = useRespondSubstitution();
  const respondTeamTeach = useRespondTeamTeach();
  const cancelTeamTeach = useCancelTeamTeach();

  const [tab, setTab] = useState<CoursesTab>("upcoming");
  const [companyFilter, setCompanyFilter] = useState<string>("all");
  const [studioFilter, setStudioFilter] = useState<string>("all");
  const [loggedSearch, setLoggedSearch] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [subDrawerItem, setSubDrawerItem] = useState<WeekSlotOccurrence | null>(null);
  // Zeitraum-Steuerung: Woche/Monat/Quartal/Jahr, unbegrenzt zurück und vor.
  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD);
  const [view, setView] = useState<"list" | "week">("list");

  const hasActiveContract = (myContracts ?? []).some((c) => c.status === "active");
  const weekDays = getDaysInRange(period);
  const weekStart = weekDays[0].isoDate;
  const weekEnd = weekDays[weekDays.length - 1].isoDate;
  const weekLabel = periodLabel(period);
  const isCurrentWeek = period.unit === "week" && period.offset === 0;
  const isFuturePeriod = weekStart > toLocalISO(new Date());

  const incomingPendingRequests = (mySubstitutions ?? []).filter(
    (s) => s.direction === "incoming" && s.status === "pending"
  );

  // Eigene Slots, auch als zweite Trainer:in (Team Teach im Plan).
  const ownSlots = (studioSlots ?? []).filter(
    (sl) =>
      sl.scheduled_trainer_id === session?.user.id ||
      (!!session?.user.id && sl.team_teach_trainer_id === session.user.id)
  );

  // Filter-Optionen aus eigenen Slots, Vertretungen & erfassten Kursen sammeln
  const companyMap = new Map<string, string>();
  const studioEntries: { id: string; name: string; companyId: string }[] = [];
  const seenStudios = new Set<string>();

  for (const sl of ownSlots) {
    companyMap.set(sl.company_id, sl.company_name);
    if (!seenStudios.has(sl.studio_id)) {
      seenStudios.add(sl.studio_id);
      studioEntries.push({ id: sl.studio_id, name: sl.studio_name, companyId: sl.company_id });
    }
  }
  for (const sub of mySubstitutions ?? []) {
    companyMap.set(sub.company_id, sub.company_name);
    if (!seenStudios.has(sub.studio_id)) {
      seenStudios.add(sub.studio_id);
      studioEntries.push({ id: sub.studio_id, name: sub.studio_name, companyId: sub.company_id });
    }
  }
  for (const ms of mySessions ?? []) {
    companyMap.set(ms.company_id, ms.company_name);
    if (!seenStudios.has(ms.studio_id)) {
      seenStudios.add(ms.studio_id);
      studioEntries.push({ id: ms.studio_id, name: ms.studio_name, companyId: ms.company_id });
    }
  }

  const companies = Array.from(companyMap.entries()).sort((a, b) => a[1].localeCompare(b[1], "de"));
  const studios = studioEntries
    .filter((st) => companyFilter === "all" || st.companyId === companyFilter)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  const showFilterBar = studios.length > 1;

  // Für jeden Tag der aktuellen Woche die geplanten eigenen Slots + angenommene Vertretungen sammeln
  const weekOccurrences: WeekSlotOccurrence[] = [];
  const addedKeys = new Set<string>();

  for (const day of weekDays) {
    const daySlots = ownSlots.filter(
      (sl) =>
        sl.weekday === day.weekday &&
        sl.plan_valid_from <= day.isoDate &&
        (companyFilter === "all" || sl.company_id === companyFilter) &&
        (studioFilter === "all" || sl.studio_id === studioFilter)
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

      weekOccurrences.push({
        key,
        slot,
        isoDate: day.isoDate,
        isToday: day.isToday,
        session: existing,
        outgoingSubstitution: outgoing,
        incomingAcceptedSubstitution: null,
      });
    }
  }

  // Angenommene eingehende Vertretungen dieser Woche mit in die Wochenliste aufnehmen
  const incomingAcceptedThisWeek = (mySubstitutions ?? []).filter(
    (sub) =>
      sub.direction === "incoming" &&
      sub.status === "accepted" &&
      sub.date >= weekStart &&
      sub.date <= weekEnd &&
      (companyFilter === "all" || sub.company_id === companyFilter) &&
      (studioFilter === "all" || sub.studio_id === studioFilter)
  );

  for (const sub of incomingAcceptedThisWeek) {
    const key = `${sub.course_plan_slot_id}-${sub.date}`;
    if (addedKeys.has(key)) continue;
    addedKeys.add(key);
    const existing =
      (mySessions ?? []).find(
        (s) => s.course_plan_slot_id === sub.course_plan_slot_id && s.date === sub.date
      ) ?? null;
    const isToday = weekDays.some((d) => d.isoDate === sub.date && d.isToday);

    weekOccurrences.push({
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
      isToday,
      session: existing,
      outgoingSubstitution: null,
      incomingAcceptedSubstitution: sub,
    });
  }

  // Erfasste Kurse ohne eigenen Plan-Termin (Ad-hoc, spontane Vertretung, Slot eines
  // archivierten Plans) gehören genauso in den Zeitraum, sonst „verschwinden“ sie nach dem Eintragen.
  const coveredSessionIds = new Set(
    weekOccurrences.map((item) => item.session?.id).filter((id): id is string => Boolean(id))
  );
  for (const s of mySessions ?? []) {
    if (coveredSessionIds.has(s.id)) continue;
    if (s.date < weekStart || s.date > weekEnd) continue;
    if (companyFilter !== "all" && s.company_id !== companyFilter) continue;
    if (studioFilter !== "all" && s.studio_id !== studioFilter) continue;
    const day = weekDays.find((d) => d.isoDate === s.date);
    if (!day) continue;
    weekOccurrences.push({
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

  const todayIso = toLocalISO(new Date());

  function isOpenItem(item: WeekSlotOccurrence): boolean {
    const outStatus = item.outgoingSubstitution?.status;
    return (
      (!item.session || item.session.status === "planned") &&
      outStatus !== "accepted" &&
      outStatus !== "pending"
    );
  }

  const chronological = (a: WeekSlotOccurrence, b: WeekSlotOccurrence) => {
    const dateCmp = a.isoDate.localeCompare(b.isoDate);
    if (dateCmp !== 0) return dateCmp;
    return formatTimeShort(a.slot.start_time).localeCompare(formatTimeShort(b.slot.start_time));
  };

  // Noch nicht bestätigte Kurse (vergangen oder heute) stehen oben zum Prüfen.
  const toConfirm = weekOccurrences
    .filter((item) => isOpenItem(item) && item.isoDate <= todayIso)
    .sort(chronological);
  const upcoming = weekOccurrences
    .filter((item) => item.isoDate > todayIso && (!item.session || item.session.status === "planned"))
    .sort(chronological);
  const done = weekOccurrences
    .filter(
      (item) =>
        !toConfirm.includes(item) && !upcoming.includes(item)
    )
    .sort(chronological);

  const filteredSessions = (mySessions ?? []).filter((s) => {
    if (companyFilter !== "all" && s.company_id !== companyFilter) return false;
    if (studioFilter !== "all" && s.studio_id !== studioFilter) return false;
    return matchesSearch(loggedSearch, s.course_type_name, s.studio_name, s.company_name, s.notes);
  });

  const highlightedKey =
    toConfirm.find((item) => item.isToday)?.key ?? null;

  // Ohne Zusatzangaben erfassbar: kein Pflichtfeld Teilnehmerzahl und kein Kursspecial ohne Format.
  const quickConfirmable = toConfirm.filter(
    (item) =>
      item.slot.course_type_id &&
      trainerStudios?.find((st) => st.studio_id === item.slot.studio_id)?.participants_mode !== "required"
  );

  /** Mehrfachauswahl: alle offenen, vergangenen Kurse auf einmal als gegeben erfassen. */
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

  async function handleUndo(sessionId: string) {
    setActionError(null);
    try {
      await deleteSession.mutateAsync(sessionId);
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
      "rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
      selected
        ? "bg-primary text-primary-foreground"
        : "border border-border bg-background text-muted-foreground hover:text-foreground"
    );

  const filterPanel = showFilterBar ? (
    <div className="space-y-3 rounded-xl border border-border bg-card p-3.5 lg:p-4">
      <p className="hidden text-xs font-bold tracking-wide text-muted-foreground uppercase lg:block">
        {t.trainer.filtersTitle}
      </p>
      {studios.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1 text-xs font-bold text-muted-foreground lg:w-full">
            <MapPin className="size-3.5" />
            <span>{t.trainer.filterStudio}:</span>
          </span>
          <button
            type="button"
            onClick={() => setStudioFilter("all")}
            className={chipClass(studioFilter === "all")}
          >
            {t.trainer.filterAll}
          </button>
          {studios.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStudioFilter(st.id)}
              className={chipClass(studioFilter === st.id)}
            >
              {st.name}
            </button>
          ))}
        </div>
      )}
    </div>
  ) : null;

  const stats = [
    { label: t.trainer.statOpen, value: toConfirm.length, tone: "text-warning" },
    { label: t.trainer.statUpcoming, value: upcoming.length, tone: "text-primary" },
    { label: t.trainer.statDone, value: done.length, tone: "text-success" },
  ];

  const statsPanel = (
    <div className="rounded-xl border border-border bg-card p-3.5 lg:p-4">
      <p className="mb-2.5 text-xs font-bold tracking-wide text-muted-foreground uppercase">
        {t.trainer.weekOverview}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-lg bg-background/60 px-2.5 py-2">
            <div className={cn("font-heading text-2xl font-extrabold tabular-nums", stat.tone)}>
              {stat.value}
            </div>
            <div className="text-[11px] font-semibold text-muted-foreground">{stat.label}</div>
          </div>
        ))}
      </div>
    </div>
  );

  function renderSection(
    title: string,
    items: WeekSlotOccurrence[],
    options: { hint?: string; tone?: "warning" | "default"; action?: React.ReactNode } = {}
  ) {
    if (items.length === 0) return null;
    return (
      <section className="space-y-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2
            className={cn(
              "flex items-center gap-2 text-xs font-bold tracking-wide uppercase",
              options.tone === "warning" ? "text-warning" : "text-muted-foreground"
            )}
          >
            <span>{title}</span>
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[11px] leading-none",
                options.tone === "warning" ? "bg-warning-bg" : "bg-muted text-foreground"
              )}
            >
              {items.length}
            </span>
          </h2>
          {options.action}
        </div>
        {options.hint && <p className="-mt-1 text-xs text-muted-foreground">{options.hint}</p>}
        <div className="grid gap-3 xl:grid-cols-2">
          {items.map((item) => {
            const highlighted = item.key === highlightedKey;
            return (
              <div key={item.key} className={cn(highlighted && "xl:col-span-2")}>
                <PlannedCourseCard
                  item={item}
                  studio={trainerStudios?.find((st) => st.studio_id === item.slot.studio_id)}
                  currentUserId={session?.user.id}
                  highlighted={highlighted}
                  onLogged={setActionError}
                  onRequestSubstitute={setSubDrawerItem}
                />
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">
            {t.trainer.title}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t.trainer.periodHint}</p>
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

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        {/* Seitenleiste: auf Desktop rechts und mitlaufend, mobil oberhalb der Liste */}
        <aside className="space-y-3 lg:sticky lg:top-24 lg:order-2">
          {statsPanel}
          {filterPanel}
        </aside>

        <div className="min-w-0 space-y-5 lg:order-1">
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
                  <div
                    key={req.id}
                    className="rounded-xl border border-border bg-card p-3.5 text-foreground"
                  >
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
                        <strong className="font-semibold text-foreground">
                          {req.original_trainer_name}
                        </strong>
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

          <div
            role="tablist"
            className="grid grid-cols-2 rounded-xl border border-border bg-muted/60 p-1 lg:inline-grid lg:w-auto lg:min-w-80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "upcoming"}
              onClick={() => setTab("upcoming")}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors",
                tab === "upcoming"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span>{isCurrentWeek ? t.trainer.tabUpcoming : weekLabel}</span>
              {toConfirm.length > 0 ? (
                <span className="rounded-full bg-warning-bg px-1.5 py-0.5 text-[11px] leading-none font-bold text-warning">
                  {toConfirm.length}
                </span>
              ) : weekOccurrences.length > 0 ? (
                <span className="rounded-full bg-primary-100 px-1.5 py-0.5 text-[11px] leading-none font-bold text-primary-700 dark:bg-primary-900/60 dark:text-primary-200">
                  {weekOccurrences.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === "logged"}
              onClick={() => setTab("logged")}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors",
                tab === "logged"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span>{t.trainer.tabLogged}</span>
              {(mySessions?.length ?? 0) > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] leading-none font-bold text-foreground">
                  {mySessions?.length}
                </span>
              )}
            </button>
          </div>

          {/* Company als Filter-Chips, Umschalter Liste | Woche */}
          <div className="flex flex-wrap items-center justify-between gap-2.5" data-testid="my-courses-toolbar">
            <div role="group" aria-label={t.trainer.filterCompany} className="flex flex-wrap gap-1.5">
              {companies.length > 1 &&
                [["all", t.trainer.filterAll] as const, ...companies].map(([id, name]) => {
                  const selected = companyFilter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setCompanyFilter(id);
                        setStudioFilter("all");
                      }}
                      className={cn(
                        "rounded-full border px-3 py-1 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
                        selected
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-card text-foreground/80 hover:border-muted-foreground"
                      )}
                    >
                      {name}
                    </button>
                  );
                })}
            </div>
            {tab === "upcoming" && (
              <div role="tablist" aria-label={t.trainer.viewLabel} className="inline-flex rounded-[9px] border border-border bg-card p-0.5">
                {(
                  [
                    { key: "list", label: t.trainer.viewList, Icon: List },
                    { key: "week", label: t.trainer.viewWeek, Icon: CalendarDays },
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
            )}
          </div>

          {actionError && (
            <div className="rounded-xl bg-destructive-bg px-4 py-3 text-sm text-destructive">
              {actionError}
            </div>
          )}

          {tab === "upcoming" && view === "week" && !slotsLoading && !sessionsLoading ? (
            <TrainerWeekGrid days={weekDays} items={weekOccurrences} todayIso={todayIso} />
          ) : tab === "upcoming" ? (
            slotsLoading || sessionsLoading ? (
              <p className="text-sm text-muted-foreground">{t.common.loading}</p>
            ) : weekOccurrences.length > 0 ? (
              <div className="space-y-6">
                {isFuturePeriod && (
                  <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                    {t.trainer.futureWeekHint}
                  </p>
                )}
                {!isFuturePeriod && toConfirm.length === 0 && (
                  <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-bg px-4 py-3 text-sm font-medium text-success">
                    <Check className="size-4 shrink-0" />
                    <span>{t.trainer.allConfirmed}</span>
                  </div>
                )}
                {renderSection(t.trainer.sectionToConfirm, toConfirm, {
                  action:
                    quickConfirmable.length > 1 ? (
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
                    ) : undefined,
                  hint: t.trainer.sectionToConfirmHint,
                  tone: "warning",
                })}
                {renderSection(t.trainer.sectionUpcoming, upcoming)}
                {renderSection(t.trainer.sectionDone, done)}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-8 text-center">
                <div className="flex size-11 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
                  <CalendarCheck className="size-5" />
                </div>
                <div className="space-y-1">
                  <p className="font-heading text-base font-bold">
                    {isCurrentWeek ? t.trainer.emptyWeek : t.trainer.emptyFutureWeek}
                  </p>
                  <p className="max-w-sm text-sm text-muted-foreground">
                    {t.trainer.emptyWeekHint}
                  </p>
                </div>
                <Link
                  href="/courses/log"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "mt-1 gap-1.5"
                  )}
                >
                  <Plus className="size-4" />
                  <span>{t.trainer.logCourse}</span>
                </Link>
              </div>
            )
          ) : sessionsLoading ? (
            <p className="text-sm text-muted-foreground">{t.common.loading}</p>
          ) : (mySessions?.length ?? 0) === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-card p-8 text-center">
              <CalendarCheck className="size-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">{t.trainer.emptyLogged}</p>
            </div>
          ) : (
            <div className="space-y-3">
              <SearchInput
                value={loggedSearch}
                onChange={setLoggedSearch}
                placeholder={t.trainer.searchLogged}
                className="sm:w-80"
              />
              {filteredSessions.length === 0 ? (
                <div className="rounded-2xl border border-border bg-card">
                  <NoSearchResults
                    onReset={() => {
                      setLoggedSearch("");
                      setCompanyFilter("all");
                      setStudioFilter("all");
                    }}
                  />
                </div>
              ) : (
                <ul className="grid gap-3 xl:grid-cols-2">
                  {filteredSessions.map((s) => {
                    const accent = getCourseTypeAccent(s.course_type_id ?? s.id);
                    return (
                      <li
                        key={s.id}
                        className={cn(
                          "rounded-2xl border border-border border-l-4 bg-card p-4 shadow-xs",
                          accent.border
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <CourseTypeIcon
                                courseTypeId={s.course_type_id ?? s.id}
                                name={s.course_type_name}
                              />
                              <span className="font-heading text-base font-bold">
                                {s.course_type_name || t.trainer.adHocBadge}
                              </span>
                              <SessionStatusBadge status={s.status} />
                              {s.is_substitution && (
                                <Badge className="bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-200">
                                  {s.scheduled_trainer_name
                                    ? `${t.trainer.substitutionFor} ${s.scheduled_trainer_name}`
                                    : t.trainer.substitutionBadge}
                                </Badge>
                              )}
                              {!s.course_plan_slot_id && (
                                <Badge variant="outline">{t.trainer.adHocBadge}</Badge>
                              )}
                              {s.participant_count != null && (
                                <Badge variant="outline" className="gap-1 tabular-nums">
                                  <Users className="size-3" />
                                  {fillTemplate(t.trainer.participantsShort, { count: s.participant_count })}
                                </Badge>
                              )}
                            </div>

                            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground">
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Clock className="size-3.5" />
                                <span>
                                  {formatDateDE(s.date)}, {formatTimeShort(s.start_time)} –{" "}
                                  {formatTimeShort(s.end_time)}
                                </span>
                              </span>
                            </p>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                              <span className="inline-flex items-center gap-1 rounded-md bg-muted/70 px-2 py-0.5 text-foreground">
                                <Building2 className="size-3 shrink-0" />
                                <span>{s.company_name}</span>
                              </span>
                              <span className="inline-flex items-center gap-1 text-muted-foreground">
                                <MapPin className="size-3 shrink-0" />
                                <span>{s.studio_name}</span>
                              </span>
                            </div>
                          </div>

                          {!s.locked_at && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={deleteSession.isPending}
                              onClick={() => handleUndo(s.id)}
                              className="gap-1 text-muted-foreground hover:bg-destructive-bg hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                              <span>{t.trainer.undo}</span>
                            </Button>
                          )}
                        </div>

                        {(s.team_teach_partner_name || s.team_teach_lead_name) && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-medium text-primary">
                            <Users className="size-3.5 shrink-0" />
                            <span>
                              {s.team_teach_lead_name
                                ? fillTemplate(t.trainer.teamTeachLead, { name: s.team_teach_lead_name })
                                : fillTemplate(
                                    s.team_teach_status === "accepted"
                                      ? t.trainer.teamTeachWith
                                      : s.team_teach_status === "declined"
                                        ? t.trainer.teamTeachWithDeclined
                                        : t.trainer.teamTeachWithPending,
                                    { name: s.team_teach_partner_name ?? "" },
                                  )}
                            </span>
                            {s.team_teach_status === "pending" && s.team_teach_invite_id && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-xs"
                                disabled={cancelTeamTeach.isPending}
                                onClick={() => handleTeamTeachWithdraw(s.team_teach_invite_id!)}
                              >
                                {t.trainer.teamTeachWithdraw}
                              </Button>
                            )}
                          </div>
                        )}

                        {s.notes && (
                          <p className="mt-2.5 rounded-lg bg-background/70 px-3 py-2 text-xs text-muted-foreground">
                            {s.notes}
                          </p>
                        )}

                        {s.logged_by_name && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            {fillTemplate(t.resolveOverdue.loggedBy, { name: s.logged_by_name })}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      <SubstitutionRequestDrawer
        item={subDrawerItem}
        currentUserId={session?.user.id ?? ""}
        onClose={() => setSubDrawerItem(null)}
      />
    </div>
  );
}

/** Woche-Ansicht „Meine Kurse“: Tage als Spalten (bei Monat/Quartal/Jahr als Kalender). */
function TrainerWeekGrid({
  days,
  items,
  todayIso,
}: {
  days: { weekday: number; isoDate: string; isToday: boolean }[];
  items: WeekSlotOccurrence[];
  todayIso: string;
}) {
  const lead = days.length > 7 ? days[0].weekday - 1 : 0;
  const statusOf = (item: WeekSlotOccurrence) => {
    if (item.session?.status === "completed") return { label: t.trainer.statusCompleted, cls: "bg-success-bg text-success" };
    if (item.session?.status === "cancelled") return { label: t.trainer.statusCancelled, cls: "text-muted-foreground line-through" };
    if (item.outgoingSubstitution?.status === "accepted") return { label: t.trainer.substitutionBadge, cls: "bg-link-500/12 text-link-600 dark:text-link-400" };
    if (item.isoDate <= todayIso) return { label: t.trainer.statOpen, cls: "bg-warning-bg text-warning" };
    return { label: t.trainer.statusPlanned, cls: "bg-muted text-muted-foreground" };
  };
  return (
    <div className="overflow-x-auto pb-1" data-testid="trainer-week-grid">
      <div className="grid min-w-[910px] grid-cols-7 gap-2.5">
        {Array.from({ length: lead }, (_, i) => (
          <div key={`lead-${i}`} />
        ))}
        {days.map((day) => {
          const list = items
            .filter((item) => item.isoDate === day.isoDate)
            .sort((a, b) => a.slot.start_time.localeCompare(b.slot.start_time));
          return (
            <div
              key={day.isoDate}
              className={cn(
                "flex min-h-40 flex-col rounded-xl border border-border bg-card",
                day.isToday && "border-primary ring-1 ring-primary ring-inset"
              )}
            >
              <div className="flex items-baseline justify-between border-b border-border/60 px-3 py-2">
                <b className="font-heading text-sm">
                  {t.plans.weekdaysShort[day.weekday as keyof typeof t.plans.weekdaysShort]}{" "}
                  {formatShortDayMonth(day.isoDate)}
                </b>
                <span className="text-xs text-muted-foreground">{list.length || ""}</span>
              </div>
              {list.map((item) => {
                const accent = getCourseTypeAccent(item.slot.course_type_id ?? "special");
                const status = statusOf(item);
                return (
                  <div key={item.key} className={cn("mx-2 mt-2 rounded-lg border-l-[3px] bg-background px-2.5 py-2", accent.border)}>
                    <div className="font-heading text-sm font-bold tabular-nums">{formatTimeShort(item.slot.start_time)}</div>
                    <div className="text-sm leading-tight font-semibold">{slotName(item.slot)}</div>
                    <div className="text-xs text-muted-foreground">{item.slot.studio_name}</div>
                    <span className={cn("mt-1 inline-block rounded-md px-1.5 text-[11.5px] font-bold", status.cls)}>
                      {status.label}
                    </span>
                  </div>
                );
              })}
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
