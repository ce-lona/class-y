"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Download, Mail, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatRateAmount, rateModelLabel } from "@/components/contract-chips";
import { matchesSearch } from "@/components/list-toolbar";
import {
  ColumnFilter,
  FilterBar,
  ListAvatar,
  ListCell,
  ListEmptyRow,
  ListPage,
  ListRow,
  ListTable,
  ListTh,
  ReviewButton,
  ReviewCard,
  ReviewRow,
  reviewLinkClass,
  useListFilters,
} from "@/components/list-page";
import { HintBadge, StatusTag } from "@/components/status-tag";
import { PersonPanel, roleAvatar, roleLabel } from "@/components/person-panel";
import { useCompanyTeam } from "@/hooks/useTeam";
import { useCompanyContractMeta, useCompanyContracts, useReviewContract } from "@/hooks/useContracts";
import { useConfirmContract } from "@/hooks/useCreditNotes";
import { useContractBillingOptions } from "@/hooks/useBillingRules";
import { useCompanyEmploymentTypeRequests } from "@/hooks/useEmploymentType";
import { useStudioFilter } from "@/hooks/useStudioFilter";
import { downloadCsv } from "@/lib/csv";
import { EMPLOYMENT_TYPES, employmentTypeLabel } from "@/lib/employmentType";
import { daysSince, gapChecks, latestContracts, nextStep, type NextStep, type WorkflowContext } from "@/lib/contractWorkflow";
import type { FilterColumn, FilterOption, FilterPreset, TagColor } from "@/lib/listFilters";
import { sortTeam, type TeamMember, type TeamRole } from "@/lib/team";
import type { CompanyContract } from "@/lib/contracts";
import { fillTemplate, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const G = t.teamGroups;
const B = t.contractBoard;
const L = t.listSchema.personal;

function waitingLabel(iso: string | null | undefined): string | null {
  const days = daysSince(iso);
  if (days == null) return null;
  if (days === 0) return B.sub.waitingToday;
  if (days === 1) return B.sub.waitingOne;
  return fillTemplate(B.sub.waitingDays, { count: days });
}

export type TeamGroup = "todo" | "wait" | "team" | "archive";

const ROLES: TeamRole[] = ["company_admin", "coordinator", "bookkeeper", "trainer"];

/** Rollenfarben (Punkt auf grauem Tag), gleich in Pill, Spaltenfilter und Zeile. */
export const ROLE_COLOR: Record<TeamRole, TagColor> = {
  company_admin: "petrol",
  coordinator: "sky",
  bookkeeper: "rose",
  trainer: "lavender",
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

/** Gründe, bei denen die Person selbst etwas tun muss (Angebot annehmen, Stammdaten ergänzen). */
const REMINDABLE = new Set(["offerOpen", "gaps"]);

/**
 * Personal (Company-Admins) im Listen-Schema: oben die gelbe Prüf-Card mit allen Personen, bei denen
 * etwas offen ist (Freigaben, Bestätigungen, Angebote, fehlende Stammdaten; Vertragsstatus aus
 * lib/contractWorkflow), darunter Filterleiste und Liste aller übrigen. Beendete Vereinbarungen lassen
 * sich unter der Liste einblenden. Klick öffnet das Personen-Panel.
 */
export function TeamGroups({
  header,
  companyId,
  companyName,
  initialGroup,
  initialPerson,
  isFullAdmin = true,
  canEditEmployment = true,
  canEndContracts,
  onNewAgreement,
  onEditCoordinator,
  onManageBookkeepers,
  onMessage,
}: {
  /** Seitenkopf (Titel, Button, Meldungen). */
  header: ReactNode;
  companyId: string;
  companyName: string;
  /** Deep-Link aus der Übersicht (?group=todo|wait): zur Prüf-Card scrollen. */
  initialGroup?: "todo" | "wait" | null;
  /** Deep-Link aus Übersicht/Abrechnung (?person=user_id oder E-Mail): Personen-Panel direkt öffnen. */
  initialPerson?: string | null;
  /** False für Kurskoordination: nur Trainer:innen der eigenen Studios, ohne Admin-Aktionen. */
  isFullAdmin?: boolean;
  canEditEmployment?: boolean;
  canEndContracts: boolean;
  /** „Neue Vereinbarung“ im Personen-Panel: Angebotsformular mit dieser Person öffnen. */
  onNewAgreement?: (person: { email: string; name: string | null; contract: CompanyContract | null }) => void;
  onEditCoordinator?: (member: TeamMember) => void;
  onManageBookkeepers?: () => void;
  onMessage: (message: string | null) => void;
}) {
  const { data: team, isLoading: teamLoading, isError: teamError } = useCompanyTeam(companyId, isFullAdmin);
  const { data: contracts, isLoading: contractsLoading, isError: contractsError } = useCompanyContracts(companyId);
  const isLoading = isFullAdmin ? teamLoading : contractsLoading;
  const isError = isFullAdmin ? teamError : contractsError;
  const { data: metaRows } = useCompanyContractMeta(companyId || undefined);
  const { data: employmentRequests } = useCompanyEmploymentTypeRequests(companyId || undefined);
  const { data: billingOptions } = useContractBillingOptions(companyId || undefined, isFullAdmin);
  const review = useReviewContract(companyId);
  const confirm = useConfirmContract(companyId);
  const { studios, studioId, isAll } = useStudioFilter();

  const [search, setSearch] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [panel, setPanel] = useState<{ key: string } | null>(null);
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
      isFullAdmin,
      canEditEmployment,
      hasRequest: requestByContract.has(c.id),
      supplierMissing: isFullAdmin && !!options && !options.supplier_number?.trim(),
    };
  };

  const people = useMemo<Person[]>(() => {
    const contractByEmail = latestContracts(contracts ?? []);
    if (!isFullAdmin) {
      return [...contractByEmail.values()]
        .sort((a, b) => (a.trainer_name || a.trainer_email).localeCompare(b.trainer_name || b.trainer_email, "de"))
        .map((c) => {
          const step = nextStep(c, contextFor(c));
          const g = step.group;
          const group: TeamGroup = g === "todo" || g === "wait" ? g : g === "archive" ? "archive" : "team";
          const trainerMember: TeamMember = {
            user_id: "",
            email: c.trainer_email,
            full_name: c.trainer_name,
            role: "trainer",
            studio_ids: c.studio_ids ?? null,
            contract_status: c.status,
            updated_at: null,
          };
          return {
            key: c.trainer_email.toLowerCase(),
            email: c.trainer_email,
            name: c.trainer_name,
            roles: ["trainer"] as TeamRole[],
            byRole: { trainer: trainerMember },
            contract: c,
            step,
            group,
          };
        });
    }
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
    // contextFor liest nur die memoisierten Maps und stabilen Rollen-Flags.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullAdmin, canEditEmployment, team, contracts, requestByContract, optionsByContract]);

  // Vertragsdaten nur zeigen, wenn die Vereinbarung zur Gruppe der Person passt (beendete nur im Archiv).
  const showsContract = (p: Person) => !!p.contract && !(p.step?.group === "archive" && p.group !== "archive");
  const rateText = (p: Person) =>
    showsContract(p) ? `${formatRateAmount(p.contract!.rate_amount)} ${rateModelLabel(p.contract!.rate_model)}` : null;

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
  const reviewPeople = [
    ...inScope.filter((p) => p.group === "todo"),
    ...inScope.filter((p) => p.group === "wait"),
  ];
  const listPeople = inScope.filter((p) => p.group === "team" || (archiveOpen && p.group === "archive"));
  const archivedCount = inScope.filter((p) => p.group === "archive").length;

  // Spaltenfilter: Rolle, Art, Satz. Personen ohne Vereinbarung stehen unter „Ohne …“.
  const rateValues = new Map<string, number>();
  for (const p of people) {
    if (showsContract(p)) rateValues.set(rateText(p)!, Number(p.contract!.rate_amount));
  }
  const rateOptions: FilterOption[] = [
    ...[...rateValues.entries()]
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      .map(([v]) => ({ value: v, label: v })),
    { value: "none", label: L.noRate },
  ];
  const columns: FilterColumn<Person>[] = [
    ...(isFullAdmin
      ? [
          {
            key: "role",
            label: G.cols.role,
            values: (p: Person) => p.roles,
            options: ROLES.map((r) => ({ value: r, label: roleLabel[r], color: ROLE_COLOR[r] })),
          },
        ]
      : []),
    {
      key: "employment",
      label: G.cols.employment,
      values: (p) => [showsContract(p) ? (p.contract!.employment_type ?? "unresolved") : "none"],
      options: [
        ...EMPLOYMENT_TYPES.map((e) => ({ value: e, label: employmentTypeLabel(e) })),
        { value: "unresolved", label: t.contracts.employmentTypeUnresolved },
        ...(isFullAdmin ? [{ value: "none", label: L.noAgreement }] : []),
      ],
    },
    { key: "rate", label: G.cols.rate, values: (p) => [rateText(p) ?? "none"], options: rateOptions },
  ];
  const presets: FilterPreset[] = [
    ...(isFullAdmin
      ? [{ id: "admin", label: L.presets.admin, color: "petrol" as const, set: { role: ["company_admin", "coordinator", "bookkeeper"] } }]
      : []),
    {
      id: "employees",
      label: L.presets.employees,
      color: "lavender",
      set: isFullAdmin ? { role: ["trainer"], employment: ["minijob", "festangestellt"] } : { employment: ["minijob", "festangestellt"] },
    },
    {
      id: "freelancers",
      label: L.presets.freelancers,
      color: "sky",
      set: isFullAdmin ? { role: ["trainer"], employment: ["freelancer"] } : { employment: ["freelancer"] },
    },
  ];
  const list = useListFilters({ rows: listPeople, columns, presets });
  const visible = list.filtered;

  const reviewRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!initialGroup || scrolled.current || isLoading) return;
    const el = reviewRef.current?.querySelector("section");
    if (el) {
      el.scrollIntoView({ block: "start" });
      scrolled.current = true;
    }
  }, [initialGroup, isLoading, people]);

  const personOpened = useRef(false);
  useEffect(() => {
    if (!initialPerson || personOpened.current || isLoading) return;
    const wanted = initialPerson.toLowerCase();
    const match = people.find((p) => p.key.toLowerCase() === wanted || p.email.toLowerCase() === wanted);
    if (match) {
      personOpened.current = true;
      // Panel aus dem Deep-Link einmalig öffnen, sobald die Personen geladen sind.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPanel({ key: match.key });
    }
  }, [initialPerson, isLoading, people]);

  if (isLoading || isError)
    return (
      <ListPage width={1040}>
        {header}
        <p className={cn("text-sm", isError ? "text-destructive" : "text-muted-foreground")}>
          {isError ? t.team.loadError : t.common.loading}
        </p>
      </ListPage>
    );

  const panelPerson = panel ? people.find((p) => p.key === panel.key) ?? null : null;
  const multiStudio = studios.length > 1;

  function openPerson(p: Person) {
    onMessage(null);
    setPanel({ key: p.key });
  }

  function exportCsv() {
    downloadCsv(
      `team-${companyName}`,
      [t.team.colPerson, t.team.panelEmail, t.team.colRole, t.team.colStudios, t.team.colContract, t.team.colStatus],
      [...reviewPeople, ...visible].map((p) => [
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
      <ListPage width={1040}>
        {header}
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border bg-card p-10 text-center">
          <Users className="size-8 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">{t.team.empty}</p>
        </div>
      </ListPage>
    );
  }

  const busy = review.isPending || confirm.isPending;

  const remindHref = (emails: string[]) => {
    const params = new URLSearchParams({
      subject: L.remindSubject,
      body: fillTemplate(L.remindBody, { company: companyName }),
    });
    // URLSearchParams kodiert Leerzeichen als „+“; Mailprogramme erwarten %20.
    const query = params.toString().replace(/\+/g, "%20");
    return emails.length === 1
      ? `mailto:${encodeURIComponent(emails[0])}?${query}`
      : `mailto:?bcc=${emails.map(encodeURIComponent).join(",")}&${query}`;
  };
  const remindable = reviewPeople.filter((p) => p.step && REMINDABLE.has(p.step.reason));

  const roleCell = (p: Person) => {
    const primary = p.roles[0];
    return (
      <span className="flex min-w-0 items-center gap-1">
        <StatusTag color={ROLE_COLOR[primary]}>{roleLabel[primary]}</StatusTag>
        {p.roles.length > 1 && (
          <span
            className="shrink-0 rounded-md bg-muted px-1.5 text-[12px] leading-5 font-semibold text-foreground/80"
            title={p.roles.slice(1).map((r) => roleLabel[r]).join(", ")}
          >
            +{p.roles.length - 1}
          </span>
        )}
      </span>
    );
  };

  const nameCell = (p: Person, small?: boolean) => (
    <span className="flex min-w-0 items-center gap-2.5" title={p.email}>
      <ListAvatar
        small={small}
        initials={getInitials(p.name, p.email)}
        className={cn(p.roles[0] !== "trainer" && roleAvatar[p.roles[0]])}
      />
      <span className="truncate font-semibold text-foreground">{p.name || p.email}</span>
    </span>
  );

  const reviewSub = (p: Person): string | null => {
    const c = p.contract;
    if (!c || !p.step) return null;
    switch (p.step.reason) {
      case "approval":
        return c.created_by_name ? fillTemplate(B.sub.approval, { name: c.created_by_name }) : null;
      case "offerOpen":
        return waitingLabel(metaById.get(c.id)?.created_at ?? null);
      case "gaps":
        return gapChecks(c.master_data_gaps)
          .map((k) => B.drawer.checkLabels[k])
          .join(", ");
      default:
        return null;
    }
  };

  const stepAction = (p: Person) => {
    const c = p.contract;
    const step = p.step;
    if (!c || !step?.action) return null;
    switch (step.action) {
      case "approve":
        return (
          <ReviewButton
            primary
            disabled={busy}
            onClick={() => review.mutate({ contractId: c.id, approve: true }, { onSuccess: () => onMessage(B.drawer.approved) })}
            data-testid={`approve-contract-${c.id}`}
          >
            {B.actions.approve}
          </ReviewButton>
        );
      case "confirm":
      case "reconfirm":
        return (
          <ReviewButton
            primary
            disabled={busy}
            onClick={() => confirm.mutate(c.id)}
            data-testid={`confirm-contract-${c.id}`}
          >
            {B.actions[step.action]}
          </ReviewButton>
        );
      default:
        return (
          <ReviewButton primary onClick={() => openPerson(p)} data-testid={`contract-${step.action}-${c.id}`}>
            {B.actions[step.action!]}
          </ReviewButton>
        );
    }
  };

  const colCount = (isFullAdmin ? 4 : 3) + (multiStudio ? 1 : 0);

  return (
    <ListPage width={1040}>
      {header}
      {roleMessage && (
        <div className="rounded-xl border border-success/20 bg-success-bg px-4 py-3 text-sm font-medium text-success">
          {roleMessage}
        </div>
      )}

      <div ref={reviewRef}>
        <ReviewCard
          testId="team-review"
          title={
            reviewPeople.length === 1 ? L.reviewTitleOne : fillTemplate(L.reviewTitle, { count: reviewPeople.length })
          }
          reason={L.reviewReason}
          expanded={search.trim() !== ""}
          actions={
            remindable.length > 0 ? (
              <a
                href={remindHref(remindable.map((p) => p.email))}
                title={L.remindAllHint}
                className={reviewLinkClass(true)}
              >
                <Mail />
                {L.remindAll}
              </a>
            ) : undefined
          }
        >
          {reviewPeople.map((p) => {
            const sub = reviewSub(p);
            const canRemind = !!p.step && REMINDABLE.has(p.step.reason);
            return (
              <ReviewRow
                key={p.key}
                testId="team-row"
                onOpen={() => openPerson(p)}
                what={nameCell(p, true)}
                who={roleCell(p)}
                hint={
                  <>
                    {p.step && (
                      <HintBadge tone="warn">
                        {p.step.reason === "unresolved" && <AlertTriangle className="size-3" />}
                        {G.reasons[p.step.reason]}
                      </HintBadge>
                    )}
                    {sub && <span className="truncate text-[13px] text-muted-foreground">{sub}</span>}
                  </>
                }
                actions={
                  <>
                    {canRemind && (
                      <a href={remindHref([p.email])} title={L.remindHint} className={reviewLinkClass()}>
                        {L.remind}
                      </a>
                    )}
                    {stepAction(p) ?? (
                      <ReviewButton primary onClick={() => openPerson(p)}>
                        {L.open}
                      </ReviewButton>
                    )}
                  </>
                }
              />
            );
          })}
        </ReviewCard>
      </div>

      <FilterBar
        list={list}
        search={search}
        onSearch={setSearch}
        searchPlaceholder={t.team.searchPlaceholder}
        extras={
          <Button variant="outline" size="sm" onClick={exportCsv} className="gap-1.5">
            <Download className="size-3.5" />
            {G.export}
          </Button>
        }
      />

      <ListTable minWidth={multiStudio ? 820 : 640} testId="team-list">
        <colgroup>
          <col className={isFullAdmin ? "w-[32%]" : "w-[38%]"} />
          {isFullAdmin && <col className="w-[19%]" />}
          <col className="w-[17%]" />
          <col className={multiStudio ? "w-[16%]" : undefined} />
          {multiStudio ? <col /> : null}
        </colgroup>
        <thead>
          <tr>
            <ListTh>{G.cols.name}</ListTh>
            {isFullAdmin && <ListTh filter={<ColumnFilter list={list} column="role" />}>{G.cols.role}</ListTh>}
            <ListTh filter={<ColumnFilter list={list} column="employment" />}>{G.cols.employment}</ListTh>
            <ListTh align="right" filter={<ColumnFilter list={list} column="rate" />}>
              {G.cols.rate}
            </ListTh>
            {multiStudio && <ListTh>{G.cols.studios}</ListTh>}
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 ? (
            <ListEmptyRow
              colSpan={colCount}
              onReset={() => {
                list.clear();
                setSearch("");
              }}
            />
          ) : (
            visible.map((p) => {
              const archived = p.group === "archive";
              const c = showsContract(p) ? p.contract : null;
              return (
                <ListRow key={p.key} testId="team-row" onOpen={() => openPerson(p)} muted={archived}>
                  <ListCell>
                    <span className="flex min-w-0 items-center gap-2">
                      {nameCell(p)}
                      {archived && <StatusTag className="shrink-0">{L.ended}</StatusTag>}
                    </span>
                  </ListCell>
                  {isFullAdmin && <ListCell>{roleCell(p)}</ListCell>}
                  <ListCell>
                    {!c ? (
                      <span className="text-muted-foreground">{t.listSchema.none}</span>
                    ) : c.employment_type == null ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-warning">
                        <AlertTriangle className="size-3" />
                        {t.contracts.employmentTypeUnresolved}
                      </span>
                    ) : (
                      employmentTypeLabel(c.employment_type)
                    )}
                  </ListCell>
                  <ListCell align="right">
                    {c ? rateText(p) : <span className="text-muted-foreground">{t.listSchema.none}</span>}
                  </ListCell>
                  {multiStudio && (
                    <ListCell className="text-foreground/80" title={studiosText(p)}>
                      {studiosText(p)}
                    </ListCell>
                  )}
                </ListRow>
              );
            })
          )}
        </tbody>
      </ListTable>

      {archivedCount > 0 && (
        <div className="flex justify-center" data-testid="team-group-archive">
          <ReviewButton aria-expanded={archiveOpen} onClick={() => setArchiveOpen((v) => !v)}>
            {archiveOpen ? <ChevronUp /> : <ChevronDown />}
            {archiveOpen
              ? L.hideArchived
              : fillTemplate(L.showArchived, {
                  label: archivedCount === 1 ? G.archiveOne : fillTemplate(G.archive, { count: archivedCount }),
                })}
          </ReviewButton>
        </div>
      )}

      {review.isError && <p className="text-sm text-destructive">{t.roleModel.approveError}</p>}
      {confirm.isError && <p className="text-sm text-destructive">{t.creditNotes.confirmError}</p>}

      {panelPerson && (
        <PersonPanel
          person={panelPerson}
          contracts={contracts ?? []}
          companyId={companyId}
          studios={studios}
          meta={panelPerson.contract ? (metaById.get(panelPerson.contract.id) ?? null) : null}
          request={panelPerson.contract ? (requestByContract.get(panelPerson.contract.id) ?? null) : null}
          billingOptions={panelPerson.contract ? (optionsByContract.get(panelPerson.contract.id) ?? null) : null}
          adminCount={people.filter((p) => p.roles.includes("company_admin")).length}
          isFullAdmin={isFullAdmin}
          canEditEmployment={canEditEmployment}
          canEndContracts={canEndContracts}
          onClose={() => setPanel(null)}
          onMessage={onMessage}
          onEditCoordinator={
            onEditCoordinator
              ? (m) => {
                  setPanel(null);
                  onEditCoordinator(m);
                }
              : undefined
          }
          onManageBookkeepers={
            onManageBookkeepers
              ? () => {
                  setPanel(null);
                  onManageBookkeepers();
                }
              : undefined
          }
          onRoleChanged={(message) => {
            setPanel(null);
            setRoleMessage(message);
          }}
          onNewAgreement={
            onNewAgreement
              ? (p) => {
                  setPanel(null);
                  onNewAgreement({ email: p.email, name: p.name, contract: p.contract });
                }
              : undefined
          }
        />
      )}
    </ListPage>
  );
}
