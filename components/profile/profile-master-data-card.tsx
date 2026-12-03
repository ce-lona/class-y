"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, CheckCircle2, Pencil, Trash2, User, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  ConfirmIconButton,
  GroupHeading,
  IconButton,
  Row,
  SectionHeading,
  Value,
} from "@/components/profile/profile-parts";
import { ChoicePills } from "@/components/choice-pills";
import { useActingProfile, useUpdateMyProfile } from "@/hooks/useProfile";
import { useViewedPerson } from "@/hooks/useViewAs";
import { useMyBillingDetails, useSaveMyBillingDetails } from "@/hooks/useCreditNotes";
import { formatIbanInput } from "@/lib/bankCodes";
import { creditNoteErrorCode, formatIban } from "@/lib/creditNotes";
import type { Profile, ProfileCountry } from "@/lib/profiles";
import { billingDetailsSchema, countryOptions, profileSchema } from "@/lib/validators";
import type { MyBillingDetails } from "@/lib/creditNotes";
import { fillTemplate } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import { t } from "@/i18n";
import type { z } from "zod";

const schema = profileSchema.merge(billingDetailsSchema);
type FormInput = z.infer<typeof schema>;

function normalizeCountry(country: string | null | undefined): ProfileCountry {
  return country === "AT" || country === "CH" ? country : "DE";
}

function toForm(profile: Profile | undefined, details: MyBillingDetails | undefined): FormInput {
  return {
    full_name: profile?.full_name ?? "",
    phone: profile?.phone ?? "",
    street: profile?.street ?? "",
    house_number: profile?.house_number ?? "",
    postal_code: profile?.postal_code ?? "",
    city: profile?.city ?? "",
    country: normalizeCountry(profile?.country),
    kleinunternehmer: profile?.kleinunternehmer ?? true,
    iban: formatIban(details?.iban),
    tax_number: details?.tax_number ?? "",
    vat_id: details?.vat_id ?? "",
    company_name: details?.company_name ?? "",
  };
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" ");

/**
 * Profil › Stammdaten: Kontakt, Anschrift und (mit Vertrag) Abrechnung in einer Card mit Zeilen.
 * Ein Stift bearbeitet alles auf einmal; die Werte werden an derselben Stelle zu Eingabefeldern.
 */
