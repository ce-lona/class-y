"use client";

import { Fragment, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  CircleX,
  Clock,
  Download,
  FileText,
  Hand,
  MapPin,
  PenLine,
  Receipt,
  Repeat,
  X,
  type LucideIcon,
} from "lucide-react";
import { OpenSubMoreToggle, RundfrageBadge, openSubReasonLabel } from "@/components/notifications/open-sub-more";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { BillingStatusBadge } from "@/components/billing-status-badge";
import { downloadBillingDocumentPdf } from "@/components/billing/billing-pdf";
import { ContractAcceptanceDrawer } from "@/components/contract-acceptance-drawer";
import { CourseTypeIcon } from "@/components/course-type-icon";
import { CommentDrawer, lateHint } from "@/components/my-billing-documents-panel";
import { Kitty, timeOfDay, type TimeOfDay } from "@/components/overview/home-illustrations";
import { useActingProfile } from "@/hooks/useProfile";
import { useRespondTeamTeach } from "@/hooks/useCourseSessions";
import {
  useRespondSubstitution,
  useSetOpenSubstitutionHidden,
  useTakeOpenSubstitution,
} from "@/hooks/useSubstitutions";
import { useApproveBillingDocument } from "@/hooks/useCreditNotes";
import { courseName, occurrenceTimes, weekdayShort, type TrainerHome } from "@/hooks/useTrainerHome";
import type { MyOccurrence } from "@/lib/myCourseOccurrences";
import { formatEuro, formatMonth } from "@/lib/billingExport";
import { masterDataGapLabels, type MyBillingDocument } from "@/lib/creditNotes";
import type { MyContract } from "@/lib/contracts";
import { fillTemplate, formatDateDE, formatShortDayMonth, formatTimeShort, getCourseTypeAccent } from "@/lib/format";
import { isoWeek } from "@/lib/period";
import { cn } from "@/lib/utils";
import { useToastStore } from "@/store/toastStore";
import { t } from "@/i18n";

/** So viele Kurse zum Bestätigen stehen direkt im Block, der Rest über Meine Kurse. */
const CONFIRM_SHOWN = 5;

const noopSubscribe = () => () => {};
function useTimeOfDay(): TimeOfDay | null {
  return useSyncExternalStore(noopSubscribe, () => timeOfDay(), () => null);
}

/** Text aus i18n mit {platzhaltern}; die eingesetzten Werte werden fett. */
function rich(template: string, values: Record<string, string | number>): ReactNode {
  return template.split(/(\{\w+\})/g).map((part, i) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return key && key in values ? <b key={i} className="font-bold text-foreground">{values[key]}</b> : <Fragment key={i}>{part}</Fragment>;
  });
}

function accentKey(o: MyOccurrence): string {
  return o.session?.course_type_id ?? o.slot.course_type_id ?? courseName(o);
}

/** „in 5 Std. 50 Min.“, „in 20 Min.“, „morgen“, „Do 03.12.“ */
function countdown(start: Date, now: Date, todayIso: string, isoDate: string): string {
  const M = t.trainerHome.mobile;
  if (isoDate !== todayIso) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    return isoDate === tomorrowIso ? M.tomorrow : `${weekdayShort(isoDate)} ${formatShortDayMonth(isoDate)}`;
  }
  const minutes = Math.max(0, Math.round((start.getTime() - now.getTime()) / 60000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? fillTemplate(M.inHours, { h, min: m }) : fillTemplate(M.inMinutes, { min: m });
}

function dayLabel(isoDate: string, todayIso: string): string {
  return isoDate === todayIso ? t.trainerHome.mobile.today : `${weekdayShort(isoDate)} ${formatShortDayMonth(isoDate)}`;
}

function SectionHead({ title, meta, children }: { title: string; meta?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mt-5 mb-2 flex min-h-6 items-center gap-1.5 px-0.5">
      <h2 className="font-heading text-[15px] font-extrabold">{title}</h2>
      {meta}
      <span className="flex-1" />
      {children}
    </div>
  );
}

function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-primary">
      {children}
      <ChevronRight className="size-4" aria-hidden="true" />
    </Link>
  );
}

