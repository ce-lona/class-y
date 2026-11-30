import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/store/authStore";
import { useIsPlatformAdmin } from "@/hooks/useRoles";
import {
  endViewAsCompany,
  getMyViewSession,
  startViewAsCompany,
  startViewAsPerson,
  type ViewSession,
} from "@/lib/viewAs";

export function useViewSession(enabled = true) {
  return useQuery({
    queryKey: ["view-as"],
    queryFn: getMyViewSession,
    enabled,
    refetchInterval: 60_000,
  });
}

export function useStartViewAs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: startViewAsCompany,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["view-as"] });
      queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });
}

export function useStartViewAsPerson() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: startViewAsPerson,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["view-as"] });
      queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });
}

export function useEndViewAs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: endViewAsCompany,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["view-as"] });
      queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });
}

/**
 * Person, deren „meine“ Daten gerade gelten: bei „Als Person ansehen“ die angesehene Person,
 * sonst die eingeloggte. Die Datenbank entscheidet dasselbe (effective_user_id()); hier nur für
 * Vergleiche in der Oberfläche („mein Slot“) und Cache-Keys.
 */
export function useActingUserId(): string | undefined {
  const userId = useAuthStore((state) => state.session?.user.id);
  return useViewedPerson()?.viewed_user_id ?? userId;
}

/** Laufende „Als Person ansehen“-Sitzung (nur für Plattform-Admins) oder null. */
export function useViewedPerson(): (ViewSession & { viewed_user_id: string }) | null {
  const { data: isPlatformAdmin } = useIsPlatformAdmin();
  const { data: session } = useViewSession(!!isPlatformAdmin);
  return isPlatformAdmin && session?.viewed_user_id
    ? (session as ViewSession & { viewed_user_id: string })
    : null;
}

/** Diese Abfragen hängen nicht an der angesehenen Person und bleiben beim Wechsel erhalten. */
const KEEP_ON_PERSON_SWITCH = new Set(["view-as", "is-platform-admin", "profile", "locale"]);

/**
 * Beginnt, wechselt oder endet „Als Person ansehen“ (auch durch Ablauf), werden alle
 * personenbezogenen Abfragen neu geladen, damit keine Daten der vorherigen Sicht stehen bleiben.
 */
export function useResetOnPersonSwitch(viewedUserId: string | null | undefined) {
  const queryClient = useQueryClient();
  const previous = useRef(viewedUserId ?? null);
  useEffect(() => {
    const current = viewedUserId ?? null;
    if (current === previous.current) return;
    previous.current = current;
    queryClient.resetQueries({
      predicate: (query) => !KEEP_ON_PERSON_SWITCH.has(String(query.queryKey[0])),
    });
  }, [viewedUserId, queryClient]);
}