export function ProfileMasterDataCard({
  userEmail,
  showBilling,
  part = "all",
  bare = false,
}: {
  userEmail: string | undefined;
  showBilling: boolean;
  /** Nur Kontakt und Anschrift bzw. nur Abrechnung (Handy: je ein Sheet). */
  part?: "all" | "contact" | "billing";
  /** Im Sheet: ohne Abschnittsüberschrift-Icon-Zeile oben. */
  bare?: boolean;
}) {
  const P = t.profileCards;
  const viewed = useViewedPerson();
  const { data: profile, isLoading, isError } = useActingProfile();
  const { data: details } = useMyBillingDetails();
  const updateProfile = useUpdateMyProfile();
  const saveBilling = useSaveMyBillingDetails();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Angeforderte, noch nicht (von beiden Seiten) bestätigte neue Login-Adresse.
  const pendingEmail = useAuthStore((state) => state.session?.user.new_email);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormInput>({ resolver: zodResolver(schema), defaultValues: toForm(undefined, undefined) });

  useEffect(() => {
    if (!editing) reset(toForm(profile, details));
  }, [profile, details, editing, reset]);

  function startEditing() {
    reset(toForm(profile, details));
    setSaved(false);
    setError(null);
    setEditing(true);
  }

  async function onSubmit(values: FormInput) {
    setError(null);
    try {
      await updateProfile.mutateAsync({
        full_name: values.full_name,
        phone: values.phone || null,
        street: values.street || null,
        house_number: values.house_number || null,
        postal_code: values.postal_code || null,
        city: values.city || null,
        country: values.country,
        kleinunternehmer: values.kleinunternehmer,
      });
    } catch (e) {
      console.error(e);
      setError(t.profile.saveError);
      return;
    }
    if (showBilling) {
      try {
        await saveBilling.mutateAsync({
          iban: values.iban || null,
          tax_number: values.tax_number || null,
          vat_id: values.vat_id || null,
          company_name: values.company_name || null,
        });
      } catch (e) {
        const key = creditNoteErrorCode(e) as keyof typeof t.creditNotes.errors;
        setError(t.creditNotes.errors[key] ?? P.billingSaveError);
        return;
      }
    }
    setEditing(false);
    setSaved(true);
  }

  const showContact = part !== "billing";
  const showTax = part !== "contact";
  // USt-IdNr. nur bei Regelbesteuerung (im Bearbeiten nach aktueller Wahl).
  const regular = editing ? !watch("kleinunternehmer") : !profile?.kleinunternehmer;
  const busy = isSubmitting || updateProfile.isPending || saveBilling.isPending;
  const ibanReg = register("iban");
  const inputClass = "h-8";

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="min-w-0">
      <SectionHeading icon={User} title={part === "billing" ? P.billingGroup : P.masterTitle} hideTitle={bare}>
        <span className="flex-1" />
        {saved && !editing && (
          <span className="flex items-center gap-1 text-xs font-medium text-success">
            <CheckCircle2 className="size-3.5" />
            {t.profile.saved}
          </span>
        )}
        {!isLoading && !isError && (
          <span className="flex gap-0.5">
            {editing ? (
              <>
                <IconButton label={t.common.cancel} onClick={() => setEditing(false)} disabled={busy}>
                  <X className="size-4" />
                </IconButton>
                <IconButton label={t.common.save} tone="primary" type="submit" disabled={busy}>
                  <Check className="size-4" />
                </IconButton>
              </>
            ) : (
              <IconButton label={P.edit} onClick={startEditing}>
                <Pencil className="size-3.5" />
              </IconButton>
            )}
          </span>
        )}
      </SectionHeading>

      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {isLoading ? (
          <p className="p-4 text-sm text-muted-foreground">{t.common.loading}</p>
        ) : isError ? (
          <p className="p-4 text-sm text-destructive">{t.common.error}</p>
        ) : (
          <>
            {showContact && (
            <>
            <div className="pb-1.5">
              <GroupHeading title={t.profile.contactGroup} />
              <Row label={P.rowName} error={editing ? errors.full_name?.message : undefined}>
                {editing ? (
                  <Input
                    className={inputClass}
                    aria-label={t.profile.fullName}
                    autoComplete="name"
                    aria-invalid={!!errors.full_name || undefined}
                    {...register("full_name")}
                  />
                ) : profile?.full_name ? (
                  <Value>{profile.full_name}</Value>
                ) : (
                  <Value muted>{t.profile.emptyName}</Value>
                )}
              </Row>
              <Row label={P.rowPhone}>
                {editing ? (
                  <Input
                    className={inputClass}
                    type="tel"
                    aria-label={t.profile.phone}
                    autoComplete="tel"
                    {...register("phone")}
                  />
                ) : (
                  <Value muted={!profile?.phone}>{profile?.phone || "–"}</Value>
                )}
              </Row>
              <Row label={P.rowEmail}>
                <Value muted title={P.emailHint}>
                  {userEmail ?? "–"}
                </Value>
              </Row>
              {!viewed && !editing && (
                <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-x-2 px-4 pb-2">
                  <div className="col-start-2 space-y-1 pl-3">
                    {pendingEmail && (
                      <p className="break-words text-xs text-warning" data-testid="profile-email-pending">
                        {fillTemplate(P.emailPending, { email: pendingEmail })}
                      </p>
                    )}
                    <Link
                      href="/change-email"
                      data-testid="profile-change-email"
                      className="text-sm font-semibold text-primary hover:underline"
                    >
                      {P.changeEmail}
                    </Link>
                  </div>
                </div>
              )}
              {!viewed && !editing && (
                <Row label={P.rowPassword}>
                  <Link
                    href="/reset-password"
                    data-testid="profile-change-password"
                    className="text-sm font-semibold text-primary hover:underline"
                  >
                    {P.changePassword}
                  </Link>
                </Row>
              )}
            </div>

            <div className="pb-1.5">
              <GroupHeading title={t.profile.addressGroup} />
              <Row label={P.rowStreet}>
                {editing ? (
                  <>
                    <Input
                      className={inputClass}
                      aria-label={t.companies.street}
                      autoComplete="address-line1"
                      {...register("street")}
                    />
                    <Input
                      className={`${inputClass} w-16 shrink-0`}
                      aria-label={t.companies.houseNumber}
                      {...register("house_number")}
                    />
                  </>
                ) : (
                  <Value muted={!profile?.street}>{join(profile?.street, profile?.house_number) || "–"}</Value>
                )}
              </Row>
              <Row label={P.rowCity}>
                {editing ? (
                  <>
                    <Input
                      className={`${inputClass} w-20 shrink-0`}
                      aria-label={t.companies.postalCode}
                      autoComplete="postal-code"
                      {...register("postal_code")}
                    />
                    <Input
                      className={inputClass}
                      aria-label={t.companies.city}
                      autoComplete="address-level2"
                      {...register("city")}
                    />
                  </>
                ) : (
                  <Value muted={!profile?.city}>{join(profile?.postal_code, profile?.city) || "–"}</Value>
                )}
              </Row>
              <Row label={P.rowCountry}>
                {editing ? (
                  <Controller
                    control={control}
                    name="country"
                    render={({ field }) => (
                      <ChoicePills
                        label={t.companies.country}
                        value={field.value}
                        onChange={field.onChange}
                        className="py-1"
                        options={countryOptions.map((option) => ({ value: option.value, label: t.countries[option.value] }))}
                      />
                    )}
                  />
                ) : (
                  <Value>{t.countries[normalizeCountry(profile?.country)]}</Value>
                )}
              </Row>
            </div>

            </>
            )}

            {showTax && (
            <div className="pb-1.5">
              <GroupHeading title={showBilling ? P.billingGroup : t.profile.taxGroup} hint={showBilling ? P.billingHint : undefined}>
                {editing && showBilling && (
                  <ConfirmIconButton
                    label={P.clearBilling}
                    question={P.clearBillingAsk}
                    yes={P.yes}
                    tone="danger"
                    onConfirm={() => {
                      const opts = { shouldDirty: true } as const;
                      setValue("iban", "", opts);
                      setValue("tax_number", "", opts);
                      setValue("vat_id", "", opts);
                      setValue("company_name", "", opts);
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </ConfirmIconButton>
                )}
              </GroupHeading>
              <Row label={P.rowTax}>
                {editing ? (
                  <Controller
                    control={control}
                    name="kleinunternehmer"
                    render={({ field }) => (
                      // Zwei benannte Zustände: Pills statt Schalter, damit man sieht, was gilt.
                      <ChoicePills
                        label={t.profile.kleinunternehmer}
                        value={field.value ? "ku" : "regular"}
                        onChange={(v) => field.onChange(v === "ku")}
                        className="py-1"
                        options={[
                          { value: "ku", label: P.kleinunternehmer },
                          { value: "regular", label: P.regularTax },
                        ]}
                      />
                    )}
                  />
                ) : (
                  <Value>{profile?.kleinunternehmer ? P.kleinunternehmer : P.regularTax}</Value>
                )}
              </Row>
              {showBilling && (
                <>
                  <Row label={P.rowCompanyName} error={editing ? errors.company_name?.message : undefined}>
                    {editing ? (
                      <Input
                        className={inputClass}
                        aria-label={P.rowCompanyName}
                        placeholder={P.companyNamePlaceholder}
                        title={P.companyNameHint}
                        autoComplete="organization"
                        maxLength={200}
                        {...register("company_name")}
                      />
                    ) : (
                      <Value muted={!details?.company_name}>{details?.company_name || "–"}</Value>
                    )}
                  </Row>
                  <Row label={P.rowIban} error={editing ? errors.iban?.message : undefined}>
                    {editing ? (
                      <Input
                        className={`${inputClass} tracking-wide tabular-nums`}
                        aria-label={t.creditNotes.ibanLabel}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={42}
                        aria-invalid={!!errors.iban || undefined}
                        {...ibanReg}
                        onChange={(e) => {
                          e.target.value = formatIbanInput(e.target.value);
                          void ibanReg.onChange(e);
                        }}
                      />
                    ) : (
                      <Value muted={!details?.iban}>{formatIban(details?.iban) || "–"}</Value>
                    )}
                  </Row>
                  <Row label={P.rowTaxNumber}>
                    {editing ? (
                      <Input
                        className={inputClass}
                        aria-label={t.creditNotes.taxNumberLabel}
                        autoComplete="off"
                        {...register("tax_number")}
                      />
                    ) : (
                      <Value muted={!details?.tax_number}>{details?.tax_number || "–"}</Value>
                    )}
                  </Row>
                  {regular && (
                  <Row label={P.rowVatId}>
                    {editing ? (
                      <Input
                        className={inputClass}
                        aria-label={t.creditNotes.vatIdLabel}
                        placeholder={P.vatIdPlaceholder}
                        autoComplete="off"
                        {...register("vat_id")}
                      />
                    ) : (
                      <Value muted={!details?.vat_id}>{details?.vat_id || "–"}</Value>
                    )}
                  </Row>
                  )}
                </>
              )}
            </div>
            )}
          </>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </form>
  );
}
