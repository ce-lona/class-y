import { redirect } from "next/navigation";

/** Die class-y-Rechnungen stehen jetzt unter Abrechnung (Umschalter „class-y-Rechnungen“). */
export default function CompanyInvoicesPage() {
  redirect("/billing?tab=invoices");
}
