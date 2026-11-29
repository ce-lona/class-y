import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { endViewAsCompany, getMyViewSession, startViewAsCompany } from "@/lib/viewAs";

export function useViewSession(enabled = true) {
  return useQuery({
    queryKey: ["view-as"],
    queryFn: getMyViewSession,
    enabled,
    refetchInterval: 60_000,
  });
}

export function useStartViewAs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: startViewAsCompany,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["view-as"] });
      queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });
}

export function useEndViewAs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: endViewAsCompany,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["view-as"] });
      queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });
}
