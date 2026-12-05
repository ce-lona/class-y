"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  Check,
  CircleMinus,
  Clock,
  FileText,
  Hourglass,
  Layers,
  MessageSquare,
  Pencil,
  Repeat,
  Trash2,
  UserCheck,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  useAddCoordinationFee,
  useBillingRules,
  useCoordinationFees,
  useDeleteCoordinationFee,
  useDeleteProvisionRule,
  useProvisionRules,
  useSaveBillingRules,
  useSaveProvisionRule,
} from "@/hooks/useBillingRules";
import { useBillingSettings, useSaveBillingSettings } from "@/hooks/useCreditNotes";
import { useCourseTypes } from "@/hooks/useCourseTypes";
import { useStudios } from "@/hooks/useStudios";
import { useCompanyTeam } from "@/hooks/useTeam";
import { useTransientSaveState, type TransientSaveState } from "@/hooks/useTransientSaveState";
import {
  DEDUCTION_MAX,
  PROVISION_DAYS,
  billingBlocksErrorCode,
  type BillingRules,
  type BillingRulesInput,
  type ProvisionDays,
  type ProvisionRule,
} from "@/lib/billingRules";
import { formatEuro } from "@/lib/billingExport";
import type { ManagedCompany } from "@/lib/companyAdmins";
import type { BillingSettings, BillingSettingsInput } from "@/lib/creditNotes";
import { issueDateFor } from "@/lib/numberTemplates";
import { NumberTemplatesCard } from "@/components/settings/number-templates-card";
import { REVIEW_DAYS_MAX, REVIEW_DAYS_MIN } from "@/constants/billing";
import { fillTemplate as fill, formatDateDE } from "@/lib/format";
import { useEffectiveCompanyPrices } from "@/hooks/usePlatformInvoices";
import type { TeamMember } from "@/lib/team";
import { parseRateAmount } from "@/lib/validators";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

const T = t.billingSettings;

const de2 = (n: number) =>
  new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const TIME_RE = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

function errorText(error: unknown): string {
  const key = billingBlocksErrorCode(error) as keyof typeof t.billingBlocks.errors;
  return t.billingBlocks.errors[key] ?? T.saveError;
}

// ─────────────────────────────────────────────────────────────────
// Kleine Bausteine
// ─────────────────────────────────────────────────────────────────

function Toggle({
  checked,
  label,
  disabled,
  testId,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  testId?: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:cursor-default disabled:opacity-50",
        checked ? "border-primary bg-primary" : "border-input bg-muted",
      )}
    >
      <span
        className={cn(
          "inline-block size-3.5 rounded-full bg-background shadow transition-transform",
          checked ? "translate-x-[18px]" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}

function SectionLabel({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-1.5 flex min-h-5 items-baseline gap-2 px-0.5">
      <h2 className="text-xs font-semibold text-muted-foreground">{children}</h2>
      {extra && <span className="text-xs text-muted-foreground/80">{extra}</span>}
    </div>
  );
}

/** Eine Einstellung: Icon, Titel, kurze Beschreibung, Steuerelement rechts; Inhalt eingerückt darunter. */
function Row({
  icon: Icon,
  title,
  desc,
  control,
  children,
  muted,
  id,
}: {
  icon: LucideIcon;
  title: string;
  desc?: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
  muted?: boolean;
  id?: string;
}) {
  return (
    <div id={id} className="border-t border-border first:border-t-0">
      <div className="flex items-center gap-4 px-4 py-2.5">
        <div className="relative min-w-0 flex-1 pl-6">
          <Icon className="absolute top-0.5 left-0 size-[15px] text-muted-foreground" strokeWidth={2} />
          <div className="text-sm font-semibold">{title}</div>
          {desc && <div className={cn("text-xs text-muted-foreground", muted && "opacity-60")}>{desc}</div>}
        </div>
        {control && <div className="flex shrink-0 items-center gap-2">{control}</div>}
      </div>
      {children && <div className="px-4 pb-3 pl-10">{children}</div>}
    </div>
  );
}

/** Gleich breite Eingabe mit Einheit im Feld; speichert beim Verlassen. */
function UnitInput({
  id,
  value,
  suffix,
  disabled,
  align = "right",
  upper,
  maxLength,
  onCommit,
}: {
  id: string;
  value: string;
  suffix?: string;
  disabled?: boolean;
  align?: "left" | "right";
  upper?: boolean;
  maxLength?: number;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setDraft(value);
  }
  return (
    <span className="inline-flex h-8 w-24 items-center rounded-lg border border-input bg-card px-2 text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <input
        id={id}
        value={draft}
        disabled={disabled}
        maxLength={maxLength}
        inputMode={align === "right" ? "numeric" : undefined}
        onChange={(e) => setDraft(upper ? e.target.value.toUpperCase() : e.target.value)}
        onBlur={() => {
          if (draft !== value) onCommit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className={cn(
          "w-full min-w-0 bg-transparent tabular-nums outline-none disabled:text-muted-foreground",
          align === "right" ? "text-right" : "text-left font-semibold tracking-wide",
        )}
      />
      {suffix && <span className={cn("ml-1 text-muted-foreground", suffix === "." && "-ml-px text-foreground")}>{suffix}</span>}
    </span>
  );
}

function IconButton({
  label,
  onClick,
  children,
  tone,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  tone?: "danger" | "primary";
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
        tone === "danger" && "hover:text-destructive",
        tone === "primary" && "text-primary hover:text-primary",
      )}
    >
      {children}
    </button>
  );
}

/** Löschen mit kleiner Rückfrage direkt am Icon. */
function DeleteConfirm({ label, onConfirm, children }: { label: string; onConfirm: () => void; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex">
      {children ? (
        <button type="button" aria-label={label} title={label} onClick={() => setOpen(true)} className="cursor-pointer">
          {children}
        </button>
      ) : (
        <IconButton label={label} tone="danger" onClick={() => setOpen(true)}>
          <Trash2 className="size-3.5" />
        </IconButton>
      )}
      {open && (
        <span
          role="dialog"
          aria-label={T.deleteAsk}
          className="absolute top-7 right-0 z-20 flex items-center gap-1.5 rounded-lg border border-border bg-card py-1.5 pr-1.5 pl-2.5 text-xs font-semibold whitespace-nowrap shadow-lg"
        >
          {T.deleteAsk}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="cursor-pointer rounded-md border border-border bg-card px-2 py-0.5 font-medium"
          >
            {T.deleteNo}
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
            className="cursor-pointer rounded-md bg-destructive px-2 py-0.5 font-medium text-white"
          >
            {T.deleteYes}
          </button>
        </span>
      )}
    </span>
  );
}

function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "w-full rounded-2xl border border-border bg-card p-5 shadow-2xl",
          wide ? "max-w-[480px]" : "max-w-[400px]",
        )}
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-[15px] font-bold">{title}</h3>
          <IconButton label={T.close} onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}

