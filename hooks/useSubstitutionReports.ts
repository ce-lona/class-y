import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  adminConfirmSubstitutionReport,
  decideSubstitutionReport,
  getCompanySubstitutionReports,
  getMySubstitutionReports,
  getSubstitutionCandidates,
  remindSubstitutionReport,
  reportSubstitution,
  respondSubstitutionReport,
  undoSubstitutionReport,
  withdrawSubstitutionReport,
} from "@/lib/substitutionReports";

/** Nach jeder Änderung: Meldungen, Kurse und Abrechnung neu laden (Kurs wechselt die Person). */
function invalidateAll(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ["substitution-reports"] });
  queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
  queryClient.invalidateQueries({ queryKey: ["monitoring"] });
  queryClient.invalidateQueries({ queryKey: ["course-reviews"] });
  queryClient.invalidateQueries({ queryKey: ["billing-preview"] });
  queryClient.invalidateQueries({ queryKey: ["billing-export"] });
}

export function useMySubstitutionReports(enabled = true) {
  return useQuery({
    queryKey: ["substitution-reports", "me"],
    queryFn: () => getMySubstitutionReports(),
    enabled,
  });
}

export function useCompanySubstitutionReports(companyId: string | undefined, studioId: string | null) {
  return useQuery({
    queryKey: ["substitution-reports", "company", companyId ?? "", studioId ?? ""],
    queryFn: () => getCompanySubstitutionReports(companyId!, studioId),
    enabled: !!companyId,
  });
}

export function useSubstitutionCandidates(slotId: string | null, date: string | null) {
  return useQuery({
    queryKey: ["substitution-reports", "candidates", slotId ?? "", date ?? ""],
    queryFn: () => getSubstitutionCandidates(slotId!, date!),
    enabled: !!slotId && !!date,
  });
}

function useReportMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => invalidateAll(queryClient),
  });
}

export const useReportSubstitution = () => useReportMutation(reportSubstitution);
export const useRespondSubstitutionReport = () => useReportMutation(respondSubstitutionReport);
export const useWithdrawSubstitutionReport = () => useReportMutation(withdrawSubstitutionReport);
export const useAdminConfirmSubstitutionReport = () => useReportMutation(adminConfirmSubstitutionReport);
export const useDecideSubstitutionReport = () => useReportMutation(decideSubstitutionReport);
export const useRemindSubstitutionReport = () => useReportMutation(remindSubstitutionReport);
export const useUndoSubstitutionReport = () => useReportMutation(undoSubstitutionReport);
