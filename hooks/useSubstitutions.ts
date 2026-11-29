import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelSubstitutionRequest,
  getCompanyColleagues,
  getCompanyOpenSubstitutions,
  getOpenSubstitutions,
  openSubstitution,
  takeOpenSubstitution,
  getMySubstitutions,
  requestSubstitution,
  respondSubstitution,
} from "@/lib/substitutions";

export function useCompanyColleagues(companyId: string) {
  return useQuery({
    queryKey: ["substitutions", "colleagues", companyId],
    queryFn: () => getCompanyColleagues(companyId),
    enabled: !!companyId,
  });
}

export function useMySubstitutions(range?: { from?: string; to?: string }) {
  return useQuery({
    queryKey: ["substitutions", "my", range?.from ?? "", range?.to ?? ""],
    queryFn: () => getMySubstitutions(range),
  });
}

export function useRequestSubstitution() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: requestSubstitution,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["substitutions"] });
      queryClient.invalidateQueries({ queryKey: ["monitoring"] });
    },
  });
}

export function useRespondSubstitution() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: respondSubstitution,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["substitutions"] });
      queryClient.invalidateQueries({ queryKey: ["monitoring"] });
    },
  });
}

export function useCancelSubstitutionRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cancelSubstitutionRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["substitutions"] });
      queryClient.invalidateQueries({ queryKey: ["monitoring"] });
    },
  });
}

export function useOpenSubstitutions(enabled = true) {
  return useQuery({
    queryKey: ["substitutions", "open"],
    queryFn: getOpenSubstitutions,
    enabled,
  });
}

export function useCompanyOpenSubstitutions(companyId: string) {
  return useQuery({
    queryKey: ["substitutions", "company-open", companyId],
    queryFn: () => getCompanyOpenSubstitutions(companyId),
    enabled: !!companyId,
  });
}

function useSubstitutionMutation<T>(fn: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["substitutions"] });
      queryClient.invalidateQueries({ queryKey: ["monitoring"] });
    },
  });
}

export function useOpenSubstitution() {
  return useSubstitutionMutation(openSubstitution);
}

export function useTakeOpenSubstitution() {
  return useSubstitutionMutation(takeOpenSubstitution);
}
