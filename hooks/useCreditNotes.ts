import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useActingUserId } from "@/hooks/useViewAs";
import {
  acceptContractWithMasterData,
  acceptCreditNoteConsent,
  cancelBillingDocument,
  deferBillingCorrection,
  adminApproveBillingDocument,
  approveBillingDocument,
  commentBillingDocument,
  confirmContract,
  deferBillingCourses,
  getBillingComments,
  getBillingDocument,
  getBillingDocuments,
  getBillingMonthStates,
  getBillingPendingCount,
  getBillingPreview,
  getBillingSettings,
  getMyBillingDetails,
  getMyBillingDocuments,
  issueBillingDocuments,
  rejectBillingCorrectionRequest,
  resolveBillingComment,
  saveBillingSettings,
  saveMyBillingDetails,
  undoBillingCourseDeferral,
  type BillingSettingsInput,
  type MyBillingDetails,
} from "@/lib/creditNotes";

export function useBillingSettings(companyId: string | undefined) {
  return useQuery({
    queryKey: ["billing-settings", companyId],
    queryFn: () => getBillingSettings(companyId!),
    enabled: !!companyId,
  });
}

export function useSaveBillingSettings(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: BillingSettingsInput) => saveBillingSettings(companyId, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["billing-settings", companyId] });
      queryClient.invalidateQueries({ queryKey: ["billing-preview", companyId] });
    },
  });
}

export function useBillingPreview(params: {
  companyId: string | undefined;
  month: string;
  enabled: boolean;
}) {
  return useQuery({
    queryKey: ["billing-preview", params.companyId, params.month],
    queryFn: () =>
      getBillingPreview({ companyId: params.companyId!, month: params.month }),
    enabled: !!params.companyId && params.enabled,
  });
}

/**
 * Zähler „Abrechnung“ in der Sidebar. Der Query-Key beginnt mit ["billing-preview", companyId],
 * damit Erstellen, Freigeben usw. ihn über die bestehenden Invalidierungen mit aktualisieren.
 */
export function useBillingPendingCount(companyId: string | undefined) {
  return useQuery({
    queryKey: ["billing-preview", companyId, "pending"],
    queryFn: () => getBillingPendingCount(companyId!),
    enabled: !!companyId,
    staleTime: 60_000,
    retry: false,
  });
}

export function useBillingDocuments(companyId: string | undefined, month: string) {
  return useQuery({
    queryKey: ["billing-documents", companyId, month],
    queryFn: () => getBillingDocuments(companyId!, month),
    enabled: !!companyId,
  });
}

/**
 * Gebündelter Monatsstatus für die Abrechnungsseite (has_docs + is_open je Monat in einer Abfrage).
 * Der Query-Key beginnt mit ["billing-preview", companyId], damit Erstellen, Freigeben und Bezahlen
 * ihn über invalidateBilling automatisch mit aktualisieren.
 */
export function useBillingMonthStates(
  companyId: string | undefined,
  months: string[],
  canPreview: boolean | undefined,
) {
  const key = months.join(",");
  return useQuery({
    queryKey: ["billing-preview", companyId, "month-states", canPreview === true, key],
    queryFn: () => getBillingMonthStates(companyId!, months, canPreview === true),
    enabled: !!companyId && canPreview !== undefined && months.length > 0,
    retry: false,
  });
}

export function useBillingComments(companyId: string | undefined, month: string, enabled = true) {
  return useQuery({
    queryKey: ["billing-comments", companyId, month],
    queryFn: () => getBillingComments(companyId!, month),
    enabled: !!companyId && enabled,
  });
}

function invalidateBilling(queryClient: ReturnType<typeof useQueryClient>, companyId: string) {
  queryClient.invalidateQueries({ queryKey: ["billing-preview", companyId] });
  queryClient.invalidateQueries({ queryKey: ["billing-documents", companyId] });
  queryClient.invalidateQueries({ queryKey: ["billing-comments", companyId] });
  queryClient.invalidateQueries({ queryKey: ["payment-documents", companyId] });
}

export function useIssueBillingDocuments(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { month: string; kind?: "credit_note" | "statement"; change?: "new" | "changed" }) =>
      issueBillingDocuments({ companyId, ...params }),
    onSuccess: () => invalidateBilling(queryClient, companyId),
  });
}

/** „Auf nächste Gutschrift“ bzw. zurücknehmen; betrifft die Vorschau mehrerer Monate. */
export function useDeferBillingCourses(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { month: string; trainerId: string }) => deferBillingCourses({ companyId, ...params }),
    onSuccess: () => invalidateBilling(queryClient, companyId),
  });
}

export function useCancelBillingDocument(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cancelBillingDocument,
    onSuccess: () => invalidateBilling(queryClient, companyId),
  });
}

export function useDeferBillingCorrection(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deferBillingCorrection,
    onSuccess: () => invalidateBilling(queryClient, companyId),
  });
}

export function useUndoBillingCourseDeferral(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { month: string; trainerId: string }) => undoBillingCourseDeferral({ companyId, ...params }),
    onSuccess: () => invalidateBilling(queryClient, companyId),
  });
}

export function useResolveBillingComment(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resolveBillingComment,
    onSuccess: () => invalidateBilling(queryClient, companyId),
  });
}

/** „Jetzt freigeben“ (Admins) einer Gutschrift in der Prüffrist. */
export function useAdminApproveBillingDocument(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminApproveBillingDocument,
    onSuccess: () => invalidateBilling(queryClient, companyId),
  });
}

/** Korrekturwunsch ablehnen (Gutschrift wird freigegeben, Mail an die Trainer:in). */
export function useRejectCorrectionRequest(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, comment }: { documentId: string; comment: string | null }) =>
      rejectBillingCorrectionRequest(documentId, comment),
    onSuccess: () => invalidateBilling(queryClient, companyId),
  });
}

export function useMyBillingDocuments() {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["my-billing-documents", userId],
    queryFn: getMyBillingDocuments,
    enabled: !!userId,
  });
}

export function useApproveBillingDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: approveBillingDocument,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["my-billing-documents"] }),
  });
}

export function useCommentBillingDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => commentBillingDocument(id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["my-billing-documents"] }),
  });
}

export function useMyBillingDetails() {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["my-billing-details", userId],
    queryFn: getMyBillingDetails,
    enabled: !!userId,
  });
}

export function useSaveMyBillingDetails() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: MyBillingDetails) => saveMyBillingDetails(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-billing-details"] });
      queryClient.invalidateQueries({ queryKey: ["my-contracts"] });
    },
  });
}

export function useAcceptContractWithMasterData() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: acceptContractWithMasterData,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-contracts"] });
      queryClient.invalidateQueries({ queryKey: ["profile", "me"] });
      queryClient.invalidateQueries({ queryKey: ["my-billing-details"] });
    },
  });
}

export function useAcceptCreditNoteConsent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ contractId, consentText }: { contractId: string; consentText: string }) =>
      acceptCreditNoteConsent(contractId, consentText),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-contracts"] });
    },
  });
}

export function useConfirmContract(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: confirmContract,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["company-contracts", companyId] });
      queryClient.invalidateQueries({ queryKey: ["billing-preview", companyId] });
    },
  });
}

/** Vollständiger Beleg (inkl. Kurszeilen aus dem Snapshot), z. B. für die Kursliste. */
export function useBillingDocument(documentId: string | null) {
  return useQuery({
    queryKey: ["billing-document", documentId],
    queryFn: () => getBillingDocument(documentId!),
    enabled: !!documentId,
    staleTime: Infinity,
  });
}
