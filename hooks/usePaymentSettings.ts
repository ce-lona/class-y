import { useQuery } from "@tanstack/react-query";
import { getPaymentSettings } from "@/lib/paymentSettings";

/**
 * Auftraggeberkonto und Rundung für Überweisung/Lohnliste. Der Schlüssel liegt unter
 * ["billing-rules", companyId], damit Speichern der Regeln (useSaveBillingRules) ihn mit erneuert.
 */
export function usePaymentSettings(companyId: string | undefined) {
  return useQuery({
    queryKey: ["billing-rules", companyId, "payment-settings"],
    queryFn: () => getPaymentSettings(companyId!),
    enabled: !!companyId,
  });
}
