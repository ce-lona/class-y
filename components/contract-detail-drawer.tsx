"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { ContractStatusBadge } from "@/components/contract-status-badge";
import { EmploymentTypeEditor } from "@/components/employment-type-editor";
import {
  Chip,
  EmploymentChip,
  formatRateAmount,
  rateModelLabel,
} from "@/components/contract-chips";
import { useEndContract, useReviewContract } from "@/hooks/useContracts";
import { useConfirmContract } from "@/hooks/useCreditNotes";
import { useSetContractBillingOptions } from "@/hooks/useBillingRules";
import { billingBlocksErrorCode, type ContractBillingOptions } from "@/lib/billingRules";
import type { CompanyContract, CompanyContractMeta } from "@/lib/contracts";
import { isArchived, type BillingCheck, type NextStep } from "@/lib/contractWorkflow";
import type { EmploymentTypeChangeRequest } from "@/lib/employmentType";
import { fillTemplate, formatDateDE } from "@/lib/format";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

const B = t.contractBoard;
const D = B.drawer;

/** Worauf der Drawer beim Öffnen springt (z. B. „Klären“ → Beschäftigungsart). */
export type DrawerFocus = "employment" | "supplier" | null;

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleDateString(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function ContractDetailDrawer(props: {
  companyId: string;
  contract: CompanyContract | null;
  step: NextStep | null;
  checks: BillingCheck[];
  meta: CompanyContractMeta | null;
  request: EmploymentTypeChangeRequest | null;
  billingOptions: ContractBillingOptions | null;
  studios: string[];
  isFullAdmin: boolean;
  canEditEmployment: boolean;
  canEndContracts: boolean;
  focus: DrawerFocus;
  onClose: () => void;
  onEditStudios?: () => void;
  onMessage: (message: string | null) => void;
}) {
  const { contract, onClose } = props;
  const [endFor, setEndFor] = useState<string | null>(null);
  const confirmingEnd = !!contract && endFor === contract.id;
  const end = useEndContract(props.companyId);

  const footer =
    contract && !isArchived(contract) && contract.approval_status === "approved" &&
    (props.onEditStudios || props.canEndContracts) ? (
      confirmingEnd ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{contract.status === "pending" ? D.withdrawConfirm : D.endConfirm}</span>
          <Button
            size="sm"
            variant="destructive"
            disabled={end.isPending}
            onClick={() =>
              end.mutate(contract.id, {
                onSuccess: () => {
                  props.onMessage(contract.status === "pending" ? D.withdrawn : D.ended);
                  setEndFor(null);
                  onClose();
                },
              })
            }
          >
            {contract.status === "pending" ? D.withdrawYes : D.endYes}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEndFor(null)}>
            {t.common.cancel}
          </Button>
          {end.isError && <span className="text-sm text-destructive">{t.contracts.endError}</span>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {props.onEditStudios && (
            <Button
              size="sm"
              variant="outline"
              onClick={props.onEditStudios}
              data-testid={`contract-studios-${contract.id}`}
            >
              {D.editStudios}
            </Button>
          )}
          {props.canEndContracts && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-destructive hover:text-destructive"
              onClick={() => setEndFor(contract.id)}
            >
              {contract.status === "pending" ? D.withdraw : D.end}
            </Button>
          )}
        </div>
      )
    ) : undefined;

  return (
    <Drawer
      open={!!contract}
      onClose={() => {
        setEndFor(null);
        onClose();
      }}
      title={contract ? contract.trainer_name || (contract.accepted_at ? D.noName : contract.trainer_email) : ""}
      description={contract?.trainer_name ? contract.trainer_email : undefined}
      className="max-w-[480px]"
      footer={footer}
    >
      {contract && props.step && (
        <DrawerBody key={contract.id} {...props} contract={contract} step={props.step} />
      )}
    </Drawer>
  );
}

