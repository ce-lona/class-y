import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteCourseTypeGroup,
  getCompanyContractFormats,
  getContractFormats,
  getCourseTypeGroups,
  saveCourseTypeGroup,
  setContractCourseTypes,
} from "@/lib/courseTypeGroups";

export function useCourseTypeGroups(companyId: string | undefined) {
  return useQuery({
    queryKey: ["course-type-groups", companyId],
    queryFn: () => getCourseTypeGroups(companyId!),
    enabled: !!companyId,
  });
}

export function useSaveCourseTypeGroup(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string | null; name: string; color: string | null; courseTypeIds: string[] }) =>
      saveCourseTypeGroup({ ...input, companyId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-type-groups", companyId] });
    },
  });
}

export function useDeleteCourseTypeGroup(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteCourseTypeGroup,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-type-groups", companyId] });
      // Vereinbarungen mit der ganzen Gruppe bekommen die Formate einzeln.
      queryClient.invalidateQueries({ queryKey: ["contract-formats"] });
    },
  });
}

/** Formate aller Vereinbarungen einer Firma (Admins, Kurskoordination). */
export function useCompanyContractFormats(companyId: string | undefined) {
  return useQuery({
    queryKey: ["contract-formats", "company", companyId],
    queryFn: () => getCompanyContractFormats(companyId!),
    enabled: !!companyId,
  });
}

/** Formate bestimmter Vereinbarungen (z. B. der eigenen). */
export function useContractFormats(contractIds: string[]) {
  const key = [...contractIds].sort();
  return useQuery({
    queryKey: ["contract-formats", "ids", key],
    queryFn: () => getContractFormats(key),
    enabled: key.length > 0,
  });
}

export function useSetContractCourseTypes() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setContractCourseTypes,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["contract-formats"] });
    },
  });
}
