"use client";

import { Suspense, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Send,
  UserPlus,
} from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { useAddCompanyAdmin, useMyCompany } from "@/hooks/useCompanyAdmins";
import { TeamGroups } from "@/components/team-groups";
import { ListHeader } from "@/components/list-page";
import { RoleExplanation, roleSummary } from "@/components/role-explanation";
import { useStudioFilter } from "@/hooks/useStudioFilter";
import { BookkeeperInviteDrawer, BookkeepersPanel } from "@/components/bookkeepers-panel";
import { setTeamMemberName, type TeamMember } from "@/lib/team";
import {
  useCompanyContracts,
  useOfferContract,
  useSetContractStudios,
} from "@/hooks/useContracts";
import { useStudioAdminPermissions } from "@/hooks/useStudioAdminPermissions";
import {
  useCompanyCoordinators,
  useInviteStudioCoordinator,
  useUpdateCoordinatorStudios,
} from "@/hooks/useCoordinators";
import { useStudios } from "@/hooks/useStudios";
import { coordinationOffered, type CompanyCoordinator } from "@/lib/coordinators";
import { cn } from "@/lib/utils";
import {
  employmentTypeOptions,
  offerContractSchema,
  parseRateAmount,
  rateModelOptions,
  suggestEmailTypo,
  type OfferContractFormInput,
} from "@/lib/validators";
import { ContractBoard, type ContractFilter } from "@/components/contract-board";
import { DateInput } from "@/components/ui/date-input";
import { t } from "@/i18n";

type TeamSection = "all" | "contracts";
type AddKind = "admin" | "coordinator" | "bookkeeper" | "trainer";

export default function TrainersPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">{t.common.loading}</p>}>
      <TeamPage />
    </Suspense>
  );
}

