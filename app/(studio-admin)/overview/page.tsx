"use client";

import { Fragment, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  Check,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Clock,
  Euro,
  FileSignature,
  Hourglass,
  Moon,
  PauseCircle,
  Receipt,
  Repeat,
  Sun,
  Sunrise,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useMyProfile } from "@/hooks/useProfile";
import { SetupChecklist } from "@/components/setup-checklist";
import { ViewAsButton } from "@/components/app-shell/view-as-bar";
import { AllDoneMark, BannerScene, Kitty, timeOfDay, type TimeOfDay } from "@/components/overview/home-illustrations";
import { useStudioFilter } from "@/hooks/useStudioFilter";
import { useCompanyMonitoring } from "@/hooks/useMonitoring";
import { useCourseReviews } from "@/hooks/useCourseReviews";
import { useCompanyOpenSubstitutions } from "@/hooks/useSubstitutions";
import { useCompanyContracts, useReviewContract } from "@/hooks/useContracts";
import { useCourseTypes, useReviewCourseType } from "@/hooks/useCourseTypes";
import { useBillingComments, useBillingDocuments } from "@/hooks/useCreditNotes";
import { useBillingExport } from "@/hooks/useBillingExport";
import { useCompanyEmploymentTypeRequests } from "@/hooks/useEmploymentType";
import { useCompanyTeam } from "@/hooks/useTeam";
import { useContractBillingOptions } from "@/hooks/useBillingRules";
import { formatMonth, getDefaultBillingMonth } from "@/lib/billingExport";
import { getRange, periodLabel, DEFAULT_PERIOD } from "@/lib/period";
import { fillTemplate, formatShortDayMonth, formatTimeShort, getCourseTypeAccent, todayISO } from "@/lib/format";
import type { MonitoringStatus } from "@/lib/monitoring";
import { cn } from "@/lib/utils";
import { latestContracts, nextStep, type NextReason } from "@/lib/contractWorkflow";
import { masterDataGapLabels } from "@/lib/creditNotes";
import { intlLocale, t } from "@/i18n";

interface Task {
  id: string;
  tone: "warn" | "err" | "link" | "pri";
  icon: LucideIcon;
  title: string;
  hint?: string;
  /** Ziel beim Klick auf die Zeile (ganze Zeile klickbar, Pfeil rechts). */
  href?: string;
  /** Zusätzlicher Knopf in der Zeile, z. B. „Bestätigen“. */
  action?: ReactNode;
  /** Personen mit Grund (Karte „N Personen zu prüfen“); jede Zeile eigener Link. */
  people?: ReviewPerson[];
}

interface ReviewPerson {
  key: string;
  name: string;
  reason: string;
  /** Hält die Gutschrift an (keine Annahme, Beschäftigungsart offen, Stammdaten fehlen/unbestätigt). */
  blocks: boolean;
  /** Andere sind dran (Annahme durch die Trainer:in, Freigabe beim Firmen-Admin). */
  waiting: boolean;
  href?: string;
}

/** Gründe, bei denen billing_compute keine Gutschrift erstellt (vgl. creditNotes.skipReasons). */
const BLOCKING_REASONS = new Set<NextReason>([
  "approvalWaiting",
  "unresolved",
  "unresolvedWaiting",
  "offerOpen",
  "gaps",
  "confirm",
]);

/** So viele Personen stehen direkt in der Karte, der Rest als „+N weitere“. */
const PEOPLE_SHOWN = 6;

const toneClass: Record<Task["tone"], string> = {
  warn: "bg-warning-bg text-warning",
  err: "bg-destructive-bg text-destructive",
  link: "bg-link-500/12 text-link-600 dark:text-link-400",
  pri: "bg-accent text-accent-foreground",
};

const statusBadge: Record<MonitoringStatus, string> = {
  completed: "bg-success-bg text-success",
  overdue: "bg-warning-bg text-warning",
  planned: "bg-muted text-muted-foreground",
  cancelled: "text-muted-foreground line-through",
  not_given: "text-muted-foreground",
};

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

/** Kleine graue Abschnittsüberschrift mit Icon. */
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

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("overflow-hidden rounded-xl border border-border bg-card", className)}>{children}</section>;
}

