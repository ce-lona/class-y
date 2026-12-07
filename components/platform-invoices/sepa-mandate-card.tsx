"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Landmark } from "lucide-react";
import { z } from "zod";
import { FormField } from "@/components/forms/form-section";
import { IbanField, useBankAutofill } from "@/components/forms/iban-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popconfirm } from "@/components/ui/popconfirm";
import {
  useActiveSepaMandate,
  useGrantSepaMandate,
  useRevokeSepaMandate,
  useSepaCreditor,
} from "@/hooks/useSepaMandates";
import { isValidIban, normalizeIban } from "@/lib/creditNotes";
import { fillTemplate as fill, formatDateDE } from "@/lib/format";
import { platformInvoiceErrorCode } from "@/lib/platformInvoices";
import { maskIbanShort, type SepaCreditor } from "@/lib/sepaMandates";
import { t } from "@/i18n";

const S = t.platformInvoices.sepa;
const M = t.companyMasterData;

const schema = z.object({
  account_holder: z.string().trim().min(1, S.holderRequired).max(70),
  iban: z.string().refine((v) => isValidIban(v), M.ibanInvalid),
  bic: z
    .string()
    .refine((v) => !v.trim() || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.replace(/\s+/g, "").toUpperCase()), M.bicInvalid),
  consent: z.boolean(),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

export function sepaConsentText(creditor: SepaCreditor): string {
  return fill(S.consentText, {
    creditor: creditor.name,
    creditorId: creditor.creditor_id,
    days: creditor.payment_days,
  });
}

function errorText(error: unknown): string {
  const code = platformInvoiceErrorCode(error) as keyof typeof S.errors;
  return S.errors[code] ?? S.errors.generic;
}

/**
 * class-y-Rechnungen › Zahlung per Lastschrift. Company-Admins erteilen oder widerrufen das
 * SEPA-Mandat, die Buchhaltung sieht nur den Stand. Erscheint erst, wenn die Betreiberin
 * eine Gläubiger-ID hinterlegt hat.
 */
export function SepaMandateCard({ companyId, companyName, canEdit }: { companyId: string; companyName: string; canEdit: boolean }) {
  const { data: creditor } = useSepaCreditor(companyId);
  const { data: mandate, isLoading } = useActiveSepaMandate(companyId);
  const revoke = useRevokeSepaMandate();
  const [replacing, setReplacing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!creditor || isLoading) return null;

  const showForm = canEdit && (!mandate || replacing);

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6" data-testid="sepa-mandate-card">
      <div className="flex items-start gap-3.5">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900/40">
          <Landmark className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 font-heading text-lg font-bold">
            {S.title}
            {mandate && (
              <Badge variant="secondary" className="gap-1">
                <CheckCircle2 className="size-3.5" />
                {fill(S.active, { date: formatDateDE(mandate.signed_at.slice(0, 10)) })}
              </Badge>
            )}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{canEdit ? S.hint : S.hintReadOnly}</p>
        </div>
      </div>

      {message && (
        <p className="flex items-center gap-2 text-sm font-medium text-success">
          <CheckCircle2 className="size-4" />
          {message}
        </p>
      )}

      {mandate ? (
        <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">{S.accountHolder}</dt>
          <dd className="m-0 font-semibold">{mandate.account_holder}</dd>
          <dt className="text-muted-foreground">{S.iban}</dt>
          <dd className="m-0 font-semibold tabular-nums">{maskIbanShort(mandate.iban)}</dd>
          <dt className="text-muted-foreground">{S.reference}</dt>
          <dd className="m-0 font-mono font-semibold" data-testid="sepa-mandate-reference">
            {mandate.reference}
          </dd>
          <dt className="text-muted-foreground">{S.creditorId}</dt>
          <dd className="m-0 font-mono">{mandate.creditor_id}</dd>
          <dd className="col-span-2 m-0 text-xs text-muted-foreground">
            {fill(S.signedBy, {
              name: mandate.signer_name ?? "–",
              date: formatDateDE(mandate.signed_at.slice(0, 10)),
            })}
          </dd>
        </dl>
      ) : (
        !showForm && <p className="text-sm text-muted-foreground">{S.inactive}</p>
      )}

      {canEdit && mandate && !replacing && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => { setMessage(null); setReplacing(true); }}>
            {S.replace}
          </Button>
          <Popconfirm
            trigger={
              <Button variant="destructive" size="sm" disabled={revoke.isPending} data-testid="sepa-revoke">
                {S.revoke}
              </Button>
            }
            title={fill(S.revokeTitle, { reference: mandate.reference })}
            hint={S.revokeHint}
            actionLabel={S.revoke}
            testId="sepa-revoke-popconfirm"
            onConfirm={async () => {
              setMessage(null);
              try {
                await revoke.mutateAsync(companyId);
                setMessage(S.revoked);
              } catch {
                // Fehler unten
              }
            }}
          />
          {revoke.isError && <p className="w-full text-sm text-destructive">{errorText(revoke.error)}</p>}
        </div>
      )}

      {showForm && (
        <MandateForm
          companyId={companyId}
          companyName={companyName}
          creditor={creditor}
          replacing={!!mandate}
          onCancel={() => setReplacing(false)}
          onDone={() => {
            setReplacing(false);
            setMessage(S.activated);
          }}
        />
      )}
    </section>
  );
}

