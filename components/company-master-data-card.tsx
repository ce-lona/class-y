"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, CheckCircle2, Landmark, Mail, Receipt } from "lucide-react";
import { z } from "zod";
import { CompanyInvoicePreview } from "@/components/company-invoice-preview";
import {
  FormField,
  FormFooter,
  FormHeader,
  FormSection,
  FormSections,
  FormWithPreview,
  type FieldSpan,
} from "@/components/forms/form-section";
import { IbanField, useBankAutofill } from "@/components/forms/iban-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompany, useUpdateCompanyMasterData } from "@/hooks/useCompanies";
import { formatIban, isValidIban } from "@/lib/creditNotes";
import type { Company, CompanyMasterData } from "@/lib/companies";
import { t } from "@/i18n";

const M = t.companyMasterData;
const F = t.forms.company;

const compact = (v: string) => v.replace(/\s+/g, "").toUpperCase();

const schema = z.object({
  legal_name: z.string(),
  legal_form: z.string(),
  registered_office: z.string(),
  register_court: z.string(),
  register_number: z.string(),
  managing_directors: z.string(),
  vat_id: z.string().refine((v) => !v.trim() || /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(compact(v)), M.vatIdInvalid),
  tax_number: z.string(),
  invoice_email: z
    .string()
    .refine((v) => !v.trim() || z.string().email().safeParse(v.trim()).success, M.invoiceEmailInvalid),
  phone: z.string(),
  iban: z.string().refine((v) => !v.trim() || isValidIban(v), M.ibanInvalid),
  bic: z
    .string()
    .refine((v) => !v.trim() || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(compact(v)), M.bicInvalid),
  bank_name: z.string(),
  studio_code: z.string().refine((v) => !v.trim() || /^[A-Z0-9]{2,10}$/.test(v.trim().toUpperCase()), M.studioCodeInvalid),
});
type FormValues = z.infer<typeof schema>;
const keys = Object.keys(schema.shape) as (keyof FormValues)[];

function toForm(company: Company | undefined): FormValues {
  const v = Object.fromEntries(keys.map((k) => [k, (company?.[k] as string | null | undefined) ?? ""])) as FormValues;
  return { ...v, iban: formatIban(v.iban) };
}

/**
 * Firmenstammdaten (Firmierung, Register, Steuer, Kontakt, Bank, Kürzel).
 * Bearbeiten dürfen Company-Admins und Plattform-Admins; die Datenbank prüft das per RLS.
 */
export function CompanyMasterDataCard({
  companyId,
  canEdit,
  variant = "company",
}: {
  companyId: string;
  canEdit: boolean;
  variant?: "company" | "platform";
}) {
  const { data: company, isLoading } = useCompany(companyId);
  const update = useUpdateCompanyMasterData(companyId);
  const [saved, setSaved] = useState(false);
  const { register, control, handleSubmit, reset, getValues, setValue, formState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toForm(undefined),
  });
  const errors = formState.errors;
  const values = useWatch({ control }) as FormValues;
  const onBank = useBankAutofill(getValues, setValue, "bic", "bank_name");

  useEffect(() => {
    if (company) reset(toForm(company));
  }, [company, reset]);

  async function onSubmit(values: FormValues) {
    setSaved(false);
    const clean = (v: string) => (v.trim() ? v.trim() : null);
    const input = Object.fromEntries(keys.map((k) => [k, clean(values[k])])) as unknown as CompanyMasterData;
    try {
      await update.mutateAsync(input);
      reset(values);
      setSaved(true);
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;

  const field = (
    k: keyof FormValues,
    label: string,
    span: FieldSpan,
    props: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string; optional?: boolean } = {},
  ) => {
    const { hint, optional, ...inputProps } = props;
    return (
      <FormField id={`cmd-${k}`} label={label} span={span} hint={hint} optional={optional} error={errors[k]?.message}>
        <Input id={`cmd-${k}`} {...inputProps} {...register(k)} />
      </FormField>
    );
  };

  return (
    <section id="company-master-data" className="space-y-4">
      <FormHeader
        icon={Landmark}
        title={M.title}
        description={variant === "platform" ? M.hintPlatform : M.hint}
      />
      <FormWithPreview
        preview={company && variant === "company" ? <CompanyInvoicePreview company={company} values={values} /> : undefined}
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <fieldset disabled={!canEdit} className="min-w-0">
            <FormSections>
              <FormSection icon={Building2} title={M.sectionLegal} description={F.legalHint}>
                {field("legal_name", M.legalName, 8, { placeholder: M.legalNamePlaceholder })}
                {field("legal_form", M.legalForm, 4, { placeholder: M.legalFormPlaceholder })}
                {field("registered_office", M.registeredOffice, 4, { placeholder: M.registeredOfficePlaceholder })}
                {field("register_court", M.registerCourt, 4, { placeholder: M.registerCourtPlaceholder })}
                {field("register_number", M.registerNumber, 4, { placeholder: M.registerNumberPlaceholder })}
                {field("managing_directors", M.managingDirectors, 12, { placeholder: M.managingDirectorsPlaceholder })}
                {field("studio_code", M.studioCode, 4, {
                  hint: M.studioCodeHint,
                  maxLength: 10,
                  className: "font-mono uppercase",
                })}
              </FormSection>

              <FormSection icon={Receipt} title={M.sectionTax} description={F.taxHint}>
                {field("vat_id", M.vatId, 6, { placeholder: M.vatIdPlaceholder, className: "uppercase" })}
                {field("tax_number", M.taxNumber, 6, { className: "tabular-nums" })}
              </FormSection>

              <FormSection icon={Mail} title={M.sectionContact} description={F.contactHint}>
                {field("invoice_email", M.invoiceEmail, 7, { type: "email", autoComplete: "email" })}
                {field("phone", M.phone, 5, { type: "tel", autoComplete: "tel" })}
              </FormSection>

              <FormSection icon={Landmark} title={M.sectionBank} description={variant === "platform" ? F.bankHintPlatform : F.bankHint}>
                <IbanField
                  id="cmd-iban"
                  label={M.iban}
                  span={8}
                  registration={register("iban")}
                  error={errors.iban?.message}
                  savedValue={company?.iban}
                  autofillsBank
                  onBank={onBank}
                />
                {field("bic", M.bic, 4, { className: "font-mono uppercase" })}
                {field("bank_name", M.bankName, 8)}
              </FormSection>

              {canEdit && (
                <FormFooter
                  dirty={formState.isDirty}
                  message={
                    update.isError ? (
                      <span className="text-destructive">{M.saveError}</span>
                    ) : saved && !formState.isDirty ? (
                      <span className="flex items-center gap-2 font-medium text-success">
                        <CheckCircle2 className="size-4" />
                        {M.saved}
                      </span>
                    ) : undefined
                  }
                >
                  {formState.isDirty && (
                    <Button type="button" variant="outline" onClick={() => reset()}>
                      {t.forms.discard}
                    </Button>
                  )}
                  <Button type="submit" disabled={formState.isSubmitting || update.isPending}>
                    {t.common.save}
                  </Button>
                </FormFooter>
              )}
            </FormSections>
          </fieldset>
        </form>
      </FormWithPreview>
    </section>
  );
}