function SaveState({ state }: { state: TransientSaveState }) {
  if (state.status === "idle") return null;
  if (state.status === "saved") {
    return (
      <span
        key={state.seq}
        title={T.saved}
        aria-label={T.saved}
        className="inline-flex items-center rounded-full bg-success-bg px-1.5 py-0.5 text-success animate-in fade-in duration-150"
      >
        <Check className="size-3" />
      </span>
    );
  }
  return <span className="text-xs text-destructive">{state.message}</span>;
}

// ─────────────────────────────────────────────────────────────────
// Seite
// ─────────────────────────────────────────────────────────────────

/** Einstellungen › Abrechnung. Company-Admins bearbeiten alles, Koordinator:innen sehen Gutschriften lesend. */
export function BillingSettingsSection({ company }: { company: ManagedCompany }) {
  const isAdmin = company.role === "company_admin";
  const { data: settings, isLoading, isError } = useBillingSettings(company.id);
  const { data: rules } = useBillingRules(company.id, isAdmin);

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  if (isError || !settings) return <p className="text-sm text-destructive">{t.common.error}</p>;

  const canEdit = settings.can_edit;
  return (
    <div className="flex flex-col gap-4">
      {!settings.billing_address_complete && (
        <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">
          <AlertTriangle className="size-4 shrink-0" />
          <p className="flex-1">{T.addressMissing}</p>
          <Link href="/settings?section=company" className="font-semibold underline">
            {T.addressLink}
          </Link>
        </div>
      )}
      {!canEdit && <p className="px-0.5 text-sm text-muted-foreground">{T.readOnly}</p>}
      <div
        className={cn(
          "grid items-start gap-4",
          isAdmin && "lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)]",
        )}
      >
        <CreditColumn company={company} settings={settings} canEdit={canEdit} />
        {isAdmin && rules && (
          <div className="flex min-w-0 flex-col gap-4">
            <ExtrasColumn companyId={company.id} rules={rules} />
            <ProvisionColumn companyId={company.id} rules={rules} />
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-4">
          <NumberTemplatesCard
            companyId={company.id}
            settings={settings}
            settingsInput={settingsInput}
            canEdit={canEdit}
            showCoordination={rules ? rules.coordination_enabled && rules.coordination_document === "own" : true}
          />
          {isAdmin && <MailsCard company={company} settings={settings} canEdit={canEdit} />}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Spalte 1: Gutschriften · Spalte 3: Nummernkreise und E-Mails
// ─────────────────────────────────────────────────────────────────

function settingsInput(s: BillingSettings): BillingSettingsInput {
  return {
    mode: s.mode,
    run_day: s.run_day,
    review_days: s.review_days,
    employee_statements: s.employee_statements,
    payment_days: s.payment_days,
    number_prefix: s.number_prefix,
    notify_document_ready: s.notify_document_ready,
    notify_review_reminder: s.notify_review_reminder,
    notify_correction_request: s.notify_correction_request,
    correction_admin_ids: s.correction_admin_ids,
    correction_coordinators: s.correction_coordinators,
    number_scheme: s.number_scheme,
    number_tpl_credit: s.number_tpl_credit,
    number_tpl_coordination: s.number_tpl_coordination,
    number_tpl_statement: s.number_tpl_statement,
    number_tpl_cancellation: s.number_tpl_cancellation,
    number_tpl_correction: s.number_tpl_correction,
    issue_date_mode: s.issue_date_mode,
  };
}

function CreditColumn({
  company,
  settings,
  canEdit,
}: {
  company: ManagedCompany;
  settings: BillingSettings;
  canEdit: boolean;
}) {
  const isAdmin = company.role === "company_admin";
  const save = useSaveBillingSettings(company.id);
  const feedback = useTransientSaveState();
  const [statementsDialog, setStatementsDialog] = useState<"on" | "off" | null>(null);
  const [reviewDialog, setReviewDialog] = useState<number | null>(null);
  // Abbrechen setzt das Feld auf den gespeicherten Wert zurück.
  const [reviewInputKey, setReviewInputKey] = useState(0);
  function cancelReviewDialog() {
    setReviewDialog(null);
    setReviewInputKey((k) => k + 1);
  }

  async function patch(p: Partial<BillingSettingsInput>) {
    if (!canEdit) return;
    feedback.markPending();
    try {
      await save.mutateAsync({ ...settingsInput(settings), ...p });
      feedback.markSaved();
    } catch (err) {
      feedback.markError(errorText(err));
    }
  }

  function commitNumber(key: "run_day" | "review_days" | "payment_days", raw: string, min: number, max: number) {
    const n = Number(raw.trim());
    // Bestandswert (z. B. 3 Tage Prüffrist) darf unverändert stehen bleiben.
    if (n === settings[key]) return;
    if (!Number.isInteger(n) || n < min || n > max) {
      feedback.markError(fill(T.numberInvalid, { min, max }));
      return;
    }
    if (key === "review_days") {
      if (n !== settings.review_days) setReviewDialog(n);
      return;
    }
    void patch({ [key]: n });
  }

  const lastMonth = new Date();
  lastMonth.setDate(1);
  lastMonth.setMonth(lastMonth.getMonth() - 1);
  const issueExampleMonth = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}`;
  const issueExampleMonthLabel = lastMonth.toLocaleDateString(intlLocale(), { month: "long" });
  const prices = useEffectiveCompanyPrices(company.id, isAdmin);
  const price = prices.freelancer;
  const basePrice = prices.employee;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section data-testid="billing-credit">
        <SectionLabel extra={<SaveState state={feedback.state} />}>{T.sectionCredit}</SectionLabel>
        <div className="rounded-xl border border-border bg-card">
          <Row
            icon={Repeat}
            title={T.autoTitle}
            desc={T.autoDesc}
            control={
              <Toggle
                checked={settings.mode === "scheduled"}
                label={T.autoTitle}
                disabled={!canEdit || save.isPending}
                testId="billing-auto-toggle"
                onChange={(next) => void patch({ mode: next ? "scheduled" : "manual" })}
              />
            }
          />
          {settings.mode === "scheduled" && (
            <Row
              icon={CalendarDays}
              title={T.runDayTitle}
              desc={T.runDayDesc}
              control={
                <UnitInput
                  id="billing-run-day"
                  value={String(settings.run_day)}
                  suffix="."
                  disabled={!canEdit}
                  onCommit={(v) => commitNumber("run_day", v, 1, 28)}
                />
              }
            />
          )}
          <Row
            icon={Hourglass}
            title={T.reviewTitle}
            desc={
              settings.review_days < REVIEW_DAYS_MIN ? (
                <>
                  {T.reviewDesc}
                  <span className="block text-warning" data-testid="billing-review-legacy">
                    {T.reviewLegacy}
                  </span>
                </>
              ) : (
                T.reviewDesc
              )
            }
            control={
              <UnitInput
                key={reviewInputKey}
                id="billing-review-days"
                value={String(settings.review_days)}
                suffix={T.days}
                disabled={!canEdit}
                onCommit={(v) => commitNumber("review_days", v, REVIEW_DAYS_MIN, REVIEW_DAYS_MAX)}
              />
            }
          />
          <Row
            icon={Banknote}
            title={T.payTitle}
            desc={T.payDesc}
            control={
              <UnitInput
                id="billing-payment-days"
                value={String(settings.payment_days)}
                suffix={T.days}
                disabled={!canEdit}
                onCommit={(v) => commitNumber("payment_days", v, 0, 60)}
              />
            }
          />
          <Row
            icon={CalendarDays}
            title={T.issueDateTitle}
            desc={fill(T.issueDateDesc, {
              month: issueExampleMonthLabel,
              date:
                settings.issue_date_mode === "created"
                  ? T.issueDateCreatedExample
                  : formatDateDE(issueDateFor(settings.issue_date_mode, issueExampleMonth, "")),
            })}
          >
            <div
              role="radiogroup"
              aria-label={T.issueDateTitle}
              data-testid="billing-issue-date"
              className="inline-flex gap-0.5 rounded-[9px] border border-border bg-muted p-[2px]"
            >
              {(["last", "first", "created"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={settings.issue_date_mode === v}
                  disabled={!canEdit || save.isPending}
                  onClick={() => {
                    if (settings.issue_date_mode !== v) void patch({ issue_date_mode: v });
                  }}
                  className={cn(
                    "cursor-pointer whitespace-nowrap rounded-[7px] px-2 py-0.5 text-xs font-semibold disabled:cursor-default",
                    settings.issue_date_mode === v
                      ? "bg-card text-foreground shadow-sm ring-1 ring-border"
                      : "text-muted-foreground",
                  )}
                >
                  {v === "last" ? T.issueDateLast : v === "first" ? T.issueDateFirst : T.issueDateCreated}
                </button>
              ))}
            </div>
          </Row>
          <Row
            icon={FileText}
            title={T.statementsTitle}
            desc={
              settings.employee_statements ? (
                fill(T.statementsOn, { price, basePrice })
              ) : (
                T.statementsOff
              )
            }
            control={
              <Toggle
                checked={settings.employee_statements}
                label={T.statementsTitle}
                disabled={!canEdit || save.isPending}
                testId="billing-statements-toggle"
                onChange={(next) => {
                  setStatementsDialog(next ? "on" : "off");
                }}
              />
            }
          />
        </div>
      </section>

      {statementsDialog && (
        <Modal
          title={statementsDialog === "on" ? T.statementsDialogTitle : T.statementsOffDialogTitle}
          onClose={() => setStatementsDialog(null)}
        >
          <p className="mb-4 text-sm text-muted-foreground">
            {fill(
              statementsDialog === "on" ? T.statementsDialogText : T.statementsOffDialogText,
              { price, basePrice },
            )}
            {prices.percent > 0 &&
              ` ${prices.note(statementsDialog === "on" ? prices.freelancerList : prices.employeeList)}`}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setStatementsDialog(null)}>
              {T.cancel}
            </Button>
            <Button
              onClick={() => {
                const enable = statementsDialog === "on";
                setStatementsDialog(null);
                void patch({ employee_statements: enable });
              }}
            >
              {statementsDialog === "on" ? T.statementsDialogConfirm : T.statementsOffDialogConfirm}
            </Button>
          </div>
        </Modal>
      )}

      {reviewDialog != null && (
        <Modal
          title={fill(T.reviewDialogTitle, { from: settings.review_days, to: reviewDialog })}
          onClose={cancelReviewDialog}
        >
          <p className="mb-4 text-sm text-muted-foreground">{T.reviewDialogText}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={cancelReviewDialog}>
              {T.cancel}
            </Button>
            <Button
              data-testid="billing-review-days-confirm"
              onClick={() => {
                const days = reviewDialog;
                setReviewDialog(null);
                void patch({ review_days: days });
              }}
            >
              {T.reviewDialogConfirm}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** E-Mails: Erinnerung am letzten Prüftag und Korrekturwünsche. Mails zu neuen Belegen stellt jede Person im Profil ein. */
function MailsCard({
  company,
  settings,
  canEdit,
}: {
  company: ManagedCompany;
  settings: BillingSettings;
  canEdit: boolean;
}) {
  const save = useSaveBillingSettings(company.id);
  const { data: team } = useCompanyTeam(company.id, true);
  const feedback = useTransientSaveState();
  const admins = (team ?? []).filter((m) => m.role === "company_admin");
  const selectedAdmins = settings.correction_admin_ids;
  const isSelected = (id: string) => selectedAdmins == null || selectedAdmins.includes(id);

  async function patch(p: Partial<BillingSettingsInput>) {
    if (!canEdit) return;
    feedback.markPending();
    try {
      await save.mutateAsync({ ...settingsInput(settings), ...p });
      feedback.markSaved();
    } catch (err) {
      feedback.markError(errorText(err));
    }
  }

  function toggleAdmin(id: string) {
    const current = selectedAdmins ?? admins.map((a) => a.user_id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    const all = admins.every((a) => next.includes(a.user_id));
    void patch({ correction_admin_ids: all ? null : next });
  }

  const chip = (on: boolean) =>
    cn(
      "cursor-pointer rounded-full border px-2.5 py-0.5 text-xs disabled:cursor-default",
      on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
    );

  return (
      <section data-testid="billing-mails">
        <SectionLabel extra={<SaveState state={feedback.state} />}>{T.sectionMails}</SectionLabel>
        <div className="rounded-xl border border-border bg-card">
          <Row
            icon={Hourglass}
            title={T.reminderMailTitle}
            desc={T.reminderMailDesc}
            control={
              <Toggle
                checked={settings.notify_review_reminder}
                label={T.reminderMailTitle}
                disabled={!canEdit || save.isPending}
                testId="billing-reminder-mail-toggle"
                onChange={(next) => void patch({ notify_review_reminder: next })}
              />
            }
          />
          <Row
            icon={MessageSquare}
            title={T.correctionTitle}
            control={
              <Toggle
                checked={settings.notify_correction_request}
                label={T.correctionTitle}
                disabled={!canEdit || save.isPending}
                testId="billing-correction-toggle"
                onChange={(next) => void patch({ notify_correction_request: next })}
              />
            }
          >
            <div
              className={cn(
                "flex flex-wrap items-center gap-1.5",
                !settings.notify_correction_request && "opacity-55",
              )}
            >
              <span className="mr-0.5 text-xs text-muted-foreground">{T.mailTo}</span>
              {admins.map((a) => (
                <button
                  key={a.user_id}
                  type="button"
                  aria-pressed={isSelected(a.user_id)}
                  disabled={!canEdit || save.isPending}
                  onClick={() => toggleAdmin(a.user_id)}
                  className={chip(isSelected(a.user_id))}
                >
                  {a.full_name || a.email}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={settings.correction_coordinators}
                disabled={!canEdit || save.isPending}
                onClick={() => void patch({ correction_coordinators: !settings.correction_coordinators })}
                className={chip(settings.correction_coordinators)}
              >
                {T.mailCoordinators}
              </button>
            </div>
          </Row>
        </div>
        <p className="mt-1.5 px-0.5 text-xs text-muted-foreground">{T.mailsNote}</p>
      </section>
  );
}

// ─────────────────────────────────────────────────────────────────
// Spalte 2: Abzugszeile, Rundung, Kurskoordination
// ─────────────────────────────────────────────────────────────────

function ExtrasColumn({ companyId, rules }: { companyId: string; rules: BillingRules }) {
  const save = useSaveBillingRules(companyId);
  const prices = useEffectiveCompanyPrices(companyId, true);
  const feedback = useTransientSaveState();
  const [deductionDialog, setDeductionDialog] = useState(false);
  const [deductionCheck, setDeductionCheck] = useState(false);

  async function patch(input: BillingRulesInput) {
    feedback.markPending();
    try {
      await save.mutateAsync({ current: rules, input });
      feedback.markSaved();
    } catch (err) {
      feedback.markError(errorText(err));
    }
  }

  function commitAmount(key: "deduction_amount" | "deduction_min_net", raw: string) {
    const n = parseRateAmount(raw);
    const max = key === "deduction_amount" ? DEDUCTION_MAX : 100000;
    if (!Number.isFinite(n) || n < 0 || n > max) {
      feedback.markError(
        key === "deduction_amount"
          ? fill(t.billingBlocks.deduction.amountInvalid, { max: formatEuro(DEDUCTION_MAX) })
          : t.billingBlocks.deduction.minInvalid,
      );
      return;
    }
    void patch({ [key]: n });
  }

  const confirmedTitle =
    rules.deduction_confirmed && rules.deduction_confirmed_at
      ? fill(T.deductionConfirmedBy, {
          name: rules.deduction_confirmed_by_name ?? t.billingBlocks.deduction.confirmedSomeone,
          date: formatDateDE(rules.deduction_confirmed_at.slice(0, 10)),
        })
      : undefined;

  return (
    <section className="min-w-0" data-testid="billing-extras">
      <SectionLabel extra={<span className="inline-flex items-center gap-2">{T.adminsOnly} <SaveState state={feedback.state} /></span>}>
        {T.sectionExtras}
      </SectionLabel>
      <div className="rounded-xl border border-border bg-card">
        <Row
          id="sec-deduction"
          icon={CircleMinus}
          title={T.deductionTitle}
          desc={T.deductionDesc}
          control={
            <Toggle
              checked={rules.deduction_enabled}
              label={T.deductionTitle}
              disabled={save.isPending}
              testId="deduction-toggle"
              onChange={(next) => {
                if (next && !rules.deduction_confirmed) {
                  setDeductionCheck(false);
                  setDeductionDialog(true);
                } else void patch({ deduction_enabled: next });
              }}
            />
          }
        >
          {rules.deduction_enabled && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-end gap-x-3.5 gap-y-2">
                <label className="flex min-w-0 flex-[1_1_180px] flex-col gap-1 sm:max-w-60">
                  <span className="text-[11px] font-semibold text-muted-foreground">{T.deductionLabel}</span>
                  <TextField
                    id="deduction-label"
                    value={rules.deduction_label}
                    maxLength={60}
                    onCommit={(v) => {
                      if (v.trim()) void patch({ deduction_label: v.trim() });
                      else feedback.markError(t.billingBlocks.deduction.labelRequired);
                    }}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">{T.deductionAmount}</span>
                  <UnitInput
                    id="deduction-amount"
                    value={de2(rules.deduction_amount)}
                    suffix="€"
                    onCommit={(v) => commitAmount("deduction_amount", v)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">{T.deductionMin}</span>
                  <UnitInput
                    id="deduction-min"
                    value={de2(rules.deduction_min_net)}
                    suffix="€"
                    onCommit={(v) => commitAmount("deduction_min_net", v)}
                  />
                </label>
              </div>
              <p className="text-xs text-muted-foreground">
                {prices.freelancerMinNet > 0
                  ? fill(T.deductionFeeMin, { price: prices.freelancer, min: prices.freelancerMinNetText })
                  : fill(T.deductionFee, { price: prices.freelancer })}
                {prices.percent > 0 && ` ${prices.note(prices.freelancerList)}`}{" "}
                {rules.deduction_confirmed && (
                  <span title={confirmedTitle} className="cursor-help text-success">
                    ✓ {T.deductionConfirmed}
                  </span>
                )}
              </p>
            </div>
          )}
        </Row>
        <Row
          icon={Clock}
          title={T.roundingTitle}
          desc={T.roundingDesc}
          muted={!rules.round_45}
          control={
            <Toggle
              checked={rules.round_45}
              label={T.roundingTitle}
              disabled={save.isPending}
              testId="rounding-toggle"
              onChange={(next) => void patch({ round_45: next })}
            />
          }
        />
        <CoordinationRow companyId={companyId} rules={rules} onPatch={patch} busy={save.isPending} />
      </div>

      {deductionDialog && (
        <Modal title={T.deductionDialogTitle} onClose={() => setDeductionDialog(false)}>
          <p className="mb-3 text-sm text-muted-foreground">{T.deductionDialogText}</p>
          <label className="mb-4 flex cursor-pointer items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              checked={deductionCheck}
              onChange={(e) => setDeductionCheck(e.target.checked)}
            />
            <span>{T.deductionDialogCheck}</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeductionDialog(false)}>
              {T.cancel}
            </Button>
            <Button
              disabled={!deductionCheck}
              disabledReason={t.billingBlocks.deduction.confirmFirst}
              onClick={() => {
                setDeductionDialog(false);
                void patch({ deduction_confirmed: true, deduction_enabled: true });
              }}
            >
              {T.deductionDialogConfirm}
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function TextField({
  id,
  value,
  maxLength,
  onCommit,
}: {
  id: string;
  value: string;
  maxLength?: number;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setDraft(value);
  }
  return (
    <input
      id={id}
      value={draft}
      maxLength={maxLength}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className="h-8 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    />
  );
}

function personName(m: TeamMember) {
  return m.full_name || m.email;
}

function CoordinationRow({
  companyId,
  rules,
  onPatch,
  busy,
}: {
  companyId: string;
  rules: BillingRules;
  onPatch: (input: BillingRulesInput) => Promise<void>;
  busy: boolean;
}) {
  const { data: fees } = useCoordinationFees(companyId);
  const { data: studios } = useStudios(companyId);
  const { data: team } = useCompanyTeam(companyId);
  const remove = useDeleteCoordinationFee(companyId);
  const [addFor, setAddFor] = useState<string | null>(null);
  const multi = (studios ?? []).length > 1;
  const nameOf = (id: string) => {
    const m = (team ?? []).find((p) => p.user_id === id && p.role === "trainer") ?? (team ?? []).find((p) => p.user_id === id);
    return m ? personName(m) : "—";
  };

  return (
    <Row id="sec-coordination" icon={UserCheck} title={T.coordTitle} desc={multi ? T.coordDescMulti : T.coordDescSingle}>
      <div className="flex flex-col">
        {(studios ?? []).map((st, i) => {
          const own = (fees ?? []).filter((f) => f.studio_id === st.id);
          return (
            <div
              key={st.id}
              className={cn(
                "grid items-start gap-x-2.5 py-1.5",
                multi ? "grid-cols-[88px_minmax(0,1fr)]" : "grid-cols-1",
                i > 0 && "border-t border-border",
              )}
            >
              {multi && (
                <span className={cn("text-sm leading-7 font-semibold", own.length === 0 && "font-medium text-muted-foreground")}>
                  {st.name}
                </span>
              )}
              <span className="flex flex-wrap items-center gap-1.5">
                {own.map((f) => (
                  <span
                    key={f.id}
                    data-testid="coordination-fee-row"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card py-0.5 pr-1 pl-3 text-sm whitespace-nowrap"
                  >
                    {nameOf(f.trainer_id)}
                    <b className="font-semibold tabular-nums">{formatEuro(f.amount)}</b>
                    <DeleteConfirm label={t.billingBlocks.coordination.remove} onConfirm={() => remove.mutate(f.id)}>
                      <X className="size-3.5 text-muted-foreground hover:text-destructive" />
                    </DeleteConfirm>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setAddFor(st.id)}
                  className="cursor-pointer rounded-full border border-dashed border-input px-2.5 py-0.5 text-xs font-semibold text-primary hover:border-primary"
                >
                  {T.coordAddPerson}
                </button>
              </span>
            </div>
          );
        })}
        <div className="mt-2 border-t border-border pt-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm font-semibold">
              <Layers className="size-[15px] text-muted-foreground" />
              {T.coordSummaryTitle}
            </span>
            <Toggle
              checked={rules.coordination_document === "line"}
              label={T.coordSummaryTitle}
              disabled={busy}
              testId="coordination-summary-toggle"
              onChange={(next) => void onPatch({ coordination_document: next ? "line" : "own" })}
            />
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {rules.coordination_document === "line" ? T.coordSummaryOn : T.coordSummaryOff}
          </p>
          {rules.coordination_document === "line" && (
            <label className="mt-2 flex max-w-64 flex-col gap-1">
              <span className="text-[11px] font-semibold text-muted-foreground">{T.coordSummaryLabel}</span>
              <TextField
                id="coordination-label"
                value={rules.coordination_label}
                maxLength={60}
                onCommit={(v) => {
                  if (v.trim()) void onPatch({ coordination_label: v.trim() });
                }}
              />
            </label>
          )}
        </div>
      </div>
      {addFor && (
        <CoordinationModal
          companyId={companyId}
          studioId={addFor}
          studioName={multi ? (studios ?? []).find((s) => s.id === addFor)?.name ?? "" : null}
          taken={(fees ?? []).filter((f) => f.studio_id === addFor).map((f) => f.trainer_id)}
          team={team ?? []}
          rules={rules}
          onPatch={onPatch}
          onClose={() => setAddFor(null)}
        />
      )}
    </Row>
  );
}

function CoordinationModal({
  companyId,
  studioId,
  studioName,
  taken,
  team,
  rules,
  onPatch,
  onClose,
}: {
  companyId: string;
  studioId: string;
  studioName: string | null;
  taken: string[];
  team: TeamMember[];
  rules: BillingRules;
  onPatch: (input: BillingRulesInput) => Promise<void>;
  onClose: () => void;
}) {
  const add = useAddCoordinationFee(companyId);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "coord">("all");
  const [sort, setSort] = useState<"first" | "last">("first");
  const [selected, setSelected] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);

  const coordinators = useMemo(
    () =>
      new Set(
        team
          .filter((m) => m.role === "coordinator" && (m.studio_ids ?? []).includes(studioId))
          .map((m) => m.user_id),
      ),
    [team, studioId],
  );

  const people = useMemo(() => {
    const trainers = team.filter((m) => m.role === "trainer" && !taken.includes(m.user_id));
    const last = (m: TeamMember) => {
      const parts = personName(m).trim().split(/\s+/);
      return parts[parts.length - 1] ?? "";
    };
    return trainers
      .filter((m) => personName(m).toLowerCase().includes(query.trim().toLowerCase()))
      .filter((m) => (filter === "active" ? m.contract_status === "active" : filter === "coord" ? coordinators.has(m.user_id) : true))
      .sort((a, b) =>
        sort === "last"
          ? last(a).localeCompare(last(b), "de") || personName(a).localeCompare(personName(b), "de")
          : personName(a).localeCompare(personName(b), "de"),
      );
  }, [team, taken, query, filter, sort, coordinators]);

  // 0 € ist erlaubt: als Kurskoordination hinterlegt, ohne Pauschale (z. B. mit „Eine Summenzeile“).
  const value = amount.trim() ? parseRateAmount(amount) : NaN;
  const valid = Number.isFinite(value) && value >= 0 && value <= 100000;
  const ready = !!selected && valid;

  async function submit() {
    if (!selected) return;
    if (!valid) {
      setError(T.coordAmountInvalid);
      return;
    }
    try {
      await add.mutateAsync({ studioId, trainerId: selected, amount: value });
      // Ohne eigenen Schalter: eingetragene Pauschalen werden gezahlt.
      if (!rules.coordination_enabled) await onPatch({ coordination_enabled: true });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const chip = (on: boolean) =>
    cn(
      "cursor-pointer rounded-full border px-2.5 py-0.5 text-xs",
      on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
    );

  return (
    <Modal title={studioName ? `${T.coordModalTitle} · ${studioName}` : T.coordModalTitle} onClose={onClose} wide>
      <input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={T.coordSearch}
        aria-label={T.coordSearch}
        className="mt-1 h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={chip(filter === "all")} onClick={() => setFilter("all")}>
            {T.coordFilterAll}
          </button>
          <button type="button" className={chip(filter === "active")} onClick={() => setFilter("active")}>
            {T.coordFilterActive}
          </button>
          <button type="button" className={chip(filter === "coord")} onClick={() => setFilter("coord")}>
            {T.coordFilterCoordinators}
          </button>
        </div>
        <select
          aria-label={T.coordSortFirst}
          value={sort}
          onChange={(e) => setSort(e.target.value as "first" | "last")}
          className="h-7 rounded-md border border-input bg-card px-1.5 text-xs"
        >
          <option value="first">{T.coordSortFirst}</option>
          <option value="last">{T.coordSortLast}</option>
        </select>
      </div>
      <div role="listbox" aria-label={T.coordModalTitle} className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-border">
        {people.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">{T.coordNobody}</p>}
        {people.map((m) => {
          const on = selected === m.user_id;
          return (
            <button
              key={m.user_id}
              type="button"
              role="option"
              aria-selected={on}
              onClick={() => setSelected(m.user_id)}
              className={cn(
                "flex w-full cursor-pointer items-center gap-2.5 border-t border-border px-3 py-2 text-left text-sm first:border-t-0 hover:bg-muted",
                on && "bg-primary-50 hover:bg-primary-50 dark:bg-primary-900/30",
              )}
            >
              <span
                className={cn(
                  "size-3.5 shrink-0 rounded-full border-[1.5px] border-input",
                  on && "border-4 border-primary",
                )}
              />
              <span className="flex-1 font-semibold">{personName(m)}</span>
              {coordinators.has(m.user_id) && (
                <span className="rounded-full bg-primary-50 px-2 py-px text-[11px] font-semibold text-primary dark:bg-primary-900/40">
                  {T.coordTagCoordinator}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
        <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          {T.coordAmount}
          <input
            value={amount}
            inputMode="decimal"
            placeholder="0,00"
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && ready) void submit();
            }}
            className="h-8 w-24 rounded-lg border border-input bg-card px-2 text-right text-sm text-foreground tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          €
        </label>
        <span className="flex gap-2">
          <Button variant="outline" onClick={onClose}>
            {T.cancel}
          </Button>
          <Button
            disabled={!ready || add.isPending}
            disabledReason={add.isPending ? null : !selected ? T.pickPerson : T.coordAmountInvalid}
            onClick={() => void submit()}
          >
            {T.coordAdd}
          </Button>
        </span>
      </div>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────
// Spalte 3: Provision
// ─────────────────────────────────────────────────────────────────

interface Draft {
  key: string;
  id?: string;
  kind: "window" | "format";
  days: ProvisionDays;
  start: string;
  end: string;
  courseTypeId: string | null;
  threshold: string;
  studios: Record<string, string>;
}

function draftFrom(rule: ProvisionRule): Draft {
  return {
    key: rule.id,
    id: rule.id,
    kind: rule.kind,
    days: rule.days ?? "wd",
    start: rule.start_time ?? "",
    end: rule.end_time ?? "",
    courseTypeId: rule.course_type_id,
    threshold: rule.threshold == null ? "" : String(rule.threshold),
    studios: Object.fromEntries(Object.entries(rule.studios).map(([k, v]) => [k, String(v)])),
  };
}

function ProvisionColumn({ companyId, rules }: { companyId: string; rules: BillingRules }) {
  const save = useSaveBillingRules(companyId);
  const { data: provisionRules } = useProvisionRules(companyId);
  const saveRule = useSaveProvisionRule(companyId);
  const deleteRule = useDeleteProvisionRule(companyId);
  const { data: studios } = useStudios(companyId);
  const { data: courseTypes } = useCourseTypes(companyId, { approvedOnly: true });
  const feedback = useTransientSaveState();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pickFormat, setPickFormat] = useState(false);
  const multi = (studios ?? []).length > 1;
  const studioList = multi ? studios ?? [] : [];

  async function patchRules(input: BillingRulesInput) {
    feedback.markPending();
    try {
      await save.mutateAsync({ current: rules, input });
      feedback.markSaved();
    } catch (err) {
      feedback.markError(errorText(err));
    }
  }

  const windows = (provisionRules ?? []).filter((r) => r.kind === "window");
  const formats = (provisionRules ?? []).filter((r) => r.kind === "format");
  const typeName = (id: string | null) => (courseTypes ?? []).find((c) => c.id === id)?.name ?? "—";
  const freeTypes = (courseTypes ?? []).filter((c) => !formats.some((f) => f.course_type_id === c.id));

  function parseThreshold(v: string): number | null | "invalid" {
    if (!v.trim()) return null;
    const n = Number(v.trim());
    return Number.isInteger(n) && n >= 1 && n <= 999 ? n : "invalid";
  }

  async function applyDraft() {
    if (!draft) return;
    const threshold = parseThreshold(draft.threshold);
    if (threshold === "invalid" || (draft.kind === "window" && threshold == null)) {
      feedback.markError(T.provisionThresholdInvalid);
      return;
    }
    const studiosInput: Record<string, number | null> = {};
    for (const st of studioList) {
      const v = parseThreshold(draft.studios[st.id] ?? "");
      if (v === "invalid") {
        feedback.markError(T.provisionThresholdInvalid);
        return;
      }
      studiosInput[st.id] = v;
    }
    let start: string | null = null;
    let end: string | null = null;
    if (draft.kind === "window" && (draft.start || draft.end)) {
      if (!TIME_RE.test(draft.start) || !TIME_RE.test(draft.end) || draft.start >= draft.end) {
        feedback.markError(T.provisionTimesInvalid);
        return;
      }
      start = draft.start;
      end = draft.end === "24:00" ? "00:00" : draft.end;
    }
    feedback.markPending();
    try {
      await saveRule.mutateAsync({
        id: draft.id,
        kind: draft.kind,
        days: draft.days,
        start_time: start,
        end_time: end,
        course_type_id: draft.courseTypeId,
        threshold,
        position: draft.id ? undefined : (provisionRules ?? []).reduce((m, r) => Math.max(m, r.position), 0) + 1,
        studios: studiosInput,
      });
      setDraft(null);
      feedback.markSaved();
    } catch (err) {
      feedback.markError(errorText(err));
    }
  }

  function startEdit(rule: ProvisionRule) {
    setDraft(draftFrom(rule));
  }

  const cellView = (value: number | null | undefined, fallback?: number | null, dash?: boolean) => {
    const set = value != null;
    return (
      <span
        className={cn(
          "inline-block w-12 rounded-md border border-transparent px-1.5 py-px text-right tabular-nums",
          set ? "font-bold text-foreground" : "text-muted-foreground/70",
        )}
      >
        {set ? value : fallback ?? (dash ? "–" : "")}
      </span>
    );
  };

  const cellEdit = (value: string, placeholder: string, onChange: (v: string) => void, label: string) => (
    <input
      value={value}
      placeholder={placeholder}
      aria-label={label}
      inputMode="numeric"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") void applyDraft();
        if (e.key === "Escape") setDraft(null);
      }}
      className={cn(
        "w-12 rounded-md border border-border bg-card px-1.5 py-px text-right tabular-nums outline-none placeholder:text-muted-foreground/60 focus:border-ring",
        value && "font-bold",
      )}
    />
  );

  const timeBox = "inline-block h-6 w-[50px] rounded-md border border-transparent px-1 text-center leading-[22px] tabular-nums";

  const actions = (editing: boolean, rule: ProvisionRule | null) =>
    editing ? (
      <span className="inline-flex justify-end gap-0.5">
        <IconButton label={T.apply} tone="primary" onClick={() => void applyDraft()}>
          <Check className="size-4" />
        </IconButton>
        <IconButton label={T.cancel} onClick={() => setDraft(null)}>
          <X className="size-4" />
        </IconButton>
      </span>
    ) : rule ? (
      <span className="inline-flex justify-end gap-0.5">
        <IconButton label={T.edit} onClick={() => startEdit(rule)}>
          <Pencil className="size-3.5" />
        </IconButton>
        <DeleteConfirm label={T.delete} onConfirm={() => deleteRule.mutate(rule.id)} />
      </span>
    ) : null;

  const renderWindow = (rule: ProvisionRule | null, d: Draft | null) => {
    const editing = !!d;
    const days = d?.days ?? rule?.days ?? "wd";
    const start = d ? d.start : rule?.start_time ?? "";
    const end = d ? d.end : rule?.end_time === "00:00" ? "24:00" : rule?.end_time ?? "";
    return (
      <tr key={rule?.id ?? d?.key} className={cn("border-t border-border", editing && "bg-primary-50/60 dark:bg-primary-900/20")}>
        <td className="h-[34px] py-0 pr-2 whitespace-nowrap">
          <span className="inline-flex items-center gap-0.5">
            {editing ? (
              <select
                aria-label={T.provisionHeader}
                value={days}
                onChange={(e) => setDraft({ ...d!, days: e.target.value as ProvisionDays })}
                className="h-6 w-[72px] rounded-md border border-border bg-card px-0.5 text-sm"
              >
                {PROVISION_DAYS.map((k) => (
                  <option key={k} value={k}>
                    {T.dayLabels[k]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inline-block w-[72px] px-0.5">{T.dayLabels[days]}</span>
            )}
            {editing ? (
              <>
                <input
                  aria-label={T.timeFrom}
                  value={start}
                  placeholder="00:00"
                  onChange={(e) => setDraft({ ...d!, start: e.target.value })}
                  className={cn(timeBox, "border-border bg-card outline-none focus:border-ring")}
                />
                <span className="text-muted-foreground">–</span>
                <input
                  aria-label={T.timeTo}
                  value={end}
                  placeholder="24:00"
                  onChange={(e) => setDraft({ ...d!, end: e.target.value })}
                  className={cn(timeBox, "border-border bg-card outline-none focus:border-ring")}
                />
              </>
            ) : start ? (
              <>
                <span className={timeBox}>{start}</span>
                <span className="text-muted-foreground">–</span>
                <span className={timeBox}>{end}</span>
              </>
            ) : (
              <span className="px-1 text-muted-foreground">{T.provisionAllDay}</span>
            )}
          </span>
        </td>
        <td className="py-0 text-right">
          {editing
            ? cellEdit(d!.threshold, "", (v) => setDraft({ ...d!, threshold: v }), T.provisionAllStudios)
            : cellView(rule?.threshold)}
        </td>
        {studioList.map((st) => (
          <td key={st.id} className="py-0 text-right">
            {editing
              ? cellEdit(d!.studios[st.id] ?? "", d!.threshold, (v) => setDraft({ ...d!, studios: { ...d!.studios, [st.id]: v } }), st.name)
              : cellView(rule?.studios[st.id], rule?.threshold)}
          </td>
        ))}
        <td className="py-0 text-right">{actions(editing, rule)}</td>
      </tr>
    );
  };

  const renderFormat = (rule: ProvisionRule | null, d: Draft | null) => {
    const editing = !!d;
    const ct = d?.courseTypeId ?? rule?.course_type_id ?? null;
    return (
      <tr key={rule?.id ?? d?.key} className={cn("border-t border-border bg-primary-50/40 dark:bg-primary-900/15", editing && "bg-primary-50/80")}>
        <td className="h-[34px] py-0 pr-2 whitespace-nowrap">
          <b className="font-semibold">{typeName(ct)}</b>{" "}
          <span className="text-xs text-muted-foreground">{T.provisionFormat}</span>
        </td>
        <td className="py-0 text-right">
          {editing
            ? cellEdit(d!.threshold, multi ? "–" : "", (v) => setDraft({ ...d!, threshold: v }), T.provisionAllStudios)
            : cellView(rule?.threshold, null, multi)}
        </td>
        {studioList.map((st) => (
          <td key={st.id} className="py-0 text-right">
            {editing
              ? cellEdit(d!.studios[st.id] ?? "", d!.threshold, (v) => setDraft({ ...d!, studios: { ...d!.studios, [st.id]: v } }), st.name)
              : cellView(rule?.studios[st.id], rule?.threshold)}
          </td>
        ))}
        <td className="py-0 text-right">{actions(editing, rule)}</td>
      </tr>
    );
  };

  const newDraft = draft && !draft.id ? draft : null;

  return (
    <section className="min-w-0" data-testid="billing-provision">
      <SectionLabel extra={<SaveState state={feedback.state} />}>&nbsp;</SectionLabel>
      <div className="rounded-xl border border-border bg-card">
        <Row
          id="sec-provision"
          icon={Users}
          title={T.provisionTitle}
          desc={T.provisionDesc}
          control={
            <Toggle
              checked={rules.provision_enabled}
              label={T.provisionTitle}
              disabled={save.isPending}
              testId="provision-toggle"
              onChange={(next) => void patchRules({ provision_enabled: next })}
            />
          }
        >
          {rules.provision_enabled && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">{T.provisionAmount}</span>
                <UnitInput
                  id="provision-amount"
                  value={de2(rules.provision_amount)}
                  suffix="€"
                  onCommit={(v) => {
                    const n = parseRateAmount(v);
                    if (Number.isFinite(n) && n >= 0 && n <= 1000) void patchRules({ provision_amount: n });
                    else feedback.markError(t.billingBlocks.provision.amountInvalid);
                  }}
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] text-muted-foreground">
                      <th className="w-[230px] py-1 pr-2 text-left font-semibold">{T.provisionHeader}</th>
                      <th className="py-1 text-right font-semibold">{multi ? T.provisionAllStudios : ""}</th>
                      {studioList.map((st) => (
                        <th key={st.id} className="py-1 text-right font-semibold whitespace-nowrap">
                          {st.name}
                        </th>
                      ))}
                      <th className="w-14 py-1" />
                    </tr>
                  </thead>
                  <tbody>
                    {windows.map((r) => renderWindow(r, draft?.id === r.id ? draft : null))}
                    {newDraft?.kind === "window" && renderWindow(null, newDraft)}
                    {formats.map((r) => renderFormat(r, draft?.id === r.id ? draft : null))}
                    {newDraft?.kind === "format" && renderFormat(null, newDraft)}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="cursor-pointer text-xs font-semibold whitespace-nowrap text-primary"
                  onClick={() =>
                    setDraft({ key: "new-window", kind: "window", days: "wd", start: "", end: "", courseTypeId: null, threshold: "30", studios: {} })
                  }
                >
                  {T.provisionAddWindow}
                </button>
                {pickFormat ? (
                  <select
                    autoFocus
                    aria-label={T.provisionPickFormat}
                    defaultValue=""
                    onChange={(e) => {
                      const id = e.target.value;
                      setPickFormat(false);
                      if (id)
                        setDraft({
                          key: `new-format-${id}`,
                          kind: "format",
                          days: "wd",
                          start: "",
                          end: "",
                          courseTypeId: id,
                          threshold: multi ? "" : "30",
                          studios: {},
                        });
                    }}
                    onBlur={() => setPickFormat(false)}
                    className="h-7 max-w-56 rounded-md border border-input bg-card px-1.5 text-xs"
                  >
                    <option value="">{T.provisionPickFormat}</option>
                    {freeTypes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  freeTypes.length > 0 && (
                    <button
                      type="button"
                      className="cursor-pointer text-xs font-semibold whitespace-nowrap text-primary"
                      onClick={() => setPickFormat(true)}
                    >
                      {T.provisionAddFormat}
                    </button>
                  )
                )}
              </div>
              <p className="text-xs text-muted-foreground">{multi ? T.provisionFootMulti : T.provisionFootSingle}</p>
            </div>
          )}
        </Row>
      </div>
    </section>
  );
}
