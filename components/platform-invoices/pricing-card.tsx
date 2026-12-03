"use client";

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Percent } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useCompanyPlatformPricing,
  usePlatformInvoiceIssuer,
  useSaveCompanyPlatformPricing,
} from "@/hooks/usePlatformInvoices";
import { formatEuro } from "@/lib/billingExport";
import {
  DEFAULT_PRICING,
  monthFromInput,
  monthInputValue,
  type CompanyPlatformPricing,
} from "@/lib/platformInvoices";
import { fillTemplate, todayISO } from "@/lib/format";
import { MonthInput } from "@/components/ui/date-input";
import { t } from "@/i18n";

const L = t.platformInvoices;

const money = z.coerce.number().min(0).max(10000);
const percent = z.coerce.number().min(0).max(100);
const month = z.string().regex(/^\d{4}-\d{2}$/);

const schema = z.object({
  base_fee: money,
  extra_studio_fee: money,
  free_studios_from: z
    .string()
    .trim()
    .regex(/^(\d{1,4})?$/)
    .refine((v) => v === "" || Number(v) >= 2),
  freelancer_fee: money,
  employee_fee: money,
  freelancer_min_net: z.string().trim().regex(/^(\d{1,5}([.,]\d{1,2})?)?$/),
  billing_start: month,
  discount_label: z.string().trim().min(1),
  discount_percent: percent,
  discount_until: z.string().regex(/^(\d{4}-\d{2})?$/),
  discount_base_only: z.boolean(),
  followup_discount_label: z.string().trim().min(1),
  followup_discount_percent: percent,
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

function toForm(p: CompanyPlatformPricing | null | undefined): FormIn {
  const d = p ?? DEFAULT_PRICING;
  return {
    base_fee: d.base_fee,
    extra_studio_fee: d.extra_studio_fee,
    free_studios_from: d.free_studios_from == null ? "" : String(d.free_studios_from),
    freelancer_fee: d.freelancer_fee,
    employee_fee: d.employee_fee,
    freelancer_min_net: p?.freelancer_min_net == null ? "" : String(p.freelancer_min_net).replace(".", ","),
    billing_start: monthInputValue(p?.billing_start ?? todayISO()),
    discount_label: d.discount_label,
    discount_percent: d.discount_percent,
    discount_until: monthInputValue(d.discount_until),
    discount_base_only: d.discount_base_only,
    followup_discount_label: d.followup_discount_label,
    followup_discount_percent: d.followup_discount_percent,
  };
}

/** Plattform-Admin, Company-Detailseite: Preise und Rabatt für die class-y-Rechnung. */
export function CompanyPlatformPricingCard({ companyId }: { companyId: string }) {
  const { data: pricing, isLoading } = useCompanyPlatformPricing(companyId);
  const { data: issuer } = usePlatformInvoiceIssuer();
  const save = useSaveCompanyPlatformPricing();
  const [saved, setSaved] = useState(false);
  const { register, control, handleSubmit, reset, formState } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: toForm(null),
  });

  useEffect(() => {
    if (pricing !== undefined) reset(toForm(pricing));
  }, [pricing, reset]);

  async function onSubmit(v: FormOut) {
    setSaved(false);
    try {
      await save.mutateAsync({
        company_id: companyId,
        base_fee: v.base_fee,
        extra_studio_fee: v.extra_studio_fee,
        free_studios_from: v.free_studios_from === "" ? null : Number(v.free_studios_from),
        freelancer_fee: v.freelancer_fee,
        employee_fee: v.employee_fee,
        freelancer_min_net: v.freelancer_min_net === "" ? null : Number(v.freelancer_min_net.replace(",", ".")),
        billing_start: monthFromInput(v.billing_start)!,
        discount_label: v.discount_label,
        discount_percent: v.discount_percent,
        discount_until: monthFromInput(v.discount_until),
        discount_base_only: v.discount_base_only,
        followup_discount_label: v.followup_discount_label,
        followup_discount_percent: v.followup_discount_percent,
      });
      setSaved(true);
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;

  const field = (key: keyof FormIn, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`pricing-${key}`}>{label}</Label>
      <Input id={`pricing-${key}`} {...props} {...register(key)} />
      {formState.errors[key] && <p className="text-sm text-destructive">{L.errors.generic}</p>}
    </div>
  );
  const moneyProps = { type: "number", step: "0.01", min: 0 } as const;

  return (
    <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="mb-4 flex items-start gap-3.5">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <Percent className="size-4" />
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold">{L.pricingTitle}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {L.pricingHint} {!pricing && L.pricingNotConfigured}
          </p>
        </div>
      </div>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-4">
          {field("base_fee", L.baseFee, moneyProps)}
          {field("extra_studio_fee", L.extraStudioFee, moneyProps)}
          {field("freelancer_fee", L.freelancerFee, moneyProps)}
          {field("employee_fee", L.employeeFee, moneyProps)}
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="space-y-1.5">
            {field("free_studios_from", L.freeStudiosFrom, { inputMode: "numeric" })}
            <p className="text-xs text-muted-foreground">{L.freeStudiosFromHint}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="pricing-freelancer_min_net">{L.freelancerMinNet}</Label>
            <Input
              id="pricing-freelancer_min_net"
              inputMode="decimal"
              placeholder={fillTemplate(L.freelancerMinNetStandard, { amount: formatEuro(issuer?.freelancer_min_net ?? 50) })}
              {...register("freelancer_min_net")}
            />
            <p className="text-xs text-muted-foreground">{L.freelancerMinNetHint}</p>
            {formState.errors.freelancer_min_net && <p className="text-sm text-destructive">{L.errors.generic}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pricing-billing_start">{L.billingStart}</Label>
            <Controller
              control={control}
              name="billing_start"
              render={({ field: f }) => (
                <MonthInput
                  id="pricing-billing_start"
                  value={f.value}
                  onChange={f.onChange}
                  aria-invalid={!!formState.errors.billing_start}
                />
              )}
            />
            {formState.errors.billing_start && <p className="text-sm text-destructive">{L.errors.generic}</p>}
          </div>
          {field("discount_label", L.discountLabel)}
          {field("discount_percent", L.discountPercent, { type: "number", step: "0.01", min: 0, max: 100 })}
          <div className="space-y-1.5">
            <Label htmlFor="pricing-discount_until">{L.discountUntil}</Label>
            <Controller
              control={control}
              name="discount_until"
              render={({ field: f }) => (
                <MonthInput id="pricing-discount_until" value={f.value} onChange={f.onChange} clearable />
              )}
            />
            <p className="text-xs text-muted-foreground">{L.discountUntilHint}</p>
          </div>
          <label className="flex items-start gap-3 text-sm sm:col-span-2 sm:pt-7">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              {...register("discount_base_only")}
              data-testid="pricing-discount-base-only"
            />
            <span>
              {L.discountBaseOnly}
              <span className="block text-xs text-muted-foreground">{L.discountBaseOnlyHint}</span>
            </span>
          </label>
          {field("followup_discount_label", L.followupLabel)}
          {field("followup_discount_percent", L.followupPercent, { type: "number", step: "0.01", min: 0, max: 100 })}
        </div>
        {saved && (
          <p className="flex items-center gap-2 text-sm font-medium text-success">
            <CheckCircle2 className="size-4" />
            {L.pricingSaved}
          </p>
        )}
        {save.isError && <p className="text-sm text-destructive">{L.errors.generic}</p>}
        <div className="flex justify-end">
          <Button type="submit" disabled={formState.isSubmitting || save.isPending}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </section>
  );
}
