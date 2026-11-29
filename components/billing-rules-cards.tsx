"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Coins, Percent, Plus, Timer, Trash2, UserCog, Wallet } from "lucide-react";
import { z } from "zod";
import { IbanField, useBankAutofill } from "@/components/forms/iban-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CreditNoteBreakdown, type BreakdownLine } from "@/components/credit-note-breakdown";
import {
  useAddCoordinationFee,
  useBillingRules,
  useCoordinationFees,
  useDeleteCoordinationFee,
  useSaveBillingRules,
} from "@/hooks/useBillingRules";
import { useStudios } from "@/hooks/useStudios";
import { useCompanyTeam } from "@/hooks/useTeam";
import {
  DEDUCTION_MAX,
  PROVISION_WINDOWS,
  billingBlocksErrorCode,
  deductionFor,
  provisionAmount,
  provisionThreshold,
  type BillingRules,
} from "@/lib/billingRules";
import { formatEuro } from "@/lib/billingExport";
import { formatIban, isValidIban } from "@/lib/creditNotes";
import { fillTemplate as fill, formatDateDE } from "@/lib/format";
import { parseRateAmount } from "@/lib/validators";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.billingBlocks;

export const nativeSelectClass =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 md:text-sm";

const de2 = (n: number) =>
  new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

function errorText(error: unknown): string {
  const key = billingBlocksErrorCode(error) as keyof typeof T.errors;
  return T.errors[key] ?? T.errors.generic;
}

