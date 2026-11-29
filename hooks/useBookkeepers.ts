import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCompanyBookkeepers,
  inviteBookkeeper,
  regenerateBookkeeperLink,
  removeBookkeeper,
} from "@/lib/bookkeepers";

export function useCompanyBookkeepers(companyId: string, enabled = true) {
  return useQuery({
    queryKey: ["company-bookkeepers", companyId],
    queryFn: () => getCompanyBookkeepers(companyId),
    enabled: !!companyId && enabled,
  });
}

function useInvalidateBookkeepers(companyId: string) {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["company-bookkeepers", companyId] });
    queryClient.invalidateQueries({ queryKey: ["company-team", companyId] });
  };
}

export function useInviteBookkeeper(companyId: string) {
  const invalidate = useInvalidateBookkeepers(companyId);
  return useMutation({
    mutationFn: (input: { email: string; sendEmail: boolean; fullName?: string }) =>
      inviteBookkeeper({ companyId, ...input }),
    onSuccess: invalidate,
  });
}

export function useRegenerateBookkeeperLink(companyId: string) {
  return useMutation({
    mutationFn: (email: string) => regenerateBookkeeperLink({ companyId, email }),
  });
}

export function useRemoveBookkeeper(companyId: string) {
  const invalidate = useInvalidateBookkeepers(companyId);
  return useMutation({
    mutationFn: (userId: string) => removeBookkeeper({ companyId, userId }),
    onSuccess: invalidate,
  });
}
