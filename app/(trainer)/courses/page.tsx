"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Popconfirm } from "@/components/ui/popconfirm";
import { Popover } from "@base-ui/react/popover";
import {
  ConfirmReportsCard,
  MyReportsCard,
  WasSubstitutedDrawer,
  reportTagLabel,
  reportWaitText,
  type WasSubstitutedTarget,
} from "@/components/substitution-reports-trainer";
import { useMySubstitutionReports } from "@/hooks/useSubstitutionReports";
import { reportPartyId, type MySubstitutionReport } from "@/lib/substitutionReports";
import { useViewedPerson } from "@/hooks/useViewAs";
import {
  ArrowDownUp,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CalendarCheck,
  CalendarDays,
  List,
  Lock,
  CalendarRange,
  MoreHorizontal,
  Check,
  FileText,
  Pencil,
  MapPin,
  Plus,
  Repeat,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { OpenSubFilterDrawer } from "@/components/notifications/open-sub-filter-drawer";
import { OpenSubMoreToggle, RundfrageBadge, openSubReasonLabel } from "@/components/notifications/open-sub-more";
import { useToastStore } from "@/store/toastStore";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { SelectPill } from "@/components/choice-pills";
import { MobileHeaderActions } from "@/components/app-shell/mobile-header-actions";
import { formatMonth } from "@/lib/billingExport";
import { FunnelIcon } from "@/components/list-page";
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
  useSetOpenSubstitutionHidden,
  useTakeOpenSubstitution,
  useVisibleOpenSubstitutions,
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
import { PeriodControl } from "@/components/period-control";
import {
  CALENDAR_UNITS,
  getDaysInRange,
  isoWeek,
  mondayOf,
  periodContaining,
  toCalendarPeriod,
  type Period,
} from "@/lib/period";
import {
  CalendarDayList,
  CalendarLegend,
  CourseCalendar,
  ViewToggle,
  calendarDayTitleLong,
  coursesCountLabel,
  type CalendarEntry,
  type CalendarTone,
} from "@/components/course-calendar";
import { t } from "@/i18n";
import { PILL_ACTIVE } from "@/lib/pillStyles";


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
  /** Vertretungsmeldung zu diesem Termin (offen oder übergeben), siehe substitution_reports. */
  report?: MySubstitutionReport | null;
  /** Tag „⇄ Vertretung für Tom“ / „⇄ Vertreten von Mia“ und kleine Zeile darunter. */
  reportTag?: string;
  reportWait?: string | null;
  /** Kurs zählt (vorerst) nicht bei mir: durchgestrichen. */
  reportAway?: boolean;
  /** Ich bin die Vertretung und der Kurs ist übergeben: normale Zeile mit Tag. */
  reportMine?: boolean;
}

