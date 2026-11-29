import type { ManagedCompanyRole } from "@/lib/companyAdmins";

/**
 * Seiten im Admin-Bereich, die die Buchhaltung öffnen darf; alle anderen leiten auf /billing um.
 * Neue Bereiche hier und per `bookkeeper: true` im Navigationseintrag (Sidebar) freischalten.
 */
export const BOOKKEEPER_PATHS = ["/billing", "/invoices"];

export function isBookkeeperPath(pathname: string): boolean {
  return BOOKKEEPER_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Darf die Rolle die Abrechnung der ganzen Company lesen und herunterladen (Gutschriften-PDFs,
 * Monats-Export, künftig auch Überweisungsdatei und Lohnliste)? Spiegelt die Datenbankfunktion
 * can_read_company_billing (Plattform-Admins erscheinen im Admin-Bereich als company_admin).
 * Nur für die Anzeige; maßgeblich sind die Prüfungen in den RPCs.
 */
export function canReadCompanyBilling(role: ManagedCompanyRole): boolean {
  return role === "company_admin" || role === "bookkeeper";
}

/** Buchhaltung: alles nur lesen, keine Aktionen (Ausstellen, Freigaben, Kommentare, Bezahlt). */
export function isBillingReadOnly(role: ManagedCompanyRole): boolean {
  return role === "bookkeeper";
}
