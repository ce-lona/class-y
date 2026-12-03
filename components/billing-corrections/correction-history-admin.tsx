"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { KindIcon, StatusIcon, pointText, shortDateTime } from "@/components/billing-corrections/correction-ui";
import { StatusTag } from "@/components/status-tag";
import { isTaken, type CorrectionCase } from "@/lib/billingCorrections";
import { fillTemplate as fill } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Aufklappbarer „Korrekturverlauf“ unten in der Karte „Korrekturen“: je Korrekturwunsch Person,
 * Beleg, eingereicht, entschieden von/wann, neue Belegnummer und je Punkt ✓/✗.
 */

const T = t.corrections;
const A = T.adminHistory;

export function CorrectionHistoryAdmin({ cases }: { cases: readonly CorrectionCase[] }) {
  const [open, setOpen] = useState(false);
  const withItems = cases.filter((c) => c.items.length > 0);
  const total = withItems.reduce((n, c) => n + c.items.length, 0);
  if (withItems.length === 0) return null;
  return (
    <div className="border-t border-border" data-testid="billing-correction-history">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-semibold text-muted-foreground hover:bg-muted/60"
      >
        <span>{A.title}</span>
        <span className="rounded-full border border-border bg-muted px-1.5 text-[11px] tabular-nums">{total}</span>
        <ChevronRight className={cn("ml-auto size-3.5 transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div className="space-y-3 px-3.5 pb-3">
          {withItems.map((c) => {
            const decided = c.items
              .filter((i) => i.decided_at)
              .sort((a, b) => (b.decided_at ?? "").localeCompare(a.decided_at ?? ""))[0];
            return (
              <div key={c.comment_id} className="rounded-lg border border-border">
                <p className="border-b border-border bg-muted/50 px-3 py-1.5 text-[12px] text-muted-foreground">
                  {[
                    fill(A.head, {
                      name: c.trainer_name,
                      document: c.document_number ?? "",
                      date: shortDateTime(c.created_at),
                    }),
                    c.resolved_at && decided?.decided_by_name
                      ? fill(A.decided, { name: decided.decided_by_name, date: shortDateTime(c.resolved_at) })
                      : null,
                    c.replaced_by_number ? fill(A.newDocument, { number: c.replaced_by_number }) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <ul className="divide-y divide-border">
                  {c.items.map((i) => (
                    <li key={i.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 px-3 py-1.5 text-[12.5px]">
                      <KindIcon kind={i.kind} className="mt-px" />
                      <span className="min-w-0">
                        <b className="font-semibold">{T.kinds[i.kind]}</b>
                        <span className="block text-muted-foreground [overflow-wrap:anywhere]">
                          {pointText(i)}
                          {i.kind === "missing_session" && i.other_trainer_name && isTaken(i.status)
                            ? ` · ${fill(i.strike_other ? A.struck : A.kept, { name: i.other_trainer_name })}`
                            : ""}
                        </span>
                        {i.decision_note && (
                          <span className="block text-muted-foreground">{fill(T.studioSays, { text: i.decision_note })}</span>
                        )}
                      </span>
                      {i.status === "open" ? <StatusTag>{T.status.open}</StatusTag> : <StatusIcon status={i.status} />}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <p className="text-[11.5px] text-muted-foreground">{A.auditHint}</p>
        </div>
      )}
    </div>
  );
}
