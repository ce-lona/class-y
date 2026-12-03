import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useActingUserId } from "@/hooks/useViewAs";
import {
  applyBillingCorrectionItem,
  finishBillingCorrection,
  getBillingCorrectionItems,
  getBillingCorrectionOptions,
  getMyBillingCorrectionHistory,
  markBillingCorrectionItemDone,
  rejectBillingCorrectionItem,
  reopenBillingCorrectionItem,
  requestBillingCorrection,
  type CorrectionItemInput,
  type CorrectionOverrides,
} from "@/lib/billingCorrections";

/** Auswahl für den Dialog „Korrektur anfordern“ (Kurse vom Beleg, Plan-Termine, Studios …). */
export function useBillingCorrectionOptions(documentId: string | null) {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["billing-correction-options", userId, documentId],
    queryFn: () => getBillingCorrectionOptions(documentId!),
    enabled: !!documentId && !!userId,
  });
}

export function useRequestBillingCorrection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { documentId: string; body: string; items: CorrectionItemInput[] }) =>
      requestBillingCorrection(params),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-billing-documents"] });
      queryClient.invalidateQueries({ queryKey: ["my-billing-corrections"] });
      queryClient.invalidateQueries({ queryKey: ["billing-correction-options"] });
    },
  });
}

/** Korrekturverlauf der Trainer:in. */
export function useMyBillingCorrectionHistory() {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["my-billing-corrections", userId],
    queryFn: getMyBillingCorrectionHistory,
    enabled: !!userId,
  });
}

/** Alle Punkte aus Korrekturwünschen eines Monats (Abrechnung). */
export function useBillingCorrectionItems(companyId: string | undefined, month: string, enabled = true) {
  return useQuery({
    queryKey: ["billing-comments", companyId, month, "items"],
    queryFn: () => getBillingCorrectionItems(companyId!, month),
    enabled: !!companyId && enabled,
  });
}

/**
 * Nach jeder Entscheidung ändern sich Kurse, Vereinbarungen und die Vorschau: alles rund um die
 * Abrechnung neu laden (Query-Keys wie in useCreditNotes.invalidateBilling).
 */
function invalidateCorrections(queryClient: ReturnType<typeof useQueryClient>, companyId: string) {
  queryClient.invalidateQueries({ queryKey: ["billing-preview", companyId] });
  queryClient.invalidateQueries({ queryKey: ["billing-documents", companyId] });
  queryClient.invalidateQueries({ queryKey: ["billing-comments", companyId] });
  queryClient.invalidateQueries({ queryKey: ["payment-documents", companyId] });
  queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
  queryClient.invalidateQueries({ queryKey: ["monitoring"] });
  queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
  queryClient.invalidateQueries({ queryKey: ["course-reviews"] });
  queryClient.invalidateQueries({ queryKey: ["billing-export"] });
}

export function useApplyBillingCorrectionItem(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { itemId: string; overrides?: CorrectionOverrides | null; strikeOther?: boolean | null }) =>
      applyBillingCorrectionItem(params),
    onSettled: () => invalidateCorrections(queryClient, companyId),
  });
}

export function useRejectBillingCorrectionItem(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, note }: { itemId: string; note: string | null }) => rejectBillingCorrectionItem(itemId, note),
    onSuccess: () => invalidateCorrections(queryClient, companyId),
  });
}

export function useMarkBillingCorrectionItemDone(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: markBillingCorrectionItemDone,
    onSuccess: () => invalidateCorrections(queryClient, companyId),
  });
}

export function useReopenBillingCorrectionItem(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reopenBillingCorrectionItem,
    onSuccess: () => invalidateCorrections(queryClient, companyId),
  });
}

export function useFinishBillingCorrection(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: finishBillingCorrection,
    onSuccess: () => invalidateCorrections(queryClient, companyId),
  });
}
