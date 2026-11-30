import { useQueries, useQuery } from "@tanstack/react-query";
import { useActingUserId } from "@/hooks/useViewAs";
import {
  getBillingExport,
  getMyBillingCompanies,
  type BillingScope,
} from "@/lib/billingExport";

export function useBillingExport(params: { companyId: string; month: string; scope: BillingScope }) {
  return useQuery({
    queryKey: ["billing-export", params.scope, params.companyId, params.month],
    queryFn: () => getBillingExport(params),
    enabled: !!params.companyId && !!params.month,
  });
}

export function useMyBillingCompanies() {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["my-billing-companies", userId],
    queryFn: getMyBillingCompanies,
    enabled: !!userId,
  });
}

/** Eigene Abrechnungszeilen eines Monats über alle Firmen mit Vereinbarung (Trainer-Übersicht). */
export function useMyMonthBilling(month: string) {
  const { data: companies, isLoading } = useMyBillingCompanies();
  const results = useQueries({
    queries: (companies ?? []).map((c) => ({
      queryKey: ["billing-export", "mine", c.company_id, month],
      queryFn: () => getBillingExport({ companyId: c.company_id, month, scope: "mine" as const }),
    })),
  });
  return {
    rows: results.flatMap((r) => r.data ?? []),
    isLoading: isLoading || results.some((r) => r.isLoading),
    isError: results.some((r) => r.isError),
  };
}
