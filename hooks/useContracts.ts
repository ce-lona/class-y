import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  confirmCreditNoteConsent,
  acceptContract,
  declineContract,
  endContract,
  getCompanyContractMeta,
  getCompanyContracts,
  getMyContracts,
  offerContract,
  reviewContract,
  setContractStudios,
} from "@/lib/contracts";
import { useAuthStore } from "@/store/authStore";

export function useMyContracts() {
  const userId = useAuthStore((state) => state.session?.user.id);
  return useQuery({
    queryKey: ["my-contracts", userId],
    queryFn: getMyContracts,
    enabled: !!userId,
  });
}

export function useRespondToContract() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      accept ? acceptContract(id) : declineContract(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-contracts"] });
    },
  });
}

export function useConfirmCreditNoteConsent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: confirmCreditNoteConsent,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["my-contracts"] }),
  });
}

export function useCompanyContracts(companyId: string | undefined) {
  return useQuery({
    queryKey: ["company-contracts", companyId],
    queryFn: () => getCompanyContracts(companyId!),
    enabled: !!companyId,
  });
}

export function useOfferContract(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: offerContract,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
    },
  });
}

export function useEndContract(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: endContract,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
    },
  });
}

export function useReviewContract(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reviewContract,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
    },
  });
}

export function useSetContractStudios(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setContractStudios,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
    },
  });
}

/** Angebotsdatum, Zustimmung und § 19 je Vertrag (Key unter "company-contracts", damit
 *  jede Vertrags-Mutation ihn mit invalidiert). */
export function useCompanyContractMeta(companyId: string | undefined) {
  return useQuery({
    queryKey: ["company-contracts", companyId, "meta"],
    queryFn: () => getCompanyContractMeta(companyId!),
    enabled: !!companyId,
  });
}
