"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CreditNoteBreakdown, documentBreakdownLines } from "@/components/credit-note-breakdown";
import {
  useBillingRules,
  useContractBillingOptions,
  useSetContractBillingOptions,
} from "@/hooks/useBillingRules";
import { useBillingPreview } from "@/hooks/useCreditNotes";
import { billingBlocksErrorCode, type ContractBillingOptions, type CreditNoteForm } from "@/lib/billingRules";
import { formatMonth, getDefaultBillingMonth } from "@/lib/billingExport";
import type { CompanyContract } from "@/lib/contracts";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const T = t.billingBlocks;

/**
 * Team › Person › Abrechnung (nur Company-Admins): Personalnummer, „je Kurs + Provision“ und
 * die Gutschrift-Form (Kursliste oder eine Summenzeile) für Freiberufler:innen.
 */
export function ContractBillingOptionsSection({
  companyId,
  contract,
  trainerId,
}: {
  companyId: string;
  contract: CompanyContract;
  trainerId: string;
}) {
  const { data: options } = useContractBillingOptions(companyId);
  const current = options?.find((o) => o.contract_id === contract.id);
  if (!current) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  return (
    <OptionsForm
      key={current.contract_id}
      companyId={companyId}
      contract={contract}
      trainerId={trainerId}
      current={current}
    />
  );
}

function OptionsForm({
  companyId,
  contract,
  trainerId,
  current,
}: {
  companyId: string;
  contract: CompanyContract;
  trainerId: string;
  current: ContractBillingOptions;
}) {
  const { data: rules } = useBillingRules(companyId);
  const set = useSetContractBillingOptions(companyId);
  const isFreelancer = contract.employment_type === "freelancer";
  const month = getDefaultBillingMonth();
  const preview = useBillingPreview({ companyId, month, enabled: isFreelancer });
  const previewRow = preview.data?.find(
    (r) => r.trainer_id === trainerId && r.kind === "credit_note" && r.purpose === "courses",
  );

  const [personnel, setPersonnel] = useState(current.personnel_number ?? "");
  const [supplier, setSupplier] = useState(current.supplier_number ?? "");
  const [provision, setProvision] = useState(current.provision_enabled);
  const [form, setForm] = useState<CreditNoteForm>(current.credit_note_form);
  const [label, setLabel] = useState<string>(current.credit_note_label ?? T.contract.defaultSummaryLabel);
  const [saved, setSaved] = useState(false);

  async function onSave() {
    setSaved(false);
    try {
      await set.mutateAsync({
        contractId: contract.id,
        personnelNumber: personnel.trim() || null,
        supplierNumber: supplier.trim() || null,
        provisionEnabled: provision,
        creditNoteForm: form,
        creditNoteLabel: form === "summary" ? label.trim() : null,
      });
      setSaved(true);
    } catch {
      // Fehler unten
    }
  }

  const errorKey = set.isError ? (billingBlocksErrorCode(set.error) as keyof typeof T.errors) : null;

  return (
    <div className="space-y-3" data-testid="contract-billing-options">
      <div className="space-y-1">
        <Label htmlFor="personnel-number">{T.contract.personnelLabel}</Label>
        <Input
          id="personnel-number"
          maxLength={30}
          value={personnel}
          onChange={(e) => {
            setSaved(false);
            setPersonnel(e.target.value);
          }}
        />
        <p className="text-xs text-muted-foreground">{T.contract.personnelHint}</p>
      </div>

      {isFreelancer && (
        <div className="space-y-1">
          <Label htmlFor="supplier-number">{T.contract.supplierLabel}</Label>
          <Input
            id="supplier-number"
            maxLength={30}
            value={supplier}
            onChange={(e) => {
              setSaved(false);
              setSupplier(e.target.value);
            }}
          />
          <p className="text-xs text-muted-foreground">{T.contract.supplierHint}</p>
        </div>
      )}

      <label htmlFor="provision-enabled" className="flex cursor-pointer items-start gap-2.5">
        <input
          id="provision-enabled"
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={provision}
          onChange={(e) => {
            setSaved(false);
            setProvision(e.target.checked);
          }}
        />
        <span>
          <span className="block text-sm font-semibold">{T.contract.provisionLabel}</span>
          <span className="block text-[13px] text-muted-foreground">
            {rules && !rules.provision_enabled ? T.contract.provisionCompanyOff : T.contract.provisionHint}
          </span>
        </span>
      </label>

      {isFreelancer && (
        <div className="space-y-2 pt-1">
          <p className="text-sm font-semibold">{T.contract.formTitle}</p>
          <div role="radiogroup" className="inline-flex rounded-lg border border-border bg-background p-1">
            {(["list", "summary"] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={form === f}
                onClick={() => {
                  setSaved(false);
                  setForm(f);
                }}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-semibold",
                  form === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f === "list" ? T.contract.formList : T.contract.formSummary}
              </button>
            ))}
          </div>
          {form === "summary" ? (
            <div className="space-y-1">
              <Label htmlFor="credit-note-label">{T.contract.formLabel}</Label>
              <Input
                id="credit-note-label"
                maxLength={60}
                value={label}
                onChange={(e) => {
                  setSaved(false);
                  setLabel(e.target.value);
                }}
              />
              <p className="text-xs text-muted-foreground">{T.contract.formLabelHint}</p>
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground">{T.contract.formListHint}</p>
          )}
          {previewRow && previewRow.course_count + (previewRow.extras.coordination?.length ?? 0) > 0 && (
            <CreditNoteBreakdown
              title={`${T.deduction.previewTitle} ${formatMonth(month)}`}
              lines={documentBreakdownLines({
                net: previewRow.net,
                course_count: previewRow.course_count,
                extras: previewRow.extras,
                purpose: "courses",
                month,
              })}
              kleinunternehmer={previewRow.kleinunternehmer}
            />
          )}
        </div>
      )}

      {saved && (
        <p className="flex items-center gap-2 text-sm font-medium text-success">
          <CheckCircle2 className="size-4" />
          {T.saved}
        </p>
      )}
      {errorKey && <p className="text-sm text-destructive">{T.errors[errorKey] ?? T.errors.generic}</p>}
      <Button size="sm" onClick={onSave} disabled={set.isPending || (form === "summary" && !label.trim())}
        disabledReason={!set.isPending ? t.hints.labelEmpty : null}
      >
        {t.common.save}
      </Button>
    </div>
  );
}