/** Anzeigename eines Slots: bei Kursspecials der Titel, sonst der Kurstyp. */
function slotName(slot: TrainerStudioSlot): string {
  if (slot.is_special) return slot.title || slot.course_type_name || t.plans.specialDefaultTitle;
  return slot.course_type_name ?? "";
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

/** Zustand eines Termins in der Zeitleiste „Meine Kurse“. */
type OccurrenceState = "open" | "planned" | "done" | "cancelled" | "away";

function occurrenceState(item: WeekSlotOccurrence): OccurrenceState {
  // Vertretungsmeldung: ohne Aktionen, nicht bei „Zu bestätigen“ (außer übergeben an mich).
  if (item.report && !item.reportMine) return "away";
  const s = item.session;
  if (s?.status === "completed") return "done";
  if (s?.status === "cancelled") return "cancelled";
  const out = item.outgoingSubstitution?.status;
  if (!s && (out === "accepted" || out === "pending")) return "away";
  return hasCourseStarted(item.isoDate, formatTimeShort(item.slot.start_time)) ? "open" : "planned";
}

type StateFilter = Exclude<OccurrenceState, "away"> | "subs";

/** Filter „Vertretungen“: Meldungen, angenommene Anfragen und als Vertretung erfasste Kurse. */
function isSubstitutionItem(item: WeekSlotOccurrence): boolean {
  return Boolean(
    item.report ||
      item.incomingAcceptedSubstitution ||
      item.session?.is_substitution ||
      item.outgoingSubstitution?.status === "accepted",
  );
}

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
  if (item.report && item.reportTag) {
    out.push({
      key: "sub",
      label: item.reportTag,
      className: "border-transparent bg-link-500/12 text-link-600 dark:text-link-400",
    });
  }
  const subFor =
    item.incomingAcceptedSubstitution?.original_trainer_name ??
    (s?.is_substitution ? s.scheduled_trainer_name : null);
  if (!item.report && (item.incomingAcceptedSubstitution || s?.is_substitution)) {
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

/** Zusatzangaben beim Bestätigen aus der Zeile. */
type ConfirmExtras = { participants: number | null; courseTypeId: string | null; partnerId: string | null };

/** Aktionen der Zeilen (es gibt kein Kursdetail mehr, alles geht direkt in der Zeile). */
type RowActions = {
  onSubstitute: (item: WeekSlotOccurrence) => void;
  /** „Ich wurde vertreten …“ an einem gegebenen eigenen Kurs. */
  onWasSubstituted: (item: WeekSlotOccurrence) => void;
  /** „Ausgefallen“, optional mit Notiz (Drawer). */
  onCancel: (item: WeekSlotOccurrence, notes?: string | null) => void;
  /** „Gegeben“ aus der Zeile; true bei Erfolg. */
  onConfirm: (item: WeekSlotOccurrence, extras: ConfirmExtras) => Promise<boolean>;
  /** Teilnehmerzahl eines gegebenen Kurses ändern; true bei Erfolg. */
  onEditParticipants: (item: WeekSlotOccurrence, participants: number | null) => Promise<boolean>;
  onRemove: (sessionId: string) => void;
  onWithdrawSubstitution: (substitutionId: string) => void;
  onWithdrawTeamTeach: (inviteId: string) => void;
  studio: (studioId: string) => TrainerStudio | undefined;
  /** Abgerechnet (Gutschrift/Abrechnung vorhanden): Teilnehmerzahl gesperrt. */
  isBilled: (item: WeekSlotOccurrence) => boolean;
  currentUserId: string | undefined;
  busy: boolean;
};

/** Kursart für Kursspecials ohne festgelegte Kursart (nur freigegebene, im Studio verfügbare). */
function RowCourseTypeSelect({
  item,
  value,
  onChange,
}: {
  item: WeekSlotOccurrence;
  value: string;
  onChange: (id: string) => void;
}) {
  const { data } = useCourseTypes(item.slot.company_id, { approvedOnly: true });
  const options = (data ?? []).filter((ct) => isCourseTypeAvailableInStudio(ct, item.slot.studio_id));
  return (
    <div className="min-w-48 space-y-1">
      <Label htmlFor={`ct-${item.key}`} className="text-xs">
        {t.trainer.specialCourseType}
      </Label>
      <Select value={value} onValueChange={(v) => v && onChange(v)}>
        <SelectTrigger id={`ct-${item.key}`} className="h-8 w-full">
          <SelectValue placeholder={t.trainer.selectCourseType}>
            {(v: string) => options.find((ct) => ct.id === v)?.name ?? t.trainer.selectCourseType}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((ct) => (
            <SelectItem key={ct.id} value={ct.id}>
              {ct.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Rückfrage am Knopf: gemeinsame Popconfirm-Komponente (components/ui/popconfirm.tsx). */
const RowConfirm = Popconfirm;

/** ⋯ an der Zeile: weitere Aktionen (derzeit „Ich wurde vertreten …“). */
function RowMoreMenu({ onWasSubstituted }: { onWasSubstituted: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t.substReports.menuLabel}
            title={t.substReports.menuLabel}
            className="text-muted-foreground"
            data-testid="row-more"
          />
        }
      >
        <MoreHorizontal className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={4} className="isolate z-50">
          <Popover.Popup className="min-w-48 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted"
              onClick={() => {
                setOpen(false);
                onWasSubstituted();
              }}
              data-testid="row-was-substituted"
            >
              <Repeat className="size-3.5 text-link-600 dark:text-link-400" />
              {t.substReports.menuWasSubstituted}
            </button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Gemeinsames Spaltenraster aller Zeilen: Zeit | Kurs | Studio · Firma | TN | Status/Aktionen. */
const ROW_GRID =
  "grid w-full grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 px-3.5 py-3 @2xl:grid-cols-[6.5rem_minmax(0,1fr)_auto] @2xl:px-4 @min-[52rem]:grid-cols-[6.5rem_minmax(0,1fr)_12rem_4rem_18.5rem] @min-[52rem]:items-center";

/**
 * Eine Zeile der Liste. „Vertreten“ und „Ausgefallen“ gehen auch vor Kursbeginn, „Bestätigen“ erst
 * ab Beginn (DB-Trigger course_not_started). Gegebene/ausgefallene Einträge: „Bearbeiten“ für
 * Teilnehmerzahl (bis zur Gutschrift) und „Eintrag entfernen“.
 */
function CourseRow({ item, actions }: { item: WeekSlotOccurrence; actions: RowActions }) {
  const state = occurrenceState(item);
  const studio = actions.studio(item.slot.studio_id);
  const tnMode = studio?.participants_mode ?? "off";
  const session = item.session;
  const canAct = state === "open" || state === "planned";
  const canSubstitute = canAct && !session && !item.incomingAcceptedSubstitution;
  const canConfirm = state === "open" && (!session || session.status === "planned");
  // Kursspecial ohne Kursart oder Team Teach: Zusatzangaben in einer Zeile darunter.
  const needsCourseType = !item.slot.course_type_id;
  const needsPanel = canConfirm && (needsCourseType || Boolean(studio?.team_teach));
  // Abgerechnet (gültige Gutschrift im Monat): TN, Status und Löschen sind gesperrt (DB: course_session_billed).
  const billed = actions.isBilled(item);
  const canEditTn = state === "done" && tnMode !== "off" && !billed;
  const outgoing = item.outgoingSubstitution;
  const pendingInviteId =
    session?.team_teach_status === "pending" ? session.team_teach_invite_id : null;
  // Plan-Kurse werden „zurückgesetzt“ (danach wieder offen), Ad-hoc-Einträge „entfernt“.
  const isAdHoc = Boolean(session) && !session?.course_plan_slot_id;
  const removeLabel = isAdHoc ? t.trainer.removeEntry : t.trainer.resetEntry;
  const canEdit =
    Boolean(session) && !session?.locked_at && (state === "done" || state === "cancelled") && (!billed || Boolean(pendingInviteId));

  const [mode, setMode] = useState<null | "confirm" | "edit">(null);
  const [tn, setTn] = useState("");
  const [tnError, setTnError] = useState<string | null>(null);
  const [courseTypeId, setCourseTypeId] = useState("");
  const [partnerId, setPartnerId] = useState("");

  const showTnInput = (canConfirm && tnMode !== "off") || (mode === "edit" && canEditTn);

  function submit() {
    const err = participantsError(tnMode, tn);
    setTnError(err);
    if (err) return;
    const participants = tnMode === "off" ? null : parseParticipants(tn);
    if (mode === "edit") {
      void actions.onEditParticipants(item, participants).then((ok) => ok && setMode(null));
      return;
    }
    if (needsPanel && mode !== "confirm") {
      setMode("confirm");
      return;
    }
    if (needsCourseType && !courseTypeId) {
      setTnError(t.trainer.courseTypeRequired);
      return;
    }
    void actions
      .onConfirm(item, { participants, courseTypeId: courseTypeId || null, partnerId: partnerId || null })
      .then((ok) => ok && setMode(null));
  }

  const tnInput = (className: string) => (
    <Input
      value={tn}
      onChange={(e) => {
        setTn(e.target.value);
        setTnError(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && submit()}
      inputMode="numeric"
      placeholder={t.trainer.participantsColumn}
      aria-label={t.trainer.participantsLabel}
      aria-invalid={Boolean(tnError)}
      title={tnError ?? undefined}
      className={cn("h-7 w-14 px-2 text-xs tabular-nums", className)}
    />
  );

  const accent = getCourseTypeAccent(item.slot.course_type_id ?? session?.id ?? "special");
  // Zweite Zeile der Studio-Spalte: Firma plus ggf. Vertretungs-/Eintragungshinweis
  const where = [item.slot.company_name];
  if (state === "away" && outgoing) {
    where.push(
      outgoing.status === "accepted"
        ? `${t.trainer.substitutionAcceptedBadge} ${outgoing.substitute_trainer_name ?? ""}`.trim()
        : outgoing.substitute_trainer_name
          ? `${t.trainer.substitutionPendingBadge}: ${outgoing.substitute_trainer_name}`
          : t.openSubs.badgeOpen
    );
  }
  if (session?.logged_by_name) where.push(fillTemplate(t.resolveOverdue.loggedBy, { name: session.logged_by_name }));

  const small = "h-7 gap-1 px-2 text-xs";
  // „Ich wurde vertreten …“: gegebener eigener Plan-Kurs ohne Meldung, noch nicht abgerechnet.
  const canReportWasSubstituted =
    state === "done" &&
    Boolean(session?.course_plan_slot_id) &&
    !session?.is_substitution &&
    !session?.team_teach_lead_name &&
    !item.incomingAcceptedSubstitution &&
    !item.report &&
    !billed;
  const reportOpen = Boolean(item.report) && (item.report?.status === "pending_party" || item.report?.status === "pending_studio");
  return (
    <li
      data-testid="course-row"
      data-report={item.report ? item.report.status : undefined}
      className={cn("text-left", reportOpen && "bg-warning-bg/40")}
    >
      <div className={ROW_GRID}>
        <span className="flex items-center gap-2 text-sm leading-5 font-bold tabular-nums">
          <span className={cn("size-2.5 shrink-0 rounded-[3px]", accent.dot)} aria-hidden="true" />
          <span>
            {formatTimeShort(item.slot.start_time)}
            <span className="hidden @2xl:inline">–{formatTimeShort(item.slot.end_time)}</span>
          </span>
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "font-heading text-[15px] leading-5 font-bold",
                (state === "cancelled" || item.reportAway) && "line-through decoration-muted-foreground",
                item.reportAway && "text-muted-foreground"
              )}
            >
              {slotName(item.slot) || t.trainer.adHocBadge}
            </span>
            {occurrenceBadges(item).map((b) => (
              <Badge
                key={b.key}
                variant="outline"
                className={cn("font-semibold", b.className, b.key === "tn" && "@min-[52rem]:hidden")}
              >
                {b.label}
              </Badge>
            ))}
          </span>
          {item.reportWait && (
            <span className="mt-0.5 block text-xs font-semibold text-warning" data-testid="report-wait">
              {item.reportWait}
            </span>
          )}
        </span>
        {/* Studio · Firma: unter dem Kursnamen; breit in eigener Spalte, Studio oben, Firma klein darunter */}
        <span
          title={[item.slot.studio_name, ...where].filter(Boolean).join(" · ")}
          className="col-start-2 row-start-2 min-w-0 text-[13px] text-muted-foreground @min-[52rem]:col-start-3 @min-[52rem]:row-start-1"
        >
          <span className="@min-[52rem]:block @min-[52rem]:truncate">{item.slot.studio_name}</span>
          <span className="@min-[52rem]:hidden"> · </span>
          <span className="@min-[52rem]:block @min-[52rem]:truncate @min-[52rem]:text-xs">
            {where.filter(Boolean).join(" · ")}
            {session?.notes ? ` · „${session.notes}“` : ""}
          </span>
        </span>
        {/* Teilnehmer:innen: eigene Spalte ab lg (Zahl, beim Bestätigen/Bearbeiten das Eingabefeld) */}
        <span className="hidden text-right text-sm tabular-nums @min-[52rem]:col-start-4 @min-[52rem]:row-start-1 @min-[52rem]:block">
          {showTnInput ? (
            tnInput("ml-auto")
          ) : session?.participant_count != null ? (
            <span className="font-semibold">
              {fillTemplate(t.trainer.participantsShort, { count: session.participant_count })}
            </span>
          ) : (
            <span className="text-muted-foreground">–</span>
          )}
        </span>
        <span className="col-start-2 row-start-3 flex flex-wrap items-center gap-1.5 @2xl:col-start-3 @2xl:row-span-2 @2xl:row-start-1 @2xl:justify-end @min-[52rem]:col-start-5 @min-[52rem]:row-span-1">
          {/* „Zu bestätigen“ zeigen Gruppe und Bestätigen-Knopf schon */}
          {state === "done" ? (
            // Gegebene Kurse ohne Kennzeichen; der Status bleibt für Screenreader
            <span className="sr-only">{stateLabel.done}</span>
          ) : (
            state !== "open" && !item.report && <StatePill state={state} />
          )}
          {mode === "edit" ? (
            <>
              {canEditTn && tnInput("@min-[52rem]:hidden")}
              {canEditTn && (
                <Button
                  type="button"
                  size="icon-sm"
                  disabled={actions.busy}
                  onClick={submit}
                  aria-label={t.common.save}
                  title={t.common.save}
                >
                  <Check className="size-4" />
                </Button>
              )}
              {pendingInviteId && (
                <RowConfirm
                  title={t.trainer.teamTeachWithdrawConfirm}
                  hint={t.trainer.teamTeachWithdrawHint}
                  actionLabel={t.trainer.teamTeachWithdraw}
                  disabled={actions.busy}
                  onConfirm={() => actions.onWithdrawTeamTeach(pendingInviteId)}
                  trigger={<Button type="button" variant="outline" size="sm" disabled={actions.busy} className={small} />}
                >
                  {t.trainer.teamTeachWithdraw}
                </RowConfirm>
              )}
              {/* Zurücksetzen/Entfernen fragt per Popconfirm nach */}
              {!billed && (
                <RowConfirm
                  testId="remove-entry-confirm"
                  title={isAdHoc ? t.trainer.removeEntryConfirm : t.trainer.resetEntryConfirm}
                  hint={isAdHoc ? t.trainer.removeEntryHint : t.trainer.resetEntryHint}
                  actionLabel={isAdHoc ? t.trainer.removeEntryConfirmAction : t.trainer.resetEntry}
                  disabled={actions.busy}
                  onConfirm={() => session && actions.onRemove(session.id)}
                  trigger={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={actions.busy}
                      aria-label={removeLabel}
                      title={removeLabel}
                      className="text-muted-foreground hover:bg-destructive-bg hover:text-destructive"
                    />
                  }
                >
                  <Trash2 className="size-4" />
                </RowConfirm>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  setMode(null);
                  setTnError(null);
                }}
                aria-label={t.common.cancel}
                title={t.common.cancel}
                className="text-muted-foreground"
              >
                <X className="size-4" />
              </Button>
            </>
          ) : (
            <>
              {canSubstitute && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actions.busy}
                  onClick={() => actions.onSubstitute(item)}
                  className={small}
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
                  className={small}
                >
                  <XCircle className="size-3.5 text-muted-foreground" />
                  <span>{t.trainer.markCancelled}</span>
                </Button>
              )}
              {state === "away" && outgoing?.status === "pending" && (
                <RowConfirm
                  title={t.trainer.substitutionWithdrawConfirm}
                  hint={t.trainer.substitutionWithdrawHint}
                  actionLabel={t.trainer.substitutionWithdraw}
                  disabled={actions.busy}
                  onConfirm={() => actions.onWithdrawSubstitution(outgoing.id)}
                  trigger={<Button type="button" variant="outline" size="sm" disabled={actions.busy} className={small} />}
                >
                  {t.trainer.substitutionWithdraw}
                </RowConfirm>
              )}
              {canConfirm && tnMode !== "off" && tnInput("@min-[52rem]:hidden")}
              {canConfirm && mode !== "confirm" && (
                <Button type="button" size="sm" disabled={actions.busy} onClick={submit} className="h-7 px-2.5 text-xs">
                  {t.trainer.confirmShort}
                </Button>
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actions.busy}
                  onClick={() => {
                    setTn(session?.participant_count != null ? String(session.participant_count) : "");
                    setTnError(null);
                    setMode("edit");
                  }}
                  className={small}
                >
                  <Pencil className="size-3.5 text-muted-foreground" />
                  <span>{t.trainer.editParticipants}</span>
                </Button>
              )}
              {canReportWasSubstituted && <RowMoreMenu onWasSubstituted={() => actions.onWasSubstituted(item)} />}
            </>
          )}
          {tnError && <span className="w-full text-xs text-destructive @2xl:text-right">{tnError}</span>}
        </span>
      </div>

      {/* Bestätigen mit Zusatzangaben: Kursart (Kursspecial) und/oder Team-Teach-Partner:in */}
      {mode === "confirm" && (
        <div
          className="flex flex-wrap items-end gap-3 border-t border-dashed border-border px-3.5 pt-2.5 pb-3 @2xl:pl-[calc(6.5rem+1.75rem)]"
          data-testid="confirm-course-panel"
        >
          {needsCourseType && <RowCourseTypeSelect item={item} value={courseTypeId} onChange={setCourseTypeId} />}
          {studio?.team_teach && (
            <div className="min-w-56">
              <TeamTeachField
                id={`tt-${item.key}`}
                companyId={item.slot.company_id}
                studioId={item.slot.studio_id}
                selfId={actions.currentUserId}
                value={partnerId}
                onChange={setPartnerId}
              />
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <Button type="button" size="sm" disabled={actions.busy} onClick={submit} className="h-8 gap-1.5">
              <Check className="size-3.5" />
              {t.trainer.confirmCompleted}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setMode(null);
                setTnError(null);
              }}
              className="h-8"
            >
              {t.common.cancel}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Kursdetail im Drawer (Kalender): Fakten mit Icons, Status mit TN-Tag rechts, darunter ein
 * Hauptknopf „Als gegeben markieren“ und „Vertreten“ | „Ausgefallen“ nebeneinander. Gegebene/
 * ausgefallene Einträge: TN über den Stift im Tag (bis zur Gutschrift), „Zurücksetzen“ bzw. bei
 * Ad-hoc „Eintrag entfernen“ mit Popconfirm. Prototyp: design/prototypes/kurs-drawer.html.
 */
function CourseDetail({ item, actions }: { item: WeekSlotOccurrence; actions: RowActions }) {
  const state = occurrenceState(item);
  const studio = actions.studio(item.slot.studio_id);
  const tnMode = studio?.participants_mode ?? "off";
  const session = item.session;
  const canAct = state === "open" || state === "planned";
  const canSubstitute = canAct && !session && !item.incomingAcceptedSubstitution;
  const canConfirm = state === "open" && (!session || session.status === "planned");
  const needsCourseType = !item.slot.course_type_id;
  const billed = actions.isBilled(item);
  const canEditTn = state === "done" && tnMode !== "off" && !billed;
  const outgoing = item.outgoingSubstitution;
  const pendingInviteId = session?.team_teach_status === "pending" ? session.team_teach_invite_id : null;
  const isAdHoc = Boolean(session) && !session?.course_plan_slot_id;
  const canRemove = Boolean(session) && !session?.locked_at && (state === "done" || state === "cancelled");

  const [tn, setTn] = useState("");
  const [tnDraft, setTnDraft] = useState("");
  const [editingTn, setEditingTn] = useState(false);
  const [tnError, setTnError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [note, setNote] = useState("");
  const [courseTypeId, setCourseTypeId] = useState("");
  const [partnerId, setPartnerId] = useState("");

  function startTnEdit() {
    setTnDraft(state === "done" ? (session?.participant_count != null ? String(session.participant_count) : "") : tn);
    setTnError(null);
    setEditingTn(true);
  }

  function applyTn() {
    if (state === "done") {
      const err = participantsError(tnMode, tnDraft);
      setTnError(err);
      if (err) return;
      void actions
        .onEditParticipants(item, parseParticipants(tnDraft))
        .then((ok) => ok && setEditingTn(false));
      return;
    }
    setTn(tnDraft.trim());
    setTnError(null);
    setEditingTn(false);
  }

  function confirm() {
    const err = participantsError(tnMode, tn);
    setTnError(err);
    if (err) return;
    if (needsCourseType && !courseTypeId) {
      setTnError(t.trainer.courseTypeRequired);
      return;
    }
    void actions.onConfirm(item, {
      participants: tnMode === "off" ? null : parseParticipants(tn),
      courseTypeId: courseTypeId || null,
      partnerId: partnerId || null,
    });
  }

  const showTnTag = tnMode !== "off" && (canConfirm || state === "done");
  const tnValue = state === "done" ? session?.participant_count ?? null : tn ? parseParticipants(tn) : null;
  const subName = outgoing?.substitute_trainer_name ?? "";
  const badges = occurrenceBadges(item).filter((b) => b.key !== "tn");
  const statusText = state === "away" && outgoing?.status === "accepted"
    ? `${t.trainer.substitutionAcceptedBadge} ${subName}`.trim()
    : state === "away"
      ? t.trainer.substitutionPendingBadge
      : stateLabel[state];
  const statusColor: Record<OccurrenceState, string> = {
    open: "text-warning",
    planned: "text-muted-foreground",
    done: "text-success",
    cancelled: "text-destructive",
    away: outgoing?.status === "accepted" ? "text-muted-foreground" : "text-warning",
  };

  return (
    <div className="space-y-5 text-sm" data-testid="course-detail">
      {/* Fakten: Studio · Firma, Kennzeichen */}
      <div className="space-y-1.5 text-foreground/85">
        <p className="flex items-center gap-2">
          <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            {item.slot.studio_name} · <span className="text-muted-foreground">{item.slot.company_name}</span>
          </span>
        </p>
        {session?.logged_by_name && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Pencil className="size-4 shrink-0" aria-hidden="true" />
            {fillTemplate(t.resolveOverdue.loggedBy, { name: session.logged_by_name })}
          </p>
        )}
        {badges.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {badges.map((b) => (
              <Badge key={b.key} variant="outline" className={cn("font-semibold", b.className)}>
                {b.label}
              </Badge>
            ))}
          </div>
        )}
      </div>

      {/* Status mit TN-Tag rechts */}
      <section className="space-y-1.5">
        <h3 className="text-xs font-bold text-muted-foreground">{t.trainer.statusLabel}</h3>
        <div className="flex min-h-7 flex-wrap items-center gap-2">
          <span className={cn("inline-flex items-center gap-1.5 font-semibold", statusColor[state])}>
            {state === "done" ? (
              <Check className="size-4" aria-hidden="true" />
            ) : state === "away" ? (
              <Repeat className="size-4" aria-hidden="true" />
            ) : (
              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
            )}
            {statusText}
          </span>
          <span className="flex-1" />
          {showTnTag &&
            (editingTn ? (
              <span className="flex items-center gap-1">
                <Input
                  autoFocus
                  value={tnDraft}
                  onChange={(e) => {
                    setTnDraft(e.target.value);
                    setTnError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") applyTn();
                    if (e.key === "Escape") setEditingTn(false);
                  }}
                  inputMode="numeric"
                  placeholder="0"
                  aria-label={t.trainer.participantsLabel}
                  aria-invalid={Boolean(tnError)}
                  className="h-7 w-14 px-2 text-center text-xs tabular-nums"
                />
                <span className="text-xs text-muted-foreground">{t.trainer.participantsColumn}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  disabled={actions.busy}
                  onClick={applyTn}
                  aria-label={state === "done" ? t.common.save : t.trainer.detailApplyParticipants}
                  title={state === "done" ? t.common.save : t.trainer.detailApplyParticipants}
                >
                  <Check className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    setEditingTn(false);
                    setTnError(null);
                  }}
                  aria-label={t.common.cancel}
                  title={t.common.cancel}
                  className="text-muted-foreground"
                >
                  <X className="size-4" />
                </Button>
              </span>
            ) : (
              <span
                data-testid="detail-tn-tag"
                className={cn(
                  "inline-flex h-6 items-center gap-0.5 rounded-full border pr-0.5 pl-2.5 text-xs tabular-nums",
                  tnValue == null
                    ? "border-dashed border-border font-semibold text-muted-foreground"
                    : "border-border bg-muted font-bold"
                )}
              >
                {tnValue == null
                  ? t.trainer.detailNoParticipants
                  : fillTemplate(t.trainer.participantsShort, { count: tnValue })}
                {state === "done" && billed ? (
                  <span className="grid size-5 place-items-center text-muted-foreground" title={t.trainer.entryBilled}>
                    <Lock className="size-3" aria-label={t.trainer.entryBilled} />
                  </span>
                ) : (
                  (canConfirm || canEditTn) && (
                    <button
                      type="button"
                      onClick={startTnEdit}
                      aria-label={state === "done" ? t.trainer.detailEditParticipants : t.trainer.detailEnterParticipants}
                      title={state === "done" ? t.trainer.detailEditParticipants : t.trainer.detailEnterParticipants}
                      className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-card hover:text-foreground"
                    >
                      <Pencil className="size-3" />
                    </button>
                  )
                )}
              </span>
            ))}
          {state === "away" && outgoing?.status === "pending" && (
            <RowConfirm
              title={t.trainer.substitutionWithdrawConfirm}
              hint={t.trainer.substitutionWithdrawHint}
              actionLabel={t.trainer.substitutionWithdraw}
              disabled={actions.busy}
              onConfirm={() => actions.onWithdrawSubstitution(outgoing.id)}
              trigger={<Button type="button" variant="outline" size="sm" disabled={actions.busy} className="h-7 gap-1 px-2 text-xs" />}
            >
              <X className="size-3.5 text-muted-foreground" />
              {t.trainer.substitutionWithdraw}
            </RowConfirm>
          )}
        </div>
        {state === "away" && outgoing && (
          <p className="text-[13px] text-muted-foreground">
            {outgoing.status === "accepted"
              ? fillTemplate(t.trainer.detailSubstitutionAccepted, { name: subName })
              : subName
                ? fillTemplate(t.trainer.detailSubstitutionPending, { name: subName })
                : t.trainer.detailSubstitutionOpen}
          </p>
        )}
        {state === "cancelled" && session?.notes && (
          <p className="text-[13px] text-muted-foreground">„{session.notes}“</p>
        )}
        {tnError && <p className="text-xs text-destructive">{tnError}</p>}
      </section>

      {/* Aktionen offener/geplanter Kurse */}
      {canAct && (
        <div className="space-y-2">
          {canConfirm && (needsCourseType || studio?.team_teach) && (
            <div className="space-y-3 pb-1" data-testid="confirm-course-panel">
              {needsCourseType && <RowCourseTypeSelect item={item} value={courseTypeId} onChange={setCourseTypeId} />}
              {studio?.team_teach && (
                <TeamTeachField
                  id={`tt-detail-${item.key}`}
                  companyId={item.slot.company_id}
                  studioId={item.slot.studio_id}
                  selfId={actions.currentUserId}
                  value={partnerId}
                  onChange={setPartnerId}
                />
              )}
            </div>
          )}
          <Button
            type="button"
            className="h-9 w-full gap-1.5"
            disabled={!canConfirm || actions.busy}
            disabledReason={!canConfirm ? t.trainer.courseNotStarted : null}
            onClick={confirm}
          >
            <Check className="size-4" />
            {t.trainer.markCompleted}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            {canSubstitute && (
              <Button
                type="button"
                variant="outline"
                className="h-9 gap-1.5"
                disabled={actions.busy}
                onClick={() => actions.onSubstitute(item)}
              >
                <Repeat className="size-4 text-muted-foreground" />
                {t.trainer.markSubstituted}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className={cn("h-9 gap-1.5", !canSubstitute && "col-span-2", cancelOpen && "bg-muted")}
              disabled={actions.busy}
              aria-expanded={cancelOpen}
              onClick={() => setCancelOpen((v) => !v)}
            >
              <XCircle className="size-4 text-muted-foreground" />
              {t.trainer.markCancelled}
            </Button>
          </div>
          {cancelOpen && (
            <div className="space-y-2.5 rounded-lg border border-border bg-muted/50 p-3" data-testid="cancel-course-panel">
              <div className="space-y-1">
                <Label htmlFor={`cancel-note-${item.key}`} className="text-xs text-muted-foreground">
                  {t.trainer.detailCancelNote}
                </Label>
                <textarea
                  id={`cancel-note-${item.key}`}
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t.trainer.cancelNotePlaceholder}
                  className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setCancelOpen(false)}>
                  {t.common.cancel}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={actions.busy}
                  onClick={() => {
                    setCancelOpen(false);
                    actions.onCancel(item, note);
                  }}
                >
                  {t.trainer.confirmCancelled}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Gegeben/ausgefallen: Team-Teach-Anfrage zurückziehen, Zurücksetzen bzw. Eintrag entfernen */}
      {(canRemove || pendingInviteId) && (
        <div className="-ml-2 flex flex-wrap items-center gap-1">
          {canRemove &&
            (billed ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled
                disabledReason={t.trainer.entryBilled}
                className="gap-1.5 text-destructive"
              >
                <Trash2 className="size-4" />
                {isAdHoc ? t.trainer.removeEntry : t.trainer.resetEntry}
              </Button>
            ) : (
              <RowConfirm
                testId="remove-entry-confirm"
                title={isAdHoc ? t.trainer.removeEntryConfirm : t.trainer.resetEntryConfirm}
                hint={isAdHoc ? t.trainer.removeEntryHint : t.trainer.resetEntryHint}
                actionLabel={isAdHoc ? t.trainer.removeEntryConfirmAction : t.trainer.resetEntry}
                disabled={actions.busy}
                onConfirm={() => session && actions.onRemove(session.id)}
                trigger={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={actions.busy}
                    className="gap-1.5 text-destructive hover:bg-destructive-bg hover:text-destructive"
                  />
                }
              >
                <Trash2 className="size-4" />
                {isAdHoc ? t.trainer.removeEntry : t.trainer.resetEntry}
              </RowConfirm>
            ))}
          {pendingInviteId && (
            <RowConfirm
              title={t.trainer.teamTeachWithdrawConfirm}
              hint={t.trainer.teamTeachWithdrawHint}
              actionLabel={t.trainer.teamTeachWithdraw}
              disabled={actions.busy}
              onConfirm={() => actions.onWithdrawTeamTeach(pendingInviteId)}
              trigger={<Button type="button" variant="ghost" size="sm" disabled={actions.busy} />}
            >
              {t.trainer.teamTeachWithdraw}
            </RowConfirm>
          )}
        </div>
      )}
    </div>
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
  // Reihenfolge der Tage wie die Einträge (auf- oder absteigend sortiert)
  const days = Array.from(new Set(items.map((i) => i.isoDate)));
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
            <ul className="@container divide-y divide-dashed divide-border">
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

type ListDirection = "next" | "past";
const LIST_DIRECTION_KEY = "classy.myCourses.direction";

function readListDirection(): ListDirection {
  if (typeof window === "undefined") return "next";
  try {
    return window.localStorage.getItem(LIST_DIRECTION_KEY) === "past" ? "past" : "next";
  } catch {
    return "next";
  }
}

/** Beginn eines Termins als Zeitstempel (lokale Zeit). */
function startsAt(item: WeekSlotOccurrence): number {
  return new Date(`${item.isoDate}T${formatTimeShort(item.slot.start_time)}:00`).getTime();
}

export default function TrainerCoursesPage() {
  // Bei „Als Person ansehen“ die angesehene Person (für „mein Slot“-Vergleiche).
  const actingUserId = useActingUserId();
  const { data: myContracts, isLoading: contractsLoading } = useMyContracts();
  const { data: studioSlots, isLoading: slotsLoading } = useTrainerStudioSlots();
  const { data: mySessions, isLoading: sessionsLoading } = useMyCourseSessions();
  const { data: mySubstitutions } = useMySubstitutions();
  const { data: myReports } = useMySubstitutionReports();
  const readOnly = Boolean(useViewedPerson());
  const { data: trainerStudios } = useTrainerStudios();
  const { data: teamTeachInvites } = useMyTeamTeachInvites();
  const deleteSession = useDeleteCourseSession();
  const logAll = useLogCourseSession();
  const updateSessionStatus = useUpdateCourseSessionStatus();
  const updateParticipants = useUpdateParticipantCount();
  const inviteTeamTeach = useInviteTeamTeach();
  const cancelSubstitution = useCancelSubstitutionRequest();
  const { data: billedMonths } = useMyBilledMonths();
  const respondSub = useRespondSubstitution();
  const respondTeamTeach = useRespondTeamTeach();
  const cancelTeamTeach = useCancelTeamTeach();

  const [companyFilter, setCompanyFilter] = useState<string>("all");
  const [studioFilter, setStudioFilter] = useState<string>("all");
  const [actionError, setActionError] = useState<string | null>(null);
  const [subDrawerItem, setSubDrawerItem] = useState<WeekSlotOccurrence | null>(null);
  const [wasSubTarget, setWasSubTarget] = useState<WasSubstitutedTarget | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [stateFilter, setStateFilter] = useState<StateFilter | null>(null);
  // Zeitraum-Steuerung: Tag/Woche/Monat/Quartal/Jahr, unbegrenzt zurück und vor. Standard: aktueller Monat.
  const [period, setPeriod] = useState<Period>({ unit: "month", offset: 0 });
  const [view, setViewState] = useState<"list" | "calendar">("list");
  // Kalender kennt nur Tag, Woche und Monat (Quartal/Jahr bleiben der Liste vorbehalten).
  function setView(next: "list" | "calendar") {
    setViewState(next);
    if (next === "calendar") setPeriod((p) => toCalendarPeriod(p));
  }
  const [dayOpen, setDayOpen] = useState<string | null>(null);
  // Im aktuellen Zeitraum: kommende oder vergangene Kurse (auf dem Gerät gemerkt), Start immer heute.
  const [direction, setDirectionState] = useState<ListDirection>(readListDirection);
  // Andere Zeiträume: Sortierung je Zeitraum umkehrbar.
  const [sortOverrides, setSortOverrides] = useState<Record<string, boolean>>({});
  function setDirection(next: ListDirection) {
    setDirectionState(next);
    try {
      window.localStorage.setItem(LIST_DIRECTION_KEY, next);
    } catch {
      // Ohne Speicher gilt die Wahl nur für diesen Besuch.
    }
  }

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

  // Vertretungsmeldungen (Migration 20261205120000): offen oder übergeben am Termin anzeigen.
  const activeReports = (myReports ?? []).filter((r) => r.status !== "withdrawn");
  const isInvolved = (r: MySubstitutionReport) =>
    !!actingUserId && (r.original_trainer_id === actingUserId || r.substitute_trainer_id === actingUserId);
  /** Widersprochene „Ich wurde vertreten“-Meldung: Termin nicht in der Kursliste (nur in der Karte). */
  const hiddenByDeclinedReport = (slotId: string, date: string) =>
    activeReports.some(
      (r) =>
        r.status === "declined" &&
        r.direction === "was_substituted" &&
        r.original_trainer_id === actingUserId &&
        r.course_plan_slot_id === slotId &&
        r.date === date
    );
  function withReport(item: WeekSlotOccurrence): WeekSlotOccurrence {
    if (!item.slot.slot_id) return item;
    const r = activeReports.find(
      (x) =>
        x.course_plan_slot_id === item.slot.slot_id &&
        x.date === item.isoDate &&
        (x.status === "pending_party" || x.status === "pending_studio" || x.status === "accepted") &&
        isInvolved(x)
    );
    if (!r) return item;
    const mine = r.substitute_trainer_id === actingUserId;
    return {
      ...item,
      report: r,
      reportTag: reportTagLabel(r, actingUserId),
      reportWait: reportWaitText(r, actingUserId),
      reportMine: mine && r.status === "accepted",
      reportAway: !mine && (r.status === "accepted" || r.direction === "was_substituted"),
    };
  }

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
      if (hiddenByDeclinedReport(slot.slot_id, day.isoDate)) continue;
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

      occurrences.push(withReport({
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
      }));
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

    occurrences.push(withReport({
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
    }));
  }

  // 2b. Offene Meldungen, in denen ich die Vertretung bin (Kurs zählt erst nach Bestätigung)
  for (const r of activeReports) {
    if (
      r.substitute_trainer_id !== actingUserId ||
      (r.status !== "pending_party" && r.status !== "pending_studio") ||
      r.date < weekStart ||
      r.date > weekEnd ||
      !matchesFilter(r.company_id, r.studio_id)
    )
      continue;
    const key = `${r.course_plan_slot_id}-${r.date}`;
    if (addedKeys.has(key)) continue;
    addedKeys.add(key);
    occurrences.push(
      withReport({
        key,
        slot: {
          slot_id: r.course_plan_slot_id,
          studio_id: r.studio_id,
          studio_name: r.studio_name,
          company_id: r.company_id,
          company_name: r.company_name,
          course_plan_id: "",
          plan_valid_from: r.date,
          weekday: getIsoWeekday(r.date),
          start_time: r.start_time,
          end_time: r.end_time,
          course_type_id: r.course_type_id,
          course_type_name: r.course_type_name,
          scheduled_trainer_id: r.original_trainer_id,
          scheduled_trainer_name: r.original_trainer_name,
          is_special: Boolean(r.slot_title),
          title: r.slot_title,
          team_teach_trainer_id: null,
          team_teach_trainer_name: null,
        },
        isoDate: r.date,
        isToday: r.date === todayIso,
        session: null,
        outgoingSubstitution: null,
        incomingAcceptedSubstitution: null,
      })
    );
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
    occurrences.push(withReport({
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
    }));
  }

  occurrences.sort((a, b) => {
    const dateCmp = a.isoDate.localeCompare(b.isoDate);
    if (dateCmp !== 0) return dateCmp;
    return formatTimeShort(a.slot.start_time).localeCompare(formatTimeShort(b.slot.start_time));
  });

  const counts: Record<StateFilter, number> = { open: 0, planned: 0, done: 0, cancelled: 0, subs: 0 };
  for (const item of occurrences) {
    const st = occurrenceState(item);
    if (st !== "away") counts[st] += 1;
    if (isSubstitutionItem(item)) counts.subs += 1;
  }
  const visible = stateFilter
    ? occurrences.filter((item) =>
        stateFilter === "subs" ? isSubstitutionItem(item) : occurrenceState(item) === stateFilter
      )
    : occurrences;

  // Rechte Spalte: „Bitte bestätigen“ (alle offenen an mich) und „Vertretungen“ im Zeitraum.
  const reportsToConfirm = activeReports.filter(
    (r) => r.status === "pending_party" && !!actingUserId && reportPartyId(r) === actingUserId
  );
  const periodReports = activeReports.filter(
    (r) =>
      r.status !== "accepted" &&
      !reportsToConfirm.includes(r) &&
      r.date >= weekStart &&
      r.date <= weekEnd &&
      matchesFilter(r.company_id, r.studio_id)
  );
  const toConfirm = occurrences.filter((item) => occurrenceState(item) === "open");
  const listRestAll = stateFilter ? visible : visible.filter((item) => occurrenceState(item) !== "open");

  // Reihenfolge: Zeitraum mit heute → „Demnächst“ (ab jetzt aufsteigend) oder „Vorbei“ (absteigend).
  // Andere Zeiträume: vergangene absteigend, kommende aufsteigend, per Knopf umkehrbar.
  const containsToday = weekStart <= todayIso && todayIso <= weekEnd;
  const periodIsPast = weekEnd < todayIso;
  const sortKey = `${period.unit}:${period.offset}:${period.from ?? ""}`;
  const ascending = containsToday ? direction === "next" : (sortOverrides[sortKey] ?? !periodIsPast);
  const listRest = (
    containsToday
      ? listRestAll.filter(
          (item) => !hasCourseStarted(item.isoDate, formatTimeShort(item.slot.start_time)) === (direction === "next")
        )
      : listRestAll
  )
    .slice()
    .sort((a, b) => (ascending ? 1 : -1) * (startsAt(a) - startsAt(b)));
  const lastDay = Number(weekEnd.slice(8, 10));
  const listControls = containsToday ? (
    <div role="radiogroup" aria-label={t.trainer.listDirection} className="inline-flex rounded-[9px] border border-border bg-card p-0.5" data-testid="list-direction">
      {(["next", "past"] as const).map((d) => (
        <button
          key={d}
          type="button"
          role="radio"
          aria-checked={direction === d}
          onClick={() => setDirection(d)}
          className={cn(
            "rounded-[7px] px-3 py-1 text-[13px] font-semibold",
            direction === d ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {d === "next" ? t.trainer.listNext : t.trainer.listPast}
        </button>
      ))}
    </div>
  ) : (
    <div className="flex items-center gap-2">
      <span className="text-[13px] text-muted-foreground">{periodIsPast ? t.trainer.pastMonth : t.trainer.futureMonth}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 gap-1.5 px-2.5 text-xs"
        onClick={() => setSortOverrides((o) => ({ ...o, [sortKey]: !ascending }))}
        title={t.trainer.sortToggle}
        aria-label={t.trainer.sortToggle}
        data-testid="list-sort"
      >
        <ArrowDownUp className="size-3.5" />
        <span className="tabular-nums">
          {fillTemplate(ascending ? t.trainer.sortAscLabel : t.trainer.sortDescLabel, { last: lastDay })}
        </span>
      </Button>
    </div>
  );

  const { visible: openSubsForBadge } = useVisibleOpenSubstitutions();
  // Badge am Listen-Icon in der Kalenderansicht: was in der Liste oben wartet.
  const waitingCount = toConfirm.length + reportsToConfirm.length + incomingPendingRequests.length + (teamTeachInvites?.length ?? 0) + openSubsForBadge.length;

  const openItem = openKey ? (occurrences.find((item) => item.key === openKey) ?? null) : null;
  // Kalender (Desktop): gleicher Stil wie bei Admins; Studio-Zeilen nur bei mehreren Studios.
  const calendarEntries = visible.map(occurrenceEntry);
  const calendarStudios = (studioFilter === "all" ? studios : studios.filter((st) => st.id === studioFilter)).map(
    (st) => ({ id: st.id, name: st.name })
  );
  const dayEntries = dayOpen ? calendarEntries.filter((e) => e.date === dayOpen) : [];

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

  /** „Bestätigen“ aus der Liste: als gegeben erfassen, ggf. mit TN, Kursart (Kursspecial) und Team Teach. */
  async function quickConfirm(item: WeekSlotOccurrence, extras: ConfirmExtras): Promise<boolean> {
    setActionError(null);
    try {
      let sessionId: string;
      if (item.session?.status === "planned") {
        sessionId = item.session.id;
        await updateSessionStatus.mutateAsync({
          sessionId,
          status: "completed",
          participant_count: extras.participants,
          course_type_id: item.slot.course_type_id ? undefined : extras.courseTypeId,
        });
      } else {
        sessionId = await logAll.mutateAsync({
          studio_id: item.slot.studio_id,
          course_plan_slot_id: item.slot.slot_id,
          course_type_id: item.slot.course_type_id ?? extras.courseTypeId,
          date: item.isoDate,
          start_time: formatTimeShort(item.slot.start_time),
          end_time: formatTimeShort(item.slot.end_time),
          is_substitution: Boolean(item.incomingAcceptedSubstitution),
          status: "completed",
          notes: null,
          participant_count: extras.participants,
        });
      }
      if (extras.partnerId) {
        try {
          await inviteTeamTeach.mutateAsync({ sessionId, partnerId: extras.partnerId });
        } catch (inviteError) {
          console.error(inviteError);
        }
      }
      return true;
    } catch (error) {
      console.error(error);
      const code = courseSessionErrorCode(error);
      setActionError(
        code === "participants_required"
          ? t.trainer.participantsRequired
          : code === "course_type_required"
            ? t.trainer.courseTypeRequired
            : code === "course_not_started"
              ? t.trainer.courseNotStarted
              : code === "month_invoiced"
                ? t.platformInvoices.lockErrorTrainer
                : t.trainer.saveError
      );
      return false;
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
  async function quickCancel(item: WeekSlotOccurrence, notes?: string | null) {
    setActionError(null);
    try {
      if (item.session?.status === "planned") {
        await updateSessionStatus.mutateAsync({
          sessionId: item.session.id,
          status: "cancelled",
          ...(notes?.trim() ? { notes } : {}),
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
          status: "cancelled",
          notes: notes?.trim() || null,
        });
      }
    } catch (error) {
      console.error(error);
      setActionError(
        courseSessionErrorCode(error) === "course_session_billed"
          ? t.trainer.entryBilled
          : courseSessionErrorCode(error) === "month_invoiced" ? t.platformInvoices.lockErrorTrainer : t.trainer.saveError
      );
    }
  }

  /** Termin für „Wer hat dich vertreten?“. */
  function wasSubstitutedTarget(item: WeekSlotOccurrence): WasSubstitutedTarget {
    return {
      slotId: item.slot.slot_id,
      date: item.isoDate,
      companyId: item.slot.company_id,
      studioName: item.slot.studio_name,
      title: slotName(item.slot) || t.trainer.adHocBadge,
      startTime: item.slot.start_time,
      endTime: item.slot.end_time,
    };
  }
  /** „Vertreten“: vor Kursbeginn Vertretung anfragen, ab Beginn melden, wer vertreten hat. */
  function handleSubstitute(item: WeekSlotOccurrence) {
    if (item.slot.slot_id && hasCourseStarted(item.isoDate, formatTimeShort(item.slot.start_time))) {
      setWasSubTarget(wasSubstitutedTarget(item));
    } else {
      setSubDrawerItem(item);
    }
  }

  const rowActions: RowActions = {
    onSubstitute: handleSubstitute,
    onWasSubstituted: (item) => setWasSubTarget(wasSubstitutedTarget(item)),
    onCancel: quickCancel,
    onConfirm: quickConfirm,
    onEditParticipants: editParticipants,
    onRemove: handleRemove,
    onWithdrawSubstitution: handleWithdrawSubstitution,
    onWithdrawTeamTeach: handleTeamTeachWithdraw,
    studio: (studioId) => trainerStudios?.find((st) => st.studio_id === studioId),
    isBilled: (item) =>
      isSessionBilled(billedMonths, {
        company_id: item.slot.company_id,
        studio_id: item.slot.studio_id,
        isoDate: item.isoDate,
      }),
    currentUserId: actingUserId,
    busy:
      logAll.isPending ||
      updateSessionStatus.isPending ||
      updateParticipants.isPending ||
      deleteSession.isPending ||
      cancelSubstitution.isPending ||
      cancelTeamTeach.isPending,
  };

  async function handleWithdrawSubstitution(substitutionId: string) {
    setActionError(null);
    try {
      await cancelSubstitution.mutateAsync(substitutionId);
    } catch (error) {
      console.error(error);
      setActionError(t.trainer.respondSubstitutionError);
    }
  }


  async function handleRemove(sessionId: string) {
    setActionError(null);
    try {
      await deleteSession.mutateAsync(sessionId);
      setOpenKey(null);
    } catch (error) {
      console.error(error);
      setActionError(courseSessionErrorCode(error) === "course_session_billed" ? t.trainer.entryBilled : t.trainer.deleteError);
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


  const loading = slotsLoading || sessionsLoading;
  const hasSideColumn = view === "list" && (reportsToConfirm.length > 0 || periodReports.length > 0);
  const groupByWeek = period.unit !== "day" && period.unit !== "week";

  function renderTimeline(items: WeekSlotOccurrence[], heading: string) {
    if (items.length === 0) return null;
    if (!groupByWeek) {
      return (
        <section className="space-y-2">
          {heading && <h2 className="font-heading text-sm font-extrabold">{heading}</h2>}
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
    <div
      className={cn(
        "mx-auto space-y-5 max-md:space-y-3",
        hasSideColumn ? "max-w-[1240px]" : view === "list" ? "max-w-5xl" : "max-w-6xl"
      )}
    >
      <div className="flex flex-wrap items-end justify-between gap-3 max-md:hidden">
        <div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.trainer.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t.trainer.timelineHint}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/courses/schedule"
            className={cn(buttonVariants({ variant: "outline", size: "default" }), "gap-1.5")}
          >
            <CalendarRange className="size-4" />
            <span>{t.trainer.navSchedule}</span>
          </Link>
          {/* „Kurs eintragen“ auch hier: darüber werden auch Vertretungen für Kolleg:innen gemeldet */}
          <Link href="/courses/log" className={cn(buttonVariants(), "gap-1.5")} data-testid="header-log-course">
            <Plus className="size-4" />
            <span>{t.shell.trainerLogCourse}</span>
          </Link>
          <PeriodControl
            value={period}
            onChange={setPeriod}
            allowedUnits={view === "calendar" ? [...CALENDAR_UNITS] : undefined}
          />
          <ViewToggle value={view} onChange={setView} />
        </div>
      </div>

      {/* Handy: Monatszeile über die ganze Breite, Liste | Kalender oben in der Kopfzeile */}
      <MobileMonthBar period={period} onChange={setPeriod} />
      <MobileHeaderActions>
        <div role="tablist" aria-label={t.trainer.viewLabel} className="inline-flex rounded-[9px] border border-border bg-card p-0.5">
          {(
            [
              { key: "list", label: t.trainer.viewList, Icon: List },
              { key: "calendar", label: t.trainer.viewWeek, Icon: CalendarDays },
            ] as const
          ).map(({ key, label, Icon }) => {
            const waiting = key === "list" && view === "calendar" ? waitingCount : 0;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                aria-label={waiting ? `${label}, ${fillTemplate(t.trainer.waitingInList, { count: waiting })}` : label}
                title={label}
                onClick={() => setView(key)}
                className={cn(
                  "relative grid size-7 place-items-center rounded-[7px]",
                  view === key ? "bg-accent text-accent-foreground" : "text-muted-foreground",
                )}
              >
                <Icon className="size-4" />
                {waiting > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-4 rounded-full bg-warning px-1 text-[10px] leading-4 font-extrabold text-card">
                    {waiting}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </MobileHeaderActions>

      <div
        className={cn(
          hasSideColumn && "grid gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_340px] min-[1100px]:items-start"
        )}
      >
      {/* Vertretungsmeldungen: rechte Spalte (unter 1100 px oben) */}
      {hasSideColumn && (
        <aside className="space-y-4 min-[1100px]:sticky min-[1100px]:top-4 min-[1100px]:order-2" data-testid="subst-side">
          <ConfirmReportsCard reports={reportsToConfirm} readOnly={readOnly} onError={setActionError} />
          <MyReportsCard reports={periodReports} selfId={actingUserId} readOnly={readOnly} onError={setActionError} />
        </aside>
      )}
      <div className="min-w-0 space-y-5 max-md:space-y-3">
      {/* Anfragen und offene Vertretungen; im Kalender (Handy) nur als Badge am Listen-Icon */}
      <div className={cn("space-y-5 empty:hidden max-md:space-y-3", view === "calendar" && "max-md:hidden")}>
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

      </div>

      {/* Filter: Trichter, Pills „Status“ (und „Firma“/„Studio“ ab zwei), Trefferzahl; rechts Liste | Kalender */}
      <div className="flex flex-wrap items-center justify-between gap-2.5" data-testid="my-courses-toolbar">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <FunnelIcon className="mr-0.5 size-4 shrink-0 text-muted-foreground" />
          <SelectPill
            testId="filter-status"
            title={t.trainer.filterStatusPill}
            placeholder={t.trainer.filterStatusPill}
            allValue="all"
            value={stateFilter ?? "all"}
            onChange={(v) => setStateFilter(v === "all" ? null : (v as StateFilter))}
            options={[
              { value: "all", label: t.trainer.filterAll, count: occurrences.length },
              { value: "open", label: t.trainer.statOpen, count: counts.open },
              { value: "planned", label: t.trainer.statusPlanned, count: counts.planned },
              { value: "done", label: t.trainer.statusCompleted, count: counts.done },
              { value: "cancelled", label: t.trainer.statusCancelled, count: counts.cancelled },
              { value: "subs", label: t.substReports.filterPill, count: counts.subs },
            ]}
          />
          {companies.length > 1 && (
            <SelectPill
              testId="filter-company"
              title={t.trainer.filterCompanyPill}
              placeholder={t.trainer.filterCompanyPill}
              allValue="all"
              value={companyFilter}
              onChange={(v) => {
                setCompanyFilter(v);
                setStudioFilter("all");
              }}
              options={[
                { value: "all", label: t.trainer.allCompanies },
                ...companies.map(([id, name]) => ({ value: id, label: name })),
              ]}
            />
          )}
          {studios.length > 1 && (
            <SelectPill
              testId="filter-studio"
              title={t.trainer.filterStudioPill}
              placeholder={t.trainer.filterStudioPill}
              allValue="all"
              value={studioFilter}
              onChange={setStudioFilter}
              options={[{ value: "all", label: t.trainer.allStudios }, ...studios.map((st) => ({ value: st.id, label: st.name }))]}
            />
          )}
          <span className="ml-auto pl-2 text-[13px] text-muted-foreground tabular-nums md:ml-1">
            {loading ? "–" : fillTemplate(visible.length === 1 ? t.trainer.coursesCountOne : t.trainer.coursesCount, { count: visible.length })}
          </span>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl bg-destructive-bg px-4 py-3 text-sm text-destructive">{actionError}</div>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      ) : view === "calendar" ? (
        <>
          <div className="space-y-3 max-md:hidden">
            <CalendarLegend studios={studios} studioId={studioFilter} onStudio={setStudioFilter} audience="trainer" />
            {period.unit !== "custom" && (
              <CourseCalendar
                testId="trainer-week-grid"
                unit={period.unit === "day" || period.unit === "week" ? period.unit : "month"}
                days={weekDays}
                entries={calendarEntries}
                studios={calendarStudios}
                onOpen={setOpenKey}
                onOpenDay={setDayOpen}
                monthTwoLines
              />
            )}
          </div>
          <MobileMonthCalendar days={weekDays} items={visible} onOpen={setOpenKey} todayIso={todayIso} />
        </>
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
            <section className="space-y-2 max-md:hidden">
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
          {!stateFilter && toConfirm.length > 0 && (
            <MobileConfirmBlock
              items={toConfirm}
              actions={rowActions}
              onOpen={setOpenKey}
              canQuickConfirm={(item) => quickConfirmable.includes(item)}
              allCount={quickConfirmable.length}
              onAll={markAllGiven}
              allBusy={logAll.isPending}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-sm font-extrabold max-md:hidden">
              {stateFilter === "subs"
                ? t.substReports.filterPill
                : stateFilter
                  ? stateLabel[stateFilter]
                  : t.trainer.allCoursesInPeriod}
            </h2>
            {listControls}
          </div>
          {listRest.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border bg-card p-5 text-center text-sm text-muted-foreground" data-testid="list-empty">
              {containsToday ? (direction === "next" ? t.trainer.emptyNext : t.trainer.emptyPast) : t.trainer.emptyPeriod}
            </p>
          ) : (
            <>
              <div className="space-y-6 max-md:hidden">{renderTimeline(listRest, "")}</div>
              <MobileDayList items={listRest} todayIso={todayIso} actions={rowActions} onOpen={setOpenKey} />
            </>
          )}
        </div>
      )}

      </div>
      </div>

      <Drawer
        open={!!dayOpen}
        onClose={() => setDayOpen(null)}
        title={
          dayOpen
            ? `${dayOpen === todayIso ? `${t.courseCalendar.today}, ` : ""}${calendarDayTitleLong(dayOpen)}`
            : ""
        }
        description={dayOpen ? coursesCountLabel(dayEntries.length) : undefined}
      >
        {dayOpen && (
          <div className="space-y-5">
            <CalendarDayList
              entries={dayEntries}
              studios={calendarStudios}
              onOpen={(key) => {
                setDayOpen(null);
                setOpenKey(key);
              }}
            />
            {period.unit !== "day" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPeriod(periodContaining("day", new Date(`${dayOpen}T12:00:00`)));
                  setDayOpen(null);
                }}
              >
                {t.courseCalendar.openInDayView}
              </Button>
            )}
          </div>
        )}
      </Drawer>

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
          <CourseDetail
            key={openItem.key}
            item={openItem}
            actions={{
              ...rowActions,
              onSubstitute: (item) => {
                setOpenKey(null);
                handleSubstitute(item);
              },
              onWasSubstituted: (item) => {
                setOpenKey(null);
                setWasSubTarget(wasSubstitutedTarget(item));
              },
            }}
          />
        )}
      </Drawer>

      <SubstitutionRequestDrawer
        item={subDrawerItem}
        currentUserId={actingUserId ?? ""}
        onClose={() => setSubDrawerItem(null)}
      />
      <WasSubstitutedDrawer target={wasSubTarget} onClose={() => setWasSubTarget(null)} />
    </div>
  );
}

const OCCURRENCE_TONE: Record<OccurrenceState, CalendarTone> = {
  open: "overdue",
  planned: "planned",
  done: "completed",
  cancelled: "cancelled",
  away: "planned",
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * Termin als Kalendereintrag. Zeile 2 zeigt statt des eigenen Namens „mit …“ (Team Teach), „für …“
 * (Vertretung) oder das Studio.
 */
function occurrenceEntry(item: WeekSlotOccurrence): CalendarEntry {
  const s = item.session;
  const state = occurrenceState(item);
  const subFor =
    item.incomingAcceptedSubstitution?.original_trainer_name ?? (s?.is_substitution ? s.scheduled_trainer_name : null);
  const partner = s?.team_teach_lead_name ?? s?.team_teach_partner_name ?? (!s ? item.planPartnerName : null);
  const away = state === "away";
  const who = away
    ? [stateLabel.away, item.outgoingSubstitution?.substitute_trainer_name].filter(Boolean).join(": ")
    : subFor
      ? fillTemplate(t.courseCalendar.for, { name: firstName(subFor) })
      : partner
        ? fillTemplate(t.courseCalendar.with, { names: firstName(partner) })
        : item.slot.studio_name;
  const name = slotName(item.slot) || t.trainer.adHocBadge;
  const start = formatTimeShort(item.slot.start_time);
  const end = formatTimeShort(item.slot.end_time);
  const tn = s?.participant_count ?? null;
  return {
    key: item.key,
    date: item.isoDate,
    start,
    end,
    studioId: item.slot.studio_id,
    studioName: item.slot.studio_name,
    name,
    who,
    accentKey: item.slot.course_type_id ?? s?.id ?? "special",
    tone: OCCURRENCE_TONE[state],
    struck: state === "cancelled",
    substitution: !!subFor || away,
    pendingSubstitution: item.outgoingSubstitution?.status === "pending",
    participants: tn,
    tooltip: [
      `${start}–${end} ${name} · ${item.slot.studio_name}`,
      partner ? fillTemplate(t.trainer.teamTeachWith, { name: partner }) : null,
      subFor ? `${t.trainer.substitutionFor} ${subFor}` : null,
      `${stateLabel[state]}${tn != null ? ` · ${fillTemplate(t.trainer.participantsShort, { count: tn })}` : ""}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

/** Die URL ändert sich hier nicht ohne Navigation: kein Abo nötig. */
const noSubscribe = () => () => {};

/**
 * Offene Vertretungen anderer: „Übernehmen“, wer zuerst klickt, bekommt den Kurs. Die Liste zeigt,
 * was zum eigenen Filter passt; darunter eine dezente Zeile „N weitere passen nicht zu deinem
 * Filter – anzeigen“ (gedimmt mit Grund, auch mit „Kann nicht“ ausgeblendete mit „Wieder zeigen“).
 * Formate außerhalb der Vereinbarung liefert der Server gar nicht. „Filter“ öffnet denselben Filter
 * wie im Profil.
 */
function OpenSubstitutionsPanel({ onError }: { onError: (message: string | null) => void }) {
  const { visible, hidden, declinedIds } = useVisibleOpenSubstitutions();
  const take = useTakeOpenSubstitution();
  const setHidden = useSetOpenSubstitutionHidden();
  const pushToast = useToastStore((s) => s.push);
  const readOnly = Boolean(useViewedPerson());
  // null = automatisch: zu, außer der Link zeigt auf eine der übrigen Ausschreibungen.
  const [showMoreChoice, setShowMore] = useState<boolean | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  // ?open=<id> (Benachrichtigung, Kurzlink /v/<code>): Ausschreibung hervorheben, ggf. aufklappen.
  const focusId = useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(window.location.search).get("open"),
    () => null,
  );
  const showMore = showMoreChoice ?? (!!focusId && hidden.some((o) => o.id === focusId));
  const O = t.notify.openSubs;
  const focusDone = useRef(false);
  useEffect(() => {
    if (!focusId || focusDone.current) return;
    const el = document.querySelector(`[data-open-sub-id="${CSS.escape(focusId)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    focusDone.current = true;
  }, [focusId, visible, hidden, showMore]);
  if (visible.length === 0 && hidden.length === 0) return null;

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

  function decline(o: (typeof visible)[number]) {
    setHidden.mutate(
      { id: o.id, hidden: true },
      {
        onSuccess: () =>
          pushToast({
            title: fillTemplate(O.cantDone, { course: `${o.course_type_name} ${formatShortDayMonth(o.date)}` }),
            action: { label: O.undo, onClick: () => setHidden.mutate({ id: o.id, hidden: false }) },
          }),
      }
    );
  }

  const row = (o: (typeof visible)[number], off: boolean) => {
    const declined = declinedIds.has(o.id);
    return (
      <li
        key={o.id}
        className={cn(
          "grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 max-md:px-3",
          off && "opacity-60",
          o.id === focusId && "bg-accent/60",
        )}
        data-testid="open-substitution"
        data-matches={off ? "false" : "true"}
        data-open-sub-id={o.id}
        data-focused={o.id === focusId ? "true" : undefined}
      >
        <div>
          <div className="font-heading text-base font-extrabold tabular-nums max-md:text-sm">{formatTimeShort(o.start_time)}</div>
          <div className="text-xs text-muted-foreground">{formatShortDayMonth(o.date)}</div>
        </div>
        <div className="min-w-0">
          <p className="truncate font-bold max-md:text-sm">
            {o.course_type_name} · {o.studio_name}
            {o.audience === "studio" && <RundfrageBadge className="ml-2" />}
          </p>
          <p className="truncate text-[13px] text-muted-foreground max-md:text-xs">
            {fillTemplate(t.openSubs.from, { name: o.original_trainer_name, company: o.company_name })}
            {o.notes ? ` · ${o.notes}` : ""}
            {off ? ` · ${openSubReasonLabel(o, declined)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {declined ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={setHidden.isPending}
              onClick={() => setHidden.mutate({ id: o.id, hidden: false })}
              className="text-muted-foreground"
              data-testid="open-substitution-show-again"
            >
              {O.showAgain}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={setHidden.isPending}
              onClick={() => decline(o)}
              aria-label={O.cant}
              className="gap-1.5 max-md:size-8 max-md:px-0"
              data-testid="open-substitution-cant"
            >
              <X className="size-3.5" />
              <span className="max-md:sr-only">{O.cant}</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={take.isPending}
            onClick={() => handleTake(o.id)}
            aria-label={t.openSubs.take}
            className="gap-1.5 max-md:size-8 max-md:px-0"
          >
            <Check className="size-3.5" />
            <span className="max-md:sr-only">{t.openSubs.take}</span>
          </Button>
        </div>
      </li>
    );
  };

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="open-substitutions">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3 max-md:px-3 max-md:py-2.5">
        <h2 className="min-w-0 flex-1 font-heading text-base font-bold max-md:text-sm">{t.openSubs.panelTitle}</h2>
        <span className="rounded-md bg-link-500/12 px-2 text-[12.5px] font-bold text-link-600 dark:text-link-400" data-testid="open-substitutions-count">
          {visible.length}
        </span>
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setFilterOpen(true)}
            className="gap-1.5 text-muted-foreground"
            data-testid="open-substitutions-filter"
          >
            <SlidersHorizontal className="size-3.5" />
            {O.filter}
          </Button>
        )}
      </div>
      {visible.length > 0 ? (
        <ul className="divide-y divide-border/60">{visible.map((o) => row(o, false))}</ul>
      ) : (
        <p className="px-4 py-4 text-sm text-muted-foreground">{O.noneMatching}</p>
      )}
      {showMore && hidden.length > 0 && (
        <ul className="divide-y divide-border/60 border-t border-border/60" data-testid="open-substitutions-hidden">
          {hidden.map((o) => row(o, true))}
        </ul>
      )}
      <OpenSubMoreToggle
        hidden={hidden}
        declinedIds={declinedIds}
        open={showMore}
        onToggle={() => setShowMore(!showMore)}
        className="border-t border-border/60 px-4 py-2 max-md:px-3"
      />
      <p className="px-4 pt-1 pb-3 text-[13px] text-muted-foreground max-md:hidden">{t.openSubs.panelHint}</p>
      <OpenSubFilterDrawer open={filterOpen} onClose={() => setFilterOpen(false)} />
    </section>
  );
}

/* ── Handy ─────────────────────────────────────────────────────────────────────────────── */

/**
 * Monatszeile fürs Handy über die ganze Breite: Pfeile außen, Monat mittig als großes Tippziel;
 * Tippen öffnet ein Sheet mit dem Monatsraster (Jahr mit ‹ › wechseln). Nur für Monatszeiträume.
 * Prototyp: design/prototypes/trainer-mobil.html.
 */
function MobileMonthBar({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  const [open, setOpen] = useState(false);
  const now = new Date();
  const shown = new Date(now.getFullYear(), now.getMonth() + (period.unit === "month" ? period.offset : 0), 1);
  const [year, setYear] = useState(shown.getFullYear());
  const monthIso = `${shown.getFullYear()}-${String(shown.getMonth() + 1).padStart(2, "0")}-01`;
  const toOffset = (y: number, m: number) => (y - now.getFullYear()) * 12 + (m - now.getMonth());

  return (
    <div className="flex items-center gap-1.5 md:hidden" data-testid="mobile-month-bar">
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={t.period.prevMonth}
        onClick={() => onChange({ unit: "month", offset: toOffset(shown.getFullYear(), shown.getMonth() - 1) })}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${t.period.pickMonth}: ${formatMonth(monthIso)}`}
        onClick={() => {
          setYear(shown.getFullYear());
          setOpen(true);
        }}
        className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-border bg-card font-heading text-sm font-extrabold tabular-nums"
        data-testid="mobile-month-label"
      >
        {formatMonth(monthIso)}
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={t.period.nextMonth}
        onClick={() => onChange({ unit: "month", offset: toOffset(shown.getFullYear(), shown.getMonth() + 1) })}
      >
        <ChevronRight className="size-4" />
      </Button>
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={t.period.pickMonth}
        footer={
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={() => {
              onChange({ unit: "month", offset: 0 });
              setOpen(false);
            }}
          >
            {t.dateInput.thisMonth}
          </Button>
        }
      >
        <div className="flex items-center justify-between">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t.period.prevYear} onClick={() => setYear(year - 1)}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="font-heading text-base font-extrabold tabular-nums">{year}</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t.period.nextYear} onClick={() => setYear(year + 1)}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {t.period.months.map((name, i) => {
            const active = year === shown.getFullYear() && i === shown.getMonth();
            const current = year === now.getFullYear() && i === now.getMonth();
            return (
              <button
                key={name}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onChange({ unit: "month", offset: toOffset(year, i) });
                  setOpen(false);
                }}
                className={cn(
                  "relative h-11 rounded-xl border text-sm font-semibold",
                  active ? PILL_ACTIVE : "border-border bg-card hover:bg-muted",
                )}
              >
                {name.slice(0, 3)}
                {current && <span className="absolute bottom-1.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-primary" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
}

/** Zustand als kleines Zeichen rechts in der Handy-Zeile. */
function MobileStateMark({ state }: { state: OccurrenceState }) {
  if (state === "done") {
    return (
      <span className="grid size-7 place-items-center text-success" title={stateLabel.done}>
        <Check className="size-4" aria-label={stateLabel.done} />
      </span>
    );
  }
  return <StatePill state={state} className="text-[11px]" />;
}

/** Kompakte Zeile fürs Handy: Farbbalken, Zeit, Kurs, Studio; Tippen öffnet das Kursdetail. */
function MobileRow({
  item,
  onOpen,
  trailing,
}: {
  item: WeekSlotOccurrence;
  onOpen: (key: string) => void;
  trailing?: React.ReactNode;
}) {
  const state = occurrenceState(item);
  const accent = getCourseTypeAccent(item.slot.course_type_id ?? item.session?.id ?? "special");
  const tn = item.session?.participant_count;
  const meta = [
    item.slot.studio_name,
    item.reportTag ?? null,
    item.reportWait ?? null,
    !item.report && (item.incomingAcceptedSubstitution || item.session?.is_substitution) ? t.trainer.substitutionBadge : null,
    item.session && !item.session.course_plan_slot_id ? t.trainer.adHocBadge : null,
    tn != null ? fillTemplate(t.trainer.participantsShort, { count: tn }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex items-stretch" data-testid="mobile-course-row">
      <button
        type="button"
        onClick={() => onOpen(item.key)}
        className="grid min-w-0 flex-1 grid-cols-[4px_2.75rem_minmax(0,1fr)] items-center gap-x-2.5 py-2.5 pr-1 text-left"
      >
        <span className={cn("h-full min-h-9 rounded-r-sm", accent.dot)} aria-hidden="true" />
        <span className="font-heading text-[13px] leading-tight font-extrabold tabular-nums">
          {formatTimeShort(item.slot.start_time)}
          <span className="block font-sans text-[11px] font-semibold text-muted-foreground">
            {formatTimeShort(item.slot.end_time)}
          </span>
        </span>
        <span className="min-w-0">
          <span
            className={cn(
              "block truncate font-heading text-sm leading-tight font-bold",
              (state === "cancelled" || item.reportAway) && "line-through decoration-muted-foreground"
            )}
          >
            {slotName(item.slot) || t.trainer.adHocBadge}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{meta}</span>
        </span>
      </button>
      <span className="flex shrink-0 items-center gap-1 pr-2.5 pl-1">{trailing ?? <MobileStateMark state={state} />}</span>
    </li>
  );
}

/** Tag als Überschrift, darunter die Kurse des Tages; Reihenfolge wie übergeben. */
function MobileDayList({
  items,
  todayIso,
  onOpen,
}: {
  items: WeekSlotOccurrence[];
  todayIso: string;
  actions: RowActions;
  onOpen: (key: string) => void;
}) {
  const days = Array.from(new Set(items.map((i) => i.isoDate)));
  return (
    <div className="space-y-3 md:hidden" data-testid="mobile-course-list">
      {days.map((iso) => {
        const list = items.filter((i) => i.isoDate === iso);
        const weekday = getIsoWeekday(iso) as keyof typeof t.plans.weekdaysShort;
        const isToday = iso === todayIso;
        return (
          <section key={iso}>
            <h3
              className={cn(
                "mb-1.5 flex items-baseline justify-between px-0.5 font-heading text-[13px] font-extrabold",
                isToday && "text-primary"
              )}
            >
              <span>
                {isToday ? `${t.trainer.today} · ` : ""}
                {t.plans.weekdaysShort[weekday]} {formatShortDayMonth(iso)}
              </span>
              <span className="font-sans text-xs font-semibold text-muted-foreground">
                {fillTemplate(list.length === 1 ? t.trainer.coursesCountOne : t.trainer.coursesCount, { count: list.length })}
              </span>
            </h3>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {list.map((item) => (
                <MobileRow key={item.key} item={item} onOpen={onOpen} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/**
 * „Zu bestätigen“ fürs Handy: je Kurs drei Icons (Vertreten, Ausgefallen, Gegeben). Der Haken
 * bestätigt direkt, wenn nichts weiter nötig ist; sonst (TN-Pflicht, Kursart, Team Teach) öffnet
 * er das Kursdetail mit den Feldern.
 */
function MobileConfirmBlock({
  items,
  actions,
  onOpen,
  canQuickConfirm,
  allCount,
  onAll,
  allBusy,
}: {
  items: WeekSlotOccurrence[];
  actions: RowActions;
  onOpen: (key: string) => void;
  canQuickConfirm: (item: WeekSlotOccurrence) => boolean;
  allCount: number;
  onAll: () => void;
  allBusy: boolean;
}) {
  return (
    <section
      className="overflow-hidden rounded-xl border border-border bg-card md:hidden"
      data-testid="mobile-confirm-block"
    >
      <div className="flex items-center gap-1.5 px-3 pt-2.5 pb-1 font-heading text-[13px] font-extrabold text-primary">
        <Clock className="size-4" />
        <span>
          {t.trainer.sectionToConfirm} · {items.length}
        </span>
        <span className="flex-1" />
        {allCount > 1 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={allBusy}
            onClick={onAll}
            aria-label={fillTemplate(t.bulk.markGiven, { count: allCount })}
            className="h-7 gap-1 border-transparent bg-success-bg px-2 text-xs text-success hover:bg-success-bg/80 hover:text-success"
          >
            <Check className="size-3.5" />
            {t.trainer.confirmAll}
          </Button>
        )}
      </div>
      <ul className="divide-y divide-dashed divide-warning/25">
        {items.map((item) => {
          const canSubstitute = !item.session && !item.incomingAcceptedSubstitution;
          return (
            <MobileRow
              key={item.key}
              item={item}
              onOpen={onOpen}
              trailing={
                <>
                  {canSubstitute && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={actions.busy}
                      onClick={() => actions.onSubstitute(item)}
                      aria-label={t.trainer.markSubstituted}
                      title={t.trainer.markSubstituted}
                      className="text-link-600 dark:text-link-400"
                    >
                      <Repeat className="size-4" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={actions.busy}
                    onClick={() => actions.onCancel(item)}
                    aria-label={t.trainer.markCancelled}
                    title={t.trainer.markCancelled}
                    className="text-muted-foreground"
                  >
                    <XCircle className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    disabled={actions.busy}
                    onClick={() =>
                      canQuickConfirm(item)
                        ? void actions.onConfirm(item, { participants: null, courseTypeId: null, partnerId: null })
                        : onOpen(item.key)
                    }
                    aria-label={t.trainer.markCompleted}
                    title={t.trainer.markCompleted}
                    className="bg-success-bg text-success hover:bg-success-bg/80"
                  >
                    <Check className="size-4" />
                  </Button>
                </>
              }
            />
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Kalender fürs Handy: Monat als Raster Mo–So mit einem Farbpunkt je Kurs (oranger Ring = zu
 * bestätigen), heute umrandet. Tippen auf einen Tag listet dessen Kurse darunter.
 */
function MobileMonthCalendar({
  days,
  items,
  onOpen,
  todayIso,
}: {
  days: { weekday: number; isoDate: string; isToday: boolean }[];
  items: WeekSlotOccurrence[];
  onOpen: (key: string) => void;
  todayIso: string;
}) {
  const inRange = days.some((d) => d.isoDate === todayIso);
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked && days.some((d) => d.isoDate === picked) ? picked : inRange ? todayIso : days[0].isoDate;
  const lead = days[0].weekday - 1;
  const dayItems = items.filter((i) => i.isoDate === selected);
  const weekday = getIsoWeekday(selected) as keyof typeof t.plans.weekdaysShort;
  return (
    <div className="space-y-3 md:hidden" data-testid="mobile-month-calendar">
      <div className="grid grid-cols-7 gap-1">
        {[1, 2, 3, 4, 5, 6, 7].map((wd) => (
          <span key={wd} className="pb-0.5 text-center text-[10.5px] font-bold tracking-wide text-muted-foreground uppercase">
            {t.plans.weekdaysShort[wd as keyof typeof t.plans.weekdaysShort]}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {days.map((day) => {
          const list = items.filter((i) => i.isoDate === day.isoDate);
          const isSel = day.isoDate === selected;
          return (
            <button
              key={day.isoDate}
              type="button"
              aria-pressed={isSel}
              aria-label={`${formatShortDayMonth(day.isoDate)}, ${fillTemplate(list.length === 1 ? t.trainer.coursesCountOne : t.trainer.coursesCount, { count: list.length })}`}
              onClick={() => setPicked(day.isoDate)}
              className={cn(
                "flex aspect-[1/1.1] flex-col items-center gap-1 rounded-lg border bg-card pt-1.5 font-heading text-xs font-bold tabular-nums",
                isSel ? PILL_ACTIVE : day.isToday ? "border-primary" : "border-transparent"
              )}
            >
              {Number(day.isoDate.slice(8))}
              <span className="flex flex-wrap justify-center gap-0.5 px-0.5">
                {list.slice(0, 4).map((item) => (
                  <span
                    key={item.key}
                    className={cn(
                      "size-1.5 rounded-full",
                      getCourseTypeAccent(item.slot.course_type_id ?? item.session?.id ?? "special").dot,
                      occurrenceState(item) === "open" && "ring-[1.5px] ring-warning"
                    )}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <section>
        <h3 className={cn("mb-1.5 px-0.5 font-heading text-[13px] font-extrabold", selected === todayIso && "text-primary")}>
          {selected === todayIso ? `${t.trainer.today} · ` : ""}
          {t.plans.weekdaysShort[weekday]} {formatShortDayMonth(selected)}
        </h3>
        {dayItems.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-card p-4 text-center text-sm text-muted-foreground">
            {t.plans.noCoursesOnDay}
          </p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {dayItems.map((item) => (
              <MobileRow key={item.key} item={item} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
