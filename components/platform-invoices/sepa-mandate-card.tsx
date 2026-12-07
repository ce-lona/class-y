"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, CheckCircle2, Landmark } from "lucide-react";
import { z } from "zod";
import { BillingBlock, Tag } from "@/components/billing/billing-ui";
import { FormField } from "@/components/forms/form-section";
import { IbanField, useBankAutofill } from "@/components/forms/iban-field";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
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
 * class-y-Rechnungen › Lastschrift: kompakte Karte in der schmalen dritten Spalte von Abrechnung ›
 * Nutzungsgebühren. Company-Admins richten das SEPA-Mandat im Seitenpanel ein (oder wechseln das Konto)
 * und widerrufen es hier, die Buchhaltung sieht nur den Stand. Erscheint erst, wenn die Betreiberin
 * eine Gläubiger-ID hinterlegt hat.
 */
export function SepaMandateCard({ companyId, companyName, canEdit }: { companyId: string; companyName: string; canEdit: boolean }) {
  const { data: creditor } = useSepaCreditor(companyId);
  const { data: mandate, isLoading } = useActiveSepaMandate(companyId);
  const revoke = useRevokeSepaMandate();
  const [panelOpen, setPanelOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!creditor || isLoading) return null;

  const signedOn = mandate ? formatDateDE(mandate.signed_at.slice(0, 10)) : "";

  function openPanel() {
    setMessage(null);
    setPanelOpen(true);
  }

  return (
    <BillingBlock
      icon={<Landmark />}
      title={S.cardTitle}
      hint={
        mandate ? (
          <Tag tone="ok">
            <CheckCircle2 className="size-3" />
            {fill(S.active, { date: signedOn })}
          </Tag>
        ) : (
          <Tag tone="muted">{S.notActive}</Tag>
        )
      }
      testId="sepa-mandate-card"
    >
      <div className="space-y-3 px-4 py-3.5 text-sm">
        {message && (
          <p className="flex items-start gap-2 font-medium text-success">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            {message}
          </p>
        )}

        {mandate ? (
          <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">{S.account}</dt>
              <dd className="m-0 min-w-0 font-semibold">
                <span className="block break-words">{mandate.account_holder}</span>
                <span className="block font-normal tabular-nums">{maskIbanShort(mandate.iban)}</span>
              </dd>
              <dt className="text-muted-foreground">{S.referenceShort}</dt>
              <dd className="m-0 min-w-0 font-mono text-[13px] font-semibold break-all" data-testid="sepa-mandate-reference">
                {mandate.reference}
              </dd>
            </dl>
            <p className="text-xs text-muted-foreground">
              {fill(S.signedBy, { name: mandate.signer_name ?? "–", date: signedOn })}
              <span className="block">
                {S.creditorId} <span className="font-mono">{mandate.creditor_id}</span>
              </span>
            </p>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={openPanel} data-testid="sepa-replace">
                  {S.replaceShort}
                </Button>
                <Popconfirm
                  trigger={
                    <Button variant="destructive" size="sm" disabled={revoke.isPending} data-testid="sepa-revoke">
                      {S.revokeShort}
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
              </div>
            )}
            {revoke.isError && <p className="text-destructive">{errorText(revoke.error)}</p>}
          </>
        ) : canEdit ? (
          <>
            <p>{S.inactiveLead}</p>
            <ul className="space-y-0.5 text-[13px] text-muted-foreground">
              {S.benefits.map((benefit) => (
                <li key={benefit} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
                  {benefit}
                </li>
              ))}
            </ul>
            <Button className="w-full" onClick={openPanel} data-testid="sepa-setup">
              {S.setup}
            </Button>
          </>
        ) : (
          <>
            <p>{S.inactiveLead}</p>
            <p className="text-xs text-muted-foreground">{S.hintReadOnly}</p>
          </>
        )}
      </div>

      {canEdit && (
        <Drawer
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          title={mandate ? S.panelTitleReplace : S.panelTitle}
          description={S.hint}
          className="max-w-xl"
        >
          <MandateForm
            companyId={companyId}
            companyName={mandate?.account_holder ?? companyName}
            creditor={creditor}
            replacing={!!mandate}
            onCancel={() => setPanelOpen(false)}
            onDone={() => {
              setPanelOpen(false);
              setMessage(S.activated);
            }}
          />
        </Drawer>
      )}
    </BillingBlock>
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
          {" · "}
          {S.creditorId} <span className="font-mono">{creditor.creditor_id}</span>
        </p>
        <p>{S.consentSummary}</p>
        <details className="group">
          <summary className="cursor-pointer text-[13px] font-semibold text-primary select-none hover:underline">
            {S.showFullText}
          </summary>
          <p className="mt-2 text-[13px] whitespace-pre-line text-muted-foreground" data-testid="sepa-full-text">
            {consentText}
          </p>
        </details>
        <label className="flex items-start gap-3 border-t border-border pt-3">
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
        <Button type="button" variant="outline" onClick={onCancel}>
          {S.cancelReplace}
        </Button>
      </div>
    </form>
  );
}
