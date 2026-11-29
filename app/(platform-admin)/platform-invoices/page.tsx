"use client";

import { useState } from "react";
import { PlatformPage } from "@/components/platform/platform-page";
import { PlatformInvoiceBilledCard } from "@/components/platform-invoices/billed-card";
import { PlatformInvoiceIssuerBar } from "@/components/platform-invoices/issuer-bar";
import { PlatformInvoicePendingCard, previousMonthInput } from "@/components/platform-invoices/pending-card";
import { SepaMandatesPanel } from "@/components/platform-invoices/sepa-mandates-panel";
import { t } from "@/i18n";

export default function PlatformInvoicesPage() {
  const L = t.platformInvoices;
  const [monthInput, setMonthInput] = useState(previousMonthInput);

  function onCorrected(ym: string) {
    setMonthInput(ym);
    document.querySelector("[data-testid=pending-card]")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <PlatformPage title={L.platformTitle} subtitle={L.platformSubtitle}>
      <div className="flex flex-col gap-6">
        <PlatformInvoiceIssuerBar />
        <PlatformInvoicePendingCard monthInput={monthInput} onMonthChange={setMonthInput} />
        <PlatformInvoiceBilledCard onCorrected={onCorrected} />
        <SepaMandatesPanel />
      </div>
    </PlatformPage>
  );
}