function CardFoot({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 border-t border-border/60 bg-muted/40 px-4 py-2.5 text-[13px] text-muted-foreground">
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Karte „N Personen zu prüfen“: Titel führt zur Personal-Liste, jede Person mit Grund zum Personen-Panel. */
function PeopleTask({ task, people }: { task: Task; people: ReviewPerson[] }) {
  const Icon = task.icon;
  const shown = people.slice(0, PEOPLE_SHOWN);
  const rest = people.length - shown.length;
  const G = t.teamGroups.overview;
  return (
    <li className="flex items-start gap-3 px-4 py-3" data-testid="overview-people">
      <span className={cn("grid size-[30px] shrink-0 place-items-center rounded-[9px]", toneClass[task.tone])}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <Link href={task.href ?? "/team"} className="group flex items-center gap-1 font-bold leading-snug hover:underline">
          {task.title}
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
        </Link>
        <ul className="mt-1 -ml-1.5 space-y-px">
          {shown.map((p) => {
            const content = (
              <>
                <span className="shrink-0 font-semibold text-foreground">{p.name}</span>
                <span className="min-w-0 truncate">{p.reason}</span>
                {p.blocks && (
                  <PauseCircle className="ml-auto size-3.5 shrink-0 text-warning" aria-label={G.blocks}>
                    <title>{G.blocks}</title>
                  </PauseCircle>
                )}
              </>
            );
            const cls = "flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[13px] leading-snug text-muted-foreground";
            return (
              <li key={p.key} data-testid="overview-person">
                {p.href ? (
                  <Link href={p.href} className={cn(cls, "hover:bg-muted/60")}>
                    {content}
                  </Link>
                ) : (
                  <p className={cls}>{content}</p>
                )}
              </li>
            );
          })}
          {rest > 0 && (
            <li>
              <Link href={task.href ?? "/team"} className="block px-1.5 py-0.5 text-[13px] font-semibold text-primary hover:underline">
                {fillTemplate(G.more, { count: rest })}
              </Link>
            </li>
          )}
        </ul>
        {people.some((p) => p.blocks) && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[12px] leading-snug text-muted-foreground">
            <PauseCircle className="size-3 shrink-0 text-warning" aria-hidden="true" />
            {G.blocksHint}
          </p>
        )}
      </div>
    </li>
  );
}

/** Übersicht für Company- und Studio-Admins: Begrüßung, Zu prüfen, Diese Woche, Heute. */
export default function OverviewPage() {
  const { myCompany, isCoordinator } = useWorkspace();
  const { data: profile } = useMyProfile();
  const { companyId, queryStudioId, scopeLabel, matches } = useStudioFilter();
  const range = useMemo(() => getRange(DEFAULT_PERIOD), []);
  const today = todayISO();
  const tod = useTimeOfDay();
  const billingMonth = getDefaultBillingMonth();

  const { data: rows, isLoading } = useCompanyMonitoring({
    companyId,
    from: range.from,
    to: range.to,
    studioId: queryStudioId,
  });
  const { data: contracts } = useCompanyContracts(companyId || undefined);
  const { data: courseTypes } = useCourseTypes(companyId);
  const { data: openSubs } = useCompanyOpenSubstitutions(companyId);
  const reviewContract = useReviewContract(companyId);
  const reviewType = useReviewCourseType(companyId);
  const [approveError, setApproveError] = useState(false);
  const approving = reviewContract.isPending || reviewType.isPending;
  const { data: documents } = useBillingDocuments(!isCoordinator ? companyId : undefined, billingMonth);
  const { data: comments } = useBillingComments(!isCoordinator ? companyId : undefined, billingMonth);
  // Abrechnungshinweis nur, wenn im Abrechnungsmonat tatsächlich Kurse gegeben wurden.
  const { data: billingRows } = useBillingExport({
    companyId: !isCoordinator && companyId ? companyId : "",
    month: billingMonth,
    scope: "company",
  });
  const hasBillableSessions = (billingRows ?? []).some(
    (r) => r.category === "given" || r.category === "substitution",
  );
  const { data: pendingReviews } = useCourseReviews(companyId || undefined, "pending");
  const { data: employmentRequests } = useCompanyEmploymentTypeRequests(companyId || undefined);
  // Namen wie in der Personal-Liste (Profilname auch vor der Annahme), Abrechnungsnr. für „fehlt“.
  const { data: team } = useCompanyTeam(companyId, !isCoordinator);
  const { data: billingOptions } = useContractBillingOptions(!isCoordinator ? companyId || undefined : undefined);
  const reviewCount = (pendingReviews ?? []).filter((r) => matches(r.studio_id)).length;

  // „Nicht gegeben“ (Team Teach, Kurs mit der anderen Person) ist kein eigener Termin.
  const week = useMemo(
    () => (rows ?? []).filter((r) => matches(r.studio_id) && r.status !== "not_given"),
    [rows, matches],
  );
  const count = (status: MonitoringStatus) => week.filter((r) => r.status === status).length;
  const substitutions = week.filter((r) => r.is_substitution).length;
  const todays = week
    .filter((r) => r.course_date === today)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const visibleOpenSubs = (openSubs ?? []).filter((o) => matches(o.studio_id));

  const pendingOffers = (contracts ?? []).filter(
    (c) => c.status === "pending" && c.approval_status === "pending_approval",
  );
  const pendingTypes = (courseTypes ?? []).filter(
    (ct) => ct.approval_status === "pending_approval" || !!ct.pending_change,
  );
  const openCorrections = (comments ?? []).filter(
    (c) => c.kind === "correction_request" && !c.resolved_at,
  );

  /** Mehrfachauswahl „Alle bestätigen“: Vertragsangebote und Kurstyp-Vorschläge auf einmal. */
  async function approve(offerIds: string[], typeIds: string[]) {
    setApproveError(false);
    try {
      for (const contractId of offerIds) await reviewContract.mutateAsync({ contractId, approve: true });
      for (const id of typeIds) await reviewType.mutateAsync({ id, approve: true });
    } catch (e) {
      console.error(e);
      setApproveError(true);
    }
  }
  const approveButton = (label: string, offerIds: string[], typeIds: string[]) => (
    <Button
      size="sm"
      variant="outline"
      disabled={approving}
      onClick={() => approve(offerIds, typeIds)}
      className="gap-1.5 border-success/30 bg-success-bg text-success hover:bg-success-bg/80 hover:text-success"
    >
      <Check className="size-3.5" />
      {label}
    </Button>
  );

  const tasks: Task[] = [];
  if (!isCoordinator) {
    if (pendingOffers.length === 1) {
      const offer = pendingOffers[0];
      tasks.push({
        id: "offers",
        tone: "warn",
        icon: FileSignature,
        title: fillTemplate(t.overview.pendingOffersOne, {
          name: offer.trainer_name || offer.trainer_email,
        }),
        hint: offer.created_by_name
          ? fillTemplate(t.overview.pendingOffersOneHint, { by: offer.created_by_name })
          : undefined,
        href: "/team",
        action: approveButton(t.overview.approve, [offer.id], []),
      });
    } else if (pendingOffers.length > 1) {
      tasks.push({
        id: "offers",
        tone: "warn",
        icon: FileSignature,
        title: fillTemplate(t.overview.pendingOffersMany, { count: pendingOffers.length }),
        hint: pendingOffers.map((o) => o.trainer_name || o.trainer_email).join(" · "),
        href: "/team",
        action: approveButton(t.overview.approveAll, pendingOffers.map((o) => o.id), []),
      });
    }
    for (const ct of pendingTypes) {
      tasks.push({
        id: `type-${ct.id}`,
        tone: "warn",
        icon: Tag,
        title: fillTemplate(t.overview.courseTypeProposal, { name: ct.name }),
        hint: t.overview.courseTypeProposalHint,
        href: "/settings?section=courseTypes",
        action: approveButton(t.overview.approve, [], [ct.id]),
      });
    }
  } else if (pendingOffers.length > 0) {
    tasks.push({
      id: "own-offers",
      tone: "link",
      icon: Clock,
      title: fillTemplate(t.overview.pendingOwnOffers, { count: pendingOffers.length }),
      hint: t.overview.pendingOwnOffersHint,
    });
  }
  // Personen nach nächstem Schritt (lib/contractWorkflow, wie die Personal-Liste) in einer Karte: je Person
  // der konkrete Grund, Klick öffnet bei Firmen-Admins das Personen-Panel (dort lassen sich auch Stammdaten
  // ergänzen). Freigaben haben oben eigene Punkte mit Bestätigen-Button.
  const requestContracts = new Set((employmentRequests ?? []).map((r) => r.contract_id));
  const supplierByContract = new Map((billingOptions ?? []).map((o) => [o.contract_id, o.supplier_number]));
  const nameByEmail = new Map(
    (team ?? []).filter((m) => m.full_name?.trim()).map((m) => [m.email.toLowerCase(), m.full_name!.trim()]),
  );
  const teamLink = isCoordinator ? "/trainers" : "/team";
  const reviewPeople: ReviewPerson[] = [...latestContracts(contracts ?? []).values()]
    .map((c) => ({
      c,
      step: nextStep(c, {
        isFullAdmin: !isCoordinator,
        canEditEmployment: !isCoordinator,
        hasRequest: requestContracts.has(c.id),
        supplierMissing: supplierByContract.has(c.id) && !supplierByContract.get(c.id)?.trim(),
      }),
    }))
    .filter(({ step }) => (step.group === "todo" || step.group === "wait") && step.reason !== "approval")
    .sort((a, b) => (a.step.group === b.step.group ? 0 : a.step.group === "todo" ? -1 : 1))
    .map(({ c, step }) => ({
      key: c.id,
      name: nameByEmail.get(c.trainer_email.toLowerCase()) || c.trainer_name?.trim() || c.trainer_email,
      reason:
        step.reason === "gaps" && c.master_data_gaps?.length
          ? masterDataGapLabels(c.master_data_gaps)
          : t.teamGroups.reasons[step.reason],
      blocks: BLOCKING_REASONS.has(step.reason),
      waiting: step.group === "wait" && step.reason !== "gaps",
      href: isCoordinator ? undefined : `/team?person=${encodeURIComponent(c.trainer_email)}`,
    }));
  if (reviewPeople.length > 0) {
    tasks.push({
      id: "people",
      tone: "warn",
      icon: FileSignature,
      title:
        reviewPeople.length === 1
          ? t.teamGroups.overview.peopleOne
          : fillTemplate(t.teamGroups.overview.people, { count: reviewPeople.length }),
      href: `${teamLink}?group=${reviewPeople.some((p) => !p.waiting) ? "todo" : "wait"}`,
      people: reviewPeople,
    });
  }
  if (reviewCount > 0) {
    tasks.push({
      id: "reviews",
      tone: "warn",
      icon: ClipboardCheck,
      title:
        reviewCount === 1
          ? t.overview.reviewsOne
          : fillTemplate(t.overview.reviews, { count: reviewCount }),
      href: "/monitoring",
    });
  }
  if (count("overdue") > 0) {
    tasks.push({
      id: "overdue",
      tone: "err",
      icon: AlertTriangle,
      title: fillTemplate(t.overview.overdue, { count: count("overdue") }),
      hint: t.overview.overdueHint,
      href: "/monitoring?status=overdue",
    });
  }
  if (!isCoordinator) {
    if (openCorrections.length > 0) {
      tasks.push({
        id: "corrections",
        tone: "link",
        icon: Receipt,
        title: fillTemplate(t.overview.corrections, { count: openCorrections.length }),
        hint: t.overview.correctionsHint,
        href: "/billing",
      });
    }
    const monthName = formatMonth(billingMonth);
    const hasDocuments = !!documents && documents.length > 0;
    if (hasDocuments || hasBillableSessions) {
      tasks.push({
        id: "billing",
        tone: "pri",
        icon: Euro,
        title: hasDocuments
          ? fillTemplate(t.overview.billingStatus, { month: monthName })
          : fillTemplate(t.overview.billingNotYet, { month: monthName }),
        hint: hasDocuments
          ? fillTemplate(t.overview.billingStatusHint, { count: documents.length })
          : undefined,
        href: "/billing",
      });
    }
  }
  // Was wirklich auf eine Entscheidung wartet: Personen nur, wenn bei mindestens einer die Firma dran ist
  // (nicht nur „Angebot nicht angenommen“); der Abrechnungsstand zählt nicht.
  const openTaskCount = tasks.filter(
    (task) => task.id !== "billing" && !(task.people && task.people.every((p) => p.waiting)),
  ).length;

  // Kennzahlen der Woche und von heute
  const done = count("completed");
  const overdue = count("overdue");
  const planned = count("planned");
  const cancelled = count("cancelled");
  const nowTime = new Date().toTimeString().slice(0, 5);
  const todayOpen = todays.filter((r) => r.status === "planned" || r.status === "overdue");
  const todayAhead = todays.filter((r) => r.status === "planned" && formatTimeShort(r.start_time) > nowTime);
  const todayMissing = todayOpen.filter((r) => formatTimeShort(r.start_time) <= nowTime);

  const H = t.overviewHome;
  const firstName = profile?.full_name?.trim().split(/\s+/)[0];
  const greetTod = tod ?? "day";
  const hello = firstName ? fillTemplate(H.hello[greetTod], { name: firstName }) : H.helloNoName[greetTod];

  const statusSentence: ReactNode[] = [];
  if (openTaskCount === 0 && overdue === 0) statusSentence.push(H.allDone, " ");
  if (week.length === 0) {
    statusSentence.push(H.weekEmpty);
  } else {
    statusSentence.push(
      rich(H.weekStatus, { done, total: week.length }),
      overdue === 0
        ? H.weekNothingOverdue
        : rich(overdue === 1 ? H.weekOverdueOne : H.weekOverdue, { count: overdue }),
    );
  }
  if (todayAhead.length > 0) {
    statusSentence.push(" ", rich(todayAhead.length === 1 ? H.todayAheadOne : H.todayAhead, { count: todayAhead.length }));
  } else if (todayMissing.length > 0) {
    statusSentence.push(" ", rich(todayMissing.length === 1 ? H.todayOpenOne : H.todayOpen, { count: todayMissing.length }));
  }

  const dateLabel = new Date().toLocaleDateString(intlLocale(), { weekday: "long", day: "numeric", month: "long" });
  const TodIcon = todIcon[greetTod];
  const pill = "inline-flex h-7 items-center gap-1.5 rounded-full border border-border/80 bg-card/80 px-3 text-[13px] whitespace-nowrap text-muted-foreground hover:border-muted-foreground/40";
  const pct = (n: number) => `${week.length ? (n / week.length) * 100 : 0}%`;

  const next = todayAhead[0];
  const todayFoot = next
    ? fillTemplate(H.todayNext, {
        course: next.course_type_name ?? next.slot_title ?? t.plans.specialDefaultTitle,
        time: formatTimeShort(next.start_time),
        studio: next.studio_name,
      })
    : todayOpen.length > 0
      ? todayOpen.length === 1
        ? H.todayOpenFootOne
        : fillTemplate(H.todayOpenFoot, { count: todayOpen.length })
      : H.todayAllDone;

  return (
    <div className="space-y-5">
      {/* Begrüßung */}
      {/* Ab 1100 px dasselbe Raster wie die Spalten darunter: Text über Spalte 1–2, Bild genau über Spalte 3
          (Spaltenbreite = (Breite − 2 × 18 px Abstand) / 3; 100 % ist hier die Innenbreite ohne 1 px Rand). */}
      <section className="relative flex overflow-hidden rounded-2xl border border-border min-[1100px]:grid min-[1100px]:grid-cols-[minmax(0,1fr)_calc((100%_-_34px)/3_-_1px)] min-[1100px]:gap-x-[18px] bg-linear-115 from-[#FBF5EA] from-40% to-[#EAF3F2] dark:from-[#2B2F2B] dark:to-[#24312F]">
        <div className="flex min-w-0 flex-1 flex-col px-6 pt-5 pb-5">
          <div className="flex items-start gap-3">
            <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] font-bold text-muted-foreground">
              <TodIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {[dateLabel, myCompany?.name, scopeLabel].filter(Boolean).join(" · ")}
              </span>
            </p>
            <ViewAsButton />
          </div>
          <h1 className="mt-1.5 mb-1 flex items-center gap-3 font-heading text-[27px] font-extrabold tracking-tight">
            {hello}
            {tod && <Kitty tod={tod} />}
          </h1>
          <p className="max-w-[600px] text-[15px] text-foreground/80" data-testid="overview-greeting">
            {statusSentence.map((part, i) => <Fragment key={i}>{part}</Fragment>)}
          </p>
          <div className="mt-auto flex flex-wrap gap-1.5 pt-4" data-testid="overview-stats">
            <Link href="/monitoring?status=completed" className={pill}>
              <span className="inline-flex h-1.5 w-11 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span className="bg-success" style={{ width: pct(done) }} />
              </span>
              {rich(H.pillCompleted, { done, total: week.length })}
            </Link>
            <Link href="/monitoring?status=overdue" className={pill}>
              {overdue === 0 ? (
                <CircleCheck className="size-3.5 text-success" aria-hidden="true" />
              ) : (
                <AlertTriangle className="size-3.5 text-destructive" aria-hidden="true" />
              )}
              <b className="text-foreground tabular-nums">{overdue}</b> {t.overview.statOverdue}
            </Link>
            <Link href="/monitoring?status=substitutions" className={pill}>
              <Repeat className="size-3.5" aria-hidden="true" />
              <b className="text-foreground tabular-nums">{substitutions}</b> {t.overview.statSubstitutions}
            </Link>
            {planned > 0 && (
              <Link href="/monitoring?status=planned" className={pill}>
                <Hourglass className="size-3.5" aria-hidden="true" />
                <b className="text-foreground tabular-nums">{planned}</b> {t.overview.statOpen}
              </Link>
            )}
          </div>
        </div>
        <div className="hidden w-[340px] shrink-0 self-end md:block min-[1100px]:w-auto" aria-hidden={!tod}>
          {tod && <BannerScene tod={tod} />}
        </div>
      </section>

      {myCompany && !isCoordinator && <SetupChecklist company={myCompany} />}

      <div className="grid items-start gap-[18px] min-[1100px]:grid-cols-3" data-testid="overview-columns">
        {/* Zu prüfen */}
        <div>
          <SectionHeading
            icon={ClipboardCheck}
            title={H.reviewTitle}
            meta={
              openTaskCount > 0 ? (
                <span className="rounded-full bg-warning-bg px-1.5 text-xs leading-[18px] text-warning tabular-nums">
                  {openTaskCount}
                </span>
              ) : undefined
            }
          >
            {!isCoordinator && pendingOffers.length + pendingTypes.length > 1
              ? approveButton(
                  fillTemplate(t.overview.approveAllCount, {
                    count: pendingOffers.length + pendingTypes.length,
                  }),
                  pendingOffers.map((o) => o.id),
                  pendingTypes.map((ct) => ct.id),
                )
              : undefined}
          </SectionHeading>
          <Card>
            {approveError ? (
              <p className="p-4 text-sm text-destructive">{t.team.approveError}</p>
            ) : tasks.length === 0 ? (
              <div className="px-4 pt-5 pb-6 text-center text-sm text-muted-foreground">
                <AllDoneMark className="mx-auto mb-2" />
                <p className="font-heading text-[15px] font-bold text-foreground">{H.reviewEmptyTitle}</p>
                <p>{H.reviewEmptyText}</p>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {tasks.map((task) => {
                  const Icon = task.icon;
                  if (task.people) return <PeopleTask key={task.id} task={task} people={task.people} />;
                  return (
                    <li key={task.id} className="relative flex items-start gap-3 px-4 py-3 has-[a:hover]:bg-muted/40">
                      <span className={cn("grid size-[30px] shrink-0 place-items-center rounded-[9px]", toneClass[task.tone])}>
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        {task.href ? (
                          <Link href={task.href} className="font-bold leading-snug after:absolute after:inset-0">
                            {task.title}
                          </Link>
                        ) : (
                          <p className="font-bold leading-snug">{task.title}</p>
                        )}
                        {task.hint && <p className="text-[13px] leading-snug text-muted-foreground">{task.hint}</p>}
                      </div>
                      {(task.action || task.href) && (
                        <div className="flex shrink-0 items-center gap-1.5 self-center">
                          {task.action && <div className="relative z-10">{task.action}</div>}
                          {task.href && <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {/* Diese Woche */}
        <div>
          <SectionHeading
            icon={BarChart3}
            title={H.weekTitle}
            meta={<span className="tabular-nums">· {periodLabel(DEFAULT_PERIOD)}</span>}
          />
          <Card>
            <div className="p-4">
              <p className="flex items-baseline gap-1.5">
                <b className="font-heading text-[26px] font-extrabold tabular-nums">{done}</b>
                <span className="text-muted-foreground">{fillTemplate(H.weekDone, { total: week.length })}</span>
              </p>
              <div className="mt-2 mb-1.5 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span className="bg-success" style={{ width: pct(done) }} />
                {planned > 0 && <span className="bg-warning/35" style={{ width: pct(planned) }} />}
                {overdue > 0 && <span className="bg-destructive" style={{ width: pct(overdue) }} />}
                {cancelled > 0 && <span className="bg-muted-foreground/30" style={{ width: pct(cancelled) }} />}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-success" />{H.legendCompleted}</span>
                {planned > 0 && (
                  <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-warning/35" />{fillTemplate(H.legendOpen, { count: planned })}</span>
                )}
                {overdue > 0 && (
                  <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-destructive" />{fillTemplate(H.legendOverdue, { count: overdue })}</span>
                )}
                {cancelled > 0 && (
                  <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-muted-foreground/30" />{fillTemplate(H.legendCancelled, { count: cancelled })}</span>
                )}
              </div>
            </div>
            <ul className="divide-y divide-border/60 border-t border-border/60">
              <li>
                <Link href="/monitoring?status=overdue" className="flex items-center gap-2.5 px-4 py-2.5 hover:bg-muted/40">
                  {overdue === 0 ? (
                    <CircleCheck className="size-[15px] text-muted-foreground" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="size-[15px] text-destructive" aria-hidden="true" />
                  )}
                  <span className="flex-1">
                    {H.overdueLabel}
                    <span className="block text-[12.5px] text-muted-foreground">{overdue === 0 ? H.overdueNone : H.overdueSome}</span>
                  </span>
                  <b className={cn("font-heading text-[15px] font-extrabold tabular-nums", overdue === 0 ? "text-success" : "text-destructive")}>
                    {overdue}
                  </b>
                </Link>
              </li>
              <li>
                <Link href="/monitoring?status=substitutions" className="flex items-center gap-2.5 px-4 py-2.5 hover:bg-muted/40">
                  <Repeat className="size-[15px] text-muted-foreground" aria-hidden="true" />
                  <span className="flex-1">
                    {H.substitutionsLabel}
                    <span className="block text-[12.5px] text-muted-foreground">{H.substitutionsHint}</span>
                  </span>
                  <b className="font-heading text-[15px] font-extrabold tabular-nums">{substitutions}</b>
                </Link>
              </li>
            </ul>
            {visibleOpenSubs.length > 0 && (
              <>
                <CardFoot icon={AlertTriangle}>{H.openSubsTitle}</CardFoot>
                <ul className="divide-y divide-border/60" data-testid="overview-open-subs">
                  {visibleOpenSubs.map((o) => (
                    <li key={o.id} className="grid grid-cols-[46px_minmax(0,1fr)_auto] items-center gap-x-2.5 px-4 py-2.5">
                      <span className="text-[13px] font-semibold text-muted-foreground">
                        {new Date(`${o.date}T00:00`).toLocaleDateString(intlLocale(), { weekday: "short" })}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate leading-tight font-semibold">{o.course_type_name}</p>
                        <p className="truncate text-[12.5px] leading-tight text-muted-foreground">
                          {formatShortDayMonth(o.date)} · {formatTimeShort(o.start_time)} · {o.studio_name}
                        </p>
                      </div>
                      <span className="rounded-md bg-warning-bg px-2 py-px text-xs font-bold text-warning">{H.openSubsBadge}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>

        {/* Heute */}
        <div>
          <SectionHeading
            icon={CalendarDays}
            title={H.todayTitle}
            meta={<span>· {fillTemplate(t.overview.todayCount, { count: todays.length })}</span>}
          >
            <Link href="/monitoring" className="font-semibold text-primary hover:underline">
              {H.allCourses}
            </Link>
          </SectionHeading>
          <Card>
            {isLoading ? (
              <p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>
            ) : todays.length === 0 ? (
              <p className="p-7 text-center text-sm text-muted-foreground">{t.overview.todayEmpty}</p>
            ) : (
              <>
                <ul className="divide-y divide-border/60">
                  {todays.map((r) => (
                    <li key={r.row_key} className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-2.5 px-4 py-2.5">
                      <span className="font-heading text-[15px] font-bold tabular-nums">
                        {formatTimeShort(r.start_time)}
                      </span>
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 leading-tight font-semibold">
                          <span
                            className={cn("size-2 shrink-0 rounded-full", getCourseTypeAccent(r.course_type_id ?? r.course_type_name ?? "special").dot)}
                            aria-hidden="true"
                          />
                          <span className="truncate">{r.course_type_name ?? r.slot_title ?? t.plans.specialDefaultTitle}</span>
                        </p>
                        <p className="truncate text-[13px] leading-tight text-muted-foreground">
                          {r.studio_name} · {r.trainer_name || r.trainer_email || t.courses.openTrainer}
                        </p>
                      </div>
                      <span className={cn("rounded-md px-2 py-px text-[12.5px] font-bold whitespace-nowrap", statusBadge[r.status])}>
                        {t.monitoring.status[r.status]}
                      </span>
                    </li>
                  ))}
                </ul>
                <CardFoot icon={next ? Clock : todayOpen.length > 0 ? Hourglass : CircleCheck}>{todayFoot}</CardFoot>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
