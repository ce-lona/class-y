"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Landmark, Pencil, UserRound } from "lucide-react";
import { PlatformInvoiceIssuerCard } from "@/components/platform-invoices/issuer-card";
import { KV, MiniCard, StatusPill } from "@/components/platform/compact";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { usePlatformInvoiceIssuer } from "@/hooks/usePlatformInvoices";
import { useActiveSepaMandates } from "@/hooks/useSepaMandates";
import { formatIban } from "@/lib/creditNotes";
import { fillTemplate } from "@/lib/format";
import { isPlatformInvoiceIssuerComplete, type PlatformInvoiceIssuer } from "@/lib/platformInvoices";
import { t } from "@/i18n";

const s = (v: string | null | undefined) => (v ?? "").trim();

function issuerAddress(issuer: PlatformInvoiceIssuer | null | undefined): string {
  const street = [s(issuer?.street), s(issuer?.house_number)].filter(Boolean).join(" ");
  const city = [s(issuer?.postal_code), s(issuer?.city)].filter(Boolean).join(" ");
  return [street, city].filter(Boolean).join(", ");
}

function issuerTax(issuer: PlatformInvoiceIssuer | null | undefined): string {
  const B = t.platformInvoices.board;
  return s(issuer?.tax_number)
    ? fillTemplate(B.issuerTax, { value: s(issuer?.tax_number) })
    : s(issuer?.vat_id)
      ? fillTemplate(B.issuerVat, { value: s(issuer?.vat_id) })
      : "";
}

function issuerSummary(issuer: PlatformInvoiceIssuer | null | undefined): string[] {
  return [s(issuer?.business_name) || s(issuer?.name), issuerAddress(issuer), issuerTax(issuer)].filter(Boolean);
}

const stripClass =
  "flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-card px-4 py-2 text-sm sm:flex-nowrap";
const linkClass =
  "ml-auto inline-flex shrink-0 items-center gap-0.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground";

/** Rechnungen: Absender in einer Zeile mit Status; geändert wird in den Plattform-Einstellungen. */
export function PlatformInvoiceIssuerBar() {
  const B = t.platformInvoices.board;
  const { data: issuer, isLoading } = usePlatformInvoiceIssuer();
  const complete = isPlatformInvoiceIssuerComplete(issuer);
  const parts = issuerSummary(issuer);

  return (
    <section className={stripClass} data-testid="issuer-bar">
      <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate" title={[B.issuerLabel, ...parts].join(" · ")}>
        <span className="font-semibold">{B.issuerLabel}</span>
        {parts.map((part) => (
          <span key={part} className="text-muted-foreground">
            {" · "}
            {part}
          </span>
        ))}
      </p>
      {!isLoading && (
        <StatusPill tone={complete ? "ok" : "warn"}>{complete ? B.issuerComplete : B.issuerIncomplete}</StatusPill>
      )}
      <Link href="/platform-settings" className={linkClass}>
        {t.platformAdmin.change}
        <ChevronRight className="size-3.5" aria-hidden="true" />
      </Link>
    </section>
  );
}

/** Rechnungen: Zahl der Firmen mit Lastschrift; verwaltet wird in den Plattform-Einstellungen. */
export function SepaSummaryBar() {
  const { data: mandates, isLoading } = useActiveSepaMandates();
  return (
    <section className={stripClass} data-testid="sepa-summary">
      <Landmark className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-semibold">{t.platformInvoices.sepa.platformTitle}</span>
        {!isLoading && (
          <span className="text-muted-foreground">
            {" · "}
            {fillTemplate(t.platformAdmin.sepaCount, { count: mandates?.length ?? 0 })}
          </span>
        )}
      </p>
      <Link href="/platform-settings" className={linkClass}>
        {t.platformAdmin.manage}
        <ChevronRight className="size-3.5" aria-hidden="true" />
      </Link>
    </section>
  );
}

/** Plattform-Einstellungen: Rechnungsaussteller kompakt; „Bearbeiten“ öffnet das Formular. */
export function PlatformInvoiceIssuerSettingsCard() {
  const B = t.platformInvoices.board;
  const L = t.platformInvoices;
  const { data: issuer, isLoading } = usePlatformInvoiceIssuer();
  const complete = isPlatformInvoiceIssuerComplete(issuer);
  const [open, setOpen] = useState(false);
  const dash = <span className="text-muted-foreground">–</span>;

  return (
    <MiniCard
      icon={UserRound}
      title={t.platformAdmin.issuerTitle}
      testId="issuer-summary"
      meta={
        !isLoading ? (
          <StatusPill tone={complete ? "ok" : "warn"}>{complete ? B.issuerComplete : B.issuerIncomplete}</StatusPill>
        ) : undefined
      }
      action={
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)} data-testid="issuer-edit">
          <Pencil />
          {B.issuerEdit}
        </Button>
      }
    >
      <p className="mb-1 text-[12.5px] text-muted-foreground">{t.platformAdmin.issuerHint}</p>
      {isLoading ? (
        <p className="py-2 text-muted-foreground">{t.common.loading}</p>
      ) : (
        <div>
          <KV label={t.platformAdmin.name}>
            <span className="font-semibold">{s(issuer?.business_name) || s(issuer?.name) || dash}</span>
          </KV>
          <KV label={t.platformAdmin.address}>{issuerAddress(issuer) || dash}</KV>
          <KV label={t.platformAdmin.tax}>
            {issuerTax(issuer) || dash}
            {issuer?.small_business && <span className="block text-[12px] text-muted-foreground">{t.platformAdmin.smallBusiness}</span>}
          </KV>
          <KV label={L.issuerCreditorId}>
            {s(issuer?.creditor_id) ? <span className="font-mono text-[13px]">{issuer!.creditor_id}</span> : dash}
          </KV>
          <KV label={t.platformInvoices.sepa.iban}>
            {s(issuer?.iban) ? <span className="tabular-nums">{formatIban(issuer!.iban!)}</span> : dash}
          </KV>
          <KV label={t.platformAdmin.numberPrefix}>
            <span className="font-mono text-[13px]">{issuer?.number_template || "CY-{FK}-{YYYY}-{MM}"}</span>
          </KV>
        </div>
      )}
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={t.platformAdmin.issuerTitle}
        className="max-w-4xl"
      >
        <PlatformInvoiceIssuerCard />
      </Drawer>
    </MiniCard>
  );
}
