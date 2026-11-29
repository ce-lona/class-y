import { useQuery } from "@tanstack/react-query";
import { getAuditLog } from "@/lib/auditLog";

export function useAuditLog(companyId: string | undefined) {
  return useQuery({
    queryKey: ["audit-log", companyId],
    queryFn: () => getAuditLog(companyId!),
    enabled: !!companyId,
  });
}
