import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCompanies,
  getCompany,
  createCompany,
  updateCompanyAddress,
  updateCompanyMasterData,
  type CompanyMasterData,
} from "@/lib/companies";
import { downloadCompanyLogo, removeCompanyLogo, uploadCompanyLogo } from "@/lib/companyLogo";

export function useCompanies() {
  return useQuery({ queryKey: ["companies"], queryFn: getCompanies });
}

export function useCompany(id: string) {
  return useQuery({
    queryKey: ["companies", id],
    queryFn: () => getCompany(id),
    enabled: !!id,
  });
}

export function useCreateCompany() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCompany,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export function useUpdateCompanyAddress(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof updateCompanyAddress>[1]) => updateCompanyAddress(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["companies"] });
      queryClient.invalidateQueries({ queryKey: ["billing-settings", id] });
      queryClient.invalidateQueries({ queryKey: ["my-companies"] });
    },
  });
}

export function useUpdateCompanyMasterData(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CompanyMasterData) => updateCompanyMasterData(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

/** Firmenlogo als Blob für die Vorschau in den Einstellungen. */
export function useCompanyLogoBlob(path: string | null | undefined) {
  return useQuery({
    queryKey: ["company-logo", path],
    queryFn: () => downloadCompanyLogo(path as string),
    enabled: !!path,
    staleTime: Infinity,
  });
}

export function useUploadCompanyLogo(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, previousPath }: { file: File; previousPath: string | null }) =>
      uploadCompanyLogo(companyId, file, previousPath),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export function useRemoveCompanyLogo(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (path: string) => removeCompanyLogo(companyId, path),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}
