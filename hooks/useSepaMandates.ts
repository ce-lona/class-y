import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getActiveSepaMandate,
  getActiveSepaMandates,
  getSepaCreditor,
  grantSepaMandate,
  revokeSepaMandate,
} from "@/lib/sepaMandates";

const KEY = "sepa-mandates";

export function useSepaCreditor(companyId: string | undefined) {
  return useQuery({
    queryKey: [KEY, "creditor", companyId],
    queryFn: () => getSepaCreditor(companyId!),
    enabled: !!companyId,
  });
}

export function useActiveSepaMandate(companyId: string | undefined) {
  return useQuery({
    queryKey: [KEY, "company", companyId],
    queryFn: () => getActiveSepaMandate(companyId!),
    enabled: !!companyId,
  });
}

export function useActiveSepaMandates(enabled = true) {
  return useQuery({ queryKey: [KEY, "all"], queryFn: getActiveSepaMandates, enabled });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [KEY] });
}

export function useGrantSepaMandate() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: grantSepaMandate, onSuccess: invalidate });
}

export function useRevokeSepaMandate() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: revokeSepaMandate, onSuccess: invalidate });
}
