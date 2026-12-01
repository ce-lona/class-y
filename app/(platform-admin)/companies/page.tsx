"use client";

import { Fragment, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Euro,
  FileText,
  Inbox,
  Layers,
  Moon,
  Plus,
  Sun,
  Sunrise,
  Tag,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AddressFields } from "@/components/address-fields";
import { CompanyBadge } from "@/components/app-shell/company-badge";
import { SearchInput, matchesSearch } from "@/components/list-toolbar";
import { HeadingCount, SectionHeading, StatusPill } from "@/components/platform/compact";
import { AllDoneMark, BannerScene, Kitty, timeOfDay, type TimeOfDay } from "@/components/overview/home-illustrations";
import { firstLine, formatSupportTime, UndeliveredIcon } from "@/components/help/support-inbox";
import { previousMonthInput } from "@/components/platform-invoices/pending-card";
import { useAuthStore } from "@/store/authStore";
import { useCompanyStore } from "@/store/companyStore";
import { useIsPlatformAdmin } from "@/hooks/useRoles";
import { useMyProfile } from "@/hooks/useProfile";
import { useCompanies, useCreateCompany } from "@/hooks/useCompanies";
import { usePlatformCompanyOverview } from "@/hooks/usePlatformOverview";
import { useCorrectionRequests, usePlatformInvoiceOverview } from "@/hooks/usePlatformInvoices";
import { useSupportInbox, useSupportInboxCounts } from "@/hooks/useSupport";
import { createCompanySchema, type CreateCompanyInput } from "@/lib/validators";
import { isUndelivered } from "@/lib/support";
import { formatMonth } from "@/lib/billingExport";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Company } from "@/lib/companies";
import { intlLocale, t } from "@/i18n";

type OverviewFilter = "all" | "open" | "pinned" | "new" | "deletion";

interface Task {
  id: string;
  tone: "pri" | "warn" | "err";
  icon: LucideIcon;
  title: string;
  hint?: string;
  href?: string;
  onClick?: () => void;
  /** Betrifft der Punkt genau eine Firma, wird sie vor dem Öffnen als aktive Firma gewählt. */
  companyId?: string;
}

/** Die eine Firma, auf die sich alle Einträge beziehen; sonst undefined. */
function singleCompany(ids: (string | null | undefined)[]): string | undefined {
  const unique = new Set(ids);
  const [only] = unique;
  return unique.size === 1 && only ? only : undefined;
}

const toneClass: Record<Task["tone"], string> = {
  warn: "bg-warning-bg text-warning",
  err: "bg-destructive-bg text-destructive",
  pri: "bg-accent text-accent-foreground",
};

const todIcon: Record<TimeOfDay, LucideIcon> = { morning: Sunrise, day: Sun, evening: Moon };

// Tageszeit erst im Browser (Server kennt die lokale Uhrzeit nicht).
const noopSubscribe = () => () => {};
function useTimeOfDay(): TimeOfDay | null {
  return useSyncExternalStore(noopSubscribe, () => timeOfDay(), () => null);
}

/** Text aus i18n mit {platzhaltern}; die eingesetzten Werte werden fett. */
function rich(template: string, values: Record<string, string | number>): ReactNode {
  return template.split(/(\{\w+\})/g).map((part, i) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return key && key in values ? (
      <b key={i} className="font-bold text-foreground">
        {values[key]}
      </b>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    );
  });
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("overflow-hidden rounded-xl border border-border bg-card", className)}>{children}</section>;
}

const pill =
  "inline-flex h-7 items-center gap-1.5 rounded-full border border-border/80 bg-card/80 px-3 text-[13px] whitespace-nowrap text-muted-foreground hover:border-muted-foreground/40";

/**
 * Plattform-Übersicht, aufgebaut wie die Firmen-Übersicht: Begrüßung, darunter drei Spalten
 * „Zu prüfen“, „Support“ und „Firmen“. „Alle“ in der Firmen-Spalte führt zur Firmenliste
 * (/companies/list, Listen-Schema).
 */