/** Zeile mit farbigem Balken links (Kursart), Zeit, Titel/Untertitel und Aktionen rechts. */
function Row({
  accent,
  icon,
  time,
  timeSub,
  title,
  sub,
  children,
  className,
  testId,
}: {
  accent?: string;
  icon?: LucideIcon;
  time?: string;
  timeSub?: string;
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
  className?: string;
  testId?: string;
}) {
  const Icon = icon;
  return (
    <li className={cn("flex min-h-[54px] items-center gap-2.5 px-3 py-2", className)} data-testid={testId}>
      {accent ? (
        <span className={cn("h-8 w-1 shrink-0 rounded-full", getCourseTypeAccent(accent).dot)} aria-hidden="true" />
      ) : Icon ? (
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-primary">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      ) : null}
      {time && (
        <span className="w-11 shrink-0 text-sm leading-tight font-bold tabular-nums">
          {time}
          {timeSub && <small className="block text-[11.5px] font-normal text-muted-foreground">{timeSub}</small>}
        </span>
      )}
      <span className="min-w-0 flex-1 leading-snug">
        <span className="block truncate text-sm font-bold">{title}</span>
        {sub && <span className="block truncate text-[12.5px] text-muted-foreground">{sub}</span>}
      </span>
      {children && <span className="flex shrink-0 items-center gap-1.5">{children}</span>}
    </li>
  );
}

function GroupLabel({ icon: Icon, children, action }: { icon: LucideIcon; children: ReactNode; action?: ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 px-3 pt-2.5 pb-1 text-[12px] font-bold text-primary">
      <Icon className="size-3.5" aria-hidden="true" />
      {children}
      <span className="flex-1" />
      {action}
    </p>
  );
}

const iconBtn = "size-9 rounded-lg";

/**
 * Start-Tab der Trainer:innen am Handy (/home): nächster Kurs, „Zu erledigen“, Woche als Streifen,
 * offene Vertretungen und Abrechnung. Prototyp: design/prototypes/trainer-start-mobil.html (Leiste B).
 */
export function TrainerHomeMobile({ home }: { home: TrainerHome }) {
  const H = t.trainerHome;
  const M = H.mobile;
  const tod = useTimeOfDay();
  const { data: profile } = useActingProfile();
  const respondTeamTeach = useRespondTeamTeach();
  const respondSub = useRespondSubstitution();
  const takeOpen = useTakeOpenSubstitution();
  const setHidden = useSetOpenSubstitutionHidden();
  const pushToast = useToastStore((s) => s.push);
  const approve = useApproveBillingDocument();
  const {
    now,
    todayIso,
    weekDays,
    stateOf,
    toConfirm,
    quickConfirmable,
    confirmables,
    pendingIncoming,
    invites,
    pendingOffers,
    gapContracts,
    reconsentContracts,
    openDocuments,
    weekItems,
    nextCourse,
    afterNext,
    openSubs,
    hiddenSubs,
    declinedIds,
    monthLabel,
    plannedCount,
    plannedAmount,
    lastDocument,
    busy,
    error,
    notice,
    run,
    setState,
    confirmAll,
  } = home;

  const [selDay, setSelDay] = useState(todayIso);
  const [showHidden, setShowHidden] = useState(false);
  const [courseSheet, setCourseSheet] = useState(false);
  const [docSheet, setDocSheet] = useState<MyBillingDocument | null>(null);
  const [commenting, setCommenting] = useState<MyBillingDocument | null>(null);
  const [contractDrawer, setContractDrawer] = useState<MyContract | null>(null);
  const [reconsent, setReconsent] = useState(false);
  const openContract = (c: MyContract, asReconsent = false) => {
    setReconsent(asReconsent);
    setContractDrawer(c);
  };

  const requestCount = pendingIncoming.length + invites.length;
  const otherCount =
    requestCount + pendingOffers.length + openDocuments.length + gapContracts.length + reconsentContracts.length;
  const todoCount = toConfirm.length + otherCount;

  // Begrüßung
  const firstName = profile?.full_name?.trim().split(/\s+/)[0];
  const greetTod = tod ?? "day";
  const hello = firstName ? fillTemplate(t.overviewHome.hello[greetTod], { name: firstName }) : t.overviewHome.helloNoName[greetTod];
  const helloParts: ReactNode[] = [];
  if (toConfirm.length > 0) helloParts.push(rich(toConfirm.length === 1 ? H.toConfirmOne : H.toConfirm, { count: toConfirm.length }));
  if (otherCount > 0) {
    const tpl = toConfirm.length > 0 ? (otherCount === 1 ? M.moreOne : M.more) : otherCount === 1 ? M.waitingOne : M.waiting;
    helloParts.push(rich(tpl, { count: otherCount }));
  }
  if (todoCount === 0) helloParts.push(M.allDone);

  // Nächster Kurs
  const next = nextCourse;
  const nextTimes = next ? occurrenceTimes(next) : null;
  const live = !!nextTimes && nextTimes.start <= now;
  const progress = live && nextTimes ? Math.min(100, Math.max(0, ((now.getTime() - nextTimes.start.getTime()) / (nextTimes.end.getTime() - nextTimes.start.getTime())) * 100)) : 0;
  const minutesLeft = live && nextTimes ? Math.max(0, Math.round((nextTimes.end.getTime() - now.getTime()) / 60000)) : 0;
  const durationMin = nextTimes ? Math.round((nextTimes.end.getTime() - nextTimes.start.getTime()) / 60000) : 0;

  // Woche
  const selItems = weekItems.filter((o) => o.isoDate === selDay);
  const selRequests = pendingIncoming.filter((s) => s.date === selDay);
  const visibleSubs = showHidden ? [...openSubs, ...hiddenSubs] : openSubs;
  const hiddenIds = new Set(hiddenSubs.map((s) => s.id));
  const N = t.notify.openSubs;

  return (
    <div className="mx-auto max-w-xl pb-2" data-testid="trainer-home-mobile">
      {/* Begrüßung */}
      <section className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-[22px] font-extrabold tracking-tight">{hello}</h2>
          <p className="mt-0.5 text-[14px] text-foreground/80" data-testid="trainer-home-greeting">
            {helloParts.map((part, i) => (
              <Fragment key={i}>
                {i > 0 && " "}
                {part}
              </Fragment>
            ))}
          </p>
        </div>
        {tod && <Kitty tod={tod} className="mt-1 shrink-0" />}
      </section>

      {(error || notice) && (
        <p className={cn("mt-3 text-sm", error ? "text-destructive" : "text-success")} role="status">
          {error ?? notice}
        </p>
      )}

      {/* Nächster Kurs */}
      {next && nextTimes ? (
        <button
          type="button"
          onClick={() => setCourseSheet(true)}
          data-testid="trainer-home-next"
          className={cn(
            "mt-4 block w-full rounded-2xl border p-3.5 text-left shadow-xs",
            live ? "border-success/40 bg-success-bg" : "border-border bg-card",
          )}
        >
          <span className="flex items-center text-[12px] font-bold text-muted-foreground">
            {live ? M.running : M.nextUp}
            <span className="flex-1" />
            <span className={cn("rounded-full px-2 py-0.5 text-[11.5px]", live ? "bg-success text-white" : "bg-accent text-accent-foreground")}>
              {live
                ? fillTemplate(M.minutesLeft, { min: minutesLeft })
                : countdown(nextTimes.start, now, todayIso, next.isoDate)}
            </span>
          </span>
          <span className="mt-2 flex items-center gap-3">
            <CourseTypeIcon courseTypeId={accentKey(next)} name={courseName(next)} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-heading text-[17px] font-extrabold">{courseName(next)}</span>
              <span className="flex items-center gap-1 truncate text-[13px] text-muted-foreground">
                <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                {next.slot.studio_name} ·{" "}
                {live ? fillTemplate(M.until, { time: formatTimeShort(next.slot.end_time) }) : fillTemplate(M.duration, { min: durationMin })}
              </span>
            </span>
            <span className="shrink-0 text-right font-heading text-[20px] leading-none font-extrabold tabular-nums">
              {formatTimeShort(next.slot.start_time)}
              <small className="block pt-1 text-[11.5px] font-semibold text-muted-foreground">{dayLabel(next.isoDate, todayIso)}</small>
            </span>
          </span>
          {live && (
            <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-success/20">
              <span className="block h-full rounded-full bg-success" style={{ width: `${progress}%` }} />
            </span>
          )}
          {afterNext && (
            <span className="mt-2.5 block truncate border-t border-border/60 pt-2 text-[12.5px] text-muted-foreground">
              {rich(M.afterThat, {
                course: courseName(afterNext),
                when: `${afterNext.isoDate === todayIso ? "" : `${countdown(occurrenceTimes(afterNext).start, now, todayIso, afterNext.isoDate)} `}${formatTimeShort(afterNext.slot.start_time)}`,
                studio: afterNext.slot.studio_name,
              })}
            </span>
          )}
        </button>
      ) : (
        <p className="mt-4 rounded-2xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground" data-testid="trainer-home-next">
          {M.nothingAhead}
        </p>
      )}

      {/* Zu erledigen */}
      {todoCount > 0 ? (
        <>
          <SectionHead
            title={H.todoTitle}
            meta={<span className="rounded-full bg-count-bg px-1.5 text-xs leading-[18px] font-bold text-count tabular-nums">{todoCount}</span>}
          />
          <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="trainer-home-todo">
            {toConfirm.length > 0 && (
              <>
                <GroupLabel
                  icon={Clock}
                  action={
                    confirmables.length > 1 ? (
                      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => run("all", confirmAll)}>
                        <Check className="size-3.5" aria-hidden="true" />
                        {M.confirmAll}
                      </Button>
                    ) : undefined
                  }
                >
                  {H.groupConfirm} · {toConfirm.length}
                </GroupLabel>
                <ul className="divide-y divide-border">
                  {toConfirm.slice(0, CONFIRM_SHOWN).map((o) => (
                    <Row
                      key={o.key}
                      accent={accentKey(o)}
                      time={formatTimeShort(o.slot.start_time)}
                      timeSub={dayLabel(o.isoDate, todayIso)}
                      title={courseName(o)}
                      sub={o.slot.studio_name}
                      testId="trainer-home-todo-row"
                    >
                      {quickConfirmable(o) ? (
                        <>
                          <Button
                            variant="outline"
                            size="icon-sm"
                            className={iconBtn}
                            title={H.confirmCancelled}
                            aria-label={H.confirmCancelled}
                            disabled={busy !== null}
                            onClick={() => run(o.key, () => setState(o, "cancelled"), M.markedCancelled)}
                          >
                            <CircleX className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            size="icon-sm"
                            className={iconBtn}
                            title={H.confirmGiven}
                            aria-label={H.confirmGiven}
                            disabled={busy !== null}
                            onClick={() => run(o.key, () => setState(o, "completed"), M.markedGiven)}
                          >
                            <Check className="size-4" aria-hidden="true" />
                          </Button>
                        </>
                      ) : (
                        <MoreLink href="/courses">{M.enter}</MoreLink>
                      )}
                    </Row>
                  ))}
                  {toConfirm.length > CONFIRM_SHOWN && (
                    <li className="px-3 py-2">
                      <MoreLink href="/courses">{fillTemplate(H.moreTodos, { count: toConfirm.length - CONFIRM_SHOWN })}</MoreLink>
                    </li>
                  )}
                </ul>
              </>
            )}

            {requestCount > 0 && (
              <>
                <GroupLabel icon={Hand}>{requestCount === 1 ? M.groupRequestOne : H.groupRequests}</GroupLabel>
                <ul className="divide-y divide-border">
                  {pendingIncoming.map((s) => (
                    <Row
                      key={s.id}
                      accent={s.course_type_name ?? s.id}
                      time={formatTimeShort(s.start_time)}
                      timeSub={dayLabel(s.date, todayIso)}
                      title={s.course_type_name}
                      sub={fillTemplate(M.requestFrom, { name: s.original_trainer_name })}
                    >
                      <Button
                        variant="outline"
                        size="icon-sm"
                        className={iconBtn}
                        title={t.trainer.declineSubstitution}
                        aria-label={t.trainer.declineSubstitution}
                        disabled={busy !== null}
                        onClick={() => run(s.id, () => respondSub.mutateAsync({ assignmentId: s.id, decision: "declined" }))}
                      >
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        size="icon-sm"
                        className={iconBtn}
                        title={t.trainer.acceptSubstitution}
                        aria-label={t.trainer.acceptSubstitution}
                        disabled={busy !== null}
                        onClick={() => run(s.id, () => respondSub.mutateAsync({ assignmentId: s.id, decision: "accepted" }), M.requestTaken)}
                      >
                        <Check className="size-4" aria-hidden="true" />
                      </Button>
                    </Row>
                  ))}
                  {invites.map((inv) => (
                    <Row
                      key={inv.invite_id}
                      accent={inv.course_type_name ?? inv.invite_id}
                      time={formatTimeShort(inv.start_time)}
                      timeSub={dayLabel(inv.date, todayIso)}
                      title={inv.course_type_name ?? ""}
                      sub={fillTemplate(M.teamTeachFrom, { name: inv.lead_name })}
                    >
                      <Button
                        variant="outline"
                        size="icon-sm"
                        className={iconBtn}
                        title={t.trainer.teamTeachDecline}
                        aria-label={t.trainer.teamTeachDecline}
                        disabled={busy !== null}
                        onClick={() => run(inv.invite_id, () => respondTeamTeach.mutateAsync({ inviteId: inv.invite_id, accept: false }))}
                      >
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        size="icon-sm"
                        className={iconBtn}
                        title={t.trainer.teamTeachAccept}
                        aria-label={t.trainer.teamTeachAccept}
                        disabled={busy !== null}
                        onClick={() => run(inv.invite_id, () => respondTeamTeach.mutateAsync({ inviteId: inv.invite_id, accept: true }))}
                      >
                        <Check className="size-4" aria-hidden="true" />
                      </Button>
                    </Row>
                  ))}
                </ul>
              </>
            )}

            {gapContracts.length + reconsentContracts.length + openDocuments.length + pendingOffers.length > 0 && (
              <>
                <GroupLabel icon={FileText}>{M.groupBilling}</GroupLabel>
                <ul className="divide-y divide-border">
                  {gapContracts.map((c) => (
                    <Row
                      key={`gap-${c.id}`}
                      icon={AlertTriangle}
                      title={masterDataGapLabels(c.master_data_gaps)}
                      sub={fillTemplate(gapContracts.length > 1 ? M.gapHintCompany : M.gapHint, { company: c.company_name })}
                      testId="trainer-home-gap"
                    >
                      <Button size="sm" variant="outline" onClick={() => openContract(c)}>
                        {H.missingDataAction}
                      </Button>
                    </Row>
                  ))}
                  {reconsentContracts.map((c) => (
                    <Row
                      key={`reconsent-${c.id}`}
                      icon={FileText}
                      title={H.reconsent}
                      sub={fillTemplate(H.reconsentHint, { company: c.company_name })}
                      testId="trainer-home-reconsent"
                    >
                      <Button size="sm" variant="outline" onClick={() => openContract(c, true)}>
                        {H.reconsentAction}
                      </Button>
                    </Row>
                  ))}
                  {openDocuments.map((d) => (
                    <Row
                      key={d.id}
                      icon={Receipt}
                      title={fillTemplate(d.kind === "statement" ? M.statement : H.creditNote, { month: formatMonth(d.month.slice(0, 7)) })}
                      sub={[
                        d.review_due ? fillTemplate(H.creditNoteHint, { date: formatDateDE(d.review_due) }) : null,
                        formatEuro(Number(d.gross)),
                        lateHint(d),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    >
                      <Button size="sm" variant="outline" onClick={() => setDocSheet(d)}>
                        {H.creditNoteAction}
                      </Button>
                    </Row>
                  ))}
                  {pendingOffers.map((c) => (
                    <Row key={c.id} icon={PenLine} title={M.offerTitle} sub={fillTemplate(H.offer, { company: c.company_name })}>
                      <Button size="sm" variant="outline" onClick={() => openContract(c)}>
                        {H.offerAction}
                      </Button>
                    </Row>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      ) : (
        <section
          className="mt-5 flex items-center gap-3 rounded-xl border border-success/30 bg-success-bg px-3.5 py-3"
          data-testid="trainer-home-todo"
        >
          <span className="grid size-8 place-items-center rounded-full bg-success text-white">
            <Check className="size-4" aria-hidden="true" />
          </span>
          <span className="text-sm leading-snug">
            <b className="block font-heading">{H.todoEmptyTitle}</b>
            <span className="text-muted-foreground">{H.todoEmptyText}</span>
          </span>
        </section>
      )}

      {/* Diese Woche */}
      <SectionHead title={H.weekTitle} meta={<span className="text-[12.5px] text-muted-foreground">{fillTemplate(H.weekMeta, { week: isoWeek(now) })}</span>}>
        <MoreLink href="/courses">{H.allCourses}</MoreLink>
      </SectionHead>
      <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="trainer-home-week">
        <div className="grid grid-cols-7 gap-0.5 border-b border-border/60 p-1.5">
          {weekDays.map((day) => {
            const items = weekItems.filter((o) => o.isoDate === day);
            const requests = pendingIncoming.filter((s) => s.date === day);
            const isToday = day === todayIso;
            const selected = day === selDay;
            return (
              <button
                key={day}
                type="button"
                aria-pressed={selected}
                aria-label={fillTemplate(M.dayAria, { day: `${weekdayShort(day)} ${formatShortDayMonth(day)}`, count: items.length })}
                onClick={() => setSelDay(day)}
                className={cn(
                  "flex flex-col items-center gap-0.5 rounded-lg py-1.5",
                  selected ? "bg-accent text-accent-foreground" : day < todayIso && "opacity-60",
                )}
              >
                <span className="text-[11px] font-semibold text-muted-foreground">{weekdayShort(day)}</span>
                <span className={cn("grid size-7 place-items-center rounded-full text-sm font-bold tabular-nums", isToday && "bg-primary text-primary-foreground")}>
                  {Number(day.slice(8))}
                </span>
                <span className="flex h-2 items-center gap-0.5">
                  {items.slice(0, 3).map((o) => (
                    <i
                      key={o.key}
                      className={cn(
                        "block size-1.5 rounded-full",
                        getCourseTypeAccent(accentKey(o)).dot,
                        stateOf(o) === "open" && "ring-2 ring-warning",
                        ["away", "cancelled"].includes(stateOf(o)) && "opacity-40",
                      )}
                    />
                  ))}
                  {requests.slice(0, 1).map((s) => (
                    <i key={s.id} className="block size-1.5 rounded-full border border-dashed border-tag-lavender" />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <ul className="divide-y divide-border/60">
          {selItems.length === 0 && selRequests.length === 0 && (
            <li className="px-3 py-4 text-center text-sm text-muted-foreground">{fillTemplate(M.dayFree, { day: dayLabel(selDay, todayIso) })}</li>
          )}
          {selItems.map((o) => {
            const st = stateOf(o);
            const subFor = o.incomingAcceptedSubstitution?.original_trainer_name ?? (o.session?.is_substitution ? o.session.scheduled_trainer_name : null);
            return (
              <Row
                key={o.key}
                accent={accentKey(o)}
                time={formatTimeShort(o.slot.start_time)}
                title={<span className={cn(st === "cancelled" && "line-through")}>{courseName(o)}</span>}
                sub={subFor ? `${o.slot.studio_name} · ${fillTemplate(M.forName, { name: subFor })}` : o.slot.studio_name}
                className={cn((st === "away" || st === "cancelled") && "opacity-60")}
                testId="trainer-home-week-course"
              >
                {subFor && <StateMark icon={Repeat} label={fillTemplate(H.iconSubFor, { name: subFor })} className="text-tag-lavender" />}
                {st === "open" && <StateMark icon={Clock} label={H.iconToConfirm} className="text-warning" />}
                {st === "done" && <StateMark icon={Check} label={H.iconDone} className="text-success" />}
                {st === "cancelled" && <StateMark icon={CircleX} label={H.iconCancelled} className="text-muted-foreground" />}
                {st === "away" && <StateMark icon={Repeat} label={H.iconSubOpen} className="text-tag-sky" />}
              </Row>
            );
          })}
          {selRequests.map((s) => (
            <Row
              key={s.id}
              accent={s.course_type_name ?? s.id}
              time={formatTimeShort(s.start_time)}
              title={s.course_type_name}
              sub={`${s.studio_name} · ${fillTemplate(M.requestBy, { name: s.original_trainer_name })}`}
              className="opacity-80"
            >
              <StateMark icon={Hand} label={fillTemplate(H.iconRequest, { name: s.original_trainer_name })} className="text-tag-lavender" />
            </Row>
          ))}
        </ul>
      </section>

      {/* Offene Vertretungen */}
      <SectionHead
        title={H.subsTitle}
        meta={
          <>
            {openSubs.length > 0 && (
              <span className="rounded-full bg-tag-lavender/15 px-1.5 text-xs leading-[18px] font-bold text-tag-lavender tabular-nums">{openSubs.length}</span>
            )}
            <span className="text-[12.5px] text-muted-foreground">{H.subsMeta}</span>
          </>
        }
      />
      <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="trainer-home-open-subs">
        {visibleSubs.length === 0 ? (
          <p className="px-3 py-4 text-center text-sm text-muted-foreground">{hiddenSubs.length > 0 ? N.noneMatching : H.subsEmpty}</p>
        ) : (
          <ul className="divide-y divide-border/60">
            {visibleSubs.map((o) => {
              const isHidden = hiddenIds.has(o.id);
              return (
                <Row
                  key={o.id}
                  accent={o.course_type_name ?? o.id}
                  time={formatTimeShort(o.start_time)}
                  timeSub={dayLabel(o.date, todayIso)}
                  title={
                    o.audience === "studio" ? (
                      <>
                        {o.course_type_name} <RundfrageBadge />
                      </>
                    ) : (
                      o.course_type_name
                    )
                  }
                  sub={`${o.studio_name} · ${fillTemplate(M.fromName, { name: o.original_trainer_name })}${
                    isHidden ? ` · ${openSubReasonLabel(o, declinedIds.has(o.id))}` : ""
                  }`}
                  className={cn(isHidden && "opacity-55")}
                >
                  {declinedIds.has(o.id) ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-xs text-muted-foreground"
                      disabled={busy !== null}
                      onClick={() => run(o.id, () => setHidden.mutateAsync({ id: o.id, hidden: false }))}
                    >
                      {N.showAgain}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className={iconBtn}
                      title={N.cant}
                      aria-label={N.cant}
                      disabled={busy !== null}
                      data-testid="open-substitution-cant"
                      onClick={() =>
                        run(o.id, async () => {
                          await setHidden.mutateAsync({ id: o.id, hidden: true });
                          pushToast({
                            title: fillTemplate(N.cantDone, { course: `${o.course_type_name} ${dayLabel(o.date, todayIso)}` }),
                            action: { label: N.undo, onClick: () => setHidden.mutate({ id: o.id, hidden: false }) },
                          });
                        })
                      }
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  )}
                  <Button
                    size="icon-sm"
                    className={iconBtn}
                    title={t.openSubs.take}
                    aria-label={t.openSubs.take}
                    disabled={busy !== null}
                    onClick={() => run(o.id, () => takeOpen.mutateAsync(o.id), H.subsTaken)}
                  >
                    <Check className="size-4" aria-hidden="true" />
                  </Button>
                </Row>
              );
            })}
          </ul>
        )}
        <OpenSubMoreToggle
          hidden={hiddenSubs}
          declinedIds={declinedIds}
          open={showHidden}
          onToggle={() => setShowHidden((v) => !v)}
          className="border-t border-border/60 px-3 py-2"
        />
      </section>

      {/* Abrechnung */}
      <SectionHead title={H.billingTitle}>
        <MoreLink href="/courses/billing">{H.billingAll}</MoreLink>
      </SectionHead>
      <section className="overflow-hidden rounded-xl border border-border bg-card" data-testid="trainer-home-billing">
        <div className="px-3.5 py-3">
          <p className="text-[12.5px] text-muted-foreground">{fillTemplate(M.plannedTotal, { month: monthLabel })}</p>
          <p className="font-heading text-[22px] font-extrabold tabular-nums">
            {fillTemplate(M.approx, { value: formatEuro(plannedAmount) })}
            <small className="ml-2 text-[13px] font-semibold text-muted-foreground">
              {plannedCount === 1 ? H.coursesOne : fillTemplate(H.courses, { count: plannedCount })}
            </small>
          </p>
        </div>
        {lastDocument && (
          <div className="flex items-center gap-2 border-t border-border/60 px-3.5 py-2.5 text-sm">
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{formatMonth(lastDocument.month.slice(0, 7))}</b>
              <span className="text-muted-foreground">
                {" · "}
                {lastDocument.course_count === 1 ? H.coursesOne : fillTemplate(H.courses, { count: lastDocument.course_count })}
                {" · "}
                <span className="tabular-nums">{formatEuro(Number(lastDocument.gross))}</span>
              </span>
              <span className="mt-0.5 block">
                <BillingStatusBadge status={lastDocument.status} reviewDue={lastDocument.review_due} />
              </span>
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              className={iconBtn}
              title={fillTemplate(H.lastDocumentPdf, { month: formatMonth(lastDocument.month.slice(0, 7)) })}
              aria-label={fillTemplate(H.lastDocumentPdf, { month: formatMonth(lastDocument.month.slice(0, 7)) })}
              disabled={busy !== null}
              onClick={() => run("pdf", () => downloadBillingDocumentPdf(lastDocument.id))}
            >
              <Download className="size-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </section>

      {/* Sheets */}
      <BottomSheet
        open={courseSheet && !!next}
        onClose={() => setCourseSheet(false)}
        title={next ? courseName(next) : ""}
        testId="trainer-home-course-sheet"
        footer={
          next ? (
            <div className="flex gap-2">
              <Link
                href="/courses"
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border text-sm font-semibold"
              >
                {M.openInCourses}
              </Link>
              {live && stateOf(next) === "open" && quickConfirmable(next) && (
                <Button
                  className="h-10 flex-1"
                  disabled={busy !== null}
                  onClick={() => run(next.key, () => setState(next, "completed"), M.markedGiven).then(() => setCourseSheet(false))}
                >
                  <Check className="size-4" aria-hidden="true" />
                  {H.confirmGiven}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {next && nextTimes && (
          <div className="space-y-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">{M.when}</dt>
              <dd className="text-right font-semibold">
                {dayLabel(next.isoDate, todayIso)}, {live ? M.running : countdown(nextTimes.start, now, todayIso, next.isoDate)}
              </dd>
              <dt className="text-muted-foreground">{M.time}</dt>
              <dd className="text-right font-semibold tabular-nums">
                {formatTimeShort(next.slot.start_time)} – {formatTimeShort(next.slot.end_time)}
              </dd>
              <dt className="text-muted-foreground">{M.studio}</dt>
              <dd className="text-right font-semibold">{next.slot.studio_name}</dd>
            </dl>
            <p className="rounded-lg bg-muted px-3 py-2 text-[12.5px] text-muted-foreground">{M.courseHint}</p>
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={!!docSheet}
        onClose={() => setDocSheet(null)}
        title={docSheet ? fillTemplate(docSheet.kind === "statement" ? M.statementTitle : M.creditNoteTitle, { month: formatMonth(docSheet.month.slice(0, 7)) }) : ""}
        testId="trainer-home-document-sheet"
        footer={
          docSheet ? (
            <div className="flex gap-2">
              <Button variant="outline" className="h-10 flex-1" onClick={() => { setCommenting(docSheet); setDocSheet(null); }}>
                {t.creditNotes.requestCorrection}
              </Button>
              <Button
                className="h-10 flex-1"
                disabled={approve.isPending}
                onClick={() =>
                  run("approve", () => approve.mutateAsync(docSheet.id), M.approved).then(() => setDocSheet(null))
                }
              >
                <Check className="size-4" aria-hidden="true" />
                {t.creditNotes.approve}
              </Button>
            </div>
          ) : undefined
        }
      >
        {docSheet && (
          <div className="space-y-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">{M.docCourses}</dt>
              <dd className="text-right font-semibold tabular-nums">{docSheet.course_count}</dd>
              <dt className="text-muted-foreground">{M.docAmount}</dt>
              <dd className="text-right font-semibold tabular-nums">{formatEuro(Number(docSheet.gross))}</dd>
              {docSheet.number && (
                <>
                  <dt className="text-muted-foreground">{M.docNumber}</dt>
                  <dd className="text-right font-semibold">{docSheet.number}</dd>
                </>
              )}
              <dt className="text-muted-foreground">{M.docCompany}</dt>
              <dd className="text-right font-semibold">{docSheet.company_name}</dd>
              {docSheet.review_due && (
                <>
                  <dt className="text-muted-foreground">{M.docDue}</dt>
                  <dd className="text-right font-semibold text-warning">{formatDateDE(docSheet.review_due)}</dd>
                </>
              )}
            </dl>
            <Button
              variant="outline"
              className="h-10 w-full justify-start gap-2"
              disabled={busy !== null}
              onClick={() => run("pdf", () => downloadBillingDocumentPdf(docSheet.id))}
            >
              <Download className="size-4" aria-hidden="true" />
              {t.creditNotes.downloadPdfLong}
            </Button>
            {docSheet.review_due && (
              <p className="rounded-lg bg-muted px-3 py-2 text-[12.5px] text-muted-foreground">
                {fillTemplate(docSheet.kind === "statement" ? t.creditNotes.reviewHintStatement : t.creditNotes.reviewHint, {
                  date: formatDateDE(docSheet.review_due),
                })}
              </p>
            )}
          </div>
        )}
      </BottomSheet>

      <CommentDrawer document={commenting} onClose={() => setCommenting(null)} />
      <ContractAcceptanceDrawer contract={contractDrawer} reconsent={reconsent} onClose={() => setContractDrawer(null)} />
    </div>
  );
}

function StateMark({ icon: Icon, label, className }: { icon: LucideIcon; label: string; className: string }) {
  return (
    <span className={cn("inline-flex", className)} title={label} aria-label={label} role="img">
      <Icon className="size-4" aria-hidden="true" />
    </span>
  );
}
