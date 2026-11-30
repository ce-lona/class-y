import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  getAuditLogActors,
  getAuditLogAreaCounts,
  getAuditLogPage,
  type AuditCursor,
  type AuditFilter,
} from "@/lib/auditLog";

/** Verlauf seitenweise (je 50), neueste zuerst. */
export function useAuditLog(companyId: string | undefined, filter: AuditFilter) {
  return useInfiniteQuery({
    queryKey: ["audit-log", companyId, "entries", filter],
    queryFn: ({ pageParam }) => getAuditLogPage(companyId!, filter, pageParam),
    initialPageParam: null as AuditCursor | null,
    getNextPageParam: (lastPage) => lastPage.next,
    enabled: !!companyId,
    placeholderData: keepPreviousData,
  });
}

export function useAuditLogAreaCounts(companyId: string | undefined, filter: Omit<AuditFilter, "area">) {
  return useQuery({
    queryKey: ["audit-log", companyId, "area-counts", filter],
    queryFn: () => getAuditLogAreaCounts(companyId!, filter),
    enabled: !!companyId,
    placeholderData: keepPreviousData,
  });
}

export function useAuditLogActors(companyId: string | undefined) {
  return useQuery({
    queryKey: ["audit-log", companyId, "actors"],
    queryFn: () => getAuditLogActors(companyId!),
    enabled: !!companyId,
  });
}
