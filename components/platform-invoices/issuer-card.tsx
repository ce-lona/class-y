"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, UserRound } from "lucide-react";
import { z } from "zod";
import { AddressFields } from "@/components/address-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePlatformInvoiceIssuer, useSavePlatformInvoiceIssuer } from "@/hooks/usePlatformInvoices";
import { isValidIban, normalizeIban } from "@/lib/creditNotes";
import { fillTemplate } from "@/lib/format";
import type { PlatformInvoiceIssuer } from "@/lib/platformInvoices";
import { addressFields } from "@/lib/validators";
import { t } from "@/i18n/de";

const L = t.platformInvoices;
const M = t.companyMasterData;

const schema = z.object({
  name: z.string().trim().min(1, t.companies.nameRequired),
  business_name: z.string(),
  ...addressFields,
  email: z.string(),
  phone: z.string(),
  website: z.string(),
  tax_number: z.string(),
  vat_id: z.string(),
  small_business: z.boolean(),
  account_holder: z.string(),
  iban: z.string().refine((v) => !v.trim() || isValidIban(v), M.ibanInvalid),
  bic: z.string(),
  bank_name: z.string(),
  number_prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,8}$/, t.creditNotes.prefixInvalid),
  payment_days: z.coerce.number().int().min(0).max(90),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

function toForm(i: PlatformInvoiceIssuer | null | undefined): FormIn {
  return {
    name: i?.name ?? "",
    business_name: i?.business_name ?? "class-y",
    street: i?.street ?? "",
    house_number: i?.house_number ?? "",
    postal_code: i?.postal_code ?? "",
    city: i?.city ?? "",
    country: i?.country === "AT" || i?.country === "CH" ? i.country : "DE",
    email: i?.email ?? "",
    phone: i?.phone ?? "",
    website: i?.website ?? "",
    tax_number: i?.tax_number ?? "",
    vat_id: i?.vat_id ?? "",
    small_business: i?.small_business ?? true,
    account_holder: i?.account_holder ?? "",
    iban: i?.iban ?? "",
    bic: i?.bic ?? "",
    bank_name: i?.bank_name ?? "",
    number_prefix: i?.number_prefix ?? "CY",
    payment_days: i?.payment_days ?? 14,
  };
}

/** Plattform-Admin: Absenderdaten der class-y-Rechnungen. */
export function PlatformInvoiceIssuerCard() {
  const { data: issuer, isLoading } = usePlatformInvoiceIssuer();
  const save = useSavePlatformInvoiceIssuer();
  const [saved, setSaved] = useState(false);
  const { register, control, handleSubmit, reset, formState } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: toForm(null),
  });
  const prefix = useWatch({ control, name: "number_prefix" });

  useEffect(() => {
    if (issuer !== undefined) reset(toForm(issuer));
  }, [issuer, reset]);

  async function onSubmit(v: FormOut) {
    setSaved(false);
    const clean = (s: string | undefined) => (s?.trim() ? s.trim() : null);
    try {
      await save.mutateAsync({
        name: v.name.trim(),
        business_name: clean(v.business_name),
        street: clean(v.street),
        house_number: clean(v.house_number),
        postal_code: clean(v.postal_code),
        city: clean(v.city),
        country: v.country,
        email: clean(v.email),
        phone: clean(v.phone),
        website: clean(v.website),
        tax_number: clean(v.tax_number),
        vat_id: clean(v.vat_id)?.replace(/\s+/g, "").toUpperCase() ?? null,
        small_business: v.small_business,
        account_holder: clean(v.account_holder),
        iban: v.iban.trim() ? normalizeIban(v.iban) : null,
        bic: clean(v.bic)?.replace(/\s+/g, "").toUpperCase() ?? null,
        bank_name: clean(v.bank_name),
        number_prefix: v.number_prefix,
        payment_days: v.payment_days,
      });
      setSaved(true);
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;

  const field = (key: keyof FormIn, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`issuer-${key}`}>{label}</Label>
      <Input id={`issuer-${key}`} {...props} {...register(key)} />
      {formState.errors[key] && <p className="text-sm text-destructive">{formState.errors[key]?.message}</p>}
    </div>
  );

  const example = `${(prefix || "CY").toUpperCase()}-${new Date().getFullYear()}-0001`;

  return (
    <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="mb-4 flex items-start gap-3.5">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <UserRound className="size-4" />
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold">{L.issuerTitle}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{L.issuerHint}</p>
        </div>
      </div>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {field("name", L.issuerName)}
          {field("business_name", L.issuerBusinessName)}
        </div>
        <AddressFields register={register} control={control} />
        <div className="grid gap-4 sm:grid-cols-3">
          {field("email", L.issuerEmail, { type: "email" })}
          {field("phone", L.issuerPhone, { type: "tel" })}
          {field("website", L.issuerWebsite)}
          {field("tax_number", L.issuerTaxNumber)}
          {field("vat_id", L.issuerVatId)}
        </div>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="size-4 accent-primary" {...register("small_business")} />
          <span>{L.issuerSmallBusiness}</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          {field("account_holder", L.issuerAccountHolder)}
          {field("iban", M.iban)}
          {field("bic", M.bic)}
          {field("bank_name", M.bankName)}
          <div className="space-y-1.5">
            <Label htmlFor="issuer-number_prefix">{L.issuerPrefix}</Label>
            <Input id="issuer-number_prefix" maxLength={8} {...register("number_prefix")} />
            {formState.errors.number_prefix ? (
              <p className="text-sm text-destructive">{formState.errors.number_prefix.message}</p>
            ) : (
              <p className="text-xs text-muted-foreground">{fillTemplate(L.issuerPrefixHint, { example })}</p>
            )}
          </div>
          {field("payment_days", L.issuerPaymentDays, { type: "number", min: 0, max: 90 })}
        </div>
        {saved && (
          <p className="flex items-center gap-2 text-sm font-medium text-success">
            <CheckCircle2 className="size-4" />
            {L.issuerSaved}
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
