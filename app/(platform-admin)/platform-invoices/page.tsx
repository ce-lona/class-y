"use client";

import { useState } from "react";
import { PlatformPage } from "@/components/platform/platform-page";
import { InvoiceMonthNav, PlatformInvoicesBoard } from "@/components/platform-invoices/platform-invoices-board";
import { previousMonthInput } from "@/components/platform-invoices/pending-card";
import { t } from "@/i18n";

export default function PlatformInvoicesPage() {
  const L = t.platformInvoices;
  const [monthInput, setMonthInput] = useState(previousMonthInput);

  return (
    <PlatformPage
      title={L.platformTitle}
      subtitle={L.platformSubtitle}
      listWidth={1000}
      actions={<InvoiceMonthNav monthInput={monthInput} onChange={setMonthInput} />}
    >
      <PlatformInvoicesBoard monthInput={monthInput} onMonthChange={setMonthInput} />
    </PlatformPage>
  );
}
