"use client";

import { Fragment, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Download,
  Hand,
  Megaphone,
  Moon,
  Plus,
  Receipt,
  Repeat,
  Sun,
  Sunrise,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BillingStatusBadge } from "@/components/billing-status-badge";
import { downloadBillingDocumentPdf } from "@/components/billing/billing-pdf";
import { BannerScene, Kitty, AllDoneMark, timeOfDay, type TimeOfDay } from "@/components/overview/home-illustrations";
import { useActingProfile } from "@/hooks/useProfile";
import { useActingUserId } from "@/hooks/useViewAs";
import { useMyContracts } from "@/hooks/useContracts";
import {
  useLogCourseSession,
  useMyBilledMonths,
  useMyCourseSessions,
  useMyTeamTeachInvites,
  useRespondTeamTeach,
  useTrainerStudios,
  useTrainerStudioSlots,
  useUpdateCourseSessionStatus,
} from "@/hooks/useCourseSessions";
import {
  useMySubstitutions,
  useVisibleOpenSubstitutions,
  useRespondSubstitution,
  useTakeOpenSubstitution,
} from "@/hooks/useSubstitutions";
import { useMyBillingDocuments } from "@/hooks/useCreditNotes";
import { useMyMonthBilling } from "@/hooks/useBillingExport";
import { useLogCourseStore } from "@/store/logCourseStore";
import { isSessionBilled } from "@/lib/courseSessions";
import { buildMyOccurrences, myOccurrenceState, type MyOccurrence } from "@/lib/myCourseOccurrences";
import { formatEuro, formatMonth, summarizeBilling } from "@/lib/billingExport";
import { masterDataGapLabels, type MyBillingDocument } from "@/lib/creditNotes";
import type { MyContract } from "@/lib/contracts";
import { fillTemplate, formatDateDE, formatShortDayMonth, formatTimeShort, toLocalISO } from "@/lib/format";
import { isoWeek, mondayOf } from "@/lib/period";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

/** So viele Kurse zum Bestätigen stehen direkt in der Karte, der Rest über Meine Kurse. */
const CONFIRM_SHOWN = 5;

const todIcon: Record<TimeOfDay, LucideIcon> = { morning: Sunrise, day: Sun, evening: Moon };

// Tageszeit erst im Browser (Server kennt die lokale Uhrzeit nicht); ohne setState im Effect.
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

function SectionHeading({ icon: Icon, title, meta, children }: { icon: LucideIcon; title: string; meta?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-2 flex min-h-7 items-center gap-1.5 px-0.5 text-[12.5px] font-bold text-muted-foreground">
      <Icon className="size-[15px]" aria-hidden="true" />
      <h2>{title}</h2>
      {meta}
      <span className="flex-1" />
      {children}
    </div>
  );
}

function Card({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cn("overflow-hidden rounded-xl border border-border bg-card", className)} data-testid={testId}>
      {children}
    </section>
  );
}

/** Kleines Symbol hinter dem Kursnamen; Erklärung beim Überfahren. */
function StateIcon({ icon: Icon, label, className }: { icon: LucideIcon; label: string; className: string }) {
  return (
    <span className={cn("inline-flex shrink-0 cursor-help", className)} title={label} aria-label={label} role="img">
      <Icon className="size-4" aria-hidden="true" />
    </span>
  );
}

function courseName(item: MyOccurrence): string {
  if (item.slot.is_special) return item.slot.title || item.slot.course_type_name || t.plans.specialDefaultTitle;
  return item.session?.course_type_name ?? item.slot.course_type_name ?? t.plans.specialDefaultTitle;
}

function weekdayShort(isoDate: string): string {
  return new Date(`${isoDate}T00:00`).toLocaleDateString(intlLocale(), { weekday: "short" });
}

/** Satz der Vereinbarung am Kurstag, geschätzt je Kurs (Pauschale zählt nicht je Kurs). */
function estimateFee(contracts: MyContract[], item: MyOccurrence): number {
  const c = contracts.find(
    (x) =>
      x.status === "active" &&
      x.company_id === item.slot.company_id &&
      x.valid_from <= item.isoDate &&
      (!x.valid_to || x.valid_to >= item.isoDate),
  );
  if (!c) return 0;
  const [sh, sm] = formatTimeShort(item.slot.start_time).split(":").map(Number);
  const [eh, em] = formatTimeShort(item.slot.end_time).split(":").map(Number);
  const minutes = Math.max(0, eh * 60 + em - (sh * 60 + sm));
  const amount = Number(c.rate_amount) || 0;
  if (c.rate_model === "per_course") return amount;
  if (c.rate_model === "hourly") return (amount * minutes) / 60;
  if (c.rate_model === "per_minute") return amount * minutes;
  return 0;
}

