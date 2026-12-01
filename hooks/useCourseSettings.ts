import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCourseSettings, saveCourseSettings, type CourseSettings } from "@/lib/courseSettings";

export function useCourseSettings(companyId: string | undefined) {
  return useQuery({
    queryKey: ["course-settings", companyId],
    queryFn: () => getCourseSettings(companyId!),
    enabled: !!companyId,
  });
}

export function useSaveCourseSettings(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settings: CourseSettings) => saveCourseSettings(companyId, settings),
    onSuccess: (_data, settings) => {
      queryClient.setQueryData(["course-settings", companyId], settings);
      queryClient.invalidateQueries({ queryKey: ["course-settings", companyId] });
      // Trainer:innen lesen die Einstellung über ihre Studio-Liste.
      queryClient.invalidateQueries({ queryKey: ["trainer", "studios"] });
      queryClient.invalidateQueries({ queryKey: ["course-reviews"] });
    },
  });
}
