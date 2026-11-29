import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { changeTeamMemberRole, getCompanyTeam } from "@/lib/team";

export function useCompanyTeam(companyId: string, enabled = true) {
  return useQuery({
    queryKey: ["company-team", companyId],
    queryFn: () => getCompanyTeam(companyId),
    enabled: !!companyId && enabled,
  });
}

export function useChangeTeamMemberRole(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<Parameters<typeof changeTeamMemberRole>[0], "companyId">) =>
      changeTeamMemberRole({ companyId, ...input }),
    onSuccess: () => {
      for (const key of ["company-team", "company-coordinators", "company-admins", "company-bookkeepers"]) {
        queryClient.invalidateQueries({ queryKey: [key, companyId] });
      }
      // Eigene Rolle herabgestuft: Navigation/Rechte neu laden.
      queryClient.invalidateQueries({ queryKey: ["my-companies"] });
    },
  });
}
