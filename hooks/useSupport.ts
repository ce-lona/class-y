import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addSupportNote,
  addSupportRecipient,
  getAllSupportMessages,
  getSupportInboxCounts,
  getSupportInboxPage,
  getSupportNotes,
  getSupportRecipients,
  markOnboardingSeen,
  removeSupportRecipient,
  sendSupportMessage,
  setSupportMessageAnswered,
  SUPPORT_INBOX_PAGE_SIZE,
  type SupportInboxQuery,
} from "@/lib/support";
import type { HelpRole } from "@/hooks/useWorkspace";
import type { Profile } from "@/lib/profiles";

export function useSendSupportMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: sendSupportMessage,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["support-messages"] });
    },
  });
}

export function useSupportRecipients(enabled = true) {
  return useQuery({
    queryKey: ["support-recipients"],
    queryFn: getSupportRecipients,
    enabled,
  });
}

export function useAddSupportRecipient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addSupportRecipient,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-recipients"] }),
  });
}

export function useRemoveSupportRecipient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: removeSupportRecipient,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-recipients"] }),
  });
}

export function useSupportInbox(query: SupportInboxQuery, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["support-messages", "inbox", query],
    enabled,
    queryFn: ({ pageParam }) => getSupportInboxPage(query, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.length < SUPPORT_INBOX_PAGE_SIZE ? undefined : pages.length * SUPPORT_INBOX_PAGE_SIZE,
    placeholderData: keepPreviousData,
  });
}

/** Alle Support-Nachrichten für die Liste (Filter und Suche im Client). */
export function useAllSupportMessages(enabled = true) {
  return useQuery({
    queryKey: ["support-messages", "all"],
    enabled,
    queryFn: getAllSupportMessages,
  });
}

export function useSupportInboxCounts(query: Pick<SupportInboxQuery, "state" | "search">, enabled = true) {
  return useQuery({
    queryKey: ["support-messages", "counts", query],
    enabled,
    queryFn: () => getSupportInboxCounts(query),
    placeholderData: keepPreviousData,
  });
}

export function useSetSupportMessageAnswered() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, answered }: { id: string; answered: boolean }) =>
      setSupportMessageAnswered(id, answered),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["support-messages"] }),
  });
}

export function useMarkOnboardingSeen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (role: HelpRole) => markOnboardingSeen(role),
    onMutate: (role) => {
      // Sofort lokal vermerken, damit der Dialog nicht erneut aufgeht.
      queryClient.setQueryData<Profile>(["profile", "me"], (old) =>
        old ? { ...old, onboarding_seen: [...(old.onboarding_seen ?? []), role] } : old,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["profile", "me"] }),
  });
}

export function useSupportNotes(messageId: string | null) {
  return useQuery({
    queryKey: ["support-messages", "notes", messageId],
    enabled: !!messageId,
    queryFn: () => getSupportNotes(messageId!),
  });
}

export function useAddSupportNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ messageId, body }: { messageId: string; body: string }) => addSupportNote(messageId, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["support-messages"] }),
  });
}
