import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  acceptLegalDocumentVersion,
  getCompanyLegalDocuments,
  getPlatformLegalDocuments,
  publishLegalDocumentVersion,
  type PublishLegalDocumentInput,
} from "@/lib/legalDocuments";

export const companyLegalDocumentsKey = (companyId: string | undefined) =>
  ["company-legal-documents", companyId] as const;

export const platformLegalDocumentsKey = ["platform-legal-documents"] as const;

export function useCompanyLegalDocuments(companyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: companyLegalDocumentsKey(companyId),
    queryFn: () => getCompanyLegalDocuments(companyId!),
    enabled: Boolean(companyId) && enabled,
  });
}

export function useAcceptLegalDocument(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { documentVersionId: string; consentText: string }) =>
      acceptLegalDocumentVersion({ companyId, ...params }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: companyLegalDocumentsKey(companyId) });
      void queryClient.invalidateQueries({ queryKey: platformLegalDocumentsKey });
    },
  });
}

export function usePlatformLegalDocuments(enabled = true) {
  return useQuery({
    queryKey: platformLegalDocumentsKey,
    queryFn: getPlatformLegalDocuments,
    enabled,
  });
}

export function usePublishLegalDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PublishLegalDocumentInput) => publishLegalDocumentVersion(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: platformLegalDocumentsKey });
      void queryClient.invalidateQueries({ queryKey: ["company-legal-documents"] });
    },
  });
}