function TeamPage() {
  const { data: company } = useMyCompany();
  const companyId = company?.id ?? "";
  const isFullAdmin = company?.role !== "coordinator";

  const { data: contracts, isLoading, isError } = useCompanyContracts(companyId);
  const { data: studios } = useStudios(companyId);
  const { data: coordinators } = useCompanyCoordinators(
    companyId,
    isFullAdmin
  );
  // Nur eine Firma mit mehreren Studios hat Kurskoordination. Gibt es schon Kurskoordinator:innen,
  // bleibt der Tab sichtbar, damit sie verwaltet oder entfernt werden können.
  const canInviteCoordinators = coordinationOffered(studios?.length ?? 0);
  const showCoordinatorsTab = canInviteCoordinators || (coordinators?.length ?? 0) > 0;

  const offer = useOfferContract(companyId);
  const setStudios = useSetContractStudios(companyId);
  const { data: permissions } = useStudioAdminPermissions(isFullAdmin ? undefined : companyId);
  // Studio-Admins: Recht „Verträge“ (darf / mit Bestätigung / darf nicht), Company-Admins dürfen alles.
  const contractPermission = isFullAdmin ? "allowed" : (permissions?.contracts ?? "approval");
  const canOffer = contractPermission !== "denied";
  const canEndContracts = contractPermission === "allowed";
  // Beschäftigungsart festlegen / Anträge entscheiden: wie „Verträge beenden“ (DB prüft erneut).
  const canEditEmployment = contractPermission === "allowed";
  const inviteCoordinator = useInviteStudioCoordinator(companyId);
  const updateCoordinatorStudios = useUpdateCoordinatorStudios(companyId);

  const queryClient = useQueryClient();
  const addAdmin = useAddCompanyAdmin(companyId);
  // Team (Company-Admins, /team): eine gruppierte Liste aller Personen ohne Tabs (TeamGroups).
  // /trainers (Kurskoordination, alte Links) zeigt die Vertragsübersicht.
  const pathname = usePathname();
  // Deep-Links: /team?group=todo|wait springt zum Abschnitt, /team?person=… öffnet das Personen-Panel.
  const searchParams = useSearchParams();
  const groupParam = searchParams.get("group");
  const initialGroup = groupParam === "todo" || groupParam === "wait" ? groupParam : null;
  const initialPerson = searchParams.get("person");
  const section: TeamSection = isFullAdmin && pathname?.startsWith("/team") ? "all" : "contracts";
  const [bookkeepersOpen, setBookkeepersOpen] = useState(false);
  // „Person hinzufügen“ in einem Schritt: Rollenwahl oben im jeweiligen Formular-Drawer.
  const [unifiedAdd, setUnifiedAdd] = useState(false);
  const [addRole, setAddRole] = useState<AddKind>("trainer");
  const [adminInviteOpen, setAdminInviteOpen] = useState(false);
  const [bookkeeperInviteOpen, setBookkeeperInviteOpen] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminError, setAdminError] = useState<string | null>(null);
  const [coordName, setCoordName] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [filter, setFilter] = useState<ContractFilter>("activeOpen");
  // Globaler Studio-Filter aus der Sidebar.
  const globalStudio = useStudioFilter();
  const studioFilter = globalStudio.studioId;
  const setStudioFilter = globalStudio.setStudioId;
  const [search, setSearch] = useState("");

  // Studio scope for new contract
  const [contractRestricted, setContractRestricted] = useState(false);
  const [contractStudioIds, setContractStudioIds] = useState<string[]>([]);
  const [contractScopeError, setContractScopeError] = useState<string | null>(null);

  // Coordinator invite / edit drawers
  const [coordInviteOpen, setCoordInviteOpen] = useState(false);
  const [coordEmail, setCoordEmail] = useState("");
  const [coordStudioIds, setCoordStudioIds] = useState<string[]>([]);
  const [coordError, setCoordError] = useState<string | null>(null);

  const [editingCoord, setEditingCoord] = useState<CompanyCoordinator | null>(null);
  const [editCoordStudioIds, setEditCoordStudioIds] = useState<string[]>([]);
  const [editCoordError, setEditCoordError] = useState<string | null>(null);

  // Company-Admin: Studio-Freigabe eines Vertrags ändern
  const [editingContract, setEditingContract] = useState<{ id: string; label: string } | null>(null);
  const [editContractStudioIds, setEditContractStudioIds] = useState<string[]>([]);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<OfferContractFormInput>({
    resolver: zodResolver(offerContractSchema),
    defaultValues: { employmentType: "freelancer", rateModel: "per_course" },
  });

  const watchedEmail = useWatch({ control, name: "email" }) ?? "";
  const emailSuggestion = suggestEmailTypo(watchedEmail);
  const coordEmailSuggestion = suggestEmailTypo(coordEmail);

  const studioNameMap = new Map((studios ?? []).map((s) => [s.id, s.name]));

  // Name beim Anlegen ins Profil übernehmen (nur wenn die Person noch keinen eingetragen hat).
  async function saveMemberName(email: string, fullName: string | undefined) {
    if (!company || !isFullAdmin || !fullName?.trim()) return;
    try {
      await setTeamMemberName({ companyId: company.id, email, fullName });
    } catch (error) {
      console.error(error);
    }
  }

  function refreshTeam() {
    queryClient.invalidateQueries({ queryKey: ["company-team", companyId] });
    queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
    queryClient.invalidateQueries({ queryKey: ["company-coordinators", companyId] });
  }

  function openCoordinatorDrawer() {
    setUnifiedAdd(false);
    setSuccess(null);
    setCoordError(null);
    setCoordEmail("");
    setCoordName("");
    setCoordStudioIds(studios && studios.length === 1 ? [studios[0].id] : []);
    setCoordInviteOpen(true);
  }

  function openAdminDrawer() {
    setUnifiedAdd(false);
    setSuccess(null);
    setAdminError(null);
    setAdminEmail("");
    setAdminName("");
    setAdminInviteOpen(true);
  }

  function openBookkeeperDrawer() {
    setUnifiedAdd(false);
    setSuccess(null);
    setBookkeeperInviteOpen(true);
  }

  function startAdd(kind: AddKind) {
    setFormOpen(false);
    setAdminInviteOpen(false);
    setCoordInviteOpen(false);
    setBookkeeperInviteOpen(false);
    setAddRole(kind);
    if (kind === "admin") openAdminDrawer();
    else if (kind === "coordinator") openCoordinatorDrawer();
    else if (kind === "bookkeeper") openBookkeeperDrawer();
    else openContractDrawer();
  }

  function editCoordinator(member: TeamMember) {
    const coord = coordinators?.find((c) => c.user_id === member.user_id);
    if (!coord) return;
    setEditCoordError(null);
    setEditCoordStudioIds(coord.studio_ids);
    setEditingCoord(coord);
  }

  async function handleInviteAdmin(e: React.FormEvent) {
    e.preventDefault();
    setAdminError(null);
    setSuccess(null);
    const email = adminEmail.trim();
    if (!email) {
      setAdminError(t.auth.emailRequired);
      return;
    }
    try {
      const result = await addAdmin.mutateAsync(email);
      await saveMemberName(email, adminName);
      refreshTeam();
      setSuccess(result.invited ? t.team.adminInvited : t.team.adminAdded);
      setAdminInviteOpen(false);
    } catch (error) {
      console.error(error);
      setAdminError(t.team.adminError);
    }
  }

  function openContractDrawer() {
    setUnifiedAdd(false);
    setSuccess(null);
    setContractScopeError(null);
    // Verträge gelten company-weit; nur Company-Admins beschränken sie auf Studios.
    setContractRestricted(false);
    setContractStudioIds([]);
    setFormOpen(true);
  }

  function closeContractDrawer() {
    reset();
    setContractRestricted(false);
    setContractStudioIds([]);
    setContractScopeError(null);
    setFormOpen(false);
  }

  async function onSubmit(values: OfferContractFormInput) {
    if (!company) return;
    setSuccess(null);
    setContractScopeError(null);

    const needsStudios = isFullAdmin && contractRestricted;
    if (needsStudios && contractStudioIds.length === 0) {
      setContractScopeError(t.contracts.selectAtLeastOneStudio);
      return;
    }

    try {
      const result = await offer.mutateAsync({
        companyId: company.id,
        email: values.email,
        employmentType: values.employmentType,
        rateModel: values.rateModel,
        rateAmount: parseRateAmount(values.rateAmount),
        validFrom: values.validFrom,
        validTo: values.validTo || null,
        studioIds: needsStudios ? contractStudioIds : undefined,
      });
      await saveMemberName(values.email, values.fullName);
      refreshTeam();
      setSuccess(
        contractPermission === "approval"
          ? t.roleModel.offerNeedsApproval
          : result.invited
            ? t.contracts.invited
            : t.contracts.offered
      );
      closeContractDrawer();
      if (filter === "archived") {
        setFilter("activeOpen");
      }
    } catch (error) {
      console.error(error);
      setError("email", { message: t.contracts.offerError });
    }
  }

  async function handleSaveContractStudios(e: React.FormEvent) {
    e.preventDefault();
    if (!editingContract) return;
    try {
      await setStudios.mutateAsync({
        contractId: editingContract.id,
        studioIds: editContractStudioIds,
      });
      setSuccess(t.roleModel.studiosSaved);
      setEditingContract(null);
    } catch (error) {
      console.error(error);
    }
  }

  async function handleInviteCoordinator(e: React.FormEvent) {
    e.preventDefault();
    setCoordError(null);
    setSuccess(null);
    if (!coordEmail.trim()) {
      setCoordError(t.auth.emailRequired);
      return;
    }
    if (coordStudioIds.length === 0) {
      setCoordError(t.coordinators.selectAtLeastOne);
      return;
    }
    try {
      const result = await inviteCoordinator.mutateAsync({
        email: coordEmail.trim(),
        studioIds: coordStudioIds,
      });
      await saveMemberName(coordEmail.trim(), coordName);
      refreshTeam();
      setSuccess(result.invited ? t.coordinators.invitedSuccess : t.coordinators.assignedSuccess);
      setCoordEmail("");
      setCoordStudioIds([]);
      setCoordInviteOpen(false);
    } catch (error) {
      console.error(error);
      setCoordError(t.coordinators.error);
    }
  }

  async function handleSaveCoordinatorStudios(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCoord) return;
    setEditCoordError(null);
    setSuccess(null);
    try {
      await updateCoordinatorStudios.mutateAsync({
        email: editingCoord.email,
        studioIds: editCoordStudioIds,
      });
      setSuccess(
        editCoordStudioIds.length === 0
          ? t.coordinators.removedSuccess
          : t.coordinators.assignedSuccess
      );
      setEditingCoord(null);
    } catch (error) {
      console.error(error);
      setEditCoordError(t.coordinators.error);
    }
  }

  async function handleRemoveCoordinator() {
    if (!editingCoord) return;
    setEditCoordError(null);
    setSuccess(null);
    try {
      await updateCoordinatorStudios.mutateAsync({
        email: editingCoord.email,
        studioIds: [],
      });
      setSuccess(t.coordinators.removedSuccess);
      setEditingCoord(null);
    } catch (error) {
      console.error(error);
      setEditCoordError(t.coordinators.error);
    }
  }

  const studioNamesFor = (studioIds: string[] | null | undefined) =>
    (studioIds ?? []).map((sid) => studioNameMap.get(sid)).filter((n): n is string => Boolean(n));

  // Kopf-Zähler: aktive und offene Verträge (Filter und Gruppen stecken im ContractBoard).
  const activeOpenCount = (contracts ?? []).filter(
    (c) => c.status === "active" || c.status === "pending"
  ).length;

  const noStudios = !studios || studios.length === 0;
  const roleSwitcher = unifiedAdd ? (
    <fieldset className="mb-5 space-y-2 border-b border-border pb-5">
      <legend className="mb-2 text-sm font-semibold">{t.team.colRole}</legend>
      {(
        [
          { kind: "trainer", role: "trainer", label: t.team.roleTrainer, hint: roleSummary("trainer"), disabled: false },
          {
            kind: "coordinator",
            role: "coordinator",
            label: t.team.roleStudioAdmin,
            hint: noStudios ? t.coordinators.noStudiosYet : roleSummary("coordinator"),
            disabled: noStudios,
          },
          { kind: "admin", role: "company_admin", label: t.team.roleAdmin, hint: roleSummary("company_admin"), disabled: false },
          {
            kind: "bookkeeper",
            role: "bookkeeper",
            label: t.team.roleBookkeeper,
            hint: roleSummary("bookkeeper"),
            disabled: false,
          },
        ] as const
      )
        .filter(({ kind }) => kind !== "coordinator" || canInviteCoordinators)
        .map(({ kind, role, label, hint, disabled }) => (
        <div
          key={kind}
          className={cn(
            "rounded-[10px] border transition-colors",
            addRole === kind
              ? "border-primary bg-accent ring-1 ring-primary ring-inset"
              : "border-border bg-card hover:bg-muted/50"
          )}
        >
          <button
            type="button"
            role="radio"
            aria-checked={addRole === kind}
            disabled={disabled}
            onClick={() => {
              startAdd(kind);
              setUnifiedAdd(true);
            }}
            className="flex w-full flex-col items-start px-3 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="font-bold">{label}</span>
            <span className="text-[13px] text-muted-foreground">{hint}</span>
          </button>
          {addRole === kind && !disabled && (
            <RoleExplanation
              role={role}
              companyId={companyId}
              className="mx-3 mb-2.5 border-t border-border/60 pt-2"
            />
          )}
        </div>
      ))}
    </fieldset>
  ) : null;

  const successBox = success && (
    <div className="flex items-center gap-2 rounded-xl border border-success/20 bg-success-bg px-4 py-3 text-sm font-medium text-success">
      <CheckCircle2 className="size-4 shrink-0" />
      <span>{success}</span>
    </div>
  );

  // Personal (Listen-Schema): Titel + ein Satz links, „Person hinzufügen“ rechts über der Liste.
  const teamHeader = (
    <>
      <ListHeader
        title={t.team.title}
        subtitle={showCoordinatorsTab ? t.team.subtitle : t.team.subtitleNoCoordination}
        actions={
          <Button
            onClick={() => {
              startAdd("trainer");
              setUnifiedAdd(true);
            }}
            className="gap-1.5"
          >
            <UserPlus className="size-4" />
            <span>{t.team.addPerson}</span>
          </Button>
        }
      />
      {successBox}
    </>
  );

  const headerBlock = (
    <>
  <div className="flex flex-wrap items-start justify-between gap-4">
    <div>
      <div className="flex items-center gap-2.5">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          {isFullAdmin ? t.team.title : t.trainers.title}
        </h1>
        {contracts && (
          <Badge variant="secondary" className="font-semibold">
            {activeOpenCount}
          </Badge>
        )}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {isFullAdmin ? (showCoordinatorsTab ? t.team.subtitle : t.team.subtitleNoCoordination) : t.trainers.subtitle}
      </p>
    </div>

    {canOffer && (
      <Button onClick={openContractDrawer} className="gap-1.5">
        <Plus className="size-4" />
        <span>{t.contracts.offerTitle}</span>
      </Button>
    )}
  </div>

  {successBox}
    </>
  );

  return (
    <div className="space-y-6">
      {section !== "all" && headerBlock}

      {/* Drawer: Vertrag anbieten */}
      <Drawer
        open={formOpen}
        onClose={() => {
          setUnifiedAdd(false);
          closeContractDrawer();
        }}
        title={unifiedAdd ? t.team.addPerson : t.contracts.offerTitle}
        description={t.contracts.companyHint}
      >
        {roleSwitcher}
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          {isFullAdmin && (
            <div className="space-y-1.5">
              <Label htmlFor="contract-name">{t.team.fullName}</Label>
              <Input id="contract-name" autoComplete="off" {...register("fullName")} />
              <p className="text-xs text-muted-foreground">{t.team.fullNameHint}</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="contract-email">{t.contracts.email}</Label>
            <Input id="contract-email" type="email" {...register("email")} />
            {emailSuggestion && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-xs text-warning">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span>
                    {t.contracts.emailTypoHint}{" "}
                    <strong className="font-semibold">{emailSuggestion}</strong>?
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setValue("email", emailSuggestion, { shouldValidate: true })}
                  className="shrink-0 font-bold underline hover:opacity-80"
                >
                  {t.contracts.emailTypoFix}
                </button>
              </div>
            )}
            {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contract-employment">{t.contracts.employmentType}</Label>
              <Controller
                control={control}
                name="employmentType"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="contract-employment" className="w-full">
                      <SelectValue>
                        {(value: string) =>
                          employmentTypeOptions.find((option) => option.value === value)?.label
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {employmentTypeOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contract-model">{t.contracts.rateModel}</Label>
              <Controller
                control={control}
                name="rateModel"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="contract-model" className="w-full">
                      <SelectValue>
                        {(value: string) =>
                          rateModelOptions.find((option) => option.value === value)?.label
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {rateModelOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="contract-amount">{t.contracts.rateAmount}</Label>
            <Input id="contract-amount" inputMode="decimal" {...register("rateAmount")} />
            {errors.rateAmount && (
              <p className="text-sm text-destructive">{errors.rateAmount.message}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contract-from">{t.contracts.validFrom}</Label>
              <Controller
                control={control}
                name="validFrom"
                render={({ field }) => (
                  <DateInput
                    id="contract-from"
                    name={field.name}
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    aria-invalid={!!errors.validFrom}
                  />
                )}
              />
              {errors.validFrom && (
                <p className="text-sm text-destructive">{errors.validFrom.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contract-to">{t.contracts.validTo}</Label>
              <Controller
                control={control}
                name="validTo"
                render={({ field }) => (
                  <DateInput
                    id="contract-to"
                    name={field.name}
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    aria-invalid={!!errors.validTo}
                  />
                )}
              />
              {errors.validTo && (
                <p className="text-sm text-destructive">{errors.validTo.message}</p>
              )}
            </div>
          </div>

          {!isFullAdmin && (
            <div className="space-y-1.5 rounded-xl border border-border bg-muted/35 p-3.5 text-xs text-muted-foreground">
              <p>{t.roleModel.contractScopeCompanyWide}</p>
              {contractPermission === "approval" && <p>{t.roleModel.contractApprovalHint}</p>}
            </div>
          )}

          {isFullAdmin && studios && studios.length > 0 && (
            <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3.5">
              <p className="text-xs font-bold text-foreground">{t.contracts.studioScopeLabel}</p>
              {isFullAdmin && (
                <>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                    <input
                      type="radio"
                      checked={!contractRestricted}
                      onChange={() => {
                        setContractRestricted(false);
                        setContractScopeError(null);
                      }}
                      className="size-3.5 accent-primary"
                    />
                    <span>{t.contracts.allStudios}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                    <input
                      type="radio"
                      checked={contractRestricted}
                      onChange={() => {
                        setContractRestricted(true);
                        setContractScopeError(null);
                      }}
                      className="size-3.5 accent-primary"
                    />
                    <span>{t.contracts.selectedStudiosOnly}</span>
                  </label>
                </>
              )}
              {contractRestricted && (
                <div className={cn("space-y-1.5 pt-1", isFullAdmin && "pl-5")}>
                  {studios.map((s) => (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={contractStudioIds.includes(s.id)}
                        onChange={() => {
                          setContractScopeError(null);
                          setContractStudioIds((prev) =>
                            prev.includes(s.id)
                              ? prev.filter((id) => id !== s.id)
                              : [...prev, s.id]
                          );
                        }}
                        className="size-3.5 rounded accent-primary"
                      />
                      <span>{s.name}</span>
                    </label>
                  ))}
                </div>
              )}
              {contractScopeError && (
                <p className="text-xs text-destructive">{contractScopeError}</p>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button type="submit" disabled={isSubmitting} className="flex-1 gap-1.5">
              <Send className="size-4" />
              <span>{t.contracts.offer}</span>
            </Button>
            <Button type="button" variant="outline" onClick={closeContractDrawer}>
              {t.common.cancel}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Buchhaltung hinzufügen (Standard ohne E-Mail, Einladungslink zum Weitergeben) */}
      {isFullAdmin && (
        <BookkeeperInviteDrawer
          open={bookkeeperInviteOpen}
          onClose={() => {
            setUnifiedAdd(false);
            setBookkeeperInviteOpen(false);
          }}
          companyId={companyId}
          title={unifiedAdd ? t.team.addPerson : undefined}
          roleSwitcher={roleSwitcher}
          onDone={(message) => {
            refreshTeam();
            setSuccess(message);
          }}
        />
      )}

      {/* Drawer: Admin einladen */}
      <Drawer
        open={adminInviteOpen}
        onClose={() => {
          setUnifiedAdd(false);
          setAdminInviteOpen(false);
        }}
        title={unifiedAdd ? t.team.addPerson : t.team.inviteAdmin}
        description={t.team.inviteAdminHint}
      >
        {roleSwitcher}
        <form onSubmit={handleInviteAdmin} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-name">{t.team.fullName}</Label>
            <Input
              id="admin-name"
              autoComplete="off"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t.team.fullNameHint}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="admin-email">{t.contracts.email}</Label>
            <Input
              id="admin-email"
              type="email"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
            />
          </div>
          {adminError && <p className="text-sm text-destructive">{adminError}</p>}
          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button type="submit" disabled={addAdmin.isPending} className="flex-1 gap-1.5">
              <Send className="size-4" />
              <span>{t.team.inviteAdminButton}</span>
            </Button>
            <Button type="button" variant="outline" onClick={() => setAdminInviteOpen(false)}>
              {t.common.cancel}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Studio-Admin einladen */}
      <Drawer
        open={coordInviteOpen}
        onClose={() => {
          setUnifiedAdd(false);
          setCoordInviteOpen(false);
        }}
        title={unifiedAdd ? t.team.addPerson : t.coordinators.inviteTitle}
        description={t.coordinators.inviteHint}
      >
        {roleSwitcher}
        <form onSubmit={handleInviteCoordinator} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="coord-name">{t.team.fullName}</Label>
            <Input
              id="coord-name"
              autoComplete="off"
              value={coordName}
              onChange={(e) => setCoordName(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t.team.fullNameHint}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="coord-email">{t.contracts.email}</Label>
            <Input
              id="coord-email"
              type="email"
              value={coordEmail}
              onChange={(e) => setCoordEmail(e.target.value)}
            />
            {coordEmailSuggestion && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-xs text-warning">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span>
                    {t.contracts.emailTypoHint}{" "}
                    <strong className="font-semibold">{coordEmailSuggestion}</strong>?
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setCoordEmail(coordEmailSuggestion)}
                  className="shrink-0 font-bold underline hover:opacity-80"
                >
                  {t.contracts.emailTypoFix}
                </button>
              </div>
            )}
          </div>

          {/* Mit nur einem Studio ist es automatisch gewählt, die Auswahl entfällt. */}
          {(studios?.length ?? 0) > 1 && (
            <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3.5">
              <p className="text-xs font-bold text-foreground">{t.coordinators.selectStudiosLabel}</p>
              {(studios ?? []).map((studio) => (
                <label
                  key={studio.id}
                  className="flex cursor-pointer items-center gap-2 text-xs font-medium"
                >
                  <input
                    type="checkbox"
                    checked={coordStudioIds.includes(studio.id)}
                    onChange={() => {
                      setCoordError(null);
                      setCoordStudioIds((prev) =>
                        prev.includes(studio.id)
                          ? prev.filter((id) => id !== studio.id)
                          : [...prev, studio.id]
                      );
                    }}
                    className="size-3.5 rounded accent-primary"
                  />
                  <span>{studio.name}</span>
                </label>
              ))}
            </div>
          )}

          {coordError && <p className="text-sm text-destructive">{coordError}</p>}

          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button
              type="submit"
              disabled={inviteCoordinator.isPending}
              className="flex-1 gap-1.5"
            >
              <Send className="size-4" />
              <span>{t.coordinators.inviteButton}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCoordInviteOpen(false)}
            >
              {t.common.cancel}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Studio-Freigabe eines Vertrags (nur Company-Admins) */}
      <Drawer
        open={Boolean(editingContract)}
        onClose={() => setEditingContract(null)}
        title={t.roleModel.editStudiosTitle}
        description={
          editingContract
            ? `${editingContract.label} — ${t.roleModel.editStudiosHint}`
            : undefined
        }
      >
        {editingContract && (
          <form onSubmit={handleSaveContractStudios} className="space-y-4">
            <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3.5">
              {(studios ?? []).map((studio) => (
                <label
                  key={studio.id}
                  className="flex cursor-pointer items-center gap-2 text-xs font-medium"
                >
                  <input
                    type="checkbox"
                    checked={editContractStudioIds.includes(studio.id)}
                    onChange={() =>
                      setEditContractStudioIds((prev) =>
                        prev.includes(studio.id)
                          ? prev.filter((id) => id !== studio.id)
                          : [...prev, studio.id]
                      )
                    }
                    className="size-3.5 rounded accent-primary"
                  />
                  <span>{studio.name}</span>
                </label>
              ))}
            </div>
            {setStudios.isError && (
              <p className="text-sm text-destructive">{t.roleModel.studiosError}</p>
            )}
            <div className="flex items-center gap-2 border-t border-border pt-4">
              <Button type="submit" disabled={setStudios.isPending} className="flex-1">
                {t.common.save}
              </Button>
              <Button type="button" variant="outline" onClick={() => setEditingContract(null)}>
                {t.common.cancel}
              </Button>
            </div>
          </form>
        )}
      </Drawer>

      {/* Drawer: Studio-Admin-Studios ändern */}
      <Drawer
        open={Boolean(editingCoord)}
        onClose={() => setEditingCoord(null)}
        title={t.coordinators.editStudiosTitle}
        description={
          editingCoord
            ? `${editingCoord.full_name || editingCoord.email} — ${t.coordinators.editStudiosHint}`
            : undefined
        }
      >
        {editingCoord && (
          <form onSubmit={handleSaveCoordinatorStudios} className="space-y-4">
            <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3.5">
              <p className="text-xs font-bold text-foreground">
                {t.coordinators.selectStudiosLabel}
              </p>
              {(studios ?? []).map((studio) => (
                <label
                  key={studio.id}
                  className="flex cursor-pointer items-center gap-2 text-xs font-medium"
                >
                  <input
                    type="checkbox"
                    checked={editCoordStudioIds.includes(studio.id)}
                    onChange={() => {
                      setEditCoordError(null);
                      setEditCoordStudioIds((prev) =>
                        prev.includes(studio.id)
                          ? prev.filter((id) => id !== studio.id)
                          : [...prev, studio.id]
                      );
                    }}
                    className="size-3.5 rounded accent-primary"
                  />
                  <span>{studio.name}</span>
                </label>
              ))}
            </div>

            {editCoordError && <p className="text-sm text-destructive">{editCoordError}</p>}

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button
                type="submit"
                disabled={updateCoordinatorStudios.isPending}
                className="flex-1"
              >
                {t.common.save}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={updateCoordinatorStudios.isPending}
                onClick={handleRemoveCoordinator}
              >
                {t.coordinators.removeAccess}
              </Button>
            </div>
          </form>
        )}
      </Drawer>

      {/* Drawer: Buchhaltung verwalten (Links neu erzeugen, entfernen) */}
      {isFullAdmin && (
        <Drawer open={bookkeepersOpen} onClose={() => setBookkeepersOpen(false)} title={t.teamGroups.bookkeepersTitle}>
          <BookkeepersPanel companyId={companyId} />
        </Drawer>
      )}

      {section === "all" ? (
        <TeamGroups
          header={teamHeader}
          companyId={companyId}
          companyName={company?.name ?? ""}
          initialGroup={initialGroup}
          initialPerson={initialPerson}
          canEndContracts={canEndContracts}
          onNewAgreement={
            canOffer
              ? (p) => {
                  openContractDrawer();
                  setValue("email", p.email);
                  if (p.name) setValue("fullName", p.name);
                  if (p.contract?.employment_type) {
                    setValue("employmentType", p.contract.employment_type as OfferContractFormInput["employmentType"]);
                  }
                  if (p.contract) {
                    setValue("rateModel", p.contract.rate_model as OfferContractFormInput["rateModel"]);
                    setValue("rateAmount", String(p.contract.rate_amount).replace(".", ","));
                  }
                }
              : undefined
          }
          onEditCoordinator={editCoordinator}
          onManageBookkeepers={() => setBookkeepersOpen(true)}
          onMessage={setSuccess}
        />
      ) : (
        <>
          <ContractBoard
            companyId={companyId}
            contracts={contracts}
            isLoading={isLoading}
            isError={isError}
            studioOptions={globalStudio.studios}
            studioFilter={studioFilter}
            setStudioFilter={setStudioFilter}
            studioNamesFor={studioNamesFor}
            search={search}
            setSearch={setSearch}
            filter={filter}
            setFilter={setFilter}
            isFullAdmin={isFullAdmin}
            canEditEmployment={canEditEmployment}
            canEndContracts={canEndContracts}
            coordinators={coordinators}
            onEditStudios={
              isFullAdmin && studios && studios.length > 1
                ? (c) => {
                    setSuccess(null);
                    setEditContractStudioIds(c.studio_ids ?? []);
                    setEditingContract({ id: c.id, label: c.trainer_name || c.trainer_email });
                  }
                : undefined
            }
            onMessage={setSuccess}
          />
        </>
      )}
    </div>
  );
}
