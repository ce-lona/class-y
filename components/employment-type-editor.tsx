"use client";

import { useState } from "react";
import { Check, Info, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmploymentTypeUnresolvedBadge } from "@/components/employment-type-badge";
import {
  useDecideEmploymentTypeChange,
  useSetContractEmploymentType,
} from "@/hooks/useEmploymentType";
import {
  EMPLOYMENT_TYPES,
  employmentTypeErrorMessage,
  employmentTypeLabel,
  isEmploymentType,
  type EmploymentTypeChangeRequest,
} from "@/lib/employmentType";
import { fillTemplate } from "@/lib/format";
import { intlLocale, t } from "@/i18n";

const E = t.employmentType;
const UNRESOLVED = "unresolved";

/**
 * Beschäftigungsart eines Vertrags aus Sicht der Firma: aktueller Stand, offener Antrag der
 * Trainer:in (bestätigen/ablehnen) und direkte Änderung. Rechte prüft die Datenbank
 * (can_set_contract_employment_type); `canEdit` blendet nur die Bedienelemente aus.
 */
export function EmploymentTypeEditor({
  companyId,
  contract,
  request,
  canEdit,
  onDone,
}: {
  companyId: string;
  contract: {
    id: string;
    employment_type: string | null;
    status: string;
    trainer_name: string | null;
    trainer_email: string;
  };
  request?: EmploymentTypeChangeRequest | null;
  canEdit: boolean;
  onDone?: (message: string) => void;
}) {
  const setType = useSetContractEmploymentType(companyId);
  const decide = useDecideEmploymentTypeChange(companyId);
  const [value, setValue] = useState<string>(contract.employment_type ?? UNRESOLVED);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const editable = contract.status === "pending" || contract.status === "active";
  const busy = setType.isPending || decide.isPending;
  const name = contract.trainer_name || contract.trainer_email;

  async function save() {
    setError(null);
    setMessage(null);
    try {
      await setType.mutateAsync({
        contractId: contract.id,
        employmentType: isEmploymentType(value) ? value : null,
      });
      setMessage(E.saved);
      onDone?.(E.saved);
    } catch (e) {
      console.error(e);
      setError(employmentTypeErrorMessage(e));
    }
  }

  async function decideRequest(approve: boolean) {
    if (!request) return;
    setError(null);
    setMessage(null);
    try {
      await decide.mutateAsync({ requestId: request.id, approve });
      if (approve) setValue(request.requested_type);
      const text = approve ? E.approved : E.rejected;
      setMessage(text);
      onDone?.(text);
    } catch (e) {
      console.error(e);
      setError(employmentTypeErrorMessage(e));
    }
  }

  const changed = (contract.employment_type ?? UNRESOLVED) !== value;
  const canChange = canEdit && editable;

  return (
    <div className="space-y-3" data-testid="employment-type-editor">
      {/* Wer ändern darf, sieht den Stand im Auswahlfeld; sonst nur Wert bzw. Badge, ohne Warnkasten
          (den Hinweis gibt „Nächster Schritt“ schon). */}
      {!canChange && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {contract.employment_type ? (
            <span className="font-semibold">{employmentTypeLabel(contract.employment_type)}</span>
          ) : (
            <EmploymentTypeUnresolvedBadge />
          )}
        </div>
      )}

      {request && request.status === "pending" && (
        <div className="space-y-2 rounded-lg border border-link-500/30 bg-link-500/5 p-3 text-sm" data-testid="employment-type-request">
          <p className="font-semibold">{fillTemplate(E.openRequestTitle, { name })}</p>
          <p>
            {fillTemplate(E.openRequestText, {
              requested: employmentTypeLabel(request.requested_type),
              current: employmentTypeLabel(request.current_type),
              date: new Date(request.created_at).toLocaleDateString(intlLocale()),
            })}
          </p>
          {request.note && (
            <p className="text-muted-foreground">{fillTemplate(E.openRequestNote, { note: request.note })}</p>
          )}
          {canEdit && editable && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" className="gap-1.5" disabled={busy} onClick={() => decideRequest(true)} data-testid="employment-type-approve">
                <Check className="size-3.5" />
                {E.approve}
              </Button>
              <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={() => decideRequest(false)}>
                <X className="size-3.5" />
                {E.reject}
              </Button>
            </div>
          )}
        </div>
      )}

      {canChange ? (
        <div>
          <div className="flex items-center gap-2">
            <Select value={value} onValueChange={(v) => setValue(String(v ?? UNRESOLVED))}>
              <SelectTrigger
                id={`employment-type-${contract.id}`}
                aria-label={E.changeTitle}
                className="h-9 min-w-0 flex-1 sm:max-w-56"
              >
                <SelectValue>
                  {(v: string) => (v === UNRESOLVED ? E.unresolved : employmentTypeLabel(v))}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {EMPLOYMENT_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {employmentTypeLabel(type)}
                  </SelectItem>
                ))}
                <SelectItem value={UNRESOLVED}>{E.unresolved}</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" className="h-9 shrink-0" disabled={busy || !changed} disabledReason={!busy && !changed ? t.hints.noChanges : null} onClick={save} data-testid="employment-type-save">
              {E.save}
            </Button>
            <span title={E.changeHint} aria-label={E.changeHint} className="shrink-0 cursor-help text-muted-foreground">
              <Info className="size-4" />
            </span>
          </div>
        </div>
      ) : (
        !canEdit && <p className="text-xs text-muted-foreground">{E.noPermission}</p>
      )}

      {message && <p className="text-sm text-success">{message}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
