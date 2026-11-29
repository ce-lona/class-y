"use client";

import { useState } from "react";
import { ChevronUp, Pencil, UserRound } from "lucide-react";
import { PlatformInvoiceIssuerCard } from "@/components/platform-invoices/issuer-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { usePlatformInvoiceIssuer } from "@/hooks/usePlatformInvoices";
import { fillTemplate } from "@/lib/format";
import { isPlatformInvoiceIssuerComplete, type PlatformInvoiceIssuer } from "@/lib/platformInvoices";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

function issuerSummary(issuer: PlatformInvoiceIssuer | null | undefined): string[] {
  const B = t.platformInvoices.board;
  const s = (v: string | null | undefined) => (v ?? "").trim();
  const street = [s(issuer?.street), s(issuer?.house_number)].filter(Boolean).join(" ");
  const city = [s(issuer?.postal_code), s(issuer?.city)].filter(Boolean).join(" ");
  const address = [street, city].filter(Boolean).join(", ");
  const tax = s(issuer?.tax_number)
    ? fillTemplate(B.issuerTax, { value: s(issuer?.tax_number) })
    : s(issuer?.vat_id)
      ? fillTemplate(B.issuerVat, { value: s(issuer?.vat_id) })
      : "";
  return [s(issuer?.business_name) || s(issuer?.name), address, tax].filter(Boolean);
}

/**
 * Kompakte Absender-Leiste ganz oben: eine Zeile mit Name, Anschrift und Steuernummer plus Status.
 * „Bearbeiten“ klappt das bisherige Absenderformular darunter auf. Fehlen Pflichtangaben, ist es
 * von Anfang an offen.
 */
export function PlatformInvoiceIssuerBar() {
  const B = t.platformInvoices.board;
  const { data: issuer, isLoading } = usePlatformInvoiceIssuer();
  const complete = isPlatformInvoiceIssuerComplete(issuer);
  // null = Nutzer hat noch nicht geklickt → Standard hängt an der Vollständigkeit.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? (!isLoading && !complete);
  const parts = issuerSummary(issuer);

  return (
    <section className="rounded-xl border border-border bg-card" data-testid="issuer-bar">
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 sm:flex-nowrap">
        <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="min-w-0 flex-1 truncate text-sm" title={[B.issuerLabel, ...parts].join(" · ")}>
          <span className="font-semibold">{B.issuerLabel}</span>
          {parts.map((part) => (
            <span key={part} className="text-muted-foreground">
              {" · "}
              {part}
            </span>
          ))}
        </p>
        {!isLoading && (
          <Badge
            variant="outline"
            className={cn(
              "shrink-0 border-transparent",
              complete ? "bg-success-bg text-success" : "bg-warning-bg text-warning",
            )}
          >
            {complete ? B.issuerComplete : B.issuerIncomplete}
          </Badge>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0"
          onClick={() => setToggled(!open)}
          aria-expanded={open}
          data-testid="issuer-edit"
        >
          {open ? <ChevronUp aria-hidden="true" /> : <Pencil aria-hidden="true" />}
          <span>{open ? B.issuerClose : B.issuerEdit}</span>
        </Button>
      </div>
      {open && (
        <div className="border-t border-border p-4 sm:p-6">
          <PlatformInvoiceIssuerCard />
        </div>
      )}
    </section>
  );
}
