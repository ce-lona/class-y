import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelPlatformInvoice,
  getAllPlatformInvoices,
  getCompanyPlatformInvoices,
  getCompanyPlatformPricing,
  getPlatformInvoiceIssuer,
  getPlatformInvoiceOverview,
  getPlatformInvoicePreview,
  issuePlatformInvoice,
  saveCompanyPlatformPricing,
  savePlatformInvoiceIssuer,
  setPlatformInvoicePaid,
  type CompanyPlatformPricing,
  type PlatformInvoiceIssuer,
} from "@/lib/platformInvoices";

const KEY = "platform-invoices";

export function useCompanyPlatformInvoices(companyId: string | undefined) {
  return useQuery({
    queryKey: [KEY, "company", companyId],
    queryFn: () => getCompanyPlatformInvoices(companyId!),
    enabled: !!companyId,
  });
}

export function useAllPlatformInvoices(enabled = true) {
  return useQuery({ queryKey: [KEY, "all"], queryFn: getAllPlatformInvoices, enabled });
}

export function usePlatformInvoiceOverview(month: string | null) {
  return useQuery({
    queryKey: [KEY, "overview", month],
    queryFn: () => getPlatformInvoiceOverview(month!),
    enabled: !!month,
  });
}

export function usePlatformInvoicePreview(companyId: string | null, month: string | null) {
  return useQuery({
    queryKey: [KEY, "preview", companyId, month],
    queryFn: () => getPlatformInvoicePreview(companyId!, month!),
    enabled: !!companyId && !!month,
  });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [KEY] });
}

export function useIssuePlatformInvoice() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ companyId, month }: { companyId: string; month: string }) =>
      issuePlatformInvoice(companyId, month),
    onSuccess: invalidate,
  });
}

export function useCancelPlatformInvoice() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: cancelPlatformInvoice, onSuccess: invalidate });
}

export function useSetPlatformInvoicePaid() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, paidOn }: { id: string; paidOn: string | null }) => setPlatformInvoicePaid(id, paidOn),
    onSuccess: invalidate,
  });
}

export function usePlatformInvoiceIssuer(enabled = true) {
  return useQuery({ queryKey: [KEY, "issuer"], queryFn: getPlatformInvoiceIssuer, enabled });
}

export function useSavePlatformInvoiceIssuer() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: PlatformInvoiceIssuer) => savePlatformInvoiceIssuer(input),
    onSuccess: invalidate,
  });
}

export function useCompanyPlatformPricing(companyId: string | undefined) {
  return useQuery({
    queryKey: [KEY, "pricing", companyId],
    queryFn: () => getCompanyPlatformPricing(companyId!),
    enabled: !!companyId,
  });
}

export function useSaveCompanyPlatformPricing() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: CompanyPlatformPricing) => saveCompanyPlatformPricing(input),
    onSuccess: invalidate,
  });
}
