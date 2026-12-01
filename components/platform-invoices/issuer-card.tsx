"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, FileText, Landmark, MapPin, Phone, Receipt, Store, UserRound } from "lucide-react";
import { z } from "zod";
import { AddressFields } from "@/components/address-fields";
import {
  FormField,
  FormFooter,
  FormHeader,
  FormSection,
  FormSections,
  FormToggleCard,
  FormWithPreview,
} from "@/components/forms/form-section";
import { IbanField, useBankAutofill } from "@/components/forms/iban-field";
import { IssuerPreview } from "@/components/platform-invoices/issuer-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePlatformInvoiceIssuer, useSavePlatformInvoiceIssuer } from "@/hooks/usePlatformInvoices";
import { formatIban, isValidIban, normalizeIban } from "@/lib/creditNotes";
import { fillTemplate } from "@/lib/format";
import type { PlatformInvoiceIssuer } from "@/lib/platformInvoices";
import { addressFields } from "@/lib/validators";
import { t } from "@/i18n";

const L = t.platformInvoices;
const M = t.companyMasterData;
const F = t.forms.issuer;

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
  creditor_id: z
    .string()
    .refine(
      (v) => !v.trim() || /^[A-Z]{2}[0-9]{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/.test(v.replace(/\s+/g, "").toUpperCase()),
      L.issuerCreditorIdInvalid,
    ),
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
    iban: formatIban(i?.iban),
    bic: i?.bic ?? "",
    bank_name: i?.bank_name ?? "",
    number_prefix: i?.number_prefix ?? "CY",
    payment_days: i?.payment_days ?? 14,
    creditor_id: i?.creditor_id ?? "",
  };
}

