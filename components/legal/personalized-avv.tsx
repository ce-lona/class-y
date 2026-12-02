"use client";

import { LegalMarkdown } from "@/components/legal-markdown";
import { useWorkspace } from "@/hooks/useWorkspace";
import type { Company } from "@/lib/companies";

function formatCompanyParty(company: Company | null | undefined): string {
  if (!company) return "dem jeweiligen Unternehmenskunden";

  const name = company.legal_name?.trim() || company.name;
  const street = [company.street, company.house_number].filter(Boolean).join(" ").trim();
  const city = [company.postal_code, company.city].filter(Boolean).join(" ").trim();
  const address = [street, city].filter(Boolean).join(", ");
  const register = [company.register_court, company.register_number].filter(Boolean).join(", ");
  const rep = company.managing_directors?.trim()
    ? `vertreten durch ${company.managing_directors.trim()}`
    : "";
  const legalDetails = [rep, register].filter(Boolean).join(", ");

  const main = [name, address].filter(Boolean).join(", ");
  return legalDetails ? `${main} (${legalDetails})` : main;
}

/**
 * Rendert die AVV-Vorlage automatisch mit den gespeicherten Stammdaten der aktuell gewählten
 * Firma (Name/Firmierung, Anschrift, Geschäftsführung, Register).
 */
export function PersonalizedAvv({ source }: { source: string }) {
  const { myCompany } = useWorkspace();
  const rendered = source.replaceAll("{{COMPANY_PARTY}}", formatCompanyParty(myCompany));
  return <LegalMarkdown source={rendered} />;
}
