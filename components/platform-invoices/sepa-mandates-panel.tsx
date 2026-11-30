"use client";

import { Download, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeadingCount, MiniCard, rowClass } from "@/components/platform/compact";
import { usePlatformInvoiceIssuer } from "@/hooks/usePlatformInvoices";
import { useActiveSepaMandates } from "@/hooks/useSepaMandates";
import { formatIban } from "@/lib/creditNotes";
import { downloadCsv } from "@/lib/csv";
import { fillTemplate as fill, formatDateDE, todayISO } from "@/lib/format";
import { t } from "@/i18n";

const S = t.platformInvoices.sepa;

/** Plattform-Einstellungen: aktive Lastschriftmandate der Firmen und CSV zum Anlegen in Qonto. */
export function SepaMandatesPanel() {
  const { data: issuer } = usePlatformInvoiceIssuer();
  const { data: mandates, isLoading } = useActiveSepaMandates();
  const list = mandates ?? [];

  function onCsv() {
    downloadCsv(
      fill(S.csvFile, { date: todayISO() }),
      [...S.csvHeader],
      list.map((m) => [
        m.company?.legal_name ?? m.company?.name ?? "",
        m.account_holder,
        m.iban,
        m.bic ?? "",
        m.reference,
        m.signed_at.slice(0, 10),
        "CORE",
      ]),
    );
  }

  return (
    <MiniCard
      icon={Landmark}
      title={S.platformTitle}
      meta={list.length > 0 ? <HeadingCount value={list.length} /> : undefined}
      testId="sepa-mandates-panel"
      action={
        <Button
          variant="ghost"
          size="sm"
          disabled={list.length === 0}
          disabledReason={S.disabledNoMandates}
          onClick={onCsv}
          data-testid="sepa-mandates-csv"
        >
          <Download />
          {S.downloadCsv}
        </Button>
      }
    >
      <p className="mb-1 text-[12.5px] text-muted-foreground">
        {issuer && !issuer.creditor_id ? S.platformNoCreditor : S.platformHint}
      </p>
      {isLoading ? (
        <p className="py-2 text-muted-foreground">{t.common.loading}</p>
      ) : list.length === 0 ? (
        <p className="py-2 text-muted-foreground">{S.platformEmpty}</p>
      ) : (
        <ul>
          {list.map((m) => (
            <li key={m.id} className={rowClass}>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{m.company?.name ?? "–"}</span>
                <span className="block truncate text-[12.5px] text-muted-foreground">
                  {m.account_holder} · {formatDateDE(m.signed_at.slice(0, 10))}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-[13px] tabular-nums">{formatIban(m.iban)}</span>
                <span className="block font-mono text-[12px] text-muted-foreground">{m.reference}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </MiniCard>
  );
}
