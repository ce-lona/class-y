import { redirect } from "next/navigation";

/** Die class-y-Rechnungen stehen jetzt unter Abrechnung › Nutzungsgebühren. */
export default function CompanyInvoicesPage() {
  redirect("/billing?tab=invoices");
}
