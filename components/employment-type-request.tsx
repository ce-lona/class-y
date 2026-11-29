"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmploymentTypeUnresolvedBadge } from "@/components/employment-type-badge";
import {
  useRequestEmploymentTypeChange,
  useWithdrawEmploymentTypeChange,
} from "@/hooks/useEmploymentType";
import {
  EMPLOYMENT_TYPES,
  employmentTypeErrorMessage,
  employmentTypeLabel,
  isEmploymentType,
  type EmploymentTypeChangeRequest,
} from "@/lib/employmentType";
import type { MyContract } from "@/lib/contracts";
import { fillTemplate } from "@/lib/format";
import { intlLocale, t } from "@/i18n";

const E = t.employmentType;

/**
 * Trainer:in: Hinweis bei ungeklärter Beschäftigungsart, laufender/abgelehnter Antrag und
 * Formular „Änderung beantragen“. Der Vertrag ändert sich erst mit der Bestätigung der Firma.
 */
export function EmploymentTypeRequestSection({
  contract,
  requests,
}: {
  contract: MyContract;
  /** Eigene Anträge (alle Verträge, neueste zuerst). */
  requests: EmploymentTypeChangeRequest[];
}) {
  const request = useRequestEmploymentTypeChange();
  const withdraw = useWithdrawEmploymentTypeChange();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<string>("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (contract.status !== "active" && contract.status !== "pending") return null;

  const mine = requests.filter((r) => r.contract_id === contract.id);
  const pending = mine.find((r) => r.status === "pending");
  const latest = mine[0];
  const rejected = !pending && latest?.status === "rejected" ? latest : null;
  const unresolved = contract.employment_type == null;

  async function submit() {
    setError(null);
    if (!isEmploymentType(type)) {
      setError(E.errors.invalid_employment_type);
      return;
    }
    try {
      await request.mutateAsync({ contractId: contract.id, employmentType: type, note });
      setSent(true);
      setOpen(false);
      setNote("");
      setType("");
    } catch (e) {
      console.error(e);
      setError(employmentTypeErrorMessage(e));
    }
  }

  return (
    <div className="space-y-2 text-sm" data-testid="employment-type-request-section">
      {unresolved && (
        <div className="space-y-1.5 rounded-lg bg-warning-bg px-3 py-2 text-warning">
          <EmploymentTypeUnresolvedBadge className="bg-transparent px-0" />
          <p>{E.unresolvedHintTrainer}</p>
        </div>
      )}

      {pending ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-link-500/10 px-3 py-2">
          <span>
            {fillTemplate(E.requestPending, {
              type: employmentTypeLabel(pending.requested_type),
              date: new Date(pending.created_at).toLocaleDateString(intlLocale()),
            })}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate(pending.id)}
          >
            {E.requestWithdraw}
          </Button>
        </div>
      ) : (
        <>
          {rejected && (
            <p className="text-destructive">
              {fillTemplate(E.requestRejected, { type: employmentTypeLabel(rejected.requested_type) })}
              {rejected.decision_note && (
                <> {fillTemplate(E.requestRejectedNote, { note: rejected.decision_note })}</>
              )}
            </p>
          )}
          {sent && <p className="text-success">{E.requestSent}</p>}
          {!open ? (
            <Button
              size="sm"
              variant={unresolved ? "default" : "outline"}
              onClick={() => {
                setSent(false);
                setOpen(true);
              }}
              data-testid={`employment-type-request-${contract.id}`}
            >
              {E.requestButton}
            </Button>
          ) : (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <p className="font-semibold">{E.requestTitle}</p>
              <p className="text-muted-foreground">{E.requestHint}</p>
              <div className="space-y-1.5">
                <Label htmlFor={`request-type-${contract.id}`}>{E.requestType}</Label>
                <Select value={type} onValueChange={(v) => setType(String(v ?? ""))}>
                  <SelectTrigger id={`request-type-${contract.id}`} className="w-full sm:w-64">
                    <SelectValue>
                      {(v: string) => (v ? employmentTypeLabel(v) : E.selectPlaceholder)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {EMPLOYMENT_TYPES.filter((o) => o !== contract.employment_type).map((o) => (
                      <SelectItem key={o} value={o}>
                        {employmentTypeLabel(o)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`request-note-${contract.id}`}>{E.requestNote}</Label>
                <textarea
                  id={`request-note-${contract.id}`}
                  value={note}
                  maxLength={500}
                  rows={2}
                  placeholder={E.requestNotePlaceholder}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                />
              </div>
              <div className="flex gap-2">
                <Button size="sm" disabled={request.isPending} onClick={submit}>
                  {E.requestSubmit}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setOpen(false)}>
                  {t.common.cancel}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      {error && <p className="text-destructive">{error}</p>}
      {withdraw.isError && <p className="text-destructive">{E.errors.generic}</p>}
    </div>
  );
}
