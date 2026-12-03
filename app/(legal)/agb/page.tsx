import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal-document";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: `${t.legal.agb} · class-y`,
  alternates: { canonical: "/agb" },
};

export default function AgbPage() {
  return <LegalDocument name="agb" />;
}
