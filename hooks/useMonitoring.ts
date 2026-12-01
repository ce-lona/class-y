import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  adminUpdateCourseSession,
  getCompanyMonitoring,
  getCourseEntryContractInfo,
  getCourseSessionForEdit,
  logCourseForTrainer,
  resolveOverdueCourse,
} from "@/lib/monitoring";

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

/** Vereinbarung am Kurstag bzw. Nachmeldung für eine Trainer:in (Admins, Studio-Admins). */
export function useCourseEntryContractInfo(params: { studioId: string; trainerId: string; date: string }) {
  return useQuery({
    queryKey: ["course-entry-contract", params.studioId, params.trainerId, params.date],
    queryFn: () => getCourseEntryContractInfo(params),
    enabled: !!params.studioId && !!params.trainerId && !!params.date,
  });
}

/** Eingetragener Kurs zum Bearbeiten (Admins). */
export function useCourseSessionForEdit(sessionId: string | null) {
  return useQuery({
    queryKey: ["course-session-edit", sessionId],
    queryFn: () => getCourseSessionForEdit(sessionId!),
    enabled: !!sessionId,
    staleTime: 0,
  });
}

/** Kurs bearbeiten (Admins); danach Kurslisten und Abrechnungsvorschau neu laden. */
export function useAdminUpdateCourseSession() {
  const invalidate = useInvalidateCourseEntries();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminUpdateCourseSession,
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["course-session-edit"] });
    },
  });
}
