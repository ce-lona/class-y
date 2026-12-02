import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteCompanyContract,
  getCompanyContracts,
  setCompanyContractHidden,
  updateCompanyContract,
  uploadCompanyContract,
  type ContractFields,
} from "@/lib/companyContracts";

export const companyContractsKey = (companyId: string | undefined) => ["company-contracts", companyId] as const;

export function useCompanyContracts(companyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: companyContractsKey(companyId),
    queryFn: () => getCompanyContracts(companyId!),
    enabled: Boolean(companyId) && enabled,
  });
}

/** Alle schreibenden Aktionen; danach Liste und Protokoll neu laden. */
export function useCompanyContractActions(companyId: string) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: companyContractsKey(companyId) });
    void queryClient.invalidateQueries({ queryKey: ["audit-log"] });
  };
  return {
    upload: useMutation({
      mutationFn: (p: { file: File; fields: ContractFields; replacesId: string | null }) =>
        uploadCompanyContract(companyId, p.file, p.fields, p.replacesId),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: (p: { id: string; fields: ContractFields }) => updateCompanyContract(p.id, p.fields),
      onSuccess: refresh,
    }),
    setHidden: useMutation({
      mutationFn: (p: { id: string; hidden: boolean; reason: string | null }) =>
        setCompanyContractHidden(p.id, p.hidden, p.reason),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (p: { id: string; reason: string }) => deleteCompanyContract(p.id, p.reason),
      onSuccess: refresh,
    }),
  };
}
