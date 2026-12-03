"use client";

import { useState } from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import { kindLabel } from "@/components/billing-status-badge";
import {
  KindIcon,
  PointCard,
  StatusIcon,
  pointText,
  shortDateTime,
} from "@/components/billing-corrections/correction-ui";
import { StatusTag } from "@/components/status-tag";
import { useMyBillingCorrectionHistory } from "@/hooks/useBillingCorrections";
import type { MyCorrectionCase } from "@/lib/billingCorrections";
import { formatEuro } from "@/lib/billingExport";
import { fillTemplate as fill } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * Trainer:in: eigene Korrekturwünsche (Korrekturverlauf neben „Alle Belege“) und die Punkte eines
 * Belegs mit Korrekturwunsch. Keine Infos zu anderen Trainer:innen (liefert die RPC nicht).
 */

const T = t.corrections;
const H = T.history;

/** Neuester Korrekturwunsch mit Punkten je Beleg. */
export function latestCaseByDocument(cases: readonly MyCorrectionCase[] | undefined): Map<string, MyCorrectionCase> {
  const out = new Map<string, MyCorrectionCase>();
  for (const c of cases ?? []) {
    const prev = out.get(c.document_id);
    if (!prev || c.created_at > prev.created_at) out.set(c.document_id, c);
  }
  return out;
}

/** Beleg mit Korrekturwunsch: Hinweis und die eingereichten Punkte mit Status. */
export function DocumentCorrectionPoints({ correction }: { correction: MyCorrectionCase | undefined }) {
  if (!correction || correction.items.length === 0) return null;
  return (
    <div className="mt-2 space-y-2" data-testid="my-correction-points">
      {!correction.resolved_at && (
        <p className="rounded-lg bg-note-bg px-3 py-2 text-[13px] leading-snug text-note">{T.sentNotice}</p>
      )}
      <div className="flex flex-col gap-1.5">
        {correction.items.map((i) => (
          <PointCard
            key={i.id}
            kind={i.kind}
            text={pointText(i)}
            status={i.status}
            note={i.note}
            decisionNote={i.status === "rejected" ? i.decision_note : null}
          />
        ))}
      </div>
    </div>
  );
}

function monthName(month: string): string {
  return t.period.months[Number(month.slice(5, 7)) - 1];
}

function CaseEntry({ c }: { c: MyCorrectionCase }) {
  const docTitle = `${kindLabel(c.document_kind)} ${c.document_number ?? fill(t.creditNotes.version, { version: c.document_version ?? 1 })}`;
  const decidedAt = c.items.reduce<string | null>((max, i) => (i.decided_at && (!max || i.decided_at > max) ? i.decided_at : max), null);
  return (
    <div className="border-t border-border px-4 py-3 first:border-t-0" data-testid="my-correction-case">
      <p className="text-[13px] font-bold">
        {monthName(c.month)} · {docTitle}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {c.items.length === 0
          ? fill(H.submittedText, { date: shortDateTime(c.created_at) })
          : c.items.length === 1
            ? fill(H.submittedOne, { date: shortDateTime(c.created_at) })
            : fill(H.submitted, { date: shortDateTime(c.created_at), count: c.items.length })}
        {c.body ? `: ${fill(T.quoted, { text: c.body })}` : ""}
      </p>
      {c.items.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {c.items.map((i) => (
            <li key={i.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 text-[13px]">
              <KindIcon kind={i.kind} className="mt-px" />
              <span className="min-w-0">
                <span className="block font-semibold">{T.kinds[i.kind]}</span>
                <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{pointText(i)}</span>
                {i.status === "rejected" && i.decision_note && (
                  <span className="block text-xs text-foreground/80">{fill(T.studioSays, { text: i.decision_note })}</span>
                )}
              </span>
              {i.status === "open" ? <StatusTag>{T.status.open}</StatusTag> : <StatusIcon status={i.status} className="mt-0.5" />}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {c.new_document_number && c.new_document_created_at
          ? fill(H.newVersion, {
              date: shortDateTime(c.new_document_created_at),
              number: c.new_document_number,
              old: c.document_gross != null ? formatEuro(c.document_gross) : "–",
              new: c.new_document_gross != null ? formatEuro(c.new_document_gross) : "–",
            })
          : c.resolved_at
            ? fill(H.decided, { date: shortDateTime(decidedAt ?? c.resolved_at) })
            : H.waiting}
      </p>
    </div>
  );
}

/** Card „Korrekturverlauf“ (Desktop neben „Alle Belege“, Handy darunter). */
export function MyCorrectionHistory({ documentIds, className }: { documentIds?: ReadonlySet<string>; className?: string }) {
  const { data } = useMyBillingCorrectionHistory();
  const [open, setOpen] = useState(true);
  const cases = (data ?? []).filter((c) => !documentIds || documentIds.has(c.document_id));
  if (cases.length === 0) return null;
  return (
    <section className={cn("rounded-xl border border-border bg-card p-5 sm:p-6", className)} data-testid="my-correction-history">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 text-left"
      >
        <RefreshCw className="size-4 text-primary" />
        <h2 className="font-heading text-lg font-bold">{H.title}</h2>
        <span className="text-[13px] text-muted-foreground">
          {cases.length === 1 ? H.countOne : fill(H.count, { count: cases.length })}
        </span>
        <ChevronDown className={cn("ml-auto size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="mt-3 rounded-lg border border-border">{cases.map((c) => <CaseEntry key={c.comment_id} c={c} />)}</div>}
    </section>
  );
}
