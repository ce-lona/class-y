import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelSubstitutionRequest,
  getCompanyColleagues,
  getCompanyOpenSubstitutions,
  getOpenSubLink,
  getOpenSubstitutions,
  previewOpenSubAudience,
  openSubstitution,
  takeOpenSubstitution,
  getMySubstitutions,
  requestSubstitution,
  respondSubstitution,
  getOpenSubstitutionPrefs,
  setOpenSubstitutionHidden,
  splitOpenSubstitutions,
} from "@/lib/substitutions";
import { useAuthStore } from "@/store/authStore";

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

/** Vorschau „Wer bekommt Bescheid?“ im Dialog „Vertretung finden“ (Admins/Koordination). */
export function useOpenSubAudiencePreview(input: { slotId: string; date: string; originalTrainerId?: string | null } | null) {
  return useQuery({
    queryKey: ["substitutions", "audience-preview", input?.slotId, input?.date, input?.originalTrainerId ?? null],
    queryFn: () => previewOpenSubAudience(input!),
    enabled: !!input,
  });
}

/** Kurzlink zum Teilen holen bzw. anlegen. */
export function useOpenSubLink() {
  return useMutation({ mutationFn: getOpenSubLink });
}

export function useTakeOpenSubstitution() {
  return useSubstitutionMutation(takeOpenSubstitution);
}

/** Eigene Anzeige-Wünsche zu offenen Vertretungen („Kann nicht“). */
export function useOpenSubstitutionPrefs() {
  const userId = useAuthStore((s) => s.session?.user.id);
  return useQuery({
    queryKey: ["substitutions", "open-prefs", userId],
    queryFn: getOpenSubstitutionPrefs,
    enabled: !!userId,
  });
}

/** Offene Vertretungen: passend zum Filter und die übrigen (hinter „N weitere … anzeigen“). */
export function useVisibleOpenSubstitutions() {
  const open = useOpenSubstitutions();
  const prefs = useOpenSubstitutionPrefs();
  return { ...splitOpenSubstitutions(open.data, prefs.data), isLoading: open.isLoading };
}

export function useSetOpenSubstitutionHidden() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);
  return useMutation({
    mutationFn: ({ id, hidden }: { id: string; hidden: boolean }) => setOpenSubstitutionHidden(userId ?? "", id, hidden),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["substitutions", "open-prefs"] }),
  });
}