function DrawerBody({
  companyId,
  contract: c,
  step,
  checks,
  meta,
  request,
  billingOptions,
  studios,
  isFullAdmin,
  canEditEmployment,
  focus,
  onClose,
  onMessage,
}: Parameters<typeof ContractDetailDrawer>[0] & { contract: CompanyContract; step: NextStep }) {
  const review = useReviewContract(companyId);
  const confirm = useConfirmContract(companyId);
  const archived = isArchived(c);
  const employmentRef = useRef<HTMLDivElement>(null);
  const [editingEmployment, setEditingEmployment] = useState(false);
  const showEmploymentEditor =
    !archived && (c.employment_type == null || !!request || editingEmployment);

  useEffect(() => {
    if (focus === "employment") {
      employmentRef.current?.scrollIntoView({ block: "center" });
    }
  }, [focus]);

  const toneByGroup = {
    todo: "bg-warning-bg",
    wait: "bg-link-500/10",
    ready: "bg-success-bg",
    archive: "bg-muted",
  } as const;

  const gapNames = checks
    .filter((x) => x.state === "missing" && x.key !== "confirmation" && x.key !== "employment")
    .map((x) => D.checkLabels[x.key]);
  const joinedGaps =
    gapNames.length <= 1
      ? gapNames.join("")
      : `${gapNames.slice(0, -1).join(", ")} ${D.and} ${gapNames[gapNames.length - 1]}`;

  const explain = (() => {
    switch (step.reason) {
      case "approval":
        return c.created_by_name
          ? fillTemplate(D.explain.approval, { name: c.created_by_name })
          : D.explain.approvalNoName;
      case "offerOpen":
        return meta?.created_at
          ? fillTemplate(D.explain.offerOpen, { date: formatTimestamp(meta.created_at) })
          : D.explain.offerOpenNoDate;
      case "gaps":
        return fillTemplate(D.explain.gaps, { items: joinedGaps });
      default:
        return D.explain[step.reason];
    }
  })();

  const history: { label: string; date?: string }[] = [];
  if (meta?.created_at) {
    history.push({
      label: c.created_by_name ? fillTemplate(D.historyOfferedBy, { name: c.created_by_name }) : D.historyOffered,
      date: formatTimestamp(meta.created_at),
    });
  }
  if (c.accepted_at) history.push({ label: D.historyAccepted, date: formatTimestamp(c.accepted_at) });
  if (meta?.credit_note_consent_at) {
    history.push({ label: D.historyConsent, date: formatTimestamp(meta.credit_note_consent_at) });
  }
  if (c.confirmed_at) history.push({ label: D.historyConfirmed, date: formatTimestamp(c.confirmed_at) });
  if (c.master_data_changed) history.push({ label: D.historyChanged });
  if (c.status === "declined") history.push({ label: D.historyDeclined });
  if (c.status === "ended") {
    history.push({
      label: c.valid_to ? fillTemplate(D.historyEndedAt, { date: formatDateDE(c.valid_to) }) : D.historyEnded,
    });
  }

  const statusChip =
    c.approval_status === "pending_approval" ? (
      <Chip tone="warn">{B.approvalChip}</Chip>
    ) : (
      <ContractStatusBadge status={c.status} />
    );

  return (
    <div className="space-y-6 text-sm" data-testid="contract-detail">
      <div className={cn("space-y-2.5 rounded-[10px] px-3.5 py-3", toneByGroup[step.group])}>
        <p className="text-xs font-bold text-muted-foreground">{D.nextStep}</p>
        <div className="flex flex-wrap items-start gap-2">
          {statusChip}
          <p className="min-w-0 flex-1 basis-56">{explain}</p>
        </div>
        {step.action === "approve" && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={review.isPending}
              onClick={() =>
                review.mutate(
                  { contractId: c.id, approve: true },
                  { onSuccess: () => onMessage(D.approved) }
                )
              }
            >
              {D.approveAndSend}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={review.isPending}
              onClick={() =>
                review.mutate(
                  { contractId: c.id, approve: false },
                  {
                    onSuccess: () => {
                      onMessage(D.rejected);
                      onClose();
                    },
                  }
                )
              }
            >
              {D.reject}
            </Button>
          </div>
        )}
        {(step.action === "confirm" || step.action === "reconfirm") && (
          <Button
            size="sm"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate(c.id, { onSuccess: () => onMessage(D.confirmed) })}
          >
            {B.actions[step.action]}
          </Button>
        )}
        {review.isError && <p className="text-destructive">{t.roleModel.approveError}</p>}
        {confirm.isError && <p className="text-destructive">{t.creditNotes.confirmError}</p>}
      </div>

      <section>
        <h3 className="mb-2 font-heading text-[13px] font-bold text-muted-foreground">{D.terms}</h3>
        <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 sm:grid-cols-[130px_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{D.employment}</dt>
          <dd ref={employmentRef}>
            {showEmploymentEditor ? (
              <EmploymentTypeEditor
                companyId={companyId}
                contract={c}
                request={request}
                canEdit={canEditEmployment}
                onDone={(message) => {
                  onMessage(message);
                  setEditingEmployment(false);
                }}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <EmploymentChip type={c.employment_type} />
                {canEditEmployment && !archived && (
                  <button
                    type="button"
                    onClick={() => setEditingEmployment(true)}
                    className="text-[13px] font-semibold text-link-600 underline-offset-2 hover:underline dark:text-link-400"
                  >
                    {D.changeEmployment}
                  </button>
                )}
              </div>
            )}
          </dd>
          <dt className="text-muted-foreground">{D.rate}</dt>
          <dd>
            <b className="font-heading">{formatRateAmount(c.rate_amount)}</b> {rateModelLabel(c.rate_model)}
          </dd>
          <dt className="text-muted-foreground">{D.term}</dt>
          <dd>
            {c.valid_to
              ? fillTemplate(D.termRange, { from: formatDateDE(c.valid_from), to: formatDateDE(c.valid_to) })
              : fillTemplate(D.termOpenEnded, { from: formatDateDE(c.valid_from) })}
          </dd>
          <dt className="text-muted-foreground">{D.studios}</dt>
          <dd className="flex flex-wrap gap-1">
            {studios.length > 0 ? (
              studios.map((name) => (
                <Chip key={name}>
                  <Building2 className="size-3" />
                  {name}
                </Chip>
              ))
            ) : (
              <Chip tone="ghost">{t.trainers.allStudiosBadge}</Chip>
            )}
          </dd>
          {c.employment_type === "freelancer" && (
            <>
              <dt className="text-muted-foreground">{D.vat}</dt>
              <dd>
                {meta?.kleinunternehmer === true ? (
                  D.vatSmall
                ) : meta?.kleinunternehmer === false ? (
                  D.vatRegular
                ) : (
                  <span className="text-muted-foreground">{D.vatUnknown}</span>
                )}
              </dd>
            </>
          )}
        </dl>
        {c.status === "active" && <p className="mt-2 text-[12.5px] text-muted-foreground">{D.termsLocked}</p>}
      </section>

      {/* Nur „Beschäftigungsart ungeklärt“ steht schon im nächsten Schritt; dann keine Liste. */}
      {!archived && checks.some((check) => check.key !== "employment") && (
        <section>
          <h3 className="mb-2 font-heading text-[13px] font-bold text-muted-foreground">{D.checklist}</h3>
          <ul className="divide-y divide-border rounded-[10px] border border-border" data-testid="contract-checklist">
            {checks.map((check) => (
              <li key={check.key} className="flex flex-wrap items-center gap-2.5 px-3 py-2">
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white",
                    check.state === "ok" ? "bg-success" : check.state === "missing" ? "bg-destructive" : "bg-warning"
                  )}
                  aria-hidden="true"
                >
                  {check.state === "ok" ? <Check className="size-3" strokeWidth={3} /> : "!"}
                </span>
                <span>{D.checkLabels[check.key]}</span>
                {check.key === "supplier" && check.state === "hint" && isFullAdmin && billingOptions ? (
                  <SupplierInlineForm
                    companyId={companyId}
                    options={billingOptions}
                    autoFocus={focus === "supplier"}
                    onSaved={() => onMessage(D.supplierSaved)}
                  />
                ) : (
                  <em className="ml-auto text-right text-[13px] text-muted-foreground not-italic">
                    {checkText(check, c)}
                  </em>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {history.length > 0 && (
        <section>
          <h3 className="mb-2 font-heading text-[13px] font-bold text-muted-foreground">{D.history}</h3>
          <ol className="ml-1.5 border-l-2 border-border pl-3.5">
            {history.map((h, i) => (
              <li key={i} className="relative pb-3 pl-2 last:pb-0">
                <span
                  className="absolute top-1.5 -left-[22px] size-2.5 rounded-full border-2 border-primary bg-card"
                  aria-hidden="true"
                />
                {h.label}
                {h.date && <span className="block text-[12.5px] text-muted-foreground">{h.date}</span>}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function checkText(check: BillingCheck, c: CompanyContract): string {
  const S = D.checkState;
  switch (check.key) {
    case "employment":
      return S.employmentMissing;
    case "supplier":
      return check.state === "ok" ? S.supplierOk : S.supplierMissing;
    case "confirmation":
      if (check.state === "missing") return S.notConfirmed;
      if (check.state === "hint") return S.changed;
      return c.confirmed_at ? fillTemplate(S.confirmed, { date: formatTimestamp(c.confirmed_at) }) : S.ok;
    default:
      return check.state === "ok" ? S.ok : S.missing;
  }
}

/** Lieferantennummer direkt eintragen; übrige Abrechnungsoptionen bleiben unverändert. */
function SupplierInlineForm({
  companyId,
  options,
  autoFocus,
  onSaved,
}: {
  companyId: string;
  options: ContractBillingOptions;
  autoFocus: boolean;
  onSaved: () => void;
}) {
  const set = useSetContractBillingOptions(companyId);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const supplier = value.trim();
    if (!supplier) {
      setError(D.supplierRequired);
      return;
    }
    try {
      await set.mutateAsync({
        contractId: options.contract_id,
        personnelNumber: options.personnel_number,
        supplierNumber: supplier,
        provisionEnabled: options.provision_enabled,
        creditNoteForm: options.credit_note_form,
        creditNoteLabel: options.credit_note_label,
      });
      onSaved();
    } catch (err) {
      const code = billingBlocksErrorCode(err) as keyof typeof t.billingBlocks.errors;
      setError(t.billingBlocks.errors[code] ?? t.billingBlocks.errors.generic);
    }
  }

  return (
    <form onSubmit={save} className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={D.supplierPlaceholder}
        aria-label={D.supplierLabel}
        maxLength={30}
        autoFocus={autoFocus}
        className="h-8 w-28"
        data-testid="supplier-number-inline"
      />
      <Button type="submit" size="sm" variant="outline" disabled={set.isPending}>
        {D.supplierSave}
      </Button>
      {error && <span className="w-full text-right text-xs text-destructive">{error}</span>}
    </form>
  );
}
