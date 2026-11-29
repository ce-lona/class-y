"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronRight, Clock, Download, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContractStatusBadge } from "@/components/contract-status-badge";
import { Chip, formatRateAmount, rateModelLabel } from "@/components/contract-chips";
import { contractDateLabel, waitingLabel } from "@/components/contract-board";
import { ContractDetailDrawer, type DrawerFocus } from "@/components/contract-detail-drawer";
import { matchesSearch, NoSearchResults, SearchInput } from "@/components/list-toolbar";
import { TeamMemberPanel } from "@/components/team-member-panel";
import { StickyPageHeader } from "@/components/sticky-page-header";
import { useCompanyTeam } from "@/hooks/useTeam";
import { useCompanyContractMeta, useCompanyContracts, useReviewContract } from "@/hooks/useContracts";
import { useConfirmContract } from "@/hooks/useCreditNotes";
import { useContractBillingOptions } from "@/hooks/useBillingRules";
import { useCompanyEmploymentTypeRequests } from "@/hooks/useEmploymentType";
import { useStudioFilter } from "@/hooks/useStudioFilter";
import { downloadCsv } from "@/lib/csv";
import { employmentTypeLabel } from "@/lib/employmentType";
import { billingChecks, nextStep, type NextStep, type WorkflowContext } from "@/lib/contractWorkflow";
import { sortTeam, type TeamMember, type TeamRole } from "@/lib/team";
import type { CompanyContract } from "@/lib/contracts";
import { fillTemplate, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const G = t.teamGroups;
const B = t.contractBoard;

export type TeamGroup = "todo" | "wait" | "team" | "archive";

const ROLES: TeamRole[] = ["company_admin", "coordinator", "bookkeeper", "trainer"];

const roleLabel: Record<TeamRole, string> = {
  company_admin: t.team.roleAdmin,
  coordinator: t.team.roleStudioAdmin,
  bookkeeper: t.team.roleBookkeeper,
  trainer: t.team.roleTrainer,
};

const roleBadge: Record<TeamRole, string> = {
  company_admin: "bg-accent text-accent-foreground",
  coordinator: "bg-link-500/12 text-link-600 dark:text-link-400",
  bookkeeper: "bg-success-bg text-success",
  trainer: "bg-muted text-foreground/80",
};

const roleAvatar: Record<TeamRole, string> = {
  company_admin: "bg-primary text-primary-foreground",
  coordinator: "bg-link-600 text-white",
  bookkeeper: "bg-success text-white",
  trainer: "border border-border bg-muted text-foreground",
};

/** Eine Person mit allen ihren Rollen in dieser Firma (die RPC liefert eine Zeile je Rolle). */
interface Person {
  key: string;
  email: string;
  name: string | null;
  roles: TeamRole[];
  byRole: Partial<Record<TeamRole, TeamMember>>;
  contract: CompanyContract | null;
  step: NextStep | null;
  group: TeamGroup;
}

/** Neuester Vertrag je E-Mail (aktiv/offen vor beendet). */
function latestContracts(contracts: CompanyContract[]): Map<string, CompanyContract> {
  const rank = { pending: 0, active: 0, ended: 1, declined: 2 } as const;
  const map = new Map<string, CompanyContract>();
  for (const c of contracts) {
    const key = c.trainer_email.toLowerCase();
    const prev = map.get(key);
    if (
      !prev ||
      rank[c.status] < rank[prev.status] ||
      (rank[c.status] === rank[prev.status] && c.valid_from > prev.valid_from)
    ) {
      map.set(key, c);
    }
  }
  return map;
}

/**
 * Team (Company-Admins) als eine Liste ohne Tabs: oben „Zu prüfen“ und „Warten auf andere“
 * (Vertragsstatus aus lib/contractWorkflow), darunter alle übrigen, beendete Verträge eingeklappt.
 * Admins, Kurskoordination und Buchhaltung findet man über den Rollenfilter. Vertragsdaten stehen
 * als zweite Zeile; Klick öffnet das Personen-Panel, der Button rechts den nächsten Schritt.
 */
export function TeamGroups({
  header,
  companyId,
  companyName,
  initialGroup,
  canEndContracts,
  onEditStudios,
  onEditCoordinator,
  onManageBookkeepers,
  onMessage,
}: {
  /** Seitenkopf (Titel, Button, Meldungen); steht mit Filter und Suche fest oben. */
  header: ReactNode;
  companyId: string;
  companyName: string;
  /** Deep-Link aus der Übersicht (?group=todo|wait): Abschnitt nach oben scrollen. */
  initialGroup?: "todo" | "wait" | null;
  canEndContracts: boolean;
  onEditStudios?: (contract: CompanyContract) => void;
  onEditCoordinator: (member: TeamMember) => void;
  onManageBookkeepers: () => void;
  onMessage: (message: string | null) => void;
}) {
  const { data: team, isLoading, isError } = useCompanyTeam(companyId);
  const { data: contracts } = useCompanyContracts(companyId);
  const { data: metaRows } = useCompanyContractMeta(companyId || undefined);
  const { data: employmentRequests } = useCompanyEmploymentTypeRequests(companyId || undefined);
  const { data: billingOptions } = useContractBillingOptions(companyId || undefined);
  const review = useReviewContract(companyId);
  const confirm = useConfirmContract(companyId);
  const { studios, studioId, isAll } = useStudioFilter();

  const [role, setRole] = useState<TeamRole | "all">("all");
  const [search, setSearch] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [panel, setPanel] = useState<{ key: string; role: TeamRole } | null>(null);
  const [drawer, setDrawer] = useState<{ id: string; focus: DrawerFocus } | null>(null);
  const [roleMessage, setRoleMessage] = useState<string | null>(null);

  const metaById = useMemo(() => new Map((metaRows ?? []).map((m) => [m.id, m])), [metaRows]);
  const requestByContract = useMemo(
    () => new Map((employmentRequests ?? []).map((r) => [r.contract_id, r])),
    [employmentRequests],
  );
  const optionsByContract = useMemo(
    () => new Map((billingOptions ?? []).map((o) => [o.contract_id, o])),
    [billingOptions],
  );
  const studioName = useMemo(() => new Map(studios.map((s) => [s.id, s.name])), [studios]);
  const studioNames = (ids: string[] | null | undefined) =>
    (ids ?? []).map((id) => studioName.get(id)).filter((n): n is string => !!n);

  const contextFor = (c: CompanyContract): WorkflowContext => {
    const options = optionsByContract.get(c.id);
    return {
      isFullAdmin: true,
      canEditEmployment: true,
      hasRequest: requestByContract.has(c.id),
      supplierMissing: !!options && !options.supplier_number?.trim(),
    };
  };

  const people = useMemo<Person[]>(() => {
    const contractByEmail = latestContracts(contracts ?? []);
    const map = new Map<string, Person>();
    for (const m of sortTeam(team ?? [])) {
      const key = m.user_id ?? m.email.toLowerCase();
      const p =
        map.get(key) ??
        ({ key, email: m.email, name: m.full_name, roles: [], byRole: {}, contract: null, step: null, group: "team" } as Person);
      if (!p.roles.includes(m.role)) p.roles.push(m.role);
      p.byRole[m.role] = m;
      p.name = p.name || m.full_name;
      map.set(key, p);
    }
    for (const p of map.values()) {
      if (!p.roles.includes("trainer")) continue;
      const c = contractByEmail.get(p.email.toLowerCase()) ?? null;
      p.contract = c;
      if (!c) continue;
      p.step = nextStep(c, contextFor(c));
      const g = p.step.group;
      p.group =
        g === "todo" || g === "wait" ? g : g === "archive" && p.roles.length === 1 ? "archive" : "team";
    }
    return [...map.values()];
    // contextFor liest nur die memoisierten Maps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team, contracts, requestByContract, optionsByContract]);

  const sectionRefs = useRef<Partial<Record<TeamGroup, HTMLElement | null>>>({});
  const scrolled = useRef(false);
  const stickyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!initialGroup || scrolled.current || isLoading) return;
    const el = sectionRefs.current[initialGroup];
    if (el) {
      // Unter den festen Seitenkopf scrollen, damit Titel und Filter sichtbar bleiben.
      const offset = (stickyRef.current?.offsetHeight ?? 0) + 12;
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset });
      scrolled.current = true;
    }
  }, [initialGroup, isLoading, people]);

  if (isLoading || isError)
    return (
      <div className="space-y-4">
        {header}
        <p className={cn("text-sm", isError ? "text-destructive" : "text-muted-foreground")}>
          {isError ? t.team.loadError : t.common.loading}
        </p>
      </div>
    );

  const studioIdsOf = (p: Person): string[] | null => {
    if (p.roles.includes("company_admin")) return null;
    if (p.contract) return p.contract.studio_ids ?? [];
    if (p.roles.includes("coordinator")) return p.byRole.coordinator?.studio_ids ?? [];
    return null; // Buchhaltung: ganze Firma
  };
  const studiosText = (p: Person) => {
    const ids = studioIdsOf(p);
    if (ids === null) return t.team.wholeCompany;
    return ids.length === 0 ? t.team.allStudios : studioNames(ids).join(", ");
  };

  const inScope = people.filter((p) => {
    const ids = studioIdsOf(p);
    const studioOk = isAll || ids === null || ids.length === 0 || ids.includes(studioId);
    return (
      studioOk &&
      matchesSearch(search, p.name, p.email, studiosText(p), ...p.roles.map((r) => roleLabel[r]))
    );
  });
  const visible = inScope.filter((p) => role === "all" || p.roles.includes(role));
  const byGroup = (g: TeamGroup) => visible.filter((p) => p.group === g);
  const roleCount = (r: TeamRole) => inScope.filter((p) => p.roles.includes(r)).length;

  const panelPerson = panel ? people.find((p) => p.key === panel.key) ?? null : null;
  const panelMember = panelPerson ? (panelPerson.byRole[panel!.role] ?? null) : null;
  const openContract = drawer ? (contracts ?? []).find((c) => c.id === drawer.id) ?? null : null;

  function openPerson(p: Person) {
    onMessage(null);
    const role = p.group === "todo" || p.group === "wait" || p.group === "archive" ? "trainer" : p.roles[0];
    setPanel({ key: p.key, role });
  }

  function exportCsv() {
    downloadCsv(
      `team-${companyName}`,
      [t.team.colPerson, t.team.panelEmail, t.team.colRole, t.team.colStudios, t.team.colContract, t.team.colStatus],
      visible.map((p) => [
        p.name ?? "",
        p.email,
        p.roles.map((r) => roleLabel[r]).join(", "),
        studiosText(p),
        p.contract
          ? `${employmentTypeLabel(p.contract.employment_type)} · ${formatRateAmount(p.contract.rate_amount)} ${rateModelLabel(p.contract.rate_model)}`
          : "",
        p.step ? G.reasons[p.step.reason] : t.team.statusActive,
      ]),
    );
  }

  if (people.length === 0) {
    return (
      <div className="space-y-4">
        {header}
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border bg-card p-10 text-center">
          <Users className="size-8 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">{t.team.empty}</p>
        </div>
      </div>
    );
  }

  const section = (g: Exclude<TeamGroup, "archive">, Icon: typeof Users, list: Person[]) =>
    list.length === 0 ? null : (
      <section
        key={g}
        ref={(el) => {
          sectionRefs.current[g] = el;
        }}
        className="space-y-1.5"
        data-testid={`team-group-${g}`}
      >
        <div className="flex items-center gap-1.5 px-0.5 text-xs font-bold text-muted-foreground">
          <Icon className="size-3.5" />
          <h2>{G.groups[g].title}</h2>
          <span
            className={cn(
              "rounded-full px-1.5 text-[11px] leading-[17px]",
              g === "todo" ? "bg-warning-bg text-warning" : "bg-muted text-muted-foreground",
            )}
          >
            {list.length}
          </span>
          {G.groups[g].hint && <span className="font-normal">· {G.groups[g].hint}</span>}
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{list.map((p) => row(p, g === "todo"))}</div>
      </section>
    );

  const row = (p: Person, highlight: boolean) => {
    const c = p.contract;
    const step = p.step;
    const archived = p.group === "archive";
    const primary = p.roles[0];
    const line: React.ReactNode[] = [];
    if (c && !(step?.group === "archive" && !archived)) {
      line.push(
        c.employment_type == null ? (
          <span key="e" className="inline-flex items-center gap-1 font-semibold text-warning">
            <AlertTriangle className="size-3" />
            {t.contracts.employmentTypeUnresolved}
          </span>
        ) : (
          <span key="e">{employmentTypeLabel(c.employment_type)}</span>
        ),
        <span key="r" className="whitespace-nowrap">
          {formatRateAmount(c.rate_amount)} {rateModelLabel(c.rate_model)}
        </span>,
        <span key="d" className="whitespace-nowrap">
          {contractDateLabel(c)}
        </span>,
      );
    } else if (p.roles.includes("company_admin")) {
      line.push(<span key="a">{G.adminLine}</span>);
    } else if (p.roles.includes("bookkeeper") && !p.roles.includes("coordinator")) {
      line.push(<span key="b">{G.bookkeeperLine}</span>);
    }
    line.push(
      <span key="s" title={studiosText(p)}>
        {studiosText(p)}
      </span>,
    );

    const sub = (() => {
      if (!c || !step) return null;
      switch (step.reason) {
        case "approval":
          return c.created_by_name ? fillTemplate(B.sub.approval, { name: c.created_by_name }) : B.sub.approvalNoName;
        case "offerOpen":
          return waitingLabel(metaById.get(c.id)?.created_at ?? null) ?? G.reasons.offerOpen;
        case "ready":
        case "ended":
        case "declined":
          return null;
        default:
          return G.reasons[step.reason];
      }
    })();

    const stop = (fn: () => void) => (e: React.MouseEvent) => {
      e.stopPropagation();
      fn();
    };
    const busy = review.isPending || confirm.isPending;
    const action = (() => {
      if (!c || !step?.action) return null;
      switch (step.action) {
        case "approve":
          return (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={stop(() =>
                review.mutate({ contractId: c.id, approve: true }, { onSuccess: () => onMessage(B.drawer.approved) }),
              )}
              data-testid={`approve-contract-${c.id}`}
            >
              {B.actions.approve}
            </Button>
          );
        case "confirm":
        case "reconfirm":
          return (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={stop(() => confirm.mutate(c.id))}
              data-testid={`confirm-contract-${c.id}`}
            >
              {B.actions[step.action]}
            </Button>
          );
        default:
          return (
            <Button
              size="sm"
              variant="outline"
              onClick={stop(() => {
                onMessage(null);
                setDrawer({ id: c.id, focus: step.action === "supplier" ? "supplier" : "employment" });
              })}
              data-testid={`contract-${step.action}-${c.id}`}
            >
              {B.actions[step.action!]}
            </Button>
          );
      }
    })();

    const status = (() => {
      if (action) return null;
      if (c && step && step.group !== "ready" && !(step.group === "archive" && !archived)) {
        if (step.group === "archive") return <ContractStatusBadge status={c.status} />;
        return (
          <Chip tone="neutral">
            <Clock className="size-3" />
            {G.reasons[step.reason]}
          </Chip>
        );
      }
      return null;
    })();

    const reasonText = step ? G.reasons[step.reason] : null;
    const subShown = action ? sub : sub && sub !== reasonText ? sub : null;

    return (
      <div
        key={p.key}
        role="button"
        tabIndex={0}
        onClick={() => openPerson(p)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openPerson(p);
          }
        }}
        className={cn(
          "flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-xl border bg-card px-3.5 py-3 transition-colors outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring",
          highlight ? "border-warning/35 bg-warning-bg/40 hover:bg-warning-bg/60" : "border-border",
          archived && "text-muted-foreground",
        )}
        data-testid="team-row"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-full font-heading text-[11px] font-extrabold",
              roleAvatar[primary],
            )}
          >
            {getInitials(p.name, p.email)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className={cn("truncate font-semibold", !archived && "text-foreground")}>{p.name || p.email}</span>
              {p.roles.map((r) => (
                <span
                  key={r}
                  className={cn("shrink-0 rounded-md px-1.5 text-[12px] leading-5 font-bold whitespace-nowrap", roleBadge[r])}
                >
                  {roleLabel[r]}
                </span>
              ))}
            </div>
            {p.name && <div className="truncate text-[12.5px] leading-tight text-muted-foreground">{p.email}</div>}
          </div>
          {(action || status) && <div className="shrink-0">{action ?? status}</div>}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 pl-[38px] text-[12.5px] text-muted-foreground">
          {line.map((node, i) => (
            <span key={i} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && <span aria-hidden className="size-[3px] shrink-0 rounded-full bg-border" />}
              {node}
            </span>
          ))}
        </div>
        {subShown && (
          <div className={cn("pl-[38px] text-[12.5px]", highlight ? "font-semibold text-warning" : "text-muted-foreground")}>
            {subShown}
          </div>
        )}
      </div>
    );
  };

  const archived = byGroup("archive");

  return (
    <div className="space-y-4">
      <StickyPageHeader ref={stickyRef}>
      {header}
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={G.roleFilterLabel} className="flex flex-wrap gap-1.5">
          {(["all", ...ROLES] as const).map((r) => {
            const selected = role === r;
            return (
              <button
                key={r}
                type="button"
                aria-pressed={selected}
                onClick={() => setRole(r)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
                  selected
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card text-foreground/80 hover:border-muted-foreground",
                )}
              >
                <span>{r === "all" ? G.roleAll : G.rolePills[r]}</span>
                <span className={cn("font-bold tabular-nums", selected ? "text-background/75" : "text-muted-foreground")}>
                  {r === "all" ? inScope.length : roleCount(r)}
                </span>
              </button>
            );
          })}
        </div>
        <SearchInput value={search} onChange={setSearch} placeholder={t.team.searchPlaceholder} />
        <span className="flex-1" />
        <Button variant="outline" size="sm" onClick={exportCsv} className="gap-1.5">
          <Download className="size-3.5" />
          {G.export}
        </Button>
      </div>
      </StickyPageHeader>
      {roleMessage && (
        <div className="rounded-xl border border-success/20 bg-success-bg px-4 py-3 text-sm font-medium text-success">
          {roleMessage}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="rounded-xl border border-border bg-card">
          <NoSearchResults
            onReset={() => {
              setSearch("");
              setRole("all");
            }}
          />
        </div>
      ) : (
        <>
          {section("todo", AlertTriangle, byGroup("todo"))}
          {section("wait", Clock, byGroup("wait"))}
          {section("team", Users, byGroup("team"))}
          {archived.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-border bg-card" data-testid="team-group-archive">
              <button
                type="button"
                aria-expanded={archiveOpen}
                onClick={() => setArchiveOpen((v) => !v)}
                className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-[13px] font-semibold text-muted-foreground hover:bg-muted/40"
              >
                <ChevronRight className={cn("size-3.5 transition-transform", archiveOpen && "rotate-90")} />
                {archived.length === 1 ? G.archiveOne : fillTemplate(G.archive, { count: archived.length })}
              </button>
              {archiveOpen && (
                <div className="grid gap-2.5 border-t border-border p-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {archived.map((p) => row(p, false))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {review.isError && <p className="text-sm text-destructive">{t.roleModel.approveError}</p>}
      {confirm.isError && <p className="text-sm text-destructive">{t.creditNotes.confirmError}</p>}

      {panelPerson && panelMember && (
        <TeamMemberPanel
          member={panelMember}
          contract={panelMember.role === "trainer" ? panelPerson.contract : null}
          companyId={companyId}
          companyName={companyName}
          studios={studios}
          canManage
          heldRoles={panelPerson.roles}
          adminCount={people.filter((p) => p.roles.includes("company_admin")).length}
          onRoleChanged={(message) => {
            setPanel(null);
            setRoleMessage(message);
          }}
          onClose={() => setPanel(null)}
          onOpenDetails={(m) => {
            setPanel(null);
            if (m.role === "trainer" && panelPerson.contract) setDrawer({ id: panelPerson.contract.id, focus: null });
            else if (m.role === "coordinator") onEditCoordinator(m);
            else if (m.role === "bookkeeper") onManageBookkeepers();
          }}
        />
      )}

      <ContractDetailDrawer
        companyId={companyId}
        contract={openContract}
        step={openContract ? nextStep(openContract, contextFor(openContract)) : null}
        checks={openContract ? billingChecks(openContract, contextFor(openContract)) : []}
        meta={openContract ? (metaById.get(openContract.id) ?? null) : null}
        request={openContract ? (requestByContract.get(openContract.id) ?? null) : null}
        billingOptions={openContract ? (optionsByContract.get(openContract.id) ?? null) : null}
        studios={openContract ? studioNames(openContract.studio_ids) : []}
        isFullAdmin
        canEditEmployment
        canEndContracts={canEndContracts}
        focus={drawer?.focus ?? null}
        onClose={() => setDrawer(null)}
        onEditStudios={
          onEditStudios && openContract && openContract.status !== "ended" && openContract.status !== "declined"
            ? () => {
                const c = openContract;
                setDrawer(null);
                onEditStudios(c);
              }
            : undefined
        }
        onMessage={onMessage}
      />
    </div>
  );
}
