import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelTeamTeach,
  deleteCourseSession,
  getMyBilledMonths,
  getMyCourseSessions,
  getMyTeamTeachInvites,
  getStudioColleagues,
  getTrainerStudios,
  getTrainerStudioSlots,
  inviteTeamTeach,
  logCourseSession,
  respondTeamTeach,
  updateCourseSessionStatus,
  updateParticipantCount,
} from "@/lib/courseSessions";

export function useTrainerStudios() {
  return useQuery({
    queryKey: ["trainer", "studios"],
    queryFn: getTrainerStudios,
  });
}

export function useTrainerStudioSlots() {
  return useQuery({
    queryKey: ["trainer", "studio-slots"],
    queryFn: getTrainerStudioSlots,
  });
}

export function useMyCourseSessions(range?: { from?: string; to?: string }) {
  return useQuery({
    queryKey: ["course-sessions", "me", range?.from ?? null, range?.to ?? null],
    queryFn: () => getMyCourseSessions(range),
  });
}

export function useLogCourseSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logCourseSession,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
    },
  });
}

export function useUpdateCourseSessionStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCourseSessionStatus,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
    },
  });
}

export function useUpdateParticipantCount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateParticipantCount,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
    },
  });
}

/** Monate mit Gutschrift/Abrechnung: dort ist die Teilnehmerzahl nicht mehr änderbar. */
export function useMyBilledMonths() {
  return useQuery({
    queryKey: ["course-sessions", "billed-months"],
    queryFn: getMyBilledMonths,
  });
}

export function useDeleteCourseSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteCourseSession,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
    },
  });
}

export function useStudioColleagues(companyId: string | undefined, studioId: string | undefined) {
  return useQuery({
    queryKey: ["trainer", "colleagues", companyId ?? null, studioId ?? null],
    queryFn: () => getStudioColleagues(companyId!, studioId!),
    enabled: !!companyId && !!studioId,
  });
}

export function useMyTeamTeachInvites() {
  return useQuery({
    queryKey: ["course-sessions", "team-teach-invites"],
    queryFn: getMyTeamTeachInvites,
  });
}

export function useInviteTeamTeach() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { sessionId: string; partnerId: string }) =>
      inviteTeamTeach(params.sessionId, params.partnerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
    },
  });
}

export function useCancelTeamTeach() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cancelTeamTeach,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
    },
  });
}

export function useRespondTeamTeach() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { inviteId: string; accept: boolean }) =>
      respondTeamTeach(params.inviteId, params.accept),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["course-sessions"] });
    },
  });
}
