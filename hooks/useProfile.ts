import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getMyProfile,
  updateMyLocale,
  updateMyMailPreferences,
  updateMyProfile,
  type Profile,
} from "@/lib/profiles";

export function useMyProfile() {
  return useQuery({
    queryKey: ["profile", "me"],
    queryFn: getMyProfile,
  });
}

export function useUpdateMyProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateMyProfile,
    onSuccess: (profile) => {
      queryClient.setQueryData(["profile", "me"], profile);
      queryClient.invalidateQueries({ queryKey: ["profile", "me"] });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
    },
  });
}

export function useUpdateMyMailPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateMyMailPreferences,
    onSuccess: (profile) => {
      queryClient.setQueryData(["profile", "me"], profile);
      queryClient.invalidateQueries({ queryKey: ["profile", "me"] });
    },
  });
}

/** Speichert die UI-Sprache im Profil. Umschalten (Cookie + Reload) übernimmt der Aufrufer. */
export function useUpdateMyLocale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateMyLocale,
    onSuccess: (_data, locale) => {
      queryClient.setQueryData<Profile>(["profile", "me"], (profile) =>
        profile ? { ...profile, locale } : profile,
      );
    },
  });
}
