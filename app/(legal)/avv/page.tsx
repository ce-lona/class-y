import type { Metadata } from "next";
import { LegalAdminGate } from "@/components/legal-admin-gate";
import { LegalDocument } from "@/components/legal-document";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: `${t.legal.avv} · class-y`,
  robots: { index: false, follow: false },
};

export default function AvvPage() {
  return (
    <LegalAdminGate>
      <LegalDocument name="avv-vorlage" />
    </LegalAdminGate>
  );
}
