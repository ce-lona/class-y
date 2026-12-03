import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal-document";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: `${t.legal.datenschutz} · class-y`,
  alternates: { canonical: "/datenschutz" },
};

export default function DatenschutzPage() {
  return <LegalDocument name="datenschutz" />;
}
