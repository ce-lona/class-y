"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ContractStatusBadge } from "@/components/contract-status-badge";
import { EmploymentTypeRequestedBadge } from "@/components/employment-type-badge";
import { NoSearchResults, SearchInput, matchesSearch } from "@/components/list-toolbar";
import {
  BillingChecksSummary,
  Chip,
  EmploymentChip,
  SmallBusinessChip,
  formatRateAmount,
  rateModelLabel,
} from "@/components/contract-chips";
import { ContractDetailDrawer, type DrawerFocus } from "@/components/contract-detail-drawer";
import { useCompanyContractMeta, useReviewContract } from "@/hooks/useContracts";
import { useConfirmContract } from "@/hooks/useCreditNotes";
import { useContractBillingOptions } from "@/hooks/useBillingRules";
import { useCompanyEmploymentTypeRequests } from "@/hooks/useEmploymentType";
import type { CompanyContract } from "@/lib/contracts";
import type { CompanyCoordinator } from "@/lib/coordinators";
import {
  BOARD_GROUPS,
  billingChecks,
  daysSince,
  isArchived,
  nextStep,
  type BoardGroup,
  type NextStep,
  type WorkflowContext,
} from "@/lib/contractWorkflow";
import { EMPLOYMENT_TYPES, employmentTypeLabel } from "@/lib/employmentType";
import { fillTemplate, formatDateDE, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const B = t.contractBoard;

export type ContractFilter = "activeOpen" | "active" | "pending" | "archived" | "all";
type EmploymentFilter = "all" | "unresolved" | (typeof EMPLOYMENT_TYPES)[number];

const ALL = "all";

/** Raster der Liste: ab 1000px fünf Spalten, darunter Karten (Name links, Schritt rechts). */
const ROW_GRID =
  "grid grid-cols-1 gap-x-3.5 gap-y-2 @lg:grid-cols-[minmax(0,1fr)_auto] @4xl:grid-cols-[minmax(0,1.5fr)_130px_118px_minmax(0,1.35fr)_176px] @4xl:items-center";

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** „seit/ab/bis Datum“ unter dem Namen. */
export function contractDateLabel(c: CompanyContract): string {
  if (isArchived(c) && c.valid_to) return fillTemplate(B.until, { date: formatDateDE(c.valid_to) });
  const from = formatDateDE(c.valid_from);
  if (c.status === "pending" || c.valid_from > todayIso()) return fillTemplate(B.from, { date: from });
  return fillTemplate(B.since, { date: from });
}

export function waitingLabel(iso: string | null | undefined): string | null {
  const days = daysSince(iso);
  if (days == null) return null;
  if (days === 0) return B.sub.waitingToday;
  if (days === 1) return B.sub.waitingOne;
  return fillTemplate(B.sub.waitingDays, { count: days });
}

export function ContractBoard({
  companyId,
  contracts,
  isLoading,
  isError,
  studioOptions,
  studioFilter,
  setStudioFilter,
  studioNamesFor,
  search,
  setSearch,
  filter,
  setFilter,
  isFullAdmin,
  canEditEmployment,
  canEndContracts,
  coordinators,
  onEditStudios,
  onMessage,
}: {
  companyId: string;
  contracts: CompanyContract[] | undefined;
  isLoading: boolean;
  isError: boolean;
  studioOptions: { id: string; name: string }[];
  studioFilter: string;
  setStudioFilter: (id: string) => void;
  studioNamesFor: (ids: string[] | null | undefined) => string[];
  search: string;
  setSearch: (value: string) => void;
  filter: ContractFilter;
  setFilter: (value: ContractFilter) => void;
  isFullAdmin: boolean;
  canEditEmployment: boolean;
  canEndContracts: boolean;
  coordinators: CompanyCoordinator[] | undefined;
  /** Nur Firmen-Admins mit mehreren Studios; sonst `undefined`. */
  onEditStudios?: (contract: CompanyContract) => void;
  onMessage: (message: string | null) => void;
}) {
  // Deep-Link von der Übersicht, z. B. /team?tab=contracts&group=todo.
  const searchParams = useSearchParams();
  const [group, setGroup] = useState<BoardGroup | null>(() => {
    const g = searchParams.get("group");
    return g && g !== "archive" && (BOARD_GROUPS as string[]).includes(g) ? (g as BoardGroup) : null;
  });
  const [employment, setEmployment] = useState<EmploymentFilter>(ALL);
  const [openId, setOpenId] = useState<string | null>(null);
  const [focus, setFocus] = useState<DrawerFocus>(null);

  const { data: metaRows } = useCompanyContractMeta(companyId || undefined);
  const metaById = new Map((metaRows ?? []).map((m) => [m.id, m]));
  const { data: employmentRequests } = useCompanyEmploymentTypeRequests(companyId || undefined);
  const requestByContract = new Map((employmentRequests ?? []).map((r) => [r.contract_id, r]));
  // Lieferantennummer pflegen und sehen nur Firmen-Admins.
  const { data: billingOptions } = useContractBillingOptions(companyId || undefined, isFullAdmin);
  const optionsByContract = new Map((billingOptions ?? []).map((o) => [o.contract_id, o]));
  const review = useReviewContract(companyId);
  const confirm = useConfirmContract(companyId);

  const coordinatorByEmail = new Map(
    (coordinators ?? []).map((coord) => [coord.email.toLowerCase(), coord])
  );

  const contextFor = (c: CompanyContract): WorkflowContext => {
    const options = optionsByContract.get(c.id);
    return {
      isFullAdmin,
      canEditEmployment,
      hasRequest: requestByContract.has(c.id),
      supplierMissing: !!options && !options.supplier_number?.trim(),
    };
  };

  const steps = new Map<string, NextStep>();
  for (const c of contracts ?? []) steps.set(c.id, nextStep(c, contextFor(c)));
  const stepOf = (c: CompanyContract) => steps.get(c.id)!;

  // Verträge ohne Studio-Einschränkung gelten für alle Studios der Company.
  const matchesStudio = (ids: string[] | null | undefined) =>
    studioFilter === ALL || !ids || ids.length === 0 || ids.includes(studioFilter);
  const matchesEmployment = (c: CompanyContract) =>
    employment === ALL ||
    (employment === "unresolved" ? c.employment_type == null : c.employment_type === employment);

  const inScope = (contracts ?? []).filter(
    (c) =>
      matchesStudio(c.studio_ids) &&
      matchesEmployment(c) &&
      matchesSearch(search, c.trainer_name, c.trainer_email, ...studioNamesFor(c.studio_ids))
  );

  const counts: Record<ContractFilter, number> = {
    activeOpen: inScope.filter((c) => !isArchived(c)).length,
    active: inScope.filter((c) => c.status === "active").length,
    pending: inScope.filter((c) => c.status === "pending").length,
    archived: inScope.filter(isArchived).length,
    all: inScope.length,
  };
  const groupCount = (g: BoardGroup) =>
    inScope.filter((c) => !isArchived(c) && stepOf(c).group === g).length;

  const shown = inScope.filter((c) => {
    if (filter === "activeOpen" && isArchived(c)) return false;
    if (filter === "active" && c.status !== "active") return false;
    if (filter === "pending" && c.status !== "pending") return false;
    if (filter === "archived" && !isArchived(c)) return false;
    return !group || stepOf(c).group === group;
  });
  const grouped = BOARD_GROUPS.map((g) => [g, shown.filter((c) => stepOf(c).group === g)] as const).filter(
    ([, list]) => list.length > 0
  );

  const openContract = openId ? (contracts ?? []).find((c) => c.id === openId) ?? null : null;

  function openDrawer(id: string, nextFocus: DrawerFocus = null) {
    onMessage(null);
    setFocus(nextFocus);
    setOpenId(id);
  }

  function resetFilters() {
    setSearch("");
    setStudioFilter(ALL);
    setEmployment(ALL);
    setGroup(null);
    setFilter("activeOpen");
  }

  const filterTabs: { id: ContractFilter; label: string }[] = [
    { id: "activeOpen", label: t.contracts.filters.activeOpen },
    { id: "active", label: t.contracts.filters.active },
    { id: "pending", label: t.contracts.filters.pending },
    { id: "archived", label: t.contracts.filters.archived },
    { id: "all", label: t.contracts.filters.all },
  ];

  const tileTone: Record<Exclude<BoardGroup, "archive">, string> = {
    todo: "text-warning",
    wait: "text-link-600 dark:text-link-400",
    ready: "text-success",
  };

  if (isLoading) {
    return <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">{t.common.loading}</p>;
  }
  if (isError) {
    return <p className="rounded-xl border border-border bg-card p-6 text-sm text-destructive">{t.common.error}</p>;
  }
  if (!contracts || contracts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border bg-card p-10 text-center">
        <div className="flex size-11 items-center justify-center rounded-full bg-primary-50 text-primary dark:bg-primary-900/40">
          <Users className="size-5" />
        </div>
        <p className="font-medium">{t.contracts.companyEmpty}</p>
      </div>
    );
  }

  return (
    <div className="@container space-y-4">
      <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-3">
        {(["todo", "wait", "ready"] as const).map((g) => {
          const selected = group === g;
          return (
            <button
              key={g}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                setGroup(selected ? null : g);
                if (filter === "archived") setFilter("activeOpen");
              }}
              className={cn(
                "grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-0.5 rounded-xl border bg-card px-4 py-3.5 text-left transition-colors hover:border-primary",
                selected ? "border-primary ring-1 ring-primary" : "border-border"
              )}
              data-testid={`contract-tile-${g}`}
            >
              <b className={cn("row-span-2 font-heading text-[28px] leading-none font-extrabold", tileTone[g])}>
                {groupCount(g)}
              </b>
              <span className="font-bold">{B.tiles[g].title}</span>
              <span className="text-[13px] text-muted-foreground">{B.tiles[g].hint}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={B.filterLabel}
          className="inline-flex flex-wrap gap-0.5 rounded-[10px] bg-muted p-[3px]"
        >
          {filterTabs.map((tab) => {
            const selected = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setFilter(tab.id);
                  setGroup(null);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-[13px] font-semibold transition-colors",
                  selected
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] opacity-70">{counts[tab.id]}</span>
              </button>
            );
          })}
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t.trainers.searchPlaceholder}
          className="flex-1 sm:w-auto sm:min-w-56"
        />
        {studioOptions.length > 1 && (
          <Select value={studioFilter} onValueChange={(v) => setStudioFilter(String(v ?? ALL))}>
            <SelectTrigger aria-label={B.studioFilterLabel} className="w-full sm:w-auto">
              <SelectValue>
                {(v: string) =>
                  v === ALL ? B.allStudios : (studioOptions.find((s) => s.id === v)?.name ?? B.allStudios)
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{B.allStudios}</SelectItem>
              {studioOptions.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={employment} onValueChange={(v) => setEmployment((v ?? ALL) as EmploymentFilter)}>
          <SelectTrigger aria-label={B.employmentFilterLabel} className="w-full sm:w-auto">
            <SelectValue>
              {(v: string) =>
                v === ALL
                  ? B.employmentAll
                  : v === "unresolved"
                    ? t.contracts.employmentTypeUnresolved
                    : employmentTypeLabel(v)
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{B.employmentAll}</SelectItem>
            {EMPLOYMENT_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {employmentTypeLabel(type)}
              </SelectItem>
            ))}
            <SelectItem value="unresolved">{t.contracts.employmentTypeUnresolved}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {group && (
        <p className="text-[13px] text-muted-foreground">
          {fillTemplate(B.groupFiltered, { group: B.groups[group].title })} ·{" "}
          <button
            type="button"
            onClick={() => setGroup(null)}
            className="font-semibold text-link-600 underline-offset-2 hover:underline dark:text-link-400"
          >
            {B.showAll}
          </button>
        </p>
      )}

      {grouped.length === 0 ? (
        <div className="rounded-xl border border-border bg-card">
          {search.trim() || studioFilter !== ALL || employment !== ALL ? (
            <NoSearchResults onReset={resetFilters} />
          ) : (
            <div className="flex flex-col items-center gap-3 p-10 text-center">
              <p className="text-sm text-muted-foreground">
                {filter === "activeOpen" && !group ? t.trainers.emptyActiveOpen : B.empty}
              </p>
              {filter === "activeOpen" && !group && counts.archived > 0 ? (
                <Button variant="outline" size="sm" onClick={() => setFilter("archived")}>
                  {t.trainers.showArchive} ({counts.archived})
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  {B.resetFilters}
                </Button>
              )}
            </div>
          )}
        </div>
      ) : (
        grouped.map(([g, list]) => (
          <section key={g} className="space-y-2 pt-2" data-testid={`contract-group-${g}`}>
            <div className="flex items-baseline gap-2.5 px-0.5">
              <h2 className="font-heading text-[15px] font-bold">{B.groups[g].title}</h2>
              <span className="text-[13px] text-muted-foreground">
                {list.length} · {B.groups[g].hint}
              </span>
            </div>
            <div
              role="table"
              aria-label={B.groups[g].title}
              className="overflow-hidden rounded-xl border border-border bg-card"
            >
              <div
                role="row"
                className={cn(
                  ROW_GRID,
                  "hidden border-b border-border bg-muted/40 px-4 py-2 text-xs font-semibold text-muted-foreground @4xl:grid"
                )}
              >
                <span role="columnheader">{B.cols.trainer}</span>
                <span role="columnheader">{B.cols.employment}</span>
                <span role="columnheader">{B.cols.rate}</span>
                <span role="columnheader">{B.cols.billing}</span>
                <span role="columnheader" className="text-right">
                  {B.cols.next}
                </span>
              </div>
              {list.map((c) => (
                <ContractRow
                  key={c.id}
                  contract={c}
                  step={stepOf(c)}
                  checks={billingChecks(c, contextFor(c))}
                  studios={studioNamesFor(c.studio_ids)}
                  smallBusiness={metaById.get(c.id)?.kleinunternehmer === true}
                  createdAt={metaById.get(c.id)?.created_at ?? null}
                  requestedType={requestByContract.get(c.id)?.requested_type ?? null}
                  coordinatorStudios={(() => {
                    const coord = c.trainer_email
                      ? coordinatorByEmail.get(c.trainer_email.toLowerCase())
                      : undefined;
                    return coord ? studioNamesFor(coord.studio_ids) : null;
                  })()}
                  busy={review.isPending || confirm.isPending}
                  onOpen={(f) => openDrawer(c.id, f)}
                  onApprove={() =>
                    review.mutate(
                      { contractId: c.id, approve: true },
                      { onSuccess: () => onMessage(B.drawer.approved) }
                    )
                  }
                  onConfirm={() => confirm.mutate(c.id)}
                />
              ))}
            </div>
          </section>
        ))
      )}

      {review.isError && <p className="text-sm text-destructive">{t.roleModel.approveError}</p>}
      {confirm.isError && <p className="text-sm text-destructive">{t.creditNotes.confirmError}</p>}

      <ContractDetailDrawer
        companyId={companyId}
        contract={openContract}
        step={openContract ? stepOf(openContract) : null}
        checks={openContract ? billingChecks(openContract, contextFor(openContract)) : []}
        meta={openContract ? (metaById.get(openContract.id) ?? null) : null}
        request={openContract ? (requestByContract.get(openContract.id) ?? null) : null}
        billingOptions={openContract ? (optionsByContract.get(openContract.id) ?? null) : null}
        studios={openContract ? studioNamesFor(openContract.studio_ids) : []}
        isFullAdmin={isFullAdmin}
        canEditEmployment={canEditEmployment}
        canEndContracts={canEndContracts}
        focus={focus}
        onClose={() => setOpenId(null)}
        onEditStudios={
          onEditStudios && openContract && !isArchived(openContract)
            ? () => {
                const c = openContract;
                setOpenId(null);
                onEditStudios(c);
              }
            : undefined
        }
        onMessage={onMessage}
      />
    </div>
  );
}

function ContractRow({
  contract: c,
  step,
  checks,
  studios,
  smallBusiness,
  createdAt,
  requestedType,
  coordinatorStudios,
  busy,
  onOpen,
  onApprove,
  onConfirm,
}: {
  contract: CompanyContract;
  step: NextStep;
  checks: ReturnType<typeof billingChecks>;
  studios: string[];
  smallBusiness: boolean;
  createdAt: string | null;
  requestedType: string | null;
  coordinatorStudios: string[] | null;
  busy: boolean;
  onOpen: (focus?: DrawerFocus) => void;
  onApprove: () => void;
  onConfirm: () => void;
}) {
  const name = c.trainer_name || c.trainer_email;
  const archived = isArchived(c);
  const amount = formatRateAmount(c.rate_amount);
  const model = rateModelLabel(c.rate_model);
  const showSmallBusiness = smallBusiness && c.employment_type === "freelancer";

  const sub = (() => {
    switch (step.reason) {
      case "approval":
        return c.created_by_name
          ? fillTemplate(B.sub.approval, { name: c.created_by_name })
          : B.sub.approvalNoName;
      case "approvalWaiting":
        return B.sub.approvalWaiting;
      case "request":
        return B.sub.request;
      case "unresolved":
      case "unresolvedWaiting":
        return B.sub.unresolved;
      case "offerOpen":
        return waitingLabel(createdAt);
      case "gaps":
        return B.sub.gaps;
      case "confirm":
        return B.sub.confirm;
      case "reconfirm":
        return B.sub.reconfirm;
      case "supplier":
        return B.sub.supplier;
      default:
        return null;
    }
  })();

  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  const statusText =
    c.approval_status === "pending_approval" ? B.approvalChip : t.contracts.status[c.status];

  const action = (() => {
    switch (step.action) {
      case "approve":
        return (
          <Button size="sm" disabled={busy} onClick={stop(onApprove)} data-testid={`approve-contract-${c.id}`}>
            {B.actions.approve}
          </Button>
        );
      case "confirm":
      case "reconfirm":
        return (
          <Button size="sm" disabled={busy} onClick={stop(onConfirm)} data-testid={`confirm-contract-${c.id}`}>
            {B.actions[step.action]}
          </Button>
        );
      case "employment":
      case "request":
        return (
          <Button size="sm" onClick={stop(() => onOpen("employment"))} data-testid={`contract-employment-${c.id}`}>
            {B.actions[step.action]}
          </Button>
        );
      case "supplier":
        return (
          <Button size="sm" variant="outline" onClick={stop(() => onOpen("supplier"))}>
            {B.actions.supplier}
          </Button>
        );
      default:
        return null;
    }
  })();

  return (
    <div
      role="row"
      tabIndex={0}
      onClick={() => onOpen()}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        ROW_GRID,
        "cursor-pointer border-t border-border px-4 py-3 text-left transition-colors outline-none first:border-t-0 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&:nth-child(2)]:border-t-0",
        archived && "text-muted-foreground"
      )}
      data-testid={`contract-row-${c.id}`}
    >
      <div role="cell" className="flex min-w-0 items-center gap-3">
        <div className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-primary-100 font-heading text-xs font-bold text-primary-700 dark:bg-primary-900/60 dark:text-primary-200">
          {getInitials(c.trainer_name, c.trainer_email)}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-bold text-foreground">{name}</span>
            {coordinatorStudios && (
              <Chip tone="link" title={coordinatorStudios.join(", ")}>
                <ShieldCheck className="size-3" />
                {t.trainers.alsoCoordinator}
              </Chip>
            )}
          </div>
          {c.trainer_name && (
            <p className="truncate text-[13px] text-muted-foreground">{c.trainer_email}</p>
          )}
          <p className="truncate text-[13px] text-muted-foreground">
            {studios.length > 0 ? studios.join(", ") : t.trainers.allStudiosBadge} · {contractDateLabel(c)}
          </p>
          <div className="mt-1 flex flex-wrap gap-1.5 @4xl:hidden">
            <EmploymentChip type={c.employment_type} />
            {showSmallBusiness && <SmallBusinessChip />}
            <Chip tone="ghost">
              {amount} {model}
            </Chip>
          </div>
        </div>
      </div>

      <div role="cell" className="hidden flex-wrap items-center gap-1 @4xl:flex">
        <EmploymentChip type={c.employment_type} />
        {showSmallBusiness && <SmallBusinessChip />}
        {requestedType && !archived && <EmploymentTypeRequestedBadge requestedType={requestedType} />}
      </div>

      <div role="cell" className="hidden @4xl:block">
        <b className="font-heading text-[15px] font-bold whitespace-nowrap text-foreground">{amount}</b>
        <span className="block text-[12.5px] text-muted-foreground">{model}</span>
      </div>

      <div role="cell" className="@lg:col-start-1 @4xl:col-start-auto">
        {archived ? (
          <span className="text-[13px] text-muted-foreground">–</span>
        ) : (
          <BillingChecksSummary checks={checks} />
        )}
      </div>

      <div
        role="cell"
        className="flex flex-col items-start gap-1 @lg:col-start-2 @lg:row-start-1 @lg:items-end @lg:text-right @4xl:col-start-auto @4xl:row-start-auto"
      >
        {action ?? (
          c.approval_status === "pending_approval" ? (
            <Chip tone="warn">{B.approvalChip}</Chip>
          ) : (
            <ContractStatusBadge status={c.status} />
          )
        )}
        {(action || sub) && (
          <small className="text-[12.5px] text-muted-foreground">
            {action ? [statusText, sub].filter(Boolean).join(" · ") : sub}
          </small>
        )}
      </div>
    </div>
  );
}
