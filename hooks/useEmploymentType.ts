import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useActingUserId } from "@/hooks/useViewAs";
import {
  decideEmploymentTypeChange,
  getCompanyEmploymentTypeRequests,
  getMyEmploymentTypeRequests,
  requestEmploymentTypeChange,
  setContractEmploymentType,
  withdrawEmploymentTypeChange,
} from "@/lib/employmentType";

export function useCompanyEmploymentTypeRequests(companyId: string | undefined) {
  return useQuery({
    queryKey: ["employment-type-requests", companyId],
    queryFn: () => getCompanyEmploymentTypeRequests(companyId!),
    enabled: !!companyId,
  });
}

export function useMyEmploymentTypeRequests() {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["my-employment-type-requests", userId],
    queryFn: () => getMyEmploymentTypeRequests(userId!),
    enabled: !!userId,
  });
}

function invalidateCompany(queryClient: ReturnType<typeof useQueryClient>, companyId: string) {
  queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
  queryClient.invalidateQueries({ queryKey: ["employment-type-requests", companyId] });
  // Prüfliste/Vorschau und Lohnliste hängen an der Beschäftigungsart.
  queryClient.invalidateQueries({ queryKey: ["billing-preview"] });
  queryClient.invalidateQueries({ queryKey: ["payroll"] });
}

export function useSetContractEmploymentType(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setContractEmploymentType,
    onSuccess: () => invalidateCompany(queryClient, companyId),
  });
}

export function useDecideEmploymentTypeChange(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: decideEmploymentTypeChange,
    onSuccess: () => invalidateCompany(queryClient, companyId),
  });
}

export function useRequestEmploymentTypeChange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: requestEmploymentTypeChange,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-employment-type-requests"] });
    },
  });
}

export function useWithdrawEmploymentTypeChange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: withdrawEmploymentTypeChange,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-employment-type-requests"] });
    },
  });
}
