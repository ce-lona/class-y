"use client";

import { PlatformAdminsCard } from "@/components/platform-admins-card";
import { SupportRecipientsCard } from "@/components/help/support-recipients-card";
import { PlatformPage } from "@/components/platform/platform-page";
import { PlatformInvoiceIssuerSettingsCard } from "@/components/platform-invoices/issuer-bar";
import { PlatformInvoiceNumbersCard } from "@/components/platform-invoices/invoice-numbers-card";
import { SepaMandatesPanel } from "@/components/platform-invoices/sepa-mandates-panel";
import { CompanyLegalCard } from "@/components/settings/company-legal-card";
import { PlatformLegalVersionsCard } from "@/components/platform/platform-legal-versions-card";
import { t } from "@/i18n";

/** Plattform-Einstellungen: Admins und Support-Empfänger | SEPA-Mandate und Rechtstexte | Rechnungsaussteller und class-y-Rechnungen. */
export default function PlatformSettingsPage() {
  return (
    <PlatformPage title={t.platformAdmin.settingsTitle} subtitle={t.platformAdmin.settingsSubtitle}>
      <div className="grid items-start gap-3 lg:grid-cols-2 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3">
          <PlatformAdminsCard />
          <SupportRecipientsCard />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <SepaMandatesPanel />
          <CompanyLegalCard platform />
          <PlatformLegalVersionsCard />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <PlatformInvoiceIssuerSettingsCard />
          <PlatformInvoiceNumbersCard />
        </div>
      </div>
    </PlatformPage>
  );
}