/** Schalter (an/aus) im Stil des Prototyps. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  testId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  testId?: string;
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
        "relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50",
        checked ? "border-primary bg-primary" : "border-input bg-muted",
      )}
    >
      <span
        className={cn(
          "inline-block size-4 rounded-full bg-background shadow transition-transform",
          checked ? "translate-x-5" : "translate-x-1",
        )}
      />
    </button>
  );
}

function Card({
  id,
  icon: Icon,
  title,
  subtitle,
  action,
  children,
}: {
  id?: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="mb-4 flex items-start gap-3.5">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-lg font-bold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Saved({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p className="flex items-center gap-2 text-sm font-medium text-success">
      <CheckCircle2 className="size-4" />
      {T.saved}
    </p>
  );
}

// ─────────────────────────────────────────────────────────────────
// Abzugszeile
// ─────────────────────────────────────────────────────────────────

const deductionSchema = z.object({
  deduction_enabled: z.boolean(),
  deduction_confirmed: z.boolean(),
  deduction_label: z.string().trim().min(1, T.deduction.labelRequired).max(60),
  deduction_amount: z
    .string()
    .refine(
      (v) => {
        const n = parseRateAmount(v);
        return Number.isFinite(n) && n >= 0 && n <= DEDUCTION_MAX;
      },
      fill(T.deduction.amountInvalid, { max: formatEuro(DEDUCTION_MAX) }),
    ),
  deduction_min_net: z.string().refine((v) => {
    const n = parseRateAmount(v);
    return Number.isFinite(n) && n >= 0;
  }, T.deduction.minInvalid),
});
type DeductionForm = z.infer<typeof deductionSchema>;

function DeductionCard({ companyId, rules }: { companyId: string; rules: BillingRules }) {
  const save = useSaveBillingRules(companyId);
  const [saved, setSaved] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const toForm = (r: BillingRules): DeductionForm => ({
    deduction_enabled: r.deduction_enabled,
    deduction_confirmed: r.deduction_confirmed,
    deduction_label: r.deduction_label,
    deduction_amount: de2(r.deduction_amount),
    deduction_min_net: de2(r.deduction_min_net),
  });
  const { register, control, handleSubmit, reset, setValue, formState } = useForm<DeductionForm>({
    resolver: zodResolver(deductionSchema),
    defaultValues: toForm(rules),
  });
  useEffect(() => reset(toForm(rules)), [rules, reset]);

  const values = useWatch({ control });
  const preview: BillingRules = {
    ...rules,
    deduction_enabled: !!values.deduction_enabled,
    deduction_confirmed: !!values.deduction_confirmed,
    deduction_label: values.deduction_label || rules.deduction_label,
    deduction_amount: Math.min(DEDUCTION_MAX, Math.max(0, parseRateAmount(values.deduction_amount ?? "0") || 0)),
    deduction_min_net: Math.max(0, parseRateAmount(values.deduction_min_net ?? "0") || 0),
  };
  const example = (base: number, count: number): { lines: BreakdownLine[]; below: boolean } => {
    const d = deductionFor(preview, base);
    const on = preview.deduction_enabled && preview.deduction_confirmed && preview.deduction_amount > 0;
    const lines: BreakdownLine[] = [
      [count === 1 ? T.breakdown.courseFeesOne : fill(T.breakdown.courseFeesCount, { count }), base],
    ];
    if (d > 0) lines.push([preview.deduction_label, -d]);
    return { lines, below: on && d === 0 };
  };
  const ex1 = example(512, 16);
  const ex2 = example(42, 1);
  const belowNote = fill(T.breakdown.belowMin, { min: formatEuro(preview.deduction_min_net) });

  async function onSubmit(v: DeductionForm) {
    setSaved(false);
    try {
      await save.mutateAsync({
        current: rules,
        input: {
          deduction_enabled: v.deduction_enabled && v.deduction_confirmed,
          deduction_confirmed: v.deduction_confirmed,
          deduction_label: v.deduction_label.trim(),
          deduction_amount: parseRateAmount(v.deduction_amount),
          deduction_min_net: parseRateAmount(v.deduction_min_net),
        },
      });
      setSaved(true);
    } catch {
      // Fehler unten
    }
  }

  const confirmedText = rules.deduction_confirmed && rules.deduction_confirmed_at
    ? fill(T.deduction.confirmedBy, {
        name: rules.deduction_confirmed_by_name ?? T.deduction.confirmedSomeone,
        date: formatDateDE(rules.deduction_confirmed_at.slice(0, 10)),
      })
    : T.deduction.confirmedNobody;

  return (
    <Card
      id="sec-deduction"
      icon={Wallet}
      title={T.deduction.title}
      subtitle={T.deduction.subtitle}
      action={
        <Switch
          checked={!!values.deduction_enabled}
          label={T.deduction.toggle}
          testId="deduction-toggle"
          onChange={(next) => {
            setSaved(false);
            if (next && !values.deduction_confirmed) {
              setHint(T.deduction.confirmFirst);
              return;
            }
            setHint(null);
            setValue("deduction_enabled", next, { shouldDirty: true });
          }}
        />
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="deduction_label">{T.deduction.labelLabel}</Label>
              <Input id="deduction_label" maxLength={60} {...register("deduction_label")} />
              <p className="text-xs text-muted-foreground">
                {formState.errors.deduction_label?.message ?? T.deduction.labelHint}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deduction_amount">{T.deduction.amountLabel}</Label>
              <Input id="deduction_amount" inputMode="decimal" {...register("deduction_amount")} />
              <p
                className={cn(
                  "text-xs",
                  formState.errors.deduction_amount ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {formState.errors.deduction_amount?.message ??
                  fill(T.deduction.amountHint, { max: formatEuro(DEDUCTION_MAX) })}
              </p>
            </div>
          </div>
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="deduction_min_net">{T.deduction.minLabel}</Label>
            <Input id="deduction_min_net" inputMode="decimal" {...register("deduction_min_net")} />
            <p
              className={cn(
                "text-xs",
                formState.errors.deduction_min_net ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {formState.errors.deduction_min_net?.message ?? T.deduction.minHint}
            </p>
          </div>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
            {T.deduction.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <label
            htmlFor="deduction_confirmed"
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-lg border p-3.5",
              values.deduction_confirmed ? "border-primary bg-primary-50/50 dark:bg-primary-900/20" : "border-border",
            )}
          >
            <input
              id="deduction_confirmed"
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              {...register("deduction_confirmed", {
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                  setSaved(false);
                  setHint(null);
                  if (!e.target.checked) setValue("deduction_enabled", false);
                },
              })}
            />
            <span>
              <span className="block text-sm font-semibold">{T.deduction.confirmLabel}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground">
                {T.deduction.confirmHint} {confirmedText}
              </span>
            </span>
          </label>
          {hint && <p className="text-sm text-warning">{hint}</p>}
          <Saved show={saved} />
          {save.isError && <p className="text-sm text-destructive">{errorText(save.error)}</p>}
          <div className="flex justify-end">
            <Button type="submit" disabled={save.isPending}>
              {t.common.save}
            </Button>
          </div>
        </div>
        <div className="space-y-2.5">
          <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">{T.deduction.previewTitle}</p>
          <CreditNoteBreakdown
            title={T.deduction.previewRegular}
            lines={ex1.lines}
            kleinunternehmer={false}
            note={ex1.below ? belowNote : null}
          />
          <CreditNoteBreakdown
            title={T.deduction.previewSmall}
            lines={ex2.lines}
            kleinunternehmer
            note={ex2.below ? belowNote : null}
          />
        </div>
      </form>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────
// Rundung
// ─────────────────────────────────────────────────────────────────

function RoundingCard({ companyId, rules }: { companyId: string; rules: BillingRules }) {
  const save = useSaveBillingRules(companyId);
  return (
    <Card icon={Timer} title={T.rounding.title}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold">{T.rounding.label}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{T.rounding.hint}</p>
        </div>
        <Switch
          checked={rules.round_45}
          label={T.rounding.label}
          testId="rounding-toggle"
          disabled={save.isPending}
          onChange={(next) => save.mutate({ current: rules, input: { round_45: next } })}
        />
      </div>
      {save.isError && <p className="mt-3 text-sm text-destructive">{errorText(save.error)}</p>}
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────
// Provision nach Teilnehmerzahl
// ─────────────────────────────────────────────────────────────────

const threshold = z.coerce.number().int().min(1, T.provision.thresholdInvalid).max(999, T.provision.thresholdInvalid);
const provisionSchema = z.object({
  provision_amount: z.string().refine((v) => {
    const n = parseRateAmount(v);
    return Number.isFinite(n) && n >= 0 && n <= 1000;
  }, T.provision.amountInvalid),
  provision_wd_07_12: threshold,
  provision_wd_12_18: threshold,
  provision_wd_18_21: threshold,
  provision_wd_21_23: threshold,
  provision_weekend: threshold,
});
type ProvisionFormIn = z.input<typeof provisionSchema>;
type ProvisionFormOut = z.output<typeof provisionSchema>;

const EXAMPLES: [weekday: number, start: string, minutes: number, participants: number][] = [
  [1, "09:30", 60, 28],
  [2, "18:15", 75, 36],
  [3, "12:30", 60, 30],
  [6, "10:00", 90, 36],
  [3, "06:30", 60, 40],
];

function ProvisionCard({ companyId, rules }: { companyId: string; rules: BillingRules }) {
  const save = useSaveBillingRules(companyId);
  const [saved, setSaved] = useState(false);
  const toForm = (r: BillingRules): ProvisionFormIn => ({
    provision_amount: de2(r.provision_amount),
    provision_wd_07_12: r.provision_wd_07_12,
    provision_wd_12_18: r.provision_wd_12_18,
    provision_wd_18_21: r.provision_wd_18_21,
    provision_wd_21_23: r.provision_wd_21_23,
    provision_weekend: r.provision_weekend,
  });
  const { register, control, handleSubmit, reset, formState } = useForm<ProvisionFormIn, unknown, ProvisionFormOut>({
    resolver: zodResolver(provisionSchema),
    defaultValues: toForm(rules),
  });
  useEffect(() => reset(toForm(rules)), [rules, reset]);
  const v = useWatch({ control });
  const live: BillingRules = {
    ...rules,
    provision_amount: Math.max(0, parseRateAmount(String(v.provision_amount ?? "0")) || 0),
    provision_wd_07_12: Number(v.provision_wd_07_12) || rules.provision_wd_07_12,
    provision_wd_12_18: Number(v.provision_wd_12_18) || rules.provision_wd_12_18,
    provision_wd_18_21: Number(v.provision_wd_18_21) || rules.provision_wd_18_21,
    provision_wd_21_23: Number(v.provision_wd_21_23) || rules.provision_wd_21_23,
    provision_weekend: Number(v.provision_weekend) || rules.provision_weekend,
  };

  async function onSubmit(values: ProvisionFormOut) {
    setSaved(false);
    try {
      await save.mutateAsync({
        current: rules,
        input: { ...values, provision_amount: parseRateAmount(values.provision_amount) },
      });
      setSaved(true);
    } catch {
      // Fehler unten
    }
  }

  const thresholdError = Object.entries(formState.errors).find(([k]) => k !== "provision_amount")?.[1]?.message;
  const weekdays = t.plans.weekdaysShort as Record<number, string>;

  return (
    <Card
      id="sec-provision"
      icon={Percent}
      title={T.provision.title}
      subtitle={T.provision.subtitle}
      action={
        <Switch
          checked={rules.provision_enabled}
          label={T.provision.toggle}
          testId="provision-toggle"
          disabled={save.isPending}
          onChange={(next) => save.mutate({ current: rules, input: { provision_enabled: next } })}
        />
      }
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className={cn("space-y-4", !rules.provision_enabled && "opacity-60")}
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="space-y-4">
            <div className="max-w-[220px] space-y-1.5">
              <Label htmlFor="provision_amount">{T.provision.amountLabel}</Label>
              <Input id="provision_amount" inputMode="decimal" {...register("provision_amount")} />
              <p
                className={cn(
                  "text-xs",
                  formState.errors.provision_amount ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {formState.errors.provision_amount?.message ?? T.provision.amountHint}
              </p>
            </div>
            <div>
              <p className="mb-1.5 text-sm font-semibold">{T.provision.thresholdsTitle}</p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1 font-semibold">{T.provision.colStart}</th>
                    <th className="py-1 text-right font-semibold">{T.provision.colFrom}</th>
                  </tr>
                </thead>
                <tbody>
                  {PROVISION_WINDOWS.map((w) => (
                    <tr key={w.key} className="border-t border-border/60">
                      <td className="py-1.5">{fill(T.provision.window, { from: w.from, to: w.to })}</td>
                      <td className="py-1.5 text-right">
                        <Input
                          type="number"
                          min={1}
                          max={999}
                          aria-label={fill(T.provision.window, { from: w.from, to: w.to })}
                          className="ml-auto h-8 w-20 text-right"
                          {...register(`provision_${w.key}` as const)}
                        />
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-border/60">
                    <td className="py-1.5">{T.provision.weekend}</td>
                    <td className="py-1.5 text-right">
                      <Input
                        type="number"
                        min={1}
                        max={999}
                        aria-label={T.provision.weekend}
                        className="ml-auto h-8 w-20 text-right"
                        {...register("provision_weekend")}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
              {thresholdError && <p className="mt-1 text-xs text-destructive">{String(thresholdError)}</p>}
              <p className="mt-2 text-xs text-muted-foreground">{T.provision.outside}</p>
            </div>
          </div>
          <div className="rounded-lg bg-muted/50 p-3.5">
            <p className="mb-1.5 text-xs font-bold tracking-wide text-muted-foreground uppercase">
              {T.provision.examplesTitle}
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-1 font-semibold">{T.provision.colCourse}</th>
                  <th className="py-1 text-right font-semibold">{T.provision.colParticipants}</th>
                  <th className="py-1 text-right font-semibold">{T.provision.colThreshold}</th>
                  <th className="py-1 text-right font-semibold">{T.provision.colProvision}</th>
                </tr>
              </thead>
              <tbody>
                {EXAMPLES.map(([wd, start, minutes, tn]) => {
                  const th = provisionThreshold(live, wd, start);
                  const amount = provisionAmount(live, wd, start, minutes, tn);
                  const hours = Math.ceil(minutes / 60);
                  return (
                    <tr key={`${wd}-${start}`} className="border-t border-border/60 tabular-nums">
                      <td className="py-1.5">
                        {fill(T.provision.exampleCourse, { day: weekdays[wd], time: start, minutes })}
                      </td>
                      <td className="py-1.5 text-right">{tn}</td>
                      <td className="py-1.5 text-right">
                        {th == null ? <span className="text-muted-foreground">{T.provision.noWindow}</span> : th}
                      </td>
                      <td className="py-1.5 text-right font-bold">
                        {amount > 0 ? formatEuro(amount) : "—"}
                        {amount > 0 && hours > 1 && (
                          <span className="ml-1 text-xs font-normal text-muted-foreground">
                            {fill(T.provision.hours, { count: hours })}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{T.provision.footer}</p>
        <Saved show={saved} />
        {save.isError && <p className="text-sm text-destructive">{errorText(save.error)}</p>}
        <div className="flex justify-end">
          <Button type="submit" disabled={save.isPending}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────
// Kurskoordinations-Pauschale
// ─────────────────────────────────────────────────────────────────

function CoordinationCard({ companyId, rules }: { companyId: string; rules: BillingRules }) {
  const save = useSaveBillingRules(companyId);
  const { data: fees } = useCoordinationFees(companyId);
  const { data: studios } = useStudios(companyId);
  const { data: team } = useCompanyTeam(companyId);
  const add = useAddCoordinationFee(companyId);
  const remove = useDeleteCoordinationFee(companyId);
  const [studioId, setStudioId] = useState("");
  const [trainerId, setTrainerId] = useState("");
  const [amount, setAmount] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const people = useMemo(
    () =>
      (team ?? [])
        .filter((m) => m.role === "trainer")
        .sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email, "de")),
    [team],
  );
  const personName = (id: string) => {
    const m = (team ?? []).find((p) => p.user_id === id);
    return m ? m.full_name || m.email : "—";
  };
  const studioName = (id: string) => (studios ?? []).find((s) => s.id === id)?.name ?? "—";

  async function onAdd() {
    setFormError(null);
    const value = parseRateAmount(amount);
    if (!studioId || !trainerId) return;
    if (!Number.isFinite(value) || value <= 0) {
      setFormError(T.coordination.amountInvalid);
      return;
    }
    try {
      await add.mutateAsync({ studioId, trainerId, amount: value });
      setStudioId("");
      setTrainerId("");
      setAmount("");
    } catch (e) {
      setFormError(errorText(e));
    }
  }

  return (
    <Card
      id="sec-coordination"
      icon={UserCog}
      title={T.coordination.title}
      subtitle={T.coordination.subtitle}
      action={
        <Switch
          checked={rules.coordination_enabled}
          label={T.coordination.toggle}
          testId="coordination-toggle"
          disabled={save.isPending}
          onChange={(next) => save.mutate({ current: rules, input: { coordination_enabled: next } })}
        />
      }
    >
      <div className={cn("space-y-4", !rules.coordination_enabled && "opacity-60")}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1 font-semibold">{T.coordination.colStudio}</th>
                <th className="py-1 font-semibold">{T.coordination.colPerson}</th>
                <th className="py-1 text-right font-semibold">{T.coordination.colAmount}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {(fees ?? []).length === 0 && (
                <tr className="border-t border-border/60">
                  <td colSpan={4} className="py-2 text-muted-foreground">
                    {T.coordination.empty}
                  </td>
                </tr>
              )}
              {(fees ?? []).map((f) => (
                <tr key={f.id} className="border-t border-border/60" data-testid="coordination-fee-row">
                  <td className="py-1.5">{studioName(f.studio_id)}</td>
                  <td className="py-1.5">{personName(f.trainer_id)}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatEuro(f.amount)}</td>
                  <td className="py-1.5 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={T.coordination.remove}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(f.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_120px_auto] sm:items-end">
          <div className="space-y-1">
            <Label htmlFor="coord-studio" className="text-xs">
              {T.coordination.colStudio}
            </Label>
            <select
              id="coord-studio"
              className={nativeSelectClass}
              value={studioId}
              onChange={(e) => setStudioId(e.target.value)}
            >
              <option value="">{T.coordination.selectStudio}</option>
              {(studios ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="coord-person" className="text-xs">
              {T.coordination.colPerson}
            </Label>
            <select
              id="coord-person"
              className={nativeSelectClass}
              value={trainerId}
              onChange={(e) => setTrainerId(e.target.value)}
            >
              <option value="">{T.coordination.selectPerson}</option>
              {people.map((p) => (
                <option key={p.user_id} value={p.user_id}>
                  {p.full_name || p.email}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="coord-amount" className="text-xs">
              {T.coordination.amountLabel}
            </Label>
            <Input
              id="coord-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <Button
            variant="outline"
            className="gap-1.5"
            disabled={!studioId || !trainerId || !amount || add.isPending}
            disabledReason={add.isPending ? null : t.hints.ruleMissing}
            onClick={onAdd}
          >
            <Plus className="size-4" />
            {T.coordination.add}
          </Button>
        </div>
        {formError && <p className="text-sm text-destructive">{formError}</p>}
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">{T.coordination.documentLabel}</p>
          <div role="radiogroup" className="inline-flex flex-wrap rounded-lg border border-border bg-background p-1">
            {(["own", "line"] as const).map((doc) => (
              <button
                key={doc}
                type="button"
                role="radio"
                aria-checked={rules.coordination_document === doc}
                disabled={save.isPending}
                onClick={() => save.mutate({ current: rules, input: { coordination_document: doc } })}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-semibold",
                  rules.coordination_document === doc
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {doc === "own" ? T.coordination.documentOwn : T.coordination.documentLine}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{T.coordination.documentHint}</p>
        </div>
        {(save.isError || remove.isError) && (
          <p className="text-sm text-destructive">{errorText(save.error ?? remove.error)}</p>
        )}
      </div>
    </Card>
  );
}

/** Einstellungen › Abrechnung: neue Bausteine, nur für Company-/Platform-Admins. */
export function BillingRulesCards({ companyId }: { companyId: string }) {
  const { data: rules, isLoading, isError } = useBillingRules(companyId);
  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  if (isError || !rules) return <p className="text-sm text-destructive">{t.common.error}</p>;
  return (
    <>
      <DeductionCard companyId={companyId} rules={rules} />
      <RoundingCard companyId={companyId} rules={rules} />
      <ProvisionCard companyId={companyId} rules={rules} />
      <CoordinationCard companyId={companyId} rules={rules} />
    </>
  );
}

