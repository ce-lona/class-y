import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCompanyMonitoring, logCourseForTrainer, resolveOverdueCourse } from "@/lib/monitoring";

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

function useInvalidateCourseEntries() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["monitoring"] });
    queryClient.invalidateQueries({ queryKey: ["course-reviews"] });
    queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
    queryClient.invalidateQueries({ queryKey: ["billing-preview"] });
    queryClient.invalidateQueries({ queryKey: ["billing-export"] });
  };
}

export function useResolveOverdueCourse() {
  const invalidate = useInvalidateCourseEntries();
  return useMutation({ mutationFn: resolveOverdueCourse, onSuccess: invalidate });
}

/** Kurs ohne Plan-Termin für eine Trainer:in eintragen (Admins, Studio-Admins). */
export function useLogCourseForTrainer() {
  const invalidate = useInvalidateCourseEntries();
  return useMutation({ mutationFn: logCourseForTrainer, onSuccess: invalidate });
}
