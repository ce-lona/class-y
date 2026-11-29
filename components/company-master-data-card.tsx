"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Landmark } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCompany, useUpdateCompanyMasterData } from "@/hooks/useCompanies";
import { isValidIban } from "@/lib/creditNotes";
import type { Company, CompanyMasterData } from "@/lib/companies";
import { t } from "@/i18n/de";

const M = t.companyMasterData;

const compact = (v: string) => v.replace(/\s+/g, "").toUpperCase();

const schema = z.object({
  legal_name: z.string(),
  legal_form: z.string(),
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
  return Object.fromEntries(keys.map((k) => [k, (company?.[k] as string | null | undefined) ?? ""])) as FormValues;
}

function Field({
  id,
  label,
  error,
  hint,
  className,
  ...props
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  className?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={className ? `space-y-1.5 ${className}` : "space-y-1.5"}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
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
  const { register, handleSubmit, reset, formState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toForm(undefined),
  });
  const errors = formState.errors;

  useEffect(() => {
    if (company) reset(toForm(company));
  }, [company, reset]);

  async function onSubmit(values: FormValues) {
    setSaved(false);
    const clean = (v: string) => (v.trim() ? v.trim() : null);
    const input = Object.fromEntries(keys.map((k) => [k, clean(values[k])])) as unknown as CompanyMasterData;
    try {
      await update.mutateAsync(input);
      setSaved(true);
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;

  const f = (k: keyof FormValues) => ({ id: `cmd-${k}`, ...register(k), error: errors[k]?.message });

  return (
    <section id="company-master-data" className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="mb-4 flex items-start gap-3.5">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <Landmark className="size-4" />
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold">{M.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {variant === "platform" ? M.hintPlatform : M.hint}
          </p>
        </div>
      </div>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        <fieldset disabled={!canEdit} className="space-y-5">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">{M.sectionLegal}</h3>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field {...f("legal_name")} label={M.legalName} placeholder={M.legalNamePlaceholder} className="sm:col-span-2" />
              <Field {...f("legal_form")} label={M.legalForm} placeholder={M.legalFormPlaceholder} />
              <Field {...f("register_court")} label={M.registerCourt} placeholder={M.registerCourtPlaceholder} className="sm:col-span-2" />
              <Field {...f("register_number")} label={M.registerNumber} placeholder={M.registerNumberPlaceholder} />
              <Field
                {...f("managing_directors")}
                label={M.managingDirectors}
                placeholder={M.managingDirectorsPlaceholder}
                className="sm:col-span-2"
              />
              <Field {...f("studio_code")} label={M.studioCode} hint={M.studioCodeHint} maxLength={10} />
            </div>
          </div>

          <div className="space-y-3 border-t border-border pt-5">
            <h3 className="text-sm font-semibold">{M.sectionTax}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field {...f("vat_id")} label={M.vatId} placeholder={M.vatIdPlaceholder} />
              <Field {...f("tax_number")} label={M.taxNumber} />
            </div>
          </div>

          <div className="space-y-3 border-t border-border pt-5">
            <h3 className="text-sm font-semibold">{M.sectionContact}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field {...f("invoice_email")} label={M.invoiceEmail} type="email" autoComplete="email" />
              <Field {...f("phone")} label={M.phone} type="tel" autoComplete="tel" />
            </div>
          </div>

          <div className="space-y-3 border-t border-border pt-5">
            <h3 className="text-sm font-semibold">{M.sectionBank}</h3>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field {...f("iban")} label={M.iban} className="sm:col-span-2" />
              <Field {...f("bic")} label={M.bic} />
              <Field {...f("bank_name")} label={M.bankName} className="sm:col-span-3" />
            </div>
          </div>
        </fieldset>

        {saved && (
          <p className="flex items-center gap-2 text-sm font-medium text-success">
            <CheckCircle2 className="size-4" />
            {M.saved}
          </p>
        )}
        {update.isError && <p className="text-sm text-destructive">{M.saveError}</p>}
        {canEdit && (
          <div className="flex justify-end">
            <Button type="submit" disabled={formState.isSubmitting || update.isPending}>
              {t.common.save}
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}
