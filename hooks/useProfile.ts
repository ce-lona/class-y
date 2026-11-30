import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useActingUserId } from "@/hooks/useViewAs";
import { useAuthStore } from "@/store/authStore";
import {
  getMyProfile,
  getProfileById,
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

/**
 * Profil für die Trainer-Seiten: das eigene, bei „Als Person ansehen“ das der angesehenen Person.
 * Benutzermenü, Sprache und Rundgang bleiben bei useMyProfile (immer die eingeloggte Person).
 */
export function useActingProfile() {
  const ownId = useAuthStore((state) => state.session?.user.id);
  const actingId = useActingUserId();
  const own = useMyProfile();
  const other = useQuery({
    queryKey: ["acting-profile", actingId],
    queryFn: () => getProfileById(actingId!),
    enabled: !!actingId && actingId !== ownId,
  });
  return actingId && actingId !== ownId ? other : own;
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
