import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCompanyMonitoring, resolveOverdueCourse } from "@/lib/monitoring";

export function useCompanyMonitoring(params: {
  companyId: string;
  from: string;
  to: string;
  studioId?: string | null;
}) {
  return useQuery({
    queryKey: [
      "monitoring",
      params.companyId,
      params.from,
      params.to,
      params.studioId ?? "all",
    ],
    queryFn: () => getCompanyMonitoring(params),
    enabled: !!params.companyId && !!params.from && !!params.to,
  });
}

export function useResolveOverdueCourse() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resolveOverdueCourse,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["monitoring"] });
      queryClient.invalidateQueries({ queryKey: ["course-reviews"] });
      queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
      queryClient.invalidateQueries({ queryKey: ["billing-preview"] });
      queryClient.invalidateQueries({ queryKey: ["billing-export"] });
    },
  });
}
