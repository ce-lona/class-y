"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AddressFields } from "@/components/address-fields";
import { IbanField } from "@/components/forms/iban-field";
import { useActingProfile } from "@/hooks/useProfile";
import {
  useAcceptContractWithMasterData,
  useAcceptCreditNoteConsent,
  useMyBillingDetails,
} from "@/hooks/useCreditNotes";
import { CREDIT_NOTE_CONSENT_VERSION, REVIEW_DAYS_DEFAULT } from "@/constants/billing";
import { creditNoteConsentText, creditNoteErrorCode, formatIban } from "@/lib/creditNotes";
import type { MyContract } from "@/lib/contracts";
import {
  contractMasterDataSchema,
  type ContractMasterDataFormInput,
} from "@/lib/validators";
import { fillTemplate as fill } from "@/lib/format";
import { t } from "@/i18n";

/** Kasten „Zustimmung zum Gutschriftverfahren“ (Fassung 2) mit Checkbox, Regeln und Fassungs-Hinweis. */
function ConsentBox({
  intro,
  points,
  checkbox,
  error,
}: {
  intro: string;
  points: string[];
  checkbox: React.ReactNode;
  error?: string;
}) {
  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3" data-testid="credit-note-consent-box">
      <label className="flex items-start gap-3 text-sm">
        {checkbox}
        <span>{intro}</span>
      </label>
      <ul className="ml-7 list-disc space-y-1 pl-4 text-sm text-foreground/85">
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <p className="ml-7 text-xs text-muted-foreground">
        {fill(t.creditNotes.consentVersionNote, { version: CREDIT_NOTE_CONSENT_VERSION })}
      </p>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/**
 * Vertragsannahme mit Pflicht-Stammdaten (und bei Freiberufler:innen Zustimmung zum
 * Gutschriftverfahren). Dient auch zum Ergänzen fehlender Daten bei aktiven Verträgen.
 * `reconsent`: „Neue Regeln zur Gutschrift“ – sind die Stammdaten vollständig, genügt die
 * Zustimmung in der neuen Fassung; sonst das ganze Formular.
 */
export function ContractAcceptanceDrawer({
  contract,
  onClose,
  reconsent = false,
}: {
  contract: MyContract | null;
  onClose: () => void;
  reconsent?: boolean;
}) {
  const { data: profile } = useActingProfile();
  const { data: details } = useMyBillingDetails();
  const accept = useAcceptContractWithMasterData();
  const acceptConsent = useAcceptCreditNoteConsent();
  const isFreelancer = contract?.employment_type === "freelancer";
  const isCompletion = contract?.status === "active";
  const consentOnly = reconsent && isFreelancer && (contract?.master_data_gaps?.length ?? 0) === 0;
  const hasCurrentConsent =
    !!contract?.credit_note_consent_at && (contract.credit_note_consent_version ?? 1) >= CREDIT_NOTE_CONSENT_VERSION;
  // Bestehende Zustimmung (auch Fassung 1) bleibt beim Ergänzen der Stammdaten gültig: kein Kasten,
  // kein neuer Wortlaut (Entscheidung jd 07.12.2026, Fassung 2 nur für neue Vereinbarungen).
  const keepConsent = hasCurrentConsent || (isCompletion && !!contract?.credit_note_consent_at);
  const [consentOnlyChecked, setConsentOnlyChecked] = useState(false);
  // Häkchen „Neu zustimmen“ zurücksetzen, sobald eine andere Vereinbarung geöffnet wird.
  const [consentOnlyFor, setConsentOnlyFor] = useState(contract?.id);
  if (consentOnlyFor !== contract?.id) {
    setConsentOnlyFor(contract?.id);
    setConsentOnlyChecked(false);
  }
  const company = contract?.company_name ?? "";
  const consent = creditNoteConsentText(company, contract?.review_days ?? REVIEW_DAYS_DEFAULT);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ContractMasterDataFormInput>({
    resolver: zodResolver(contractMasterDataSchema(isFreelancer)),
    defaultValues: {
      full_name: "",
      street: "",
      house_number: "",
      postal_code: "",
      city: "",
      country: "DE",
      iban: "",
      tax_number: "",
      vat_id: "",
      // § 19 UStG ist der Standard (die meisten sind Kleinunternehmer:innen).
      kleinunternehmer: true,
      consent: false,
    },
  });

  useEffect(() => {
    if (!contract) return;
    accept.reset();
    reset({
      full_name: profile?.full_name ?? "",
      street: profile?.street ?? "",
      house_number: profile?.house_number ?? "",
      postal_code: profile?.postal_code ?? "",
      city: profile?.city ?? "",
      country: profile?.country ?? "DE",
      iban: formatIban(details?.iban),
      tax_number: details?.tax_number ?? "",
      vat_id: details?.vat_id ?? "",
      kleinunternehmer: profile?.kleinunternehmer ?? true,
      consent: keepConsent,
    });
    acceptConsent.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract?.id, profile, details, reset]);

  async function onSubmit(values: ContractMasterDataFormInput) {
    if (!contract) return;
    try {
      await accept.mutateAsync({
        contractId: contract.id,
        fullName: values.full_name,
        street: values.street,
        houseNumber: values.house_number,
        postalCode: values.postal_code,
        city: values.city,
        iban: values.iban,
        taxNumber: values.tax_number || null,
        vatId: values.vat_id || null,
        kleinunternehmer: isFreelancer ? values.kleinunternehmer : false,
        consent: isFreelancer ? values.consent : false,
        // Schon zugestimmt: Wortlaut nicht neu speichern.
        consentText: isFreelancer && values.consent && !keepConsent ? consent.text : null,
      });
      onClose();
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  async function onConsentOnly(e: React.FormEvent) {
    e.preventDefault();
    if (!contract || !consentOnlyChecked) return;
    try {
      await acceptConsent.mutateAsync({ contractId: contract.id, consentText: consent.text });
      onClose();
    } catch {
      // Fehler wird unten angezeigt.
    }
  }

  const failed = consentOnly ? acceptConsent : accept;
  const errorKey = failed.isError
    ? (creditNoteErrorCode(failed.error) as keyof typeof t.creditNotes.errors)
    : null;

  if (consentOnly) {
    return (
      <Drawer
        open={!!contract}
        onClose={onClose}
        title={t.creditNotes.reconsentTitle}
        description={fill(t.creditNotes.reconsentHint, { company })}
      >
        <form onSubmit={onConsentOnly} className="space-y-5" noValidate data-testid="credit-note-reconsent">
          <ConsentBox
            intro={consent.intro}
            points={consent.points}
            checkbox={
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={consentOnlyChecked}
                onChange={(ev) => setConsentOnlyChecked(ev.target.checked)}
                data-testid="credit-note-consent"
              />
            }
          />
          {errorKey && <p className="text-sm text-destructive">{t.creditNotes.errors[errorKey] ?? t.creditNotes.errors.generic}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={!consentOnlyChecked || acceptConsent.isPending}>
              {t.creditNotes.reconsentSubmit}
            </Button>
          </div>
        </form>
      </Drawer>
    );
  }

  return (
    <Drawer
      open={!!contract}
      onClose={onClose}
      title={isCompletion ? t.creditNotes.completeTitle : t.creditNotes.acceptTitle}
      description={fill(isCompletion ? t.creditNotes.completeHint : t.creditNotes.acceptHint, {
        company,
      })}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        {contract && contract.employment_type == null && (
          <p className="rounded-lg bg-warning-bg px-3 py-2.5 text-sm text-warning" data-testid="accept-unresolved-hint">
            {t.employmentType.acceptUnresolvedHint}
          </p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="full_name">{t.profile.fullName}</Label>
          <Input id="full_name" autoComplete="name" {...register("full_name")} />
          {errors.full_name && (
            <p className="text-sm text-destructive">{errors.full_name.message}</p>
          )}
        </div>

        <div className="space-y-4">
          <AddressFields register={register} control={control} />
          {errors.street && <p className="text-sm text-destructive">{errors.street.message}</p>}
        </div>

        <IbanField
          id="iban"
          label={t.creditNotes.ibanLabel}
          registration={register("iban")}
          error={errors.iban?.message}
          savedValue={details?.iban}
        />

        {isFreelancer && (
          <>
            {/* items-end: Eingabefelder bleiben bündig, auch wenn ein Label umbricht (z. B. Englisch). */}
            <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="tax_number">{t.creditNotes.taxNumberLabel}</Label>
                <Input id="tax_number" autoComplete="off" {...register("tax_number")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vat_id">{t.creditNotes.vatIdLabel}</Label>
                <Input id="vat_id" autoComplete="off" {...register("vat_id")} />
              </div>
            </div>
            {errors.tax_number ? (
              <p className="-mt-3 text-sm text-destructive">{errors.tax_number.message}</p>
            ) : (
              <p className="-mt-3 text-sm text-muted-foreground">{t.creditNotes.taxOrVatHint}</p>
            )}

            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                {...register("kleinunternehmer")}
              />
              <span>{t.creditNotes.kleinunternehmerConfirm}</span>
            </label>

            {!keepConsent && (
              <ConsentBox
                intro={consent.intro}
                points={consent.points}
                error={errors.consent?.message}
                checkbox={
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-primary"
                    {...register("consent")}
                    data-testid="credit-note-consent"
                  />
                }
              />
            )}
          </>
        )}

        {errorKey && (
          <p className="text-sm text-destructive">{t.creditNotes.errors[errorKey] ?? t.creditNotes.errors.generic}</p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" disabled={isSubmitting || accept.isPending}>
            {isCompletion ? t.creditNotes.completeSubmit : t.creditNotes.acceptSubmit}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