function MandateForm({
  companyId,
  companyName,
  creditor,
  replacing,
  onCancel,
  onDone,
}: {
  companyId: string;
  companyName: string;
  creditor: SepaCreditor;
  replacing: boolean;
  onCancel: () => void;
  onDone: () => void;
}) {
  const grant = useGrantSepaMandate();
  const { register, control, handleSubmit, getValues, setValue, formState } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: { account_holder: companyName, iban: "", bic: "", consent: false },
  });
  const values = useWatch({ control }) as FormIn;
  const onBank = useBankAutofill(getValues, setValue, "bic");
  const consentText = sepaConsentText(creditor);

  const blockedReason = !String(values.account_holder ?? "").trim()
    ? S.disabledHolder
    : !isValidIban(String(values.iban ?? ""))
      ? S.disabledIban
      : !values.consent
        ? S.disabledConsent
        : null;

  async function onSubmit(v: FormOut) {
    if (!v.consent) return;
    try {
      await grant.mutateAsync({
        companyId,
        accountHolder: v.account_holder.trim(),
        iban: normalizeIban(v.iban),
        bic: v.bic.trim() ? v.bic.replace(/\s+/g, "").toUpperCase() : null,
        consentText,
      });
      onDone();
    } catch {
      // Fehler unten
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-12">
        <FormField id="sepa-holder" label={S.accountHolder} span={12} error={formState.errors.account_holder?.message}>
          <Input id="sepa-holder" autoComplete="off" {...register("account_holder")} />
        </FormField>
        <IbanField
          id="sepa-iban"
          label={S.iban}
          span={8}
          registration={register("iban")}
          error={formState.errors.iban?.message}
          autofillsBank
          onBank={onBank}
        />
        <FormField id="sepa-bic" label={S.bic} optional span={4} error={formState.errors.bic?.message}>
          <Input id="sepa-bic" className="font-mono uppercase" {...register("bic")} />
        </FormField>
      </div>

      <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-4 text-sm">
        <p className="font-semibold">{S.mandateTitle}</p>
        <p className="text-xs text-muted-foreground">
          {creditor.name}
          {creditor.street ? `, ${creditor.street} ${creditor.house_number ?? ""}`.trimEnd() : ""}
          {creditor.city ? `, ${creditor.postal_code ?? ""} ${creditor.city}` : ""}
        </p>
        <p className="whitespace-pre-line">{consentText}</p>
        <label className="flex items-start gap-3 pt-1">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" {...register("consent")} data-testid="sepa-consent" />
          <span>{S.consentLabel}</span>
        </label>
      </div>

      {replacing && <p className="text-xs text-muted-foreground">{S.replaceHint}</p>}
      {grant.isError && <p className="text-sm text-destructive">{errorText(grant.error)}</p>}

      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={!!blockedReason || grant.isPending}
          disabledReason={blockedReason}
          data-testid="sepa-activate"
        >
          {S.activate}
        </Button>
        {replacing && (
          <Button type="button" variant="outline" onClick={onCancel}>
            {S.cancelReplace}
          </Button>
        )}
      </div>
    </form>
  );
}
