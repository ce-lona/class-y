import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addSessionToCoursePlan,
  getCourseReviews,
  reviewCourseSessions,
  type ReviewStatus,
} from "@/lib/courseReviews";

export function useCourseReviews(companyId: string | undefined, status: ReviewStatus | null) {
  return useQuery({
    queryKey: ["course-reviews", companyId, status],
    queryFn: () => getCourseReviews({ companyId: companyId!, status }),
    enabled: !!companyId,
  });
}

export function useReviewCourseSessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reviewCourseSessions,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-reviews"] });
      queryClient.invalidateQueries({ queryKey: ["monitoring"] });
      queryClient.invalidateQueries({ queryKey: ["billing-preview"] });
      queryClient.invalidateQueries({ queryKey: ["billing-export"] });
    },
  });
}

export function useAddSessionToCoursePlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addSessionToCoursePlan,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-reviews"] });
      queryClient.invalidateQueries({ queryKey: ["course-plans"] });
      queryClient.invalidateQueries({ queryKey: ["monitoring"] });
      queryClient.invalidateQueries({ queryKey: ["billing-preview"] });
      queryClient.invalidateQueries({ queryKey: ["billing-export"] });
    },
  });
}
