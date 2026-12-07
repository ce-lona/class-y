"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileText,
  History,
  Mail,
  Pencil,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ViewAsPersonButton } from "@/components/app-shell/view-as-bar";
import { Input } from "@/components/ui/input";
import { Chip, formatRateAmount, rateModelLabel } from "@/components/contract-chips";
import { ContractStatusBadge } from "@/components/contract-status-badge";
import { TeamRoleSection } from "@/components/team-role-change";
import { gdprErrorMessage } from "@/components/privacy/company-privacy-panel";
import { useBillingSettings, useConfirmContract } from "@/hooks/useCreditNotes";
import { useEndContract, useReviewContract, useSetContractStudios } from "@/hooks/useContracts";
import { useCompanyContractFormats, useCourseTypeGroups, useSetContractCourseTypes } from "@/hooks/useCourseTypeGroups";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { ContractFormatsPicker, formatsSummary, type FormatsValue } from "@/components/contract-formats";
import { useSetContractBillingOptions } from "@/hooks/useBillingRules";
import { useDecideEmploymentTypeChange, useSetContractEmploymentType } from "@/hooks/useEmploymentType";
import { useCompanyPeople, useDeleteUser, useExportUserData } from "@/hooks/useGdpr";
import { useMemberMasterData, useSetMemberMasterData } from "@/hooks/useMemberMasterData";
import { useEffectiveCompanyPrices } from "@/hooks/usePlatformInvoices";
import { useResendAccessLink } from "@/hooks/useTeam";
import type { ContractBillingOptions, CreditNoteForm } from "@/lib/billingRules";
import type { CompanyContract, CompanyContractMeta } from "@/lib/contracts";
import { isArchived, type NextStep } from "@/lib/contractWorkflow";
import { masterDataGapLabels } from "@/lib/creditNotes";
import {
  EMPLOYMENT_TYPES,
  employmentTypeErrorMessage,
  employmentTypeLabel,
  type EmploymentType,
  type EmploymentTypeChangeRequest,
} from "@/lib/employmentType";
import { fillTemplate, formatDateDE, getInitials } from "@/lib/format";
import { slugify } from "@/lib/gdpr";
import { formatIban, type MemberMasterData } from "@/lib/memberMasterData";
import type { ProfileCountry } from "@/lib/profiles";
import type { TeamMember, TeamRole } from "@/lib/team";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/authStore";
import { intlLocale, t } from "@/i18n";

const P = t.personPanel;
const D = t.contractBoard.drawer;

export const roleLabel: Record<TeamRole, string> = {
  company_admin: t.team.roleAdmin,
  coordinator: t.team.roleStudioAdmin,
  bookkeeper: t.team.roleBookkeeper,
  trainer: t.team.roleTrainer,
};

export const roleBadge: Record<TeamRole, string> = {
  company_admin: "bg-accent text-accent-foreground",
  coordinator: "bg-link-500/12 text-link-600 dark:text-link-400",
  bookkeeper: "bg-success-bg text-success",
  trainer: "bg-muted text-foreground/80",
};

export const roleAvatar: Record<TeamRole, string> = {
  company_admin: "bg-primary text-primary-foreground",
  coordinator: "bg-link-600 text-white",
  bookkeeper: "bg-success text-white",
  trainer: "border border-border bg-muted text-foreground",
};

/** Eine Person mit allen ihren Rollen in dieser Firma (wie in der Personal-Liste). */
export interface PanelPerson {
  key: string;
  email: string;
  name: string | null;
  roles: TeamRole[];
  byRole: Partial<Record<TeamRole, TeamMember>>;
  contract: CompanyContract | null;
  step: NextStep | null;
}

type EditKey = "agreement" | "roles" | "master";

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleDateString(intlLocale(), { day: "2-digit", month: "2-digit", year: "numeric" });
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? "");
  const key = (Object.keys(P.errors) as (keyof typeof P.errors)[]).find((k) => k !== "generic" && message.includes(k));
  return P.errors[key ?? "generic"];
}

/* ─── Bausteine ─────────────────────────────────────────────────── */