/** Plattform-Admin: Absenderdaten der class-y-Rechnungen, mit Live-Vorschau des Rechnungskopfs. */
export function PlatformInvoiceIssuerCard() {
  const { data: issuer, isLoading } = usePlatformInvoiceIssuer();
  const save = useSavePlatformInvoiceIssuer();
  const [saved, setSaved] = useState(false);
  const { register, control, handleSubmit, reset, getValues, setValue, formState } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: toForm(null),
  });
  const values = useWatch({ control }) as FormIn;
  const onBank = useBankAutofill(getValues, setValue, "bic", "bank_name");
  const errors = formState.errors;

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
        creditor_id: clean(v.creditor_id)?.replace(/\s+/g, "").toUpperCase() ?? null,
      });
      reset(v as FormIn);
      setSaved(true);
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;

  const filled = (...keys: (keyof FormIn)[]) => keys.every((k) => String(values[k] ?? "").trim() !== "");
  const hasTax = filled("tax_number") || filled("vat_id");
  const now = new Date();
  const example = `${(values.number_prefix || "CY").toUpperCase()}-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-BFCN`;

  return (
    <section className="space-y-4">
      <FormHeader icon={UserRound} title={L.issuerTitle} description={L.issuerHint} />
      <FormWithPreview preview={<IssuerPreview v={values} />}>
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <FormSections>
            <FormSection
              icon={Store}
              title={F.person}
              description={F.personHint}
              status={filled("name") ? "complete" : "required"}
            >
              <FormField id="issuer-name" label={L.issuerName} span={6} error={errors.name?.message}>
                <Input id="issuer-name" autoComplete="name" {...register("name")} />
              </FormField>
              <FormField id="issuer-business_name" label={L.issuerBusinessName} optional span={6}>
                <Input id="issuer-business_name" autoComplete="organization" {...register("business_name")} />
              </FormField>
            </FormSection>

            <FormSection
              icon={MapPin}
              title={F.address}
              description={F.addressHint}
              status={filled("street", "house_number", "postal_code", "city") ? "complete" : "required"}
            >
              <AddressFields register={register} control={control} variant="grid" />
            </FormSection>

            <FormSection icon={Phone} title={F.contact} description={F.contactHint}>
              <FormField id="issuer-email" label={L.issuerEmail} span={7}>
                <Input id="issuer-email" type="email" autoComplete="email" {...register("email")} />
              </FormField>
              <FormField id="issuer-phone" label={L.issuerPhone} span={5}>
                <Input id="issuer-phone" type="tel" autoComplete="tel" {...register("phone")} />
              </FormField>
              <FormField id="issuer-website" label={L.issuerWebsite} span={7}>
                <Input id="issuer-website" autoComplete="url" {...register("website")} />
              </FormField>
            </FormSection>

            <FormSection
              icon={Receipt}
              title={F.tax}
              description={F.taxHint}
              status={hasTax ? "complete" : "required"}
            >
              <FormToggleCard
                id="issuer-small_business"
                label={F.smallBusiness}
                description={values.small_business ? F.smallBusinessOn : F.smallBusinessOff}
                checked={!!values.small_business}
                {...register("small_business")}
              />
              <FormField id="issuer-tax_number" label={L.issuerTaxNumber} span={6}>
                <Input id="issuer-tax_number" className="tabular-nums" {...register("tax_number")} />
              </FormField>
              <FormField id="issuer-vat_id" label={F.vatId} optional span={6}>
                <Input id="issuer-vat_id" placeholder="DE123456789" className="uppercase" {...register("vat_id")} />
              </FormField>
              {!hasTax && <p className="col-span-2 -mt-1 text-sm text-warning sm:col-span-12">{F.taxMissing}</p>}
            </FormSection>

            <FormSection icon={Landmark} title={F.bank} description={F.bankHint}>
              <FormField id="issuer-account_holder" label={L.issuerAccountHolder} span={8}>
                <Input
                  id="issuer-account_holder"
                  placeholder={F.accountHolderPlaceholder}
                  {...register("account_holder")}
                />
              </FormField>
              <IbanField
                id="issuer-iban"
                label={M.iban}
                span={8}
                registration={register("iban")}
                error={errors.iban?.message}
                savedValue={issuer?.iban}
                autofillsBank
                onBank={onBank}
              />
              <FormField id="issuer-bic" label={M.bic} optional span={4}>
                <Input id="issuer-bic" className="font-mono uppercase" {...register("bic")} />
              </FormField>
              <FormField id="issuer-bank_name" label={M.bankName} span={8}>
                <Input id="issuer-bank_name" {...register("bank_name")} />
              </FormField>
              <FormField
                id="issuer-creditor_id"
                label={L.issuerCreditorId}
                optional
                span={8}
                error={errors.creditor_id?.message}
                hint={L.issuerCreditorIdHint}
              >
                <Input
                  id="issuer-creditor_id"
                  placeholder="DE98ZZZ09999999999"
                  className="font-mono uppercase"
                  {...register("creditor_id")}
                />
              </FormField>
            </FormSection>

            <FormSection icon={FileText} title={F.invoice} description={F.invoiceHint}>
              <FormField
                id="issuer-number_prefix"
                label={F.prefix}
                span={4}
                half
                error={errors.number_prefix?.message}
                hint={fillTemplate(L.issuerPrefixHint, { example })}
              >
                <Input
                  id="issuer-number_prefix"
                  maxLength={8}
                  className="font-mono uppercase"
                  {...register("number_prefix")}
                />
              </FormField>
              <FormField
                id="issuer-payment_days"
                label={F.paymentDays}
                span={4}
                half
                error={errors.payment_days?.message}
              >
                <div className="relative">
                  <Input
                    id="issuer-payment_days"
                    type="number"
                    min={0}
                    max={90}
                    className="pr-12 tabular-nums"
                    {...register("payment_days")}
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">
                    {F.days}
                  </span>
                </div>
              </FormField>
            </FormSection>

            <FormFooter
              dirty={formState.isDirty}
              message={
                save.isError ? (
                  <span className="text-destructive">{L.errors.generic}</span>
                ) : saved && !formState.isDirty ? (
                  <span className="flex items-center gap-2 font-medium text-success">
                    <CheckCircle2 className="size-4" />
                    {L.issuerSaved}
                  </span>
                ) : undefined
              }
            >
              {formState.isDirty && (
                <Button type="button" variant="outline" onClick={() => reset()}>
                  {t.forms.discard}
                </Button>
              )}
              <Button type="submit" disabled={formState.isSubmitting || save.isPending}>
                {t.common.save}
              </Button>
            </FormFooter>
          </FormSections>
        </form>
      </FormWithPreview>
    </section>
  );
}