// ─────────────────────────────────────────────────────────────────
// Einstellungen › Company: Konto für Überweisungen
// ─────────────────────────────────────────────────────────────────

const payerSchema = z.object({
  payer_name: z.string().trim().max(70),
  payer_iban: z
    .string()
    .trim()
    .refine((v) => v === "" || isValidIban(v), T.errors.invalid_iban),
  payer_bic: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.toUpperCase().replace(/\s+/g, "")), T.errors.invalid_bic),
});
type PayerForm = z.infer<typeof payerSchema>;

export function PayerAccountCard({ companyId }: { companyId: string }) {
  const { data: rules } = useBillingRules(companyId);
  const save = useSaveBillingRules(companyId);
  const [saved, setSaved] = useState(false);
  const { register, handleSubmit, reset, getValues, setValue, formState } = useForm<PayerForm>({
    resolver: zodResolver(payerSchema),
    defaultValues: { payer_name: "", payer_iban: "", payer_bic: "" },
  });
  const onBank = useBankAutofill(getValues, setValue, "payer_bic");
  useEffect(() => {
    if (!rules) return;
    reset({
      payer_name: rules.payer_name ?? "",
      payer_iban: formatIban(rules.payer_iban),
      payer_bic: rules.payer_bic ?? "",
    });
  }, [rules, reset]);
  if (!rules) return null;

  async function onSubmit(v: PayerForm) {
    if (!rules) return;
    setSaved(false);
    try {
      await save.mutateAsync({
        current: rules,
        input: {
          payer_name: v.payer_name || null,
          payer_iban: v.payer_iban || null,
          payer_bic: v.payer_bic || null,
        },
      });
      setSaved(true);
    } catch {
      // Fehler unten
    }
  }

  return (
    <Card id="payer-account" icon={Coins} title={T.payer.title} subtitle={T.payer.hint}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-xl space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="payer_name">{T.payer.nameLabel}</Label>
          <Input id="payer_name" maxLength={70} {...register("payer_name")} />
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
          <IbanField
            id="payer_iban"
            label={T.payer.ibanLabel}
            className="col-span-1 sm:col-span-1"
            registration={register("payer_iban")}
            error={formState.errors.payer_iban?.message}
            savedValue={rules?.payer_iban}
            autofillsBank
            onBank={onBank}
          />
          <div className="space-y-1.5">
            <Label htmlFor="payer_bic">{T.payer.bicLabel}</Label>
            <Input id="payer_bic" autoComplete="off" {...register("payer_bic")} />
            <p className={cn("text-xs", formState.errors.payer_bic ? "text-destructive" : "text-muted-foreground")}>
              {formState.errors.payer_bic?.message ?? T.payer.bicHint}
            </p>
          </div>
        </div>
        <Saved show={saved} />
        {save.isError && <p className="text-sm text-destructive">{errorText(save.error)}</p>}
        <div className="flex justify-end">
          <Button type="submit" disabled={save.isPending}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </Card>
  );
}