/** Feld im Lesemodus: Beschriftung links, Wert rechts. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[132px_minmax(0,1fr)] items-baseline gap-x-2 py-[3px]">
      <dt className="text-[13.5px] text-muted-foreground">{label}</dt>
      <dd className="m-0 text-[15px] font-medium break-words">{children}</dd>
    </div>
  );
}

/** Feld im Bearbeiten-Modus: Beschriftung über dem Eingabefeld. */
function EditField({ label, htmlFor, children, className }: { label: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1", className)}>
      <label htmlFor={htmlFor} className="block text-[13.5px] text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function Missing({ children = P.values.missing }: { children?: ReactNode }) {
  return <span className="font-semibold text-destructive">{children}</span>;
}

function Dash() {
  return <span className="font-normal text-muted-foreground">—</span>;
}

/** Auswahl aus wenigen Werten als Tags (keine Selects, siehe Konventionen). */
function ChoiceTags<T extends string>({
  label,
  options,
  value,
  onChange,
  invalid,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  invalid?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px] font-semibold transition-colors",
              on
                ? "border-foreground/80 bg-foreground/80 text-background"
                : invalid
                  ? "border-destructive/60 text-muted-foreground hover:border-destructive"
                  : "border-border text-muted-foreground hover:border-muted-foreground",
            )}
          >
            {on && <Check className="size-3" strokeWidth={2.6} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Kleines Tag mit Erklärung beim Überfahren (auch per Tastatur fokussierbar). */
function InfoTag({ tone, icon, label, tip }: { tone: "ok" | "err" | "warn"; icon: ReactNode; label: string; tip: string }) {
  return (
    <span className="group/tip relative inline-flex">
      <span
        tabIndex={0}
        className={cn(
          "inline-flex cursor-help items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          tone === "ok" ? "bg-success-bg text-success" : tone === "warn" ? "bg-warning-bg text-warning" : "bg-destructive-bg text-destructive",
        )}
        data-testid="confirm-tag"
      >
        {icon}
        {label}
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute top-[calc(100%+6px)] left-0 z-20 w-72 rounded-lg bg-foreground px-2.5 py-2 text-[12.5px] leading-snug text-background opacity-0 shadow-lg transition-opacity delay-200 group-focus-within/tip:opacity-100 group-hover/tip:opacity-100"
      >
        {tip}
      </span>
    </span>
  );
}

/** Abschnitt mit kleiner grauer Überschrift und Stift (bzw. ✕ und Haken beim Bearbeiten). */
function Section({
  icon,
  title,
  editKey,
  editing,
  canEdit,
  busy,
  confirm,
  onEdit,
  onCancel,
  onSave,
  onConfirmSave,
  onBack,
  children,
  testId,
}: {
  icon: ReactNode;
  title: string;
  editKey?: EditKey;
  editing: EditKey | null;
  canEdit?: boolean;
  busy?: boolean;
  confirm?: string[] | null;
  onEdit?: () => void;
  onCancel?: () => void;
  onSave?: () => void;
  onConfirmSave?: () => void;
  onBack?: () => void;
  children: ReactNode;
  testId?: string;
}) {
  const isEditing = !!editKey && editing === editKey;
  return (
    <section className="py-3" data-testid={testId}>
      <div className="mb-1.5 flex h-7 items-center gap-1.5">
        <span className="text-muted-foreground [&_svg]:size-3.5">{icon}</span>
        <h3 className="font-heading text-[13px] font-bold text-muted-foreground">{title}</h3>
        <span className="flex-1" />
        {canEdit && !editing && onEdit && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-7"
            onClick={onEdit}
            aria-label={fillTemplate(P.editSection, { section: title })}
            title={fillTemplate(P.editSection, { section: title })}
          >
            <Pencil className="size-3.5" />
          </Button>
        )}
        {isEditing && (
          <>
            <Button type="button" variant="ghost" size="icon-sm" className="size-7" onClick={onCancel} aria-label={P.cancel} title={P.cancel}>
              <X className="size-3.5" />
            </Button>
            {onSave && (
              <span className="relative">
                <Button type="button" size="icon-sm" className="size-7" onClick={onSave} disabled={busy} aria-label={P.save} title={P.save}>
                  <Check className="size-3.5" />
                </Button>
                {confirm && confirm.length > 0 && (
                  <div
                    role="dialog"
                    aria-label={P.effects.title}
                    className="absolute top-[calc(100%+8px)] right-0 z-30 w-[min(360px,calc(100vw-32px))] rounded-xl border border-border bg-card p-4 shadow-xl"
                  >
                    <h4 className="mb-2 font-heading text-sm font-extrabold">{P.effects.title}</h4>
                    <ul className="mb-3 list-disc space-y-1.5 pl-4 text-[13px] leading-snug text-foreground/85">
                      {confirm.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                    <div className="flex justify-end gap-1.5">
                      <Button type="button" size="sm" variant="outline" onClick={onBack}>
                        {P.effects.back}
                      </Button>
                      <Button type="button" size="sm" onClick={onConfirmSave} disabled={busy} autoFocus>
                        {P.effects.save}
                      </Button>
                    </div>
                  </div>
                )}
              </span>
            )}
          </>
        )}
      </div>
      {children}
    </section>
  );
}

/* ─── Panel ─────────────────────────────────────────────────────── */

/**
 * Personal › Person als Seitenpanel (Prototyp „Panel zweispaltig“): oben Name, Rollen,
 * Konditionen, Abrechnungsnummer und Bestätigungs-Tag; darunter offene Punkte (mit Aktion im
 * gelben Kasten, reine Hinweise als Zeile), Rolle und Rechte über die ganze Breite und
 * Vereinbarung | Stammdaten nebeneinander. Jeder Abschnitt wird einzeln bearbeitet; hat das
 * Speichern Folgen, erscheinen sie vorher in einem kleinen Popover. Fußzeile: Datenauskunft und
 * Konto löschen. Während des Bearbeitens lässt sich das Panel nicht schließen.
 */
export function PersonPanel({
  person,
  contracts,
  companyId,
  studios,
  meta,
  request,
  billingOptions,
  adminCount,
  isFullAdmin = true,
  canEditEmployment = true,
  canEndContracts,
  onClose,
  onMessage,
  onRoleChanged,
  onNewAgreement,
  onEditCoordinator,
  onManageBookkeepers,
}: {
  person: PanelPerson;
  /** Alle Vereinbarungen der Firma (für frühere Vereinbarungen der Person). */
  contracts: CompanyContract[];
  companyId: string;
  studios: { id: string; name: string }[];
  meta: CompanyContractMeta | null;
  request: EmploymentTypeChangeRequest | null;
  billingOptions: ContractBillingOptions | null;
  adminCount: number;
  /** False für Kurskoordination: nur Vereinbarung (gemäß Firmenrechten), keine Rollen/Stammdaten/DSGVO. */
  isFullAdmin?: boolean;
  canEditEmployment?: boolean;
  canEndContracts: boolean;
  onClose: () => void;
  onMessage: (message: string | null) => void;
  onRoleChanged: (message: string) => void;
  onNewAgreement?: (person: PanelPerson) => void;
  /** Studios einer Kurskoordination bearbeiten (eigener Dialog auf der Personal-Seite). */
  onEditCoordinator?: (member: TeamMember) => void;
  /** Buchhaltung verwalten (Links neu erzeugen, entfernen). */
  onManageBookkeepers?: () => void;
}) {
  const c = person.contract;
  const primaryRole = person.roles[0];
  const member = person.byRole[person.roles.includes("trainer") && c ? "trainer" : primaryRole] ?? person.byRole[primaryRole]!;
  const userId = member?.user_id ?? null;
  const displayName = person.name || person.email;
  const firstName = (person.name || person.email).split(/[\s@]/)[0];
  const ownUserId = useAuthStore((state) => state.session?.user.id);
  // „Als Person ansehen“: Startseite der Rolle, die die Person in dieser Firma hat (Trainer:in nur
  // mit Vereinbarung, wie die Datenbank prüft).
  const viewAsTarget =
    person.roles.includes("company_admin") || person.roles.includes("coordinator")
      ? "/overview"
      : person.roles.includes("bookkeeper")
        ? "/billing"
        : person.roles.includes("trainer") && c
          ? "/courses"
          : null;
  const multiStudio = studios.length > 1;
  const archived = c ? isArchived(c) : true;
  const isFreelancer = c?.employment_type === "freelancer";

  const master = useMemberMasterData(companyId, isFullAdmin ? userId : null);
  const prices = useEffectiveCompanyPrices(companyId, isFullAdmin);
  const { data: billingSettings } = useBillingSettings(isFullAdmin ? companyId : undefined);
  const review = useReviewContract(companyId);
  const confirmContract = useConfirmContract(companyId);
  const decide = useDecideEmploymentTypeChange(companyId);
  const setEmployment = useSetContractEmploymentType(companyId);
  const setOptions = useSetContractBillingOptions(companyId);
  const setStudios = useSetContractStudios(companyId);
  const setFormats = useSetContractCourseTypes();
  const { data: companyCourseTypes } = useCourseTypes(companyId, { approvedOnly: true });
  const { data: formatGroups } = useCourseTypeGroups(companyId);
  const { data: contractFormats } = useCompanyContractFormats(c ? companyId : undefined);
  const savedFormats: FormatsValue = (() => {
    const f = c ? contractFormats?.find((x) => x.contract_id === c.id) : undefined;
    return { courseTypeIds: f?.course_type_ids ?? [], groupIds: f?.group_ids ?? [] };
  })();
  const hasFormats = (companyCourseTypes?.length ?? 0) > 0;
  const saveMaster = useSetMemberMasterData(companyId);
  const endContract = useEndContract(companyId);
  const people = useCompanyPeople(isFullAdmin ? companyId : "");
  const exportUser = useExportUserData();
  const deleteUser = useDeleteUser(companyId);
  const resendLink = useResendAccessLink(companyId);

  const [editing, setEditing] = useState<EditKey | null>(null);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [approveRequestConfirm, setApproveRequestConfirm] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Entwürfe der Abschnitte
  const [agDraft, setAgDraft] = useState<{
    art: EmploymentType | null;
    form: CreditNoteForm;
    label: string;
    studios: string[];
    formats: FormatsValue;
  }>({
    art: null,
    form: "list",
    label: "",
    studios: [],
    formats: { courseTypeIds: [], groupIds: [] },
  });
  const [mdDraft, setMdDraft] = useState<MemberMasterData | null>(null);

  const busy =
    setEmployment.isPending || setOptions.isPending || setStudios.isPending || setFormats.isPending || saveMaster.isPending;

  function blocked(): boolean {
    if (!editing) return false;
    setFlash(true);
    setTimeout(() => setFlash(false), 900);
    return true;
  }

  function close() {
    if (blocked()) return;
    onClose();
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (approveRequestConfirm) setApproveRequestConfirm(null);
      else if (confirm) setConfirm(null);
      else if (editing) {
        setEditing(null);
        setError(null);
      } else onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [approveRequestConfirm, confirm, editing, onClose]);

  function startEdit(key: EditKey) {
    setError(null);
    setConfirm(null);
    if (key === "agreement" && c) {
      setAgDraft({
        art: (c.employment_type as EmploymentType | null) ?? null,
        form: billingOptions?.credit_note_form ?? "list",
        label: billingOptions?.credit_note_label ?? t.billingBlocks.contract.defaultSummaryLabel,
        studios: c.studio_ids ?? [],
        formats: savedFormats,
      });
    }
    if (key === "master") {
      const d = master.data;
      setMdDraft({
        full_name: d?.full_name ?? person.name ?? "",
        phone: d?.phone ?? "",
        street: d?.street ?? "",
        house_number: d?.house_number ?? "",
        postal_code: d?.postal_code ?? "",
        city: d?.city ?? "",
        country: d?.country ?? "DE",
        kleinunternehmer: d?.kleinunternehmer ?? false,
        tax_number: d?.tax_number ?? "",
        iban: formatIban(d?.iban),
        company_name: d?.company_name ?? "",
      });
    }
    setEditing(key);
  }

  function cancelEdit() {
    setEditing(null);
    setConfirm(null);
    setError(null);
  }

  const studioName = useMemo(() => new Map(studios.map((s) => [s.id, s.name])), [studios]);
  const namesOf = (ids: string[]) => ids.map((id) => studioName.get(id)).filter(Boolean).join(", ");

  function employmentTypePriceEffect(fromType: string | null | undefined, toType: string | null | undefined): string | null {
    if (!isFullAdmin || !fromType || !toType) return null;
    const fromFree = fromType === "freelancer";
    const toFree = toType === "freelancer";
    if (fromFree === toFree) return null;

    const statementsOn = billingSettings?.employee_statements ?? false;
    const feeDiffers = !statementsOn && prices.freelancerAmount !== prices.employeeAmount;
    const hasMin = prices.freelancerMinNet > 0;
    const note = prices.note(toFree ? prices.freelancerList : prices.employeeList);
    const suffix = note ? ` ${note}` : "";

    if (feeDiffers) {
      if (toFree) {
        return (
          fillTemplate(hasMin ? P.effects.priceToFreelancerMin : P.effects.priceToFreelancer, {
            freelancerPrice: prices.freelancer,
            employeePrice: prices.employee,
            min: prices.freelancerMinNetText,
          }) + suffix
        );
      }
      return (
        fillTemplate(P.effects.priceToEmployee, {
          employeePrice: prices.employee,
          freelancerPrice: prices.freelancer,
        }) + suffix
      );
    }

    if (hasMin) {
      return (
        fillTemplate(toFree ? P.effects.priceToFreelancerThreshold : P.effects.priceToEmployeeThreshold, {
          freelancerPrice: prices.freelancer,
          min: prices.freelancerMinNetText,
        }) + suffix
      );
    }
    return null;
  }

  /* Auswirkungen eines Speicherns; leer = ohne Rückfrage speichern. */
  function agreementEffects(): string[] {
    if (!c) return [];
    const out: string[] = [];
    const artChanged = !!c.employment_type && !!agDraft.art && agDraft.art !== c.employment_type;
    if (artChanged && c.status === "active") out.push(P.effects.reconfirm);
    if (artChanged) {
      const toFree = agDraft.art === "freelancer";
      if (toFree !== (c.employment_type === "freelancer")) out.push(toFree ? P.effects.toCreditNote : P.effects.toPayroll);
      const priceLine = employmentTypePriceEffect(c.employment_type, agDraft.art);
      if (priceLine) out.push(priceLine);
    }
    if (isFullAdmin && multiStudio) {
      const before = c.studio_ids ?? [];
      const after = agDraft.studios;
      if (before.length === 0 && after.length > 0) {
        out.push(fillTemplate(P.effects.studiosLimited, { name: firstName, studios: namesOf(after) }));
      } else if (after.length > 0) {
        const removed = before.filter((id) => !after.includes(id));
        if (removed.length > 0) out.push(fillTemplate(P.effects.studiosRemoved, { name: firstName, studios: namesOf(removed) }));
      }
    }
    return out;
  }

  function masterEffects(): string[] {
    if (!person.roles.includes("trainer") || !mdDraft) return [];
    return [fillTemplate(P.effects.masterData, { name: firstName })];
  }

  async function saveAgreement() {
    if (!c) return;
    try {
      if (canEditEmployment && agDraft.art && agDraft.art !== c.employment_type) {
        await setEmployment.mutateAsync({ contractId: c.id, employmentType: agDraft.art });
      }
      const art = agDraft.art ?? c.employment_type;
      if (isFullAdmin && billingOptions && art === "freelancer") {
        const label = agDraft.form === "summary" ? agDraft.label.trim() : null;
        if (agDraft.form !== billingOptions.credit_note_form || label !== (billingOptions.credit_note_label ?? null)) {
          await setOptions.mutateAsync({
            contractId: c.id,
            supplierNumber: billingOptions.supplier_number,
            creditNoteForm: agDraft.form,
            creditNoteLabel: label,
          });
        }
      }
      const before = [...(c.studio_ids ?? [])].sort().join();
      if (isFullAdmin && multiStudio && before !== [...agDraft.studios].sort().join()) {
        await setStudios.mutateAsync({ contractId: c.id, studioIds: agDraft.studios });
      }
      const key = (v: FormatsValue) => `${[...v.courseTypeIds].sort().join()}|${[...v.groupIds].sort().join()}`;
      if (isFullAdmin && hasFormats && key(savedFormats) !== key(agDraft.formats)) {
        await setFormats.mutateAsync({
          contractId: c.id,
          courseTypeIds: agDraft.formats.courseTypeIds,
          groupIds: agDraft.formats.groupIds,
        });
      }
      cancelEdit();
      onMessage(P.saved);
    } catch (e) {
      console.error(e);
      setConfirm(null);
      setError(agDraft.art !== c.employment_type ? employmentTypeErrorMessage(e) : errorText(e));
    }
  }

  async function saveMasterData() {
    if (!userId || !mdDraft) return;
    try {
      await saveMaster.mutateAsync({
        userId,
        data: {
          ...mdDraft,
          iban: mdDraft.iban?.replace(/\s+/g, "") || null,
          tax_number: mdDraft.tax_number?.trim() || null,
          company_name: mdDraft.company_name?.trim() || null,
        },
      });
      cancelEdit();
      onMessage(P.saved);
    } catch (e) {
      console.error(e);
      setConfirm(null);
      setError(errorText(e));
    }
  }

  function save(key: EditKey, force = false) {
    const fx = key === "agreement" ? agreementEffects() : key === "master" ? masterEffects() : [];
    if (fx.length > 0 && !force && !confirm) {
      setConfirm(fx);
      return;
    }
    setConfirm(null);
    if (key === "agreement") void saveAgreement();
    if (key === "master") void saveMasterData();
  }

  /* Kopf */
  const confirmTag = (() => {
    if (!c || c.status !== "active" || (c.master_data_gaps?.length ?? 0) > 0) return null;
    if (!c.confirmed_at)
      return <InfoTag tone="err" icon={<AlertCircle className="size-3" />} label={P.confirmTag.missing} tip={P.confirmTag.missingTip} />;
    if (c.master_data_changed)
      return <InfoTag tone="warn" icon={<AlertCircle className="size-3" />} label={P.confirmTag.changed} tip={P.confirmTag.changedTip} />;
    return (
      <InfoTag
        tone="ok"
        icon={<Check className="size-3" strokeWidth={2.6} />}
        label={P.confirmTag.ok}
        tip={fillTemplate(P.confirmTag.okTip, { date: formatTimestamp(c.confirmed_at) })}
      />
    );
  })();

  /* Offene Punkte: mit Aktion im Kasten, reine Hinweise als Zeile. */
  const actionHints: ReactNode[] = [];
  const infoHints: ReactNode[] = [];
  if (c && !archived && person.step) {
    if (isFullAdmin && person.step.reason === "approval") {
      actionHints.push(
        <Hint key="approval" icon={<Clock />} title={P.hints.approvalTitle}
          text={c.created_by_name ? fillTemplate(P.hints.approvalText, { by: c.created_by_name, name: firstName }) : P.hints.approvalTextNoName}
        >
          <Button size="sm" variant="outline" disabled={review.isPending}
            onClick={() => review.mutate({ contractId: c.id, approve: false }, { onSuccess: () => { onMessage(D.rejected); onClose(); } })}>
            {P.hints.reject}
          </Button>
          <Button size="sm" disabled={review.isPending} onClick={() => review.mutate({ contractId: c.id, approve: true }, { onSuccess: () => onMessage(D.approved) })}>
            {P.hints.approve}
          </Button>
        </Hint>,
      );
    }
    if (canEditEmployment && request) {
      actionHints.push(
        <Hint key="request" icon={<Clock />} title={P.hints.requestTitle}
          text={fillTemplate(P.hints.requestText, { name: firstName, requested: employmentTypeLabel(request.requested_type), current: employmentTypeLabel(request.current_type) })}
        >
          <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ requestId: request.id, approve: false })}>
            {P.hints.reject}
          </Button>
          <Button
            size="sm"
            disabled={decide.isPending}
            onClick={() => {
              const priceLine = employmentTypePriceEffect(request.current_type, request.requested_type);
              if (priceLine) {
                const toFree = request.requested_type === "freelancer";
                setApproveRequestConfirm([
                  toFree ? P.effects.toCreditNote : P.effects.toPayroll,
                  priceLine,
                ]);
              } else {
                decide.mutate({ requestId: request.id, approve: true });
              }
            }}
          >
            {P.hints.approve}
          </Button>
        </Hint>,
      );
    }
    const gaps = c.master_data_gaps ?? [];
    if (gaps.length > 0) {
      actionHints.push(
        <Hint key="gaps" block icon={<AlertCircle />} title={P.hints.gapsTitle} titleRest={masterDataGapLabels(gaps)} text={P.hints.gapsText} />,
      );
    }
    if (isFullAdmin && (person.step.reason === "confirm" || person.step.reason === "reconfirm")) {
      const re = person.step.reason === "reconfirm";
      actionHints.push(
        <Hint key="confirm" block={!re} icon={<AlertCircle />} title={re ? P.hints.reconfirmTitle : P.hints.confirmTitle}
          text={re ? fillTemplate(P.hints.reconfirmText, { name: firstName }) : P.hints.confirmText}
        >
          <Button size="sm" disabled={confirmContract.isPending}
            onClick={() => confirmContract.mutate(c.id, { onSuccess: () => onMessage(D.confirmed) })}
            data-testid={`panel-confirm-${c.id}`}
          >
            {P.hints.confirm}
          </Button>
        </Hint>,
      );
    }
    if (c.employment_type == null && !request) {
      infoHints.push(<Hint key="unresolved" block icon={<AlertCircle />} title={P.hints.unresolvedTitle} text={P.hints.unresolvedText} />);
    }
    if (c.status === "pending" && c.approval_status === "approved") {
      infoHints.push(<Hint key="offer" icon={<Clock />} title={P.hints.offerOpenTitle} text={P.hints.offerOpenText} />);
    }
  }

  const history = c
    ? contracts
        .filter((x) => x.id !== c.id && x.trainer_email.toLowerCase() === person.email.toLowerCase() && isArchived(x))
        .sort((a, b) => b.valid_from.localeCompare(a.valid_from))
    : [];

  /* Abschnitt Rolle und Rechte */
  const roleLines = person.roles.map((r) => {
    let text: string = P.roleText[r === "coordinator" ? "coordinator" : r];
    if (r === "coordinator") {
      const ids = person.byRole.coordinator?.studio_ids ?? [];
      text = multiStudio && ids.length > 0 ? fillTemplate(P.roleText.coordinator, { studios: namesOf(ids) }) : P.roleText.coordinatorAll;
    }
    return (
      <div key={r} className="flex items-baseline gap-2.5 text-[14.5px]">
        <span className={cn("shrink-0 rounded-md px-1.5 text-[12px] leading-5 font-bold", roleBadge[r])}>{roleLabel[r]}</span>
        <span className="text-foreground/85">{text}</span>
      </div>
    );
  });

  /* Abschnitt Vereinbarung */
  const agreementSection = c && (
    <Section
      icon={<FileText />}
      title={P.sections.agreement}
      editKey="agreement"
      editing={editing}
      canEdit={!archived && (isFullAdmin || canEditEmployment)}
      busy={busy}
      confirm={editing === "agreement" ? confirm : null}
      onEdit={() => startEdit("agreement")}
      onCancel={cancelEdit}
      onSave={() => save("agreement")}
      onConfirmSave={() => save("agreement", true)}
      onBack={() => setConfirm(null)}
      testId="panel-agreement"
    >
      {editing === "agreement" ? (
        <div className="space-y-3">
          {canEditEmployment && (
            <EditField label={P.fields.employment}>
              <ChoiceTags
                label={P.fields.employment}
                options={EMPLOYMENT_TYPES.map((v) => ({ value: v, label: employmentTypeLabel(v) }))}
                value={agDraft.art}
                invalid={!agDraft.art}
                onChange={(art) => {
                  setConfirm(null);
                  setAgDraft((d) => ({ ...d, art }));
                }}
              />
            </EditField>
          )}
          <dl className="m-0">
            <Field label={P.fields.rate}>
              {formatRateAmount(c.rate_amount)} {rateModelLabel(c.rate_model)}
            </Field>
            <Field label={P.fields.term}>
              {formatDateDE(c.valid_from)} – {c.valid_to ? formatDateDE(c.valid_to) : P.values.openEnded}
            </Field>
          </dl>
          <p className="text-[12.5px] text-muted-foreground">{P.edit.termsLocked}</p>
          {isFullAdmin && (agDraft.art ?? c.employment_type) === "freelancer" && (
            <EditField label={P.fields.creditNote}>
              <ChoiceTags
                label={P.fields.creditNote}
                options={[
                  { value: "list" as CreditNoteForm, label: P.edit.creditNoteList },
                  { value: "summary" as CreditNoteForm, label: P.edit.creditNoteSummary },
                ]}
                value={agDraft.form}
                onChange={(form) => setAgDraft((d) => ({ ...d, form }))}
              />
            </EditField>
          )}
          {isFullAdmin && (agDraft.art ?? c.employment_type) === "freelancer" && agDraft.form === "summary" && (
            <EditField label={P.edit.summaryLabel} htmlFor="panel-summary-label">
              <Input
                id="panel-summary-label"
                maxLength={60}
                value={agDraft.label}
                onChange={(e) => setAgDraft((d) => ({ ...d, label: e.target.value }))}
              />
            </EditField>
          )}
          {isFullAdmin && multiStudio && (
            <EditField label={P.fields.studios}>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={P.fields.studios}>
                {studios.map((s) => {
                  const on = agDraft.studios.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        setConfirm(null);
                        setAgDraft((d) => ({ ...d, studios: on ? d.studios.filter((x) => x !== s.id) : [...d.studios, s.id] }));
                      }}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px] font-semibold",
                        on ? "border-foreground/80 bg-foreground/80 text-background" : "border-border text-muted-foreground hover:border-muted-foreground",
                      )}
                    >
                      {on && <Check className="size-3" strokeWidth={2.6} />}
                      {s.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-[12.5px] text-muted-foreground">{P.edit.studiosHint}</p>
            </EditField>
          )}
          {isFullAdmin && hasFormats && (
            <EditField label={t.formats.agreement.field}>
              <ContractFormatsPicker
                value={agDraft.formats}
                onChange={(formats) => {
                  setConfirm(null);
                  setAgDraft((d) => ({ ...d, formats }));
                }}
                types={companyCourseTypes ?? []}
                groups={formatGroups ?? []}
              />
              <p className="text-[12.5px] text-muted-foreground">{t.formats.agreement.noReconfirm}</p>
            </EditField>
          )}
        </div>
      ) : (
        <>
          <dl className="m-0">
            <Field label={P.fields.employment}>
              {c.employment_type ? employmentTypeLabel(c.employment_type) : <Missing>{P.values.open}</Missing>}
            </Field>
            <Field label={P.fields.rate}>
              {formatRateAmount(c.rate_amount)} {rateModelLabel(c.rate_model)}
            </Field>
            <Field label={P.fields.term}>
              {formatDateDE(c.valid_from)} – {c.valid_to ? formatDateDE(c.valid_to) : P.values.openEnded}
            </Field>
            <Field label={P.fields.status}>
              {c.approval_status === "pending_approval" ? <Chip tone="warn">{t.contractBoard.approvalChip}</Chip> : <ContractStatusBadge status={c.status} />}
            </Field>
            {isFullAdmin && isFreelancer && (
              <Field label={P.fields.creditNote}>
                {billingOptions?.credit_note_form === "summary"
                  ? fillTemplate(P.values.creditNoteSummary, { label: billingOptions.credit_note_label ?? "" })
                  : P.values.creditNoteList}
              </Field>
            )}
            {multiStudio && (
              <Field label={P.fields.studios}>
                {(c.studio_ids?.length ?? 0) === 0 ? P.values.allStudios : namesOf(c.studio_ids ?? [])}
              </Field>
            )}
            {hasFormats && (
              <Field label={t.formats.agreement.field}>
                <span data-testid="agreement-formats">
                  {formatsSummary(savedFormats, companyCourseTypes ?? [], formatGroups ?? [])}
                </span>
              </Field>
            )}
          </dl>
          {!archived && c.approval_status === "approved" && (
            ending ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span>{c.status === "pending" ? D.withdrawConfirm : D.endConfirm}</span>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={endContract.isPending}
                  onClick={() =>
                    endContract.mutate(c.id, {
                      onSuccess: () => {
                        onMessage(c.status === "pending" ? D.withdrawn : D.ended);
                        setEnding(false);
                      },
                    })
                  }
                >
                  {c.status === "pending" ? D.withdrawYes : D.endYes}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setEnding(false)}>
                  {t.common.cancel}
                </Button>
              </div>
            ) : (
              <div className="mt-2 flex gap-4">
                {onNewAgreement && c.status === "active" && (
                  <button type="button" className="text-[13px] font-semibold text-primary hover:underline" onClick={() => onNewAgreement(person)}>
                    {P.actions.newAgreement}
                  </button>
                )}
                {canEndContracts && (
                  <button type="button" className="text-[13px] font-semibold text-muted-foreground hover:text-destructive hover:underline" onClick={() => setEnding(true)}>
                    {c.status === "pending" ? P.actions.withdraw : P.actions.end}
                  </button>
                )}
              </div>
            )
          )}
        </>
      )}
      {editing === "agreement" && error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </Section>
  );

  /* Abschnitt Stammdaten */
  const isTrainer = person.roles.includes("trainer");
  const showVat = isTrainer && !!c && (c.employment_type === "freelancer" || c.employment_type == null);
  const md = master.data;
  const masterSection = (
    <Section
      icon={<User />}
      title={P.sections.masterData}
      editKey="master"
      editing={editing}
      canEdit={!!md}
      busy={busy}
      confirm={editing === "master" ? confirm : null}
      onEdit={() => startEdit("master")}
      onCancel={cancelEdit}
      onSave={() => save("master")}
      onConfirmSave={() => save("master", true)}
      onBack={() => setConfirm(null)}
      testId="panel-master-data"
    >
      {editing === "master" && mdDraft ? (
        <MasterDataForm draft={mdDraft} setDraft={(d) => { setConfirm(null); setMdDraft(d); }} email={person.email} isTrainer={isTrainer} showVat={showVat} isFreelancer={isFreelancer} />
      ) : master.isLoading ? (
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      ) : !md ? (
        <dl className="m-0">
          <Field label={P.fields.email}>{person.email}</Field>
          <p className="mt-1 text-[13px] text-muted-foreground">{P.masterDataHidden}</p>
        </dl>
      ) : (
        <dl className="m-0">
          <Field label={P.fields.name}>{md.full_name || <Missing />}</Field>
          <Field label={P.fields.email}>{person.email}</Field>
          <Field label={P.fields.phone}>{md.phone || <Dash />}</Field>
          <Field label={P.fields.address}>
            {md.street ? (
              <>
                {md.street} {md.house_number}
                <br />
                {md.postal_code} {md.city}
                {md.country !== "DE" && (
                  <>
                    <br />
                    {P.values.countries[md.country]}
                  </>
                )}
              </>
            ) : isTrainer ? (
              <Missing />
            ) : (
              <Dash />
            )}
          </Field>
          {isTrainer && (
            <>
              {isFreelancer && md.company_name && <Field label={P.fields.companyName}>{md.company_name}</Field>}
              <Field label={P.fields.taxNumber}>
                {md.tax_number || (isFreelancer ? <Missing /> : <span className="font-normal text-muted-foreground">{P.values.notNeeded}</span>)}
              </Field>
              <Field label={P.fields.iban}>{md.iban ? formatIban(md.iban) : <Missing />}</Field>
              {showVat && <Field label={P.fields.vat}>{md.kleinunternehmer ? P.values.vatSmall : P.values.vatRegular}</Field>}
            </>
          )}
        </dl>
      )}
      {editing === "master" && error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </Section>
  );

  /* Fußzeile: Datenauskunft und Konto löschen */
  const peopleRow = userId ? people.data?.find((p) => p.user_id === userId) : undefined;
  const deleteBlocked = peopleRow?.delete_blocked_reason ?? null;
  async function exportData(format: "json" | "csv") {
    if (!userId) return;
    try {
      await exportUser.mutateAsync({ userId, fileName: `datenauskunft-${slugify(displayName)}`, format });
    } catch (e) {
      console.error(e);
      onMessage(gdprErrorMessage(e));
    }
  }
  async function doDelete() {
    if (!userId) return;
    try {
      const result = await deleteUser.mutateAsync(userId);
      onMessage(result === "anonymized" ? t.privacy.anonymized : t.privacy.deleted);
      onClose();
    } catch (e) {
      console.error(e);
      setDeleting(false);
      onMessage(gdprErrorMessage(e));
    }
  }
  async function doResendAccessLink() {
    if (!userId || blocked()) return;
    try {
      const res = await resendLink.mutateAsync(userId);
      onMessage(
        fillTemplate(
          res.kind === "invite" ? P.footer.resendAccessLinkInviteSent : P.footer.resendAccessLinkRecoverySent,
          { email: res.email },
        ),
      );
    } catch (e) {
      console.error(e);
      const msg = e instanceof Error ? e.message : "";
      onMessage(msg === "rate_limited" ? P.footer.resendAccessLinkRateLimited : P.footer.resendAccessLinkError);
    }
  }

  const billingNumber = billingOptions?.supplier_number?.trim();

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={displayName}>
      <div className="fixed inset-0 bg-neutral-950/35 backdrop-blur-[2px]" onClick={close} aria-hidden="true" />
      <div className="relative z-10 flex h-full w-full max-w-[760px] flex-col border-l border-border bg-card shadow-xl" data-testid="person-panel">
        {/* Kopf */}
        <div className="flex items-start gap-3 border-b border-border px-5 pt-4 pb-3.5 sm:px-6">
          <span className={cn("grid size-10 shrink-0 place-items-center rounded-full font-heading text-sm font-extrabold", roleAvatar[primaryRole])}>
            {getInitials(person.name, person.email)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="font-heading text-lg font-extrabold tracking-tight">{displayName}</h2>
              {billingNumber && (
                <span className="text-[13px] font-semibold text-muted-foreground tabular-nums" title={P.billingNumberTitle} data-testid="panel-billing-number">
                  {fillTemplate(P.billingNumber, { number: billingNumber })}
                </span>
              )}
              {person.step?.group === "ready" && (
                <Chip tone="ok">
                  <Check className="size-3" strokeWidth={2.6} />
                  {P.ready}
                </Chip>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <span className="flex flex-wrap gap-1">
                {person.roles.map((r) => (
                  <span key={r} className={cn("rounded-md px-1.5 text-[12px] leading-5 font-bold", roleBadge[r])}>
                    {roleLabel[r]}
                  </span>
                ))}
              </span>
              {!isFullAdmin && person.name && (
                <span className="truncate">{person.email}</span>
              )}
              {c?.employment_type && !archived && (
                <span>
                  {employmentTypeLabel(c.employment_type)} · {formatRateAmount(c.rate_amount)} {rateModelLabel(c.rate_model)}
                </span>
              )}
              {confirmTag}
            </div>
            {isFullAdmin && viewAsTarget && userId && userId !== ownUserId && (
              <ViewAsPersonButton userId={userId} companyId={companyId} target={viewAsTarget} className="mt-2" />
            )}
          </div>
          <Button type="button" variant="ghost" size="icon-sm" onClick={close} aria-label={t.common.close} className="shrink-0">
            <X className="size-4" />
          </Button>
        </div>

        {/* Inhalt */}
        <div className="flex-1 overflow-y-auto">
          {actionHints.length > 0 && (
            <div className="mx-5 mt-4 rounded-[10px] bg-warning-bg px-3 py-1 sm:mx-6">{actionHints}</div>
          )}
          {infoHints.length > 0 && <div className="mx-5 mt-2 px-3 sm:mx-6">{infoHints}</div>}

          {isFullAdmin && (
            <div className="border-b border-border px-5 sm:px-6">
              <Section
                icon={<ShieldCheck />}
                title={P.sections.roles}
                editKey="roles"
                editing={editing}
                canEdit
                onEdit={() => startEdit("roles")}
                onCancel={cancelEdit}
                testId="panel-roles"
              >
                {editing === "roles" && member ? (
                  <>
                    <TeamRoleSection
                      member={member}
                      companyId={companyId}
                      studios={studios}
                      heldRoles={person.roles}
                      adminCount={adminCount}
                      canManage
                      onChanged={(message) => {
                        cancelEdit();
                        onRoleChanged(message);
                      }}
                    />
                    {(person.roles.includes("coordinator") && multiStudio && onEditCoordinator && person.byRole.coordinator) ||
                    (person.roles.includes("bookkeeper") && onManageBookkeepers) ? (
                      <div className="mt-3 flex flex-wrap gap-4">
                        {person.roles.includes("coordinator") && multiStudio && onEditCoordinator && person.byRole.coordinator && (
                          <button
                            type="button"
                            className="text-[13px] font-semibold text-primary hover:underline"
                            onClick={() => {
                              cancelEdit();
                              onEditCoordinator(person.byRole.coordinator!);
                            }}
                          >
                            {t.team.panelEditStudioAdmins}
                          </button>
                        )}
                        {person.roles.includes("bookkeeper") && onManageBookkeepers && (
                          <button
                            type="button"
                            className="text-[13px] font-semibold text-primary hover:underline"
                            onClick={() => {
                              cancelEdit();
                              onManageBookkeepers();
                            }}
                          >
                            {t.team.panelEditBookkeepers}
                          </button>
                        )}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="flex flex-col gap-1.5">{roleLines}</div>
                )}
              </Section>
            </div>
          )}

          <div
            className={cn(
              "grid grid-cols-1",
              isFullAdmin && c && "md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]",
              isFullAdmin && c && editing === "master" && "md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]",
              isFullAdmin && c && editing === "agreement" && "md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]",
            )}
          >
            {c && (
              <div className={cn("min-w-0 px-5 sm:px-6", isFullAdmin && "border-b border-border md:border-r md:border-b-0")}>
                {agreementSection}
                {history.length > 0 && !editing && (
                  <section className="border-t border-border py-3">
                    <button
                      type="button"
                      aria-expanded={historyOpen}
                      onClick={() => setHistoryOpen((v) => !v)}
                      className="flex items-center gap-1.5 font-heading text-[13px] font-bold text-muted-foreground hover:text-foreground"
                    >
                      <History className="size-3.5" />
                      {fillTemplate(P.sections.history, { count: history.length })}
                      {historyOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                    </button>
                    {historyOpen && (
                      <ul className="mt-2 space-y-1.5 text-[13px]">
                        {history.map((h) => (
                          <li key={h.id}>
                            <span className="font-semibold text-foreground/85">
                              {formatDateDE(h.valid_from)} – {h.valid_to ? formatDateDE(h.valid_to) : P.values.openEnded}
                            </span>
                            <span className="block text-muted-foreground">
                              {employmentTypeLabel(h.employment_type)} · {formatRateAmount(h.rate_amount)} {rateModelLabel(h.rate_model)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </div>
            )}
            {isFullAdmin && <div className="min-w-0 px-5 sm:px-6">{masterSection}</div>}
          </div>
        </div>

        {/* Fuß */}
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border px-5 py-2.5 text-[12.5px] text-muted-foreground transition-colors sm:px-6",
            flash && "bg-warning-bg text-warning",
          )}
        >
          <span className="flex-1">
            {flash ? P.finishEditing : meta?.created_at ? fillTemplate(P.footer.since, { date: formatTimestamp(meta.created_at) }) : ""}
          </span>
          {isFullAdmin && userId && (
            <>
              {userId !== ownUserId && (
                <button
                  type="button"
                  data-testid="panel-resend-access-link"
                  data-ro-block
                  disabled={resendLink.isPending}
                  onClick={() => void doResendAccessLink()}
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline disabled:opacity-50"
                >
                  <Mail className="size-3" />
                  {resendLink.isPending ? P.footer.resendAccessLinkSending : P.footer.resendAccessLink}
                </button>
              )}
              <span>{P.footer.export}</span>
              {(["json", "csv"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  disabled={exportUser.isPending}
                  onClick={() => exportData(f)}
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline disabled:opacity-50"
                  aria-label={`${P.footer.export} ${f.toUpperCase()}`}
                >
                  <Download className="size-3" />
                  {f.toUpperCase()}
                </button>
              ))}
              <span className="relative">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="text-destructive hover:text-destructive"
                  disabled={!!deleteBlocked || deleteUser.isPending}
                  disabledReason={deleteBlocked ? t.privacy.blocked[deleteBlocked] : null}
                  onClick={() => !blocked() && setDeleting((v) => !v)}
                >
                  {P.footer.delete}
                </Button>
                {deleting && (
                  <div
                    role="dialog"
                    aria-label={t.privacy.deleteConfirmTitle}
                    className="absolute right-0 bottom-[calc(100%+8px)] z-30 w-[min(360px,calc(100vw-32px))] rounded-xl border border-border bg-card p-4 text-foreground shadow-xl"
                  >
                    <h4 className="mb-2 font-heading text-sm font-extrabold">{fillTemplate(P.footer.deleteTitle, { name: displayName })}</h4>
                    <p className="mb-1.5 text-[13px] leading-snug">{t.privacy.deleteConfirmBody}</p>
                    <p className="mb-3 text-[13px] leading-snug text-muted-foreground">{t.privacy.deleteConfirmHint}</p>
                    <div className="flex justify-end gap-1.5">
                      <Button type="button" size="sm" variant="outline" onClick={() => setDeleting(false)}>
                        {t.common.cancel}
                      </Button>
                      <Button type="button" size="sm" variant="destructive" disabled={deleteUser.isPending} onClick={doDelete}>
                        {t.privacy.deleteConfirmButton}
                      </Button>
                    </div>
                  </div>
                )}
              </span>
            </>
          )}
        </div>
      </div>

      {approveRequestConfirm && request && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !decide.isPending) setApproveRequestConfirm(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={P.effects.requestApproveTitle}
            data-testid="employment-request-price-confirm"
            className="w-full max-w-[400px] rounded-2xl border border-border bg-card p-5 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="text-[15px] font-bold">{P.effects.requestApproveTitle}</h3>
              <button
                type="button"
                aria-label={P.effects.back}
                onClick={() => setApproveRequestConfirm(null)}
                disabled={decide.isPending}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                <X className="size-4" />
              </button>
            </div>
            <ul className="mb-4 list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
              {approveRequestConfirm.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={decide.isPending}
                onClick={() => setApproveRequestConfirm(null)}
              >
                {P.effects.back}
              </Button>
              <Button
                type="button"
                disabled={decide.isPending}
                onClick={() => {
                  decide.mutate(
                    { requestId: request.id, approve: true },
                    { onSuccess: () => setApproveRequestConfirm(null) },
                  );
                }}
              >
                {P.effects.requestApproveConfirm}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Hint({
  icon,
  title,
  titleRest,
  text,
  block,
  children,
}: {
  icon: ReactNode;
  title: string;
  titleRest?: string;
  text: string;
  block?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 border-b border-warning/15 py-2 last:border-b-0" data-testid="panel-hint">
      <span className={cn("self-start pt-0.5 [&_svg]:size-4", block ? "text-destructive" : "text-warning")}>{icon}</span>
      <div className="min-w-0 flex-1 text-[13.5px]">
        <b className={cn("font-bold", block && "text-destructive")}>{title}</b>
        {titleRest && <> {titleRest}</>}
        {block && <span className="ml-1.5 text-[11.5px] font-bold text-destructive">{P.hints.blocks}</span>}
        <span className="block text-[12.5px] text-foreground/80">{text}</span>
      </div>
      {children && <div className="flex shrink-0 gap-1.5">{children}</div>}
    </div>
  );
}

function MasterDataForm({
  draft,
  setDraft,
  email,
  isTrainer,
  showVat,
  isFreelancer,
}: {
  draft: MemberMasterData;
  setDraft: (d: MemberMasterData) => void;
  email: string;
  isTrainer: boolean;
  showVat: boolean;
  isFreelancer: boolean;
}) {
  const set = (k: keyof MemberMasterData) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [k]: e.target.value });
  const req = (v: string | null) => (isTrainer && !(v ?? "").trim() ? true : undefined);
  return (
    <div className="space-y-2.5">
      <EditField label={P.fields.name} htmlFor="md-name">
        <Input id="md-name" value={draft.full_name ?? ""} onChange={set("full_name")} aria-invalid={!(draft.full_name ?? "").trim() || undefined} />
      </EditField>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        <EditField label={P.fields.email}>
          <p className="truncate pt-1.5 text-[15px] font-medium" title={email}>
            {email}
          </p>
          <p className="text-[12px] text-muted-foreground">{P.edit.emailHint}</p>
        </EditField>
        <EditField label={P.fields.phone} htmlFor="md-phone">
          <Input id="md-phone" value={draft.phone ?? ""} onChange={set("phone")} />
        </EditField>
      </div>
      <EditField label={P.fields.street}>
        <div className="flex gap-2">
          <Input aria-label={P.edit.streetPlaceholder} placeholder={P.edit.streetPlaceholder} value={draft.street ?? ""} onChange={set("street")} aria-invalid={req(draft.street)} />
          <Input aria-label={P.edit.housePlaceholder} placeholder={P.edit.housePlaceholder} value={draft.house_number ?? ""} onChange={set("house_number")} aria-invalid={req(draft.house_number)} className="w-20 shrink-0" />
        </div>
      </EditField>
      <EditField label={P.fields.zipCity}>
        <div className="flex gap-2">
          <Input aria-label={P.edit.zipPlaceholder} placeholder={P.edit.zipPlaceholder} value={draft.postal_code ?? ""} onChange={set("postal_code")} aria-invalid={req(draft.postal_code)} className="w-24 shrink-0" />
          <Input aria-label={P.edit.cityPlaceholder} placeholder={P.edit.cityPlaceholder} value={draft.city ?? ""} onChange={set("city")} aria-invalid={req(draft.city)} />
        </div>
      </EditField>
      <EditField label={P.fields.country}>
        <ChoiceTags
          label={P.fields.country}
          options={(["DE", "AT", "CH"] as ProfileCountry[]).map((v) => ({ value: v, label: P.values.countries[v] }))}
          value={draft.country}
          onChange={(country) => setDraft({ ...draft, country })}
        />
      </EditField>
      {isTrainer && isFreelancer && (
        <EditField label={P.fields.companyName} htmlFor="md-company">
          <Input
            id="md-company"
            value={draft.company_name ?? ""}
            onChange={set("company_name")}
            placeholder={P.values.companyNamePlaceholder}
            maxLength={200}
          />
        </EditField>
      )}
      {isTrainer && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          <EditField label={P.fields.taxNumber} htmlFor="md-tax">
            <Input
              id="md-tax"
              value={draft.tax_number ?? ""}
              onChange={set("tax_number")}
              placeholder={isFreelancer ? undefined : P.values.notNeeded}
              aria-invalid={isFreelancer && !(draft.tax_number ?? "").trim() ? true : undefined}
            />
          </EditField>
          <EditField label={P.fields.iban} htmlFor="md-iban">
            <Input id="md-iban" value={draft.iban ?? ""} onChange={set("iban")} placeholder="DE…" aria-invalid={req(draft.iban)} />
          </EditField>
        </div>
      )}
      {showVat && (
        <EditField label={P.fields.vat}>
          <ChoiceTags
            label={P.fields.vat}
            options={[
              { value: "small", label: P.values.vatSmall },
              { value: "regular", label: P.values.vatRegular },
            ]}
            value={draft.kleinunternehmer ? "small" : "regular"}
            onChange={(v) => setDraft({ ...draft, kleinunternehmer: v === "small" })}
          />
        </EditField>
      )}
    </div>
  );
}
