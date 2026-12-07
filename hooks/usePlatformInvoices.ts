import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelPlatformInvoice,
  DEFAULT_PRICING,
  discountedFee,
  getAllPlatformInvoices,
  getCorrectionRequests,
  getCompanyPlatformInvoices,
  getCompanyPlatformInvoiceEstimate,
  getCompanyPlatformInvoiceAdjustments,
  getCompanyPricingSummary,
  getCompanyPlatformPricing,
  getCompanyCodes,
  savePlatformNumberSettings,
  type PlatformNumberSettings,
  getPlatformInvoiceIssuer,
  getPlatformInvoiceOverview,
  getPlatformInvoicePreview,
  issuePlatformInvoice,
  reissuePlatformInvoice,
  requestPlatformInvoiceCorrection,
  resolvePlatformInvoiceCorrection,
  saveCompanyPlatformPricing,
  savePlatformInvoiceIssuer,
  setPlatformInvoicePaid,
  type CompanyPlatformPricing,
  type CorrectionRequestStatus,
  type PlatformInvoiceIssuer,
} from "@/lib/platformInvoices";
import { formatEuro } from "@/lib/billingExport";
import { fillTemplate } from "@/lib/format";
import { intlLocale, t } from "@/i18n";

const KEY = "platform-invoices";

export function useCompanyPlatformInvoices(companyId: string | undefined) {
  return useQuery({
    queryKey: [KEY, "company", companyId],
    queryFn: () => getCompanyPlatformInvoices(companyId!),
    enabled: !!companyId,
  });
}

export function useCompanyPlatformInvoiceEstimate(companyId: string | undefined) {
  return useQuery({
    queryKey: [KEY, "estimate", companyId],
    queryFn: () => getCompanyPlatformInvoiceEstimate(companyId!),
    enabled: !!companyId,
  });
}

export function useCompanyPlatformInvoiceAdjustments(companyId: string | undefined) {
  return useQuery({
    queryKey: [KEY, "adjustments", companyId],
    queryFn: () => getCompanyPlatformInvoiceAdjustments(companyId!),
    enabled: !!companyId,
  });
}

export function useCompanyPricingSummary(companyId: string | undefined) {
  return useQuery({
    queryKey: [KEY, "pricing-summary", companyId],
    queryFn: () => getCompanyPricingSummary(companyId!),
    enabled: !!companyId,
    retry: false,
  });
}

/**
 * Effektive class-y-Preise der Firma inkl. aktivem Rabatt (für Hinweise/Bestätigungen bei
 * preisrelevanten Änderungen durch Firmen-Admins). `note(list)` ergänzt „(15,00 € abzgl. 12 % Rabatt …)“.
 */
export function useEffectiveCompanyPrices(companyId: string | undefined, enabled = true) {
  const { data } = useCompanyPricingSummary(enabled ? companyId : undefined);
  const extraStudioList = data?.extra_studio_fee ?? DEFAULT_PRICING.extra_studio_fee;
  // Ab dieser Studio-Nummer kostenlos (null = kein Deckel); ohne Daten der Listen-Standard.
  const freeStudiosFrom: number | null = data ? data.free_studios_from : DEFAULT_PRICING.free_studios_from;
  const freelancerList = data?.freelancer_fee ?? DEFAULT_PRICING.freelancer_fee;
  const employeeList = data?.employee_fee ?? DEFAULT_PRICING.employee_fee;
  const freelancerMinNet = data?.freelancer_min_net ?? DEFAULT_PRICING.freelancer_min_net;
  // Ein Rabatt nur auf die Grundgebühr ändert weder weitere Studios noch Personengebühren.
  const percent = data?.discount_base_only ? 0 : (data?.discount_percent ?? 0);
  const until = data?.discount_until ? `${data.discount_until.slice(5, 7)}/${data.discount_until.slice(0, 4)}` : null;
  const pctText = new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 2 }).format(percent);
  const extraStudioAmount = discountedFee(extraStudioList, percent);
  const freelancerAmount = discountedFee(freelancerList, percent);
  const employeeAmount = discountedFee(employeeList, percent);
  return {
    loaded: Boolean(data),
    percent,
    extraStudioList,
    extraStudioAmount,
    freeStudiosFrom,
    extraStudio: formatEuro(extraStudioAmount),
    freelancerList,
    freelancerAmount,
    freelancer: formatEuro(freelancerAmount),
    employeeList,
    employeeAmount,
    employee: formatEuro(employeeAmount),
    freelancerMinNet,
    freelancerMinNetText: formatEuro(freelancerMinNet),
    note: (list: number) =>
      percent > 0
        ? fillTemplate(until ? t.billingSettings.discountUntil : t.billingSettings.discountOpen, {
            list: formatEuro(list),
            percent: pctText,
            until: until ?? "",
          })
        : "",
  };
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

export function useReissuePlatformInvoice() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: reissuePlatformInvoice, onSuccess: invalidate });
}

/** Nachreichungs-Anfragen; ohne companyId alle (nur Plattform-Admin). */
export function useCorrectionRequests(companyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [KEY, "corrections", companyId ?? "all"],
    queryFn: () => getCorrectionRequests(companyId),
    enabled,
  });
}

export function useRequestPlatformInvoiceCorrection() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ invoiceId, message }: { invoiceId: string; message: string }) =>
      requestPlatformInvoiceCorrection(invoiceId, message),
    onSuccess: invalidate,
  });
}

export function useResolvePlatformInvoiceCorrection() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({
      id,
      status,
      response,
    }: {
      id: string;
      status: Exclude<CorrectionRequestStatus, "open">;
      response: string | null;
    }) => resolvePlatformInvoiceCorrection(id, status, response),
    onSuccess: invalidate,
  });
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

export function useSavePlatformNumberSettings() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: PlatformNumberSettings) => savePlatformNumberSettings(input),
    onSuccess: invalidate,
  });
}

export function useCompanyCodes(enabled = true) {
  return useQuery({ queryKey: [KEY, "company-codes"], queryFn: getCompanyCodes, enabled });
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
