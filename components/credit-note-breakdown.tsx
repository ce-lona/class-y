import { formatEuro, formatMonthDE } from "@/lib/billingExport";
import type { BillingExtras, BillingPurpose } from "@/lib/creditNotes";
import { fillTemplate as fill } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n/de";

const B = t.billingBlocks.breakdown;

export type BreakdownLine = [label: string, amount: number];

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Zeilen einer Gutschrift aus den gespeicherten Bausteinen (snapshot.extras). */
export function documentBreakdownLines(doc: {
  net: number;
  course_count: number;
  extras: BillingExtras;
  purpose: BillingPurpose;
  month: string;
}): BreakdownLine[] {
  const e = doc.extras ?? {};
  const lines: BreakdownLine[] = [];
  const deduction = e.deduction?.amount ?? 0;
  const coordination = e.coordination ?? [];

  if (e.summary) {
    lines.push([fill(B.summary, { label: e.summary.label, month: formatMonthDE(doc.month.slice(0, 7)) }), e.summary.amount]);
  } else if (doc.purpose === "coordination") {
    for (const c of coordination) lines.push([fill(B.coordination, { studio: c.studio }), Number(c.amount)]);
  } else {
    const provision = e.provision?.amount ?? 0;
    const coordSum = coordination.reduce((acc, c) => acc + Number(c.amount), 0);
    const fees = round2(Number(doc.net) + deduction - provision - coordSum);
    lines.push([
      doc.course_count === 1 ? B.courseFeesOne : fill(B.courseFeesCount, { count: doc.course_count }),
      fees,
    ]);
    if (e.provision) {
      lines.push([
        fill(e.provision.count === 1 ? B.provisionOne : B.provision, {
          count: e.provision.count,
          hours: e.provision.hours,
          rate: formatEuro(Number(e.provision.rate)),
        }),
        Number(e.provision.amount),
      ]);
    }
    for (const c of coordination) lines.push([fill(B.coordination, { studio: c.studio }), Number(c.amount)]);
  }
  if (e.deduction) lines.push([e.deduction.label, -Number(e.deduction.amount)]);
  return lines;
}

/** Kasten wie im Prototyp: Zeilen, Netto, USt, Auszahlung. */
export function CreditNoteBreakdown({
  title,
  lines,
  kleinunternehmer,
  note,
  className,
  testId,
}: {
  title?: string;
  lines: BreakdownLine[];
  kleinunternehmer: boolean;
  note?: string | null;
  className?: string;
  testId?: string;
}) {
  const net = round2(lines.reduce((acc, [, amount]) => acc + amount, 0));
  const vat = kleinunternehmer ? 0 : round2(net * 0.19);
  return (
    <div
      className={cn("rounded-lg border border-border bg-background px-3.5 py-3 text-[13.5px]", className)}
      data-testid={testId}
    >
      {title && <p className="mb-1.5 font-bold">{title}</p>}
      {lines.map(([label, amount], i) => (
        <div
          key={`${label}-${i}`}
          className={cn("flex justify-between gap-3 py-0.5 tabular-nums", amount < 0 && "text-destructive")}
        >
          <span>{label}</span>
          <span className="shrink-0">
            {amount < 0 ? "− " : ""}
            {formatEuro(Math.abs(amount))}
          </span>
        </div>
      ))}
      <div className="mt-1 flex justify-between gap-3 border-t border-border pt-1.5 tabular-nums">
        <span>{B.net}</span>
        <span>{formatEuro(net)}</span>
      </div>
      <div className="flex justify-between gap-3 py-0.5 tabular-nums">
        <span>{kleinunternehmer ? B.vatSmall : B.vat}</span>
        <span>{formatEuro(vat)}</span>
      </div>
      <div className="mt-1 flex justify-between gap-3 border-t border-border pt-1.5 font-extrabold tabular-nums">
        <span>{B.total}</span>
        <span>{formatEuro(net + vat)}</span>
      </div>
      {note && <p className="mt-1.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
