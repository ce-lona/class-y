import { useMutation, useQueryClient } from "@tanstack/react-query";
import { markNoticeSeen } from "@/lib/notices";
import type { Profile } from "@/lib/profiles";

export function useMarkNoticeSeen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => markNoticeSeen(key),
    onMutate: (key) => {
      // Sofort lokal vermerken, damit der Hinweis nicht erneut aufgeht.
      queryClient.setQueryData<Profile>(["profile", "me"], (old) =>
        old ? { ...old, notices_seen: [...(old.notices_seen ?? []), key] } : old,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["profile", "me"] }),
  });
}
