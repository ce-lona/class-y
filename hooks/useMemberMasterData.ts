import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getMemberMasterData, setMemberMasterData } from "@/lib/memberMasterData";

export function useMemberMasterData(companyId: string, userId: string | null | undefined) {
  return useQuery({
    queryKey: ["member-master-data", companyId, userId],
    queryFn: () => getMemberMasterData(companyId, userId!),
    enabled: !!companyId && !!userId,
  });
}

export function useSetMemberMasterData(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<Parameters<typeof setMemberMasterData>[0], "companyId">) =>
      setMemberMasterData({ companyId, ...input }),
    onSuccess: (_data, input) => {
      queryClient.invalidateQueries({ queryKey: ["member-master-data", companyId, input.userId] });
      // Lücken, Bestätigung und Namen hängen an den Stammdaten.
      queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
      queryClient.invalidateQueries({ queryKey: ["company-team", companyId] });
      queryClient.invalidateQueries({ queryKey: ["billing-preview"] });
      queryClient.invalidateQueries({ queryKey: ["payroll"] });
    },
  });
}
