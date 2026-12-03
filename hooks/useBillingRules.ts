import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addCoordinationFee,
  deleteCoordinationFee,
  deleteProvisionRule,
  getProvisionRules,
  saveProvisionRule,
  type ProvisionRuleInput,
  getBillingRules,
  getContractBillingOptions,
  getCoordinationFees,
  saveBillingRules,
  setContractBillingOptions,
  type BillingRules,
  type BillingRulesInput,
} from "@/lib/billingRules";
import { getPayroll } from "@/lib/payroll";
import { getPaymentDocuments, markDocumentsPaid } from "@/lib/paymentRun";

/** Alles, was sich durch die Bausteine an Beträgen ändert. */
function invalidateAmounts(queryClient: ReturnType<typeof useQueryClient>, companyId: string) {
  queryClient.invalidateQueries({ queryKey: ["billing-preview", companyId] });
  queryClient.invalidateQueries({ queryKey: ["payroll", companyId] });
}

export function useBillingRules(companyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["billing-rules", companyId],
    queryFn: () => getBillingRules(companyId!),
    enabled: !!companyId && enabled,
  });
}

export function useSaveBillingRules(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ current, input }: { current: BillingRules; input: BillingRulesInput }) =>
      saveBillingRules(companyId, current, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["billing-rules", companyId] });
      invalidateAmounts(queryClient, companyId);
    },
  });
}

export function useProvisionRules(companyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["provision-rules", companyId],
    queryFn: () => getProvisionRules(companyId!),
    enabled: !!companyId && enabled,
  });
}

export function useSaveProvisionRule(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ProvisionRuleInput) => saveProvisionRule(companyId, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["provision-rules", companyId] });
      invalidateAmounts(queryClient, companyId);
    },
  });
}

export function useDeleteProvisionRule(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteProvisionRule,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["provision-rules", companyId] });
      invalidateAmounts(queryClient, companyId);
    },
  });
}

export function useCoordinationFees(companyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["coordination-fees", companyId],
    queryFn: () => getCoordinationFees(companyId!),
    enabled: !!companyId && enabled,
  });
}

export function useAddCoordinationFee(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { studioId: string; trainerId: string; amount: number }) =>
      addCoordinationFee(companyId, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["coordination-fees", companyId] });
      invalidateAmounts(queryClient, companyId);
    },
  });
}

export function useDeleteCoordinationFee(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteCoordinationFee,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["coordination-fees", companyId] });
      invalidateAmounts(queryClient, companyId);
    },
  });
}

export function useContractBillingOptions(companyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["contract-billing-options", companyId],
    queryFn: () => getContractBillingOptions(companyId!),
    enabled: !!companyId && enabled,
  });
}

export function useSetContractBillingOptions(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setContractBillingOptions,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["contract-billing-options", companyId] });
      invalidateAmounts(queryClient, companyId);
    },
  });
}

export function usePaymentDocuments(companyId: string | undefined, month: string) {
  return useQuery({
    queryKey: ["payment-documents", companyId, month],
    queryFn: () => getPaymentDocuments(companyId!, month),
    enabled: !!companyId,
  });
}

export function useMarkDocumentsPaid(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (documentIds: string[]) => markDocumentsPaid(companyId, documentIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["payment-documents", companyId] });
      queryClient.invalidateQueries({ queryKey: ["billing-documents", companyId] });
      queryClient.invalidateQueries({ queryKey: ["billing-preview", companyId, "month-states"] });
    },
  });
}

export function usePayroll(companyId: string | undefined, month: string) {
  return useQuery({
    queryKey: ["payroll", companyId, month],
    queryFn: () => getPayroll(companyId!, month),
    enabled: !!companyId,
  });
}
