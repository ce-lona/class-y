"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileText,
  Landmark,
  MapPin,
  Pencil,
  Receipt,
  Scale,
  Trash2,
  Upload,
} from "lucide-react";
import { z } from "zod";
import { AddressFields } from "@/components/address-fields";
import { CompanyInvoicePreview } from "@/components/company-invoice-preview";
import { IbanField, useBankAutofill } from "@/components/forms/iban-field";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useBillingRules, useSaveBillingRules } from "@/hooks/useBillingRules";
import { useUnsavedChangesWarning } from "@/hooks/useUnsavedChangesWarning";
import {
  useCompany,
  useCompanyLogoBlob,
  useRemoveCompanyLogo,
  useUpdateCompanyAddress,
  useUpdateCompanyMasterData,
  useUploadCompanyLogo,
} from "@/hooks/useCompanies";
import { companyLegalName, type Company, type CompanyMasterData } from "@/lib/companies";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { CompanyLogoError, LOGO_ACCEPTED_TYPES } from "@/lib/companyLogo";
import { formatIban, isValidIban } from "@/lib/creditNotes";
import { maskIbanShort } from "@/lib/sepaMandates";
import { fillTemplate } from "@/lib/format";
import { addressFields } from "@/lib/validators";
import { t } from "@/i18n";

const M = t.companyMasterData;
const B = t.companyBento;
const L = t.companyLogo;
const P = t.billingBlocks.payer;

const compact = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, "").toUpperCase();

function normalizeCountry(country: string | null | undefined): "DE" | "AT" | "CH" {
  return country === "AT" || country === "CH" ? country : "DE";
}

function clean(v: string | null | undefined): string | null {
  const trimmed = (v ?? "").trim();
  return trimmed ? trimmed : null;
}

function buildMasterDataPayload(
  base: Company | undefined,
  patch: Partial<CompanyMasterData>,
): CompanyMasterData {
  return {
    legal_name: patch.legal_name !== undefined ? patch.legal_name : clean(base?.legal_name),
    legal_form: patch.legal_form !== undefined ? patch.legal_form : clean(base?.legal_form),
    registered_office:
      patch.registered_office !== undefined ? patch.registered_office : clean(base?.registered_office),
    register_court: patch.register_court !== undefined ? patch.register_court : clean(base?.register_court),
    register_number: patch.register_number !== undefined ? patch.register_number : clean(base?.register_number),
    managing_directors:
      patch.managing_directors !== undefined ? patch.managing_directors : clean(base?.managing_directors),
    vat_id: patch.vat_id !== undefined ? patch.vat_id : clean(base?.vat_id),
    tax_number: patch.tax_number !== undefined ? patch.tax_number : clean(base?.tax_number),
    invoice_email: patch.invoice_email !== undefined ? patch.invoice_email : clean(base?.invoice_email),
    phone: patch.phone !== undefined ? patch.phone : clean(base?.phone),
    iban: patch.iban !== undefined ? patch.iban : clean(base?.iban),
    bic: patch.bic !== undefined ? patch.bic : clean(base?.bic),
    bank_name: patch.bank_name !== undefined ? patch.bank_name : clean(base?.bank_name),
    studio_code: patch.studio_code !== undefined ? patch.studio_code : clean(base?.studio_code),
  };
}

const addressContactSchema = z.object({
  name: z.string().trim().min(1, t.companies.nameRequired),
  ...addressFields,
  invoice_email: z
    .string()
    .refine((v) => !v.trim() || z.string().email().safeParse(v.trim()).success, M.invoiceEmailInvalid),
  phone: z.string(),
});
type AddressContactForm = z.infer<typeof addressContactSchema>;

const legalSchema = z.object({
  legal_name: z.string(),
  legal_form: z.string(),
  registered_office: z.string(),
  register_court: z.string(),
  register_number: z.string(),
  managing_directors: z.string(),
  studio_code: z
    .string()
    .refine((v) => !v.trim() || /^[A-Z0-9]{2,10}$/.test(v.trim().toUpperCase()), M.studioCodeInvalid),
});
type LegalForm = z.infer<typeof legalSchema>;

const taxSchema = z.object({
  vat_id: z.string().refine((v) => !v.trim() || /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(compact(v)), M.vatIdInvalid),
  tax_number: z.string(),
});
type TaxForm = z.infer<typeof taxSchema>;