export default function TrainerHomePage() {
  const tod = useTimeOfDay();
  const greetTod = tod ?? "day";
  const H = t.trainerHome;
  const actingUserId = useActingUserId();
  const { data: profile } = useActingProfile();
  const { data: contracts } = useMyContracts();
  const { data: slots } = useTrainerStudioSlots();
  const { data: sessions } = useMyCourseSessions();
  const { data: substitutions } = useMySubstitutions();
  const { data: trainerStudios } = useTrainerStudios();
  const { data: billedMonths } = useMyBilledMonths();
  const { data: teamTeachInvites } = useMyTeamTeachInvites();
  // Ohne ausgeblendete Ausschreibungen und Studios, die die Person in den Benachrichtigungen abgewählt hat.
  const { visible: openSubs } = useVisibleOpenSubstitutions();
  const { data: documents } = useMyBillingDocuments();
  const openLogCourse = useLogCourseStore((s) => s.setOpen);

  const logSession = useLogCourseSession();
  const updateStatus = useUpdateCourseSessionStatus();
  const respondTeamTeach = useRespondTeamTeach();
  const respondSub = useRespondSubstitution();
  const takeOpen = useTakeOpenSubstitution();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const now = new Date();
  const todayIso = toLocalISO(now);
  const monday = mondayOf(now);
  const weekDays = Array.from({ length: 7 }, (_, i) => toLocalISO(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
  const monthStart = toLocalISO(new Date(now.getFullYear(), now.getMonth(), 1));
  const monthEnd = toLocalISO(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const prevMonthStart = toLocalISO(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const from = weekDays[0] < prevMonthStart ? weekDays[0] : prevMonthStart;
  const to = weekDays[6] > monthEnd ? weekDays[6] : monthEnd;

  const occurrences = buildMyOccurrences({ from, to, actingUserId, slots, sessions, substitutions, now });
  const stateOf = (o: MyOccurrence) => myOccurrenceState(o, now);
  const billed = (o: MyOccurrence) =>
    isSessionBilled(billedMonths, { company_id: o.slot.company_id, studio_id: o.slot.studio_id, isoDate: o.isoDate });

  const toConfirm = occurrences.filter((o) => stateOf(o) === "open" && !billed(o));
  const participantsRequired = (o: MyOccurrence) =>
    trainerStudios?.find((st) => st.studio_id === o.slot.studio_id)?.participants_mode === "required";
  const quickConfirmable = (o: MyOccurrence) =>
    !participantsRequired(o) &&
    !!(o.session?.course_type_id ?? o.slot.course_type_id) &&
    (o.session ? o.session.status === "planned" : !!o.slot.slot_id);
  const confirmables = toConfirm.filter(quickConfirmable);

  const pendingIncoming = (substitutions ?? []).filter(
    (s) => s.direction === "incoming" && s.status === "pending" && s.date >= todayIso,
  );
  const invites = teamTeachInvites ?? [];
  const pendingOffers = (contracts ?? []).filter((c) => c.status === "pending");
  const openDocuments = (documents ?? []).filter(
    (d) => (d.kind === "credit_note" || d.kind === "statement") && d.status === "open",
  );
  const requestCount = pendingIncoming.length + invites.length;
  const todoCount = toConfirm.length + requestCount + pendingOffers.length + openDocuments.length;

  const weekItems = occurrences.filter((o) => o.isoDate >= weekDays[0] && o.isoDate <= weekDays[6]);
  const weekCount = weekItems.filter((o) => !["away", "cancelled"].includes(stateOf(o))).length;
  const upcoming = weekItems.find((o) => stateOf(o) === "planned");

  // Abrechnung des laufenden Monats
  const monthKey = monthStart;
  const monthLabel = new Date(`${monthStart}T00:00`).toLocaleDateString(intlLocale(), { month: "long" });
  const billing = useMyMonthBilling(monthKey);
  const summary = summarizeBilling(billing.rows);
  const givenCount = summary.given + summary.substitution;
  const remaining = occurrences.filter(
    (o) => o.isoDate >= monthStart && o.isoDate <= monthEnd && ["open", "planned"].includes(stateOf(o)),
  );
  const plannedCount = givenCount + remaining.length;
  const plannedAmount = summary.total + remaining.reduce((sum, o) => sum + estimateFee(contracts ?? [], o), 0);
  const gaps = [...new Set((contracts ?? []).filter((c) => c.status === "active").flatMap((c) => c.master_data_gaps ?? []))];
  const lastDocument: MyBillingDocument | undefined = (documents ?? [])
    .filter((d) => (d.kind === "credit_note" || d.kind === "statement") && !["superseded", "cancelled"].includes(d.status))
    .sort((a, b) => b.month.localeCompare(a.month) || b.issue_date.localeCompare(a.issue_date))[0];
  const courses = (n: number) => (n === 1 ? H.coursesOne : fillTemplate(H.courses, { count: n }));

  async function run(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
    } catch (e) {
      console.error(e);
      setError(t.trainer.saveError);
    } finally {
      setBusy(null);
    }
  }

  function setState(o: MyOccurrence, status: "completed" | "cancelled") {
    if (o.session) return updateStatus.mutateAsync({ sessionId: o.session.id, status });
    return logSession.mutateAsync({
      studio_id: o.slot.studio_id,
      course_plan_slot_id: o.slot.slot_id,
      course_type_id: o.slot.course_type_id,
      date: o.isoDate,
      start_time: formatTimeShort(o.slot.start_time),
      end_time: formatTimeShort(o.slot.end_time),
      is_substitution: Boolean(o.incomingAcceptedSubstitution),
      status,
      notes: null,
    });
  }

  async function confirmAll() {
    for (const o of confirmables) await setState(o, "completed");
  }

  // Satz zum Stand
  const parts: ReactNode[] = [];
  if (toConfirm.length > 0)
    parts.push(rich(toConfirm.length === 1 ? H.toConfirmOne : H.toConfirm, { count: toConfirm.length }));
  if (requestCount > 0) parts.push(rich(requestCount === 1 ? H.requestsOne : H.requests, { count: requestCount }));
  if (todoCount === 0) parts.push(H.allDone);
  if (upcoming)
    parts.push(
      upcoming.isoDate === todayIso
        ? rich(H.nextToday, {
            course: courseName(upcoming),
            time: formatTimeShort(upcoming.slot.start_time),
            studio: upcoming.slot.studio_name,
          })
        : rich(H.nextLater, {
            course: courseName(upcoming),
            day: weekdayShort(upcoming.isoDate),
            time: formatTimeShort(upcoming.slot.start_time),
          }),
    );
  else parts.push(H.nothingNext);

  const firstName = profile?.full_name?.trim().split(/\s+/)[0];
  const hello = firstName
    ? fillTemplate(t.overviewHome.hello[greetTod], { name: firstName })
    : t.overviewHome.helloNoName[greetTod];
  const dateLabel = now.toLocaleDateString(intlLocale(), { weekday: "long", day: "numeric", month: "long" });
  const TodIcon = todIcon[greetTod];
  const pill =
    "inline-flex h-7 items-center gap-1.5 rounded-full border border-border/80 bg-card/80 px-3 text-[13px] whitespace-nowrap text-muted-foreground";

  /** Symbole hinter dem Kurs in „Diese Woche“. */
  function weekIcons(o: MyOccurrence) {
    const st = stateOf(o);
    const icons: ReactNode[] = [];
    const subFor = o.incomingAcceptedSubstitution?.original_trainer_name ?? (o.session?.is_substitution ? o.session.scheduled_trainer_name : null);
    if (o.incomingAcceptedSubstitution || o.session?.is_substitution)
      icons.push(<StateIcon key="sub" icon={Repeat} label={fillTemplate(H.iconSubFor, { name: subFor ?? "" })} className="text-tag-lavender" />);
    if (st === "away") {
      const out = o.outgoingSubstitution;
      const label = !out?.substitute_trainer_name
        ? H.iconSubOpen
        : fillTemplate(out.status === "accepted" ? H.iconSubFrom : H.iconSubPending, { name: out.substitute_trainer_name });
      icons.push(<StateIcon key="away" icon={ArrowUpRight} label={label} className="text-tag-sky" />);
    }
    if (st === "done") icons.push(<StateIcon key="done" icon={Check} label={H.iconDone} className="text-success" />);
    if (st === "cancelled") icons.push(<StateIcon key="x" icon={X} label={H.iconCancelled} className="text-muted-foreground" />);
    if (st === "open") icons.push(<StateIcon key="open" icon={Clock} label={H.iconToConfirm} className="text-warning" />);
    return icons;
  }

  const iconButton = "size-8 rounded-lg";

  return (
    <div className="mx-auto max-w-[1120px] space-y-5" data-testid="trainer-home">
      {/* Begrüßung: ab 1100 px dasselbe Raster wie die Spalten darunter, Bild genau über Spalte 3 */}
      <section className="relative flex overflow-hidden rounded-2xl border border-border min-[1100px]:grid min-[1100px]:grid-cols-[minmax(0,1fr)_calc((100%_-_34px)/3_-_1px)] min-[1100px]:gap-x-[18px] bg-linear-115 from-[#FBF5EA] from-40% to-[#EAF3F2] dark:from-[#2B2F2B] dark:to-[#24312F]">
        <div className="flex min-w-0 flex-1 flex-col px-6 pt-5 pb-5 min-[1100px]:pr-0">
          <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-bold text-muted-foreground">
            <TodIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{dateLabel}</span>
          </p>
          <h1 className="mt-1.5 mb-1 flex items-center gap-3 font-heading text-[27px] font-extrabold tracking-tight">
            {hello}
            {tod && <Kitty tod={tod} />}
          </h1>
          <p className="max-w-[600px] text-[15px] text-foreground/80" data-testid="trainer-home-greeting">
            {parts.map((part, i) => (
              <Fragment key={i}>
                {i > 0 && " "}
                {part}
              </Fragment>
            ))}
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4">
            {toConfirm.length > 0 && (
              <span className={cn(pill, "border-warning/40 text-warning")}>
                {H.pillToConfirm} <b className="tabular-nums">{toConfirm.length}</b>
              </span>
            )}
            <span className={pill}>
              {H.pillWeek} <b className="text-foreground tabular-nums">{weekCount}</b>
            </span>
            <span className={pill}>
              {monthLabel} <b className="text-foreground">{fillTemplate(H.pillMonthCourses, { count: givenCount })}</b>
            </span>
            <span className="flex-1" />
            <Button size="sm" onClick={() => openLogCourse(true)}>
              <Plus className="size-4" aria-hidden="true" />
              {t.shell.trainerLogCourse}
            </Button>
          </div>
        </div>
        <div className="hidden w-[340px] shrink-0 self-end md:block min-[1100px]:w-auto" aria-hidden={!tod}>
          {tod && <BannerScene tod={tod} />}
        </div>
      </section>

      {(error || notice) && (
        <p className={cn("text-sm", error ? "text-destructive" : "text-success")} role="status">
          {error ?? notice}
        </p>
      )}

      <div className="grid items-start gap-[18px] min-[1100px]:grid-cols-3" data-testid="trainer-home-columns">
        {/* Diese Woche */}
        <div>
          <SectionHeading
            icon={CalendarDays}
            title={H.weekTitle}
            meta={<span className="tabular-nums">· {fillTemplate(H.weekMeta, { week: isoWeek(now) })}</span>}
          >
            <Link href="/courses" className="font-semibold text-primary hover:underline">
              {H.allCourses}
            </Link>
          </SectionHeading>
          <Card testId="trainer-home-week">
            <ul className="divide-y divide-border/60">
              {weekDays.map((day) => {
                const items = weekItems.filter((o) => o.isoDate === day);
                const requests = pendingIncoming.filter((s) => s.date === day);
                const isToday = day === todayIso;
                return (
                  <li key={day} className={cn("grid grid-cols-[52px_minmax(0,1fr)] gap-2.5 px-4 py-2.5", isToday && "bg-accent/40")}>
                    <span className={cn("text-[13.5px] leading-tight font-bold", isToday && "text-primary")}>
                      {weekdayShort(day)}
                      <span className="block text-[12.5px] font-normal text-muted-foreground tabular-nums">{formatShortDayMonth(day)}</span>
                    </span>
                    <div className="min-w-0 space-y-1">
                      {items.length === 0 && requests.length === 0 && <p className="text-[13.5px] text-muted-foreground">{H.free}</p>}
                      {items.map((o) => {
                        const st = stateOf(o);
                        return (
                          <p
                            key={o.key}
                            className={cn("flex min-w-0 items-center gap-2 text-sm whitespace-nowrap", (st === "away" || st === "cancelled") && "opacity-60")}
                            data-testid="trainer-home-week-course"
                          >
                            <span className="w-10 shrink-0 text-muted-foreground tabular-nums">{formatTimeShort(o.slot.start_time)}</span>
                            <span className={cn("truncate font-bold", st === "cancelled" && "line-through")}>{courseName(o)}</span>
                            {weekIcons(o)}
                            <span className="truncate text-[13px] text-muted-foreground">{o.slot.studio_name}</span>
                          </p>
                        );
                      })}
                      {requests.map((s) => (
                        <p key={s.id} className="flex min-w-0 items-center gap-2 text-sm whitespace-nowrap opacity-80">
                          <span className="w-10 shrink-0 text-muted-foreground tabular-nums">{formatTimeShort(s.start_time)}</span>
                          <span className="truncate font-bold">{s.course_type_name}</span>
                          <StateIcon icon={Hand} label={fillTemplate(H.iconRequest, { name: s.original_trainer_name })} className="text-tag-sand" />
                          <span className="truncate text-[13px] text-muted-foreground">{s.studio_name}</span>
                        </p>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        {/* Zu erledigen + Offene Vertretungen */}
        <div className="space-y-[18px]">
          <div>
            <SectionHeading
              icon={ClipboardCheck}
              title={H.todoTitle}
              meta={
                todoCount > 0 ? (
                  <span className="rounded-full bg-warning-bg px-1.5 text-xs leading-[18px] text-warning tabular-nums">{todoCount}</span>
                ) : undefined
              }
            >
              {confirmables.length > 1 && (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline disabled:opacity-50"
                  disabled={busy !== null}
                  onClick={() => run("all", confirmAll)}
                >
                  <Check className="size-3.5" aria-hidden="true" />
                  {H.confirmAll}
                </button>
              )}
            </SectionHeading>
            <Card testId="trainer-home-todo" className={todoCount > 0 ? "border-warning/40" : undefined}>
              {todoCount === 0 ? (
                <div className="px-4 pt-5 pb-6 text-center text-sm text-muted-foreground">
                  <AllDoneMark className="mx-auto mb-2" />
                  <p className="font-heading text-[15px] font-bold text-foreground">{H.todoEmptyTitle}</p>
                  <p>{H.todoEmptyText}</p>
                </div>
              ) : (
                <>
                  {toConfirm.length > 0 && (
                    <TodoGroup label={H.groupConfirm} count={toConfirm.length}>
                      {toConfirm.slice(0, CONFIRM_SHOWN).map((o) => (
                        <TodoRow
                          key={o.key}
                          title={
                            <>
                              <span className="font-bold">{courseName(o)}</span>
                              <span className="text-muted-foreground">
                                {" · "}
                                {o.isoDate === todayIso ? t.trainer.today : `${weekdayShort(o.isoDate)} ${formatShortDayMonth(o.isoDate)}`}
                                {" · "}
                                {formatTimeShort(o.slot.start_time)}
                              </span>
                            </>
                          }
                          hint={o.slot.studio_name}
                        >
                          {quickConfirmable(o) ? (
                            <>
                              <Button
                                variant="outline"
                                size="icon-sm"
                                className={iconButton}
                                title={H.confirmCancelled}
                                aria-label={H.confirmCancelled}
                                disabled={busy !== null}
                                onClick={() => run(o.key, () => setState(o, "cancelled"))}
                              >
                                <X className="size-4" aria-hidden="true" />
                              </Button>
                              <Button
                                size="icon-sm"
                                className={iconButton}
                                title={H.confirmGiven}
                                aria-label={H.confirmGiven}
                                disabled={busy !== null}
                                onClick={() => run(o.key, () => setState(o, "completed"))}
                              >
                                <Check className="size-4" aria-hidden="true" />
                              </Button>
                            </>
                          ) : (
                            <Link
                              href="/courses"
                              className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline"
                            >
                              {H.openInCourses}
                              <ChevronRight className="size-4" aria-hidden="true" />
                            </Link>
                          )}
                        </TodoRow>
                      ))}
                      {toConfirm.length > CONFIRM_SHOWN && (
                        <li>
                          <Link href="/courses" className="block px-4 py-2 text-[13px] font-semibold text-primary hover:underline">
                            {fillTemplate(H.moreTodos, { count: toConfirm.length - CONFIRM_SHOWN })}
                          </Link>
                        </li>
                      )}
                    </TodoGroup>
                  )}
                  {requestCount > 0 && (
                    <TodoGroup label={H.groupRequests} count={requestCount}>
                      {invites.map((inv) => (
                        <TodoRow
                          key={inv.invite_id}
                          title={fillTemplate(H.teamTeachRequest, { name: inv.lead_name })}
                          hint={`${inv.course_type_name ?? ""} · ${weekdayShort(inv.date)} ${formatShortDayMonth(inv.date)} · ${formatTimeShort(inv.start_time)} · ${inv.studio_name}`}
                        >
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => run(inv.invite_id, () => respondTeamTeach.mutateAsync({ inviteId: inv.invite_id, accept: false }))}
                          >
                            {t.trainer.teamTeachDecline}
                          </Button>
                          <Button
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => run(inv.invite_id, () => respondTeamTeach.mutateAsync({ inviteId: inv.invite_id, accept: true }))}
                          >
                            {t.trainer.teamTeachAccept}
                          </Button>
                        </TodoRow>
                      ))}
                      {pendingIncoming.map((s) => (
                        <TodoRow
                          key={s.id}
                          title={fillTemplate(H.substitutionRequest, { name: s.original_trainer_name })}
                          hint={`${s.course_type_name} · ${weekdayShort(s.date)} ${formatShortDayMonth(s.date)} · ${formatTimeShort(s.start_time)} · ${s.studio_name}`}
                        >
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => run(s.id, () => respondSub.mutateAsync({ assignmentId: s.id, decision: "declined" }))}
                          >
                            {t.trainer.declineSubstitution}
                          </Button>
                          <Button
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => run(s.id, () => respondSub.mutateAsync({ assignmentId: s.id, decision: "accepted" }))}
                          >
                            {t.trainer.acceptSubstitution}
                          </Button>
                        </TodoRow>
                      ))}
                    </TodoGroup>
                  )}
                  {pendingOffers.length + openDocuments.length > 0 && (
                    <TodoGroup label={H.groupProfile} count={pendingOffers.length + openDocuments.length}>
                      {pendingOffers.map((c) => (
                        <TodoRow key={c.id} title={fillTemplate(H.offer, { company: c.company_name })} href="/profile?tab=contracts" action={H.offerAction} />
                      ))}
                      {openDocuments.map((d) => (
                        <TodoRow
                          key={d.id}
                          title={fillTemplate(H.creditNote, { month: formatMonth(d.month.slice(0, 7)) })}
                          hint={d.review_due ? fillTemplate(H.creditNoteHint, { date: formatDateDE(d.review_due) }) : undefined}
                          href="/courses/billing"
                          action={H.creditNoteAction}
                        />
                      ))}
                    </TodoGroup>
                  )}
                </>
              )}
            </Card>
          </div>

          <div>
            <SectionHeading icon={Megaphone} title={H.subsTitle} meta={<span className="font-normal">· {H.subsMeta}</span>} />
            <Card testId="trainer-home-open-subs">
              {(openSubs ?? []).length === 0 ? (
                <p className="px-4 py-5 text-center text-sm text-muted-foreground">{H.subsEmpty}</p>
              ) : (
                <ul className="divide-y divide-border/60">
                  {(openSubs ?? []).map((o) => (
                    <TodoRow
                      key={o.id}
                      title={
                        <>
                          <span className="font-bold">{o.course_type_name}</span>
                          <span className="text-muted-foreground">
                            {" · "}
                            {weekdayShort(o.date)} {formatShortDayMonth(o.date)} · {formatTimeShort(o.start_time)}
                          </span>
                        </>
                      }
                      hint={`${o.studio_name} · ${fillTemplate(H.subsFrom, { name: o.original_trainer_name })}`}
                    >
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => run(o.id, () => takeOpen.mutateAsync(o.id), H.subsTaken)}
                      >
                        {t.openSubs.take}
                      </Button>
                    </TodoRow>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>

        {/* Abrechnung */}
        <div>
          <SectionHeading icon={Receipt} title={H.billingTitle}>
            <Link href="/courses/billing" className="font-semibold text-primary hover:underline">
              {H.billingAll}
            </Link>
          </SectionHeading>
          <Card testId="trainer-home-billing">
            <div className="space-y-3 p-4">
              <div>
                <p className="text-[13px] text-muted-foreground">{fillTemplate(H.soFar, { month: monthLabel })}</p>
                <p className="font-heading text-2xl font-extrabold tabular-nums">
                  {courses(givenCount)} · {formatEuro(summary.total)}
                </p>
              </div>
              <p className="truncate text-[13.5px] text-muted-foreground" title={H.plannedHint}>
                {rich(H.planned, { month: monthLabel, value: `${courses(plannedCount)} · ${formatEuro(plannedAmount)}` })}
              </p>
              {gaps.length > 0 && (
                <p className="flex items-center gap-2 rounded-lg bg-warning-bg px-2.5 py-1.5 text-[13.5px] font-semibold text-warning">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{fillTemplate(H.missingData, { gaps: masterDataGapLabels(gaps) })}</span>
                  <Link href="/profile" className="underline underline-offset-2">
                    {H.missingDataAction}
                  </Link>
                </p>
              )}
            </div>
            {lastDocument && (
              <div className="flex items-center gap-2 border-t border-border/60 px-4 py-2.5 text-sm">
                <b className="font-semibold">{formatMonth(lastDocument.month.slice(0, 7))}</b>
                <span className="text-muted-foreground tabular-nums">{formatEuro(Number(lastDocument.gross))}</span>
                <span className="min-w-0 truncate">
                  <BillingStatusBadge status={lastDocument.status} reviewDue={lastDocument.review_due} />
                </span>
                <span className="flex-1" />
                <Button
                  variant="outline"
                  size="icon-sm"
                  className={iconButton}
                  title={fillTemplate(H.lastDocumentPdf, { month: formatMonth(lastDocument.month.slice(0, 7)) })}
                  aria-label={fillTemplate(H.lastDocumentPdf, { month: formatMonth(lastDocument.month.slice(0, 7)) })}
                  disabled={busy !== null}
                  onClick={() => run("pdf", () => downloadBillingDocumentPdf(lastDocument.id))}
                >
                  <Download className="size-4" aria-hidden="true" />
                </Button>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function TodoGroup({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  return (
    <div className="border-b border-border/60 last:border-b-0">
      <p className="flex items-center gap-1.5 border-b border-border/60 bg-muted/40 px-4 py-1.5 text-[12.5px] font-semibold text-muted-foreground">
        {label}
        <span className="font-normal tabular-nums">{count}</span>
      </p>
      <ul className="divide-y divide-border/60">{children}</ul>
    </div>
  );
}

function TodoRow({
  title,
  hint,
  href,
  action,
  children,
}: {
  title: ReactNode;
  hint?: string;
  href?: string;
  action?: string;
  children?: ReactNode;
}) {
  return (
    <li className="relative flex min-h-[52px] items-center gap-3 px-4 py-2 has-[a.row-link:hover]:bg-muted/40" data-testid="trainer-home-todo-row">
      <div className="min-w-0 flex-1">
        <p className="truncate leading-snug">
          {href ? (
            <Link href={href} className="row-link font-semibold after:absolute after:inset-0">
              {title}
            </Link>
          ) : (
            title
          )}
        </p>
        {hint && <p className="truncate text-[13px] leading-snug text-muted-foreground">{hint}</p>}
      </div>
      <div className="relative z-10 flex shrink-0 items-center gap-1.5">
        {children}
        {href && action && (
          <span className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-primary">
            {action}
            <ChevronRight className="size-4" aria-hidden="true" />
          </span>
        )}
      </div>
    </li>
  );
}