export default function CompaniesPage() {
  const router = useRouter();
  const P = t.platformAdmin.home;
  const H = t.overviewHome;
  const { session, isLoading: sessionLoading } = useAuthStore();
  const { data: isPlatformAdmin, isLoading: roleLoading, isError: roleError } = useIsPlatformAdmin();
  const enabled = !!isPlatformAdmin;
  const { data: profile } = useMyProfile();
  const { data: companies, isLoading: companiesLoading } = useCompanies();
  const createCompany = useCreateCompany();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { data: stats } = usePlatformCompanyOverview(enabled);
  const invoiceMonth = previousMonthInput();
  const { data: invoiceRows } = usePlatformInvoiceOverview(enabled ? `${invoiceMonth}-01` : null);
  const { data: corrections } = useCorrectionRequests(undefined, enabled);
  const supportQuery = useMemo(() => ({ state: "open" as const, filter: "all" as const, search: "" }), []);
  const { data: supportPages, isLoading: supportLoading } = useSupportInbox(supportQuery, enabled);
  const { data: supportCounts } = useSupportInboxCounts({ state: "open", search: "" }, enabled);
  const pins = useCompanyStore((s) => s.pinnedCompanyIds);
  const selectCompany = useCompanyStore((s) => s.selectCompany);
  const [filter, setFilter] = useState<OverviewFilter>("all");
  const [search, setSearch] = useState("");
  const [monthAgo] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString());
  const tod = useTimeOfDay();

  const openPoints = (id: string) => (stats?.[id]?.open_approvals ?? 0) + (stats?.[id]?.overdue_courses ?? 0);
  const filters: { id: OverviewFilter; label: string; fn: (c: Company) => boolean }[] = [
    { id: "all", label: t.platformOverview.filterAll, fn: () => true },
    { id: "open", label: t.platformOverview.filterOpen, fn: (c) => openPoints(c.id) > 0 },
    { id: "pinned", label: t.platformOverview.filterPinned, fn: (c) => pins.includes(c.id) },
    { id: "new", label: t.platformOverview.filterNew, fn: (c) => c.created_at >= monthAgo },
    { id: "deletion", label: t.privacy.offboarding.badge, fn: (c) => !!c.deletion_scheduled_for },
  ];
  const activeFilter = filters.find((f) => f.id === filter) ?? filters[0];
  const all = companies ?? [];
  const visible = all
    .filter((c) => activeFilter.fn(c) && matchesSearch(search, c.name, c.city))
    .sort(
      (a, b) =>
        Number(pins.includes(b.id)) - Number(pins.includes(a.id)) ||
        openPoints(b.id) - openPoints(a.id) ||
        a.name.localeCompare(b.name, "de"),
    );

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateCompanyInput>({
    resolver: zodResolver(createCompanySchema),
    defaultValues: { country: "DE" },
  });

  useEffect(() => {
    if (!sessionLoading && !session) router.replace("/login");
  }, [sessionLoading, session, router]);

  async function onSubmit(values: CreateCompanyInput) {
    await createCompany.mutateAsync(values);
    reset({ country: "DE" });
    setDrawerOpen(false);
  }

  function showCompanies(next: OverviewFilter) {
    setFilter(next);
    setSearch("");
    document.querySelector("[data-testid=overview-companies]")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (sessionLoading || roleLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  if (roleError) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center">
        <p className="text-destructive">{t.common.error}</p>
      </div>
    );
  }

  if (!isPlatformAdmin) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center">
        <p className="text-muted-foreground">{t.companies.unauthorized}</p>
      </div>
    );
  }

  // Zu prüfen
  const monthLabel = formatMonth(invoiceMonth);
  const pendingInvoices = (invoiceRows ?? []).filter((r) => !r.invoice_id);
  const readyInvoices = pendingInvoices.filter((r) => r.pricing_configured);
  const noPricing = pendingInvoices.filter((r) => !r.pricing_configured);
  const openCorrections = (corrections ?? []).filter((r) => r.status === "open");
  const newWithoutStudio = all.filter((c) => c.created_at >= monthAgo && stats && !stats[c.id]?.studio_count);
  const inDeletion = all.filter((c) => c.deletion_scheduled_for);
  const names = (list: { name: string }[]) => list.map((c) => c.name).join(", ");
  const tasks: Task[] = [];
  if (readyInvoices.length)
    tasks.push({
      id: "invoices",
      tone: "pri",
      icon: Euro,
      title: fillTemplate(readyInvoices.length === 1 ? P.taskInvoicesOne : P.taskInvoices, {
        month: monthLabel,
        count: readyInvoices.length,
      }),
      hint: readyInvoices.map((r) => r.company_name).join(", "),
      href: "/platform-invoices",
      companyId: singleCompany(readyInvoices.map((r) => r.company_id)),
    });
  if (noPricing.length)
    tasks.push({
      id: "pricing",
      tone: "warn",
      icon: Tag,
      title: fillTemplate(noPricing.length === 1 ? P.taskNoPricingOne : P.taskNoPricing, { count: noPricing.length }),
      hint: noPricing.map((r) => r.company_name).join(", "),
      href: noPricing.length === 1 ? `/companies/${noPricing[0].company_id}` : "/platform-invoices",
      companyId: singleCompany(noPricing.map((r) => r.company_id)),
    });
  if (openCorrections.length)
    tasks.push({
      id: "corrections",
      tone: "warn",
      icon: FileText,
      title: fillTemplate(openCorrections.length === 1 ? P.taskCorrectionsOne : P.taskCorrections, {
        count: openCorrections.length,
      }),
      hint: openCorrections[0].message,
      href: "/platform-invoices",
      companyId: singleCompany(openCorrections.map((r) => r.company_id)),
    });
  if (newWithoutStudio.length)
    tasks.push({
      id: "new",
      tone: "pri",
      icon: Building2,
      title: fillTemplate(newWithoutStudio.length === 1 ? P.taskNewOne : P.taskNew, { count: newWithoutStudio.length }),
      hint: names(newWithoutStudio),
      ...(newWithoutStudio.length === 1
        ? { href: `/companies/${newWithoutStudio[0].id}` }
        : { onClick: () => showCompanies("new") }),
      companyId: singleCompany(newWithoutStudio.map((c) => c.id)),
    });
  if (inDeletion.length)
    tasks.push({
      id: "deletion",
      tone: "err",
      icon: Trash2,
      title: fillTemplate(inDeletion.length === 1 ? P.taskDeletionOne : P.taskDeletion, { count: inDeletion.length }),
      hint: inDeletion
        .map((c) => `${c.name} · ${formatDateDE(c.deletion_scheduled_for!.slice(0, 10))}`)
        .join(", "),
      ...(inDeletion.length === 1 ? { href: `/companies/${inDeletion[0].id}` } : { onClick: () => showCompanies("deletion") }),
      companyId: singleCompany(inDeletion.map((c) => c.id)),
    });

  // Support
  const openMessages = (supportPages?.pages.flat() ?? []).slice(0, 6);
  const openSupport = supportCounts?.open ?? 0;

  // Begrüßung
  const totals = Object.values(stats ?? {});
  const studioSum = totals.reduce((sum, r) => sum + r.studio_count, 0);
  const approvals = totals.reduce((sum, r) => sum + r.open_approvals, 0);
  const overdue = totals.reduce((sum, r) => sum + r.overdue_courses, 0);
  const firstName = profile?.full_name?.trim().split(/\s+/)[0];
  const greetTod = tod ?? "day";
  const hello = firstName ? fillTemplate(H.hello[greetTod], { name: firstName }) : H.helloNoName[greetTod];
  const TodIcon = todIcon[greetTod];
  const dateLabel = new Date().toLocaleDateString(intlLocale(), { weekday: "long", day: "numeric", month: "long" });
  const status: ReactNode[] = [];
  if (tasks.length === 0 && openSupport === 0) status.push(P.allDone);
  else {
    status.push(
      tasks.length === 0 ? P.noTasks : rich(tasks.length === 1 ? P.tasksOne : P.tasks, { count: tasks.length }),
      " ",
      openSupport === 0 ? P.supportNone : rich(openSupport === 1 ? P.supportOne : P.support, { count: openSupport }),
    );
  }

  return (
    <div className="flex w-full max-w-[1480px] flex-1 flex-col gap-5 px-4 py-6 sm:px-8">
      {/* Begrüßung */}
      <section className="relative flex overflow-hidden rounded-2xl border border-border bg-linear-115 from-[#FBF5EA] from-40% to-[#EAF3F2] min-[1100px]:grid min-[1100px]:grid-cols-[minmax(0,1fr)_calc((100%_-_34px)/3_-_1px)] min-[1100px]:gap-x-[18px] dark:from-[#2B2F2B] dark:to-[#24312F]">
        <div className="flex min-w-0 flex-1 flex-col px-6 pt-5 pb-5">
          <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-bold text-muted-foreground">
            <TodIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{[dateLabel, P.platform].join(" · ")}</span>
          </p>
          <h1 className="mt-1.5 mb-1 flex items-center gap-3 font-heading text-[27px] font-extrabold tracking-tight">
            {hello}
            {tod && <Kitty tod={tod} />}
          </h1>
          <p className="max-w-[600px] text-[15px] text-foreground/80" data-testid="platform-greeting">
            {status.map((part, i) => (
              <Fragment key={i}>{part}</Fragment>
            ))}
          </p>
          <div className="mt-auto flex flex-wrap gap-1.5 pt-4" data-testid="platform-stats">
            <button type="button" className={pill} onClick={() => showCompanies("all")}>
              <Building2 className="size-3.5" aria-hidden="true" />
              {rich(P.pillCompanies, { companies: all.length, studios: studioSum })}
            </button>
            <button type="button" className={pill} onClick={() => showCompanies("open")}>
              {approvals === 0 ? (
                <CircleCheck className="size-3.5 text-success" aria-hidden="true" />
              ) : (
                <ClipboardCheck className="size-3.5 text-warning" aria-hidden="true" />
              )}
              <b className="text-foreground tabular-nums">{approvals}</b> {t.platformOverview.statApprovals}
            </button>
            <button type="button" className={pill} onClick={() => showCompanies("open")}>
              {overdue === 0 ? (
                <CircleCheck className="size-3.5 text-success" aria-hidden="true" />
              ) : (
                <AlertTriangle className="size-3.5 text-destructive" aria-hidden="true" />
              )}
              <b className="text-foreground tabular-nums">{overdue}</b> {t.platformOverview.statOverdue}
            </button>
          </div>
        </div>
        <div className="hidden w-[340px] shrink-0 self-end md:block min-[1100px]:w-auto" aria-hidden={!tod}>
          {tod && <BannerScene tod={tod} />}
        </div>
      </section>

      <div className="grid items-start gap-[18px] min-[1100px]:grid-cols-3" data-testid="platform-columns">
        {/* Zu prüfen */}
        <div className="min-w-0">
          <SectionHeading
            icon={ClipboardCheck}
            title={H.reviewTitle}
            meta={tasks.length > 0 ? <HeadingCount value={tasks.length} warn /> : undefined}
          />
          <Card>
            {tasks.length === 0 ? (
              <div className="px-4 pt-5 pb-6 text-center text-sm text-muted-foreground">
                <AllDoneMark className="mx-auto mb-2" />
                <p className="font-heading text-[15px] font-bold text-foreground">{H.reviewEmptyTitle}</p>
                <p>{P.reviewEmptyText}</p>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {tasks.map((task) => {
                  const Icon = task.icon;
                  const titleClass = "text-left font-bold leading-snug after:absolute after:inset-0";
                  return (
                    <li key={task.id} className="relative flex items-start gap-3 px-4 py-3 has-[a:hover,button:hover]:bg-muted/40">
                      <span className={cn("grid size-[30px] shrink-0 place-items-center rounded-[9px]", toneClass[task.tone])}>
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        {task.href ? (
                          <Link
                            href={task.href}
                            className={titleClass}
                            onClick={task.companyId ? () => selectCompany(task.companyId!) : undefined}
                          >
                            {task.title}
                          </Link>
                        ) : (
                          <button type="button" onClick={task.onClick} className={titleClass}>
                            {task.title}
                          </button>
                        )}
                        {task.hint && (
                          <p className="line-clamp-2 text-[13px] leading-snug text-muted-foreground">{task.hint}</p>
                        )}
                      </div>
                      <ChevronRight className="size-4 shrink-0 self-center text-muted-foreground" aria-hidden="true" />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {/* Support */}
        <div className="min-w-0">
          <SectionHeading
            icon={Inbox}
            title={t.shell.support}
            meta={openSupport > 0 ? <HeadingCount value={openSupport} warn /> : undefined}
          >
            <Link href="/support" className="inline-flex items-center gap-0.5 hover:text-foreground">
              {P.all}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Link>
          </SectionHeading>
          <Card>
            {supportLoading ? (
              <p className="p-4 text-sm text-muted-foreground">{t.common.loading}</p>
            ) : openMessages.length === 0 ? (
              <p className="px-4 py-5 text-center text-sm text-muted-foreground">{P.supportEmpty}</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {openMessages.map((m) => (
                  <li key={m.id} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 px-4 py-2.5 hover:bg-muted/40">
                    <span className="min-w-0">
                      <Link href={`/support?m=${m.id}`} className="block truncate font-semibold after:absolute after:inset-0">
                        {m.sender_name || m.sender_email || "–"}
                      </Link>
                      <span className="block truncate text-[12.5px] text-muted-foreground">
                        {t.help.inbox.filters[m.topic]} · {firstLine(m.message)}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      {isUndelivered(m.mail_status) && <UndeliveredIcon className="relative z-10" />}
                      <span className="text-[12.5px] text-muted-foreground">{formatSupportTime(m.created_at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {openSupport > openMessages.length && (
              <p className="border-t border-border/60 bg-muted/40 px-4 py-2.5 text-[13px] text-muted-foreground">
                {fillTemplate(P.supportMore, { count: openSupport - openMessages.length })}
              </p>
            )}
          </Card>
        </div>

        {/* Firmen */}
        <div className="min-w-0 scroll-mt-4" data-testid="overview-companies">
          <SectionHeading icon={Layers} title={P.companies} meta={<HeadingCount value={all.length} />}>
            <Link href="/companies/list" className="mr-1.5 inline-flex items-center gap-0.5 hover:text-foreground">
              {P.all}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Link>
            <Button size="sm" onClick={() => setDrawerOpen(true)}>
              <Plus />
              {t.companies.newTitle}
            </Button>
          </SectionHeading>
          <Card>
            <div className="flex gap-2 border-b border-border p-2.5">
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as OverviewFilter)}
                aria-label={P.filterLabel}
                className="h-9 max-w-[45%] min-w-0 rounded-lg border border-input bg-card px-2 text-sm"
              >
                {filters.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} ({all.filter(f.fn).length})
                  </option>
                ))}
              </select>
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder={t.platformOverview.searchPlaceholder}
                className="min-w-0 flex-1 sm:w-auto"
              />
            </div>
            {companiesLoading ? (
              <p className="p-4 text-sm text-muted-foreground">{t.common.loading}</p>
            ) : all.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-8 text-center">
                <Building2 className="size-8 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">{t.companies.empty}</p>
              </div>
            ) : visible.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">{t.platformOverview.empty}</p>
            ) : (
              <ul className="max-h-[560px] divide-y divide-border/60 overflow-y-auto">
                {visible.map((company) => {
                  const s = stats?.[company.id];
                  const n = openPoints(company.id);
                  return (
                    <li
                      key={company.id}
                      className="relative grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2.5 px-4 py-2 hover:bg-muted/40"
                    >
                      <CompanyBadge id={company.id} name={company.name} className="size-[26px] rounded-md text-[11px]" />
                      <span className="min-w-0">
                        <Link
                          href={`/companies/${company.id}`}
                          className="block truncate font-semibold after:absolute after:inset-0"
                        >
                          {company.name}
                        </Link>
                        <span className="block truncate text-[12.5px] text-muted-foreground">
                          {[
                            company.city,
                            fillTemplate(P.companyStats, { studios: s?.studio_count ?? 0, trainers: s?.trainer_count ?? 0 }),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {company.deletion_scheduled_for ? (
                        <StatusPill tone="bad">{t.privacy.offboarding.badge}</StatusPill>
                      ) : n > 0 ? (
                        <StatusPill
                          tone="warn"
                          title={fillTemplate(P.openTitle, {
                            approvals: s?.open_approvals ?? 0,
                            overdue: s?.overdue_courses ?? 0,
                          })}
                        >
                          {fillTemplate(P.open, { count: n })}
                        </StatusPill>
                      ) : (
                        <span />
                      )}
                      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => {
          reset({ country: "DE" });
          setDrawerOpen(false);
        }}
        title={t.companies.newTitle}
        description={t.companies.subtitle}
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">{t.companies.name}</Label>
            <Input id="name" {...register("name")} />
            {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
          </div>

          <AddressFields register={register} control={control} />

          {createCompany.isError && <p className="text-sm text-destructive">{t.companies.createError}</p>}

          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button type="submit" disabled={isSubmitting} className="flex-1 gap-1.5">
              <Plus className="size-4" />
              <span>{t.companies.create}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                reset({ country: "DE" });
                setDrawerOpen(false);
              }}
            >
              {t.common.cancel}
            </Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
