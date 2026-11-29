"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBillingDocument } from "@/hooks/useCreditNotes";
import { formatEuro } from "@/lib/billingExport";
import type { BillingDocument } from "@/lib/creditNotes";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate as fill, formatDateDE, formatTimeShort } from "@/lib/format";
import { t } from "@/i18n/de";

const T = t.billingBlocks.trainer;

const de2 = (n: number) =>
  new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(n);

/** Kursliste eines Belegs als CSV (für Gutschriften mit einer Summenzeile und alle anderen). */
export function downloadCourseListCsv(doc: BillingDocument) {
  const lines = [...doc.snapshot.lines].sort((a, b) => `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`));
  downloadCsv(
    fill(T.csvFile, { number: doc.number ?? doc.snapshot.period_from.slice(0, 7) }),
    [...T.csvHeader],
    lines.map((l) => [
      formatDateDE(l.date),
      formatTimeShort(l.start),
      formatTimeShort(l.end),
      l.minutes,
      l.studio,
      l.course,
      l.substitution ? T.yes : "",
      l.fee == null ? "" : de2(Number(l.fee)),
    ]),
  );
}

/** „Kurse anzeigen“ + CSV: lädt den Beleg erst beim Aufklappen. */
export function CreditNoteCourseList({ documentId }: { documentId: string }) {
  const [open, setOpen] = useState(false);
  const { data: doc, isLoading } = useBillingDocument(open ? documentId : null);
  const lines = doc ? [...doc.snapshot.lines].sort((a, b) => `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`)) : [];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          {open ? T.hideCourses : T.showCourses}
        </Button>
        {open && doc && (
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => downloadCourseListCsv(doc)}>
            <Download className="size-3.5" />
            {T.coursesCsv}
          </Button>
        )}
      </div>
      {open && (
        <div className="rounded-lg border border-border" data-testid="course-list">
          {isLoading || !doc ? (
            <p className="p-3 text-sm text-muted-foreground">{t.common.loading}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {lines.map((l) => (
                <li key={l.key} className="flex flex-wrap justify-between gap-2 px-3 py-1.5">
                  <span>
                    {formatDateDE(l.date)} · {formatTimeShort(l.start)} – {formatTimeShort(l.end)} · {l.course}
                    <span className="text-muted-foreground"> · {l.studio}</span>
                  </span>
                  <span className="tabular-nums">{l.fee == null ? "–" : formatEuro(Number(l.fee))}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
