import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal-document";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: `${t.legal.impressum} · class-y`,
  alternates: { canonical: "/impressum" },
};

export default function ImpressumPage() {
  return <LegalDocument name="impressum" />;
}