const bankSchema = z.object({
  iban: z.string().refine((v) => !v.trim() || isValidIban(v), M.ibanInvalid),
  bic: z
    .string()
    .refine((v) => !v.trim() || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(compact(v)), M.bicInvalid),
  bank_name: z.string(),
  same_payer: z.boolean(),
  payer_name: z.string(),
  payer_iban: z.string().refine((v) => !v.trim() || isValidIban(v), t.billingBlocks.errors.invalid_iban),
  payer_bic: z
    .string()
    .refine(
      (v) => !v.trim() || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(compact(v)),
      t.billingBlocks.errors.invalid_bic,
    ),
});
type BankForm = z.infer<typeof bankSchema>;

type ActiveTile = "address" | "legal" | "tax" | "bank" | null;

export function CompanyBentoSection({
  company,
  canEdit,
}: {
  company: ManagedCompany;
  canEdit: boolean;
}) {
  const isCompanyAdmin = company.role === "company_admin";
  const { data: fullCompany } = useCompany(company.id);
  const { data: rules } = useBillingRules(isCompanyAdmin ? company.id : undefined);
  const updateAddress = useUpdateCompanyAddress(company.id);
  const updateMaster = useUpdateCompanyMasterData(company.id);
  const saveRules = useSaveBillingRules(company.id);

  // Logo hooks
  const logoPath = fullCompany?.logo_path ?? null;
  const { data: logoBlob } = useCompanyLogoBlob(logoPath);
  const uploadLogo = useUploadCompanyLogo(company.id);
  const removeLogo = useRemoveCompanyLogo(company.id);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [logoNotice, setLogoNotice] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  const [editingTile, setEditingTile] = useState<ActiveTile>(null);
  const [savedTile, setSavedTile] = useState<ActiveTile>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const logoPreviewUrl = useMemo(
    () => (logoBlob ? URL.createObjectURL(logoBlob) : null),
    [logoBlob],
  );
  useEffect(() => {
    if (!logoPreviewUrl) return;
    return () => URL.revokeObjectURL(logoPreviewUrl);
  }, [logoPreviewUrl]);

  // Bei Sprung-Ankern (#company-address oder #payer-account) passende Kachel direkt öffnen.
  useEffect(() => {
    if (typeof window === "undefined") return;
    function syncHash() {
      const h = window.location.hash;
      if (h === "#company-address") setEditingTile("address");
      else if (h === "#payer-account") setEditingTile("bank");
    }
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  // --- Form 1: Address & Contact ---
  const addrForm = useForm<AddressContactForm>({
    resolver: zodResolver(addressContactSchema),
    defaultValues: {
      name: company.name,
      street: company.street ?? "",
      house_number: company.house_number ?? "",
      postal_code: company.postal_code ?? "",
      city: company.city ?? "",
      country: normalizeCountry(company.country),
      invoice_email: fullCompany?.invoice_email ?? "",
      phone: fullCompany?.phone ?? "",
    },
  });

  useEffect(() => {
    addrForm.reset({
      name: company.name,
      street: company.street ?? "",
      house_number: company.house_number ?? "",
      postal_code: company.postal_code ?? "",
      city: company.city ?? "",
      country: normalizeCountry(company.country),
      invoice_email: fullCompany?.invoice_email ?? "",
      phone: fullCompany?.phone ?? "",
    });
  }, [company, fullCompany?.invoice_email, fullCompany?.phone, addrForm]);

  async function onSaveAddress(values: AddressContactForm) {
    setSavedTile(null);
    await updateAddress.mutateAsync({
      name: values.name.trim(),
      street: clean(values.street),
      house_number: clean(values.house_number),
      postal_code: clean(values.postal_code),
      city: clean(values.city),
      country: values.country,
    });
    if (
      clean(values.invoice_email) !== clean(fullCompany?.invoice_email) ||
      clean(values.phone) !== clean(fullCompany?.phone)
    ) {
      await updateMaster.mutateAsync(
        buildMasterDataPayload(fullCompany, {
          invoice_email: clean(values.invoice_email),
          phone: clean(values.phone),
        }),
      );
    }
    setEditingTile(null);
    setSavedTile("address");
  }

  // --- Form 2: Legal & Register ---
  const legalForm = useForm<LegalForm>({
    resolver: zodResolver(legalSchema),
    defaultValues: {
      legal_name: "",
      legal_form: "",
      registered_office: "",
      register_court: "",
      register_number: "",
      managing_directors: "",
      studio_code: "",
    },
  });

  useEffect(() => {
    if (!fullCompany) return;
    legalForm.reset({
      legal_name: fullCompany.legal_name ?? "",
      legal_form: fullCompany.legal_form ?? "",
      registered_office: fullCompany.registered_office ?? "",
      register_court: fullCompany.register_court ?? "",
      register_number: fullCompany.register_number ?? "",
      managing_directors: fullCompany.managing_directors ?? "",
      studio_code: fullCompany.studio_code ?? "",
    });
  }, [fullCompany, legalForm]);

  async function onSaveLegal(values: LegalForm) {
    setSavedTile(null);
    await updateMaster.mutateAsync(
      buildMasterDataPayload(fullCompany, {
        legal_name: clean(values.legal_name),
        legal_form: clean(values.legal_form),
        registered_office: clean(values.registered_office),
        register_court: clean(values.register_court),
        register_number: clean(values.register_number),
        managing_directors: clean(values.managing_directors),
        studio_code: clean(values.studio_code)?.toUpperCase() ?? null,
      }),
    );
    setEditingTile(null);
    setSavedTile("legal");
  }

  // --- Form 3: Tax ---
  const taxForm = useForm<TaxForm>({
    resolver: zodResolver(taxSchema),
    defaultValues: { vat_id: "", tax_number: "" },
  });

  useEffect(() => {
    if (!fullCompany) return;
    taxForm.reset({
      vat_id: fullCompany.vat_id ?? "",
      tax_number: fullCompany.tax_number ?? "",
    });
  }, [fullCompany, taxForm]);

  async function onSaveTax(values: TaxForm) {
    setSavedTile(null);
    await updateMaster.mutateAsync(
      buildMasterDataPayload(fullCompany, {
        vat_id: clean(values.vat_id)?.toUpperCase() ?? null,
        tax_number: clean(values.tax_number),
      }),
    );
    setEditingTile(null);
    setSavedTile("tax");
  }

  // --- Form 4: Unified Bank & SEPA Transfer Account ---
  const bankForm = useForm<BankForm>({
    resolver: zodResolver(bankSchema),
    defaultValues: {
      iban: "",
      bic: "",
      bank_name: "",
      same_payer: true,
      payer_name: "",
      payer_iban: "",
      payer_bic: "",
    },
  });

  const onMainBank = useBankAutofill(bankForm.getValues, bankForm.setValue, "bic", "bank_name");
  const onPayerBank = useBankAutofill(bankForm.getValues, bankForm.setValue, "payer_bic");
  const samePayerWatched = useWatch({ control: bankForm.control, name: "same_payer" });

  const hasSeparatePayer = Boolean(
    fullCompany?.iban &&
      rules?.payer_iban &&
      compact(fullCompany.iban) !== compact(rules.payer_iban),
  );

  // Auftraggeberkonto (company_billing_rules.payer_*) ist das, was Überweisung/SEPA lesen. Ist die
  // Firmen-IBAN gesetzt, das Auftraggeberkonto aber nicht gespeichert, bleibt der Haken aus und die
  // Kachel weist darauf hin (Haken setzen + Speichern behebt es).
  const payerSaved = Boolean(rules?.payer_iban && rules?.payer_name);
  const payerMissing = isCompanyAdmin && !!rules && !!(fullCompany?.iban || rules.payer_iban) && !payerSaved;

  useEffect(() => {
    const primaryIban = fullCompany?.iban || rules?.payer_iban || "";
    const primaryBic = fullCompany?.bic || rules?.payer_bic || "";
    const separate = Boolean(
      fullCompany?.iban &&
        rules?.payer_iban &&
        compact(fullCompany.iban) !== compact(rules.payer_iban),
    );
    bankForm.reset({
      iban: formatIban(primaryIban),
      bic: primaryBic,
      bank_name: fullCompany?.bank_name ?? "",
      // Haken nur, wenn das Auftraggeberkonto gespeichert ist (oder noch gar keine IBAN da ist).
      same_payer: !separate && (Boolean(rules?.payer_iban && rules?.payer_name) || !fullCompany?.iban),
      payer_name: rules?.payer_name ?? fullCompany?.legal_name ?? company.name,
      payer_iban: separate ? formatIban(rules?.payer_iban) : "",
      payer_bic: separate ? (rules?.payer_bic ?? "") : "",
    });
  }, [fullCompany, rules, company.name, bankForm]);

  // Kachel im Bearbeiten-Modus mit Änderungen: beim Verlassen (Tab schließen, Link, Einstellungs-Tab, andere Kachel) nachfragen.
  const hasUnsavedChanges =
    (editingTile === "address" && addrForm.formState.isDirty) ||
    (editingTile === "legal" && legalForm.formState.isDirty) ||
    (editingTile === "tax" && taxForm.formState.isDirty) ||
    (editingTile === "bank" && bankForm.formState.isDirty);
  useUnsavedChangesWarning(hasUnsavedChanges, B.unsavedChanges);

  function openTile(next: Exclude<ActiveTile, null>) {
    if (hasUnsavedChanges) {
      if (!window.confirm(B.unsavedChanges)) return;
      if (editingTile === "address") addrForm.reset();
      else if (editingTile === "legal") legalForm.reset();
      else if (editingTile === "tax") taxForm.reset();
      else if (editingTile === "bank") bankForm.reset();
    }
    setSavedTile(null);
    setEditingTile(next);
  }

  async function onSaveBank(values: BankForm) {
    setSavedTile(null);
    await updateMaster.mutateAsync(
      buildMasterDataPayload(fullCompany, {
        iban: clean(values.iban),
        bic: clean(values.bic)?.toUpperCase() ?? null,
        bank_name: clean(values.bank_name),
      }),
    );
    if (isCompanyAdmin && rules) {
      const defaultHolder = clean(fullCompany?.legal_name) ?? company.name.trim();
      if (values.same_payer) {
        await saveRules.mutateAsync({
          current: rules,
          input: {
            payer_name: clean(values.iban) ? (clean(rules.payer_name) ?? defaultHolder) : null,
            payer_iban: clean(values.iban),
            payer_bic: clean(values.bic)?.toUpperCase() ?? null,
          },
        });
      } else {
        await saveRules.mutateAsync({
          current: rules,
          input: {
            payer_name: clean(values.payer_name) ?? defaultHolder,
            payer_iban: clean(values.payer_iban),
            payer_bic: clean(values.payer_bic)?.toUpperCase() ?? null,
          },
        });
      }
    }
    setEditingTile(null);
    setSavedTile("bank");
  }

  // --- Logo handlers ---
  async function handleLogoFile(file: File | undefined) {
    if (!file) return;
    setLogoError(null);
    setLogoNotice(null);
    try {
      await uploadLogo.mutateAsync({ file, previousPath: logoPath });
      setLogoNotice(L.saved);
    } catch (e) {
      setLogoError(e instanceof CompanyLogoError ? L.errors[e.code] : L.errors.generic);
    } finally {
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  }

  async function handleLogoRemove() {
    if (!logoPath) return;
    setLogoError(null);
    setLogoNotice(null);
    try {
      await removeLogo.mutateAsync(logoPath);
      setLogoNotice(L.removed);
    } catch {
      setLogoError(L.errors.generic);
    }
  }

  // --- Display summaries ---
  const streetLine = [company.street, company.house_number].filter(Boolean).join(" ");
  const cityLine = [company.postal_code, company.city].filter(Boolean).join(" ");
  const fullAddressLine = [streetLine, cityLine].filter(Boolean).join(", ");
  const effectiveIban = fullCompany?.iban || rules?.payer_iban || null;
  const effectiveBic = fullCompany?.bic || rules?.payer_bic || null;
  const missingCount =
    (!streetLine || !cityLine ? 1 : 0) +
    (!fullCompany?.vat_id && !fullCompany?.tax_number ? 1 : 0) +
    (!effectiveIban ? 1 : 0);

  const logoBusy = uploadLogo.isPending || removeLogo.isPending;

  return (
    <div className="space-y-3.5">
      {/* Top Identity Header with Integrated Logo & Document Preview Trigger */}
      <section
        id="company-logo"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          {canEdit && isCompanyAdmin && (
            <input
              ref={logoInputRef}
              type="file"
              accept={LOGO_ACCEPTED_TYPES.join(",")}
              className="hidden"
              onChange={(e) => handleLogoFile(e.target.files?.[0])}
            />
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canEdit || !isCompanyAdmin || logoBusy}
              onClick={() => logoInputRef.current?.click()}
              title={logoPath ? L.replace : L.upload}
              className="group relative flex h-14 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-input bg-white p-2 transition-colors enabled:cursor-pointer enabled:hover:border-primary"
            >
              {logoPath && logoPreviewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- Blob-URL aus privatem Bucket
                <img
                  src={logoPreviewUrl}
                  alt={L.previewAlt}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-500">
                  <Upload className="size-3.5" />
                  <span>{B.logoShort}</span>
                </span>
              )}
              {canEdit && isCompanyAdmin && (
                <span className="absolute inset-0 flex items-center justify-center bg-neutral-950/60 text-xs font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {logoPath ? B.edit : L.upload}
                </span>
              )}
            </button>

            {/* Aktionen direkt am Logo: Ersetzen oben, Entfernen unten, so hoch wie das Logo. */}
            {canEdit && isCompanyAdmin && logoPath && (
              <div className="flex h-14 flex-col justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={logoBusy}
                  onClick={() => logoInputRef.current?.click()}
                  aria-label={L.replace}
                  title={L.replace}
                  className="size-7 text-muted-foreground hover:text-foreground"
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={logoBusy}
                  onClick={handleLogoRemove}
                  aria-label={L.remove}
                  title={L.remove}
                  className="size-7 text-muted-foreground hover:bg-destructive-bg hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-heading text-lg font-extrabold">{company.name}</h2>
              {fullCompany?.studio_code && (
                <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs font-bold text-muted-foreground">
                  {fullCompany.studio_code}
                </span>
              )}
              {missingCount === 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-success-bg px-2.5 py-0.5 text-xs font-bold text-success">
                  <Check className="size-3.5" />
                  <span>{B.readyBadge}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-warning-bg px-2.5 py-0.5 text-xs font-bold text-warning">
                  <span>{fillTemplate(B.missingBadge, { count: missingCount })}</span>
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">
              {[fullAddressLine || t.forms.preview.companyAddressMissing, B.logoSubtitleHint].join(" · ")}
            </p>
            {logoNotice && (
              <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-success">
                <CheckCircle2 className="size-3.5" />
                <span>{logoNotice}</span>
              </p>
            )}
            {logoError && <p className="mt-1 text-xs text-destructive">{logoError}</p>}
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setPreviewOpen(true)}
          className="gap-1.5"
        >
          <FileText className="size-3.5" />
          <span>{B.previewButton}</span>
        </Button>
      </section>

      {/* 2x2 Bento Grid */}
      <div className="grid items-start gap-3.5 md:grid-cols-2">
        {/* Tile 1: Address & Contact */}
        <section
          id="company-address"
          className="scroll-mt-6 flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
                <MapPin className="size-4" />
              </span>
              <div>
                <h3 className="text-base font-bold leading-tight">{B.addressTitle}</h3>
                <p className="text-sm text-muted-foreground">{B.addressSubtitle}</p>
              </div>
            </div>
            {canEdit && editingTile !== "address" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openTile("address")}
                className="h-8 gap-1 px-3 text-sm"
              >
                <Pencil className="size-3" />
                <span>{B.edit}</span>
              </Button>
            )}
          </div>

          {editingTile === "address" ? (
            <form
              onSubmit={addrForm.handleSubmit(onSaveAddress)}
              noValidate
              className="space-y-3 border-t border-border pt-3"
            >
              <div className="space-y-1">
                <Label htmlFor="company-name">{t.creditNotes.companyNameLabel}</Label>
                <Input id="company-name" autoComplete="organization" {...addrForm.register("name")} />
                {addrForm.formState.errors.name && (
                  <p className="text-xs text-destructive">{addrForm.formState.errors.name.message}</p>
                )}
              </div>

              <div className="grid grid-cols-12 gap-3">
                <AddressFields register={addrForm.register} control={addrForm.control} variant="grid" />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="cmd-invoice_email">{M.invoiceEmail}</Label>
                  <Input
                    id="cmd-invoice_email"
                    type="email"
                    autoComplete="email"
                    {...addrForm.register("invoice_email")}
                  />
                  {addrForm.formState.errors.invoice_email ? (
                    <p className="text-xs text-destructive">
                      {addrForm.formState.errors.invoice_email.message}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">{M.invoiceEmailHint}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cmd-phone">{M.phone}</Label>
                  <Input id="cmd-phone" type="tel" autoComplete="tel" {...addrForm.register("phone")} />
                </div>
              </div>

              {(updateAddress.isError || updateMaster.isError) && (
                <p className="text-xs text-destructive">{t.creditNotes.errors.generic}</p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    addrForm.reset();
                    setEditingTile(null);
                  }}
                >
                  {t.common.cancel}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={addrForm.formState.isSubmitting || updateAddress.isPending || updateMaster.isPending}
                >
                  {t.common.save}
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-2 border-t border-border pt-3 text-sm">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                <div>
                  <dt className="text-xs text-muted-foreground">{B.addressLabel}</dt>
                  <dd className="mt-0.5 font-semibold">{fullAddressLine || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{B.countryLabel}</dt>
                  <dd className="mt-0.5 font-semibold">
                    {t.countries[normalizeCountry(company.country)]}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{M.invoiceEmail}</dt>
                  <dd className="mt-0.5 truncate font-semibold">{fullCompany?.invoice_email || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{M.phone}</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">{fullCompany?.phone || "—"}</dd>
                </div>
              </dl>
              {savedTile === "address" && (
                <p className="flex items-center gap-1.5 font-medium text-success">
                  <CheckCircle2 className="size-3.5" />
                  <span>{t.creditNotes.companyAddressSaved}</span>
                </p>
              )}
            </div>
          )}
        </section>

        {/* Tile 2: Legal & Register */}
        <section
          id="company-master-data"
          className="scroll-mt-6 flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
                <Scale className="size-4" />
              </span>
              <div>
                <h3 className="text-base font-bold leading-tight">{B.legalTitle}</h3>
                <p className="text-sm text-muted-foreground">{B.legalSubtitle}</p>
              </div>
            </div>
            {canEdit && editingTile !== "legal" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openTile("legal")}
                className="h-8 gap-1 px-3 text-sm"
              >
                <Pencil className="size-3" />
                <span>{B.edit}</span>
              </Button>
            )}
          </div>

          {editingTile === "legal" ? (
            <form
              onSubmit={legalForm.handleSubmit(onSaveLegal)}
              noValidate
              className="space-y-3 border-t border-border pt-3"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="cmd-legal_name">{M.legalName}</Label>
                  <Input
                    id="cmd-legal_name"
                    placeholder={M.legalNamePlaceholder}
                    {...legalForm.register("legal_name")}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cmd-legal_form">{M.legalForm}</Label>
                  <Input
                    id="cmd-legal_form"
                    placeholder={M.legalFormPlaceholder}
                    {...legalForm.register("legal_form")}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="cmd-registered_office">{M.registeredOffice}</Label>
                  <Input
                    id="cmd-registered_office"
                    placeholder={M.registeredOfficePlaceholder}
                    {...legalForm.register("registered_office")}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cmd-register_court">{M.registerCourt}</Label>
                  <Input
                    id="cmd-register_court"
                    placeholder={M.registerCourtPlaceholder}
                    {...legalForm.register("register_court")}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cmd-register_number">{M.registerNumber}</Label>
                  <Input
                    id="cmd-register_number"
                    placeholder={M.registerNumberPlaceholder}
                    {...legalForm.register("register_number")}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="cmd-managing_directors">{M.managingDirectors}</Label>
                  <Input
                    id="cmd-managing_directors"
                    placeholder={M.managingDirectorsPlaceholder}
                    {...legalForm.register("managing_directors")}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cmd-studio_code">{M.studioCode}</Label>
                  <Input
                    id="cmd-studio_code"
                    maxLength={10}
                    className="font-mono uppercase"
                    {...legalForm.register("studio_code")}
                  />
                  {legalForm.formState.errors.studio_code && (
                    <p className="text-xs text-destructive">
                      {legalForm.formState.errors.studio_code.message}
                    </p>
                  )}
                </div>
              </div>

              {updateMaster.isError && <p className="text-xs text-destructive">{M.saveError}</p>}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    legalForm.reset();
                    setEditingTile(null);
                  }}
                >
                  {t.common.cancel}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={legalForm.formState.isSubmitting || updateMaster.isPending}
                >
                  {t.common.save}
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-2 border-t border-border pt-3 text-sm">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                <div>
                  <dt className="text-xs text-muted-foreground">{M.legalName}</dt>
                  <dd className="mt-0.5 font-semibold">
                    {fullCompany?.legal_name || fullCompany?.legal_form
                      ? companyLegalName({ name: company.name, legal_name: fullCompany?.legal_name, legal_form: fullCompany?.legal_form })
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{B.registerLabel}</dt>
                  <dd className="mt-0.5 font-semibold">
                    {[fullCompany?.register_court, fullCompany?.register_number].filter(Boolean).join(" · ") || "—"}
                  </dd>
                  {fullCompany?.registered_office && (
                    <dd className="mt-0.5 text-xs text-muted-foreground">
                      {M.registeredOffice}: {fullCompany.registered_office}
                    </dd>
                  )}
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{M.managingDirectors}</dt>
                  <dd className="mt-0.5 font-semibold">{fullCompany?.managing_directors || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{M.studioCode}</dt>
                  <dd className="mt-0.5 font-mono font-bold">{fullCompany?.studio_code || "—"}</dd>
                </div>
              </dl>
              {savedTile === "legal" && (
                <p className="flex items-center gap-1.5 font-medium text-success">
                  <CheckCircle2 className="size-3.5" />
                  <span>{M.saved}</span>
                </p>
              )}
            </div>
          )}
        </section>

        {/* Tile 3: Tax Details */}
        <section className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
                <Receipt className="size-4" />
              </span>
              <div>
                <h3 className="text-base font-bold leading-tight">{B.taxTitle}</h3>
                <p className="text-sm text-muted-foreground">{B.taxSubtitle}</p>
              </div>
            </div>
            {canEdit && editingTile !== "tax" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openTile("tax")}
                className="h-8 gap-1 px-3 text-sm"
              >
                <Pencil className="size-3" />
                <span>{B.edit}</span>
              </Button>
            )}
          </div>

          {editingTile === "tax" ? (
            <form
              onSubmit={taxForm.handleSubmit(onSaveTax)}
              noValidate
              className="space-y-3 border-t border-border pt-3"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="cmd-vat_id">{M.vatId}</Label>
                  <Input
                    id="cmd-vat_id"
                    placeholder={M.vatIdPlaceholder}
                    className="font-mono uppercase"
                    {...taxForm.register("vat_id")}
                  />
                  {taxForm.formState.errors.vat_id && (
                    <p className="text-xs text-destructive">{taxForm.formState.errors.vat_id.message}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cmd-tax_number">{M.taxNumber}</Label>
                  <Input id="cmd-tax_number" className="tabular-nums" {...taxForm.register("tax_number")} />
                </div>
              </div>

              {updateMaster.isError && <p className="text-xs text-destructive">{M.saveError}</p>}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    taxForm.reset();
                    setEditingTile(null);
                  }}
                >
                  {t.common.cancel}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={taxForm.formState.isSubmitting || updateMaster.isPending}
                >
                  {t.common.save}
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-2 border-t border-border pt-3 text-sm">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                <div>
                  <dt className="text-xs text-muted-foreground">{M.vatId}</dt>
                  <dd className="mt-0.5 font-mono font-semibold">
                    {fullCompany?.vat_id ||
                      (!fullCompany?.tax_number ? (
                        <span className="rounded bg-warning-bg px-1.5 py-0.5 font-sans font-semibold text-warning">
                          {B.missingValue}
                        </span>
                      ) : (
                        "—"
                      ))}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{M.taxNumber}</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">
                    {fullCompany?.tax_number ||
                      (!fullCompany?.vat_id ? (
                        <span className="rounded bg-warning-bg px-1.5 py-0.5 font-semibold text-warning">
                          {B.missingValue}
                        </span>
                      ) : (
                        "—"
                      ))}
                  </dd>
                </div>
              </dl>
              {savedTile === "tax" && (
                <p className="flex items-center gap-1.5 font-medium text-success">
                  <CheckCircle2 className="size-3.5" />
                  <span>{M.saved}</span>
                </p>
              )}
            </div>
          )}
        </section>

        {/* Tile 4: Unified Bank & SEPA Transfer Account */}
        <section
          id="payer-account"
          className="scroll-mt-6 flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
                <Landmark className="size-4" />
              </span>
              <div>
                <h3 className="text-base font-bold leading-tight">{B.bankTitle}</h3>
                <p className="text-sm text-muted-foreground">{B.bankSubtitle}</p>
              </div>
            </div>
            {canEdit && editingTile !== "bank" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openTile("bank")}
                className="h-8 gap-1 px-3 text-sm"
              >
                <Pencil className="size-3" />
                <span>{B.edit}</span>
              </Button>
            )}
          </div>

          {editingTile === "bank" ? (
            <form
              onSubmit={bankForm.handleSubmit(onSaveBank)}
              noValidate
              className="space-y-3 border-t border-border pt-3"
            >
              <div className="grid grid-cols-12 gap-3">
                <IbanField
                  id="cmd-iban"
                  label={M.iban}
                  span={12}
                  registration={bankForm.register("iban")}
                  error={bankForm.formState.errors.iban?.message}
                  savedValue={effectiveIban}
                  autofillsBank
                  onBank={onMainBank}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="cmd-bank_name">{M.bankName}</Label>
                  <Input id="cmd-bank_name" {...bankForm.register("bank_name")} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cmd-bic">{M.bic}</Label>
                  <Input id="cmd-bic" className="font-mono uppercase" {...bankForm.register("bic")} />
                  {bankForm.formState.errors.bic && (
                    <p className="text-xs text-destructive">{bankForm.formState.errors.bic.message}</p>
                  )}
                </div>
              </div>

              {isCompanyAdmin && (
                <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs font-semibold">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    {...bankForm.register("same_payer")}
                  />
                  <span>{B.samePayerCheckbox}</span>
                </label>
              )}

              {payerMissing && !samePayerWatched && (
                <p className="flex items-start gap-1.5 text-xs text-warning" data-testid="payer-not-saved">
                  <AlertTriangle className="mt-px size-3.5 shrink-0" />
                  <span>{B.payerNotSaved}</span>
                </p>
              )}

              {isCompanyAdmin && !samePayerWatched && (
                <div className="space-y-2.5 rounded-lg bg-muted p-3">
                  <p className="text-xs font-bold">{B.separatePayerHeading}</p>
                  <div className="space-y-1">
                    <Label htmlFor="payer_name">{P.nameLabel}</Label>
                    <Input id="payer_name" maxLength={70} {...bankForm.register("payer_name")} />
                  </div>
                  <div className="grid grid-cols-12 gap-3">
                    <IbanField
                      id="payer_iban"
                      label={P.ibanLabel}
                      span={8}
                      registration={bankForm.register("payer_iban")}
                      error={bankForm.formState.errors.payer_iban?.message}
                      savedValue={rules?.payer_iban}
                      autofillsBank
                      onBank={onPayerBank}
                    />
                    <div className="col-span-12 space-y-1 sm:col-span-4">
                      <Label htmlFor="payer_bic">{P.bicLabel}</Label>
                      <Input id="payer_bic" className="font-mono uppercase" {...bankForm.register("payer_bic")} />
                      {bankForm.formState.errors.payer_bic && (
                        <p className="text-xs text-destructive">
                          {bankForm.formState.errors.payer_bic.message}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {(updateMaster.isError || saveRules.isError) && (
                <p className="text-xs text-destructive">{M.saveError}</p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    bankForm.reset();
                    setEditingTile(null);
                  }}
                >
                  {t.common.cancel}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    bankForm.formState.isSubmitting || updateMaster.isPending || saveRules.isPending
                  }
                >
                  {t.common.save}
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-2 border-t border-border pt-3 text-sm">
              {effectiveIban ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold">{formatIban(effectiveIban)}</span>
                    {(fullCompany?.bank_name || effectiveBic) && (
                      <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                        {[fullCompany?.bank_name, effectiveBic].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </div>
                  {payerMissing ? (
                    <div className="flex items-start gap-1.5 text-warning" data-testid="payer-not-saved">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      <span className="font-semibold">{B.payerNotSaved}</span>
                    </div>
                  ) : isCompanyAdmin && (
                    <div className="flex items-center gap-1.5 text-success">
                      <Check className="size-3.5 shrink-0" />
                      <span className="font-semibold">
                        {hasSeparatePayer
                          ? fillTemplate(B.separatePayerSummary, {
                              iban: maskIbanShort(rules?.payer_iban ?? ""),
                            })
                          : B.samePayerSummary}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <span className="inline-block rounded bg-warning-bg px-2 py-0.5 font-semibold text-warning">
                  {B.bankMissing}
                </span>
              )}
              {savedTile === "bank" && (
                <p className="flex items-center gap-1.5 font-medium text-success">
                  <CheckCircle2 className="size-3.5" />
                  <span>{t.billingBlocks.saved}</span>
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Document Preview Drawer */}
      <Drawer open={previewOpen} onClose={() => setPreviewOpen(false)} title={B.previewTitle}>
        <CompanyInvoicePreview
          company={company}
          values={{
            legal_name: fullCompany?.legal_name ?? undefined,
            vat_id: fullCompany?.vat_id ?? undefined,
            studio_code: fullCompany?.studio_code ?? undefined,
            invoice_email: fullCompany?.invoice_email ?? undefined,
          }}
        />
      </Drawer>
    </div>
  );
}
